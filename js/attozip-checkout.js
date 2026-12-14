(() => {
  'use strict';

  const SUPABASE_URL = 'https://xjebmvrgtsztihjjolzh.supabase.co';
  const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_TIlO_eWvEU-NZ_biIvokjg_zlhNXi5z';
  const FUNCTIONS_URL = `${SUPABASE_URL}/functions/v1`;
  const PRICE_PAISE = 269671;
  const PRICE_CURRENCY = 'INR';
  const PRICE_LABEL = '₹2,696.71';

  const overlay = document.getElementById('checkoutOverlay');
  if (!overlay) return;

  const $ = id => document.getElementById(id);
  const detailsForm = $('checkoutDetailsForm');
  const otpForm = $('checkoutOtpForm');
  const paymentPanel = $('checkoutPaymentPanel');
  const successPanel = $('checkoutSuccessPanel');
  const dialog = overlay.querySelector('[role="dialog"]');
  const openButtons = [$('checkoutOpenButton'), $('buyLifetimeButton')].filter(Boolean);

  let customerName = '';
  let customerEmail = '';
  let checkoutToken = '';
  let razorpayLoadPromise = null;
  let paymentInProgress = false;
  let verifyingPayment = false;

  function showStatus(id, message, isError = false) {
    const element = $(id);
    if (!element) return;
    element.textContent = message || '';
    element.style.color = isError ? '#b3261e' : '';
  }

  function setStep(step) {
    const panels = {
      1: detailsForm,
      2: otpForm,
      3: paymentPanel,
      4: successPanel
    };
    Object.entries(panels).forEach(([key, panel]) => {
      panel.hidden = Number(key) !== step;
    });

    Object.values(panels).forEach(panel => panel.querySelector('h2')?.removeAttribute('id'));
    const title = panels[step]?.querySelector('h2');
    if (title) title.id = 'checkoutTitle';
    dialog?.setAttribute('aria-labelledby', 'checkoutTitle');
  }

  function resetCheckout() {
    detailsForm.reset();
    otpForm.reset();
    customerName = '';
    customerEmail = '';
    checkoutToken = '';
    paymentInProgress = false;
    verifyingPayment = false;
    $('checkoutPayButton').disabled = false;
    $('checkoutPayButton').textContent = `Pay ${PRICE_LABEL}`;
    ['checkoutDetailsStatus', 'checkoutOtpStatus', 'checkoutPaymentStatus', 'checkoutSuccessStatus']
      .forEach(id => showStatus(id, ''));
    setStep(1);
  }

  function openCheckout() {
    resetCheckout();
    overlay.classList.add('is-open');
    overlay.setAttribute('aria-hidden', 'false');
    document.body.classList.add('auth-open');
    openButtons.forEach(button => button.setAttribute('aria-expanded', 'true'));
    window.setTimeout(() => $('checkoutName')?.focus(), 40);
  }

  function closeCheckout() {
    if (paymentInProgress) return;
    overlay.classList.remove('is-open');
    overlay.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('auth-open');
    openButtons.forEach(button => button.setAttribute('aria-expanded', 'false'));
  }

  async function callFunction(functionName, payload) {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 20000);

    try {
      const response = await fetch(`${FUNCTIONS_URL}/${functionName}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: SUPABASE_PUBLISHABLE_KEY,
          Authorization: `Bearer ${SUPABASE_PUBLISHABLE_KEY}`,
          Accept: 'application/json'
        },
        body: JSON.stringify(payload || {}),
        signal: controller.signal
      });

      const raw = await response.text();
      let result = {};
      if (raw) {
        try { result = JSON.parse(raw) || {}; }
        catch { result = {}; }
      }

      if (!response.ok || result.status === 'error') {
        throw new Error(result.message || result.error || `Checkout service returned HTTP ${response.status}.`);
      }
      return result;
    } catch (error) {
      if (error?.name === 'AbortError') throw new Error('The checkout service took too long to respond. Please try again.');
      if (error instanceof TypeError) throw new Error('Could not reach Attozip checkout. Check your internet connection.');
      throw error;
    } finally {
      window.clearTimeout(timeout);
    }
  }

  function setBusy(button, busy, busyText, normalText) {
    button.disabled = busy;
    button.textContent = busy ? busyText : normalText;
  }

  async function loadRazorpay() {
    if (window.Razorpay) return;
    if (razorpayLoadPromise) return razorpayLoadPromise;

    razorpayLoadPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://checkout.razorpay.com/v1/checkout.js';
      script.async = true;
      script.onload = () => window.Razorpay
        ? resolve()
        : reject(new Error('Razorpay Checkout could not be initialized.'));
      script.onerror = () => {
        script.remove();
        razorpayLoadPromise = null;
        reject(new Error('Could not load Razorpay Checkout. Check your connection.'));
      };
      document.head.appendChild(script);
    });
    return razorpayLoadPromise;
  }

  detailsForm.addEventListener('submit', async event => {
    event.preventDefault();
    const button = $('checkoutSendOtpButton');
    customerName = $('checkoutName').value.trim();
    customerEmail = $('checkoutEmail').value.trim().toLowerCase();

    if (customerName.length < 2 || customerName.length > 120) {
      showStatus('checkoutDetailsStatus', 'Enter a valid name.', true);
      return;
    }
    if (!customerEmail || customerEmail.length > 254) {
      showStatus('checkoutDetailsStatus', 'Enter a valid email address.', true);
      return;
    }

    setBusy(button, true, 'Sending code…', 'Continue');
    showStatus('checkoutDetailsStatus', 'Sending a verification code to your email…');
    try {
      await callFunction('send-purchase-otp', { name: customerName, email: customerEmail });
      $('checkoutOtpEmail').textContent = customerEmail;
      $('checkoutOtp').value = '';
      showStatus('checkoutOtpStatus', 'A 6-digit code has been sent. It expires in 10 minutes.');
      setStep(2);
      window.setTimeout(() => $('checkoutOtp')?.focus(), 40);
    } catch (error) {
      showStatus('checkoutDetailsStatus', error.message || 'Could not send the verification code.', true);
    } finally {
      setBusy(button, false, 'Sending code…', 'Continue');
    }
  });

  otpForm.addEventListener('submit', async event => {
    event.preventDefault();
    const button = $('checkoutVerifyOtpButton');
    const otp = $('checkoutOtp').value.trim();
    if (!/^\d{6}$/.test(otp)) {
      showStatus('checkoutOtpStatus', 'Enter the complete 6-digit code.', true);
      return;
    }

    setBusy(button, true, 'Verifying…', 'Verify email');
    showStatus('checkoutOtpStatus', 'Verifying your email…');
    try {
      const result = await callFunction('verify-purchase-otp', {
        name: customerName,
        email: customerEmail,
        otp
      });
      if (!result.checkout_token) throw new Error('Email verification returned an invalid checkout token. Please try again.');
      checkoutToken = result.checkout_token;
      customerName = result.name || customerName;
      customerEmail = result.email || customerEmail;
      $('checkoutVerifiedEmail').textContent = customerEmail;
      showStatus('checkoutPaymentStatus', 'Your email is verified. Continue to secure payment.');
      setStep(3);
    } catch (error) {
      showStatus('checkoutOtpStatus', error.message || 'The verification code could not be confirmed.', true);
    } finally {
      setBusy(button, false, 'Verifying…', 'Verify email');
    }
  });

  $('checkoutResendOtpButton').addEventListener('click', async () => {
    const button = $('checkoutResendOtpButton');
    button.disabled = true;
    showStatus('checkoutOtpStatus', 'Requesting another code…');
    try {
      await callFunction('send-purchase-otp', { name: customerName, email: customerEmail });
      $('checkoutOtp').value = '';
      showStatus('checkoutOtpStatus', 'A new code has been sent. The previous code is no longer valid.');
      window.setTimeout(() => { button.disabled = false; }, 30000);
    } catch (error) {
      showStatus('checkoutOtpStatus', error.message || 'Could not resend the code.', true);
      button.disabled = false;
    }
  });

  $('checkoutBackButton').addEventListener('click', () => {
    showStatus('checkoutDetailsStatus', '');
    setStep(1);
    window.setTimeout(() => $('checkoutEmail')?.focus(), 30);
  });

  $('checkoutEditEmailButton').addEventListener('click', () => {
    checkoutToken = '';
    setStep(1);
    window.setTimeout(() => $('checkoutEmail')?.focus(), 30);
  });

  $('checkoutPayButton').addEventListener('click', async () => {
    if (!checkoutToken || paymentInProgress) return;
    const button = $('checkoutPayButton');
    paymentInProgress = true;
    setBusy(button, true, 'Preparing payment…', `Pay ${PRICE_LABEL}`);
    showStatus('checkoutPaymentStatus', 'Connecting to Razorpay…');

    try {
      await loadRazorpay();
      const order = await callFunction('razorpay-create-order', { checkout_token: checkoutToken });
      if (String(order.currency).toUpperCase() !== PRICE_CURRENCY || Number(order.amount) !== PRICE_PAISE) {
        throw new Error('The payment server price does not match the displayed price. Checkout has been stopped.');
      }
      if (!order.order_id || !order.key_id) throw new Error('Razorpay returned an incomplete order. Please try again.');

      const checkout = new window.Razorpay({
        key: order.key_id,
        amount: order.amount,
        currency: order.currency,
        name: 'Attozip',
        description: 'Attozip Video — Lifetime Licence',
        order_id: order.order_id,
        prefill: { name: order.name || customerName, email: order.email || customerEmail },
        readonly: { name: true, email: true },
        retry: { enabled: true, max_count: 3 },
        theme: document.documentElement.dataset.theme === 'dark'
          ? { color: '#ffffff', backdrop_color: '#000000' }
          : { color: '#111315' },
        modal: {
          ondismiss: () => {
            if (verifyingPayment) return;
            paymentInProgress = false;
            button.disabled = false;
            button.textContent = `Pay ${PRICE_LABEL}`;
            showStatus('checkoutPaymentStatus', 'Payment window closed. You can continue when ready.');
          }
        },
        handler: async response => {
          verifyingPayment = true;
          setBusy(button, true, 'Verifying payment…', `Pay ${PRICE_LABEL}`);
          showStatus('checkoutPaymentStatus', 'Payment received. Verifying it and sending your licence…');
          try {
            const verified = await callFunction('razorpay-verify-payment', {
              checkout_token: checkoutToken,
              razorpay_payment_id: response.razorpay_payment_id,
              razorpay_order_id: response.razorpay_order_id,
              razorpay_signature: response.razorpay_signature
            });
            if (verified.status !== 'success') throw new Error(verified.message || 'Payment confirmation is still pending.');
            $('checkoutSuccessEmail').textContent = verified.email || customerEmail;
            paymentInProgress = false;
            verifyingPayment = false;
            setStep(4);
          } catch (error) {
            paymentInProgress = false;
            verifyingPayment = false;
            button.disabled = false;
            button.textContent = `Pay ${PRICE_LABEL}`;
            showStatus('checkoutPaymentStatus', `${error.message || 'We are still confirming your payment.'} Do not pay again. Check your email or contact support@attozip.com.`, true);
          }
        }
      });

      checkout.on('payment.failed', response => {
        paymentInProgress = false;
        verifyingPayment = false;
        button.disabled = false;
        button.textContent = `Pay ${PRICE_LABEL}`;
        const message = response?.error?.description || 'The payment could not be completed. You can try again.';
        showStatus('checkoutPaymentStatus', message, true);
      });

      button.textContent = 'Checkout open…';
      checkout.open();
    } catch (error) {
      paymentInProgress = false;
      button.disabled = false;
      button.textContent = `Pay ${PRICE_LABEL}`;
      showStatus('checkoutPaymentStatus', error.message || 'Unable to start payment. Please try again.', true);
    }
  });

  $('checkoutDoneButton').addEventListener('click', closeCheckout);
  $('checkoutClose').addEventListener('click', closeCheckout);
  overlay.addEventListener('click', event => {
    if (event.target === overlay) closeCheckout();
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && overlay.classList.contains('is-open')) closeCheckout();
  });
  openButtons.forEach(button => button.addEventListener('click', event => {
    event.preventDefault();
    openCheckout();
  }));
})();
