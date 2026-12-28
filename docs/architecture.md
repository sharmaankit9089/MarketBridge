# Foundation

The Vite client reads public configuration only. It checks Express under /api/v1. Liveness reports HTTP availability. Readiness requires a writable MongoDB replica set and a responsive Redis connection. The API and independent BullMQ worker share validated server settings and connection factories. MongoDB owns durable state. Redis holds queue state. A diagnostic job exercises the worker without touching provider APIs. Keep business modules and adapters out of the foundation until their checkpoints.

## Authentication boundary

The hash-routed React client sends JSON to /api/v1/auth, keeps access tokens in memory and rotates a same-site refresh cookie on reload. Express validates request schemas, Origin and the custom header before the service checks credentials, current session and role. A MongoDB transaction updates an account and queues a delivery record. The worker polls durable records and dispatches BullMQ jobs containing only delivery IDs. Verification and recovery challenges are consumed atomically. The worker writes mock HTML outside the web root or calls Brevo. Authenticated callbacks update the matching provider message ID.

See [account and delivery data, settings and test procedures](authentication.md).
