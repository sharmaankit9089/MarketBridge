# Security review

| Boundary | Enforcement and verification |
|---|---|
| Authentication | bcrypt cost 12 outside tests. JWT signature, issuer, audience, expiry and persisted session checks. Refresh uses HttpOnly Strict cookie with Secure on HTTPS, rotation and reuse handling. Test password change, reset, revocation and suspension in auth tests. |
| Authorization | Authenticate before shop lookup. Check membership, staff capabilities, active status and limits. Scope resources, queue tasks and mutations by shop. Platform actions require Super Admin. Inspect auditLogs for staff, campaign and billing changes. |
| Browser | Exact CORS origins, JSON and X-MarketBridge on mutations, Helmet, no-store, request IDs and IP/account limits. Vercel supplies CSP and frame restrictions. Keep same-site HTTPS origins. In-memory counters reset on process restart. Add shared edge enforcement before horizontal scaling. |
| Input and output | Typed allowlists and UUID validation protect database filters. Render user text through React escaping. QR redirects construct the provider destination from stored validated data. Test unsafe CSV cells and spreadsheet exports. Media inputs are identifiers and HTTPS logo URLs. No general file upload endpoint. |
| Payloads | JSON 64 KiB, campaigns 512 KiB, Razorpay 256 KiB and WhatsApp 3 MiB. Signed callbacks use raw bytes before JSON parsing. Enforce upstream body and abuse limits on exempt callback routes. |
| Secrets | Keep secrets in managed backend settings. Encrypt tenant provider credentials, retain the key separately and rehearse re-encryption before rotation. Separate webhook, JWT and payment keys. Never expose raw body, credentials, links, session identifiers or customer records in logs. |
| Response handling | Project public fields only. Generic recovery responses reduce enumeration. Return safe error envelopes and correlate X-Request-Id. Keep stack traces and URL query strings out of support tickets. |

Prefer small structured log fields. Redaction is defense in depth and cannot clean arbitrary free text. Review host logs against [OWASP logging guidance](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html). Monitor failed signatures and repeated rate-limit responses. On suspected exposure freeze affected actions, revoke provider keys and sessions, retain restricted evidence, rotate credentials safely and audit cross-tenant activity.

Run `pnpm audit` and review lockfile changes for every release. A clean advisory scan covers known findings only. Review provider permissions, TLS and edge configuration independently.
