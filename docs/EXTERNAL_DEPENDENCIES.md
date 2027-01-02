# Release dependencies

| System | Required before use | Local substitute |
|---|---|---|
| MongoDB Atlas | Transaction-capable replica, scoped credentials, network policy and tested backups | Local rs0 |
| Managed Redis | Dedicated authenticated TLS endpoint, no eviction, persistence and alerts | Local Redis and BullMQ |
| [Meta](META_WHATSAPP_SETUP.md) | Verified business, permitted app, registered numbers, approved templates, account limits and current prices | Mock provider and signed fixtures |
| [Brevo](BREVO_SETUP.md) | Authenticated sender, transactional key, callback and daily quota | Private local HTML mailbox |
| [Razorpay](RAZORPAY_SETUP.md) | Approved subscription account, plan versions, matching keys and webhooks | Mock lifecycle and HTTP fixtures |
| [Render and Vercel](DEPLOYMENT.md) | Authorized hosting, budget, sibling domains, TLS, secrets, logs and rollback access | Native local processes |
| GitHub Actions | Repository access, clean build runner and lockfile | Local pnpm commands |

Local schema checks cannot establish hosting account availability, provider approval, sender reputation, live delivery, pricing or billing correctness.
