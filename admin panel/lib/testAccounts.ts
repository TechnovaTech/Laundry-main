/**
 * Demo accounts for app-store review.
 *
 * Apple and Google both require a working sign-in for a reviewer who has no
 * Indian phone number and cannot receive our SMS. These numbers skip the SMS
 * entirely and always accept one fixed code.
 *
 * `+919999999999` was already wired into send-otp and verify-otp by hand for
 * the Play Store review. That number is still here, so nothing about the
 * builds already on people's phones changes; the list simply grew a second
 * entry for the Captain app, which needs its own account.
 *
 * Numbers are matched on their last ten digits, so `9999999999`,
 * `+919999999999` and `919999999999` all resolve to the same account however
 * the app happens to format what it sends.
 *
 * Keep this list short, and keep the accounts behind it free of anything real:
 * anyone who knows a number on it can sign in as it.
 */

const DEMO_MOBILES = new Set([
  '9999999999', // customer app  — "Demo Customer"
  '9999999998', // Captain app   — "Demo Captain"
]);

/** The one code every demo number accepts. */
export const DEMO_OTP = '123456';

/** The ten digits we store in `Customer.mobile` / `Partner.mobile`. */
export function demoMobile(phone: unknown): string | null {
  if (typeof phone !== 'string') return null;
  const last10 = phone.replace(/\D/g, '').slice(-10);
  return DEMO_MOBILES.has(last10) ? last10 : null;
}

/** True when this number should bypass the SMS and accept DEMO_OTP. */
export function isDemoPhone(phone: unknown): boolean {
  return demoMobile(phone) !== null;
}
