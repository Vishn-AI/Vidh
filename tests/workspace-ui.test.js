import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));

test("VIDH exposes working chat, create, upload, work and search modes", () => {
  const app = readFileSync(join(root, "public/app.js"), "utf8");
  const html = readFileSync(join(root, "public/index.html"), "utf8");
  for (const mode of ["chat", "create", "upload", "work"]) {
    assert.ok(html.includes('data-mode="' + mode + '"'));
  }
  assert.ok(app.includes('activeMode==="create"'));
  assert.ok(app.includes('activeMode==="search"'));
  assert.ok(app.includes("async function showWork()"));
  assert.ok(html.includes('class="vidh-mark"'));
  assert.ok(html.includes("Upload records"));
  assert.ok(html.includes("RECENT WORK"));
  assert.ok(html.includes("|v⟩"));
  assert.ok(html.includes('class="vidh-wordmark">VIDH</span>'));
  assert.ok(app.includes('api("/api/responsibilities")'));
  assert.ok(app.includes('api("/api/activity")'));
});

test("assistant responses expose evidence, uncertainty and next steps", () => {
  const app = readFileSync(join(root, "public/app.js"), "utf8");
  assert.ok(app.includes("function showVishnReply(reply)"));
  assert.ok(app.includes("function appendInlineMarkdown(parent, raw)"));
  assert.ok(app.includes("function renderAssistantContent(parent, raw)"));
  assert.ok(app.includes("document.createTextNode"));
  assert.ok(!app.includes("body.innerHTML = reply.answer"));
  assert.ok(app.includes('heading.textContent="Evidence"'));
  assert.ok(app.includes('heading.textContent="Limitations"'));
  assert.ok(app.includes('label.textContent="SUGGESTED NEXT STEP"'));
  assert.ok(app.includes("Confidence: "));
});

test("public API identifies the product as VIDH rather than its legacy service name", () => {
  const proxy = readFileSync(join(root, "functions/api/[[path]].js"), "utf8");
  assert.ok(proxy.includes('body.service = "vidh"'));
  assert.ok(proxy.includes('body.engine_version.replace(/^sesha-/i, "vidh-")'));
  assert.ok(proxy.includes("VIDH backend service binding is not configured."));
  assert.ok(!proxy.includes("Sesha"));
});

test("upload workflow is explicit about its supported financial CSV inputs", () => {
  const html = readFileSync(join(root, "public/index.html"), "utf8");
  assert.ok(html.includes('id="invoice-file"'));
  assert.ok(html.includes('id="payment-file"'));
  assert.ok(html.includes("Synthetic data only"));
  assert.ok(html.includes("data-prompt=\"What can you do?\""));
  assert.ok(html.includes("data-prompt=\"Which invoices are overdue?\""));
  assert.ok(html.includes("not approved for confidential company records"));
});
