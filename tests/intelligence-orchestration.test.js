import test from "node:test";
import assert from "node:assert/strict";
import { orchestrateBusinessOperations } from "../src/core/intelligence.js";

const now = "2026-12-27T12:00:00.000Z";

function records() {
  return {
    workspaceId: "synthetic-evaluation",
    objective: "Identify financial and operational exceptions and prepare evidence-backed internal work.",
    leads: [
      { id: "lead-1", company: "Northstar Retail", stage: "proposal", deal_value: 18000,
        currency: "USD", next_follow_up_at: "2026-12-10T10:00:00.000Z",
        last_contacted_at: "2026-12-01T10:00:00.000Z", next_action: "" }
    ],
    invoices: [
      { id: "invoice-1", number: "INV-100", customer_id: "customer-1", amount: 12500,
        currency: "USD", issued_at: "2026-11-01T00:00:00.000Z",
        due_at: "2026-11-20T00:00:00.000Z", status: "open" }
    ],
    payments: [
      { id: "payment-1", invoice_id: "invoice-1", amount: 2500, currency: "USD",
        received_at: "2026-12-01T00:00:00.000Z" }
    ],
    contracts: [
      { id: "contract-1", renewal_at: "2026-12-30T00:00:00.000Z",
        notice_deadline_at: "2026-12-10T00:00:00.000Z", annual_value: 48000,
        currency: "USD", status: "active" }
    ],
    commitments: [
      { id: "commitment-1", title: "Deliver operating review",
        due_at: "2026-12-15T00:00:00.000Z", status: "in_progress",
        value_amount: 3000, currency: "USD" }
    ]
  };
}

test("product adapter invokes four independent deterministic specialists and verifies source references", async () => {
  const result = await orchestrateBusinessOperations({ ...records(), now });
  assert.equal(result.status, "completed");
  assert.equal(result.engine_mode, "model_free_deterministic");
  assert.equal(result.model_calls, 0);
  assert.equal(result.steps.length, 4);
  assert.ok(result.steps.every(step => step.status === "completed"));
  assert.ok(result.findings.length >= 4);
  assert.ok(result.assets.length >= 2);
  assert.equal(result.execution_boundary.external_actions, false);
  assert.equal(result.execution_boundary.records_mutated, false);
  assert.equal(result.execution_boundary.human_review_required, true);
  for (const finding of result.findings) {
    assert.ok(finding.source_refs.length > 0);
    assert.ok(finding.requires_human_review);
  }
});

test("empty inputs return an explicit no-exception brief without invented findings", async () => {
  const result = await orchestrateBusinessOperations({
    workspaceId: "empty-evaluation", objective: "Review supplied records.", now
  });
  assert.equal(result.status, "completed");
  assert.deepEqual(result.findings, []);
  assert.match(result.assets[0].content_markdown, /No configured exception/);
});

test("adapter rejects missing objective and oversized datasets", async () => {
  await assert.rejects(() => orchestrateBusinessOperations({ workspaceId: "x", objective: "" }), /objective/);
  await assert.rejects(() => orchestrateBusinessOperations({
    workspaceId: "x", objective: "Review", leads: Array(201).fill({ id: "lead" }), now
  }), /limit/);
});
