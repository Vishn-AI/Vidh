import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

test("business orchestration workbench has valid browser JavaScript and calls the production route", async () => {
  const html = await readFile(new URL("../public/orchestrate.html", import.meta.url), "utf8");
  const match = html.match(/<script type="module">([\s\S]*?)<\/script>/);
  assert.ok(match, "module script must exist");
  assert.doesNotThrow(() => new vm.Script(match[1]), "inline browser module must parse");
  assert.match(match[1], /fetch\("\/api\/intelligence\/orchestrate"/);
  assert.match(html, /Public evaluation boundary/);
  assert.match(html, /Do not submit confidential customer, bank, employee or personal records/);
  assert.match(html, /id="payload"/);
  assert.match(html, /id="results"/);
  assert.doesNotMatch(match[1], /\.innerHTML\s*=/, "render untrusted findings with textContent, not HTML injection");
});
