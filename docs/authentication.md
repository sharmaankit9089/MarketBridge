# Authentication and transactional mail

## Try it locally

1. Run `docker compose up -d --build --wait`. Use http://localhost:5173/#/register with a fictitious address and a password of at least 12 characters and no more than 72 UTF-8 bytes. Keep all browser requests on localhost.
2. Wait a few seconds. With Docker, copy the worker's private mock mail to your local user profile and open the newest letter in PowerShell.

```powershell
$inbox = Join-Path $HOME '.marketbridge-mail'
New-Item -ItemType Directory -Force -Path $inbox | Out-Null
docker compose cp worker:/home/node/.marketbridge-mail/. $inbox
Get-ChildItem $inbox -Filter *.html | Sort-Object LastWriteTime -Descending | Select-Object -First 1 | Invoke-Item
```

For host development use the same commands without the docker compose cp line. Mock mail stays in the worker user's home directory, outside the repository. Never publish the inbox. Restrict access to your own user and remove the letters after testing. Container recreation clears the container copy. No HTTP inbox route exists.

3. Use the letter's link and click Verify email. Sign in, reload to refresh the session, then sign out.
4. Choose Forgot password, submit the address and repeat the mail copy step. Open the reset letter, change the password and confirm only the new password works. A newer request invalidates the previous link. Password changes end every session.
5. Optional bootstrap requires both SUPER_ADMIN_EMAIL and SUPER_ADMIN_PASSWORD in the ignored .env before API startup. Generate a unique strong password. Bootstrap inserts an active Super Admin once, refuses to promote an existing shopkeeper, and never overwrites credentials. Remove bootstrap settings and recreate the API after provisioning.

## Security model

Run `pnpm secrets` before first startup for stable local JWT_ACCESS_SECRET and JWT_REFRESH_SECRET values. If absent, mock development creates independent ephemeral keys, so restarting the API requires signing in again. Use independent random secrets of at least 32 characters. JWT_ACCESS_EXPIRY supports 1–30 minutes and JWT_REFRESH_EXPIRY supports 1–30 days. Defaults are 15m and 7d. JWT_ISSUER and JWT_AUDIENCE scope access tokens. The default verification and reset lifetimes are 1440 and 15 minutes from request. APP_URL supplies trusted link origins. Host mode reads .env, Compose uses local URLs and default lifetimes with selected variables forwarded by docker-compose.yml.

POST JSON to /api/v1/auth with Origin matching CORS_ORIGINS, X-MarketBridge set to 1 and browser credentials enabled. Protected endpoints require Authorization with a Bearer access token. Refresh uses a path-scoped HttpOnly SameSite=Strict cookie. Deploy the app and API under the same site over HTTPS. Access tokens live only in memory. The server checks active membership in a session on every authenticated request. Clients should serialize refreshes across tabs because replay revokes that session. Sign out via logout or revoke a listed session by ID. The account status endpoint requires Super Admin and only transitions active and suspended non-admin accounts.

Users have unique canonical email, bounded sessions (last ten) and sparse verification/reset hash indexes. Password hashes use bcrypt cost 12 outside tests. MongoDB transactions pair state changes with emailDeliveries rows linked by userId. Status and creation time index the pending work, and a sparse provider ID index supports callbacks. UTC timestamps govern expiry. Only delivery identifiers enter BullMQ. Workers prioritize authentication mail, retry transient errors with exponential backoff and honor provider throttling. The Redis budget counts attempts per UTC day across workers, including retries. Expired links and superseded requests are skipped. Job IDs and terminal state checks reduce duplicates. A provider acceptance followed by a database failure can still cause a duplicate. Record retention and full production setup remain for Checkpoint 10.

## Brevo setup and testing

1. Create the organization's [Brevo account](https://www.brevo.com/) and complete activation. In sender and domain settings add a domain you control, publish the DNS records shown by Brevo and check authentication. Add and verify a sender address on that domain.
2. In SMTP and API settings generate a dedicated API key. Store it only as BREVO_API_KEY. Configure BREVO_SENDER_EMAIL, BREVO_SENDER_NAME and optionally BREVO_REPLY_TO_EMAIL. The API base is pinned to https://api.brevo.com/v3. See the [send endpoint](https://developers.brevo.com/reference/send-transac-email).
3. Confirm the account's sending quota and set BREVO_EMAIL_DAILY_LIMIT accordingly. The default 300 is a local budget, not a provider entitlement. Set persistent signing keys. Leave EMAIL_PROVIDER_MODE at mock until authorized to send. Use a separate test database and Redis for live trials to avoid processing development requests. Set EMAIL_PROVIDER_MODE to live on API and worker together only for an authorized trial.
4. For [transactional callbacks](https://developers.brevo.com/docs/transactional-webhooks), configure the HTTPS URL ending in /api/v1/auth/brevo/events and a Bearer credential matching BREVO_WEBHOOK_AUTH_SECRET (at least 32 random characters). Subscribe to delivered and failure events. Accepted means the provider acknowledged the send. Check delivered or bounced status and provider logs before claiming delivery. Without authenticated callbacks only acceptance is tracked.
5. Test with an authorized address, verify receipt of the verification, welcome, reset and changed messages. Never paste secrets, links or recipient information into logs. Authentication errors suggest checking the API key and sender. For 429 check quotas and provider throttling. For missing messages check activation, DNS, spam, emailDeliveries state, worker health and expired links. Run `pnpm test` for simulated transport checks. No marketing sends are implemented.
