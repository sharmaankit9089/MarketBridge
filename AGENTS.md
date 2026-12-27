# MarketBridge engineering

Read this file and DEVELOPMENT_PROGRESS.md, inspect Git status and existing code before each checkpoint. Work on one approved checkpoint only. Record plan, files, prerequisites and acceptance criteria, then mark IN_PROGRESS. Preserve user changes. Update the tracker with actual commands, results, limitations and manual checks. Report and stop until explicit approval for the next checkpoint.

Use pnpm, strict TypeScript and portable scripts. Maintain a modular monolith with separate workers. Keep controllers thin, services independent of HTTP, persistence in repositories, shared models in database and providers behind adapters. Avoid unused layers. Use /api/v1, typed validation, standard envelopes and request IDs. Derive tenant from membership, scope every tenant operation, job and cache key and test isolation.

Never commit env files or log secrets. Keep public configuration separate. Reject production mocks and guard live actions. Require explicit authorization for pushes, provisioning, deployment, live payments or campaigns.

Run lint, typecheck, unit, integration, regression, browser and build checks plus applicable infrastructure tests. Track simulated and live results separately. Only mark VERIFIED after exercising acceptance criteria.
