# ZORVEXA AI — SaaS Subscription & Billing Configuration

## 1. Environment Variables

Configure the following variables in the root `.env` (refer to `.env.example`):

| Variable | Required | Description |
| :--- | :--- | :--- |
| `PAYMENT_PROVIDER` | Yes | Active billing provider (`razorpay`, extensible to `stripe`). |
| `BILLING_CURRENCY` | Yes | ISO-4217 3-letter currency code (default `INR`). |
| `RAZORPAY_KEY_ID` | For paid plans | Razorpay public Key ID (exposed safely to Checkout modal only). |
| `RAZORPAY_KEY_SECRET` | For paid plans | Razorpay Key Secret (**server-only**, never exposed to frontend or logs). |
| `RAZORPAY_WEBHOOK_SECRET` | For webhooks | Secret configured in Razorpay Dashboard Webhooks for HMAC-SHA256 verification. |
| `RAZORPAY_PLAN_PRO_MONTHLY` | For Pro Monthly | Razorpay Plan ID (`plan_...`) mapped to `pro-monthly`. |
| `RAZORPAY_PLAN_PRO_YEARLY` | For Pro Yearly | Razorpay Plan ID (`plan_...`) mapped to `pro-yearly`. |
| `RAZORPAY_PLAN_ENTERPRISE_MONTHLY` | For Enterprise Monthly | Razorpay Plan ID (`plan_...`) mapped to `enterprise-monthly`. |
| `RAZORPAY_PLAN_ENTERPRISE_YEARLY` | For Enterprise Yearly | Razorpay Plan ID (`plan_...`) mapped to `enterprise-yearly`. |

## 2. Razorpay Dashboard Webhook Setup

1. Configure webhook endpoint: `https://<your-domain>/api/v1/webhooks/razorpay`
2. Set the webhook secret to match `RAZORPAY_WEBHOOK_SECRET`.
3. Enable subscription & payment events:
   - `subscription.authenticated`
   - `subscription.activated`
   - `subscription.charged`
   - `subscription.pending`
   - `subscription.halted`
   - `subscription.cancelled`
   - `subscription.completed`
   - `subscription.expired`
   - `subscription.updated`
   - `payment.failed`
   - `invoice.payment_failed`

## 3. Enabling Razorpay UPI QR & UPI AutoPay

ZORVEXA AI configures Razorpay Standard Checkout (`useRazorpayCheckout.js`) to prioritize the **UPI QR / UPI AutoPay** block (`flows: ['qr', 'intent', 'collect']`) while keeping cards and netbanking enabled as fallbacks.

1. In the **Razorpay Dashboard**, go to **Account & Settings → Payment Methods** and enable **UPI**, **UPI QR**, and **UPI AutoPay (Recurring)** for Subscriptions.
2. Link your business settlement bank account in Razorpay Dashboard (do **not** use a personal peer-to-peer UPI QR such as `@ptyes`, because personal QRs settle outside Razorpay and cannot trigger verified Razorpay payment signatures or webhooks).

## 4. Plan Seeding & Customization

On API server startup (`apps/api/src/server.js`), `ensureDefaultSubscriptionPlans()` seeds default Free, Pro (monthly/yearly), and Enterprise (monthly/yearly) plans into MongoDB `subscriptionplans` using `$setOnInsert` so any custom prices, feature flags, or usage limits edited in the database are preserved across restarts.
