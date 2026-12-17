import { randomUUID } from "node:crypto";
import { FieldPath, type Transaction } from "@google-cloud/firestore";
import { db, getLLMModelConfig, getTokenCostConfig } from "../firestore.js";
import { callLLM, recordUsage } from "../llm.js";
import { LLM_WORKER_LEET_MS } from "../llm-budget.js";
import { acceptsLeetModel, outputTokens, pinsFor, previewVersion, rolePrompt, roles, writerContractFor } from "./assets.js";
import { canonical, hash, resolveGeneration, type Assignment, type GenerationRequest, type Recent } from "./catalog.js";
import { advance, initialWorkflow, RoleContractError, type Model, type Step, type Workflow } from "./controller.js";
import { responseSchema, stimulusSchema, studentSchema, type Key, type Role } from "./contracts.js";
import { configured, dispatch, emulator, priceLimits, workerConfigured, type Task } from "./dispatch.js";
import { addCost, costView, emptyCost, priceModels, receiptCost, type CostTotals, type Rates } from "./cost.js";
import { render, type PrintedUnit } from "./render.js";
import { addOriginalResponse } from "./mock-plan.js";
import { structureSignature } from "./lr-design.js";

const jobs = db.collection("leet_jobs");
const generations = db.collection("leet_generation");
const evaluations = db.collection("leet_evaluations");
const drafts = db.collection("leet_drafts");
const keys = db.collection("leet_keys");
const sessions = db.collection("leet_sessions");
const attempts = db.collection("leet_attempts");
const receipts = db.collection("leet_operations");
const usage = db.collection("leet_usage");
const active = db.doc("leet_limits/generation");
const jobMs = 90 * 60_000;
const leaseMs = 165_000;
const retentionMs = 7 * 24 * 60 * 60_000;
const maxCalls = 200;
const maxActive = 4;
type Status = "queued" | "writing" | "checking" | "ready" | "withheld" | "failed" | "cancelled";
type Reason = "answerDisputed" | "itemValidation" | "sourceValidation" | "sourceInsufficient" | "invalidModelOutput" | "workerUnavailable" | "budgetExhausted" | "versionUnavailable";
interface Job {
  id: string; assignment: Assignment; recent: Recent; createdAt: number; deadline: number;
  status: Status; reason: Reason | null; sessionId: string | null; completed: number;
  sequence: number; retries: number; nextWakeAt: number; lease: string | null;
  pin: string; models: Record<Role, string>; prices: NonNullable<ReturnType<typeof priceLimits>>;
  calls: number; reservedMicros: number;
  cost?: CostTotals; rates?: Rates;
}
interface Session {
  id: string; createdAt: number; copy: PrintedUnit; keyHash: string; output: Assignment["output"];
}
interface Attempt {
  revision: number; answers: Record<string, number>; submitted: boolean;
  counts: { correct: number; incorrect: number; omitted: number } | null;
}
export class LeetError extends Error {
  constructor(readonly status: number, readonly code: string) { super(code); }
}
class StopWork extends Error {}
const terminal = (job: Job) => ["ready", "withheld", "failed", "cancelled"].includes(job.status);
const cleanupAt = () => new Date(Date.now() + retentionMs);
const stageState = (id: string) => db.collection("leet_workflows").doc(id);
function statusView(job: Job) {
  return { id: job.id, status: job.status, reason: job.reason, sessionId: job.sessionId,
    completed: job.completed, count: job.assignment.items.length, createdAt: job.createdAt,
    language: job.assignment.language, category: job.assignment.category, format: job.assignment.format,
    cost: costView(job.cost ?? emptyCost(), job.calls) };
}
function receiptPath(scope: string, operationId: string) {
  return receipts.doc(hash(scope + ":" + operationId));
}
function replay<T>(snap: FirebaseFirestore.DocumentSnapshot, digest: string): T | undefined {
  if (!snap.exists) return undefined;
  if (snap.get("digest") !== digest) throw new LeetError(409, "operationConflict");
  return snap.get("result") as T;
}
function getJob(snap: FirebaseFirestore.DocumentSnapshot) {
  if (!snap.exists) throw new LeetError(404, "missingJob");
  return snap.data() as Job;
}
// Recover estimates for pre-ledger jobs while their usage receipts still exist.
async function recoverCosts(records: Job[]): Promise<Job[]> {
  const legacy = records.filter(job => !job.cost);
  if (!legacy.length) return records;
  const config = await getTokenCostConfig();
  const recovered = await db.runTransaction(async tx => {
    const snapshots = await tx.getAll(...legacy.map(job => jobs.doc(job.id)));
    const current = snapshots.map(getJob).filter(job => !job.cost);
    if (!current.length) return snapshots.map(getJob);
    const receipts = await tx.get(usage.where("jobId", "in", current.map(job => job.id)));
    const byJob = new Map(current.map(job => [job.id, {
      total: emptyCost(), rates: priceModels(Object.values(job.models), config),
    }]));
    for (const receipt of receipts.docs) {
      const entry = byJob.get(receipt.get("jobId"));
      if (entry) entry.total = addCost(entry.total, receiptCost(
        receipt.data() as Parameters<typeof receiptCost>[0], entry.rates));
    }
    return snapshots.map(snapshot => {
      const job = getJob(snapshot);
      const entry = byJob.get(job.id);
      if (!entry) return job;
      const cost = entry.total;
      if (terminal(job) && (cost.pricedCalls === job.calls || Date.now() >= job.deadline + leaseMs)) {
        tx.update(snapshot.ref, { cost, rates: entry.rates });
      }
      return { ...job, cost };
    });
  });
  const byId = new Map(recovered.map(job => [job.id, job]));
  return records.map(job => byId.get(job.id) ?? job);
}

