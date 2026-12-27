# Independent business orchestration API

## Endpoint

`POST /api/intelligence/orchestrate`

This endpoint exposes the shared Vishn core coordinator through both the Node service and the Cloudflare Worker runtime.

### Request

```json
{
  "workspaceId": "synthetic-evaluation",
  "objective": "Identify operational exceptions and prepare internal review work.",
  "leads": [],
  "invoices": [],
  "payments": [],
  "contracts": [],
  "commitments": [],
  "now": "2026-12-27T12:00:00.000Z"
}
```

All record collections are optional. Each collection has a bounded maximum in the core engine. Invoice and payment amounts are expressed in major currency units for this coordinator; the separate receivables assessment workflow uses integer minor units.

### Runtime behaviour

- Runs four deterministic specialists in parallel: receivables, pipeline, commitments and opportunity review.
- The supervisor rejects findings whose source references do not resolve to supplied records.
- Produces a coordinated decision brief and source-linked work assets.
- Makes zero model calls.
- Does not persist request records, mutate source records, contact customers, or execute external actions.
- Every proposed action requires human review.

### Data and deployment boundary

The endpoint is currently part of the public evaluation surface. Do not send confidential production, bank, employee, driver, shipment or customer records. A stateless application handler is not a substitute for authenticated tenancy, provider log controls, encryption, retention policy or a security review.

A successful deterministic run proves only that the supplied records were processed under the stated rules. It does not prove source completeness, bank settlement, collection, savings, or a customer's operational outcome.
