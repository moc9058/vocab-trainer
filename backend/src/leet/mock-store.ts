import { randomUUID } from "node:crypto";
import type { Transaction, DocumentSnapshot } from "@google-cloud/firestore";
import { db, getLLMModelConfig, getTokenCostConfig } from "../firestore.js";
import { callLLM, recordUsage } from "../llm.js";
import { LLM_WORKER_LEET_MS } from "../llm-budget.js";
import { acceptsLeetModel, outputTokens, rolePrompt, writerContractFor } from "./assets.js";
import { canonical, hash } from "./catalog.js";
import { advance, initialWorkflow, RoleContractError, type Model, type Step, type Workflow } from "./controller.js";
import { responseSchema, type Key, type Role } from "./contracts.js";
import { configured, dispatch, emulator, priceLimits, workerConfigured, type Task } from "./dispatch.js";
import { addCost, costView, emptyCost, priceModels, receiptCost, type CostTotals, type Rates } from "./cost.js";
import { assembleMock, mockPin, mockPolicy, type MockRequest, type SlotPlan } from "./mock-plan.js";
import type { PrintedUnit } from "./render.js";
import { LeetError } from "./store.js";

type Status = "planning" | "generating" | "checking" | "ready" | "failed" | "withheld" | "cancelled" | "deleted";
type Entry = { id: string; revision: number; copyHash: string; keyHash: string };
type Counts = { correct: number; incorrect: number; omitted: number };
type Attempt = { startedAt: number; deadline: number; revision: number; answers: Record<string, number>;
  flags: Record<string, boolean>; lockedAt: number | null; counts: Counts | null };
type Form = { id: string; owner: string; createdAt: number; status: Status; reason: string | null; requestDigest: string;
  pin: string; plan: SlotPlan[]; models: Record<Role, string>; rates: Rates; prices: { input: number; output: number; cap: number };
  entries: Entry[]; published: boolean; cursor: number; revisions: Record<string, number>; reserveUsed: number;
  sequence: number; nextWakeAt: number; lease: string | null; retries: number; generationDeadline: number;
  calls: number; exposure: number; cost: CostTotals; nextExpiry: number; nextCleanup: number; attempt: Attempt | null };
const forms = db.collection("leet_mocks");
const owned = (owner: string) => db.collection("leet_mock_owners").doc(owner).collection("forms");
const capacity = db.doc("leet_limits/mock_generation");
const ttl = () => new Date(Date.now() + 7 * 86_400_000);
const active = (status: Status) => ["planning", "generating", "checking"].includes(status);
const status = (form: Form) => ({ id: form.id, status: form.status, reason: form.reason, createdAt: form.createdAt,
  count: mockPolicy.count, completed: form.cursor, minutes: mockPolicy.minutes, language: "ko" as const,
  cost: costView(form.cost, form.calls), attempt: form.attempt ? form.attempt.lockedAt === null ? "open" : "locked" : null });
const ref = (id: string) => forms.doc(id);
const work = (id: string) => ref(id).collection("leet_workflows").doc("active");
const slotCopy = (id: string, slot: string) => ref(id).collection("copies").doc(slot);
const slotKey = (id: string, slot: string) => ref(id).collection("keys").doc(slot);
const receipt = (id: string, operation: string) => ref(id).collection("operations").doc(operation);
const digest = (value: unknown) => hash(canonical(value));
const dispatchMock = (form: Form) => dispatch({ ...form, kind: "mock" });
const read = (snap: DocumentSnapshot, owner?: string) => {
  const value = snap.data() as Form | undefined;
  if (!value || value.status === "deleted" || owner !== undefined && value.owner !== owner) throw new LeetError(404, "missingMock");
  return value;
};
export const mockEnabled = () => process.env.LEET_MOCK_ENABLED === "true";
const scriptedOn = () => emulator() && process.env.LEET_SCRIPTED_EMULATOR === "true";