const normalizeAssignment = (assignment: GenerationRequest) => Object.fromEntries(
  Object.entries(assignment).sort(([a], [b]) => a.localeCompare(b)),
) as GenerationRequest;

async function recentHistory(designLR: boolean) {
  const latest = await jobs.orderBy("createdAt", "desc").limit(12).get();
  return latest.docs.map(doc => {
    const a = (doc.data() as Job).assignment;
    const design = a.lrDesign;
    return { topic: a.topic, skills: [...new Set(a.items.map(i => i.skill))],
      ...(designLR && design ? { operation: design.operation, contrastFamily: design.contrastFamily,
        structure: structureSignature(design) } : {}) };
  });
}
export async function preview(input: GenerationRequest) {
  const designLR = input.category !== "RC" && process.env.LEET_LR_DESIGN_ENABLED === "true";
  resolveGeneration(input, [], designLR); // Reject impossible requests before querying history.
  const recent = await recentHistory(designLR);
  const base = resolveGeneration(normalizeAssignment(input), recent, designLR, process.env.LEET_LR_VERIFIER_ENABLED === "true");
  const a = process.env.LEET_LR_EXCEPTIONAL_ENABLED === "true" ? addOriginalResponse(base, input.skill) : base;
  const { version: pin } = pinsFor(a);
  return { a, recent, pin, view: {
    version: previewVersion(pin, a), category: a.category, language: a.language,
    format: a.format, adapted: a.adapted, size: a.items.length, mode: a.mode, topic: a.topic, difficulty: a.difficulty,
  } };
}
export async function createJob(input: GenerationRequest, version: string, operationId: string, scripted = false) {
  if (!(scripted ? emulator() : configured())) throw new LeetError(503, "generationDisabled");
  const receipt = receiptPath("create", operationId);
  const digest = hash(JSON.stringify([normalizeAssignment(input), version]));
  const found = replay<{ id: string }>(await receipt.get(), digest);
  if (found) return readJob(found.id);
  const { a, view, recent, pin } = await preview(input);
  if (view.version !== version) throw new LeetError(409, "previewChanged");
  const settings = scripted ? null : await getLLMModelConfig();
  const models = Object.fromEntries(roles.map(role => [role, scripted ? "scripted" : settings?.features?.[`leet-${role}`]]));
  if (!scripted && roles.some(role => !acceptsLeetModel(models[role]))) {
    throw new LeetError(503, "generationDisabled");
  }
  const rates = priceModels(Object.values(models).filter((model): model is string => !!model),
    scripted ? null : await getTokenCostConfig());
  const id = randomUUID();
  const now = Date.now();
  const job: Job = { id, assignment: a, recent, createdAt: now, deadline: now + jobMs, status: "queued",
    reason: null, sessionId: null, completed: 0, sequence: 0, retries: 0, nextWakeAt: now, lease: null,
    pin, models: models as Record<Role, string>, prices: scripted ? { input: 1, output: 1, job: 25 } : priceLimits()!,
    calls: 0, reservedMicros: 0, cost: emptyCost(), rates };
  const saved = await db.runTransaction(async tx => {
    const existing = replay<{ id: string }>(await tx.get(receipt), digest);
    if (existing) return getJob(await tx.get(jobs.doc(existing.id)));
    const count = (await tx.get(active)).get("count") as number | undefined;
    if ((count ?? 0) >= maxActive) throw new LeetError(429, "queueFull");
    tx.set(active, { count: (count ?? 0) + 1 });
    tx.create(jobs.doc(id), job);
    tx.create(generations.doc(id), { pins: pinsFor(a).config, models, assignment: a, createdAt: now, cleanupAt: cleanupAt() });
    tx.create(stageState(id), { workflow: initialWorkflow(), cleanupAt: cleanupAt() });
    tx.create(receipt, { digest, result: { id } });
    return job;
  });
  await dispatch(saved);
  return statusView((await recoverCosts([saved]))[0]);
}
export async function readJob(id: string) {
  const [job] = await recoverCosts([getJob(await jobs.doc(id).get())]);
  // Older withheld jobs grouped a structural source rejection together with
  // reviewer findings about whether the evidence was sufficient.
  if (job.reason === "sourceInsufficient" && (await stageState(id).get()).get("workflow.defect.code") === "invalidSource") {
    return statusView({ ...job, reason: "sourceValidation" });
  }
  return statusView(job);
}

