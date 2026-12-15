"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import { GoogleLogin } from '@react-oauth/google';
import { GoogleAuth } from '@codetrix-studio/capacitor-google-auth';
import { SignInWithApple } from '@capacitor-community/apple-sign-in';
import { Capacitor } from '@capacitor/core';
import { API_URL } from '@/config/api';

export default function Login() {
  const [mobile, setMobile] = useState('');
  const [loading, setLoading] = useState(false);
  const router = useRouter();

  const handleGoogleLogin = async (credentialResponse: any) => {
    try {
      const response = await fetch(`${API_URL}/api/auth/google-login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ 
          credential: credentialResponse.credential,
          role: 'partner'
        })
      });
      const data = await response.json();
      console.log('Google login response:', data);
      if (data.success) {
        console.log('isNewUser:', data.data.isNewUser);
        localStorage.setItem('partnerId', data.data.partnerId);
        localStorage.setItem('authToken', data.token);
        
        // Redirect based on isNewUser flag
        if (data.data.isNewUser === true) {
          console.log('NEW USER - Redirecting to profile/create');
          router.push('/profile/create');
        } else {
          console.log('EXISTING USER - Redirecting to pickups');
          router.push('/pickups');
        }
      } else {
        alert(data.error || 'Google login failed');
      }
    } catch (error) {
      console.error('Google login failed:', error);
      alert('Network error. Please try again.');
    }
  };

  const handleGoogleLoginMobile = async () => {
    try {
      console.log('Starting Google Sign-In...');
      
      // Check if GoogleAuth is already initialized
      if (!(window as any).googleAuthInitialized) {
        console.log('GoogleAuth not initialized, initializing now...');
        await GoogleAuth.initialize({
          // iOS needs its own client ID; any other one crashes the sign-in.
          clientId: Capacitor.getPlatform() === 'ios'
            ? '514222866895-djikt4rtlktpb3brq7oen1jsr8no3to9.apps.googleusercontent.com'
            : '514222866895-13bj0clqdvkihfpockb9bmkn9ufbvinf.apps.googleusercontent.com',
          scopes: ['profile', 'email'],
          grantOfflineAccess: true,
        });
        (window as any).googleAuthInitialized = true;
      }
      
      const result = await GoogleAuth.signIn();
      console.log('Google sign-in result:', result);
      
      if (!result?.authentication?.idToken) {
        alert('Failed to get authentication token from Google');
        return;
      }
      
      console.log('Sending to backend...');
      const response = await fetch(`${API_URL}/api/auth/google-login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ 
          idToken: result.authentication.idToken,
          role: 'partner'
        })
      });
      const data = await response.json();
      console.log('Backend response:', data);
      
      if (data.success) {
        localStorage.setItem('partnerId', data.data.partnerId);
        localStorage.setItem('authToken', data.token);
        router.push(data.data.isNewUser ? '/profile/create' : '/pickups');
      } else {
        alert('Login failed: ' + (data.error || 'Unknown error'));
      }
    } catch (error: any) {
      console.error('Google Sign-In Error:', error);
      alert('Google Sign-In Error: ' + (error?.message || 'Something went wrong'));
    }
  };

  /**
   * Sign in with Apple, iOS only.
   *
   * Guideline 4.8: an app offering a third-party sign-in has to offer one
   * that limits what is collected to a name and an email and lets people keep
   * that email private. The Captain app offered Google and nothing else, so
   * it would have been rejected on this the moment it was reviewed.
   */
  const handleAppleSignIn = async () => {
    try {
      const result = await SignInWithApple.authorize({
        clientId: 'com.urbansteam.partnerapp',
        redirectURI: 'https://urbansteam.in',
        scopes: 'name email',
        state: '',
        nonce: '',
      });

      const identityToken = result?.response?.identityToken;
      if (!identityToken) {
        alert('Authentication failed. Please try again.');
        return;
      }

      const response = await fetch(`${API_URL}/api/auth/apple-login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identityToken, role: 'partner' }),
      });
      const data = await response.json();

      if (data.success) {
        localStorage.setItem('partnerId', data.data.partnerId);
        localStorage.setItem('authToken', data.token);
        router.push(data.data.isNewUser ? '/profile/create' : '/pickups');
      } else {
        alert(data.error || 'Apple Sign-In failed');
      }
    } catch (error: any) {
      // Cancelling is not an error worth a dialog.
      const message: string = error?.message || '';
      if (
        error?.code === 1001 ||
        message.toLowerCase().includes('cancel') ||
        message.toLowerCase().includes('dismiss')
      ) {
        return;
      }
      alert('Apple Sign-In error: ' + (message || 'Something went wrong'));
    }
  };

  const handleLogin = async () => {
    if (!mobile || mobile.length !== 10) {
      alert('Please enter a valid 10-digit mobile number');
      return;
    }

    setLoading(true);
    try {
      const phone = `+91${mobile}`;
      const response = await fetch(`${API_URL}/api/auth/send-otp`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone })
      });

      const data = await response.json();
      
      if (data.success) {
        localStorage.setItem("partnerMobile", mobile);
        router.push('/verify');
      } else {
        alert(data.error || "Failed to send OTP");
      }
    } catch (error) {
      alert('Network error. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="pb-6">
      <header className="sticky top-0 bg-white shadow-sm">
        <div className="flex items-center justify-between px-4 py-3" suppressHydrationWarning>
          <Link href="/" className="text-2xl leading-none text-black">←</Link>
          <h2 className="text-lg font-semibold text-black">Login</h2>
          <span className="w-6" />
        </div>
      </header>

      <div className="px-4 pt-6 flex flex-col items-center" suppressHydrationWarning>
        <Image src="/scooter.svg" alt="Delivery Partner" width={220} height={140} />
        <p className="mt-4 text-sm text-gray-500">Sign in to your account.</p>
      </div>

      <div className="px-4 mt-10" suppressHydrationWarning>
        <label className="block text-lg font-medium text-black">Please enter your mobile no :</label>
        <div className="mt-3 relative" suppressHydrationWarning>
          <span className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: '#452D9B' }}>👤</span>
          <input
            className="w-full rounded-xl border pl-9 pr-3 py-3 text-base text-black outline-none focus:ring-2"
            style={{ borderColor: '#b8a7d9' }}
            onFocus={(e) => { e.target.style.borderColor = '#452D9B'; e.target.style.boxShadow = '0 0 0 2px #452D9B'; }}
            onBlur={(e) => { e.target.style.borderColor = '#b8a7d9'; e.target.style.boxShadow = 'none'; }}
            placeholder="Enter your phone no"
            type="tel"
            value={mobile}
            onChange={(e) => setMobile(e.target.value.replace(/\D/g, ''))}
            maxLength={10}
          />
        </div>
        <button 
          onClick={handleLogin}
          disabled={loading}
          className="mt-5 w-full text-white rounded-xl py-3 text-base font-semibold"
          style={!loading ? { background: 'linear-gradient(to right, #452D9B, #07C8D0)' } : { background: '#9ca3af' }}
        >
          {loading ? "Logging in..." : "Login"}
        </button>

        <div className="relative my-4">
          <div className="absolute inset-0 flex items-center">
            <div className="w-full border-t border-gray-300"></div>
          </div>
          <div className="relative flex justify-center text-sm">
            <span className="bg-white px-2 text-gray-500">OR</span>
          </div>
        </div>

        {Capacitor.isNativePlatform() ? (
          <button
            onClick={handleGoogleLoginMobile}
            className="w-full bg-white border-2 border-gray-300 text-gray-700 rounded-xl py-3 text-base font-semibold shadow-lg hover:bg-gray-50 flex items-center justify-center gap-2"
          >
            <svg className="w-5 h-5" viewBox="0 0 24 24">
              <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
              <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
              <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/>
              <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
            </svg>
            Continue with Google
          </button>
        ) : (
          <div className="w-full flex justify-center">
            <GoogleLogin
              onSuccess={handleGoogleLogin}
              onError={() => alert('Google login failed')}
              useOneTap
              theme="outline"
              size="large"
              text="continue_with"
              shape="rectangular"
            />
          </div>
        )}

        {/* Sign in with Apple — iOS only, where the button is required
            alongside Google under guideline 4.8. */}
        {Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'ios' && (
          <button
            onClick={handleAppleSignIn}
            className="w-full mt-3 bg-black text-white rounded-xl py-3 text-base font-semibold shadow-lg flex items-center justify-center gap-2"
          >
            <svg className="w-5 h-5" viewBox="0 0 814 1000" fill="white" xmlns="http://www.w3.org/2000/svg">
              <path d="M788.1 340.9c-5.8 4.5-108.2 62.2-108.2 190.5 0 148.4 130.3 200.9 134.2 202.2-.6 3.2-20.7 71.9-68.7 141.9-42.8 61.6-87.5 123.1-155.5 123.1s-85.5-39.5-164-39.5c-76 0-103.7 40.8-165.9 40.8s-105-57.8-155.5-127.4C46 790.7 0 663 0 541.8c0-207.5 135.4-317.3 269-317.3 70.1 0 128.4 46.4 172.5 46.4 42.8 0 109.6-49 192.5-49 30.8 0 134.2 2.6 198.4 99.2zm-234-181.5c31.1-36.9 53.1-88.1 53.1-139.3 0-7.1-.6-14.3-1.9-20.1-50.6 1.9-110.8 33.7-147.1 75.8-28.5 32.4-55.1 83.6-55.1 135.5 0 7.8 1.3 15.6 1.9 18.1 3.2.6 8.4 1.3 13.6 1.3 45.4 0 102.5-30.4 135.5-71.3z"/>
            </svg>
            Sign in with Apple
          </button>
        )}
      </div>
    </div>
  );
}