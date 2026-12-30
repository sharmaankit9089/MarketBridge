# MarketBridge development

## 1. Project foundation and infrastructure

VERIFIED

### Implementation and design

- [x] Created pnpm workspace, locked dependencies, strict TypeScript, ESLint, Prettier, ignore files, .env.example and CI in .github/workflows/ci.yml.
- [x] Created apps/web (React, Vite, Tailwind, Lucide), apps/api (Express, CORS, Helmet, express-rate-limit), apps/worker (BullMQ) and packages/config, packages/database and packages/shared (Zod, dotenv, Pino, Mongoose, ioredis, typed health contracts).
- [x] Created scripts/secrets.mjs and scripts/seed.ts, infrastructure/docker Dockerfiles, docker-compose.yml, docs/architecture.md, docs/openapi.yaml, AGENTS.md, this tracker, playwright.config.ts and tests/{unit,integration,browser}. Updated the original README with start and verification procedures.
- [x] Verified local startup, readiness, liveness, worker delivery, transaction rollback, browser recovery and quality gates.

The modular API and independent worker share connections and contracts. The status page checks MongoDB primary and Redis through the API. Loopback-only data ports, single-member rs0 and direct host connections support Windows. No tenant records exist yet. Seed is an idempotent development probe. Error responses and logs omit raw errors and request payloads. Local rate limits are per API process.

### Validation record

Started with a clean main and only README.md. Used git status -sb, docker desktop start, docker compose config -q, docker compose up -d --wait mongo redis, pnpm install, pnpm exec playwright install chromium, pnpm format and pnpm dev. Device Guard blocked the downloaded pnpm 10 executable. Pinned installed pnpm 12.4.2 on Node 22.18. Corrected Windows workspace quoting and localhost URL validation after the initial suite failed to load. Secret generator smoke check in a temporary directory verified key generation and overwrite protection. Git ignores .env.

- pnpm lint, pnpm typecheck and pnpm build passed. Rollup removed unsupported annotation comments in Zod. ESLint 9 emitted a deprecation warning.
- pnpm test passed all 11 Vitest configuration and Supertest HTTP checks.
- pnpm seed succeeded. pnpm test:integration passed one MongoDB rollback and Redis/BullMQ worker round trip. pnpm test:e2e passed one Chromium outage and recovery test. Both /api/v1/health probes returned success. No previous checkpoints to regress.
- Local verification uses real MongoDB and Redis. Mock configuration and disabled live switches tested. External adapters, live verification, deployments and hosted CI runs are outside this checkpoint. No provider credentials required. Production and live startup remain disabled.

Manual checks are in [README](README.md).

Docker Compose passed with docker compose up --build -d --wait. All five services running locally. Repeated integration and browser checks against the containers passed, worker logged completion, and both HTTP probes succeeded. No outstanding Checkpoint 1 blockers. Await explicit approval before beginning Checkpoint 2.

## 2. Authentication and Brevo transactional email

VERIFIED

- [x] Implemented registration, verification and resend, login, logout, refresh rotation and reuse detection, password recovery and change, protected profiles, session listing and revocation, account status transitions and Super Admin bootstrap.
- [x] Implemented ten multipart templates, BullMQ priorities, quota handling, retry, mock inbox, Brevo REST transport and authenticated delivery callbacks.
- [x] Added React authentication pages, OpenAPI paths, configuration, documentation, isolation fixtures and regression tests.

### Changes and decisions

Created apps/api/src/error.ts, apps/api/src/modules/auth/{routes,service}.ts, apps/web/src/auth.tsx, apps/worker/src/mail/{providers,worker}.ts, packages/database/src/accounts.ts, docs/authentication.md and tests/{auth-fixture.ts,browser/auth.spec.ts,integration/auth.test.ts,unit/email.test.ts}. Updated api and web manifests, pnpm-lock.yaml, root manifest formatting, API app/server, web main, worker entry, config and database exports, docker-compose.yml, docs/openapi.yaml, docs/architecture.md, README.md and this tracker. The existing .env.example already reserves all settings.

