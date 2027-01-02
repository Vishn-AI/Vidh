# Continuous company operator

The local Node runtime starts a bounded company-operations cycle at process startup and repeats it every 30 minutes by default. Override the interval with `VISHN_OPERATOR_INTERVAL_MS` (minimum 60 seconds). The runtime stores cycle reports and operational observations in the local JSON state file.

## Start

```bash
npm install
npm run check
npm test
npm start
```

Open the existing workbench at `http://127.0.0.1:4177`. The operator API is local-only when using the default host:

- `GET /api/company/operator` — goals, starter workstreams, latest report and learning history.
- `POST /api/company/operator/cycle` — request an immediate bounded cycle.
- `POST /api/company/operator/tasks` — add a task to product, customers, research or intelligence.

Each cycle snapshots the local Git state and runs the repository's fixed `npm run check` and `npm test` commands with a 120-second timeout per command and bounded output. It records product responsibility and asset counts. It never runs model-generated shell commands, modifies source files, commits, deploys, sends messages, spends money or marks commercial outcomes as achieved.

## Current boundary

This is the first usable local operating loop, not a complete autonomous company. The customer, research and intelligence workstreams are durable work queues, not automated prospecting or web research. The system does not yet have a verified analytics feed, public-source retrieval pipeline, CRM, campaign manager, model-training pipeline or autonomous code-change workflow. The report states these limitations instead of fabricating growth.

Keep the process running for recurring cycles. Closing the process or powering off the machine stops local execution. Do not expose the local server to the public internet; the default bind address is `127.0.0.1`.
