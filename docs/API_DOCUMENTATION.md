# HTTP API

Import [OpenAPI 3.1](openapi.yaml) or the [Postman collection](MarketBridge.postman_collection.json). The specification uses JSON syntax within YAML. Run `pnpm libs` then `pnpm docs:api` to regenerate both. Input definitions reuse Zod schemas. The operation list is maintained in [the generator](../scripts/api-docs.mjs). Flexible objects include role-dependent dashboard, shop and provider responses.

Use `http://localhost:5000/api/v1`. For browser writes send JSON (including `{}` for empty actions), `Origin: http://localhost:5173` and `X-MarketBridge: 1`. Keep the refresh cookie in the cookie jar. Set Postman variables locally for email, password, access, shopId, id, route parameters and Idempotency-Key. Replace illustrative value placeholders with valid domain data. Never bulk-run the collection or export credentials. Signed callbacks require provider bytes and headers.

1. Register with name, email and password. Verify with the mock link token. Login returns data.accessToken and user. Send the access token as Bearer. Refresh rotates mb_refresh. Logout revokes the session.
2. Create a shop, obtain data._id, then access only permitted shop routes. Platform dashboard omits shopId. Billing POST dispatches by action, including plan, archive, override, subscribe, verify, change, cancel and local mock.
3. Use [campaign examples](campaigns.md), one stable key per launch and UTC scheduleAt. Check GET /campaigns/config. Live launches require confirmLive true. Customer format csv or xlsx returns base64 data.content.
4. Responses carry X-Request-Id. JSON success contains success, message and data. Failure contains success false and error with code, message and requestId. QR scans redirect. Meta verification and acknowledgments may be plain text. Brevo returns 204.

| Status | Client action |
|---|---|
| 400 / 413 | Correct validation or size |
| 401 / 403 | Refresh once or resolve authorization and origin |
| 404 / 409 | Check scope or reload state before retry |
| 429 | Back off and respect rate limits |
| 5xx | Correlate request ID, check readiness and reconcile before retrying writes |
