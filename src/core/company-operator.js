import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";

const MAX_OUTPUT = 48_000;
const CHECK_TIMEOUT_MS = 120_000;
const DEFAULT_INTERVAL_MS = 30 * 60 * 1000;

const STARTER_TASKS = [
  { workstream: "product", title: "Establish the product reliability baseline", description: "Keep the local test suite and static checks green. Record failures as blockers; do not claim a release without verification.", priority: 1 },
  { workstream: "customers", title: "Build an evidence-backed customer pipeline", description: "Collect real, public business prospects and record fit, evidence, contact source and next step. No automated contact or fabricated leads.", priority: 2 },
  { workstream: "research", title: "Maintain a falsifiable product research programme", description: "Record a question, hypothesis, source evidence, experiment, result and limitation for each research cycle.", priority: 2 },
  { workstream: "intelligence", title: "Improve the independent operating intelligence", description: "Develop local-first specialist workers, persistent operational memory and independent verification. External models may advise but cannot grant authority.", priority: 2 }
];

function boundedProcess(command, args, options = {}) {
  return new Promise(resolveResult => {
    const child = spawn(command, args, {
      cwd: options.cwd || process.cwd(),
      shell: process.platform === "win32" && command.toLowerCase().endsWith(".cmd"),
      windowsHide: true,
      env: { ...process.env, CI: "1", FORCE_COLOR: "0" },
      stdio: ["ignore", "pipe", "pipe"]
    });
    let stdout = "";
    let stderr = "";
    let settled = false;
    const append = (current, chunk) => (current + chunk.toString("utf8")).slice(-MAX_OUTPUT);
    const finish = result => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolveResult({ ...result, stdout, stderr });
    };
    child.stdout.on("data", chunk => { stdout = append(stdout, chunk); });
    child.stderr.on("data", chunk => { stderr = append(stderr, chunk); });
    child.on("error", error => finish({ ok: false, code: null, error: error.message }));
    child.on("close", (code, signal) => finish({ ok: code === 0, code, signal: signal || null }));
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      const force = setTimeout(() => child.kill("SIGKILL"), 3000);
      force.unref?.();
      finish({ ok: false, code: null, timedOut: true, error: "Process exceeded its time limit." });
    }, options.timeoutMs || CHECK_TIMEOUT_MS);
    timer.unref?.();
  });
}

async function gitSnapshot(cwd) {
  const inside = await boundedProcess("git", ["rev-parse", "--is-inside-work-tree"], { cwd, timeoutMs: 5000 });
  if (!inside.ok || inside.stdout.trim() !== "true") return { available: false, reason: "Working directory is not a Git repository." };
  const [branch, commit, status] = await Promise.all([
    boundedProcess("git", ["branch", "--show-current"], { cwd, timeoutMs: 5000 }),
    boundedProcess("git", ["log", "-1", "--format=%H%n%s"], { cwd, timeoutMs: 5000 }),
    boundedProcess("git", ["status", "--short"], { cwd, timeoutMs: 5000 })
  ]);
  return {
    available: branch.ok && commit.ok && status.ok,
    branch: branch.stdout.trim() || null,
    commit: commit.stdout.trim().split("\n")[0] || null,
    latestCommitSubject: commit.stdout.trim().split("\n").slice(1).join("\n") || null,
    workingTree: status.stdout.trim() ? "modified" : "clean",
    changedFiles: status.stdout.trim() ? status.stdout.trim().split("\n").length : 0
  };
}

async function runEngineeringChecks(cwd) {
  const npm = process.platform === "win32" ? "npm.cmd" : "npm";
  const staticChecks = await boundedProcess(npm, ["run", "check"], { cwd, timeoutMs: CHECK_TIMEOUT_MS });
  const tests = await boundedProcess(npm, ["test"], { cwd, timeoutMs: CHECK_TIMEOUT_MS });
  return {
    staticChecks: { ok: staticChecks.ok, code: staticChecks.code, timedOut: !!staticChecks.timedOut, error: staticChecks.error || null, output: staticChecks.stdout.slice(-12_000), stderr: staticChecks.stderr.slice(-4000) },
    tests: { ok: tests.ok, code: tests.code, timedOut: !!tests.timedOut, error: tests.error || null, output: tests.stdout.slice(-12_000), stderr: tests.stderr.slice(-4000) }
  };
}

