# HTTPS callbacks

Use the API origin plus /api/v1 and the paths below. Preserve raw JSON, byte encoding and signature headers. Reject compressed signed bodies. Keep query strings and authorization out of proxy logs.

| Path | Contract |
|---|---|
| /webhooks/whatsapp | GET hub.mode subscribe with configured verify token returns challenge. POST checks X-Hub-Signature-256 using the Meta app secret. Subscribe to messages, statuses and account updates supported by the app. |
| /webhooks/razorpay | POST X-Razorpay-Event-Id and X-Razorpay-Signature using the webhook secret. Enable relevant subscription lifecycle, charge and failure events. See [validation](https://razorpay.com/docs/webhooks/validate-test/). |
| /auth/brevo/events | POST Authorization Bearer with dedicated callback secret, event and message-id. Correlate accepted mail before updating. |

Test mismatched signatures and duplicate deliveries against fixtures. Check durable event rows and worker outcomes before interpreting a 2xx as downstream completion. Preserve old secret access for provider retries during rotation. Coordinate rotation because the application accepts one configured secret at a time.

```mermaid
flowchart LR
  QR --> Scan[Validated wa.me redirect]
  Scan --> Inbound[Customer sends message]
  Inbound --> Meta --> Signature --> Inbox[(Mongo event)]
  Inbox --> Worker --> Tenant[Resolve connection and shop]
  Tenant --> Upsert[Upsert customer]
  Upsert --> Consent[Record explicit opt-in or withdrawal]
```

A scan alone grants no permission to market.
