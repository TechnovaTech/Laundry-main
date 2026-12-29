import { NextRequest, NextResponse } from 'next/server';
import { ObjectId } from 'mongodb';
import { connectToDatabase } from '@/lib/mongodb';

/**
 * When this account was created, so we never hand somebody a broadcast that
 * went out before they existed. Falls back to the id's own timestamp, because
 * records written straight through the native driver can have no createdAt.
 * Returns null when we genuinely cannot tell -- the caller then shows
 * everything, which is the behaviour this route always had.
 */
async function signupDate(
  db: any,
  collection: 'customers' | 'partners',
  id: string | null
): Promise<Date | null> {
  if (!id || !ObjectId.isValid(id)) return null;
  try {
    const _id = new ObjectId(id);
    const account = await db
      .collection(collection)
      .findOne({ _id }, { projection: { createdAt: 1 } });
    if (!account) return null;
    const stamped = account.createdAt ? new Date(account.createdAt) : null;
    if (stamped && !isNaN(stamped.getTime())) return stamped;
    return _id.getTimestamp();
  } catch {
    return null;
  }
}

/**
 * When a notification was sent.
 *
 * `sentAt` is a BSON Date on some documents and an ISO string on others -- the
 * admin screen posts `new Date().toISOString()`, while seeds write real Dates.
 * Comparing those in the query itself silently drops every string one, since
 * BSON sorts strings below dates, so the comparison is done here instead.
 */
function sentTime(notification: any): Date | null {
  const raw = notification.sentAt ?? notification.createdAt;
  if (!raw) return null;
  const date = new Date(raw);
  return isNaN(date.getTime()) ? null : date;
}

export async function GET(request: NextRequest) {
  try {
    const { db } = await connectToDatabase();
    const { searchParams } = new URL(request.url);
    const audience = searchParams.get('audience'); // 'customers' or 'partners'
    const customerId = searchParams.get('customerId'); // specific customer ID
    const partnerId = searchParams.get('partnerId'); // specific partner ID

    if (!audience || !['customers', 'partners'].includes(audience)) {
      return NextResponse.json(
        { success: false, error: 'Valid audience parameter required (customers or partners)' },
        { status: 400 }
      );
    }

    const forCustomers = audience === 'customers';

    // Build query for notifications
    let query: any = {
      status: 'sent',
      $or: [
        { audience: forCustomers ? 'Customers' : 'Partners' },
        { audience: 'Both' }
      ]
    };

    // If customerId is provided, also include notifications targeted to that specific customer
    if (customerId && forCustomers) {
      query.$or.push({ targetCustomerId: customerId });
    }

    // Fetch notifications for the specific audience or 'Both'
    const notifications = await db.collection('notifications')
      .find(query)
      .sort({ sentAt: -1 })
      .limit(200)
      .toArray();

    /*
     * A broadcast that went out before this account existed is not this
     * person's news. Every new install was being handed the whole history on
     * first open, which is what the client saw. Anything aimed at this account
     * by id is kept whatever its date, and an account we cannot date keeps
     * seeing everything, so nothing changes for the builds already shipped.
     */
    const joined = await signupDate(
      db,
      forCustomers ? 'customers' : 'partners',
      forCustomers ? customerId : partnerId
    );

    const own = notifications.filter((notification: any) => {
      if (customerId && notification.targetCustomerId === customerId) return true;
      if (!joined) return true;
      const sent = sentTime(notification);
      // No usable date: show it. Hiding something that might be current is the
      // worse of the two mistakes.
      return !sent || sent.getTime() >= joined.getTime();
    });

    // Transform notifications for mobile app format
    const mobileNotifications = own.slice(0, 50).map((notification: any) => ({
      id: notification._id.toString(),
      title: notification.title,
      message: notification.message,
      timestamp: notification.sentAt,
      read: false, // Default to unread for new notifications
      type: forCustomers ? 'order' : 'pickup' // Default type based on audience
    }));

    return NextResponse.json({
      success: true,
      data: mobileNotifications
    });
  } catch (error) {
    console.error('Failed to fetch mobile notifications:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to fetch notifications' },
      { status: 500 }
    );
  }
}
