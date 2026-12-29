import test from "node:test";
import assert from "node:assert/strict";
import { runCompanyCycle } from "../src/core/company-operator.js";

function fakeStore() {
  const state = {};
  return {
    state,
    async listResponsibilities() { return [{ id: "r1", status: "active" }, { id: "r2", status: "completed" }]; },
    async listAssets() { return [{ id: "a1" }]; },
    async listApprovals() { return []; },
    async transaction(mutator) { return mutator(state); },
    async getCompanyOperator() { return state.companyOperator || null; }
  };
}

test("company cycle persists a truthful operational baseline and starter workstreams", async () => {
  const store = fakeStore();
  const result = await runCompanyCycle(store, {
    now: "2026-12-29T10:00:00.000Z",
    cwd: process.cwd(),
    runChecks: false
  });

  assert.equal(result.operator.cycleCount, 1);
  assert.equal(result.operator.goals.length, 4);
  assert.deepEqual(
    result.operator.tasks.map(task => task.workstream),
    ["product", "customers", "research", "intelligence"]
  );
  assert.equal(result.report.observation.product.responsibilityCount, 2);
  assert.equal(result.report.observation.product.assetCount, 1);
  assert.equal(result.report.status, "observed");
  assert.equal(result.report.verifiedAchievements.length, 0);
  assert.ok(result.report.limitations.some(item => item.includes("does not autonomously rewrite")));
});

test("company cycle does not claim commercial growth from internal test results", async () => {
  const store = fakeStore();
  const result = await runCompanyCycle(store, {
    cwd: process.cwd(),
    runChecks: false
  });
  assert.equal(result.report.observation.product.responsibilityStatus.active, 1);
  assert.equal(result.report.observation.product.responsibilityStatus.completed, 1);
  assert.ok(!("revenue" in result.report.observation.product));
  assert.ok(!("customersAcquired" in result.report.observation.product));
});