Installed bcryptjs for hashing, jose for signed access tokens, cookie for refresh parsing, Zod directly in the API and react-router for hash routes. Embedded sessions are bounded to ten and checked on every protected request. Transactions pair account mutations with email intents. Only IDs enter the queue. See [architecture](docs/architecture.md) for data flow.

### Validation

Started from clean main with Docker MongoDB and Redis available. Ran git status -sb, docker compose ps, pnpm --filter @mb/api add bcryptjs jose cookie zod@4, pnpm --filter @mb/web add react-router@7, pnpm format, pnpm lint, pnpm typecheck, pnpm build, pnpm test, pnpm test:integration, pnpm test:e2e, docker compose config -q and docker compose up -d --build --wait. Corrected initial web tuple typing errors. Final lint, type checking, builds and git diff --check passed. 17 unit/HTTP, 4 integration and 2 Chromium tests passed with zero failures including Checkpoint 1 regressions. Integration used real MongoDB and Redis with disposable test records. Playwright ran with an isolated authentication API and mock worker. Brevo message-ID normalization accounts for optional brackets.

Mock verification passed including retry, quota, token replay, invalid or expired tokens, session revocation, account suspension and recovery. Simulated Brevo send and callback checks passed. Local Compose smoke verified registration, mock verification and welcome delivery, login and logout with disposable records.

Live verification pending. No live sends, hosted CI, pushes or deployments. Requires a Brevo account, API key, verified sender and optional webhook secret with a reachable HTTPS endpoint. No blocker to local use. Production remains disabled. Local keys are ephemeral unless configured, rate limits are per API process, mail attempts count toward a UTC budget and delivery is at least once. See [manual instructions](docs/authentication.md) for setup and limitations. Await explicit approval for Checkpoint 3.

## 3. Multi-tenancy, shop management and Super Admin

VERIFIED

- [x] Created shared business contracts, indexed shop, staff, support, notification and audit collections. Scoped access to authenticated ownership or current staff membership.
- [x] Added owner profile and preferences, email-bound invitations and permissions, removal, progress and notifications. Implemented searchable admin directory, business approval, suspension, reactivation, support and activity.
- [x] Integrated onboarding and entitlement checks. Verified two independent shops, forged access, revoked permissions, suspension, support isolation, audit and mock invitation delivery.
- [x] Rebuilt and verified the local stack and documented the browser walkthrough.

### Decisions and changes

Reviewed git status, AGENTS.md and the previous tracker first. Preserved the uncommitted Checkpoint 2 changes. Created packages/{database,shared}/src/shops.ts, apps/api/src/modules/shops/{routes,service,entitlements}.ts, apps/web/src/shops.{tsx,css}, tests/integration/shops.test.ts and docs/shops.md. Updated shared and database exports, accounts.ts, config, .env.example, docker-compose.yml, the Express app, React routes/auth, worker mail handling, tests/browser/auth.spec.ts, OpenAPI, README and tracker. No new dependencies.

Each owner can own one business and be staff at other businesses. Invitations last seven days and require a verified matching account. Staff permissions are per shop. Sensitive changes are transactional with audit records. Approval defaults on through SHOP_APPROVAL_REQUIRED. A logo is an HTTPS URL. Unpaid access is isolated to development/test. Suspended shops cannot pass campaign authorization. No campaign execution, live integration or billing was added.

### Results and remaining work

- Ran pnpm format, pnpm lint, pnpm typecheck, pnpm exec tsc --noEmit, pnpm build and git diff --check successfully. Fixed the shop filter type and an optional audit target that MongoDB serialized as null.
- pnpm test passed 17/17. pnpm test:integration passed 5/5 with MongoDB and Redis. The first combined browser journey timed out. Split authentication and business scenarios. pnpm test:e2e --workers=1 passed 3/3 including owner creation, support, admin approval and audit.
- docker compose config -q, docker compose build api worker, docker compose build web and docker compose up -d --no-build --wait succeeded. Container smoke test verified registration, shop creation, scoped detail, pending status, notification and audit. Temporary data removed.