async function configuration() {
  const scripted = scriptedOn();
  const price = scripted ? { input: 1, output: 1 } : priceLimits();
  const cap = scripted ? 50 : Number(process.env.LEET_MOCK_USD_LIMIT);
  if (!mockEnabled() || !scripted && !configured() || !price || !Number.isFinite(cap) || cap <= 0 || cap > 250) {
    throw new LeetError(503, "generationDisabled");
  }
  const config = scripted ? null : await getLLMModelConfig();
  const models = { engineer: scripted ? "scripted" : config?.features?.["leet-engineer"],
    solver: scripted ? "scripted" : config?.features?.["leet-solver"] };
  if (!scripted && Object.values(models).some(model => !acceptsLeetModel(model))) throw new LeetError(503, "generationDisabled");
  return { models: models as Record<Role, string>, prices: { input: price.input, output: price.output, cap } };
}
async function resolveMock(input: MockRequest) {
  const config = await configuration();
  const plan = assembleMock(input, process.env.LEET_LR_EXCEPTIONAL_ENABLED === "true");
  const clean = plan.reduce((sum, slot) => sum + (["engineer", "solver"] as const).reduce((total, role) => {
    const contract = writerContractFor(slot.primary);
    const bytes = Buffer.byteLength(rolePrompt(role, contract) + JSON.stringify(responseSchema(role, contract))) + 6_512;
    return total + bytes * config.prices.input + outputTokens[role] * config.prices.output;
  }, 0), 0) / 1e6;
  if (clean > config.prices.cap) throw new LeetError(422, "mockBudgetInfeasible");
  const pin = mockPin(plan);
  return { plan, pin, ...config, view: { version: digest([input, plan, pin, config]), count: 40, minutes: 125,
    language: "ko" as const, cleanCalls: 80, maximumUsd: config.prices.cap } };
}
export const previewMock = async (input: MockRequest) => (await resolveMock(input)).view;

async function relinquish(tx: Transaction, form: Form) {
  if (!active(form.status)) return;
  const current = await tx.get(capacity);
  if (current.get("id") === form.id) tx.delete(capacity);
}
export async function createMock(owner: string, input: MockRequest, version: string, operation: string) {
  const id = `mock-${hash(owner + ":" + operation).slice(0, 40)}`, requestDigest = digest([input, version]);
  const existing = await ref(id).get();
  if (existing.exists) {
    const form = read(existing, owner);
    if (form.requestDigest !== requestDigest) throw new LeetError(409, "operationConflict");
    return status(form);
  }
  const prepared = await resolveMock(input);
  if (prepared.view.version !== version) throw new LeetError(409, "previewChanged");
  const now = Date.now();
  const form: Form = { id, owner, createdAt: now, status: "planning", reason: null, requestDigest, pin: prepared.pin,
    plan: prepared.plan, models: prepared.models, rates: priceModels(Object.values(prepared.models), scriptedOn() ? null : await getTokenCostConfig()),
    prices: prepared.prices, entries: [], published: false, cursor: 0, revisions: {}, reserveUsed: 0, sequence: 0,
    nextWakeAt: now, lease: null, retries: 0, generationDeadline: now + mockPolicy.deadlineMinutes * 60_000,
    calls: 0, exposure: 0, cost: emptyCost(), nextExpiry: -1, nextCleanup: -1, attempt: null };
  const accepted = await db.runTransaction(async tx => {
    const [previous, taken] = await tx.getAll(ref(id), capacity);
    if (previous.exists) {
      const found = read(previous, owner);
      if (found.requestDigest !== requestDigest) throw new LeetError(409, "operationConflict");
      return found;
    }
    if (taken.exists) throw new LeetError(429, "queueFull");
    tx.create(capacity, { id });
    tx.create(ref(id), form);
    tx.create(owned(owner).doc(id), { createdAt: now });
    return form;
  });
  if (active(accepted.status)) await dispatchMock(accepted);
  return status(accepted);
}
export async function mockJob(owner: string, id: string) { return status(read(await ref(id).get(), owner)); }

type WorkClaim = { form: Form; token: string; workflow: Workflow; slot: SlotPlan; revision: number };
const sameLease = (current: Form, claim: WorkClaim) => active(current.status) && current.lease === claim.token &&
  current.sequence === claim.form.sequence && current.plan[current.cursor]?.id === claim.slot.id &&
  (current.revisions[claim.slot.id] ?? 0) === claim.revision;
class WorkerStop extends Error {}

