# Shop management

After [account verification](authentication.md), sign in and select [My shops](http://localhost:5173/#/shops). Each owner can register one business and join other shops as staff. Staff access comes from an active membership in the selected business. The API checks that membership on each request.

## Local walkthrough

1. Follow the [Super Admin bootstrap guide](authentication.md) with a separate administrator address. Start the local stack with `docker compose up --build -d --wait`. Use localhost throughout.
2. Enter the business name, public ID (3–40 lowercase letters, digits or internal hyphens), category, business email, phone (10–15 digits, optional leading +), address and time zone. The logo field accepts an optional HTTPS URL. Language stores the business preference. Save to view onboarding.
3. Sign in as Super Admin in a different browser profile. Select Manage businesses and filter by pending status. Open the shop and approve it. SHOP_APPROVAL_REQUIRED defaults to true. Setting it to false before creating a shop activates new shops automatically. Existing shops keep their current status.
4. Reopen the active shop as owner. Invite a second email with the desired permissions. The worker sends an invitation through the configured transactional provider. The recipient registers or signs in with the matching verified email and accepts in My shops. Invitations expire after seven days.
5. Profile permission allows staff to edit name, category, description, address and logo. Contact fields, public ID, preferences and team management remain owner-only. Other permissions reserve access for future features. Revocation takes effect on subsequent requests.
6. Suspend the shop as Super Admin. Owners retain read access and can contact support. Staff and campaign access are blocked. Resolve a request through Open requests, then reactivate the shop. Check owner notifications and the admin audit log.

## Data and permissions

- shops uses a UUID as tenant ID, unique indexes on ownerId and publicId and a status/creation index. A URL selects a shop. Ownership and membership authorize access.
- shopMemberships has unique shopId/email pairs, account and invitation indexes and a TTL on unaccepted invitations. Acceptance checks expiry synchronously. The worker rechecks the invitation, owner and shop before sending.
- supportTickets, notifications and auditLogs are scoped by shopId and indexed by time. Mutations commit with audit entries. Owners see their latest 50 notifications. Detail views show the latest 100 tickets or activity entries. Platform feeds and directory pages show 20 entries at a time.
- Pending shops require approval. Active shops can be suspended and reactivated. Unpaid feature checks are allowed only in development and test. Production paid capabilities require an active subscription. Billing, WhatsApp and QR onboarding steps remain pending until their respective checkpoints.

Run `pnpm test:integration` with MongoDB, Redis and the diagnostic worker running. Use `pnpm test:e2e` after building. Authentication and shop tests use isolated databases and queues.
