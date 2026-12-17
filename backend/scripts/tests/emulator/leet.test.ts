import assert from "node:assert/strict";
import { after, test } from "node:test";
import { randomUUID } from "node:crypto";
import Fastify from "fastify";
import { FieldValue } from "@google-cloud/firestore";
import type { Result } from "../../../src/leet/contracts.js";
import { scriptedModel } from "../../fixtures/leet-model.js";

if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error("Requires Firestore emulator");
process.env.FIRESTORE_PROJECT = `demo-leet-${Date.now()}`;
process.env.FIRESTORE_DATABASE_ID = "(default)";
process.env.LEET_SCRIPTED_EMULATOR = "true";
const { db } = await import("../../../src/firestore.js");
const { leetRoutes, leetWorkerRoutes } = await import("../../../src/routes/leet.js");
const store = await import("../../../src/leet/store.js");
const app = Fastify();
await app.register(leetRoutes, { prefix: "/api/leet" });
await app.register(leetWorkerRoutes, { prefix: "/internal/leet" });
after(async () => { await app.close(); await db.terminate(); });

const assignment = { category: "LR", language: "en", skill: "dialogue" };
const url = (path: string) => `/api/leet/${path}`;
async function post(path: string, payload = {}) {
  return app.inject({ method: "POST", url: url(path), payload });
}
async function make(extra = {}) {
  const input = { ...assignment, ...extra };
  const response = await post("resolve", input);
  assert.equal(response.statusCode, 200, response.body);
  const body = { assignment: input, version: response.json().version, operationId: randomUUID() };
  const created = await post("jobs", body);
  assert.equal(created.statusCode, 202, created.body);
  return { job: created.json(), body };
}
async function finish(id: string) {
  for (let i = 0; i < 12; i++) {
    const current = await store.readJob(id);
    if (current.status === "ready") return;
    await store.reconcile(scriptedModel);
  }
  assert.fail(JSON.stringify(await store.readJob(id)));
}
function privateFields(value: string) {
  assert.doesNotMatch(value, /"evidence"|"verdicts"|"difficulty"|"support"|"anchors"|"keyHash"|"expected"|"workflow"/);
}

test("duplicate acceptance, immutable release and unscored per-question explanation", async () => {
  const { job, body } = await make();
  const duplicate = await post("jobs", body);
  assert.equal(duplicate.json().id, job.id);
  const changed = await post("jobs", { ...body, assignment: { ...body.assignment, topic: "changed" } });
  assert.equal(changed.statusCode, 409);
  const jobs = await app.inject(url("sessions"));
  privateFields(jobs.body);
  assert.ok(jobs.json().results.some((r: { id: string }) => r.id === job.id));

  await Promise.all([store.runTask({ jobId: job.id, sequence: 0 }, scriptedModel),
    store.runTask({ jobId: job.id, sequence: 0 }, scriptedModel)]);
  assert.equal((await db.collection("leet_usage").where("jobId", "==", job.id).get()).size, 1);
  await finish(job.id);
  const status = await app.inject(url(`jobs/${job.id}`));
  privateFields(status.body);
  assert.equal((await app.inject(url(`jobs/${job.id}/draft`))).statusCode, 404);
  const path = `sessions/${job.id}`;
  assert.equal((await app.inject(url(`${path}/review`))).statusCode, 404);
  const session = await app.inject(url(path));
  assert.equal(session.statusCode, 200);
  privateFields(session.body);
  assert.equal(session.json().copy.format, "LEET");
  assert.equal(session.json().copy.items[0].choices[0].label, "①");
  const itemId = session.json().copy.items[0].id;
  const revealed = await app.inject(url(`${path}/explanations/${itemId}`));
  assert.equal(revealed.statusCode, 200, revealed.body);
  assert.deepEqual(Object.keys(revealed.json()).sort(), ["choices", "evidence", "index", "itemId", "judgments", "reason"]);
  assert.equal(revealed.json().itemId, itemId);
  assert.equal(revealed.json().index, 2);
  assert.match(revealed.json().reason, /noon/);
  assert.equal(revealed.headers["cache-control"], "private, no-store");
  assert.equal((await app.inject(url(`${path}/explanations/not-in-session`))).statusCode, 404);
  assert.deepEqual((await app.inject(url(path))).json(), session.json());

  const edit = { revision: 0, operationId: randomUUID(), index: 2 };
  const put = (payload: object) => app.inject({ method: "PUT", url: url(`${path}/answers/${itemId}`), payload });
  assert.deepEqual((await put(edit)).json(), { revision: 1 });
  assert.deepEqual((await put(edit)).json(), { revision: 1 });
  assert.equal((await put({ ...edit, operationId: randomUUID() })).statusCode, 409);
  const submit = { revision: 1, operationId: randomUUID() };
  const submitted = await post(`${path}/submit`, submit);
  assert.equal(submitted.statusCode, 200, submitted.body);
  assert.deepEqual(submitted.json().counts, { correct: 1, incorrect: 0, omitted: 0 });
  assert.deepEqual((await post(`${path}/submit`, submit)).json(), submitted.json());
  const review = await app.inject(url(`${path}/review`));
  assert.equal(review.json().items[0].index, 2);
});

