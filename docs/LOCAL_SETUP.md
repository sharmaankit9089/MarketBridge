# Native development

Use Node 22.18+ and pnpm 12.10.0 from the repository root. On Windows use PowerShell, pnpm.cmd and Ubuntu WSL with curl and tar. Linux needs redis-server, curl and tar. Use dedicated local data. Free ports 27017, 6379, 5000 and 5173.

```sh
pnpm install --frozen-lockfile
pnpm secrets
pnpm dev
```

Skip secrets when .env exists. Set persistent independent keys, optional local admin bootstrap values and mock modes as described in [configuration](ENVIRONMENT_VARIABLES.md). The supervisor starts Mongo rs0, Redis, API, workers and Vite. Visit http://localhost:5173 and check http://localhost:5000/api/v1/health/ready. Use fictitious data. Mock email is under ~/.marketbridge-mail. Stop with Ctrl+C. Keep local data and keys private. See [README](../README.md) for storage paths and externally managed services.

For a complete check stop dev first and follow [testing](TESTING.md). Port conflicts usually indicate another running supervisor. Verify its identity before stopping anything.
