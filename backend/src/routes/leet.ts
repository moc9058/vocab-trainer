import { leetMockRoutes } from "./leet-mocks.js";
import { reconcileMocks, runMock } from "../leet/mock-store.js";
import type { FastifyPluginAsync, FastifyReply } from "fastify";
import { z } from "zod";
import { generationRequest, options, Unresolvable } from "../leet/catalog.js";
import { choice, id, operation } from "../leet/contracts.js";
import { configured, emulator, verifyWorker, visible } from "../leet/dispatch.js";
import { cancelJob, createJob, deleteSession, explanation, history, library, LeetError, mutate, preview, readDraft, readJob, readSession, reconcile, review, runTask } from "../leet/store.js";

const version = z.string().regex(/^[0-9a-f]{64}$/);
const revision = z.number().int().nonnegative();
const jobRequest = z.strictObject({ assignment: generationRequest, version, operationId: operation });
const mutation = z.strictObject({ revision, operationId: operation });
const edit = mutation.extend({ index: choice.nullable() });
const scripted = () => emulator() && process.env.LEET_SCRIPTED_EMULATOR === "true";
const parseId = (params: unknown) => z.object({ id }).parse(params).id;
function guarded(work: () => Promise<unknown>, reply: FastifyReply) {
  return work().catch((err: unknown) => {
    if (err instanceof LeetError) return reply.code(err.status).send({ code: err.code });
    if (err instanceof Unresolvable) return reply.code(422).send({ code: err.message });
    if (err instanceof z.ZodError) return reply.code(400).send({ code: "invalidRequest" });
    return reply.code(503).send({ code: "tryAgain" });
  });
}
export const leetRoutes: FastifyPluginAsync = async app => {
  await app.register(leetMockRoutes, { prefix: "/mocks" });
  app.setErrorHandler<{ statusCode?: number }>((error, _request, reply) =>
    reply.code(error.statusCode && error.statusCode < 500 ? error.statusCode : 503).send({ code: "invalidRequest" }));
  app.get("/options", async () => options(visible() || scripted(), configured() || scripted()));
  app.post("/resolve", { bodyLimit: 4096 }, (req, reply) => guarded(async () =>
    (await preview(generationRequest.parse(req.body))).view, reply));
  app.post("/jobs", { bodyLimit: 4096 }, (req, reply) => guarded(async () => {
    const { assignment, version, operationId } = jobRequest.parse(req.body);
    const job = await createJob(assignment, version, operationId, scripted());
    const statusUrl = `/api/leet/jobs/${job.id}`;
    return reply.header("Location", statusUrl).code(202).send({ ...job, statusUrl });
  }, reply));
  app.get("/jobs/:id", (req, reply) => guarded(async () => readJob(parseId(req.params)), reply));
  app.get("/jobs/:id/draft", (req, reply) => guarded(async () => {
    reply.header("Cache-Control", "private, no-store");
    return readDraft(parseId(req.params));
  }, reply));
  app.post("/jobs/:id/cancel", (req, reply) => guarded(async () => cancelJob(parseId(req.params)), reply));
  const page = z.strictObject({ limit: z.coerce.number().int().min(1).max(30).default(10), cursor: id.optional() });
  app.get("/sessions", (req, reply) => guarded(async () => {
    const { limit, cursor } = page.parse(req.query);
    return history(limit, cursor);
  }, reply));
  app.get("/library", (req, reply) => guarded(async () => {
    const { limit, cursor } = page.parse(req.query);
    return library(limit, cursor);
  }, reply));
  app.get("/sessions/:id", (req, reply) => guarded(async () => readSession(parseId(req.params)), reply));
  app.delete("/sessions/:id", (req, reply) => guarded(async () => {
    await deleteSession(parseId(req.params));
    return reply.code(204).send();
  }, reply));
  const itemParams = z.strictObject({ id, itemId: id });
  app.get("/sessions/:id/explanations/:itemId", (req, reply) => guarded(async () => {
    const params = itemParams.parse(req.params);
    reply.header("Cache-Control", "private, no-store");
    return explanation(params.id, params.itemId);
  }, reply));
  app.put("/sessions/:id/answers/:itemId", { bodyLimit: 1024 }, (req, reply) => guarded(async () => {
    const params = itemParams.parse(req.params);
    const { revision, operationId, index } = edit.parse(req.body);
    const saved = await mutate(params.id, revision, operationId, { itemId: params.itemId, index });
    return { revision: saved.revision };
  }, reply));
  app.post("/sessions/:id/submit", { bodyLimit: 1024 }, (req, reply) => guarded(async () => {
    const { revision, operationId } = mutation.parse(req.body);
    return mutate(parseId(req.params), revision, operationId);
  }, reply));
  app.get("/sessions/:id/review", (req, reply) => guarded(async () => review(parseId(req.params)), reply));
};
export const leetWorkerRoutes: FastifyPluginAsync = async app => {
  app.addHook("onRequest", async (req, reply) => {
    if (!await verifyWorker(req)) return reply.code(401).send({ code: "unauthorized" });
  });
  app.post("/run", { bodyLimit: 1024 }, (req, reply) => guarded(async () => {
    const task = z.strictObject({ jobId: id, sequence: revision, kind: z.literal("mock").optional() }).parse(req.body);
    if (task.kind === "mock") await runMock(task);
    else await runTask(task);
    return { ok: true };
  }, reply));
  app.post("/reconcile", (_req, reply) => guarded(async () => ({ checked: (await reconcile()) + (await reconcileMocks()) }), reply));
};
