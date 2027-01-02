# WhatsApp campaigns

Run `pnpm dev` and open [My shops](http://localhost:5173/#/shops). Use an approved shop, [mock WhatsApp connection](whatsapp.md), [approved marketing template](templates.md) and [test subscribers](customers.md). The wizard needs template access and individual selection needs customer access. Owners have both.

1. Sync templates. Choose New campaign, enter a name and select an approved template. Supply variables such as `{name}` and a media ID when required.
2. Keep all subscribers, enter an exact tag or choose individual subscribers. The tag and selection apply together. Review up to three personalised samples and the estimated charge.
3. Save a draft, send immediately or schedule in browser local time. Draft launch resolves the audience again. The worker checks eligibility again before dispatch.
4. Open statistics and recipient status. The visible page refreshes every 30 seconds. Use Refresh campaigns for an earlier update. Cancel unsent stops pending work. In-flight messages may finish.

## API

Use `/api/v1/campaigns?shopId=<shop UUID>` with a bearer token. Keep the shop query parameter on every route. POST requires JSON, an allowed Origin and X-MarketBridge set to 1. Use a fresh Idempotency-Key for each creation or launch and reuse it when retrying that operation.

| Method | Relative path | Result |
| --- | --- | --- |
| POST | /estimate | Counts, examples and estimated cost |
| POST | / | Draft (201) or accepted campaign (202) |
| GET | / | History, 25 per page |
| GET | /:id | Campaign details |
| POST | /:id/launch | Launch draft with an empty object |
| POST | /:id/schedule | Schedule draft with scheduleAt in UTC |
| POST | /:id/cancel | Cancel pending sends with an empty object |
| GET | /:id/recipients | Recipient states, 50 per page |
| GET | /:id/analytics | Progress and cumulative delivery totals |

Use page starting at 1. Example estimate or create body follows. Replace the template ID and match its variables. Optional audience.ids accepts customer UUIDs. For creation add either draft set to true or scheduleAt with a future ISO UTC timestamp.

```json
{
  "name": "Weekend offers",
  "templateId": "11111111-1111-4111-8111-111111111111",
  "values": ["{name}"],
  "audience": { "tag": "Regular", "consentStatus": "subscribed" }
}
```

## Limits and recovery

Local campaigns use mock delivery. Keep ALLOW_LIVE_CAMPAIGNS false. Set CAMPAIGN_CONCURRENCY for concurrent batches of up to 50, CAMPAIGN_GLOBAL_PER_SECOND and CAMPAIGN_SHOP_PER_SECOND for Redis rate controls and CAMPAIGN_DAILY_LIMIT for the per-shop launch volume. Configure these from account limits. MongoDB reserves the scheduled UTC day's volume at launch. Cancellation does not refund reservations.

Set WA_MARKETING_UNIT_COST, WA_COST_CURRENCY, CAMPAIGN_PRICE_COUNTRY, CAMPAIGN_PRICE_SOURCE and CAMPAIGN_PRICE_EFFECTIVE_FROM from an operator-verified rate. One price applies to the audience. No automatic country lookup or provider quota sync. Missing rates show as unavailable and block launches if CAMPAIGN_DAILY_BUDGET is set. Estimated costs are separate from subscription fees and actual provider invoices.

Workers reconcile due campaigns from MongoDB every second. Definite transient rejections get up to four attempts. Inspect UNKNOWN manually before any further contact. Mock acceptance does not generate delivery receipts. Sent includes delivered and read, delivered includes read. Delivery rate uses accepted plus failed as denominator. Read rate uses delivered. Run `pnpm exec vitest run tests/integration/campaigns.test.ts` with local services running to simulate recovery and status receipts.
