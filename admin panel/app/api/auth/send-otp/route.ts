import { NextResponse } from 'next/server';
import { saveOtp, pendingCount, canSendOtp, noteOtpSent } from '@/lib/otpStore';
import { IndoriSmsService } from '@/lib/indoriSms';
import { isDemoPhone, DEMO_OTP } from '@/lib/testAccounts';

export async function POST(request: Request) {
  try {
    const { phone } = await request.json();

    if (!phone) {
      return NextResponse.json({ success: false, error: 'Phone number is required' }, { status: 400 });
    }

    // The app-store review accounts, handled before anything else. No SMS goes
    // out for these, so there is nothing to meter, and a reviewer retrying the
    // screen a few times must never be locked out by the rate limit below.
    if (isDemoPhone(phone)) {
      saveOtp(phone, DEMO_OTP);
      console.log('Demo review number used the fixed code');
      return NextResponse.json({
        success: true,
        message: 'OTP sent successfully',
      });
    }

    // One number, a handful of codes an hour. Every send is a real billable SMS
    // through Indori, and without a cap the same number can be pestered on
    // repeat by anyone who knows it.
    const allowance = canSendOtp(phone);
    if (!allowance.ok) {
      const wait = allowance.retryAfterSeconds;
      return NextResponse.json(
        {
          success: false,
          error:
            allowance.reason === 'too_soon'
              ? `Please wait ${wait} seconds before asking for another code.`
              : `Too many codes requested for this number. Please try again in ${Math.ceil(wait / 60)} minutes.`,
          retryAfterSeconds: wait,
        },
        { status: 429, headers: { 'Retry-After': String(wait) } }
      );
    }

    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    saveOtp(phone, otp);
    noteOtpSent(phone);

    // Send OTP via Indori SMS
    const smsResult = await IndoriSmsService.sendOTP(phone, otp);

    // The code is never written to the log. It used to be printed in full, so
    // anyone who could read the server log could sign in as whoever had just
    // asked for one.
    console.log(
      `OTP sent to ${String(phone).slice(0, -4)}**** - SMS ${smsResult ? 'ok' : 'failed'}, ${pendingCount()} pending`
    );

    return NextResponse.json({
      success: true,
      message: smsResult ? 'OTP sent successfully' : 'OTP generated (SMS failed)'
    });
  } catch (error: any) {
    console.error('Send OTP error:', error);
    return NextResponse.json({
      success: false,
      error: error.message || 'Failed to send OTP'
    }, { status: 500 });
  }
}
