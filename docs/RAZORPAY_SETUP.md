# Razorpay

Start with [local billing](billing.md). Obtain separate account API keys and webhook secret in the correct dashboard mode. Confirm Subscriptions access and plan currency. Use PAYMENT_PROVIDER_MODE razorpay, RAZORPAY_MODE test and a test key only in dedicated nonproduction storage. Never promote its plans, customer records or queues to live.

For a separately approved production release use PAYMENT_PROVIDER_MODE live (internally razorpay), RAZORPAY_MODE live, matching live keys and ALLOW_LIVE_PAYMENTS true. Both services must agree. Configure [webhooks](WEBHOOK_CONFIGURATION.md) and verify the checkout origin, CSP and callback signatures before opening traffic. See the [provider integration guide](https://razorpay.com/docs/payments/subscriptions/integration-guide/). No real charge is part of local verification.
