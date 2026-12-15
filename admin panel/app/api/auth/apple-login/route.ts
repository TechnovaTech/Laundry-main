import { NextRequest, NextResponse } from 'next/server';
import appleSignin from 'apple-signin-auth';
import dbConnect from '@/lib/mongodb';
import Customer from '@/models/Customer';
import Partner from '@/models/Partner';
import jwt from 'jsonwebtoken';
import { jwtSecret } from '@/lib/auth';

/**
 * One bundle id per app, and a token is checked against the one for the role
 * it claims -- never against both.
 *
 * Accepting either would let a token minted in the customer app sign somebody
 * in as a captain, which is a different app with a different job and access to
 * other people's addresses. Apple puts the bundle id in the token's audience
 * so exactly this can be told apart.
 */
const APPLE_BUNDLE_IDS: Record<string, string> = {
  customer: 'com.acsgroup.urbansteam.customer',
  // iOS only. The Android app is still com.urbansteam.partner.
  partner: 'com.urbansteam.partnerapp',
};

export async function OPTIONS(request: NextRequest) {
  return new NextResponse(null, {
    status: 200,
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    },
  });
}

export async function POST(request: NextRequest) {
  try {
    const { identityToken, role } = await request.json();

    if (!identityToken) {
      return NextResponse.json(
        { success: false, error: 'No identity token provided' },
        { status: 400 }
      );
    }

    const bundleId = APPLE_BUNDLE_IDS[role as string];
    if (!bundleId) {
      return NextResponse.json(
        { success: false, error: 'Invalid role' },
        { status: 400 }
      );
    }

    // Verify the Apple identity token against Apple's public keys
    let applePayload: any;
    try {
      applePayload = await appleSignin.verifyIdToken(identityToken, {
        audience: bundleId,
        ignoreExpiration: false,
      });
    } catch (verifyError) {
      console.error('Apple token verification failed:', verifyError);
      return NextResponse.json(
        { success: false, error: 'Invalid Apple identity token' },
        { status: 400 }
      );
    }

    const sub: string = applePayload.sub;
    // Apple only provides name/email on the first sign-in; fall back to empty string
    const email: string = applePayload.email || '';
    // The `name` claim is not part of the standard Apple JWT payload —
    // it is sent separately in the authorization response. The backend
    // receives only the identity token, so name defaults to empty string
    // on all sign-ins after the first (handled by the client sending it).
    const name: string = applePayload.name || '';

    await dbConnect();

    // A captain signing in with Apple. Separate from the customer path below
    // because they are different records in different collections -- the same
    // person could legitimately be both, and must not become one account.
    //
    // The Captain app needs this for the same reason the customer app does:
    // guideline 4.8 says an app offering a third-party sign-in has to offer
    // one that keeps the email private too.
    if (role === 'partner') {
      let partner = await Partner.findOne({ appleId: sub });
      let isNewPartner = false;

      if (!partner) {
        partner = await Partner.create({
          // `name` and `mobile` are required on the model. Apple sends a name
          // only on the very first sign-in and often no email at all, so both
          // start as placeholders; the captain fills them in on the profile
          // screen, which KYC makes them visit before they can work anyway.
          name: name || 'Captain',
          email,
          appleId: sub,
          mobile: `apple_${sub}`,
          isActive: true,
        });
        isNewPartner = true;
      }

      const partnerToken = jwt.sign(
        { partnerId: partner._id, email: partner.email },
        jwtSecret(),
        { expiresIn: '30d' }
      );

      return NextResponse.json({
        success: true,
        data: {
          partnerId: partner._id,
          name: partner.name,
          email: partner.email,
          kycStatus: partner.kycStatus,
          // The profile is unfinished while the mobile is still the
          // placeholder, which is how the Google path decides this too.
          isNewUser: isNewPartner || String(partner.mobile || '').startsWith('apple_'),
        },
        token: partnerToken,
      });
    }

    let customer = await Customer.findOne({ appleId: sub });
    let isNewUser = false;

    if (!customer) {
      customer = await Customer.create({
        name,
        email,
        appleId: sub,
        mobile: `apple_${sub}`,
        address: [],
        paymentMethods: [],
        walletBalance: 0,
      });
      isNewUser = true;
    }

    const token = jwt.sign(
      { customerId: customer._id, email: customer.email },
      jwtSecret(),
      { expiresIn: '30d' }
    );

    return NextResponse.json({
      success: true,
      data: {
        customerId: customer._id,
        name: customer.name,
        email: customer.email,
        isNewUser,
      },
      token,
    });
  } catch (error) {
    console.error('Apple login error:', error);
    return NextResponse.json(
      { success: false, error: 'Apple login failed' },
      { status: 500 }
    );
  }
}