function draftSnapshot(assignment: Assignment, workflow: {
  candidate?: Workflow["candidate"]; printed?: Workflow["printed"];
  polished?: unknown; draft?: unknown; source?: unknown;
}) {
  const result: { question?: PrintedUnit; stimulus?: PrintedUnit } = {};
  if (workflow.printed) return { question: workflow.printed };
  const candidate = workflow.candidate;
  const visible = candidate && { directions: candidate.directions, passages: candidate.passages, items: candidate.items };
  for (const copy of [visible, workflow.polished, workflow.draft]) {
    if (!copy || JSON.stringify(copy).length > 65_000) continue;
    const parsed = studentSchema.safeParse(copy);
    if (parsed.success) {
      result.question = render(assignment, parsed.data);
      return result;
    }
  }
  const source = stimulusSchema.strip().safeParse(visible ?? workflow.source);
  if (source.success) {
    const { directions, passages } = source.data;
    const stimulus = { directions, passages, items: [] };
    if (JSON.stringify(stimulus).length <= 65_000) result.stimulus = render(assignment, stimulus);
  }
  return result;
}

export async function readDraft(id: string) {
  const job = getJob(await jobs.doc(id).get());
  if (job.status !== "withheld" && job.status !== "failed") throw new LeetError(404, "missingDraft");
  const saved = (await drafts.doc(id).get()).data() as ReturnType<typeof draftSnapshot> | undefined;
  if (saved) return { copy: saved.question ?? saved.stimulus ?? null };
  // Earlier workers kept displayable drafts only in their audit checkpoints.
  const history = await generations.where("jobId", "==", id).get();
  const revisions = history.docs.sort((a, b) => Number(b.get("sequence")) - Number(a.get("sequence")));
  let stimulus: PrintedUnit | undefined;
  for (const revision of revisions) {
    const workflow = revision.get("workflow") as Workflow | undefined;
    if (!workflow) continue;
    const display = draftSnapshot(job.assignment, workflow);
    if (display.question) return { copy: display.question };
    stimulus ??= display.stimulus;
  }
  return { copy: stimulus ?? null };
}

