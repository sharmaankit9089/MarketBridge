import {
  digest,
  type MessageTemplate,
  type Customer,
  type CampaignInput,
  type Accounts,
  type RecipientState,
  type Transaction,
} from "@mb/database";
export function fingerprint(t: MessageTemplate) {
  return digest(
    JSON.stringify([
      t.providerId,
      t.name,
      t.language,
      t.body,
      t.footer,
      t.header,
      t.buttons,
    ]),
  );
}
export function personalize(input: CampaignInput, c: Customer) {
  return input.values.map((v) =>
    v
      .replaceAll("{name}", () => c.name || "there")
      .replace(/[\r\n\t]+/g, " ")
      .slice(0, 200),
  );
}
export function campaignMetrics(
  counts: Partial<Record<RecipientState, number>>,
  total: number,
) {
  const read = counts.READ ?? 0,
    delivered = read + (counts.DELIVERED ?? 0),
    sent = delivered + (counts.SENT ?? 0),
    accepted = sent + (counts.ACCEPTED ?? 0),
    pending = counts.PENDING ?? 0,
    processing = counts.PROCESSING ?? 0,
    failed = counts.FAILED ?? 0,
    unknown = counts.UNKNOWN ?? 0,
    skipped = counts.SKIPPED ?? 0,
    cancelled = counts.CANCELLED ?? 0;
  const percent = (a: number, b: number) =>
    b ? Math.round((a / b) * 10000) / 100 : 0;
  return {
    counts,
    accepted,
    sent,
    delivered,
    read,
    failed,
    unknown,
    skipped,
    cancelled,
    queued: pending,
    processing,
    progress: percent(total - pending - processing, total),
    deliveryRate: percent(delivered, accepted + failed),
    readRate: percent(read, delivered),
  };
}
export async function metrics(
  db: Accounts,
  shopId: string,
  campaignId: string,
  total: number,
  session?: Transaction,
) {
  const rows = await db.recipients
    .aggregate<{ _id: RecipientState; n: number }>(
      [
        { $match: { shopId, campaignId } },
        { $group: { _id: "$status", n: { $sum: 1 } } },
      ],
      { session },
    )
    .toArray();
  return campaignMetrics(
    Object.fromEntries(rows.map((r) => [r._id, r.n])),
    total,
  );
}
export async function finish(db: Accounts, shopId: string, campaignId: string) {
  const c = await db.campaigns.findOne({
    _id: campaignId,
    shopId,
    status: { $in: ["PROCESSING", "COMPLETED", "PARTIALLY_FAILED", "FAILED"] },
  });
  if (!c) return;
  const m = await metrics(db, shopId, campaignId, c.eligible);
  if (m.queued || m.processing || !Object.keys(m.counts).length) return;
  const status =
    m.failed + m.unknown + m.skipped === 0
      ? "COMPLETED"
      : m.accepted
        ? "PARTIALLY_FAILED"
        : "FAILED";
  await db.campaigns.updateOne(
    { _id: campaignId, shopId, status: c.status },
    { $set: { status, finishedAt: c.finishedAt ?? new Date() } },
  );
}
export class RetryableRejection extends Error {}
export class DefiniteRejection extends Error {}
