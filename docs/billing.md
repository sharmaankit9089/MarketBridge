# Monthly subscriptions

MarketBridge uses one company merchant account. A shop subscribes to a versioned monthly plan. Amounts are integer INR paise. Plan revenue and monthly recurring revenue (MRR) exclude WhatsApp messaging estimates. Collections use captured payments less recorded refunds. These figures do not confirm bank settlement.

## Local verification

1. Run `pnpm dev` with PAYMENT_PROVIDER_MODE=mock and EMAIL_PROVIDER_MODE=mock. Configure SUPER_ADMIN_EMAIL and SUPER_ADMIN_PASSWORD privately as described in the shop guide. Restart after changing server settings.
2. Sign in as Super Admin. Open Manage businesses and create a monthly plan. For example use Starter at 29900 paise, Growth at 49900 or Business at 99900. Pick staff seats, features, campaign access and audience limit. Publishing the same name again archives the old version for new purchases. Existing subscriptions retain their version.
3. Approve a test business. Sign in as its owner, open the shop and choose a plan. Authorize a mock payment, simulate failure, renewal and expiry. Review billing history and notifications. Mock controls advance the simulated cycle immediately. Active cancellation takes effect at the next simulated renewal. The admin report labels simulated figures.
4. Reopen the shop to refresh paid features. Staff invitations and campaign audiences enforce plan limits. Expiry preserves stored customers and owner export. An admin can grant temporary access for 1–30 days with an audit reason. Overrides do not create payments.
5. With the local services running, run `pnpm exec vitest run tests/unit/billing.test.ts tests/integration/billing.test.ts --no-file-parallelism` to exercise checkout signatures, replay, tenant separation, payment state and restrictions.

## Razorpay test mode

Use a company [Razorpay test account](https://razorpay.com/docs/payments/subscriptions/integration-guide/) with Subscriptions enabled. Configure the following only in the server environment for the API and worker.

- PAYMENT_PROVIDER_MODE=razorpay and RAZORPAY_MODE=test. Use the test key ID beginning with rzp_test_ for RAZORPAY_KEY_ID. Supply RAZORPAY_KEY_SECRET and an independent RAZORPAY_WEBHOOK_SECRET. The checkout key ID comes from the authenticated API. No browser secret is needed.
- Keep ALLOW_LIVE_PAYMENTS=false. Production uses separate infrastructure and requires explicit release approval. Leave email and WhatsApp in mock mode for local checks.
- SUBSCRIPTION_TOTAL_COUNT sets the number of monthly cycles at creation (default 12). SUBSCRIPTION_GRACE_PERIOD_DAYS sets the additional access window on failed renewal (default 3). The first failed renewal anchors grace. Repeated retries cannot restart it.
- Configure a reachable HTTPS endpoint for POST /api/v1/webhooks/razorpay in the test dashboard. Subscribe to [subscription events](https://razorpay.com/docs/webhooks/subscriptions) for authenticated, activated, charged, pending, halted, cancelled, completed, paused, resumed and updated. Preserve raw bytes and the signature and event ID headers. Set the webhook secret to the same private value as the server.
- Publish a separate test plan, select it as an owner and authorize via Razorpay-hosted Checkout using test instruments. Verify server state, receipt reference, provider test dashboard, webhook processing and email. Plan changes request the next billing cycle and are [subject to payment method restrictions](https://razorpay.com/docs/payments/subscriptions/update/). Unsupported changes should leave the current subscription unchanged. Active cancellation requests cycle end. Other states request immediate cancellation.

## Operations

GET /api/v1/billing with shopId returns an owner report. Omit shopId for the Super Admin report. Payment history accepts page starting at 1. POST to the same path with JSON action plan, archive, override, subscribe, verify, change or cancel. The mock action is limited to simulated subscriptions. Use bearer authentication plus the configured Origin and X-MarketBridge header set to 1. See the strict command schemas in apps/api/src/modules/billing/routes.ts.

The checkout signature uses the payment ID and server-stored subscription ID. An authenticated callback alone grants no feature access. [Webhook verification](https://razorpay.com/docs/webhooks/validate-test/) uses a separate secret. Only allowlisted fields are stored. The worker reconciles the latest provider state from durable events and periodically refreshes open subscriptions and paid invoices. Unknown subscriptions cannot be assigned by client notes. Provider reconciliation errors require investigation. If a create call times out, check the provider using the local reference in notes before retrying. There is no automatic duplicate creation after an ambiguous result.

After an explicit rejected creation request, the failed attempt is closed and the shop can choose a plan again. An unclear outcome stays locked for reconciliation. A bad payment signature does not trigger a login refresh or repeat verification. Temporary access is scoped to the payment provider mode that granted it. Reissue any older override that lacks a provider mode after confirming its audit record.

To check the simulated Checkout callback, run `pnpm exec playwright test tests/browser/checkout.spec.ts`. This intercepts the Checkout script and provider requests locally. External test transactions, hosted Checkout, merchant-specific update restrictions, live billing and settlements require separate verification. No card, CVV or UPI credentials belong in MarketBridge.
