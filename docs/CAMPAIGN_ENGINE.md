# Campaign delivery

See [wizard, payload and pricing](campaigns.md). GET /campaigns/config returns live and enabled for the current shop. Keep ALLOW_LIVE_CAMPAIGNS false unless explicitly authorized. Real launches require production credentials, configured unit cost and daily budget, affirmative confirmation and matching provider mode. Recipient claims retain the launch mode. Legacy campaigns default to mock.

```mermaid
flowchart LR
  Client --> Role[Membership and entitlement]
  Role --> Estimate[Resolve eligible contacts and price]
  Estimate --> Key[Idempotency and request hash]
  Key --> Tx[Transaction]
  Tx --> Reserve[Daily quota and budget]
  Tx --> Snapshot[Campaign and recipients]
  Snapshot --> Response[202 queued or scheduled]
```

```mermaid
flowchart TD
  Scan[Scan due work in Mongo] --> Queue[Queue scoped batches]
  Queue --> Limit[Global and shop throttles]
  Limit --> Claim[Claim pending recipients]
  Claim --> Check{Still eligible?}
  Check -->|No| Skip[Skip]
  Check -->|Yes| Send[Provider adapter]
  Send --> Accepted[Correlate receipts]
  Send --> Reject[Definite rejection or bounded retry]
  Send --> Unknown[Uncertain outcome requires review]
```

Repeated submission with the same key and unchanged input returns the earlier result. Reusing a key with different input conflicts. The worker checks account, consent, tag, template fingerprint and entitlement again. Cancellation stops pending rows. An in-flight request can finish. Reconcile UNKNOWN against the provider before contacting anyone again. Rate limits constrain throughput. Monitor queue age and database write latency before increasing concurrency.
