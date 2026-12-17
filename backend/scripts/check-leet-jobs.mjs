import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
const [project, region, option] = process.argv.slice(2);
if (!project || !region || !/^[a-z0-9-]+$/.test(project + region) || (option && !["--provision", "--validate-disabled"].includes(option))) {
  throw new Error("Usage: node backend/scripts/check-leet-jobs.mjs PROJECT REGION [--provision | --validate-disabled]");
}
const windows = process.platform === "win32";
function gcloud(args) {
  const argv = [...args, `--project=${project}`, "--quiet"];
  if (argv.some(a => /["&|<>^%!]/.test(a))) throw new Error("Unsafe gcloud argument");
  return execFileSync(windows ? "gcloud.cmd" : "gcloud", windows ? argv.map(a => `"${a}"`) : argv,
    { encoding: "utf8", shell: windows, stdio: ["ignore", "pipe", "pipe"] }).trim();
}
function read(args) {
  return JSON.parse(gcloud([...args, "--format=json"]));
}
function exists(args) {
  try { gcloud(args); return true; }
  catch (err) {
    if (/NOT_FOUND|does not exist|not found/i.test(String(err.stderr))) return false;
    throw err;
  }
}
const serviceName = "vocab-trainer-backend";
const service = read(["run", "services", "describe", serviceName, `--region=${region}`]);
const template = service.spec.template.spec;
const env = Object.fromEntries((template.containers[0].env ?? []).map(e => [e.name, e.value]));
const place = `--location=${region}`;
const scheduler = "leet-generation-reconcile";
const maxConcurrency = 1;

if (option === "--provision") {
  const url = service.status.url;
  const backend = template.serviceAccountName;
  const account = `leet-task-invoker@${project}.iam.gserviceaccount.com`;
  const queue = "leet-generation";
  if (!backend || !url) throw new Error("The backend must be deployed first");
  gcloud(["services", "enable", "cloudtasks.googleapis.com", "cloudscheduler.googleapis.com"]);
  if (!exists(["iam", "service-accounts", "describe", account])) {
    gcloud(["iam", "service-accounts", "create", "leet-task-invoker", "--display-name=LEET worker invoker"]);
  }
  gcloud(["iam", "service-accounts", "add-iam-policy-binding", account,
    `--member=serviceAccount:${backend}`, "--role=roles/iam.serviceAccountUser"]);
  gcloud(["projects", "add-iam-policy-binding", project, `--member=serviceAccount:${backend}`,
    "--role=roles/cloudtasks.enqueuer", "--condition=None"]);
  gcloud(["run", "services", "add-iam-policy-binding", serviceName, `--region=${region}`,
    `--member=serviceAccount:${account}`, "--role=roles/run.invoker"]);
  gcloud(["tasks", "queues", exists(["tasks", "queues", "describe", queue, place]) ? "update" : "create",
    queue, place, `--max-concurrent-dispatches=${maxConcurrency}`, "--max-dispatches-per-second=1",
    "--max-attempts=5", "--min-backoff=15s", "--max-backoff=120s"]);
  gcloud(["scheduler", "jobs", exists(["scheduler", "jobs", "describe", scheduler, place]) ? "update" : "create",
    "http", scheduler, place, "--schedule=* * * * *", "--time-zone=Etc/UTC",
    `--uri=${url}/internal/leet/reconcile`, "--http-method=POST", "--attempt-deadline=30s",
    `--oidc-service-account-email=${account}`, `--oidc-token-audience=${url}`]);
  for (const collection of ["leet_generation", "leet_evaluations", "leet_usage", "leet_workflows"]) {
    gcloud(["firestore", "fields", "ttls", "update", "cleanupAt", `--collection-group=${collection}`,
      "--database=vocab-database", "--enable-ttl", "--async"]);
  }
  gcloud(["run", "services", "update", serviceName, `--region=${region}`,
    `--update-env-vars=LEET_TASK_PROJECT=${project},LEET_TASK_REGION=${region},LEET_TASK_QUEUE=${queue},LEET_WORKER_URL=${url},LEET_TASK_ACCOUNT=${account}`]);
  console.log("LEET queue, Scheduler and worker identity provisioned. Rollout flags are preserved.");
  process.exit(0);
}

const enabled = env.LEET_GENERATION_ENABLED === "true";
const mock = env.LEET_MOCK_ENABLED === "true";
const validateModels = enabled || mock || option === "--validate-disabled";
if (mock && (!enabled || !Number.isFinite(Number(env.LEET_MOCK_USD_LIMIT)) ||
    Number(env.LEET_MOCK_USD_LIMIT) <= 0 || Number(env.LEET_MOCK_USD_LIMIT) > 250)) {
  throw new Error("LEET mock starts require ordinary provider configuration and an explicit aggregate budget of at most 250 USD");
}
if (!validateModels && !env.LEET_TASK_QUEUE) {
  console.log("LEET generation is disabled and its worker is unconfigured.");
  process.exit(0);
}
if (env.LEET_TASK_PROJECT !== project || env.LEET_TASK_REGION !== region || !env.LEET_TASK_ACCOUNT ||
    !env.LEET_TASK_QUEUE || env.LEET_WORKER_URL !== service.status.url) {
  throw new Error("LEET generation worker configuration does not match this deployment");
}
if (validateModels && (!["LEET_INPUT_USD_PER_MILLION", "LEET_OUTPUT_USD_PER_MILLION", "LEET_JOB_USD_LIMIT"].every(k =>
    Number.isFinite(Number(env[k])) && Number(env[k]) > 0) || Number(env.LEET_JOB_USD_LIMIT) > 25)) {
  throw new Error("LEET requires explicit input/output price ceilings and a positive job budget of at most 25 USD");
}
if (validateModels) {
  const config = await fetch(`https://firestore.googleapis.com/v1/projects/${project}/databases/vocab-database/documents/config/llm_models`, {
    headers: { Authorization: `Bearer ${gcloud(["auth", "print-access-token"])}` }, signal: AbortSignal.timeout(10_000),
  });
  if (!config.ok) throw new Error(`Cannot verify LEET model mappings in Firestore (HTTP ${config.status})`);
  const feature = (await config.json()).fields?.features?.mapValue?.fields ?? {};
  const modelIds = new Set(JSON.parse(readFileSync(new URL("../src/leet/assets/model-ids.json", import.meta.url), "utf8")));
  for (const role of ["engineer", "solver"]) {
    const model = feature[`leet-${role}`]?.stringValue;
    if (!model || (!modelIds.has(model) && !/\d{4}-\d{2}-\d{2}$/.test(model))) {
      throw new Error(`An explicit supported API model ID is required for leet-${role}`);
    }
  }
}
const queue = read(["tasks", "queues", "describe", env.LEET_TASK_QUEUE, place]);
if (queue.state !== "RUNNING" || queue.rateLimits.maxConcurrentDispatches !== maxConcurrency) {
  throw new Error("LEET queue must be running with concurrency 1");
}
const job = read(["scheduler", "jobs", "describe", scheduler, place]);
const http = job.httpTarget;
if (job.state !== "ENABLED" || http?.oidcToken?.serviceAccountEmail !== env.LEET_TASK_ACCOUNT ||
    http.oidcToken.audience !== env.LEET_WORKER_URL || http.uri !== env.LEET_WORKER_URL + "/internal/leet/reconcile") {
  throw new Error("LEET recovery Scheduler and OIDC configuration is invalid");
}
console.log("LEET worker deployment prerequisites verified.");
