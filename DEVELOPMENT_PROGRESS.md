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

IN_PROGRESS

- [ ] Add typed mock and Graph adapters, owner-bound signup, encrypted credentials, account validation, health and disconnect in apps/api, apps/web and packages/config.
- [ ] Add MongoDB connection and webhook indexes in packages/database, signed raw webhook acceptance in API and durable async processing in apps/worker.
- [ ] Verify independent shops, replay prevention, encryption, signed fixtures, deduplication, delivery ordering, failures and browser lifecycle. Run regression, lint, types, builds and local infrastructure checks. Document Meta setup and approvals.

Inspected git status, AGENTS.md, progress and existing work. Preserve Checkpoints 1–3. Requires local replica set and Redis. Live Meta credentials and approvals pending.

## 5. WhatsApp QR generation and customer CRM

NOT_STARTED

- [ ] Implement and verify WhatsApp QR generation and customer CRM after explicit approval.

Completed work, files created or changed, dependencies, commands, decisions and results are empty. Mock and live checks pending. Assess limitations, blockers, credentials and manual steps at kickoff.

## 6. WhatsApp templates and marketing consent

NOT_STARTED

- [ ] Implement and verify WhatsApp templates and marketing consent after explicit approval.

Completed work, files created or changed, dependencies, commands, decisions and results are empty. Mock and live checks pending. Assess limitations, blockers, credentials and manual steps at kickoff.

## 7. WhatsApp bulk broadcasting and campaign engine

NOT_STARTED

- [ ] Implement and verify WhatsApp bulk broadcasting and campaign engine after explicit approval.

Completed work, files created or changed, dependencies, commands, decisions and results are empty. Mock and live checks pending. Assess limitations, blockers, credentials and manual steps at kickoff.

## 8. Razorpay recurring monthly subscriptions

NOT_STARTED

- [ ] Implement and verify Razorpay recurring monthly subscriptions after explicit approval.

Completed work, files created or changed, dependencies, commands, decisions and results are empty. Mock and live checks pending. Assess limitations, blockers, credentials and manual steps at kickoff.

## 9. Professional frontend and dashboards

NOT_STARTED

- [ ] Implement and verify Professional frontend and dashboards after explicit approval.

Completed work, files created or changed, dependencies, commands, decisions and results are empty. Mock and live checks pending. Assess limitations, blockers, credentials and manual steps at kickoff.

## 10. Production readiness, security, testing and deployment

NOT_STARTED

- [ ] Implement and verify Production readiness, security, testing and deployment after explicit approval.

Completed work, files created or changed, dependencies, commands, decisions and results are empty. Mock and live checks pending. Assess limitations, blockers, credentials and manual steps at kickoff.
