import assert from "node:assert/strict";
import { after, test } from "node:test";
import { randomUUID } from "node:crypto";
import Fastify from "fastify";
import { scriptedModel } from "../../fixtures/leet-model.js";

if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error("Requires Firestore emulator");
process.env.FIRESTORE_PROJECT = `demo-leet-mock-${process.pid}`;
process.env.FIRESTORE_DATABASE_ID = "(default)";
process.env.LEET_SCRIPTED_EMULATOR = "true";
process.env.LEET_MOCK_ENABLED = "true";
delete process.env.LEET_LR_EXCEPTIONAL_ENABLED;

const { db } = await import("../../../src/firestore.js");
const { leetRoutes } = await import("../../../src/routes/leet.js");
const { runMock, reconcileMocks, crossClue, listMocks } = await import("../../../src/leet/mock-store.js");
const { RoleContractError } = await import("../../../src/leet/controller.js");
const app = Fastify();
await app.register(leetRoutes, { prefix: "/api/leet" });
after(async () => { await app.close(); await db.terminate(); });
const root = "/api/leet/mocks";
const call = (method: "GET" | "POST" | "PUT" | "DELETE", path: string, payload?: object) =>
  app.inject({ method, url: root + path, payload });
const get = (path: string) => call("GET", path);
const post = (path: string, payload?: object) => call("POST", path, payload);
const op = () => ({ operationId: randomUUID() });
async function make() {
  const assignment = { language: "ko", nonce: randomUUID() };
  const preview = await post("/resolve", assignment);
  assert.equal(preview.statusCode, 200, preview.body);
  const payload = { assignment, version: preview.json().version, ...op() };
  const created = await post("/jobs", payload);
  assert.equal(created.statusCode, 202, created.body);
  const duplicate = await post("/jobs", payload);
  assert.equal(duplicate.json().id, created.json().id);
  return { id: created.json().id as string, payload };
}