async function finish(tx: Transaction, job: Job, fields: Partial<Job>, release?: { copy: PrintedUnit; keys: Key[] }) {
  const count = (await tx.get(active)).get("count") as number | undefined;
  tx.set(active, { count: Math.max(0, (count ?? 0) - 1) });
  tx.update(jobs.doc(job.id), { ...fields, lease: null, nextWakeAt: -1 });
  if (release || fields.status === "cancelled") tx.delete(drafts.doc(job.id));
  if (release) {
    const keyHash = hash(canonical([release.copy, release.keys]));
    const record: Session = { id: job.id, createdAt: Date.now(), copy: release.copy,
      keyHash, output: job.assignment.output };
    const attempt: Attempt = { revision: 0, answers: {}, submitted: false, counts: null };
    tx.create(keys.doc(job.id), { items: release.keys, hash: keyHash });
    tx.create(sessions.doc(job.id), record);
    tx.create(attempts.doc(job.id), attempt);
  }
}
export async function cancelJob(id: string) {
  await db.runTransaction(async tx => {
    const job = getJob(await tx.get(jobs.doc(id)));
    if (!terminal(job)) await finish(tx, job, { status: "cancelled" });
  });
  return readJob(id);
}

function leased(job: Job, token: string) {
  return !terminal(job) && job.lease === token && Date.now() < job.nextWakeAt;
}
async function settleUsage(jobId: string, ref: FirebaseFirestore.DocumentReference,
  report: { state: "scripted" } | { state: "reported"; inputTokens: number; cachedTokens: number; outputTokens: number }) {
  await db.runTransaction(async tx => {
    const [receipt, snapshot] = await tx.getAll(ref, jobs.doc(jobId));
    if (receipt.get("state") !== "unknown") return;
    const job = getJob(snapshot);
    const model = receipt.get("model") as string;
    const costNanoUsd = receiptCost({ ...report, model }, job.rates ?? {});
    // For older in-flight jobs, keep the reported tokens so historical pricing
    // can be applied once the generation reaches a terminal state.
    tx.update(ref, job.rates ? { ...report, costNanoUsd } : report);
    if (job.cost) tx.update(snapshot.ref, { cost: addCost(job.cost, costNanoUsd) });
  });
}

function paidModel(job: Job, token: string, adapter?: Model): Model {
  return async (role, payload) => {
    const contract = writerContractFor(job.assignment);
    const system = rolePrompt(role, contract);
    const user = JSON.stringify(payload);
    const bytes = Buffer.byteLength(system + user);
    const maxOutput = outputTokens[role];
    if (bytes > 170_000) throw new RoleContractError(role, "inputLimit");
    // UTF-8 bytes upper-bound ordinary text tokenization. Allow for message/schema overhead.
    const schema = responseSchema(role, contract);
    const inputLimit = bytes + Buffer.byteLength(JSON.stringify(schema)) + 512;
    const micros = Math.ceil(inputLimit * job.prices.input + maxOutput * job.prices.output);
    const ref = usage.doc(randomUUID());
    await db.runTransaction(async tx => {
      const current = getJob(await tx.get(jobs.doc(job.id)));
      if (!leased(current, token)) throw new StopWork("stale");
      if (Date.now() >= current.deadline || current.calls >= maxCalls ||
          current.reservedMicros + micros > current.prices.job * 1e6) throw new StopWork("budget");
      tx.update(jobs.doc(job.id), { calls: current.calls + 1, reservedMicros: current.reservedMicros + micros });
      tx.create(ref, { jobId: job.id, sequence: current.sequence, role,
        model: job.models[role], reservedMicros: micros, state: "unknown", cleanupAt: cleanupAt() });
    });
    if (adapter) {
      const value = await adapter(role, payload);
      await settleUsage(job.id, ref, { state: "scripted" });
      return value;
    }
    const raw = await callLLM({
      route: `leet/${role}`, system, user, schema, maxInputBytes: 170_000, maxOutputTokens: maxOutput,
      worker: { model: job.models[role], timeoutMs: LLM_WORKER_LEET_MS, onUsage: async (report, model) => {
        if (!report) return;
        await settleUsage(job.id, ref, { state: "reported", inputTokens: report.prompt_tokens,
          cachedTokens: report.prompt_tokens_details?.cached_tokens ?? 0, outputTokens: report.completion_tokens });
        await recordUsage(report, model, "callLLM", `leet/${role}`);
      } },
    }).catch((err: unknown) => {
      if (err instanceof Error && err.message === "IMPORT_OUTPUT_LIMIT") throw new RoleContractError(role, "truncated");
      throw err;
    });
    try { return JSON.parse(raw) as unknown; } catch { throw new RoleContractError(role, "json"); }
  };
}

