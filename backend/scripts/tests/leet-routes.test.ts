import assert from "node:assert/strict";
import { test } from "node:test";
import Fastify from "fastify";
import { randomUUID } from "node:crypto";
import { leetRoutes, leetWorkerRoutes } from "../../src/routes/leet.js";

test("disabled jobs and rejected OIDC requests do not reach Firestore", async () => {
  const app = Fastify();
  await app.register(leetRoutes, { prefix: "/api/leet" });
  await app.register(leetWorkerRoutes, { prefix: "/internal/leet" });
  const options = await app.inject("/api/leet/options");
  assert.equal(options.json().available, false);
  assert.deepEqual(options.json().formats, ["LEET"]);
  assert.deepEqual(options.json().profiles, []);
  for (const settings of [{ format: "LSAT" }, { profile: "LEET_2026_T" }, { set: 1 }, { difficulty: "mixed" }, { output: "student_only" }, { lrProof: { method: "finite" } }, { proof: "private" }]) {
    const resolve = await app.inject({ method: "POST", url: "/api/leet/resolve", payload: settings });
    assert.equal(resolve.statusCode, 400);
    const create = await app.inject({ method: "POST", url: "/api/leet/jobs",
      payload: { assignment: settings, version: "a".repeat(64), operationId: randomUUID() } });
    assert.equal(create.statusCode, 400);
  }
  const disabled = await app.inject({ method: "POST", url: "/api/leet/jobs",
    payload: { assignment: { language: "en" }, version: "a".repeat(64), operationId: randomUUID() } });
  assert.equal(disabled.statusCode, 503);
  assert.equal(disabled.json().code, "generationDisabled");
  for (const route of ["run", "reconcile"]) {
    const result = await app.inject({ method: "POST", url: `/internal/leet/${route}`,
      headers: { authorization: "Bearer invalid" }, payload: { jobId: "example", sequence: 0 } });
    assert.equal(result.statusCode, 401);
  }
  const bad = await app.inject({ method: "POST", url: "/api/leet/resolve", payload: { key: "must not escape" } });
  assert.deepEqual(bad.json(), { code: "invalidRequest" });
  await app.close();
});