function modelFor(claim: WorkClaim, adapter?: Model): Model {
  const { form, slot, revision } = claim;
  const contract = writerContractFor(revision ? slot.reserve : slot.primary);
  return async (role, input) => {
    const system = rolePrompt(role, contract), user = JSON.stringify(input);
    const size = Buffer.byteLength(system + user);
    if (size > 170_000) throw new RoleContractError(role, "inputLimit");
    const schema = responseSchema(role, contract);
    const reservation = Math.ceil((size + Buffer.byteLength(JSON.stringify(schema)) + 512) * form.prices.input +
      outputTokens[role] * form.prices.output);
    const usage = ref(form.id).collection("leet_usage").doc(randomUUID());
    await db.runTransaction(async tx => {
      const snap = await tx.get(ref(form.id));
      const current = snap.data() as Form | undefined;
      if (!current || !sameLease(current, claim)) throw new WorkerStop("stale");
      if (current.calls >= mockPolicy.maxCalls || current.exposure + reservation > current.prices.cap * 1e6 ||
          Date.now() >= current.generationDeadline) throw new WorkerStop("budgetExhausted");
      tx.update(snap.ref, { calls: current.calls + 1, exposure: current.exposure + reservation });
      tx.create(usage, { model: form.models[role], reservation, state: "unknown", cleanupAt: ttl() });
    });
    async function settle(report: { state: "scripted" } | { state: "reported"; inputTokens: number; cachedTokens: number; outputTokens: number }) {
      await db.runTransaction(async tx => {
        const [parent, ledger] = await tx.getAll(ref(form.id), usage);
        if (!parent.exists || parent.get("status") === "deleted" || ledger.get("state") !== "unknown") return;
        const amount = receiptCost({ ...report, model: form.models[role] }, form.rates);
        tx.update(ledger.ref, { ...report, costNanoUsd: amount });
        tx.update(parent.ref, { cost: addCost(parent.get("cost"), amount) });
      });
    }
    if (adapter) {
      const value = await adapter(role, input);
      await settle({ state: "scripted" });
      return value;
    }
    const text = await callLLM({ route: `leet-mock/${role}`, system, user, schema, maxInputBytes: 170_000,
      maxOutputTokens: outputTokens[role], worker: { model: form.models[role], timeoutMs: LLM_WORKER_LEET_MS,
        onUsage: async (report, model) => {
          if (!report) return;
          await settle({ state: "reported", inputTokens: report.prompt_tokens, cachedTokens: report.prompt_tokens_details?.cached_tokens ?? 0,
            outputTokens: report.completion_tokens });
          await recordUsage(report, model, "callLLM", `leet-mock/${role}`);
        } } }).catch(error => {
      if (error instanceof Error && error.message === "IMPORT_OUTPUT_LIMIT") throw new RoleContractError(role, "truncated");
      throw error;
    });
    try { return JSON.parse(text) as unknown; } catch { throw new RoleContractError(role, "json"); }
  };
}

function finish(tx: Transaction, form: Form, result: Partial<Form>) {
  tx.update(ref(form.id), { ...result, plan: [], nextWakeAt: -1, lease: null,
    nextCleanup: result.status === "ready" ? -1 : Date.now() + 7 * 86_400_000 });
  tx.delete(work(form.id));
}
const compact = (value: string) => value.normalize("NFKC").toLowerCase().replace(/[\p{P}\s]+/gu, "");
function visibleText(copy: PrintedUnit) {
  return [copy.items[0].stem, ...copy.passages.flatMap(p => p.blocks.map(b => b.kind === "text" ? b.text :
    b.kind === "diagram" ? b.equivalent : b.rows.flatMap(r => r.cells.map(c => c.text)).join(" ")))].join(" ");
}
export function crossClue(left: PrintedUnit, right: PrintedUnit) {
  const l = visibleText(left), r = visibleText(right);
  const a = compact(l), b = compact(r);
  if (a === b) return true;
  const shingles = (value: string) => new Set(Array.from({ length: Math.max(0, value.length - 11) }, (_, i) => value.slice(i, i + 12)));
  const x = shingles(a), y = shingles(b);
  const comparable = Math.min(x.size, y.size);
  const common = comparable ? [...x].filter(part => y.has(part)).length / comparable : 0;
  if (comparable >= 35 && common >= 0.8) return true;
  const quantities = (text: string) => text.match(/\d+(?:[.,/]\d+)*/g) ?? [];
  const figures = quantities(l);
  if (figures.length >= 4 && figures.join() === quantities(r).join() && common >= 0.45) return true;
  function borrowsAnswer(copy: PrintedUnit, other: string) {
    return copy.items[0].choices.some(choice => {
      const text = compact(choice.text);
      return text.length >= 45 && other.includes(text);
    });
  }
  return borrowsAnswer(left, b) || borrowsAnswer(right, a);
}