export async function runTask(task: Task, adapter?: Model) {
  if (adapter ? !emulator() : !workerConfigured()) return;
  const ref = jobs.doc(task.jobId);
  const token = randomUUID();
  const claim = await db.runTransaction(async tx => {
    const snapshot = await tx.get(ref);
    if (!snapshot.exists) return null;
    const job = getJob(snapshot);
    if (terminal(job) || job.sequence !== task.sequence || job.nextWakeAt > Date.now()) return null;
    const supportedPin = pinsFor(job.assignment).version;
    if (job.pin !== supportedPin || job.deadline <= Date.now() || job.retries >= 3) {
      await finish(tx, job, { status: "failed", reason: job.pin !== supportedPin ? "versionUnavailable" :
        job.deadline <= Date.now() ? "budgetExhausted" : "workerUnavailable" });
      return null;
    }
    const saved = await tx.get(stageState(job.id));
    if (!saved.exists) {
      await finish(tx, job, { status: "failed", reason: "versionUnavailable" });
      return null;
    }
    const workflow = saved.get("workflow") as Workflow;
    const checking = workflow.stage === "solve";
    tx.update(ref, { lease: token, nextWakeAt: Date.now() + leaseMs, status: checking ? "checking" : "writing", retries: job.retries + 1 });
    return { job, workflow };
  });
  if (!claim) return;
  const { job, workflow } = claim;
  let step: Step | undefined;
  let reason: Reason | null = null;
  let failure: RoleContractError | null = null;
  try {
    step = await advance(workflow, job.assignment, job.recent, paidModel(job, token, adapter),
      hash(canonical([job.pin, job.models.solver])));
  } catch (err) {
    if (err instanceof StopWork && err.message === "stale") return;
    if (err instanceof StopWork) reason = "budgetExhausted";
    else if (err instanceof RoleContractError) {
      reason = "invalidModelOutput";
      failure = err;
    }
  }
  const result = await db.runTransaction(async tx => {
    const current = getJob(await tx.get(ref));
    if (!leased(current, token)) return null;
    const sequence = current.sequence + 1;
    const nextWakeAt = Date.now() + (step ? 0 : 5_000 * current.retries);
    if (!step) {
      if (reason || current.retries >= 3) await finish(tx, current, { status: "failed", reason: reason ?? "workerUnavailable" });
      else tx.update(ref, { sequence, nextWakeAt, lease: null });
      if (failure?.visible) {
        const display = draftSnapshot(job.assignment, failure.visible);
        if (display.question || display.stimulus) tx.set(drafts.doc(job.id), display);
      }
      tx.create(generations.doc(`${job.id}-${sequence}`), { jobId: job.id, sequence, stage: workflow.stage,
        failure: failure ? { role: failure.role, rule: failure.rule } :
          { role: workflow.stage === "solve" ? "solver" : "engineer", rule: reason ?? "workerFailure" },
        cleanupAt: cleanupAt() });
      return reason || current.retries >= 3 ? null : { ...current, sequence, nextWakeAt };
    }
    const state = step.state;
    const completed = state.approvals.length;
    // All reads in finish must precede checkpoint writes.
    if (state.stage === "approved") {
      const copy = state.printed!;
      const released = copy.items.map(item => state.approvals.find(a => a.itemId === item.id)!.publishedKey);
      await finish(tx, current, { status: "ready", completed, sessionId: job.id }, { copy, keys: released });
    } else if (state.stage === "withheld") {
      await finish(tx, current, { status: "withheld", completed, reason: state.defect!.stage });
    } else {
      tx.update(ref, { sequence, nextWakeAt, lease: null, retries: 0,
        status: state.stage === "solve" ? "checking" : "writing", completed });
    }
    tx.set(stageState(job.id), { workflow: state, cleanupAt: cleanupAt() });
    const checkpoint = `${job.id}-${sequence}`;
    if (state.stage !== "approved" && workflow.stage === "write") {
      const display = draftSnapshot(job.assignment, state);
      if (display.question || display.stimulus) tx.set(drafts.doc(job.id), display);
    }
    if (step.evaluation) tx.create(evaluations.doc(checkpoint), {
      jobId: job.id, revision: workflow.revision, stage: workflow.stage,
      evaluation: step.evaluation, defect: step.rejection ?? null, cleanupAt: cleanupAt(),
    });
    if (step.rejection || workflow.stage === "write") {
      tx.create(generations.doc(checkpoint), { jobId: job.id, sequence, revision: state.revision,
        hash: hash(canonical(state.candidate)), workflow: state,
        rejection: step.rejection ?? null, cleanupAt: cleanupAt() });
    }
    return ["approved", "withheld"].includes(state.stage) ? null : { ...current, sequence, nextWakeAt };
  });
  if (result) await dispatch(result);
}

