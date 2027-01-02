# Architecture

The Vite client reads public configuration only. It checks Express under /api/v1. Liveness reports HTTP availability. Readiness requires a writable MongoDB replica set and a responsive Redis connection. The API and independent BullMQ worker share validated server settings and connection factories. MongoDB owns durable state. Redis holds queue state. A diagnostic job exercises the worker without touching provider APIs. Controllers validate transport data. Services apply membership and domain policy against typed Mongo collections. Provider adapters isolate network calls.

## Authentication boundary

The hash-routed React client sends JSON to /api/v1/auth, keeps access tokens in memory and rotates a same-site refresh cookie on reload. Express validates request schemas, Origin and the custom header before the service checks credentials, current session and role. A MongoDB transaction updates an account and queues a delivery record. The worker polls durable records and dispatches BullMQ jobs containing only delivery IDs. Verification and recovery challenges are consumed atomically. The worker writes mock HTML outside the web root or calls Brevo. Authenticated callbacks update the matching provider message ID.

See [account and delivery data, settings and test procedures](authentication.md).

## System

```mermaid
flowchart LR
  Browser[React and Vite] --> API[Express API]
  API --> Auth[Auth and membership]
  Auth --> Domains[Shop CRM campaigns billing]
  Domains --> Mongo[(MongoDB replica set)]
  API --> Providers[Provider adapters]
  Providers --> Hooks[Signed or authenticated callbacks]
  Hooks --> API
  Worker[Separate worker] <--> Redis[(Redis and BullMQ)]
  Worker <--> Mongo
  Worker --> Providers
```

## Session lifecycle

```mermaid
sequenceDiagram
  Browser->>API: Register
  API->>Mongo: Store hash and email intent
  Worker->>Mongo: Claim mail
  Worker-->>Browser: Verification link via inbox
  Browser->>API: Consume token and sign in
  API-->>Browser: Access JWT and HttpOnly cookie
  Browser->>API: Refresh cookie and origin header
  API->>Mongo: Rotate session or revoke on reuse
  API-->>Browser: New credentials or rejection
```

See [data model](DATABASE_SCHEMA.md), [Meta](META_WHATSAPP_SETUP.md), [acquisition](WEBHOOK_CONFIGURATION.md), [campaigns](CAMPAIGN_ENGINE.md), [subscriptions](SUBSCRIPTION_LIFECYCLE.md) and [deployment](DEPLOYMENT.md).