test("older student-copy attempts can reveal an explanation", async () => {
  const { job } = await make();
  await db.doc(`leet_jobs/${job.id}`).update({ "assignment.output": "student_only" });
  await finish(job.id);
  const path = `sessions/${job.id}`;
  const itemId = (await app.inject(url(path))).json().copy.items[0].id;
  const response = await app.inject(url(`${path}/explanations/${itemId}`));
  assert.equal(response.statusCode, 200, response.body);
  assert.equal(response.json().index, 2);
  const result = await post(`${path}/submit`, { revision: 0, operationId: randomUUID() });
  assert.equal(result.json().counts, null);
  assert.equal(result.json().reviewAvailable, false);
  assert.equal((await app.inject(url(`${path}/review`))).statusCode, 404);
});

test("lease expiry fences a late worker, cancellation makes release impossible, and spend caps withhold", async () => {
  const { job } = await make();
  const doc = db.doc(`leet_jobs/${job.id}`);
  let release!: () => void, called!: () => void;
  const arrived = new Promise<void>(resolve => { called = resolve; });
  const blocked = new Promise<void>(resolve => { release = resolve; });
  const task = store.runTask({ jobId: job.id, sequence: 0 }, async (role, input) => {
    called();
    await blocked;
    return scriptedModel(role, input);
  });
  await arrived;
  await doc.update({ nextWakeAt: Date.now() - 5 });
  await store.reconcile(scriptedModel);
  assert.equal((await doc.get()).get("sequence"), 1);
  release();
  await task;
  assert.equal((await doc.get()).get("sequence"), 1);
  await post(`jobs/${job.id}/cancel`);
  await store.reconcile(scriptedModel);
  assert.equal((await store.readJob(job.id)).status, "cancelled");
  assert.equal((await app.inject(url(`sessions/${job.id}`))).statusCode, 404);

  const capped = await make();
  await db.doc(`leet_jobs/${capped.job.id}`).update({ calls: 200 });
  await store.reconcile(scriptedModel);
  assert.equal((await store.readJob(capped.job.id)).reason, "budgetExhausted");
});

test("library pages individual saved questions and historical reported costs survive receipt cleanup", async () => {
  const { job } = await make();
  await finish(job.id);
  const read = await app.inject(url(`sessions/${job.id}`));
  assert.deepEqual(read.json().cost, { usd: 0, complete: true });
  const firstItem = read.json().copy.items[0];
  const receipts = await db.collection("leet_usage").where("jobId", "==", job.id).get();
  assert.ok(receipts.size > 0);
  const prior = db.doc(`leet_jobs/${job.id}`);
  await db.runTransaction(async tx => {
    tx.update(prior, { cost: FieldValue.delete(), rates: FieldValue.delete(), models: { solver: "gpt-6.3-astra" } });
    tx.update(receipts.docs[0].ref, { state: "reported", model: "gpt-6.3-astra", inputTokens: 1_000, outputTokens: 500, costNanoUsd: FieldValue.delete() });
  });
  const archive = await app.inject(url("library?limit=1"));
  assert.equal(archive.statusCode, 200, archive.body);
  const page = archive.json();
  assert.equal(page.results[0].id, job.id);
  assert.deepEqual(page.results[0].questions, [{ id: firstItem.id, number: firstItem.number, stem: firstItem.stem }]);
  assert.deepEqual(page.results[0].cost, { usd: 0.028, complete: true });
  privateFields(archive.body);
  const next = await app.inject(url(`library?limit=1&cursor=${page.cursor}`));
  assert.equal(next.statusCode, 200);
  assert.notEqual(next.json().results[0].id, job.id);
  const latest = (await app.inject(url("sessions?limit=1"))).json().latest;
  assert.deepEqual(latest, { sessionId: job.id, itemId: firstItem.id });
  await Promise.all(receipts.docs.map(receipt => receipt.ref.delete()));
  const original = await app.inject(url(`jobs/${job.id}`));
  assert.deepEqual(original.json().cost, { usd: 0.028, complete: true });
});

