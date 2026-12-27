import test from "node:test";
import assert from "node:assert/strict";
import { orderExceptionCsv, orderExceptionJson } from "../public/order-exception-export.js";

const review = {
  review_id: "review-001",
  generated_at: "2026-12-27T10:00:00.000Z",
  as_of: "2026-12-27T09:00:00.000Z",
  exceptions: [{
    order_id: "=HYPERLINK(\"https://example.invalid\")",
    type: "overdue_fulfillment",
    priority: "high",
    title: "Delayed, \"priority\" order",
    explanation: "Promised date passed,\nnot marked shipped.",
    recommended_next_step: "Check the source record.",
    evidence: [{ field: "promised_ship_at", value: "2026-12-20T00:00:00Z" }]
  }],
  verification: { external_source_verified: false },
  execution: { actions_executed: 0 }
};

test("CSV export preserves evidence and neutralises spreadsheet formulas", () => {
  const csv = orderExceptionCsv(review);
  assert.ok(csv.startsWith("\uFEFF"));
  assert.ok(csv.includes("'=HYPERLINK"));
  assert.ok(csv.includes('"Delayed, ""priority"" order"'));
  assert.ok(csv.includes("promised_ship_at"));
  assert.ok(csv.includes('"false"'));
  assert.ok(csv.includes('"0"'));
});

test("CSV export produces a header-only file for a clean review", () => {
  const csv = orderExceptionCsv({ ...review, exceptions: [] });
  assert.equal(csv.trim().split("\r\n").length, 1);
});

test("JSON export preserves the review and states the verification boundary", () => {
  const parsed = JSON.parse(orderExceptionJson(review));
  assert.equal(parsed.product, "VIDH");
  assert.equal(parsed.review.review_id, "review-001");
  assert.equal(parsed.operational_boundary.external_source_verified, false);
  assert.equal(parsed.operational_boundary.external_actions_executed, 0);
});

test("exports reject malformed review objects", () => {
  assert.throws(() => orderExceptionCsv({}), /valid VIDH/);
  assert.throws(() => orderExceptionJson(null), /valid VIDH/);
});
