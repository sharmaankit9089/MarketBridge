# MarketBridge dashboards

Start the application with `pnpm dev`. Open [Home](http://localhost:5173/) and use the theme control to switch light and dark modes. On small screens open Menu. [Service status](http://localhost:5173/#/status) shows current API readiness. Pricing lists published plans from the selected provider mode. The contact page links to existing ticket and account recovery flows. Set VITE_SUPPORT_EMAIL to a monitored public address to add a mail link. Legal pages are review drafts.

## Shop workspace

1. Sign in, select My shops and open a shop. For a new owner, create a shop and check Notifications for approval. Help and Support is available during review.
2. After approval choose Subscription and Billing to activate a plan as described in [billing](billing.md). Connect [WhatsApp](whatsapp.md), sync approved templates and open QR Codes. Choose Print standee and Save as PDF in the print dialog.
3. Use [Customers](customers.md) to filter and export records. Use [Broadcast Campaigns](campaigns.md) to review the audience, schedule a send and inspect recipients. No real broadcasts are enabled.
4. Overview and Analytics reflect the selected shop. Use Tab on the chart for daily counts in UTC. Other dates display in browser local time. The 30-day chart counts retained customer profiles by creation date. QR counts are requests on existing codes and may include repeat visits. Delivered includes read receipts. Refresh overview to request updated counts. Staff navigation depends on membership.

## Administration

Choose Manage businesses after signing in as Super Admin. The separate /#/admin layout has business filters, approval and suspension, plans, subscriptions, payments, campaign monitoring, integration health, tickets and audits. Platform Settings shows non-secret read-only server configuration. Subscription, campaign and integration lists use pages of 25. Billing totals distinguish recurring amounts from collected payments. All access checks are enforced by the API.

The business directory determines the next setup step using the current subscription period, the active WhatsApp connection and its matching QR code. After subscription expiry the owner can still open Customers and export CSV or Excel. Apply filters to keep each export within 5,000 rows.

## Verification

With local services running, use `pnpm test:e2e --workers=1`. Browser tests use a temporary shop database for signed-in journeys. No remote account is required.