test("40 production-shaped units publish atomically and stay out of ordinary practice", async () => {
  const { id, payload } = await make();
  const path = "/" + id, parent = db.doc(`leet_mocks/${id}`);
  assert.equal((await post("/jobs", { ...payload, version: "0".repeat(64) })).statusCode, 409);
  assert.equal((await post(`${path}/start`, op())).statusCode, 409);
  assert.equal((await get(`${path}/items/s01`)).statusCode, 409);
  assert.equal((await listMocks("another-owner", 10)).results.length, 0);
  await runMock({ jobId: id, sequence: 0 }, scriptedModel);
  let interrupted = true;
  await Promise.all([
    runMock({ jobId: id, sequence: 1 }, async (role, input) => {
      if (interrupted) { interrupted = false; throw new RoleContractError(role, "schema"); }
      return scriptedModel(role, input);
    }),
    runMock({ jobId: id, sequence: 1 }, async role => { throw new RoleContractError(role, "schema"); }),
  ]);
  assert.equal((await parent.get()).get("reserveUsed"), 1);
  for (let i = 0; i < 120; i++) {
    const snap = await parent.get();
    if (snap.get("status") === "ready") break;
    assert.ok(["generating", "checking"].includes(snap.get("status")), JSON.stringify({
      status: snap.get("status"), reason: snap.get("reason"), cursor: snap.get("cursor"), revisions: snap.get("revisions"),
    }));
    await runMock({ jobId: id, sequence: snap.get("sequence") }, scriptedModel);
  }
  const ready = await parent.get();
  assert.equal(ready.get("status"), "ready");
  assert.equal(ready.get("entries").length, 40);
  assert.equal((await parent.collection("copies").get()).size, 40);
  assert.equal((await parent.collection("keys").get()).size, 40);
  const mocked = (await parent.collection("copies").doc("s01").get()).get("copy");
  assert.ok(crossClue(mocked, structuredClone(mocked)));
  for (const ordinary of [`jobs/${id}`, `jobs/${id}/draft`, `sessions/${id}`, `sessions/${id}/review`, `sessions/${id}/explanations/s01`]) {
    assert.equal((await app.inject(`/api/leet/${ordinary}`)).statusCode, 404);
  }
  assert.doesNotMatch((await app.inject("/api/leet/library")).body, new RegExp(id));
  assert.doesNotMatch((await app.inject("/api/leet/sessions")).body, new RegExp(id));
  assert.equal((await get(`${path}/items/s01`)).statusCode, 409);
  assert.equal((await get(`${path}/review`)).statusCode, 409);

  const starts = await Promise.all([post(`${path}/start`, op()), post(`${path}/start`, op())]);
  assert.equal(starts[0].json().deadline, starts[1].json().deadline);
  assert.equal(starts[0].json().deadline - starts[0].json().startedAt, 125 * 60_000);
  assert.equal(starts[0].headers["cache-control"], "private, no-store");
  const item = await get(`${path}/items/s01`);
  assert.deepEqual(Object.keys(item.json()), ["copy"]);
  assert.equal(item.json().copy.items[0].id, "s01");
  const key = (await parent.collection("keys").doc("s01").get()).get("key.index");
  const edit = { index: key, revision: 0, ...op() };
  assert.equal((await call("PUT", `${path}/answers/s01`, edit)).json().revision, 1);
  assert.equal((await call("PUT", `${path}/answers/s01`, edit)).json().revision, 1);
  assert.equal((await call("PUT", `${path}/answers/s01`, { ...edit, index: null })).statusCode, 409);
  assert.equal((await call("PUT", `${path}/flags/s02`, { flagged: true, revision: 1, ...op() })).json().revision, 2);
  assert.equal((await get(path)).json().flags.s02, true);
  await parent.update({ "attempt.deadline": Date.now() - 1, nextExpiry: Date.now() - 1 });
  const submission = { revision: 2, ...op() };
  const [submitted] = await Promise.all([post(`${path}/submit`, submission), reconcileMocks(scriptedModel)]);
  assert.deepEqual(submitted.json().counts, { correct: 1, incorrect: 0, omitted: 39 });
  assert.deepEqual((await post(`${path}/submit`, submission)).json().counts, submitted.json().counts);
  assert.equal((await call("PUT", `${path}/answers/s02`, { index: 1, revision: 3, ...op() })).statusCode, 409);
  for (const coll of ["leet_usage", "leet_workflows"]) await db.recursiveDelete(parent.collection(coll));
  assert.equal((await get(`${path}/items/s01`)).json().explanation.index, key);
  assert.deepEqual((await get(`${path}/review`)).json().counts, submitted.json().counts);
  const deletion = op();
  assert.equal((await call("DELETE", `${path}?operationId=${deletion.operationId}`)).statusCode, 204);
  assert.equal((await call("DELETE", `${path}?operationId=${deletion.operationId}`)).statusCode, 204);
  assert.equal((await get(path)).statusCode, 404);
  assert.deepEqual(await parent.listCollections(), []);
});

test("cancellation and aggregate budget fences block late work", async () => {
  const first = await make();
  await runMock({ jobId: first.id, sequence: 0 }, scriptedModel);
  assert.equal((await post(`/jobs/${first.id}/cancel`, op())).json().status, "cancelled");
  await runMock({ jobId: first.id, sequence: 1 }, async () => assert.fail("cancelled mock dispatched"));
  const second = await make();
  await runMock({ jobId: second.id, sequence: 0 }, scriptedModel);
  await db.doc(`leet_mocks/${second.id}`).update({ calls: 240 });
  await runMock({ jobId: second.id, sequence: 1 }, async () => assert.fail("budget exhausted before adapter"));
  assert.equal((await get(`/jobs/${second.id}`)).json().reason, "budgetExhausted");
});

test("reserve exhaustion withholds the form and makes abandoned shards eligible for cleanup", async () => {
  const { id } = await make();
  const parent = db.doc(`leet_mocks/${id}`);
  await runMock({ jobId: id, sequence: 0 }, scriptedModel);
  const reject = async (role: "engineer" | "solver") => { throw new RoleContractError(role, "schema"); };
  await runMock({ jobId: id, sequence: 1 }, reject);
  await runMock({ jobId: id, sequence: 2 }, reject);
  assert.equal((await parent.get()).get("status"), "withheld");
  assert.equal((await get(`/${id}/items/s01`)).statusCode, 409);
  await parent.collection("copies").doc("s01").set({ unreachable: true });
  await parent.update({ nextCleanup: Date.now() - 1 });
  await reconcileMocks(scriptedModel);
  assert.equal((await parent.collection("copies").get()).size, 0);
  assert.equal((await parent.get()).get("nextCleanup"), -1);
});