test("a withheld job exposes a readable draft without releasing a question key", async () => {
  const { job } = await make();
  const path = `jobs/${job.id}/draft`;
  assert.equal((await app.inject(url(path))).statusCode, 404);
  for (let i = 0; i < 15 && (await store.readJob(job.id)).status !== "withheld"; i++) {
    await store.reconcile(async (role, input) => {
      const output = await scriptedModel(role, input);
      if (role === "solver") {
        const solver = output as Result<"solver">;
        solver.defect = "item";
        solver.feedback = "Clarify what the question is asking.";
      }
      return output;
    });
  }
  assert.equal((await store.readJob(job.id)).status, "withheld");
  const snapshot = await app.inject(url(path));
  assert.equal(snapshot.statusCode, 200);
  assert.ok(snapshot.json().copy.items[0].stem);
  assert.match(snapshot.json().copy.passages[0].blocks[0].text, /courier/);
  assert.equal(snapshot.json().copy.items[0].choices.length, 5);
  privateFields(snapshot.body);
  assert.equal((await app.inject(url(`sessions/${job.id}`))).statusCode, 404);
  await db.doc(`leet_drafts/${job.id}`).delete();
  assert.deepEqual((await app.inject(url(path))).json(), snapshot.json());
});

test("a source validation failure preserves the stimulus when no question was produced", async () => {
  const { job } = await make();
  for (let i = 0; i < 6 && (await store.readJob(job.id)).status !== "withheld"; i++) {
    await store.reconcile(async (role, input) => {
      assert.equal(role, "engineer");
      const output = await scriptedModel(role, input) as Result<"engineer">;
      output.items = [];
      output.passages![0].blocks.push(structuredClone(output.passages![0].blocks[0]));
      return output;
    });
  }
  assert.equal((await store.readJob(job.id)).reason, "sourceValidation");
  const result = await app.inject(url(`jobs/${job.id}/draft`));
  assert.equal(result.statusCode, 200);
  assert.deepEqual(result.json().copy.items, []);
  assert.match(result.json().copy.passages[0].blocks[0].text, /courier/);
  privateFields(result.body);
});

test("solver contract failure preserves the draft, usage and private role diagnostic", async () => {
  const { job } = await make();
  await store.reconcile(scriptedModel);
  await store.reconcile(async () => ({ index: 2 }));
  const status = await store.readJob(job.id);
  assert.equal(status.reason, "invalidModelOutput");
  assert.deepEqual(status.cost, { usd: 0, complete: true });
  const trace = (await db.doc(`leet_generation/${job.id}-2`).get()).get("failure");
  assert.deepEqual(trace, { role: "solver", rule: "schema" });
  const draft = await app.inject(url(`jobs/${job.id}/draft`));
  assert.ok(draft.json().copy.items.length);
  privateFields(draft.body);
  assert.equal((await app.inject(url(`sessions/${job.id}`))).statusCode, 404);
});

test("losing the pinned version after writing preserves the draft without another call", async () => {
  const { job } = await make();
  await store.reconcile(scriptedModel);
  await db.doc(`leet_jobs/${job.id}`).update({ pin: "old-version" });
  await store.reconcile(async () => assert.fail("Wrong-version checkpoint ran a model"));
  assert.equal((await store.readJob(job.id)).reason, "versionUnavailable");
  assert.ok((await store.readDraft(job.id)).copy?.items.length);
  assert.equal((await db.collection("leet_usage").where("jobId", "==", job.id).get()).size, 1);
});

