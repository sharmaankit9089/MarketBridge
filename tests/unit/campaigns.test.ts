import { expect, it } from "vitest";
import { campaignMetrics } from "../../apps/api/src/modules/whatsapp/provider.js";

it("counts each recipient once at each delivery milestone", () => {
  const metrics = campaignMetrics(
    {
      READ: 2,
      DELIVERED: 3,
      SENT: 1,
      ACCEPTED: 2,
      FAILED: 2,
      PENDING: 1,
      PROCESSING: 1,
    },
    12,
  );
  expect(metrics).toMatchObject({
    accepted: 8,
    sent: 6,
    delivered: 5,
    read: 2,
    deliveryRate: 50,
    readRate: 40,
    progress: 83.33,
  });
});

it("reports zero rates for an empty draft", () => {
  expect(campaignMetrics({}, 0)).toMatchObject({
    deliveryRate: 0,
    readRate: 0,
    progress: 0,
  });
});
