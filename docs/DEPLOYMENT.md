# Release runbook

No infrastructure is provisioned by these files. Obtain explicit authorization for costs, provisioning, deployment and live activity separately. Use [environment reference](ENVIRONMENT_VARIABLES.md) and [external dependencies](EXTERNAL_DEPENDENCIES.md).

```mermaid
flowchart LR
  Browser --> Web[Vercel static app]
  Browser --> API[Render web service]
  Vendors --> API
  API --> Atlas[(Atlas replica set)]
  API --> Redis[(Managed Redis)]
  Worker[Render background worker] --> Atlas
  Worker --> Redis
  Worker --> Vendors
```

1. Prepare a reviewed revision. Run [verification](TESTING.md). Record commit, runtime, lockfile and rollback targets. Use a currently patched compatible Node 22 release on both hosts. Choose sibling HTTPS hosts such as app.example.org and api.example.org for Strict cookies. Verify TLS, CORS, preflight, cookie and forwarded IP handling. The API trusts one proxy hop in production. Verify the last proxy replaces untrusted forwarding headers before relying on IP rate limits.
2. In Atlas choose a dedicated environment and replica set with transactions, backups and a region close to backend services. Create a scoped application user with read/write and index creation on one database. Allow only service egress or approved private routing. Use an authenticated mongodb+srv URI with an explicit database path, encoded credentials and default TLS. Validate hello, majority transactions, indexes and a [restore drill](OPERATIONS.md).
3. Use a dedicated managed Redis-compatible instance with authenticated rediss, default certificate verification, no URL options, persistence, adequate memory and noeviction. Validate Lua, blocking commands, streams and reconnect behavior. Restrict network access. Separate environments by instance. See [BullMQ production guidance](https://docs.bullmq.io/guide/going-to-production).
4. Create a protected [Render environment group](https://render.com/docs/configure-environment-variables) named marketbridge-private for both services. Set server variables manually. Keep bootstrap credentials temporary. Avoid conflicting settings. Review [render.yaml](../render.yaml) against the [Blueprint reference](https://render.com/docs/blueprint-spec). It proposes two billable Node services with automatic deploys off. A first sync creates services and can deploy immediately. Never sync without approval. Use PORT from Render. Keep campaign and consent actions off. Production startup requires separate approval for live billing. Until then validate locally with mocks.
5. Use repo root and [vercel.json](../vercel.json) for the [Vercel project](https://vercel.com/docs/project-configuration/vercel-json). Supply only public VITE settings. Use preview-specific values and restrict production branch releases. Hash routes use the root document. Validate CSP with provider popups, QR downloads and checkout. Narrow connect-src to measured approved endpoints when hostnames are known.
6. During a maintenance window, pause producers, drain in-flight work and snapshot. Deploy compatible API and worker from the same revision. Check readiness, worker logs, backlog and webhook acceptance before promoting the web build. Verify inert smoke paths, then follow [launch gates](GO_LIVE_CHECKLIST.md).

## Rollback

Disable new submissions and external actions. Drain or pause consumers. Revert frontend and both backend artifacts to the recorded compatible revision with matching settings, provider mode and key versions. Do not switch live storage to mocks. For incompatible data changes restore to isolated storage and reconcile post-snapshot events before cutover. Check readiness, session rotation, outstanding payment events and unknown deliveries. Keep the original storage intact until reconciliation and approval.