Mock invitation delivery verified. Live email still needs Brevo credentials and was not attempted. No new external credentials needed. Manual verification and Super Admin setup are in [the shop guide](docs/shops.md). Local Docker builds were slow. No outstanding Checkpoint 3 blockers. Wait for explicit approval for Checkpoint 4.

## 4. Meta WhatsApp Cloud API integration

VERIFIED

- [x] Add typed mock and Graph adapters, owner-bound signup, encrypted credentials, account validation, health and disconnect in apps/api, apps/web and packages/config.
- [x] Add MongoDB connection and webhook indexes in packages/database, signed raw webhook acceptance in API and durable async processing in apps/worker.
- [x] Verify independent shops, replay prevention, encryption, signed fixtures, deduplication, delivery ordering, failures and browser lifecycle. Run regression, lint, types, builds and local infrastructure checks. Document Meta setup and approvals.

### Decisions and changes

Reviewed Git, AGENTS.md, progress and existing modules before work. Preserved Checkpoints 1–3. Added apps/api/src/modules/whatsapp, apps/web/src/{meta-signup.ts,whatsapp.tsx}, packages/database/src/whatsapp.ts, apps/worker/src/whatsapp.ts and unit, integration and browser tests. Updated app registration, shops UI, worker startup, database exports and accounts, configuration, secrets generator, Compose, test fixture, README and OpenAPI. No new packages.

Each active shop has one exclusive WABA and phone. Signup state is single-use and bound to the owner session for five minutes. AES-256-GCM protects stored tokens and routed event payloads. Expiry requires reauthorization. MongoDB persists signed events before acknowledgement. BullMQ carries shop and event IDs. The worker processes receipts and revocations. Coexistence depends on eligibility. No CRM imports or campaign endpoint.

### Verification on 28–29 December 2026

- Local mock VERIFIED. Ran pnpm secrets for the missing ignored local .env, pnpm lint, pnpm typecheck, pnpm build and git diff --check successfully. Vite warned about the host chunk size and Zod annotations. The final Docker JS bundle was 376.74 kB.
- pnpm test passed 21/21. pnpm test:integration --no-file-parallelism passed 6/6 against MongoDB replica set and Redis. pnpm test:e2e --workers=1 passed 4/4 including authentication, shop approval, outage recovery and the WhatsApp lifecycle.
- docker compose config -q, docker compose build, docker compose build web and docker compose up -d --no-build --wait passed. MongoDB temporarily reported unhealthy during the slow build and recovered. Verified all five services running, the latest web bundle and API readiness. A disposable mock mapping passed challenge verification, unsigned rejection (401) and two identical signed submissions (200) with one processed event, no plaintext body in the event and one audit record. Removed temporary fixture rows.
- Live Meta verification pending. Graph calls used a simulated transport. Requires authorized HTTPS staging, app credentials, configuration ID, webhook configuration, permissions and applicable Meta approvals. No deployment or live sends. See [WhatsApp setup and manual checks](docs/whatsapp.md). Run docker compose up -d --no-build --wait then open My shops as an active shop owner, authorize a mock account, check, reconnect and disconnect. Wait for explicit approval for Checkpoint 5.

## 5. WhatsApp QR generation and customer CRM

VERIFIED

- [x] Add authenticated QR management, anonymous counted redirect, branded print and image downloads in apps/api and apps/web.
- [x] Preserve Checkpoint 4 tracker edits. Extend webhook normalization, apps/worker and packages/database for scoped identity, interaction and consent records. Require MongoDB replica set, Redis and a connected active shop for acquisition.
- [x] Verify unique QR, signed inbound, replay, missing phone, tenant isolation, search, filters, tags, deletion, safe CSV and Excel. Run regression and Docker checks and document manual steps.

### Decisions and changes

Inspected Git, instructions, tracker and existing modules. Added apps/api/src/modules/customers/{service,routes}.ts, apps/web/src/customers.{tsx,css}, apps/worker/src/customers.ts, packages/database/src/customers.ts, packages/config/src/vault.ts, tests/unit/customers.test.ts and docs/customers.md. Updated app registration, shops, WhatsApp routes and processing, shared configuration and database exports, Compose, API manifest, lockfile, test fixture, browser and integration tests, README and OpenAPI. Installed qrcode, @types/qrcode and exceljs via pnpm --filter @mb/api add.