export async function runMock(task: Task, adapter?: Model) {
  if (!(adapter ? emulator() : workerConfigured())) return;
  const token = randomUUID();
  const claimed = await db.runTransaction(async tx => {
    const snapshot = await tx.get(ref(task.jobId));
    const form = snapshot.data() as Form | undefined;
    if (!form || !active(form.status) || form.sequence !== task.sequence || form.nextWakeAt > Date.now()) return null;
    if (mockPin(form.plan) !== form.pin || form.generationDeadline <= Date.now()) {
      await relinquish(tx, form);
      finish(tx, form, { status: "failed", reason: form.generationDeadline <= Date.now() ? "budgetExhausted" : "versionUnavailable" });
      return null;
    }
    if (form.status === "planning") {
      const next: Form = { ...form, status: "generating", sequence: form.sequence + 1 };
      tx.update(snapshot.ref, { status: next.status, sequence: next.sequence });
      return { next };
    }
    if (form.status === "checking") {
      await checkPublication(tx, form);
      return null;
    }
    const saved = await tx.get(work(form.id));
    const slot = form.plan[form.cursor];
    const revision = form.revisions[slot.id] ?? 0;
    const workflow: Workflow = saved.exists ? saved.get("workflow") : initialWorkflow();
    tx.update(snapshot.ref, { lease: token, nextWakeAt: Date.now() + 165_000 });
    return { claim: { form, token, workflow, slot, revision } as WorkClaim };
  });
  if (!claimed) return;
  if ("next" in claimed && claimed.next) { await dispatchMock(claimed.next); return; }
  const claim = claimed.claim!;
  const { form, slot, revision, workflow } = claim;
  const assignment = revision ? slot.reserve : slot.primary;
  let step: Step | undefined, error: unknown;
  try { step = await advance(workflow, assignment, [], modelFor(claim, adapter)); } catch (failure) { error = failure; }
  const result = await db.runTransaction(async tx => {
    const saved = await tx.get(ref(form.id));
    const current = saved.data() as Form | undefined;
    if (!current || !sameLease(current, claim)) return null;
    const next = { ...current, sequence: current.sequence + 1, lease: null, nextWakeAt: Date.now() };
    if (error instanceof WorkerStop) {
      if (error.message === "stale") return null;
      await relinquish(tx, current);
      finish(tx, current, { status: "failed", reason: "budgetExhausted" });
      return null;
    }
    const approved = step?.state.stage === "approved";
    const draft = approved ? step!.state.printed! : null;
    const siblings = draft && current.entries.length ? await tx.getAll(...current.entries.map(entry => slotCopy(form.id, entry.id))) : [];
    const collision = draft && siblings.some(sibling => !sibling.exists || crossClue(draft, sibling.get("copy")));
    if (error instanceof RoleContractError || step?.state.stage === "withheld" || collision || !step && current.retries >= 2) {
      if (revision || current.reserveUsed >= mockPolicy.reserves) {
        await relinquish(tx, current);
        finish(tx, current, { status: "withheld", reason: collision ? "mockEditorialReview" : error instanceof RoleContractError ?
          "invalidModelOutput" : "mockShortfall" });
        return null;
      }
      next.revisions = { ...current.revisions, [slot.id]: 1 };
      next.reserveUsed++;
      next.retries = 0;
      tx.delete(work(form.id));
    } else if (draft && step) {
      const copy = { ...draft, items: draft.items.map(item => ({ ...item, id: slot.id, number: current.cursor + 1 })) };
      const key = { ...step.state.approvals[0].publishedKey, itemId: slot.id };
      const entry = { id: slot.id, revision, copyHash: digest(copy), keyHash: digest(key) };
      tx.create(slotCopy(form.id, slot.id), { entry, copy });
      tx.create(slotKey(form.id, slot.id), { entry, key });
      next.entries = [...current.entries, entry];
      next.cursor++;
      next.retries = 0;
      if (next.cursor === mockPolicy.count) next.status = "checking";
      tx.delete(work(form.id));
    } else if (step) {
      next.retries = 0;
      tx.set(work(form.id), { workflow: step.state, cleanupAt: ttl() });
    } else {
      next.retries++;
      next.nextWakeAt += next.retries * 5_000;
    }
    if (step?.rejection || error || collision || approved) tx.create(ref(form.id).collection("leet_generation").doc(String(next.sequence)), {
      slot: slot.id, revision, stage: workflow.stage, approved: !!approved && !collision,
      reason: step?.rejection?.rule ?? (collision ? "mockEditorialReview" : error instanceof RoleContractError ? error.rule : error ? "workerFailure" : null),
      cleanupAt: ttl(),
    });
    tx.update(saved.ref, { sequence: next.sequence, lease: null, nextWakeAt: next.nextWakeAt, retries: next.retries,
      cursor: next.cursor, entries: next.entries, status: next.status, revisions: next.revisions, reserveUsed: next.reserveUsed });
    return next;
  });
  if (result) await dispatchMock(result);
}