export async function reconcile(adapter?: Model) {
  if (adapter ? !emulator() : !workerConfigured()) return 0;
  const due = await jobs.where("nextWakeAt", ">=", 0).where("nextWakeAt", "<=", Date.now()).orderBy("nextWakeAt").limit(12).get();
  for (const snapshot of due.docs) {
    if (adapter) {
      await runTask({ jobId: snapshot.id, sequence: snapshot.get("sequence") }, adapter);
      continue;
    }
    // Rotate the dispatch name. A task may already have been acknowledged, leaving
    // a Cloud Tasks tombstone that would otherwise suppress recovery.
    const next = await db.runTransaction(async tx => {
      const job = getJob(await tx.get(snapshot.ref));
      if (terminal(job) || job.sequence !== snapshot.get("sequence") || job.nextWakeAt > Date.now()) return null;
      const sequence = job.sequence + 1;
      tx.update(snapshot.ref, { sequence, lease: null });
      return { ...job, sequence };
    });
    if (next) await dispatch(next);
  }
  return due.size;
}

export async function deleteSession(id: string) {
  await db.runTransaction(async tx => {
    // An absent session is a successful replay. Active jobs have no session.
    if (!(await tx.get(sessions.doc(id))).exists) return;
    for (const collection of [sessions, attempts, keys, jobs, drafts]) tx.delete(collection.doc(id));
  });
}

const pageCursor = (record: { id: string; createdAt: number }) => `p_${record.createdAt}_${record.id}`;
function pagePosition(cursor: string): [number, string] | null {
  const match = /^p_(\d{1,15})_([a-zA-Z0-9_-]+)$/.exec(cursor);
  return match ? [Number(match[1]), match[2]] : null;
}

export async function history(limit: number, cursor?: string) {
  let query = jobs.orderBy("createdAt", "desc").orderBy(FieldPath.documentId(), "desc");
  if (cursor) {
    const position = pagePosition(cursor);
    if (position) query = query.startAfter(...position);
    else {
      const prior = getJob(await jobs.doc(cursor).get());
      query = query.startAfter(prior.createdAt, prior.id);
    }
  }
  const snap = await query.limit(limit + 1).get();
  const [records, newest] = await Promise.all([
    recoverCosts(snap.docs.slice(0, limit).map(getJob)),
    cursor ? Promise.resolve(null) : sessions.orderBy("createdAt", "desc").orderBy(FieldPath.documentId(), "desc").limit(1).get(),
  ]);
  const results = records.map(statusView);
  const newestSession = newest?.docs[0]?.data() as Session | undefined;
  const latest = newestSession ? { sessionId: newestSession.id, itemId: newestSession.copy.items[0].id } : null;
  return { results, cursor: snap.size > limit ? pageCursor(results.at(-1)!) : null, latest };
}

export async function library(limit: number, cursor?: string) {
  let query = sessions.orderBy("createdAt", "desc").orderBy(FieldPath.documentId(), "desc");
  if (cursor) {
    const position = pagePosition(cursor);
    if (position) query = query.startAfter(...position);
    else {
      const prior = sessionFrom(await sessions.doc(cursor).get());
      query = query.startAfter(prior.createdAt, prior.id);
    }
  }
  const snap = await query.limit(limit + 1).get();
  const approved = snap.docs.slice(0, limit).map(sessionFrom);
  const jobSnapshots = approved.length ? await db.getAll(...approved.map(session => jobs.doc(session.id))) : [];
  const records = await recoverCosts(jobSnapshots.filter(snapshot => snapshot.exists).map(getJob));
  const costs = new Map(records.map(record => [record.id, statusView(record).cost]));
  return {
    results: approved.map(({ id, createdAt, copy }) => ({
      id, createdAt, category: copy.category, format: copy.format, language: copy.language,
      cost: costs.get(id) ?? { usd: null, complete: false },
      questions: copy.items.map(({ id, number, stem }) => ({ id, number, stem })),
    })),
    cursor: snap.size > limit ? pageCursor(approved.at(-1)!) : null,
  };
}

