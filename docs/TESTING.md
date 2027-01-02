# Verification

Use native services and mock modes in an isolated checkout. Keep real credentials absent. Stop any dev supervisor before running this sequence. Verification reuses its own storage under `.local/verification` and, for Windows MongoDB, `~/.local/share/marketbridge/verification` in Ubuntu. The development stack uses separate `data` directories on the same ports.

```sh
pnpm install --frozen-lockfile
pnpm setup:local
pnpm exec playwright install chromium
pnpm audit
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm docs:api
pnpm verify:local
```

The final command starts MongoDB, Redis, built API and worker, plus Vite. It seeds a diagnostic job, runs integration files serially and runs Chromium with one worker. The frontend bundle is built separately. For debugging against an already running mock stack use `pnpm exec vitest run tests/integration --no-file-parallelism --disableConsoleIntercept` and `pnpm test:e2e --workers=1`.

| Area | Evidence to inspect |
|---|---|
| Config and HTTP | Production fixture rejection, origin, request ID, readiness, safe errors and body limits |
| Identity and mail | Registration, verification, login, logout, reset, reuse, mail retries and callback authentication |
| Tenant | Staff permissions, admin approval, suspension, cross-shop and CSRF denial |
| Messaging | Embedded Signup, QR redirect, signed events, deduplication, opt-in and withdrawal, template status, export safety |
| Campaigns | Draft, scheduled work, idempotency, cancellation, retry, unknown outcome and receipt progression |
| Billing | HMAC, renewal, duplicate events, failure, expiry and entitlement gates |
| Infrastructure | Real transaction rollback, worker round trip, isolated Redis connection interruption and replacement worker |
| Chromium | Public routes, responsive navigation, authentication, dashboard and shop interactions |

The campaign integration fixture generates 10,000 eligible mock recipients. It records submission time and elapsed time including replay checks through 10,000 ACCEPTED records. Limits are raised to 1,000 per second for the fixture. These figures do not measure Meta delivery or production capacity. A forced client reconnect does not establish managed failover. See [checkpoint record](../DEVELOPMENT_PROGRESS.md) for results.

Manual smoke test with `pnpm dev` uses the [local guide](LOCAL_SETUP.md). Register, open the local email, verify and log in. Create a shop, approve from a separate admin account, publish a mock plan and authorize a mock subscription. Connect mock WhatsApp, sync an approved template and follow [CRM fixtures](customers.md). Check consent, schedule a campaign, cancel pending work and verify the dashboard. Use a second tenant to confirm denial.
