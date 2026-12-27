import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { optimiseReceivablesQueue } from "../src/core/receivables-optimiser.js";

const fixturePath = new URL("../research/exp-001-fixture.json", import.meta.url);
const raw = await readFile(fixturePath, "utf8");
const fixture = JSON.parse(raw);
const sha256 = createHash("sha256").update(raw).digest("hex");
const candidates = fixture.candidates;

function greedyBaseline(order, label) {
  let remaining = fixture.budgetUnits;
  const selected = [];
  for (const item of order) {
    if (item.risk > fixture.maxRisk || item.effortUnits > remaining) continue;
    selected.push(item);
    remaining -= item.effortUnits;
  }
  const objectiveValueMinor = selected.reduce((sum, item) =>
    sum + Math.round(item.expectedRecoveryMinor * item.confidence * item.urgency), 0);
  return {
    baseline: label,
    selectedIds: selected.map(item => item.id),
    usedUnits: fixture.budgetUnits - remaining,
    objectiveValueMinor
  };
}

const fifo = greedyBaseline(
  [...candidates].sort((a, b) => b.daysOverdue - a.daysOverdue),
  "fifo_oldest_overdue_first"
);
const largest = greedyBaseline(
  [...candidates].sort((a, b) => b.outstandingMinor - a.outstandingMinor),
  "largest_outstanding_first"
);
const optimised = optimiseReceivablesQueue({
  candidates,
  budgetUnits: fixture.budgetUnits,
  maxRisk: fixture.maxRisk
});

const report = {
  experiment: fixture.experiment,
  dataset: fixture.dataset,
  fixtureSha256: sha256,
  asOf: fixture.asOf,
  currency: fixture.currency,
  budgetUnits: fixture.budgetUnits,
  syntheticOnly: true,
  assumptions: fixture.assumptions,
  results: [
    fifo,
    largest,
    {
      baseline: "vidh_dynamic_programming",
      selectedIds: optimised.selected.map(item => item.id),
      usedUnits: optimised.usedUnits,
      objectiveValueMinor: optimised.objectiveValueMinor
    }
  ],
  interpretation: "Objective values compare selections against the fixture's assumed recovery, confidence and urgency inputs. They are not forecasts, collections, customer outcomes or evidence of superiority on real data.",
  limitations: optimised.limitations
};
process.stdout.write(JSON.stringify(report, null, 2) + "\\n");