function sessionFrom(snap: FirebaseFirestore.DocumentSnapshot): Session {
  if (!snap.exists) throw new LeetError(404, "missingSession");
  return snap.data() as Session;
}
function attemptView(session: Session, attempt: Attempt) {
  const { revision, answers, submitted, counts } = attempt;
  return { revision, answers, submitted, counts, reviewAvailable: submitted && session.output === "student_and_key" };
}
export async function readSession(id: string) {
  const [sessionSnap, attemptSnap, jobSnap] = await db.getAll(sessions.doc(id), attempts.doc(id), jobs.doc(id));
  const session = sessionFrom(sessionSnap);
  const [job] = await recoverCosts(jobSnap.exists ? [getJob(jobSnap)] : []);
  return { id, copy: session.copy, cost: job ? statusView(job).cost : { usd: null, complete: false },
    ...attemptView(session, attemptSnap.data() as Attempt) };
}
type Edit = { itemId: string; index: number | null };
export async function mutate(id: string, revision: number, operationId: string, edit?: Edit) {
  const receipt = receiptPath(`attempt:${id}`, operationId);
  const digest = hash(JSON.stringify([revision, edit ?? null]));
  return db.runTransaction(async tx => {
    const session = sessionFrom(await tx.get(sessions.doc(id)));
    const previous = replay<ReturnType<typeof attemptView>>(await tx.get(receipt), digest);
    if (previous) return previous;
    const ref = attempts.doc(id);
    const attempt = (await tx.get(ref)).data() as Attempt;
    if (attempt.revision !== revision || attempt.submitted) throw new LeetError(409, "attemptConflict");
    const next = { ...attempt, revision: attempt.revision + 1 };
    if (edit) {
      if (!session.copy.items.some(item => item.id === edit.itemId)) throw new LeetError(404, "missingItem");
      if (edit.index === null) delete next.answers[edit.itemId];
      else next.answers[edit.itemId] = edit.index;
    } else {
      next.submitted = true;
      if (session.output === "student_and_key") {
        const key = await readKey(tx, session);
        const correct = key.filter(item => next.answers[item.itemId] === item.index).length;
        const answered = Object.keys(next.answers).length;
        next.counts = { correct, incorrect: answered - correct, omitted: key.length - answered };
      }
    }
    const result = attemptView(session, next);
    tx.update(ref, next);
    tx.create(receipt, { digest, result });
    return result;
  });
}
async function readKey(tx: Transaction, session: Session) {
  const key = (await tx.get(keys.doc(session.id))).data() as { items: Key[]; hash: string } | undefined;
  if (!key || key.hash !== session.keyHash || key.hash !== hash(canonical([session.copy, key.items]))) {
    throw new LeetError(503, "keyUnavailable");
  }
  return key.items;
}
function explain(key: Key) {
  return { itemId: key.itemId, index: key.index, evidence: key.evidence, reason: key.reason,
    choices: key.verdicts.map(({ index, reason, refs }) => ({ index, reason, refs })),
    judgments: key.judgments.map(({ label, matches, reason, refs }) => ({ label, matches, reason, refs })) };
}

export async function explanation(id: string, itemId: string) {
  return db.runTransaction(async tx => {
    const session = sessionFrom(await tx.get(sessions.doc(id)));
    if (!session.copy.items.some(item => item.id === itemId)) throw new LeetError(404, "missingItem");
    const key = (await readKey(tx, session)).find(item => item.itemId === itemId);
    if (!key) throw new LeetError(503, "keyUnavailable");
    return explain(key);
  }, { readOnly: true });
}

// Older bundled clients use the original whole-attempt review flow.
export async function review(id: string) {
  return db.runTransaction(async tx => {
    const session = sessionFrom(await tx.get(sessions.doc(id)));
    const attempt = (await tx.get(attempts.doc(id))).data() as Attempt;
    if (session.output !== "student_and_key" || !attempt.submitted) throw new LeetError(404, "reviewUnavailable");
    return { items: (await readKey(tx, session)).map(explain) };
  }, { readOnly: true });
}
