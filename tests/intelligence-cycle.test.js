import test from "node:test";
import assert from "node:assert/strict";
import { runIntelligenceCycle } from "../engine/intelligence-cycle.js";

test("null numeric fields are treated as missing and use safe defaults", async () => {
  const result = await runIntelligenceCycle({
    workspace_id: "workspace-test",
    objective: "Review an overdue commitment",
    now: "2026-12-27T12:00:00.000Z",
    evidence: [{ ref: "invoice:1", source: "uploaded-test-record" }],
    commitments: [{
      id: "commitment-1",
      title: "Review overdue invoice",
      due_at: "2026-12-20T12:00:00.000Z",
      status: "open",
      evidence_refs: ["invoice:1"],
      impact: null,
      confidence: null,
      effort: null
    }],
    policy: {
      max_actions: null,
      resource_budget: null
    }
  });

  assert.equal(result.decision.candidate_count, 1);
  assert.equal(result.decision.selected_count, 1);
  assert.equal(result.decision.selected[0].id, "commitment:commitment-1");
  assert.equal(result.decision.mathematical_assessment.ranked_options[0].success_probability, 0.5);
  assert.equal(result.decision.portfolio.resource_cost, 1);
  assert.equal(result.work[0].status, "no_specialist");
});

test("explicit zero remains zero and does not receive a default value", async () => {
  const result = await runIntelligenceCycle({
    workspace_id: "workspace-test",
    objective: "Review an overdue commitment",
    now: "2026-12-27T12:00:00.000Z",
    evidence: [{ ref: "invoice:1", source: "uploaded-test-record" }],
    commitments: [{
      id: "commitment-1",
      due_at: "2026-12-20T12:00:00.000Z",
      evidence_refs: ["invoice:1"],
      impact: 0,
      confidence: 0,
      effort: 0
    }]
  });

  assert.equal(result.decision.candidate_count, 1);
  assert.equal(result.decision.selected_count, 0);
  assert.equal(result.decision.mathematical_assessment.ranked_options[0].success_probability, 0);
});
