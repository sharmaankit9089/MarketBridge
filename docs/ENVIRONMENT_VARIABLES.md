# Environment reference

Use [.env.example](../.env.example) for local defaults. Run `pnpm secrets` once on a fresh checkout. Existing process variables take precedence. Supply the same private settings to API and worker. Store each secret separately in a managed secret store. Generate fresh production secrets with a cryptographically secure generator, at least 32 random bytes encoded in hex for operator-generated keys. Never reuse local values or paste them into logs.

| Variables | Source and interpretation |
|---|---|
| NODE_ENV | Operator chooses development locally, test in isolated fixtures, production on approved hosts. |
| APP_NAME, APP_TIMEZONE | Reserved template fields. Server uses UTC and the browser handles local dates. |
| APP_URL, API_URL, CORS_ORIGINS | Web and API custom domains. Exact origins without path or trailing slash. Comma-separated approved web origins including APP_URL. Production requires HTTPS. |
| PORT, API_PORT | Hosting platform injects PORT, which takes precedence. Local operator uses API_PORT 5000. |
| MONGODB_URI, REDIS_URL | Local supervisor defaults or Atlas application connection string and managed cache TLS URL with credentials. Follow [deployment](DEPLOYMENT.md). |
| JWT_ACCESS_SECRET, JWT_REFRESH_SECRET, DATA_ENCRYPTION_KEY | Generate separately. The encryption key must be 64 hex digits. Back it up securely before writing any credential. |
| JWT_ACCESS_EXPIRY, JWT_REFRESH_EXPIRY | Session policy. Use minutes for access and days for refresh, up to 30 of each respective unit. |
| JWT_ISSUER, JWT_AUDIENCE | Choose stable identifiers for this issuer and client. |
| PASSWORD_RESET_EXPIRY_MINUTES, EMAIL_VERIFICATION_EXPIRY_MINUTES | Security policy for challenge lifetimes. |
| SHOP_APPROVAL_REQUIRED | Operator decision. Default true. |
| SUPER_ADMIN_EMAIL, SUPER_ADMIN_PASSWORD | Authorized administrator and generated bootstrap password, 12 characters minimum and 72 bytes maximum. Supply both temporarily, then remove both. |
| WHATSAPP_PROVIDER_MODE, EMAIL_PROVIDER_MODE | Local mock or approved live with [Meta](META_WHATSAPP_SETUP.md) and [Brevo](BREVO_SETUP.md) credentials. |
| PAYMENT_PROVIDER_MODE, RAZORPAY_MODE | Local mock and test. Dedicated sandbox uses razorpay and test. Production uses live and live. |
| ALLOW_LIVE_PAYMENTS, ALLOW_LIVE_CAMPAIGNS | Operator release approvals. Defaults false. Production startup requires authorized live payments. Campaigns have their own gate. |
| WA_LIVE_CONSENT_REPLIES, WA_LIVE_TEMPLATE_SUBMISSION | Separate operator approvals for real replies and template submission. Leave false locally. |
| WA_CONSENT_PER_MINUTE | Service reply throttle from approved messaging capacity. |
| WA_COST_CURRENCY, WA_SERVICE_UNIT_COST, WA_MARKETING_UNIT_COST | Current provider rate card, ISO currency and per-message amounts. Empty means unknown. |
| CAMPAIGN_PRICE_COUNTRY, CAMPAIGN_PRICE_SOURCE, CAMPAIGN_PRICE_EFFECTIVE_FROM | Operator records rate region, source and ISO UTC effective instant. Verify applicability to the audience before enabling sends. |
| CAMPAIGN_CONCURRENCY, CAMPAIGN_GLOBAL_PER_SECOND, CAMPAIGN_SHOP_PER_SECOND | Tune batch concurrency, platform and tenant rates against provider capacity and staging tests. |
| CAMPAIGN_DAILY_LIMIT, CAMPAIGN_DAILY_BUDGET | Approved per-shop daily volume and spend in configured currency. Live campaigns require configured pricing and budget. |
| META_APP_ID, META_APP_SECRET | Meta app dashboard basic settings. Keep app secret backend only. |
| META_GRAPH_API_VERSION | Explicit version supported by the configured Meta app. Validate the template value before live use. |
| META_WEBHOOK_VERIFY_TOKEN | Operator-generated token shared with Meta callback verification. |
| META_EMBEDDED_SIGNUP_CONFIG_ID | Meta Login for Business configuration for Embedded Signup. |
| META_TEST_ACCESS_TOKEN, META_TEST_WABA_ID, META_TEST_PHONE_NUMBER_ID, META_TEST_WHATSAPP_NUMBER | Reserved optional sandbox fields from WhatsApp API Setup and approved test recipient. Runtime enrollment uses per-shop credentials instead. |
| BREVO_API_KEY, BREVO_API_BASE_URL | Brevo transactional key and fixed https://api.brevo.com/v3 endpoint. |
| BREVO_SENDER_NAME, BREVO_SENDER_EMAIL, BREVO_REPLY_TO_EMAIL | Verified sender identity and optional support mailbox. |
| BREVO_EMAIL_DAILY_LIMIT | Operator budget based on account quota. Includes retries. |
| BREVO_WEBHOOK_AUTH_SECRET | Separate random Bearer secret configured on the callback. |
| RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET | Dashboard API keys for the selected mode. Key ID prefix must match test or live. |
| RAZORPAY_WEBHOOK_SECRET | Independent webhook secret selected when registering the callback. |
| SUBSCRIPTION_GRACE_PERIOD_DAYS, SUBSCRIPTION_TOTAL_COUNT | Billing policy and recurring cycle count agreed with the provider. |
| WORKER_CONCURRENCY, WHATSAPP_WORKER_CONCURRENCY | Operator tuning for diagnostic and WhatsApp processing capacity. |
| RATE_LIMIT_WINDOW_MS, RATE_LIMIT_MAX_REQUESTS, LOG_LEVEL | Operator request window, per-instance request cap and logging verbosity. |
| VITE_APP_NAME, VITE_API_BASE_URL, VITE_SUPPORT_EMAIL | Public brand, full API base ending /api/v1 and optional public inbox. Supply at frontend build time. |
| VITE_META_APP_ID, VITE_META_EMBEDDED_SIGNUP_CONFIG_ID, VITE_RAZORPAY_KEY_ID | Reserved public placeholders. The API supplies public enrollment and checkout settings. Leave blank. |

Use separate environments for mock, provider sandbox and production. Never connect a development worker to production storage. No VITE key may contain a secret.
