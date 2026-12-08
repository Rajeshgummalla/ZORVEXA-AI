import { useCallback, useState } from 'react';
import { useDispatch } from 'react-redux';
import {
  createSubscriptionCheckoutRequest,
  verifySubscriptionPaymentRequest,
} from '../../services/apiClient.js';
import { refreshBillingState } from './subscriptionSlice.js';

let razorpayScriptPromise = null;

export function loadRazorpayCheckoutScript() {
  if (typeof window === 'undefined') {
    return Promise.resolve(false);
  }
  if (window.Razorpay) {
    return Promise.resolve(true);
  }
  if (razorpayScriptPromise) {
    return razorpayScriptPromise;
  }

  razorpayScriptPromise = new Promise((resolve) => {
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.onload = () => resolve(true);
    script.onerror = () => {
      razorpayScriptPromise = null;
      resolve(false);
    };
    document.body.appendChild(script);
  });

  return razorpayScriptPromise;
}

export function useRazorpayCheckout() {
  const dispatch = useDispatch();
  const [status, setStatus] = useState('idle'); // idle | creating | checkout_open | verifying | success | failed | cancelled
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [shortUrl, setShortUrl] = useState('');

  const resetCheckoutStatus = useCallback(() => {
    setStatus('idle');
    setMessage('');
    setError('');
    setShortUrl('');
  }, []);

  const startCheckout = useCallback(
    async (planSlug) => {
      setStatus('creating');
      setError('');
      setShortUrl('');
      setMessage('Initializing secure Razorpay checkout session...');

      let session;
      try {
        const res = await createSubscriptionCheckoutRequest({ planSlug });
        session = res.data;
        setShortUrl(session?.shortUrl || '');
      } catch (err) {
        const errMsg =
          err.response?.data?.error?.message ||
          err.message ||
          'Unable to create subscription checkout';
        setStatus('failed');
        setError(errMsg);
        setMessage('');
        return { outcome: 'failed', error: errMsg };
      }

      const loaded = await loadRazorpayCheckoutScript();
      if (!loaded || typeof window.Razorpay !== 'function') {
        const msg =
          'Razorpay checkout script could not be loaded. Please disable script blockers and try again.';
        setStatus('failed');
        setError(msg);
        setMessage('');
        return { outcome: 'failed', error: msg };
      }

      setStatus('checkout_open');
      setMessage('Scan the Razorpay UPI QR or select UPI AutoPay / Card in the checkout window.');

      return new Promise((resolve) => {
        let settled = false;
        const isOrderMode = Boolean(
          session.checkoutMode === 'order' || (!session.providerSubscriptionId?.startsWith('sub_') && session.providerOrderId)
        );

        const checkoutOptions = {
          key: session.keyId,
          ...(isOrderMode
            ? {
                order_id: session.providerOrderId,
                amount: session.amount,
                currency: session.currency || 'INR',
              }
            : {
                subscription_id: session.providerSubscriptionId,
              }),
          name: 'ZORVEXA AI',
          description: `${session.plan?.name || 'Subscription'} (${session.plan?.billingInterval || 'month'})`,
          prefill: session.prefill || {},
          config: {
            display: {
              blocks: {
                upi_qr: {
                  name: 'Pay via UPI QR / UPI AutoPay',
                  instruments: [
                    {
                      method: 'upi',
                      flows: ['qr', 'intent', 'collect'],
                    },
                  ],
                },
              },
              sequence: ['block.upi_qr'],
              preferences: {
                show_default_blocks: true,
              },
            },
          },
          theme: {
            color: '#3B82F6',
          },
          handler: async (response) => {
            if (settled) return;
            settled = true;
            setStatus('verifying');
            setMessage('Verifying payment signature with ZORVEXA AI servers...');
            try {
              const verifyRes = await verifySubscriptionPaymentRequest({
                razorpayPaymentId: response.razorpay_payment_id,
                razorpaySubscriptionId: response.razorpay_subscription_id || '',
                razorpayOrderId: response.razorpay_order_id || session.providerOrderId || '',
                razorpaySignature: response.razorpay_signature,
              });
              await dispatch(refreshBillingState());
              const verified = Boolean(verifyRes.data?.verified);
              setStatus('success');
              setMessage(
                verified
                  ? 'Payment verified and subscription activated.'
                  : 'Payment authorized. Subscription activation is finalizing.'
              );
              resolve({ outcome: 'success', data: verifyRes.data });
            } catch (verifyErr) {
              const errMsg =
                verifyErr.response?.data?.error?.message ||
                verifyErr.message ||
                'Payment verification failed';
              setStatus('failed');
              setError(errMsg);
              setMessage('');
              resolve({ outcome: 'failed', error: errMsg });
            }
          },
          modal: {
            ondismiss: () => {
              if (settled) return;
              settled = true;
              setStatus('cancelled');
              setMessage('Checkout was cancelled before payment completion. Your existing plan remains unchanged.');
              resolve({ outcome: 'cancelled' });
            },
          },
        };

        const rzp = new window.Razorpay(checkoutOptions);

        if (typeof rzp.on === 'function') {
          rzp.on('payment.failed', (failure) => {
            if (settled) return;
            settled = true;
            const desc =
              failure?.error?.description ||
              failure?.error?.reason ||
              'Payment failed on Razorpay.';
            setStatus('failed');
            setError(desc);
            setMessage('');
            resolve({ outcome: 'failed', error: desc });
          });
        }

        rzp.open();
      });
    },
    [dispatch]
  );

  return {
    status,
    message,
    error,
    shortUrl,
    startCheckout,
    resetCheckoutStatus,
  };
}
