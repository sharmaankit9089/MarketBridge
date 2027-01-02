# MongoDB model

```mermaid
erDiagram
  users ||--o{ shops : owns
  users ||--o{ shopMemberships : joins
  shops ||--o{ shopMemberships : authorizes
  users ||--o{ emailDeliveries : receives
  shops ||--o{ whatsappAccounts : connects
  whatsappAccounts ||--o{ whatsappEvents : routes
  shops ||--o{ shopQr : rotates
  shops ||--o{ customers : acquires
  customers ||--o{ consentEvents : records
  shops ||--o{ messageTemplates : syncs
  messageTemplates ||--o{ campaigns : renders
  campaigns ||--o{ campaignRecipients : snapshots
  customers ||--o{ campaignRecipients : targets
  shops ||--o{ subscriptions : holds
  plans ||--o{ subscriptions : prices
  subscriptions ||--o{ payments : reconciles
```

Logical relationships use string IDs and application checks. Dates are UTC. Users contain bounded sessions and challenge hashes. Keep email unique and challenge indexes sparse. Shop scopes include supportTickets, auditLogs and notifications. Resolve memberships on every request. Restrict platform queries to administrators.

WhatsApp signups bind a state to the initiating session. Events deduplicate normalized items, receipts correlate provider message hashes. Customer identity and consent stay scoped to the shop. Template snapshots include language, status and provider mode. Campaign request and launch keys are unique within a shop. A status and runAt index supports recovery. Recipient uniqueness prevents double inclusion. Price and daily quota records preserve the estimate at launch. Subscription mode and provider identifiers distinguish local mocks from Razorpay. Keep test and production databases entirely separate.

The executable index definitions are in [database sources](../packages/database/src). API initialization and worker startup create indexes. On staging compare listIndexes with each createIndex declaration. Resolve duplicates before promoting unique indexes. Review query plans for shop lists, due campaigns and pending events with representative volumes. Never drop production indexes from a startup script.
