/**
 * Builds the two demo accounts the app stores need for review.
 *
 *   cd "/var/www/laundry-admin/admin panel" && node scripts/seed-demo-accounts.js
 *
 * Apple and Google both ask for a working sign-in. A reviewer has no Indian
 * phone number and cannot receive our SMS, so the two numbers below skip the
 * SMS and always accept one fixed code -- see lib/testAccounts.ts, which must
 * list the same numbers.
 *
 *   customer app : 9999999999   OTP 123456   "Demo Customer"
 *   Captain app  : 9999999998   OTP 123456   "Demo Captain"
 *
 * An empty account is not reviewable: the customer needs saved addresses and a
 * believable order history, and the Captain needs an approved KYC plus work
 * waiting in their service pincodes. That is what this fills in.
 *
 * What it touches, and nothing else:
 *   - the customer with mobile 9999999999   (created or updated)
 *   - the customer with mobile 0000000000   (created or updated)
 *   - the partner  with mobile 9999999998   (created or updated)
 *   - orders whose orderId is one of DEMO1..DEMO8, plus their reviews
 *   - wallet rows and notifications tagged `demoSeed: true`
 *
 * It is safe to re-run: every write is keyed on those values, so a second run
 * resets the demo data to the same state and leaves every real customer,
 * partner and order alone. Real orders already belonging to the demo customer
 * are kept, not deleted -- only the DEMO1..DEMO8 rows are rebuilt.
 */
const fs = require('fs')
const path = require('path')
const mongoose = require('mongoose')

const CUSTOMER_MOBILE = '9999999999'
const PARTNER_MOBILE = '9999999998'

/**
 * The orders waiting for the demo Captain belong to a second customer, not to
 * the one a reviewer signs in as.
 *
 * Apple tests "Delete my account" (guideline 5.1.1 v), and
 * /api/mobile/account/delete refuses while an order is in progress -- we are
 * either holding the clothes or owed the money. If the Captain's pickup and
 * delivery sat on the reviewer's own account, that refusal is exactly what
 * they would hit, on the one submission meant to clear that rejection. Split
 * in two, the account they sign in as holds only finished orders and deletes
 * on the first tap, and the Captain app still has work to show.
 *
 * All zeroes is not a dialable number and is not in the OTP allowlist, so
 * nobody can sign in as it and the Call button on the Captain's pickup card
 * cannot reach a real person.
 */
const JOB_CUSTOMER_MOBILE = '0000000000'
const DEMO_ORDER_IDS = [
  'DEMO1',
  'DEMO2',
  'DEMO3',
  'DEMO4',
  'DEMO5',
  'DEMO6',
  'DEMO7',
  'DEMO8',
]

