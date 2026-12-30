# MarketBridge

Connect. Engage. Grow.

See [WhatsApp campaigns](docs/campaigns.md) for mock sends, scheduling, audience filters and delivery reports.

See [templates and consent](docs/templates.md) for template sync, previews, approval gates, interactive opt-in, withdrawal history and service-window settings.

See [WhatsApp QR and customer management](docs/customers.md) for downloads, test messages and CRM access. Set the same persistent DATA_ENCRYPTION_KEY for API and worker before receiving customer messages.

Active shop owners can [connect WhatsApp](docs/whatsapp.md) from My shops. Use mock mode for local testing.

Use [My shops](http://localhost:5173/#/shops) after signing in. See [business management](docs/shops.md) for approval, staff invitations, support and admin access.

[Register locally](http://localhost:5173/#/register) and follow the [authentication, mock inbox and Brevo guide](docs/authentication.md). Use fictitious addresses in mock mode.

Checkpoint 1 supplies a local service status page, API and diagnostic worker. See [architecture](docs/architecture.md), [health API](docs/openapi.yaml) and [checkpoint record](DEVELOPMENT_PROGRESS.md).

## Run locally

Use Node 22.18+ and pnpm 12.4.2. On Windows x64 use the Ubuntu WSL distribution with curl and tar for MongoDB and open PowerShell in this directory. Use pnpm.cmd if PowerShell restricts ps1 launchers.

```powershell
pnpm install --frozen-lockfile
pnpm dev
```

Open [MarketBridge](http://localhost:5173). The first run downloads MongoDB Community 8.0.40 and a [community Windows Redis 7.4.11 build](https://github.com/redis-windows/redis-windows/releases/tag/7.4.11), checks pinned SHA-256 digests and extracts them with tar. Keep room for the MongoDB download and extracted files. Setup creates a private .env only when missing. On Ubuntu 24.04 x64 install redis-server and leave port 6379 free. Other platforms can provide mongod and redis-server on PATH.

The launcher runs one replica member on 127.0.0.1:27017, Redis with AOF and no eviction on 127.0.0.1:6379, API on port 5000, the worker and Vite on 5173. Keep the terminal open. Use Ctrl+C to stop. Redis data persists under .local/data. Windows uses ~/.local/share/marketbridge/data inside Ubuntu for MongoDB. Linux uses .local/data/mongo. Keep this folder private. Restart after backend or shared code changes. Check [API readiness](http://localhost:5000/api/v1/health/ready).

For separately managed services, set MONGODB_URI to a replica set and REDIS_URL to a dedicated Redis with no eviction. Use `pnpm dev:apps` to run only the application processes with file watchers. Local tests always require isolated loopback databases.

## Verify

With pnpm dev running, use a second terminal. For an isolated run, stop dev first and run pnpm setup:local, pnpm build, pnpm exec playwright install chromium and pnpm verify:local.

```powershell
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm seed
pnpm test:integration
pnpm exec playwright install chromium
pnpm test:e2e
```

Seed adds a deduplicated diagnostic probe. Check worker output for Diagnostic completed on first insert. Integration tests use loopback stores, a unique record in marketbridge_test and a unique job on the diagnostic queue. They require a running worker. Playwright checks failure and retry against the default local URLs. It can also start the compiled API and Vite when those ports are free. Use only dedicated local services. Format with `pnpm format`.

## Configuration

Local setup automatically creates an ignored .env from [.env.example](.env.example) with random development keys. Existing files are never overwritten. Shell settings take precedence. Only VITE_ values are public. Keep secrets out of them.

- NODE_ENV selects development or test. Production, live WhatsApp and live payments remain disabled.
- API_PORT and CORS_ORIGINS configure the listener and comma-separated browser origins. VITE_API_BASE_URL and VITE_APP_NAME configure the browser at build time.
- MONGODB_URI and REDIS_URL come from local services. WORKER_CONCURRENCY limits parallel jobs. RATE_LIMIT_WINDOW_MS and RATE_LIMIT_MAX_REQUESTS configure the in-process application limiter. Health probes are exempt. LOG_LEVEL controls structured logs.
- WHATSAPP_PROVIDER_MODE and PAYMENT_PROVIDER_MODE stay mock. EMAIL_PROVIDER_MODE defaults to mock. ALLOW_LIVE_CAMPAIGNS and ALLOW_LIVE_PAYMENTS stay false. Remaining template entries reserve future settings and are unused.

<!-- Original repository greeting: HEY -->