One active code per connected shop. Regeneration resets counts and invalidates old URLs. Redirect counts include repeat visits. A signed message creates or updates a scoped customer. A matching subscription message or STOP / UNSUBSCRIBE creates separate evidence. Processed inbound bodies are removed. Customer deletion removes local consent history. Owners manage QR, export and deletion. Staff with customers permission can view and tag. Lists paginate by 20, filtered exports allow 5,000 rows. No manual creation, imports or campaign execution.

### Results on 29 December 2026

- Local mock VERIFIED. pnpm lint, pnpm typecheck, pnpm build, git diff --check and docker compose config -q passed. Vite warned about host chunk size. pnpm test passed 22/22. pnpm exec vitest run tests/integration/whatsapp.test.ts passed. pnpm test:integration --no-file-parallelism passed 6/6 with MongoDB, Redis and BullMQ.
- pnpm test:e2e --workers=1 initially passed 3/4. Diagnosed ExcelJS module loading failure in Playwright, changed to lazy CommonJS loading and added HTTP assertions. A retry during Docker packaging timed out. Final independent run passed 4/4 including PNG/SVG, print media, signed message, tags, CSV/XLSX and deletion.
- docker compose build api worker and docker compose build web passed. The final docker compose build api after the Excel fix compiled successfully but Docker stopped during packaging. Ran docker desktop start and an incremental docker build --pull=false -t marketbridge-api:latest -f - apps/api/dist/modules/customers using the built API image and updated service.js. docker compose up -d --no-build --wait succeeded. All five services running. A disposable Node smoke test verified the served web bundle, authenticated QR generation, counted redirect without customer creation, replayed signed contact-only webhook, one customer and consent, and Excel readback with formula-like text preserved. Temporary records removed.
- Live verification pending. Requires Meta approval, credentials, a connected real number and public HTTPS API_URL. No external sends, deployment, handset scan or physical printing. API and worker share the same persistent DATA_ENCRYPTION_KEY. For manual verification open My shops as a connected active owner, generate a code, download and preview print, then exercise CRM with the signed fixture in the [walkthrough](docs/customers.md). Wait for explicit Checkpoint 6 approval.

## 6. WhatsApp templates and marketing consent

VERIFIED

- [x] Extend database models and worker for tenant-bound versioned consent history, one-time interactive prompts, opt-out, re-subscription and service window checks.
- [x] Extend provider, API, configuration and web UI for WABA sync, drafts, languages, examples, media, buttons, submission, previews and approved marketing selection.
- [x] Verify mock transitions, eligibility, permissions, isolation, regression, browser, builds and MongoDB/Redis worker behavior. Record rate and billing settings. Live work requires separate authorization, credentials and Meta approval.

### Implementation and scope

Reviewed Git, instructions, previous checkpoints and existing code before implementation. Shared the server provider through packages/whatsapp with a new policy module. Added database and shared template modules, API modules/templates, worker replies.ts, web templates.tsx, tests/unit/templates.test.ts and docs/templates.md. Updated customer storage, API, worker, shop and customer views, config, .env.example, workspace manifests and lockfile, Dockerfiles, Compose, README, OpenAPI and WhatsApp integration/browser tests. Ran pnpm install --offline for workspace links. No additional third-party dependency.

Selected templates must belong to the current WABA and have a supported, approved marketing status synced within 24 hours. Mock submission stays pending. Media uses provider handles and previews indicate attachment type. Consent decisions include evidence, STOP, one-time prompt context and explicit re-subscription. A separate 24-hour inbound window controls service replies. Policy estimates are configurable and unknown by default. No campaign path or real send was enabled.

### Verification on 29 December 2026