function integrity<T>(snapshot: DocumentSnapshot, entry: Entry, field: "copy" | "key"): T {
  if (!snapshot.exists || digest(snapshot.get("entry")) !== digest(entry) ||
      digest(snapshot.get(field)) !== entry[field === "copy" ? "copyHash" : "keyHash"]) throw new LeetError(503, "mockIntegrity");
  return snapshot.get(field) as T;
}
async function checkPublication(tx: Transaction, form: Form) {
  const snapshots = await tx.getAll(...form.plan.flatMap(slot => [slotCopy(form.id, slot.id), slotKey(form.id, slot.id)]));
  let reason: string | null = null;
  try {
    if (form.entries.length !== mockPolicy.count) throw new Error("shortfall");
    for (const [i, entry] of form.entries.entries()) {
      if (entry.id !== form.plan[i].id || entry.revision !== (form.revisions[entry.id] ?? 0)) throw new Error("revision");
      integrity<PrintedUnit>(snapshots[2 * i], entry, "copy");
      integrity<Key>(snapshots[2 * i + 1], entry, "key");
    }
  } catch { reason = "mockShortfall"; }
  await relinquish(tx, form);
  finish(tx, form, { status: reason ? "withheld" : "ready", published: reason === null, reason, plan: [] });
}

export async function reconcileMocks(adapter?: Model) {
  if (!(adapter ? emulator() : workerConfigured())) return 0;
  const now = Date.now();
  const [jobs, expired, abandoned] = await Promise.all([
    forms.where("nextWakeAt", ">=", 0).where("nextWakeAt", "<=", now).limit(12).get(),
    forms.where("nextExpiry", ">=", 0).where("nextExpiry", "<=", now).limit(12).get(),
    forms.where("nextCleanup", ">=", 0).where("nextCleanup", "<=", now).limit(2).get(),
  ]);
  for (const job of jobs.docs) {
    if (adapter) await runMock({ jobId: job.id, sequence: job.get("sequence"), kind: "mock" }, adapter);
    else {
      const updated = await db.runTransaction(async tx => {
        const snap = await tx.get(job.ref);
        const form = snap.data() as Form | undefined;
        if (!form || !active(form.status) || form.sequence !== job.get("sequence") || form.nextWakeAt > Date.now()) return null;
        tx.update(job.ref, { sequence: form.sequence + 1, lease: null });
        return { ...form, sequence: form.sequence + 1 };
      });
      if (updated) await dispatchMock(updated);
    }
  }
  for (const snapshot of expired.docs) await currentAttempt(snapshot.id, snapshot.get("owner"));
  for (const snapshot of abandoned.docs) {
    for (const name of ["copies", "keys"]) await db.recursiveDelete(snapshot.ref.collection(name));
    await db.runTransaction(async tx => {
      const current = await tx.get(snapshot.ref);
      if (current.get("status") !== "deleted" && current.get("nextCleanup") === snapshot.get("nextCleanup")) {
        tx.update(snapshot.ref, { entries: [], nextCleanup: -1 });
      }
    });
  }
  return jobs.size + expired.size + abandoned.size;
}

