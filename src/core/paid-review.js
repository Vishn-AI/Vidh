import { randomUUID, createHash } from "node:crypto";
import { handleOpsIntelRequest } from "./ops-intel/routes.js";

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" }
});
const tokenMatches = (a, b) => typeof a === "string" && typeof b === "string" && a.length === b.length && [...a].reduce((n, c, i) => n | (c.charCodeAt(0) ^ b.charCodeAt(i)), 0) === 0;
async function body(request, limit = 900_000) {
  const raw = await request.text();
  if (raw.length > limit) throw Object.assign(new Error("Request exceeds the allowed size."), { statusCode: 413 });
  try { return raw ? JSON.parse(raw) : {}; } catch { throw Object.assign(new Error("Invalid JSON."), { statusCode: 400 }); }
}
async function stripeRequest(secret, path, params) {
  const response = await fetch("https://api.stripe.com" + path, {
    method: params ? "POST" : "GET",
    headers: { authorization: "Bearer " + secret, ...(params ? { "content-type": "application/x-www-form-urlencoded" } : {}) },
    body: params || undefined
  });
  const data = await response.json();
  if (!response.ok) throw Object.assign(new Error(data.error?.message || "Payment provider request failed."), { statusCode: 502 });
  return data;
}
async function verifiedPayment(item, secret) {
  if (!secret || !item.stripeSessionId) return false;
  const session = await stripeRequest(secret, "/v1/checkout/sessions/" + encodeURIComponent(item.stripeSessionId));
  return session.payment_status === "paid" && session.metadata?.vidh_case_id === item.id;
}
export async function handlePaidReviewRequest(request, { store, env }) {
  const url = new URL(request.url), path = url.pathname, method = request.method.toUpperCase();
  if (!path.startsWith("/api/paid-reviews")) return null;
  try {
    if (method === "OPTIONS") return new Response(null, { status: 204, headers: { "access-control-allow-origin": env.VIDH_PUBLIC_URL || "null", "access-control-allow-methods": "GET, POST, OPTIONS", "access-control-allow-headers": "content-type, authorization", "cache-control": "no-store" } });
    if (method === "POST" && path === "/api/paid-reviews/inquiry") {
      const input = await body(request, 20_000);
      const name = String(input.name || "").trim().slice(0, 120);
      const email = String(input.email || "").trim().toLowerCase().slice(0, 254);
      const company = String(input.company || "").trim().slice(0, 160);
      const workflow = String(input.workflow || "").trim().slice(0, 120);
      if (name.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || company.length < 2 || workflow.length < 4) {
        return json({ error: "Provide a valid name, email, company and workflow." }, 400);
      }
      const item = {
        id: randomUUID(), accessToken: randomUUID() + randomUUID(), name, email, company, workflow,
        status: "awaiting_payment", paymentStatus: "unpaid", amount: 9900, currency: "usd",
        createdAt: new Date().toISOString(), report: null, founderReview: null, events: [{ at: new Date().toISOString(), type: "inquiry_created" }]
      };
      await store.transaction(state => { state.paidReviews ??= []; state.paidReviews.unshift(item); });
      return json({ caseId: item.id, accessToken: item.accessToken, amount: 99, currency: "USD", status: item.status }, 201);
    }
    const checkoutMatch = path.match(/^\/api\/paid-reviews\/([a-f0-9-]{36})\/checkout$/i);
    if (method === "POST" && checkoutMatch) {
      const input = await body(request, 10_000);
      const item = (await store.read()).paidReviews?.find(x => x.id === checkoutMatch[1]);
      if (!item || !tokenMatches(item.accessToken, input.accessToken)) return json({ error: "Case not found." }, 404);
      if (item.stripeSessionId) return json({ error: "Checkout already created for this case." }, 409);
      if (!env.STRIPE_SECRET_KEY) return json({ error: "Checkout is not enabled. The service owner must configure a Stripe test-mode secret key." }, 503);
      const base = String(env.VIDH_PUBLIC_URL || new URL(request.url).origin).replace(/\/$/, "");
      const params = new URLSearchParams({
        mode: "payment", success_url: base + "/pilot.html?paid=1&case=" + item.id + "&token=" + item.accessToken,
        cancel_url: base + "/pilot.html?cancelled=1",
        "line_items[0][quantity]": "1", "line_items[0][price_data][currency]": "usd",
        "line_items[0][price_data][unit_amount]": "9900",
        "line_items[0][price_data][product_data][name]": "VIDH Operations Review — fixed-scope pilot",
        "line_items[0][price_data][product_data][description]": "Founder-assisted review of one authorized operational CSV export. Read-only analysis and reviewed report.",
        "metadata[vidh_case_id]": item.id, "customer_email": item.email
      });
      const session = await stripeRequest(env.STRIPE_SECRET_KEY, "/v1/checkout/sessions", params);
      await store.transaction(state => {
        const current = state.paidReviews?.find(x => x.id === item.id);
        if (!current) throw new Error("Case disappeared.");
        current.stripeSessionId = session.id;
        current.checkoutUrl = session.url;
        current.events.push({ at: new Date().toISOString(), type: "checkout_created", provider: "stripe", sessionId: session.id });
      });
      return json({ checkoutUrl: session.url, provider: "stripe", mode: env.STRIPE_SECRET_KEY.startsWith("sk_test_") ? "test" : "live" });
    }
    const intakeMatch = path.match(/^\/api\/paid-reviews\/([a-f0-9-]{36})\/intake$/i);
    if (method === "POST" && intakeMatch) {
      const input = await body(request, 900_000);
      const item = (await store.read()).paidReviews?.find(x => x.id === intakeMatch[1]);
      if (!item || !tokenMatches(item.accessToken, input.accessToken)) return json({ error: "Case not found." }, 404);
      if (!await verifiedPayment(item, env.STRIPE_SECRET_KEY)) return json({ error: "Payment has not been verified. No records were accepted." }, 402);
      if (typeof input.csv !== "string" || input.csv.length < 10 || input.csv.length > 700_000) return json({ error: "Upload one CSV export under 700 KB." }, 400);
      const hash = createHash("sha256").update(input.csv).digest("hex");
      const analysisRequest = new Request("https://internal/api/order-exceptions/review", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ csv: input.csv, sourceLabel: "customer-authorised-operational-export" })
      });
      const analysisResponse = await handleOpsIntelRequest(analysisRequest, { store });
      if (!analysisResponse?.ok) return json({ error: "The supplied CSV could not be investigated.", detail: await analysisResponse?.text() }, 422);
      const analysis = await analysisResponse.json();
      const report = {
        generatedAt: new Date().toISOString(), inputSha256: hash, workflow: "merchant_order_exception_review",
        summary: analysis.result.summary, findings: analysis.result.findings, cases: analysis.result.cases,
        ingestion: analysis.ingestion, limitations: [
          "Analysis covers only fields present in the supplied export.",
          "No live commerce platform was queried.",
          "No customer, carrier or supplier was contacted.",
          "No operational record was changed.",
          "Recommendations and classifications require founder review."
        ],
        verification: "automated_rule_analysis_pending_founder_review"
      };
      await store.transaction(state => {
        const current = state.paidReviews?.find(x => x.id === item.id);
        if (!current) throw new Error("Case disappeared.");
        current.paymentStatus = "paid";
        current.status = "awaiting_founder_review";
        current.report = report;
        current.intake = { filename: String(input.filename || "operational-export.csv").slice(0, 120), rows: analysis.ingestion?.rows_received || 0, sha256: hash, receivedAt: new Date().toISOString() };
        current.events.push({ at: new Date().toISOString(), type: "paid_intake_investigated", rows: current.intake.rows, sha256: hash });
      });
      return json({ caseId: item.id, status: "awaiting_founder_review", report });
    }
    const founder = request.headers.get("authorization") || "";
    if (path === "/api/paid-reviews/founder/cases" && method === "GET") {
      if (!env.FOUNDER_REVIEW_TOKEN || !tokenMatches(founder.replace(/^Bearer\s+/i, ""), env.FOUNDER_REVIEW_TOKEN)) return json({ error: "Unauthorized." }, 401);
      const items = (await store.read()).paidReviews || [];
      return json({ cases: items.map(({ accessToken, ...item }) => item) });
    }
    const reviewMatch = path.match(/^\/api\/paid-reviews\/founder\/cases\/([a-f0-9-]{36})\/review$/i);
    if (reviewMatch && method === "POST") {
      if (!env.FOUNDER_REVIEW_TOKEN || !tokenMatches(founder.replace(/^Bearer\s+/i, ""), env.FOUNDER_REVIEW_TOKEN)) return json({ error: "Unauthorized." }, 401);
      const input = await body(request, 100_000);
      const item = (await store.read()).paidReviews?.find(x => x.id === reviewMatch[1]);
      if (!item || !item.report) return json({ error: "Investigated case not found." }, 404);
      if (typeof input.notes !== "string" || input.notes.trim().length < 10) return json({ error: "Founder review notes must be at least 10 characters." }, 400);
      await store.transaction(state => {
        const current = state.paidReviews.find(x => x.id === item.id);
        current.founderReview = { notes: input.notes.trim().slice(0, 8000), reviewedAt: new Date().toISOString(), reviewedBy: "founder" };
        current.status = input.publish === true ? "delivered" : "founder_reviewed";
        current.report.verification = "founder_reviewed_not_independently_verified";
        current.report.founderNotes = current.founderReview.notes;
        current.report.deliveredAt = input.publish === true ? new Date().toISOString() : null;
        current.events.push({ at: new Date().toISOString(), type: input.publish === true ? "report_published" : "founder_review_saved" });
      });
      return json({ ok: true, status: input.publish === true ? "delivered" : "founder_reviewed" });
    }
    const reportMatch = path.match(/^\/api\/paid-reviews\/([a-f0-9-]{36})\/report$/i);
    if (reportMatch && method === "GET") {
      const item = (await store.read()).paidReviews?.find(x => x.id === reportMatch[1]);
      if (!item || !tokenMatches(url.searchParams.get("token"), item.accessToken)) return json({ error: "Report not found." }, 404);
      if (item.status !== "delivered" || !item.report) return json({ error: "The report is not yet available." }, 404);
      const { accessToken, ...safe } = item;
      return json({ case: safe });
    }
    return json({ error: "Route not found." }, 404);
  } catch (error) {
    return json({ error: error.message || "Request failed." }, error.statusCode || 400);
  }
}