function initialState(now) {
  return {
    version: 1,
    enabled: true,
    createdAt: now,
    lastCycleAt: null,
    cycleCount: 0,
    goals: [
      { id: "product", title: "Build and operate the product", status: "active" },
      { id: "customers", title: "Find and serve real customers", status: "active" },
      { id: "research", title: "Research and improve capability", status: "active" },
      { id: "intelligence", title: "Develop independent intelligence", status: "active" }
    ],
    tasks: STARTER_TASKS.map(task => ({ id: randomUUID(), ...task, status: "queued", createdAt: now, updatedAt: now, evidence: [] })),
    history: [],
    latest: null
  };
}

export async function runCompanyCycle(store, options = {}) {
  const now = new Date(options.now || Date.now()).toISOString();
  const cwd = resolve(options.cwd || process.cwd());
  const responsibilities = await store.listResponsibilities();
  const assets = await store.listAssets();
  const approvals = await store.listApprovals();
  const [git, engineering] = await Promise.all([
    gitSnapshot(cwd),
    options.runChecks === false ? Promise.resolve({ skipped: true, reason: "Engineering checks disabled for this cycle." }) : runEngineeringChecks(cwd)
  ]);

  const verifiedAchievements = [];
  if (engineering.staticChecks?.ok) verifiedAchievements.push("Static checks passed.");
  if (engineering.tests?.ok) verifiedAchievements.push("Automated test suite passed.");
  const counts = Object.fromEntries(["active", "blocked", "awaiting_approval", "completed", "failed", "cancelled"].map(status => [status, responsibilities.filter(item => item.status === status).length]));
  const report = {
    id: randomUUID(),
    startedAt: now,
    completedAt: new Date().toISOString(),
    status: engineering.staticChecks?.ok && engineering.tests?.ok ? "healthy" : engineering.skipped ? "observed" : "attention_required",
    observation: {
      repository: git,
      product: { responsibilityCount: responsibilities.length, responsibilityStatus: counts, assetCount: assets.length, pendingApprovals: approvals.length },
      engineering
    },
    verifiedAchievements,
    limitations: [
      "This local operator audits the repository and existing product records; it does not autonomously rewrite or deploy source code.",
      "Customer acquisition, public research retrieval, marketing publication and external communication are not executed by this cycle.",
      "A passing test suite is evidence of test success, not proof of product-market fit, security or commercial growth."
    ]
  };

  const state = await store.transaction(data => {
    const defaults = initialState(now);
    const existing = data.companyOperator || defaults;
    const current = {
      ...defaults,
      ...existing,
      goals: existing.goals?.length ? existing.goals : defaults.goals,
      tasks: [
        ...(existing.tasks || []),
        ...defaults.tasks.filter(seed => !(existing.tasks || []).some(task => task.workstream === seed.workstream))
      ]
    };
    const next = {
      ...current,
      lastCycleAt: report.completedAt,
      cycleCount: (current.cycleCount || 0) + 1,
      latest: report,
      history: [report, ...(current.history || [])].slice(0, 100),
      learning: [
        ...(current.learning || []),
        { at: report.completedAt, kind: "verified_operational_observation", status: report.status, achievements: verifiedAchievements, repositoryCommit: git.commit || null }
      ].slice(-500)
    };
    data.companyOperator = next;
    return next;
  });
  return { report, operator: state };
}

export function startCompanyOperatingLoop(store, options = {}) {
  const intervalMs = Math.max(60_000, Number(options.intervalMs) || DEFAULT_INTERVAL_MS);
  let running = true;
  let inFlight = null;
  let lastError = null;
  const cycle = () => {
    if (!running) return Promise.resolve(null);
    if (inFlight) return inFlight;
    inFlight = runCompanyCycle(store, options)
      .then(result => { lastError = null; return result; })
      .catch(error => { lastError = String(error?.message || error).slice(0, 500); return null; })
      .finally(() => { inFlight = null; });
    return inFlight;
  };
  const timer = setInterval(() => { void cycle(); }, intervalMs);
  timer.unref?.();
  void cycle();
  return {
    wake: cycle,
    status: async () => {
      const stored = await store.getCompanyOperator();
      return {
        running,
        intervalMs,
        lastError,
        cycleCount: stored?.cycleCount || 0,
        lastCycleAt: stored?.lastCycleAt || null,
        latest: stored?.latest || null,
        goals: stored?.goals || [],
        tasks: stored?.tasks || []
      };
    },
    stop() {
      running = false;
      clearInterval(timer);
    }
  };
}
