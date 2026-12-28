import test from "node:test";
import assert from "node:assert/strict";
import { handlePaidReviewRequest } from "../src/core/paid-review.js";

function harness(env = {}) {
  const state = { paidReviews: [] };
  const store = {
    read: async () => structuredClone(state),
    transaction: async fn => fn(state)
  };
  return { state, store, env };
}
const request = (path, method = "GET", body, headers = {}) => new Request("https://vidh.test" + path, {
  method, headers: { ...(body === undefined ? {} : { "content-type": "application/json" }), ...headers },
  body: body === undefined ? undefined : JSON.stringify(body)
});

test("creates a persistent fixed-price inquiry without accepting records", async () => {
  const h = harness();
  const response = await handlePaidReviewRequest(request("/api/paid-reviews/inquiry", "POST", {
    name: "Test Operator", email: "ops@example.com", company: "Example Co", workflow: "Delayed order fulfilment review"
  }), h);
  assert.equal(response.status, 201);
  const result = await response.json();
  assert.equal(result.amount, 99);
  assert.equal(h.state.paidReviews.length, 1);
  assert.equal(h.state.paidReviews[0].paymentStatus, "unpaid");
  assert.equal(h.state.paidReviews[0].status, "awaiting_payment");
});

test("rejects invalid enquiry fields", async () => {
  const h = harness();
  const response = await handlePaidReviewRequest(request("/api/paid-reviews/inquiry", "POST", {
    name: "x", email: "not-an-email", company: "", workflow: ""
  }), h);
  assert.equal(response.status, 400);
  assert.equal(h.state.paidReviews.length, 0);
});

test("does not pretend checkout is available without a Stripe credential", async () => {
  const h = harness();
  const created = await handlePaidReviewRequest(request("/api/paid-reviews/inquiry", "POST", {
    name: "Test Operator", email: "ops@example.com", company: "Example Co", workflow: "Delayed order fulfilment review"
  }), h);
  const c = await created.json();
  const response = await handlePaidReviewRequest(request("/api/paid-reviews/" + c.caseId + "/checkout", "POST", { accessToken: c.accessToken }), h);
  assert.equal(response.status, 503);
  assert.match((await response.json()).error, /Stripe test-mode secret key/);
});

test("founder review endpoints require the configured bearer token", async () => {
  const h = harness({ FOUNDER_REVIEW_TOKEN: "test-founder-token" });
  const response = await handlePaidReviewRequest(request("/api/paid-reviews/founder/cases"), h);
  assert.equal(response.status, 401);
});