- Local mock VERIFIED. pnpm lint, pnpm typecheck, pnpm exec tsc --noEmit, pnpm build, git diff --check and docker compose config -q passed. Vite warned about the host JS chunk exceeding 500 kB. pnpm exec vitest run tests/unit --no-file-parallelism passed 24/24.
- Initial integration and browser startup checks failed with MongoDB connection timeouts. Docker returned 502. Restarted Docker Desktop, recreated the local Mongo container with its named volume, capped WiredTiger cache at 256 MB and reduced health probe frequency. pnpm exec vitest run tests/integration --no-file-parallelism passed 6/6. pnpm test:e2e --workers=1 passed 4/4. Verified signed Yes and No, replay, no repeated prompt after decline, STOP, resubscription, templates, previews, isolation, selection and previous flows.
- Built incremental local images using docker build --pull=false against existing images and compiled output. Clean Dockerfile builds remain unverified. After another probe timeout the application database readiness check passed. The final docker compose up -d --no-build --wait reported all five services healthy. A temporary mock shop verified served UI, signup, sync, approval rejection, interactive opt-in, withdrawal and history in the running containers. Test database records removed. Automatic approval review blocked recursive cleanup of the temporary compiled Docker context under %TEMP%/mb-c6-4298e8e7-da35-4b12-b28c-e33f790d1780.
- Manual checks and rate settings are in [templates and consent](docs/templates.md). Open a connected active shop, sync, select weekend_offers, preview a new draft, submit and inspect pending status and CRM consent history. Live verification pending authorized HTTPS staging, Meta credentials, permissions, media handles, real approvals and billing settings. No push, deployment or live traffic. Await approval for Checkpoint 7.

## Native development migration

VERIFIED locally for startup and application tests. The combined pnpm verify:local run was interrupted. Integration and browser suites passed separately on the native stack. Automated shutdown and hosted CI remain unverified.

User-approved infrastructure change between Checkpoints 6 and 7. Preserve previous verification records, local secrets and existing database volumes. Replace the local stack, CI workflow, project scripts and setup guides. Verify native MongoDB replica readiness, Redis, API, worker, browser, regressions and shutdown on this machine. No campaign work.

Removed Compose, both Dockerfiles and the ignore file. Replaced CI startup and active documentation. Added scripts/setup-local.mjs and scripts/local.mjs, ignored local storage and added the MongoDB driver as a development dependency. Windows Application Control rejected the unsigned Windows MongoDB executable. Removed that download and used MongoDB Community 8.0.40 inside the existing Ubuntu WSL distribution with the SHA-256 checked community Windows Redis 7.4.11 build. The application database had no records. Existing volumes are retained separately, including the prior Redis state. No system uninstall. Fixed WSL argument handling and native pnpm executable invocation. Verified API readiness, replica primary and a seeded diagnostic job with pnpm verify:local. Hosted CI is untested.

## 7. WhatsApp bulk broadcasting and campaign engine

VERIFIED (local mock campaigns only)

- [x] API and database. Authenticate tenant membership, resolve opted-in audience, validate templates, pricing and atomic limits, persist idempotent drafts, schedules and recipients.
- [x] Worker and provider. Add separate BullMQ orchestration and delivery, recovery, cancellation, throttles, final eligibility checks, retries and status webhook analytics.
- [x] Web and tests. Add campaign wizard, polling and history. Verify isolation, fail-safe delivery, scheduled recovery and at least 1,000 simulated recipients on local MongoDB and Redis. No live sends or billing.

### Implementation and files

- apps/api/src/modules/campaigns and app.ts implement all nine campaign endpoints, require membership and permissions, and validate the account, audience and approved template. POST returns 202 for launches after durable storage. No provider calls occur in the request.
- packages/database/src/campaigns.ts, accounts.ts and index.ts add indexed campaign, recipient, pricing and quota records. Transactions protect UTC reservations and recipient snapshots. Unique keys prevent duplicate launches.
- packages/whatsapp/src/campaigns.ts and index.ts support personalised components, fingerprints and cumulative delivery metrics. apps/worker/src/campaigns.ts, index.ts and whatsapp.ts reconcile due work through BullMQ and Redis throttles. Only explicit transient rejections retry. Uncertain results go to UNKNOWN.
- apps/web/src/campaigns.tsx, shops.tsx and auth.tsx add the six-step wizard, history, recipient pages and 30-second polling. README.md and docs/campaigns.md describe setup, routes, controls and manual tests. No additional campaign libraries.
- packages/config/src/index.ts and .env.example add CAMPAIGN_CONCURRENCY, CAMPAIGN_GLOBAL_PER_SECOND, CAMPAIGN_SHOP_PER_SECOND, CAMPAIGN_DAILY_LIMIT and CAMPAIGN_DAILY_BUDGET from operator limits. CAMPAIGN_PRICE_COUNTRY, CAMPAIGN_PRICE_SOURCE and CAMPAIGN_PRICE_EFFECTIVE_FROM describe the operator's configured unit price. No provider credentials needed for mocks.

