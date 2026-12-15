"use client";
import { useState, useEffect } from "react";
import { AUTH_CHANGED } from '@/hooks/useAuthId';
import { useRouter } from "next/navigation";
import { API_URL } from '@/config/api';

export default function ProfilePage() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [showDelete, setShowDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [partnerData, setPartnerData] = useState({
    name: "",
    mobile: "",
    email: "",
    kycStatus: "",
    profileImage: ""
  });

  useEffect(() => {
    fetchPartnerData();
  }, []);

  const fetchPartnerData = async () => {
    try {
      const partnerId = localStorage.getItem("partnerId");
      if (!partnerId) {
        router.push("/login");
        return;
      }

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 10000);

      const response = await fetch(`${API_URL}/api/mobile/partners/${partnerId}`, {
        signal: controller.signal
      });
      clearTimeout(timeoutId);

      if (response.ok) {
        const result = await response.json();
        if (result.success && result.data) {
          const data = result.data;
          setPartnerData({
            name: data.name || "",
            mobile: data.mobile || "",
            email: data.email || "",
            kycStatus: data.kycStatus || "pending",
            profileImage: data.profileImage || ""
          });
        }
      } else {
        console.error(`API Error: ${response.status}`);
      }
    } catch (error) {
      if (error.name !== 'AbortError') {
        console.error("Error fetching partner data:", error);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleProfileImageUpload = async (e) => {
    const file = e.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const partnerId = localStorage.getItem("partnerId");
        const response = await fetch(`${API_URL}/api/mobile/partners/${partnerId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ profileImage: event.target.result })
        });

        if (response.ok) {
          fetchPartnerData();
        }
      } catch (error) {
        console.error("Failed to update profile image:", error);
      }
    };
    reader.readAsDataURL(file);
  };

  // Clear everything belonging to this captain, not just the id and token, so the
  // next person to sign in on this device cannot inherit the previous one's data.
  const clearStoredAccount = () => {
    const keys = [
      "partnerId", "authToken", "partnerMobile",
      "partner_notifications", "partner_read_notifications", "partner_deleted_notifications",
    ];
    try {
      keys.forEach((key) => localStorage.removeItem(key));
      sessionStorage.clear();
      // Stop the order monitor now rather than on its next read, so it cannot
      // make one more call under the captain who just left.
      window.dispatchEvent(new Event(AUTH_CHANGED));
    } catch (error) {
      console.error("Could not fully clear stored data:", error);
    }
  };

  const handleLogout = () => {
    clearStoredAccount();
    router.push("/");
  };

  // Apple requires an app that lets people make an account to let them delete
  // it from inside the app, with no email or phone call in the way
  // (guideline 5.1.1(v)). The server decides whose account this is from the
  // sign-in token, so a request can only ever delete the account it belongs to.
  const handleDeleteAccount = async () => {
    setDeleting(true);
    setDeleteError("");
    try {
      const token = localStorage.getItem("authToken") || "";
      const response = await fetch(`${API_URL}/api/mobile/partners/account/delete`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
      const data = await response.json();

      if (!response.ok || !data?.success) {
        setDeleteError(data?.error || "Could not delete your account. Please try again.");
        setDeleting(false);
        return;
      }

      clearStoredAccount();
      router.push("/");
    } catch {
      setDeleteError("We could not reach the server. Please check your connection and try again.");
      setDeleting(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center" suppressHydrationWarning>
        <div className="text-center" suppressHydrationWarning>
          <div className="w-12 h-12 border-4 border-t-transparent rounded-full animate-spin mx-auto mb-4" style={{ borderColor: '#e0d4f7', borderTopColor: 'transparent' }} suppressHydrationWarning></div>
          <p className="text-gray-600">Loading...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="page-content bg-gray-50" suppressHydrationWarning>
      <div className="p-4">
        <button onClick={() => router.back()} className="mb-4 flex items-center gap-2 text-gray-600">
          <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
          </svg>
          <span className="font-semibold">Back</span>
        </button>
        
        <div className="bg-white rounded-lg shadow p-6 mb-4">
          <div className="flex items-center gap-4">
            <div className="relative">
              {partnerData.profileImage ? (
                <img 
                  src={partnerData.profileImage} 
                  alt="Profile" 
                  className="w-20 h-20 rounded-full object-cover border-2" 
                  style={{ borderColor: '#452D9B' }}
                  onError={(e) => {
                    e.currentTarget.style.display = 'none';
                    const fallback = e.currentTarget.nextElementSibling as HTMLElement;
                    if (fallback) fallback.classList.remove('hidden');
                  }}
                />
              ) : null}
              <div className={`w-20 h-20 rounded-full flex items-center justify-center text-3xl font-bold ${partnerData.profileImage ? 'hidden' : ''}`} style={{ backgroundColor: '#f0ebf8', color: '#452D9B' }}>
                {partnerData.name ? partnerData.name.charAt(0).toUpperCase() : 'P'}
              </div>
              <input
                type="file"
                accept="image/*"
                onChange={handleProfileImageUpload}
                className="hidden"
                id="profile-upload"
              />
              <label
                htmlFor="profile-upload"
                className="absolute bottom-0 right-0 w-6 h-6 rounded-full flex items-center justify-center cursor-pointer text-white text-xs"
                style={{ backgroundColor: '#452D9B' }}
              >
                📷
              </label>
            </div>
            <div>
              <h1 className="text-2xl font-bold text-gray-900">{partnerData.name || 'Partner'}</h1>
              <p className="text-gray-600">{partnerData.mobile || 'No mobile'}</p>
              <span className={`px-2 py-1 rounded-full text-xs font-medium ${
                partnerData.kycStatus === "approved" ? "bg-green-100 text-green-800" :
                partnerData.kycStatus === "rejected" ? "bg-red-100 text-red-800" :
                "bg-yellow-100 text-yellow-800"
              }`}>
                KYC: {partnerData.kycStatus?.toUpperCase() || 'PENDING'}
              </span>
            </div>
          </div>
        </div>

      <div className="space-y-4">
        <div 
          onClick={() => router.push("/profile/personal")}
          className="bg-white rounded-lg shadow p-6 flex items-center gap-4 cursor-pointer hover:shadow-lg transition"
        >
          <div className="w-12 h-12 rounded-full flex items-center justify-center" style={{ backgroundColor: '#f0ebf8' }}>
            <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24" style={{ color: '#452D9B' }}>
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
            </svg>
          </div>
          <div className="flex-1">
            <h3 className="text-lg font-semibold text-gray-900">Personal Details</h3>
            <p className="text-sm text-gray-500">View and edit your personal information</p>
          </div>
          <svg className="w-6 h-6 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
          </svg>
        </div>

        <div 
          onClick={() => router.push("/profile/kyc-details")}
          className="bg-white rounded-lg shadow p-6 flex items-center gap-4 cursor-pointer hover:shadow-lg transition"
        >
          <div className="w-12 h-12 bg-green-100 rounded-full flex items-center justify-center">
            <svg className="w-6 h-6 text-green-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
          </div>
          <div className="flex-1">
            <h3 className="text-lg font-semibold text-gray-900">KYC Details</h3>
            <p className="text-sm text-gray-500">Verification documents and status</p>
          </div>
          <div className="flex items-center gap-2">
            <span className={`px-2 py-1 rounded-full text-xs font-medium ${
              partnerData.kycStatus === "approved" ? "bg-green-100 text-green-800" :
              partnerData.kycStatus === "rejected" ? "bg-red-100 text-red-800" :
              "bg-yellow-100 text-yellow-800"
            }`}>
              {partnerData.kycStatus.toUpperCase()}
            </span>
            <svg className="w-6 h-6 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
            </svg>
          </div>
        </div>

        <div 
          onClick={() => router.push("/profile/bank")}
          className="bg-white rounded-lg shadow p-6 flex items-center gap-4 cursor-pointer hover:shadow-lg transition"
        >
          <div className="w-12 h-12 bg-purple-100 rounded-full flex items-center justify-center">
            <svg className="w-6 h-6 text-purple-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z" />
            </svg>
          </div>
          <div className="flex-1">
            <h3 className="text-lg font-semibold text-gray-900">Bank Details</h3>
            <p className="text-sm text-gray-500">Manage your bank account information</p>
          </div>
          <svg className="w-6 h-6 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
          </svg>
        </div>
      </div>

        <div className="mt-4">
          <button
            onClick={handleLogout}
            className="w-full bg-red-600 text-white py-3 rounded-lg font-medium flex items-center justify-center gap-2"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
            </svg>
            Logout
          </button>

          {/* Quieter than Logout on purpose: the destructive one should not be
              the easiest thing on the screen to hit. */}
          <button
            onClick={() => { setDeleteError(""); setShowDelete(true); }}
            className="w-full mt-4 text-sm text-gray-500 hover:text-red-600 underline"
          >
            Delete my account
          </button>
        </div>
      </div>

      {showDelete && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-[60] p-4">
          <div className="bg-white rounded-2xl w-full max-w-sm max-h-[85vh] overflow-y-auto shadow-2xl">
            <div className="p-6">
              <h3 className="text-lg font-bold text-black mb-2">Delete your account?</h3>
              <p className="text-sm text-gray-600 leading-relaxed mb-3">
                This cannot be undone. Your profile, documents and bank details will be
                removed from Urban Steam, and you will no longer receive pickups.
              </p>
              <p className="text-xs text-gray-500 leading-relaxed mb-4">
                If you are carrying an order right now, finish that first &mdash; we will
                tell you if so.
              </p>

              {deleteError && (
                <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-xl px-3 py-2 mb-4">
                  {deleteError}
                </p>
              )}

              <button
                onClick={handleDeleteAccount}
                disabled={deleting}
                className="w-full bg-red-600 disabled:bg-red-300 text-white py-3 rounded-xl font-semibold"
              >
                {deleting ? "Deleting…" : "Yes, delete my account"}
              </button>
              <button
                onClick={() => setShowDelete(false)}
                disabled={deleting}
                className="w-full mt-2 py-3 rounded-xl font-medium text-gray-600"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