function replay<T>(snapshot: DocumentSnapshot, expected: string) {
  if (!snapshot.exists) return undefined;
  if (snapshot.get("digest") !== expected) throw new LeetError(409, "operationConflict");
  return snapshot.get("value") as T;
}
export async function cancelMock(owner: string, id: string, operation: string) {
  return db.runTransaction(async tx => {
    const [snapshot, recorded] = await tx.getAll(ref(id), receipt(id, operation));
    const form = read(snapshot, owner), signature = digest(["cancel"]);
    const prior = replay<ReturnType<typeof status>>(recorded, signature);
    if (prior) return prior;
    if (!active(form.status) && form.status !== "cancelled") throw new LeetError(409, "mockClosed");
    await relinquish(tx, form);
    finish(tx, form, { status: "cancelled", plan: [] });
    const value = status({ ...form, status: "cancelled" });
    tx.create(recorded.ref, { digest: signature, value });
    return value;
  });
}
export async function listMocks(owner: string, limit: number, cursor?: string) {
  let query = owned(owner).orderBy("createdAt", "desc").orderBy("__name__", "desc");
  if (cursor) {
    const prior = await owned(owner).doc(cursor).get();
    if (!prior.exists) throw new LeetError(404, "missingMock");
    query = query.startAfter(prior.get("createdAt"), prior.ref);
  }
  const result = await query.limit(limit + 1).get();
  const ids = result.docs.slice(0, limit).map(doc => doc.id);
  const parents = ids.length ? await db.getAll(...ids.map(ref)) : [];
  return { results: parents.flatMap(doc => doc.exists && doc.get("status") !== "deleted" ? [status(read(doc, owner))] : []),
    cursor: result.size > limit ? ids.at(-1)! : null };
}

const attemptView = (form: Form, now: number) => ({ ...status(form), serverNow: now,
  slots: form.published ? form.entries.map(entry => entry.id) : [], startedAt: form.attempt?.startedAt ?? null,
  deadline: form.attempt?.deadline ?? null, lockedAt: form.attempt?.lockedAt ?? null,
  revision: form.attempt?.revision ?? 0, answers: form.attempt?.answers ?? {}, flags: form.attempt?.flags ?? {},
  counts: form.attempt?.counts ?? null });

async function lock(tx: Transaction, form: Form, now: number) {
  const attempt = form.attempt!;
  if (attempt.lockedAt !== null) return form;
  const keys = await tx.getAll(...form.entries.map(entry => slotKey(form.id, entry.id)));
  const counts: Counts = { correct: 0, incorrect: 0, omitted: 0 };
  for (const [i, entry] of form.entries.entries()) {
    const key = integrity<Key>(keys[i], entry, "key"), answer = attempt.answers[entry.id];
    if (answer === undefined) counts.omitted++;
    else if (answer === key.index) counts.correct++;
    else counts.incorrect++;
  }
  const updated = { ...attempt, lockedAt: Math.min(now, attempt.deadline), revision: attempt.revision + 1, counts };
  tx.update(ref(form.id), { attempt: updated, nextExpiry: -1 });
  return { ...form, attempt: updated, nextExpiry: -1 };
}
export async function currentAttempt(id: string, owner: string) {
  return db.runTransaction(async tx => {
    const form = read(await tx.get(ref(id)), owner), now = Date.now();
    return attemptView(form.attempt && form.attempt.lockedAt === null && now >= form.attempt.deadline ?
      await lock(tx, form, now) : form, now);
  });
}
type Mutation = { kind: "start" } | { kind: "submit"; revision: number } |
  { kind: "answer"; revision: number; slot: string; index: number | null } | { kind: "flag"; revision: number; slot: string; flagged: boolean };