test("a reopened worker keeps repair counters and verified siblings, with a fenced replay", async () => {
  const { job } = await make({ category: "RC", skill: "detail", language: "ko" });
  const task = async (sequence: number, dispute: boolean = false) => store.runTask({ jobId: job.id, sequence }, async (role, input) => {
    const result = await scriptedModel(role, input);
    if (dispute && role === "solver") {
      (result as Result<"solver">).defect = "item";
      (result as Result<"solver">).feedback = "Clarify the scope of this question.";
    }
    return result;
  });
  for (let i = 0; i < 4; i++) await task(i, i === 3);
  assert.equal((await store.readJob(job.id)).completed, 2);
  const checkpoint = db.doc(`leet_workflows/${job.id}`);
  assert.equal((await checkpoint.get()).get("workflow.itemRewrites"), 1);
  await Promise.all([task(4), task(4)]);
  await task(5);
  assert.equal((await store.readJob(job.id)).status, "ready");
  await task(5);
  assert.equal((await db.collection("leet_usage").where("jobId", "==", job.id).get()).size, 6);
  assert.equal((await checkpoint.get()).get("workflow.itemRewrites"), 1);
  assert.equal((await app.inject(url(`jobs/${job.id}/draft`))).statusCode, 404);
});

test("deleting a saved quiz removes it from history, library, and latest without breaking page cursors", async () => {
  const { job } = await make();
  await finish(job.id);
  const sessionPath = `sessions/${job.id}`;
  const item = (await store.readSession(job.id)).copy.items[0];
  const edit = { revision: 0, operationId: randomUUID(), index: 2 };
  const save = () => app.inject({ method: "PUT", url: url(`${sessionPath}/answers/${item.id}`), payload: edit });
  assert.equal((await save()).statusCode, 200);
  const history = (await app.inject(url("sessions?limit=1"))).json();
  const library = (await app.inject(url("library?limit=1"))).json();
  assert.equal(history.latest.sessionId, job.id);
  assert.equal(library.results[0].id, job.id);
  for (let i = 0; i < 2; i++) {
    assert.equal((await app.inject({ method: "DELETE", url: url(sessionPath) })).statusCode, 204);
  }
  assert.equal((await app.inject(url(sessionPath))).statusCode, 404);
  assert.equal((await app.inject(url(`${sessionPath}/explanations/${item.id}`))).statusCode, 404);
  assert.equal((await save()).statusCode, 404);
  assert.equal((await db.doc(`leet_attempts/${job.id}`).get()).exists, false);
  assert.equal((await db.doc(`leet_keys/${job.id}`).get()).exists, false);
  assert.notEqual((await store.history(1)).latest?.sessionId, job.id);
  assert.equal((await app.inject(url(`sessions?cursor=${history.cursor}`))).statusCode, 200);
  assert.equal((await app.inject(url(`library?cursor=${library.cursor}`))).statusCode, 200);
});

