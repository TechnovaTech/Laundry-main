import { NextRequest, NextResponse } from 'next/server'
import jwt from 'jsonwebtoken'
import dbConnect from '@/lib/mongodb'
import Customer from '@/models/Customer'

/**
 * Deletes the signed-in customer's own account.
 *
 * Apple requires an app that lets people create an account to let them delete
 * it from inside the app, and will not accept "email support" as the route
 * (guideline 5.1.1(v)). There was no such route, so this is it.
 *
 * It authenticates properly, which matters more here than almost anywhere
 * else: the admin panel's own delete takes an id in the path and asks nothing,
 * so if the app called that, anybody could erase anybody. Instead this reads
 * the token phone sign-in already issues, takes the phone number out of it,
 * and deletes the account belonging to that number -- so a caller can only
 * ever delete themselves, and only if they hold the phone.
 *
 * Orders are kept and anonymised rather than destroyed. The business still has
 * to account for work it did and money it took, and the order no longer points
 * at a person once the account behind it is gone.
 */

const ACTIVE_STATUSES = [
  'pending',
  'reached_location',
  'picked_up',
  'delivered_to_hub',
  'processing',
  'ironing',
  'process_completed',
  'ready',
  'out_for_delivery',
]

/**
 * Who the caller is, from the token they hold.
 *
 * The three ways into this app do not issue the same claims, which is why
 * this reads both:
 *
 *   phone + OTP          { phone, role }
 *   Google sign-in       { customerId, email }
 *   Sign in with Apple   { customerId, email }
 *
 * Reading only `phone` meant anyone signed in with Google or Apple was told
 * "Please sign in again" and could never delete their account -- and Apple's
 * own reviewer signs in with Apple, because guideline 4.8 is why that button
 * is there at all. So 5.1.1(v) failed for exactly the person checking it.
 *
 * Both claims come out of a token this server signed, so either is as
 * trustworthy as the other, and a caller still cannot name an account that is
 * not their own.
 *
 * Taking the id as well as the number also fixes it for phones already in
 * people's hands: nothing about the tokens those builds hold has to change.
 */
type Caller = { phone?: string; customerId?: string }

function callerFromToken(request: NextRequest): Caller | null {
  const header = request.headers.get('authorization') || ''
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : ''
  if (!token) return null

  const secret = process.env.JWT_SECRET
  if (!secret) throw new Error('JWT_SECRET is not set')

  try {
    const claims = jwt.verify(token, secret)
    if (!claims || typeof claims !== 'object') return null

    const phoneClaim = (claims as { phone?: unknown }).phone
    const idClaim = (claims as { customerId?: unknown }).customerId

    const phone = typeof phoneClaim === 'string' && phoneClaim.trim() ? phoneClaim.trim() : undefined
    const customerId =
      typeof idClaim === 'string' && idClaim.trim() ? idClaim.trim() : undefined

    if (!phone && !customerId) return null
    return { phone, customerId }
  } catch {
    return null
  }
}

export async function POST(request: NextRequest) {
  try {
    let caller: Caller | null
    try {
      caller = callerFromToken(request)
    } catch (error) {
      console.error('account delete: cannot verify tokens —', (error as Error).message)
      return NextResponse.json({ success: false, error: 'Server configuration error' }, { status: 500 })
    }

    if (!caller) {
      return NextResponse.json(
        { success: false, error: 'Please sign in again before deleting your account.' },
        { status: 401 }
      )
    }

    await dbConnect()

    // Only the account the token names. The id is preferred when the token
    // carries one, because a Google or Apple signup has a placeholder mobile
    // (google_<sub>) that no phone lookup would ever match.
    let customer = null
    if (caller.customerId) {
      customer = await Customer.findById(caller.customerId).catch(() => null)
    }
    if (!customer && caller.phone) {
      // A number may be stored with or without the country code.
      const bare = caller.phone.replace(/^\+?91/, '')
      customer = await Customer.findOne({
        mobile: { $in: [caller.phone, bare, `+91${bare}`, `91${bare}`] },
      })
    }

    if (!customer) {
      return NextResponse.json({ success: false, error: 'No account found to delete.' }, { status: 404 })
    }

    const Order = (await import('@/models/Order')).default
    const WalletTransaction = (await import('@/models/WalletTransaction')).default
    const Review = (await import('@/models/Review')).default

    // Clothes we are holding, or money that has not been settled, is a reason
    // to finish first -- not a reason to refuse forever. The message says which.
    const active = await Order.countDocuments({ customerId: customer._id, status: { $in: ACTIVE_STATUSES } })
    if (active > 0) {
      return NextResponse.json(
        {
          success: false,
          error:
            active === 1
              ? 'You have an order in progress. Your account can be deleted once it is delivered or cancelled.'
              : `You have ${active} orders in progress. Your account can be deleted once they are delivered or cancelled.`,
        },
        { status: 409 }
      )
    }

    if ((customer.dueAmount || 0) > 0) {
      return NextResponse.json(
        {
          success: false,
          error: `There is an unpaid amount of ₹${customer.dueAmount} on your account. Please clear it before deleting.`,
        },
        { status: 409 }
      )
    }

    // Past orders stay as business records, with the person taken out of them.
    const anonymised = await Order.updateMany(
      { customerId: customer._id },
      {
        $set: {
          customerDeleted: true,
          pickupAddress: { street: 'Deleted', city: '', state: '', pincode: '' },
          deliveryAddress: { street: 'Deleted', city: '', state: '', pincode: '' },
        },
        $unset: { pickupPhotos: '', pickupNotes: '', specialInstructions: '' },
      }
    )

    const [wallet, reviews] = await Promise.all([
      WalletTransaction.deleteMany({ customerId: customer._id }),
      Review.deleteMany({ customerId: customer._id }),
    ])

    await Customer.findByIdAndDelete(customer._id)

    console.log(
      // The id, not the number: a number in the log is a person, and this
      // line outlives the record it is about.
      `Account deleted (${customer._id}): ${anonymised.modifiedCount} order(s) anonymised, ` +
        `${wallet.deletedCount} wallet record(s) and ${reviews.deletedCount} review(s) removed`
    )

    return NextResponse.json({
      success: true,
      message: 'Your account has been deleted.',
    })
  } catch (error) {
    console.error('Account deletion failed:', error)
    return NextResponse.json({ success: false, error: 'Could not delete the account. Please try again.' }, { status: 500 })
  }
}