export async function mutateMock(owner: string, id: string, operation: string, change: Mutation) {
  const result = await db.runTransaction(async tx => {
    const [parent, receiptSnap] = await tx.getAll(ref(id), receipt(id, operation));
    let form = read(parent, owner);
    if (!form.published || form.status !== "ready") throw new LeetError(409, "mockNotReady");
    const now = Date.now(), signature = digest(change);
    const previous = replay<ReturnType<typeof attemptView>>(receiptSnap, signature);
    if (form.attempt && form.attempt.lockedAt === null && now >= form.attempt.deadline) form = await lock(tx, form, now);
    const attempt = form.attempt;
    if (previous) return { view: change.kind === "answer" || change.kind === "flag" ? previous : attemptView(form, now) };
    if (change.kind === "start") {
      if (!attempt) {
        const started = { startedAt: now, deadline: now + mockPolicy.minutes * 60_000, revision: 0,
          answers: {}, flags: {}, lockedAt: null, counts: null };
        tx.update(parent.ref, { attempt: started, nextExpiry: started.deadline });
        form = { ...form, attempt: started };
      }
    } else {
      if (!attempt) return { error: "mockNotStarted" };
      if (attempt.lockedAt !== null) {
        if (change.kind !== "submit") return { error: "mockClosed" };
      } else if (change.revision !== attempt.revision) return { error: "revisionConflict" };
      else if (change.kind === "submit") form = await lock(tx, form, now);
      else {
        if (!form.entries.some(entry => entry.id === change.slot)) return { error: "missingSlot" };
        const answers = { ...attempt.answers }, flags = { ...attempt.flags };
        if (change.kind === "answer") {
          if (change.index === null) delete answers[change.slot];
          else answers[change.slot] = change.index;
        } else if (change.flagged) flags[change.slot] = true;
        else delete flags[change.slot];
        const changed = { ...attempt, revision: attempt.revision + 1, answers, flags };
        tx.update(parent.ref, { attempt: changed });
        form = { ...form, attempt: changed };
      }
    }
    const view = attemptView(form, now);
    tx.create(receiptSnap.ref, { digest: signature, value: { revision: view.revision } });
    return { view };
  });
  if (result.error) throw new LeetError(result.error === "missingSlot" ? 404 : 409, result.error);
  return result.view!;
}

export async function mockItem(owner: string, id: string, slot: string) {
  await currentAttempt(id, owner);
  return db.runTransaction(async tx => {
    const [parent, copy] = await tx.getAll(ref(id), slotCopy(id, slot));
    const form = read(parent, owner), entry = form.entries.find(row => row.id === slot);
    if (!form.published || !form.attempt) throw new LeetError(409, "mockNotStarted");
    if (!entry) throw new LeetError(404, "missingSlot");
    const printed = integrity<PrintedUnit>(copy, entry, "copy");
    if (form.attempt.lockedAt === null) return { copy: printed };
    const sealed = integrity<Key>(await tx.get(slotKey(id, slot)), entry, "key");
    return { copy: printed, explanation: { itemId: slot, index: sealed.index, reason: sealed.reason,
      evidence: sealed.evidence, judgments: sealed.judgments,
      choices: sealed.verdicts.map(({ index, reason, refs }) => ({ index, reason, refs })) } };
  }, { readOnly: true });
}

export async function mockReview(owner: string, id: string) {
  const view = await currentAttempt(id, owner);
  if (view.attempt !== "locked") throw new LeetError(409, "mockOpen");
  return view;
}
export async function deleteMock(owner: string, id: string, operation: string) {
  await db.runTransaction(async tx => {
    const snapshot = await tx.get(ref(id));
    const form = snapshot.data() as Form | undefined;
    if (!form || form.owner !== owner) throw new LeetError(404, "missingMock");
    if (form.status === "deleted") {
      if (snapshot.get("deletion") !== operation) throw new LeetError(409, "operationConflict");
      return;
    }
    await relinquish(tx, form);
    tx.delete(owned(owner).doc(id));
    tx.set(snapshot.ref, { id, owner, status: "deleted", deletion: operation, createdAt: form.createdAt,
      nextWakeAt: -1, nextExpiry: -1, nextCleanup: -1 });
  });
  for (const collection of await ref(id).listCollections()) await db.recursiveDelete(collection);
}
