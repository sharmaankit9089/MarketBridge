# MarketBridge

Connect. Engage. Grow.

[Public website](http://localhost:5173/) and [dashboard guide](docs/dashboards.md)

[Monthly billing and Razorpay test setup](docs/billing.md) covers publishing plans and enabling shop features.

See [WhatsApp campaigns](docs/campaigns.md) for mock sends, scheduling, audience filters and delivery reports.

See [templates and consent](docs/templates.md) for template sync, previews, approval gates, interactive opt-in, withdrawal history and service-window settings.

See [WhatsApp QR and customer management](docs/customers.md) for downloads, test messages and CRM access. Set the same persistent DATA_ENCRYPTION_KEY for API and worker before receiving customer messages.

Active shop owners can [connect WhatsApp](docs/whatsapp.md) from My shops. Use mock mode for local testing.

Use [My shops](http://localhost:5173/#/shops) after signing in. See [business management](docs/shops.md) for approval, staff invitations, support and admin access.

[Register locally](http://localhost:5173/#/register) and follow the [authentication, mock inbox and Brevo guide](docs/authentication.md). Use fictitious addresses in mock mode.

See [architecture](docs/ARCHITECTURE.md), [API and Postman](docs/API_DOCUMENTATION.md), [test procedure](docs/TESTING.md) and the [checkpoint record](DEVELOPMENT_PROGRESS.md).

## Run locally

Use Node 22.18+ and pnpm 12.10.0. On Windows x64 use the Ubuntu WSL distribution with curl and tar for MongoDB and open PowerShell in this directory. Use pnpm.cmd if PowerShell restricts ps1 launchers.

```powershell
pnpm install --frozen-lockfile
pnpm dev
```

Open [MarketBridge](http://localhost:5173). The first run downloads MongoDB Community 8.0.40 and a [community Windows Redis 7.4.11 build](https://github.com/redis-windows/redis-windows/releases/tag/7.4.11), checks pinned SHA-256 digests and extracts them with tar. Keep room for the MongoDB download and extracted files. Setup creates a private .env only when missing. On Ubuntu 24.04 x64 install redis-server and leave port 6379 free. Other platforms can provide mongod and redis-server on PATH.

The launcher runs one replica member on 127.0.0.1:27017, Redis with AOF and no eviction on 127.0.0.1:6379, API on port 5000, the worker and Vite on 5173. Keep the terminal open. Use Ctrl+C to stop. Redis data persists under .local/data. Windows uses ~/.local/share/marketbridge/data inside Ubuntu for MongoDB. Linux uses .local/data/mongo. Keep this folder private. Restart after backend or shared code changes. Check [API readiness](http://localhost:5000/api/v1/health/ready).

For a remote development replica set with local Redis, set MONGODB_URI in the private .env to an authenticated mongodb+srv URI with a database path such as /marketbridge before any query string. Keep the default REDIS_URL and use `pnpm dev`. The launcher skips local MongoDB and separates Redis data by cluster and database under .local/remote-*. Existing local records stay in place. Restart after editing .env. Stop dev before `pnpm verify:local`, which overrides the MongoDB URI for its own processes and uses isolated local storage.

For separately managed MongoDB and Redis, use a dedicated Redis with no eviction and run `pnpm dev:apps` to start only the application processes with file watchers. Local tests always require isolated loopback databases.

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

## Configuration and operations

Start with [local setup](docs/LOCAL_SETUP.md) and the [environment reference](docs/ENVIRONMENT_VARIABLES.md). Use mocks locally. For an authorized release follow [deployment](docs/DEPLOYMENT.md), [security](docs/SECURITY.md), [operations](docs/OPERATIONS.md) and the [go-live gates](docs/GO_LIVE_CHECKLIST.md).

<!-- Original repository greeting: HEY -->
