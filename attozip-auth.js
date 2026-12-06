/*
 * Attozip website account client.
 * Website sessions are independent from Attozip Studio's one-device login.
 * Multiple browsers/devices may sign in to the same website account.
 * Each browser stores only its opaque web session token and email; passwords
 * and password hashes are never persisted or queried from profiles.
 */
(() => {
  'use strict';

  const SUPABASE_URL = 'https://kbqpqecozrbzwrylqgjc.supabase.co';
  // Supabase publishable key. Never replace this with a service_role/secret key.
  const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_jVxorxYhCwq7fZmf-1UUKA_8Sch_w2Y';

  const EMAIL_STORAGE_KEY = 'attozip_account_email';
  const SESSION_STORAGE_KEY = 'attozip_web_session_token';
  const REQUEST_TIMEOUT_MS = 15000;
  const FUNCTIONS_URL = `${SUPABASE_URL}/functions/v1`;
  let currentPlan = 'free';

  function getRememberedEmail() {
    return (localStorage.getItem(EMAIL_STORAGE_KEY) || '').trim();
  }

  function getSessionToken() {
    return localStorage.getItem(SESSION_STORAGE_KEY) || '';
  }

  function rememberSession(email, token) {
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanToken = String(token || '').trim();
    if (!cleanEmail || !cleanToken) {
      throw new Error('The account service did not return a valid website session. Please try again.');
    }
    localStorage.setItem(EMAIL_STORAGE_KEY, cleanEmail);
    localStorage.setItem(SESSION_STORAGE_KEY, cleanToken);
  }

  function clearRememberedSession() {
    localStorage.removeItem(EMAIL_STORAGE_KEY);
    localStorage.removeItem(SESSION_STORAGE_KEY);
  }

  async function rpc(functionName, payload) {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      const response = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${functionName}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: SUPABASE_PUBLISHABLE_KEY,
          Authorization: `Bearer ${SUPABASE_PUBLISHABLE_KEY}`,
          Accept: 'application/json'
        },
        body: JSON.stringify(payload),
        signal: controller.signal
      });

      const raw = await response.text();
      let body = null;
      if (raw) {
        try { body = JSON.parse(raw); }
        catch { body = null; }
      }

      if (!response.ok) {
        const detail = body && (body.message || body.error_description || body.error || body.details);
        throw new Error(detail || `Account service returned HTTP ${response.status}.`);
      }

      return Array.isArray(body) ? body : [];
    } catch (error) {
      if (error && error.name === 'AbortError') {
        throw new Error('The account service took too long to respond. Please try again.');
      }
      if (error instanceof TypeError) {
        throw new Error('Could not reach Attozip account services. Check your internet connection.');
      }
      throw error;
    } finally {
      window.clearTimeout(timeout);
    }
  }

  function accountError(status, fallback) {
    switch (status) {
      case 'invalid_credentials':
        return 'Incorrect email or password.';
      case 'email_exists':
        return 'An account with this email already exists. Try logging in.';
      case 'invalid_email':
        return 'Enter a valid email address.';
      case 'invalid_password':
        return 'Use a password between 10 and 128 characters.';
      default:
        return fallback || 'The account request could not be completed. Please try again.';
    }
  }

  async function authenticate(functionName, email, password) {
    const cleanEmail = String(email || '').trim().toLowerCase();
    const rows = await rpc(functionName, {
      p_email: cleanEmail,
      p_password: String(password || '')
    });

    if (!rows.length || !rows[0] || typeof rows[0] !== 'object') {
      throw new Error(functionName === 'attozip_web_login'
        ? 'Incorrect email or password.'
        : 'The account service returned an unexpected response.');
    }

    const result = rows[0];
    if (result.status !== 'success' || !result.email || !result.session_token) {
      throw new Error(accountError(result.status));
    }

    rememberSession(result.email, result.session_token);
    currentPlan = String(result.plan || 'free').toLowerCase() === 'pro' ? 'pro' : 'free';
    return { email: result.email, plan: currentPlan };
  }

  async function login(email, password) {
    const cleanEmail = String(email || '').trim().toLowerCase();
    const result = await callAccountOtp('login', {
      email: cleanEmail,
      password: String(password || '')
    });

    if (result.status === 'otp_required') {
      return { otpRequired: true, email: result.email || cleanEmail, plan: String(result.plan || 'free').toLowerCase() === 'pro' ? 'pro' : 'free' };
    }
    if (result.status !== 'success' || !result.email || !result.session_token) {
      throw new Error(accountError(result.status, 'Incorrect email or password.'));
    }
    rememberSession(result.email, result.session_token);
    currentPlan = String(result.plan || 'free').toLowerCase() === 'pro' ? 'pro' : 'free';
    return { email: result.email, plan: currentPlan };
  }

  async function verifyLoginOtp(email, code) {
    const result = await callAccountOtp('verify_login_otp', {
      email: String(email || '').trim().toLowerCase(),
      code: String(code || '').trim()
    });
    if (result.status !== 'success' || !result.email || !result.session_token) {
      throw new Error('The sign-in verification could not be completed. Request a new code and try again.');
    }
    rememberSession(result.email, result.session_token);
    currentPlan = String(result.plan || 'free').toLowerCase() === 'pro' ? 'pro' : 'free';
    return { email: result.email, plan: currentPlan };
  }

  async function requestTwoFactorChange(enabled) {
    return callAccountOtp('request_two_factor_change', {
      enabled: Boolean(enabled),
      session_token: getSessionToken()
    });
  }

  async function verifyTwoFactorChange(enabled, code) {
    return callAccountOtp('verify_two_factor_change', {
      enabled: Boolean(enabled),
      code: String(code || '').trim(),
      email: getRememberedEmail(),
      session_token: getSessionToken()
    });
  }

  async function getSecuritySettings() {
    const sessionToken = getSessionToken();
    if (!sessionToken) throw new Error('Please sign in to view your security settings.');
    const rows = await rpc('attozip_web_security_settings', { p_session_token: sessionToken });
    if (!rows.length || !rows[0] || !rows[0].email) {
      throw new Error('Your website session is no longer valid. Please sign in again.');
    }
    return rows[0];
  }

  async function getPaymentHistory() {
    const sessionToken = getSessionToken();
    if (!sessionToken) throw new Error('Please sign in to view payment history.');
    return rpc('attozip_web_payment_history', { p_session_token: sessionToken });
  }

  async function remoteLogoutStudio() {
    const sessionToken = getSessionToken();
    if (!sessionToken) throw new Error('Please sign in before remotely logging out of Attozip Studio.');

    const rows = await rpc('attozip_web_remote_logout', {
      p_session_token: sessionToken
    });
    if (!rows.length || !rows[0] || !rows[0].success) {
      const status = rows[0]?.status;
      if (status === 'invalid_session') {
        throw new Error('Your website session has expired. Please sign in again.');
      }
      throw new Error('Attozip Studio could not be remotely logged out. Please try again.');
    }
    return rows[0];
  }

  async function callAccountOtp(action, payload = {}) {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const response = await fetch(`${FUNCTIONS_URL}/attozip-account-otp`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: SUPABASE_PUBLISHABLE_KEY,
          Authorization: `Bearer ${SUPABASE_PUBLISHABLE_KEY}`,
          Accept: 'application/json'
        },
        body: JSON.stringify({ action, ...payload }),
        signal: controller.signal
      });
      const raw = await response.text();
      let result = {};
      if (raw) {
        try { result = JSON.parse(raw) || {}; } catch { result = {}; }
      }
      if (!response.ok || result.status === 'error') {
        const messages = {
          email_exists: 'An account with this email already exists. Try logging in.',
          invalid_email: 'Enter a valid email address.',
          invalid_credentials: 'Incorrect email or password.',
          invalid_password: 'Use a password between 10 and 128 characters.',
          invalid_code: 'That code is incorrect. Check the email and try again.',
          expired_code: 'That code has expired. Request a new one.',
          too_many_attempts: 'Too many incorrect attempts. Request a new code.',
          rate_limited: `Please wait ${Math.max(1, Number(result.retry_after_seconds) || 60)} seconds before requesting another code.`,
          invalid_current_password: 'Your current password is incorrect.',
          invalid_recovery_key: 'This recovery key is invalid or has already been used.',
          expired_recovery_key: 'This recovery key has expired. Generate a new one from your account.',
          recovery_key_not_configured: 'Recovery keys are not enabled on the account server yet.',
          invalid_or_expired_token: 'This verification has expired. Please start again.'
        };
        throw new Error(messages[result.status] || result.message || 'The account request could not be completed. Please try again.');
      }
      return result;
    } catch (error) {
      if (error?.name === 'AbortError') throw new Error('The account service took too long to respond. Please try again.');
      if (error instanceof TypeError) throw new Error('Could not reach Attozip account services. Check your internet connection.');
      throw error;
    } finally {
      window.clearTimeout(timeout);
    }
  }

  async function requestSignupOtp(email) {
    const cleanEmail = String(email || '').trim().toLowerCase();
    return callAccountOtp('request_signup_otp', { email: cleanEmail });
  }

  async function verifySignupOtp(email, code) {
    const result = await callAccountOtp('verify_signup_otp', {
      email: String(email || '').trim().toLowerCase(),
      code: String(code || '').trim()
    });
    if (!result.verification_token) throw new Error('Email verification could not be completed. Request a new code.');
    return result.verification_token;
  }

  async function createAccount(email, password, verificationToken) {
    const cleanEmail = String(email || '').trim().toLowerCase();
    const result = await callAccountOtp('complete_signup', {
      email: cleanEmail,
      password: String(password || ''),
      verification_token: String(verificationToken || '')
    });
    if (result.status !== 'success' || !result.email || !result.session_token) {
      throw new Error(accountError(result.status, 'The account could not be created. Please try again.'));
    }
    rememberSession(result.email, result.session_token);
    currentPlan = String(result.plan || 'free').toLowerCase() === 'pro' ? 'pro' : 'free';
    return { email: result.email, plan: currentPlan };
  }

  async function requestPasswordResetOtp(email) {
    return callAccountOtp('request_password_reset_otp', {
      email: String(email || '').trim().toLowerCase()
    });
  }

  async function verifyPasswordResetOtp(email, code) {
    const result = await callAccountOtp('verify_password_reset_otp', {
      email: String(email || '').trim().toLowerCase(),
      code: String(code || '').trim()
    });
    if (!result.verification_token) throw new Error('Email verification could not be completed. Request a new code.');
    return result.verification_token;
  }

  async function resetPassword(email, password, verificationToken) {
    return callAccountOtp('reset_password', {
      email: String(email || '').trim().toLowerCase(),
      password: String(password || ''),
      verification_token: String(verificationToken || '')
    });
  }

  async function createRecoveryKey() {
    const sessionToken = getSessionToken();
    if (!sessionToken) throw new Error('Please sign in before generating a recovery key.');

    const result = await callAccountOtp('create_recovery_key', {
      session_token: sessionToken
    });
    if (result.status !== 'success' || typeof result.recovery_key !== 'string' || !result.recovery_key.trim()) {
      throw new Error(result.message || 'Recovery-key generation is not enabled on the account server yet.');
    }
    return {
      recovery_key: result.recovery_key.trim(),
      created_at: result.created_at || new Date().toISOString()
    };
  }

  async function verifyRecoveryKey(recoveryKey) {
    const key = String(recoveryKey || '').trim();
    if (!key) throw new Error('Choose a valid Attozip recovery-key file.');

    const result = await callAccountOtp('verify_recovery_key', {
      recovery_key: key
    });
    if (result.status !== 'success' || !result.email || !result.verification_token) {
      const messages = {
        invalid_recovery_key: 'This recovery key is invalid or has already been used.',
        expired_recovery_key: 'This recovery key has expired. Generate a new one from your account.',
        recovery_key_not_configured: 'Recovery keys are not enabled on the account server yet.'
      };
      throw new Error(messages[result.status] || result.message || 'The recovery key could not be verified.');
    }
    return {
      email: String(result.email).trim().toLowerCase(),
      verification_token: result.verification_token
    };
  }

  async function verifyCurrentPassword(currentPassword) {
    const result = await callAccountOtp('verify_current_password', {
      current_password: String(currentPassword || ''),
      session_token: getSessionToken()
    });
    if (!result.password_change_token) throw new Error('Your current password could not be verified.');
    return result.password_change_token;
  }

  async function changePassword(newPassword, verificationToken) {
    return callAccountOtp('change_password', {
      new_password: String(newPassword || ''),
      password_change_token: String(verificationToken || ''),
      session_token: getSessionToken()
    });
  }

  // Google Identity Services returns an ID token, not a Google password.
  // The Attozip Edge Function verifies that token and creates the same opaque
  // website session used by email/password login.
  async function googleLogin(credential, intent = 'login') {
    const cleanCredential = String(credential || '').trim();
    const cleanIntent = intent === 'signup' ? 'signup' : 'login';
    if (!cleanCredential) {
      throw new Error('Google did not return an identity token. Please try again.');
    }

    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const response = await fetch(`${FUNCTIONS_URL}/attozip-google-login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: SUPABASE_PUBLISHABLE_KEY,
          Authorization: `Bearer ${SUPABASE_PUBLISHABLE_KEY}`,
          Accept: 'application/json'
        },
        body: JSON.stringify({ credential: cleanCredential, intent: cleanIntent }),
        signal: controller.signal
      });

      const raw = await response.text();
      let result = {};
      if (raw) {
        try { result = JSON.parse(raw) || {}; } catch { result = {}; }
      }

      if (result.status === 'server_not_configured' && Array.isArray(result.missing)) {
        throw new Error(
          `Google sign-in server setup is missing: ${result.missing.join(', ')}. Configure these in Supabase Edge Function secrets.`
        );
      }

      if (result.status === 'otp_required' && result.email) {
        return {
          otpRequired: true,
          email: String(result.email).trim().toLowerCase(),
          plan: String(result.plan || 'free').toLowerCase() === 'pro' ? 'pro' : 'free'
        };
      }

      if (!response.ok || result.status !== 'success' || !result.email || !result.session_token) {
        const messages = {
          account_not_found: 'No Attozip account exists for this Google email. Switch to Create Account to register.',
          account_link_required: 'This email already has an Attozip account, but Google cannot safely verify ownership of this external email. Use your existing Attozip email/password login for now.',
          google_identity_conflict: 'This Google account is already linked to a different Attozip profile. Contact Attozip support.',
          email_not_verified: 'Google could not confirm this email address. Try another Google account.',
          invalid_google_credential: 'Google could not verify your sign-in. Please try again.',
          server_not_configured: 'Google sign-in is not fully configured on the Attozip server yet.',
          account_service_error: 'Attozip account services could not complete Google sign-in. Please try again.',
          rate_limited: 'Please wait before requesting another sign-in code.',
          email_delivery_failed: 'The sign-in verification email could not be sent. Please try again shortly.',
          server_not_configured: 'Email verification is not configured on the sign-in server.'
        };
        throw new Error(messages[result.status] || result.message || 'Google sign-in failed. Please try again.');
      }

      rememberSession(result.email, result.session_token);
      currentPlan = String(result.plan || 'free').toLowerCase() === 'pro' ? 'pro' : 'free';
      return { email: result.email, plan: currentPlan };
    } catch (error) {
      if (error && error.name === 'AbortError') {
        throw new Error('Google sign-in took too long. Please try again.');
      }
      if (error instanceof TypeError) {
        throw new Error('Could not reach Attozip account services. Check your internet connection.');
      }
      throw error;
    } finally {
      window.clearTimeout(timeout);
    }
  }

  async function resume() {
    const email = getRememberedEmail();
    const sessionToken = getSessionToken();
    if (!email || !sessionToken) {
      clearRememberedSession();
      currentPlan = 'free';
      return { status: 'signed_out', email: '' };
    }

    try {
      const rows = await rpc('attozip_web_resume', {
        p_session_token: sessionToken
      });

      if (rows.length && rows[0] && rows[0].email) {
        const accountEmail = String(rows[0].email).trim().toLowerCase();
        localStorage.setItem(EMAIL_STORAGE_KEY, accountEmail);
        currentPlan = String(rows[0].plan || 'free').toLowerCase() === 'pro' ? 'pro' : 'free';
        return { status: 'valid', email: accountEmail, plan: currentPlan };
      }

      clearRememberedSession();
      currentPlan = 'free';
      return { status: 'invalid', email: '' };
    } catch (error) {
      // A network failure is not proof that the server-side session expired.
      // Keep the opaque token so the browser can retry when it reconnects.
      return { status: 'unavailable', email, error };
    }
  }

  async function getDashboardProfile() {
    const sessionToken = getSessionToken();
    if (!sessionToken) {
      throw new Error('Please sign in to view your Attozip account dashboard.');
    }

    const rows = await rpc('attozip_web_dashboard', {
      p_session_token: sessionToken
    });

    if (!rows.length || !rows[0] || !rows[0].email) {
      clearRememberedSession();
      currentPlan = 'free';
      throw new Error('Your website session is no longer valid. Please sign in again.');
    }

    const profile = rows[0];
    currentPlan = String(profile.plan || 'free').toLowerCase() === 'pro' ? 'pro' : 'free';
    return profile;
  }

  async function deleteLifetimeLicense() {
    const sessionToken = getSessionToken();
    if (!sessionToken) {
      throw new Error('Please sign in before deleting your licence.');
    }

    const rows = await rpc('attozip_web_delete_license', {
      p_session_token: sessionToken
    });

    if (!rows.length || !rows[0]) {
      throw new Error('The licence service returned an unexpected response.');
    }

    const result = rows[0];
    if (result.success) currentPlan = 'free';
    return result;
  }

  async function logout() {
    const sessionToken = getSessionToken();
    if (!sessionToken) {
      clearRememberedSession();
      currentPlan = 'free';
      return { success: true };
    }

    try {
      const rows = await rpc('attozip_web_logout', {
        p_session_token: sessionToken
      });
      return { success: !rows.length || Boolean(rows[0] && rows[0].success) };
    } finally {
      // Sign out this browser only. Other website sessions and the Studio
      // device lock are deliberately untouched.
      clearRememberedSession();
      currentPlan = 'free';
    }
  }

  async function callPaymentFunction(functionName, payload = {}) {
    const sessionToken = getSessionToken();
    if (!sessionToken) throw new Error('Please sign in to your Attozip account before purchasing.');

    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const response = await fetch(`${FUNCTIONS_URL}/${functionName}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: SUPABASE_PUBLISHABLE_KEY,
          Authorization: `Bearer ${SUPABASE_PUBLISHABLE_KEY}`,
          Accept: 'application/json'
        },
        body: JSON.stringify({ ...payload, session_token: sessionToken }),
        signal: controller.signal
      });
      const raw = await response.text();
      let result = {};
      if (raw) {
        try { result = JSON.parse(raw) || {}; } catch { result = {}; }
      }
      if (!response.ok) throw new Error(result.error || `Payment service returned HTTP ${response.status}.`);
      return result;
    } catch (error) {
      if (error?.name === 'AbortError') throw new Error('The payment service took too long to respond. Please try again.');
      if (error instanceof TypeError) throw new Error('Could not reach the payment service. Check your internet connection.');
      throw error;
    } finally {
      window.clearTimeout(timeout);
    }
  }

  // Temporary India-only checkout price. Razorpay expects INR amounts in paise.
  // Keep this in sync with the fixed values enforced by the Edge Function.
  const TEMPORARY_PAYMENT_CURRENCY = 'INR';
  const TEMPORARY_LIFETIME_PRICE_PAISE = 269671; // ₹2,696.71

  async function createLifetimeOrder() {
    const order = await callPaymentFunction('razorpay-create-order');

    // Fail closed if the Supabase Edge Function is still returning USD or
    // another amount. The browser must never proceed with a mismatched price.
    if (String(order.currency || '').toUpperCase() !== TEMPORARY_PAYMENT_CURRENCY ||
        Number(order.amount) !== TEMPORARY_LIFETIME_PRICE_PAISE) {
      throw new Error(
        'INR checkout is not configured on the payment server yet. Please update the razorpay-create-order Supabase function to ₹2,696.71 INR, then try again.'
      );
    }

    return order;
  }

  async function verifyLifetimePayment(response) {
    const result = await callPaymentFunction('razorpay-verify-payment', {
      razorpay_payment_id: response?.razorpay_payment_id,
      razorpay_order_id: response?.razorpay_order_id,
      razorpay_signature: response?.razorpay_signature
    });
    if (result.plan === 'pro' || result.status === 'success') currentPlan = 'pro';
    return result;
  }

  async function recordLifetimeFailure(response) {
    return callPaymentFunction('razorpay-record-failure', {
      razorpay_order_id: response?.razorpay_order_id,
      razorpay_payment_id: response?.razorpay_payment_id
    });
  }

  function setVerifiedPlan(plan) {
    currentPlan = String(plan || '').toLowerCase() === 'pro' ? 'pro' : 'free';
  }

  window.AttozipAuth = Object.freeze({
    login,
    verifyLoginOtp,
    requestTwoFactorChange,
    verifyTwoFactorChange,
    getSecuritySettings,
    getPaymentHistory,
    remoteLogoutStudio,
    createAccount,
    requestSignupOtp,
    verifySignupOtp,
    requestPasswordResetOtp,
    verifyPasswordResetOtp,
    resetPassword,
    createRecoveryKey,
    verifyRecoveryKey,
    verifyCurrentPassword,
    changePassword,
    googleLogin,
    resume,
    getDashboardProfile,
    deleteLifetimeLicense,
    logout,
    getRememberedEmail,
    getPlan: () => currentPlan,
    setVerifiedPlan,
    createLifetimeOrder,
    verifyLifetimePayment,
    recordLifetimeFailure
  });
})();
