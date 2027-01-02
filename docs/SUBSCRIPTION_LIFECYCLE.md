# Subscription lifecycle

```mermaid
flowchart LR
  Plan[Active plan version] --> Create[Create provider subscription]
  Create --> Checkout --> Verify[Verify payment and subscription HMAC]
  Verify --> Sync[Fetch provider state]
  Webhook[Signed deduplicated event] --> Sync
  Poll[Periodic reconciliation] --> Sync
  Sync --> Active[Paid period grants limits]
  Active --> Renewal{Renewal}
  Renewal -->|Paid| Active
  Renewal -->|Failed| Grace[Check bounded accessUntil]
  Grace --> Expired[Access ends]
  Active --> End[Cancellation or completion]
```

Use [billing operations](billing.md) and [Razorpay configuration](RAZORPAY_SETUP.md). Checkout uses the server-held provider subscription ID with the payment ID. Browser success alone grants no entitlement. Webhook signature uses a separate secret. Reconcile duplicate and out-of-order events with provider state. Check open subscription, pending changes, period dates, grace, overrides and payment history before manual intervention. Active shop status, effective billing limits and membership permissions all apply. Do not extend access by replaying an event.