/** Reads MONGODB_URI out of the env file; `dotenv` is not a dependency here. */
function mongoUri() {
  if (process.env.MONGODB_URI) return process.env.MONGODB_URI
  for (const name of ['.env.local', '.env.production', '.env']) {
    try {
      const env = fs.readFileSync(path.join(process.cwd(), name), 'utf8')
      const match = env.match(/^\s*MONGODB_URI\s*=\s*(.+)$/m)
      if (match) return match[1].trim().replace(/^["']|["']$/g, '')
    } catch (error) {
      // Try the next name.
    }
  }
  return 'mongodb://localhost:27017/laundry'
}

const DAY = 24 * 60 * 60 * 1000

/** A date `daysAgo` days back, at a given wall-clock time. */
function at(daysAgo, hour = 10, minute = 0) {
  const d = new Date(Date.now() - daysAgo * DAY)
  d.setHours(hour, minute, 0, 0)
  return d
}

/**
 * A placeholder KYC document. The real ones are photographs stored as base64
 * in the document; this is a drawn panel, so the admin panel and the Captain
 * app both have something to render without any real person's ID in the
 * database.
 */
function docImage(label) {
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="400">' +
    '<rect width="640" height="400" fill="#f3f4f6"/>' +
    '<rect x="16" y="16" width="608" height="368" fill="none" stroke="#452D9B" stroke-width="4"/>' +
    '<text x="320" y="175" font-family="Arial,Helvetica,sans-serif" font-size="40" font-weight="bold" fill="#452D9B" text-anchor="middle">DEMO DOCUMENT</text>' +
    '<text x="320" y="235" font-family="Arial,Helvetica,sans-serif" font-size="28" fill="#6b7280" text-anchor="middle">' + label + '</text>' +
    '<text x="320" y="300" font-family="Arial,Helvetica,sans-serif" font-size="20" fill="#9ca3af" text-anchor="middle">Not a real identity document</text>' +
    '</svg>'
  return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg)
}

// Both addresses sit in pincodes the live hub serves, so an order placed from
// either one is routed and picked up exactly as a real one would be.
const HOME = {
  street: '12, 3rd Cross, Nehru Road, R T Nagar',
  city: 'Bengaluru',
  state: 'Karnataka',
  pincode: '560032',
  latitude: 13.0206,
  longitude: 77.594,
}

const WORK = {
  street: 'Flat 402, Ashwini Residency, Hebbal',
  city: 'Bengaluru',
  state: 'Karnataka',
  pincode: '560024',
  latitude: 13.0358,
  longitude: 77.5912,
}

/**
 * The demo jobs sit in a service pincode nothing else uses.
 *
 * Two real captains cover 560032. If the two jobs waiting for the demo Captain
 * were in their area, one of them could claim DEMO5 mid-review and leave an
 * Apple reviewer staring at an empty pickup list. In a pincode of its own
 * nobody else serves, that cannot happen. The street, city and map pin are the
 * customer's real home address, so the order reads the same on screen.
 *
 * It is deliberately NOT added to ServiceableArea -- no real customer should be
 * able to order from it.
 *
 * It is also the demo Captain's ONLY service pincode, which matters because the
 * numbers and the fixed code are in a public repository: anyone who reads them
 * can sign in as this Captain. Give it a live pincode and that person gets a
 * list of real customers' names, phone numbers and home addresses, and can
 * claim their pickups. Confined to this one pincode, the account can only ever
 * see the six seeded orders.
 */
const DEMO_SERVICE_PINCODE = '560300'
const DEMO_PICKUP = { ...HOME, pincode: DEMO_SERVICE_PINCODE }
const DEMO_DROP = { ...WORK, pincode: DEMO_SERVICE_PINCODE }

function money(items) {
  return items.reduce((sum, item) => sum + item.quantity * item.price, 0)
}

function history(steps) {
  return steps.map(([status, timestamp, updatedBy]) => ({
    status,
    timestamp,
    updatedBy: updatedBy || 'System',
  }))
}

async function main() {
  const uri = mongoUri()
  console.log('Connecting to', uri.replace(/(mongodb(\+srv)?:\/\/[^:]*:)[^@]*@/, '$1***@'))
  await mongoose.connect(uri)
  const db = mongoose.connection.db
  const { ObjectId } = mongoose.Types

  // ---------------------------------------------------------------- the hub
  // The order must land on a hub that really serves these pincodes, or it
  // never reaches the admin panel's processing queue.
  const hub =
    (await db.collection('hubs').findOne({ pincodes: HOME.pincode })) ||
    (await db.collection('hubs').findOne({ isActive: true }))
  if (!hub) throw new Error('No hub found. Add one in Admin > Add-On > Hub first.')
  console.log('Hub:', hub.name, hub.pincodes)

  // ----------------------------------------------------------- the customer
  const customerFields = {
    name: 'Demo Customer',
    mobile: CUSTOMER_MOBILE,
    email: 'demo.customer@urbansteam.in',
    address: [
      { ...HOME, isDefault: true },
      { ...WORK, isDefault: false },
    ],
    // A saved method is only a hint about which sheet Razorpay should open.
    // No card number and no CVV: the schema no longer carries them.
    paymentMethods: [
      { type: 'UPI', upiId: 'demo@upi', isPrimary: true, addedAt: at(60) },
    ],
    walletBalance: 500,
    dueAmount: 0,
    referralCodes: [{ code: 'DEM0001', used: false, createdAt: at(60) }],
    // Cleared so a reviewer can try any voucher on the home screen.
    usedVouchers: [],
    isActive: true,
    updatedAt: new Date(),
  }

  await db.collection('customers').updateOne(
    { mobile: CUSTOMER_MOBILE },
    { $set: customerFields, $setOnInsert: { createdAt: at(60), totalOrders: 0, totalSpend: 0 } },
    { upsert: true }
  )
  const customer = await db.collection('customers').findOne({ mobile: CUSTOMER_MOBILE })
  console.log('Customer:', customer.name, String(customer._id))

  // ----------------------------------------- the customer behind the jobs
  await db.collection('customers').updateOne(
    { mobile: JOB_CUSTOMER_MOBILE },
    {
      $set: {
        name: 'Demo Customer 2',
        mobile: JOB_CUSTOMER_MOBILE,
        email: 'demo.orders@urbansteam.in',
        address: [{ ...DEMO_PICKUP, isDefault: true }],
        walletBalance: 0,
        dueAmount: 0,
        isActive: true,
        updatedAt: new Date(),
      },
      $setOnInsert: { createdAt: at(30), totalOrders: 0, totalSpend: 0 },
    },
    { upsert: true }
  )
  const jobCustomer = await db.collection('customers').findOne({ mobile: JOB_CUSTOMER_MOBILE })
  console.log('Job customer:', jobCustomer.name, String(jobCustomer._id))

  // ------------------------------------------------------------ the Captain
  const partnerFields = {
    name: 'Demo Captain',
    mobile: PARTNER_MOBILE,
    // The Captain app sends a partner with no email back to the create-profile
    // screen, so the demo account must have one.
    email: 'demo.captain@urbansteam.in',
    vehicleType: 'Bike',
    vehicleNumber: 'KA 01 DM 0001',
    // Deliberately impossible values. A real Aadhaar never starts with 0, and
    // the admin partner page shows this field unmasked.
    aadharNumber: '0000 0000 0000',
    panNumber: 'DEMOP0000D',
    drivingLicenseNumber: 'DEMO-DL-0001',
    aadharImage: docImage('Aadhaar - Demo Captain'),
    drivingLicenseImage: docImage('Driving Licence - Demo Captain'),
    kycStatus: 'approved',
    kycSubmittedAt: at(45),
    bankDetails: {
      accountHolderName: 'Demo Captain',
      accountNumber: '000000000000',
      ifscCode: 'DEMO0000001',
      bankName: 'Demo Bank',
      branch: 'R T Nagar',
    },
    address: {
      street: '8, 1st Main Road, R T Nagar',
      city: 'Bengaluru',
      state: 'Karnataka',
      // The delivery screen adds this to the service list as well, so it has
      // to be the demo pincode too or real deliveries reappear there.
      pincode: DEMO_SERVICE_PINCODE,
    },
    // The pickup and delivery lists only show orders whose pincode is in here.
    pincodes: [DEMO_SERVICE_PINCODE],
    isVerified: true,
    isActive: true,
    rating: 4.8,
    updatedAt: new Date(),
  }

  await db.collection('partners').updateOne(
    { mobile: PARTNER_MOBILE },
    { $set: partnerFields, $setOnInsert: { createdAt: at(45), totalDeliveries: 0, totalEarnings: 0 } },
    { upsert: true }
  )
  const partner = await db.collection('partners').findOne({ mobile: PARTNER_MOBILE })
  console.log('Captain:', partner.name, String(partner._id), 'KYC', partner.kycStatus)

  // -------------------------------------------------------------- the orders
  const base = {
    customerId: customer._id,
    hub: hub._id,
    pickupAddress: DEMO_PICKUP,
    deliveryAddress: DEMO_PICKUP,
    specialInstructions: '',
    pickupPhotos: [],
  }

  const orders = []

  // 1. Delivered three weeks ago, paid online with a voucher. Gives the
  //    customer an invoice to open and the Captain a completed job.
  {
    const items = [
      { name: 'Shirt (Men)', quantity: 6, price: 15 },
      { name: 'Jeans/Denim (Men)', quantity: 2, price: 20 },
      { name: 'Saree (Cotton / Plain)', quantity: 1, price: 60 },
    ]
    const subtotal = money(items)
    const discount = Math.round(subtotal * 0.1)
    orders.push({
      ...base,
      orderId: 'DEMO1',
      partnerId: partner._id,
      items,
      itemsSubtotal: subtotal,
      discountAmount: discount,
      appliedVoucherCode: 'STEAM10',
      totalAmount: subtotal - discount,
      walletUsed: 0,
      amountPaidOnline: subtotal - discount,
      status: 'delivered',
      paymentStatus: 'paid',
      paymentMethod: 'Online',
      pickupSlot: { date: at(25), timeSlot: '10:00 AM' },
      deliverySlot: { date: at(23), timeSlot: '11:00 AM' },
      reachedLocationAt: at(25, 10, 5),
      pickedUpAt: at(25, 10, 20),
      deliveredToHubAt: at(25, 12, 0),
      hubApprovedAt: at(25, 13, 0),
      ironingAt: at(24, 9, 0),
      processCompletedAt: at(24, 15, 0),
      outForDeliveryAt: at(23, 10, 15),
      deliveredAt: at(23, 11, 20),
      statusHistory: history([
        ['pending', at(25, 9, 30), 'Customer'],
        ['reached_location', at(25, 10, 5), 'Demo Captain'],
        ['picked_up', at(25, 10, 20), 'Demo Captain'],
        ['delivered_to_hub', at(25, 12, 0), 'Demo Captain'],
        ['ready', at(25, 13, 0), 'Admin'],
        ['processing', at(25, 14, 0), 'Admin'],
        ['ironing', at(24, 9, 0), 'Admin'],
        ['process_completed', at(24, 15, 0), 'Admin'],
        ['out_for_delivery', at(23, 10, 15), 'Demo Captain'],
        ['delivered', at(23, 11, 20), 'Demo Captain'],
      ]),
      createdAt: at(25, 9, 30),
      updatedAt: at(23, 11, 20),
    })
  }

  // 2. Delivered last week, part paid from the wallet, and rated. Shows the
  //    wallet actually being spent and the review screen with content in it.
  {
    const items = [
      { name: 'Bed Sheet (Double)', quantity: 2, price: 65 },
      { name: 'Blanket', quantity: 1, price: 70 },
    ]
    const subtotal = money(items)
    orders.push({
      ...base,
      orderId: 'DEMO2',
      partnerId: partner._id,
      items,
      itemsSubtotal: subtotal,
      discountAmount: 0,
      totalAmount: subtotal,
      walletUsed: 50,
      amountPaidOnline: subtotal - 50,
      status: 'delivered',
      paymentStatus: 'paid',
      paymentMethod: 'Online',
      pickupSlot: { date: at(12), timeSlot: '9:30 AM' },
      deliverySlot: { date: at(10), timeSlot: '10:30 AM' },
      reachedLocationAt: at(12, 9, 35),
      pickedUpAt: at(12, 9, 50),
      deliveredToHubAt: at(12, 11, 30),
      hubApprovedAt: at(12, 12, 15),
      ironingAt: at(11, 10, 0),
      processCompletedAt: at(11, 16, 0),
      outForDeliveryAt: at(10, 9, 40),
      deliveredAt: at(10, 10, 45),
      statusHistory: history([
        ['pending', at(12, 9, 0), 'Customer'],
        ['reached_location', at(12, 9, 35), 'Demo Captain'],
        ['picked_up', at(12, 9, 50), 'Demo Captain'],
        ['delivered_to_hub', at(12, 11, 30), 'Demo Captain'],
        ['ready', at(12, 12, 15), 'Admin'],
        ['processing', at(12, 13, 0), 'Admin'],
        ['ironing', at(11, 10, 0), 'Admin'],
        ['process_completed', at(11, 16, 0), 'Admin'],
        ['out_for_delivery', at(10, 9, 40), 'Demo Captain'],
        ['delivered', at(10, 10, 45), 'Demo Captain'],
      ]),
      createdAt: at(12, 9, 0),
      updatedAt: at(10, 10, 45),
    })
  }

  // 3. Being ironed at the hub right now, so the customer app has a live order
  //    to track. Deliberately not in a status either Captain list picks up, so
  //    it cannot get in the way of the two jobs waiting below.
  {
    const items = [
      { name: 'Shirt (Men)', quantity: 4, price: 15 },
      { name: 'Trouser/Pant (Men)', quantity: 3, price: 17 },
    ]
    const subtotal = money(items)
    orders.push({
      ...base,
      orderId: 'DEMO3',
      customerId: jobCustomer._id,
      partnerId: partner._id,
      items,
      itemsSubtotal: subtotal,
      discountAmount: 0,
      totalAmount: subtotal,
      walletUsed: 0,
      amountPaidOnline: subtotal,
      status: 'ironing',
      paymentStatus: 'paid',
      paymentMethod: 'Online',
      pickupSlot: { date: at(1), timeSlot: '10:00 AM' },
      deliverySlot: { date: at(-1), timeSlot: '11:00 AM' },
      reachedLocationAt: at(1, 10, 10),
      pickedUpAt: at(1, 10, 25),
      deliveredToHubAt: at(1, 12, 40),
      hubApprovedAt: at(1, 13, 20),
      ironingAt: at(0, 9, 30),
      statusHistory: history([
        ['pending', at(1, 9, 45), 'Customer'],
        ['reached_location', at(1, 10, 10), 'Demo Captain'],
        ['picked_up', at(1, 10, 25), 'Demo Captain'],
        ['delivered_to_hub', at(1, 12, 40), 'Demo Captain'],
        ['ready', at(1, 13, 20), 'Admin'],
        ['processing', at(1, 14, 0), 'Admin'],
        ['ironing', at(0, 9, 30), 'Admin'],
      ]),
      createdAt: at(1, 9, 45),
      updatedAt: at(0, 9, 30),
    })
  }

  // 4. Finished at the hub and waiting for a delivery run. This is the one the
  //    Captain app lists under Delivery > Pick.
  {
    const items = [
      { name: 'Saree (Silk / Heavy Work)', quantity: 2, price: 80 },
      { name: 'Blouse (Designer)', quantity: 2, price: 30 },
    ]
    const subtotal = money(items)
    const discount = Math.round(subtotal * 0.15)
    orders.push({
      ...base,
      orderId: 'DEMO4',
      customerId: jobCustomer._id,
      deliveryAddress: DEMO_DROP,
      partnerId: partner._id,
      items,
      itemsSubtotal: subtotal,
      discountAmount: discount,
      appliedVoucherCode: 'WEEKEND15',
      totalAmount: subtotal - discount,
      walletUsed: 0,
      amountPaidOnline: subtotal - discount,
      status: 'process_completed',
      paymentStatus: 'paid',
      paymentMethod: 'Online',
      pickupSlot: { date: at(2), timeSlot: '9:00 AM' },
      deliverySlot: { date: at(0), timeSlot: '11:30 AM' },
      reachedLocationAt: at(2, 9, 10),
      pickedUpAt: at(2, 9, 25),
      deliveredToHubAt: at(2, 11, 0),
      hubApprovedAt: at(2, 11, 45),
      ironingAt: at(1, 11, 0),
      processCompletedAt: at(1, 17, 0),
      statusHistory: history([
        ['pending', at(2, 8, 40), 'Customer'],
        ['reached_location', at(2, 9, 10), 'Demo Captain'],
        ['picked_up', at(2, 9, 25), 'Demo Captain'],
        ['delivered_to_hub', at(2, 11, 0), 'Demo Captain'],
        ['ready', at(2, 11, 45), 'Admin'],
        ['processing', at(2, 12, 30), 'Admin'],
        ['ironing', at(1, 11, 0), 'Admin'],
        ['process_completed', at(1, 17, 0), 'Admin'],
      ]),
      createdAt: at(2, 8, 40),
      updatedAt: at(1, 17, 0),
    })
  }

  // 5. A fresh pickup request, unassigned. This is what the Captain app lists
  //    under Today's Pickups -- it only shows pending orders with no partner
  //    on them yet, so leave partnerId off.
  {
    const items = [
      { name: 'T-Shirt (Men)', quantity: 5, price: 15 },
      { name: 'Towel', quantity: 3, price: 25 },
    ]
    const subtotal = money(items)
    const placed = new Date(Date.now() - 2 * 60 * 60 * 1000)
    orders.push({
      ...base,
      orderId: 'DEMO5',
      customerId: jobCustomer._id,
      items,
      itemsSubtotal: subtotal,
      discountAmount: 0,
      totalAmount: subtotal,
      walletUsed: 0,
      amountPaidOnline: subtotal,
      status: 'pending',
      paymentStatus: 'paid',
      paymentMethod: 'Online',
      pickupSlot: { date: at(0), timeSlot: '11:00 AM' },
      deliverySlot: { date: at(-2), timeSlot: '11:00 AM' },
      statusHistory: history([['pending', placed, 'Customer']]),
      createdAt: placed,
      updatedAt: placed,
    })
  }

  // 6. Cancelled by the customer before anyone claimed it, so no fee applies
  //    -- the percentage is only charged once a Captain is on the order.
  {
    const items = [{ name: 'Hoodie', quantity: 2, price: 25 }]
    const subtotal = money(items)
    orders.push({
      ...base,
      orderId: 'DEMO6',
      items,
      itemsSubtotal: subtotal,
      discountAmount: 0,
      totalAmount: subtotal,
      walletUsed: 0,
      amountPaidOnline: 0,
      status: 'cancelled',
      paymentStatus: 'pending',
      paymentMethod: 'COD',
      pickupSlot: { date: at(5), timeSlot: '10:30 AM' },
      cancellationFee: 0,
      cancellationReason: 'Cancelled by customer - plan changed',
      cancelledAt: at(5, 9, 20),
      statusHistory: history([
        ['pending', at(5, 8, 50), 'Customer'],
        ['cancelled', at(5, 9, 20), 'Customer'],
      ]),
      createdAt: at(5, 8, 50),
      updatedAt: at(5, 9, 20),
    })
  }

  // 7 and 8. Two more finished orders, so the history a reviewer scrolls
  //    through reads like an account that has been used for a while. Both sit
  //    on the reviewer's own account and neither is in progress, so they do
  //    not stand in the way of deleting it.
  for (const spec of [
    {
      orderId: 'DEMO7',
      days: 40,
      items: [
        { name: 'Blazer / Coat', quantity: 1, price: 80 },
        { name: 'Shirt (Men)', quantity: 3, price: 15 },
      ],
      voucher: null,
    },
    {
      orderId: 'DEMO8',
      days: 33,
      items: [
        { name: 'Sweaters', quantity: 2, price: 30 },
        { name: 'Dupatta with Starch', quantity: 2, price: 30 },
      ],
      voucher: 'FIRST20',
    },
  ]) {
    const subtotal = money(spec.items)
    const discount = spec.voucher ? Math.round(subtotal * 0.2) : 0
    const d = spec.days
    const order = {
      ...base,
      orderId: spec.orderId,
      partnerId: partner._id,
      items: spec.items,
      itemsSubtotal: subtotal,
      discountAmount: discount,
      totalAmount: subtotal - discount,
      walletUsed: 0,
      amountPaidOnline: subtotal - discount,
      status: 'delivered',
      paymentStatus: 'paid',
      paymentMethod: 'Online',
      pickupSlot: { date: at(d), timeSlot: '10:00 AM' },
      deliverySlot: { date: at(d - 2), timeSlot: '10:30 AM' },
      reachedLocationAt: at(d, 10, 8),
      pickedUpAt: at(d, 10, 22),
      deliveredToHubAt: at(d, 12, 10),
      hubApprovedAt: at(d, 12, 50),
      ironingAt: at(d - 1, 10, 0),
      processCompletedAt: at(d - 1, 16, 30),
      outForDeliveryAt: at(d - 2, 10, 5),
      deliveredAt: at(d - 2, 10, 55),
      statusHistory: history([
        ['pending', at(d, 9, 40), 'Customer'],
        ['reached_location', at(d, 10, 8), 'Demo Captain'],
        ['picked_up', at(d, 10, 22), 'Demo Captain'],
        ['delivered_to_hub', at(d, 12, 10), 'Demo Captain'],
        ['ready', at(d, 12, 50), 'Admin'],
        ['processing', at(d, 13, 30), 'Admin'],
        ['ironing', at(d - 1, 10, 0), 'Admin'],
        ['process_completed', at(d - 1, 16, 30), 'Admin'],
        ['out_for_delivery', at(d - 2, 10, 5), 'Demo Captain'],
        ['delivered', at(d - 2, 10, 55), 'Demo Captain'],
      ]),
      createdAt: at(d, 9, 40),
      updatedAt: at(d - 2, 10, 55),
    }
    if (spec.voucher) order.appliedVoucherCode = spec.voucher
    orders.push(order)
  }

  // Rebuild only the demo rows. Any other order on the demo customer -- left
  // over from earlier testing -- is kept exactly as it is.
  const removedReviews = await db
    .collection('orders')
    .find({ orderId: { $in: DEMO_ORDER_IDS } }, { projection: { _id: 1 } })
    .toArray()
  if (removedReviews.length) {
    await db
      .collection('reviews')
      .deleteMany({ orderId: { $in: removedReviews.map((o) => o._id) } })
  }
  const removed = await db.collection('orders').deleteMany({ orderId: { $in: DEMO_ORDER_IDS } })
  await db.collection('orders').insertMany(orders)
  console.log('Orders: replaced', removed.deletedCount, 'with', orders.length)

  // A rating on the second delivered order, so the reviews screen is not blank.
  const rated = await db.collection('orders').findOne({ orderId: 'DEMO2' })
  const review = {
    orderId: rated._id,
    customerId: customer._id,
    rating: 5,
    comment: 'Clothes came back crisp and on time. The captain called before arriving.',
    status: 'approved',
    createdAt: at(10, 12, 0),
  }
  const inserted = await db.collection('reviews').insertOne(review)
  await db
    .collection('orders')
    .updateOne({ _id: rated._id }, { $set: { reviewId: inserted.insertedId } })

  // ---------------------------------------------------- wallet and totals
  await db.collection('wallettransactions').deleteMany({
    customerId: customer._id,
    demoSeed: true,
  })
  await db.collection('wallettransactions').insertMany([
    {
      customerId: customer._id,
      type: 'balance',
      action: 'increase',
      amount: 550,
      reason: 'Demo account credit for app review',
      previousValue: 0,
      newValue: 550,
      adjustedBy: 'Admin',
      createdAt: at(13),
      demoSeed: true,
    },
    {
      customerId: customer._id,
      type: 'balance',
      action: 'decrease',
      amount: 50,
      reason: 'Used on order DEMO2',
      previousValue: 550,
      newValue: 500,
      adjustedBy: 'System',
      createdAt: at(12, 9, 0),
      demoSeed: true,
    },
  ])

  // Counted from the orders that now exist rather than hardcoded, so the
  // profile totals agree with the history a reviewer can scroll through.
  async function retotal(id) {
    const all = await db
      .collection('orders')
      .find({ customerId: id }, { projection: { status: 1, totalAmount: 1, createdAt: 1 } })
      .toArray()
    const placed = all.filter((o) => o.status !== 'cancelled')
    const delivered = all.filter((o) => o.status === 'delivered')
    await db.collection('customers').updateOne(
      { _id: id },
      {
        $set: {
          totalOrders: placed.length,
          totalSpend: delivered.reduce((sum, o) => sum + (o.totalAmount || 0), 0),
          lastOrderDate: all.map((o) => o.createdAt).sort((a, b) => new Date(b) - new Date(a))[0],
        },
      }
    )
    return placed.length
  }

  const placedCount = await retotal(customer._id)
  await retotal(jobCustomer._id)

  const partnerDeliveries = await db
    .collection('orders')
    .countDocuments({ partnerId: partner._id, status: 'delivered' })
  await db
    .collection('partners')
    .updateOne({ _id: partner._id }, { $set: { totalDeliveries: partnerDeliveries } })

  // ------------------------------------------------------- notifications
  // Addressed to this customer only. A broadcast would reach every real
  // customer on the platform.
  await db.collection('notifications').deleteMany({
    targetCustomerId: String(customer._id),
    demoSeed: true,
  })
  await db.collection('notifications').insertMany([
    {
      title: 'Order DEMO2 delivered',
      message: 'Thanks for using Urban Steam. Tap to rate your order.',
      targetCustomerId: String(customer._id),
      status: 'sent',
      sentAt: at(10, 10, 45),
      demoSeed: true,
    },
    {
      title: 'Order DEMO2 delivered',
      message: 'Thanks for using Urban Steam. Tap to rate your order.',
      targetCustomerId: String(customer._id),
      status: 'sent',
      sentAt: at(10, 10, 45),
      demoSeed: true,
    },
    {
      title: 'Rs.500 added to your wallet',
      message: 'Your wallet credit is ready to use on your next order.',
      targetCustomerId: String(customer._id),
      status: 'sent',
      sentAt: at(13, 11, 0),
      demoSeed: true,
    },
  ])

  // ------------------------------------------------------------- summary
  const ACTIVE = [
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
  const blocking = await db
    .collection('orders')
    .countDocuments({ customerId: customer._id, status: { $in: ACTIVE } })
  const fresh = await db.collection('customers').findOne({ _id: customer._id })

  const summary = await db
    .collection('orders')
    .find({ customerId: customer._id }, { projection: { orderId: 1, status: 1, totalAmount: 1 } })
    .sort({ createdAt: -1 })
    .toArray()

  console.log('')
  console.log('Customer 9999999999 / OTP 123456 -> Demo Customer')
  console.log(
    '  wallet Rs.' + fresh.walletBalance + ', dues Rs.' + fresh.dueAmount + ', orders ' + placedCount
  )
  console.log('Captain  9999999998 / OTP 123456 -> Demo Captain (KYC approved)')
  console.log('  pincodes ' + partnerFields.pincodes.join(', ') + ', deliveries ' + partnerDeliveries)
  console.log('')
  console.log('Order history on the account a reviewer signs in as:')
  for (const o of summary) {
    console.log('  ' + o.orderId.padEnd(8) + String(o.status).padEnd(20) + 'Rs.' + o.totalAmount)
  }
  console.log('')
  console.log('Waiting for the Captain: DEMO5 (pickup), DEMO4 (delivery)')
  console.log(
    'Delete my account: ' +
      (blocking === 0 && (fresh.dueAmount || 0) === 0
        ? 'works on the first tap (nothing in progress, no dues)'
        : 'WOULD BE REFUSED -- ' + blocking + ' order(s) in progress, Rs.' + fresh.dueAmount + ' due')
  )

  await mongoose.disconnect()
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