### Local verification

- pnpm.cmd typecheck, pnpm.cmd lint and pnpm.cmd build passed. Fixed the initial BullMQ listener typing error. Vite warned about a 659.20 kB minified chunk.
- pnpm.cmd exec vitest run tests/unit tests/integration --no-file-parallelism --disableConsoleIntercept passed all 33 tests across 11 files on local MongoDB and Redis. Added tests/auth-fixture.ts support, tests/unit/campaigns.test.ts and tests/integration/campaigns.test.ts. Simulated 10,001 contacts including one opt-out, 10,000 mock acceptances. Local HTTP response took 1,437 ms with the campaign worker offline. Elapsed time through replay checks and recovered processing was 84,953 ms with test limits set to 1,000 per second. Verified isolation, reservation rejection, draft scheduling, cancellation, replay conflicts, post-launch opt-out, transient rejection, definite failure, uncertain outcome and out-of-order status metrics.
- pnpm.cmd test:e2e --workers=1 passed all four Chromium tests. The first run had a dependency startup failure during concurrent compilation and a premature preview assertion. Moved campaign steps in tests/browser/whatsapp.spec.ts after customer opt-in and tagging and reran serially. Verified preview, launch, cancellation, auth, shop, QR, export and health flows.
- Final pnpm.cmd exec tsc --noEmit, pnpm.cmd exec eslint tests/unit/campaigns.test.ts tests/browser/whatsapp.spec.ts and git -c core.safecrlf=false diff --check passed. GET /api/v1/health/ready returned ready.

### Manual checks and limitations

Run pnpm dev and open http://localhost:5173/#/shops as an active owner. Connect mock WhatsApp, sync templates and create a test subscriber as described in docs/campaigns.md. Select New campaign, review the personalised preview, send or schedule, inspect statistics, and cancel a pending campaign. Mock acceptance does not imply delivery.

Live sending is blocked. Meta credentials, account-specific limits, delivery and billing remain unverified. Prices use one operator-configured rate and are estimates only. Reservations persist after cancellation and in-flight sends may finish. Production subscription checks await Checkpoint 8. No deployment, external messages or payments.

## 8. Razorpay recurring monthly subscriptions

IN_PROGRESS

- [ ] Add immutable monthly plan versions, provider adapters, subscription and payment repositories in packages/database, shared contracts and validated server config. Require local MongoDB replica, Redis and mock mode. Check official Razorpay docs before implementing provider requests.
- [ ] Add billing API and worker, signed checkout and raw webhook validation, event deduplication, reconciliation, email and central entitlement checks including grace, cancellation, expiry and audited overrides.
- [ ] Add owner and admin billing panels and docs. Verify signatures, isolation, renewal, payment failures, limits, cancellation, duplicate events, admin metrics and browser workflows with mock data. Run regression, build, lint and type checks. Razorpay test credentials optional, no live payments.

## 9. Professional frontend and dashboards

NOT_STARTED

- [ ] Implement and verify Professional frontend and dashboards after explicit approval.

Completed work, files created or changed, dependencies, commands, decisions and results are empty. Mock and live checks pending. Assess limitations, blockers, credentials and manual steps at kickoff.

## 10. Production readiness, security, testing and deployment

NOT_STARTED

- [ ] Implement and verify Production readiness, security, testing and deployment after explicit approval.

Completed work, files created or changed, dependencies, commands, decisions and results are empty. Mock and live checks pending. Assess limitations, blockers, credentials and manual steps at kickoff.
