import { NextRequest, NextResponse } from 'next/server'
import jwt from 'jsonwebtoken'
import dbConnect from '@/lib/mongodb'
import Partner from '@/models/Partner'
import { jwtSecret } from '@/lib/auth'

/**
 * Deletes the signed-in captain's own account.
 *
 * The customer app has had this since Apple asked for it under guideline
 * 5.1.1(v); the Captain app never did, so the same rejection was waiting for
 * it the moment it was submitted. This is the matching route.
 *
 * It authenticates from the token rather than taking an id from the caller.
 * /api/mobile/partners/[id] takes an id in the path and asks nothing, so a
 * delete built on that would let anybody erase anybody.
 *
 * The two ways into the Captain app issue different claims, so both are read:
 *
 *   phone + OTP     { phone, role }
 *   Google sign-in  { partnerId, email }
 *
 * Orders are kept. The work was done and has to be accounted for; the order
 * simply stops pointing at a person.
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

type Caller = { phone?: string; partnerId?: string }

function callerFromToken(request: NextRequest): Caller | null {
  const header = request.headers.get('authorization') || ''
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : ''
  if (!token) return null

  try {
    const claims = jwt.verify(token, jwtSecret())
    if (!claims || typeof claims !== 'object') return null

    const phoneClaim = (claims as { phone?: unknown }).phone
    const idClaim = (claims as { partnerId?: unknown }).partnerId

    const phone = typeof phoneClaim === 'string' && phoneClaim.trim() ? phoneClaim.trim() : undefined
    const partnerId = typeof idClaim === 'string' && idClaim.trim() ? idClaim.trim() : undefined

    if (!phone && !partnerId) return null
    return { phone, partnerId }
  } catch {
    return null
  }
}

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 200,
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    },
  })
}

export async function POST(request: NextRequest) {
  try {
    let caller: Caller | null
    try {
      caller = callerFromToken(request)
    } catch (error) {
      console.error('partner delete: cannot verify tokens —', (error as Error).message)
      return NextResponse.json({ success: false, error: 'Server configuration error' }, { status: 500 })
    }

    if (!caller) {
      return NextResponse.json(
        { success: false, error: 'Please sign in again before deleting your account.' },
        { status: 401 }
      )
    }

    await dbConnect()

    // The id first: a captain who signed up with Google has a placeholder
    // mobile (google_<sub>) that no phone lookup would match.
    let partner = null
    if (caller.partnerId) {
      partner = await Partner.findById(caller.partnerId).catch(() => null)
    }
    if (!partner && caller.phone) {
      const bare = caller.phone.replace(/^\+?91/, '')
      partner = await Partner.findOne({
        mobile: { $in: [caller.phone, bare, `+91${bare}`, `91${bare}`] },
      })
    }

    if (!partner) {
      return NextResponse.json({ success: false, error: 'No account found to delete.' }, { status: 404 })
    }

    const Order = (await import('@/models/Order')).default

    // Clothes this captain is still carrying are somebody else's property.
    // Finish the run first -- the message says so rather than just refusing.
    const active = await Order.countDocuments({
      partnerId: partner._id,
      status: { $in: ACTIVE_STATUSES },
    })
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

    // The orders stay as the business's record of work done; they stop
    // pointing at this captain. $unset rather than a tombstone id, because
    // every screen already renders an unassigned order correctly.
    const unlinked = await Order.updateMany({ partnerId: partner._id }, { $unset: { partnerId: '' } })

    await Partner.findByIdAndDelete(partner._id)

    console.log(
      `Captain account deleted (${partner._id}): ${unlinked.modifiedCount} past order(s) unlinked`
    )

    return NextResponse.json({ success: true, message: 'Your account has been deleted.' })
  } catch (error) {
    console.error('Partner account deletion failed:', error)
    return NextResponse.json(
      { success: false, error: 'Could not delete the account. Please try again.' },
      { status: 500 }
    )
  }
}
