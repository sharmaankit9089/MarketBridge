# MarketBridge

Connect. Engage. Grow.

See [templates and consent](docs/templates.md) for template sync, previews, approval gates, interactive opt-in, withdrawal history and service-window settings.

See [WhatsApp QR and customer management](docs/customers.md) for downloads, test messages and CRM access. Set the same persistent DATA_ENCRYPTION_KEY for API and worker before receiving customer messages.

Active shop owners can [connect WhatsApp](docs/whatsapp.md) from My shops. Use mock mode for local testing.

Use [My shops](http://localhost:5173/#/shops) after signing in. See [business management](docs/shops.md) for approval, staff invitations, support and admin access.

[Register locally](http://localhost:5173/#/register) and follow the [authentication, mock inbox and Brevo guide](docs/authentication.md). Use fictitious addresses in mock mode.

Checkpoint 1 supplies a local service status page, API and diagnostic worker. See [architecture](docs/architecture.md), [health API](docs/openapi.yaml) and [checkpoint record](DEVELOPMENT_PROGRESS.md).

## Run the complete stack

Start Docker Desktop with Linux containers. From the repository root run

```powershell
docker compose up --build -d --wait
docker compose ps
curl.exe http://localhost:5000/api/v1/health/live
curl.exe http://localhost:5000/api/v1/health/ready
```

Open http://localhost:5173 and click **Check again**. Expect **Services ready**. The probes return live and ready respectively. To watch logs use `docker compose logs -f api worker`. Stop with `docker compose down`. Named volumes persist. Compose is for local use with fixed internal URLs, defaults and loopback-only host ports. Never expose these unauthenticated stores publicly.

## Develop on Windows

Use Node 22.18+ on the 22 LTS line and pnpm 12.4.2. Install with `npm install -g pnpm@12.4.2` if needed. In PowerShell use pnpm.cmd if ps1 execution is unavailable. Free ports 5000, 5173, 6379 and 27017 first.

```powershell
docker compose down
docker compose up -d --wait mongo redis
pnpm install --frozen-lockfile
pnpm dev
```

Leave the terminal open. The same URLs work in development. Restart dev after editing shared packages. A single MongoDB member advertises mongo inside Docker. Host clients use directConnection to access the mapped port. Redis uses AOF and no eviction.

## Verify

With either stack running and workspace dependencies installed, use a second terminal.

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

Defaults require no .env. For host development run `pnpm secrets` once to create an ignored .env from [.env.example](.env.example) with random development keys. Existing files are never overwritten. Shell settings take precedence. Only VITE_ values are public. Keep secrets out of them.

- NODE_ENV selects development or test. Production, live WhatsApp and live payments remain disabled.
- API_PORT and CORS_ORIGINS configure the listener and comma-separated browser origins. VITE_API_BASE_URL and VITE_APP_NAME configure the browser at build time.
- MONGODB_URI and REDIS_URL come from local services. WORKER_CONCURRENCY limits parallel jobs. RATE_LIMIT_WINDOW_MS and RATE_LIMIT_MAX_REQUESTS configure the in-process application limiter. Health probes are exempt. LOG_LEVEL controls structured logs.
- WHATSAPP_PROVIDER_MODE and PAYMENT_PROVIDER_MODE stay mock. EMAIL_PROVIDER_MODE defaults to mock. ALLOW_LIVE_CAMPAIGNS and ALLOW_LIVE_PAYMENTS stay false. Remaining template entries reserve future settings and are unused.

<!-- Original repository greeting: HEY -->
