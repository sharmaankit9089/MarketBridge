# Meta onboarding

Follow the [account and permissions guide](whatsapp.md) and [Meta Embedded Signup](https://developers.facebook.com/docs/whatsapp/embedded-signup/). Configure the HTTPS app domain, accepted OAuth redirects and [signed callback](WEBHOOK_CONFIGURATION.md). Confirm the app's supported Graph version and approved permissions with the provider. Use the Embedded Signup configuration ID for the matching app. Handle consent and template submission independently. Leave both switches and campaign delivery off until authorized.

```mermaid
sequenceDiagram
  Owner->>API: Start enrollment for shop
  API-->>Owner: Session-bound state and public SDK settings
  Owner->>Meta: Embedded Signup
  Meta-->>Owner: Code and account identifiers
  Owner->>API: Complete with state
  API->>Meta: Exchange code and verify assets
  API->>Mongo: Bind account and encrypt credentials
```

Local validation uses generated mock responses. Approval, number ownership, coexistence eligibility, business verification and delivery require separate authorized checks.