test("gated LR design replaces stale previews and survives gate rollback after acceptance", async () => {
  process.env.LEET_LR_DESIGN_ENABLED = "true";
  try {
    let input: { category: "LR"; language: "en"; skill: string; topic: string } | undefined;
    for (let i = 0; i < 12; i++) {
      const candidate = { category: "LR", language: "en", skill: "dialogue", topic: `Print studio admissions ${i}` } as const;
      if ((await store.preview(candidate)).a.lrDesign?.response === "standard_three") {
        input = candidate;
        break;
      }
    }
    assert.ok(input);
    delete process.env.LEET_LR_DESIGN_ENABLED;
    const baseline = await post("resolve", input);
    assert.equal(baseline.statusCode, 200, baseline.body);
    process.env.LEET_LR_DESIGN_ENABLED = "true";
    const preview = await post("resolve", input);
    assert.equal(preview.statusCode, 200, preview.body);
    assert.notEqual(preview.json().version, baseline.json().version);
    const privatePattern = /"lrDesign"|"templateId"|"sourceQuestion"|"contrast"|"judgments"|"closestMisconception"/;
    assert.doesNotMatch(preview.body, privatePattern);
    const stale = await post("jobs", { assignment: input, version: baseline.json().version, operationId: randomUUID() });
    assert.equal(stale.statusCode, 409, stale.body);
    const created = await post("jobs", { assignment: input, version: preview.json().version, operationId: randomUUID() });
    assert.equal(created.statusCode, 202, created.body);
    assert.doesNotMatch(created.body, privatePattern);
    const id = created.json().id;
    const job = db.doc(`leet_jobs/${id}`);
    const saved = await job.get();
    assert.equal(saved.get("assignment.lrDesign.operation"), "view_comparison");
    assert.equal(saved.get("assignment.lrDesign.response"), "standard_three");

    await store.runTask({ jobId: id, sequence: 0 }, scriptedModel);
    assert.equal((await job.get()).get("sequence"), 1);
    assert.ok((await db.doc(`leet_workflows/${id}`).get()).get("workflow.contrast.closestMisconception"));
    delete process.env.LEET_LR_DESIGN_ENABLED;
    await finish(id);
    assert.equal((await db.collection("leet_usage").where("jobId", "==", id).get()).size, 2);
    const session = await app.inject(url(`sessions/${id}`));
    assert.equal(session.statusCode, 200, session.body);
    assert.doesNotMatch(session.body, privatePattern);
    const [item] = session.json().copy.items;
    assert.equal(item.choices.length, 5);
    assert.ok(item.choices.every((choice: { text: string }) => choice.text));
    const result = await app.inject(url(`sessions/${id}/explanations/${item.id}`));
    assert.equal(result.statusCode, 200, result.body);
    assert.equal(item.choices[result.json().index - 1].text, "ㄱ, ㄷ");
    assert.ok([3, 4].includes(result.json().index));
    assert.doesNotMatch(result.body, /"lrDesign"|"contrast"|"closestMisconception"/);
  } finally {
    delete process.env.LEET_LR_DESIGN_ENABLED;
  }
});

test("verified LR publishes solver reasons while its proof and diagnostics remain in the expiring audit", async () => {
  process.env.LEET_LR_DESIGN_ENABLED = "true";
  const input = { category: "LR", skill: "dialogue", language: "ko", topic: "Shared print studio" };
  const phase1 = await post("resolve", input);
  assert.equal(phase1.statusCode, 200);
  process.env.LEET_LR_VERIFIER_ENABLED = "true";
  try {
    const phase2 = await post("resolve", input);
    assert.equal(phase2.statusCode, 200);
    assert.notEqual(phase1.json().version, phase2.json().version);
    const privateFields = /"lrProof"|"proof"|"verification"|"diagnostics"|closestMisconception/;
    assert.doesNotMatch(phase2.body, privateFields);
    const stale = await post("jobs", { assignment: input, version: phase1.json().version, operationId: randomUUID() });
    assert.equal(stale.statusCode, 409);
    const accepted = await post("jobs", { assignment: input, version: phase2.json().version, operationId: randomUUID() });
    assert.equal(accepted.statusCode, 202, accepted.body);
    const job = accepted.json();
    assert.doesNotMatch(accepted.body, privateFields);
    await store.runTask({ jobId: job.id, sequence: 0 }, scriptedModel);
    const workflow = await db.doc(`leet_workflows/${job.id}`).get();
    assert.equal(workflow.get("workflow.verification.method"), "viewpoints");
    assert.ok(workflow.get("workflow.diagnostics").length);
    delete process.env.LEET_LR_VERIFIER_ENABLED;
    await finish(job.id);
    const path = `sessions/${job.id}`;
    const student = await app.inject(url(path));
    assert.equal(student.statusCode, 200, student.body);
    assert.doesNotMatch(student.body, privateFields);
    const [item] = student.json().copy.items;
    const answer = await app.inject(url(`${path}/explanations/${item.id}`));
    assert.equal(answer.statusCode, 200, answer.body);
    assert.deepEqual(Object.keys(answer.json()).sort(), ["choices", "evidence", "index", "itemId", "judgments", "reason"]);
    assert.doesNotMatch(answer.body, privateFields);
    assert.ok(answer.json().evidence.length);
    const receipts = await db.collection("leet_usage").where("jobId", "==", job.id).get();
    assert.equal(receipts.size, 2);
  } finally {
    delete process.env.LEET_LR_DESIGN_ENABLED;
    delete process.env.LEET_LR_VERIFIER_ENABLED;
  }
});
