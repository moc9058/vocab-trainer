import type { FastifyPluginAsync, FastifyRequest } from "fastify";
import { z } from "zod";
import { authenticatedUser } from "../mobile-auth.js";
import { hash } from "../leet/catalog.js";
import { choice, id, operation } from "../leet/contracts.js";
import { emulator } from "../leet/dispatch.js";
import { cancelMock, createMock, currentAttempt, deleteMock, listMocks, mockEnabled, mockItem, mockJob, mockReview,
  mutateMock, previewMock } from "../leet/mock-store.js";
import { mockRequest } from "../leet/mock-plan.js";
import { LeetError } from "../leet/store.js";

const params = z.strictObject({ id });
const itemParams = params.extend({ slot: z.string().regex(/^s(?:0[1-9]|[1-3][0-9]|40)$/) });
const op = z.strictObject({ operationId: operation });
const mutation = op.extend({ revision: z.number().int().nonnegative() });
const job = op.extend({ assignment: mockRequest, version: z.string().regex(/^[a-f0-9]{64}$/) });
const page = z.strictObject({ limit: z.coerce.number().int().min(1).max(30).default(10), cursor: id.optional() });

async function owner(request: FastifyRequest) {
  const user = await authenticatedUser(request);
  if (user) return hash(user.email.trim().toLowerCase());
  if (emulator() && process.env.LEET_SCRIPTED_EMULATOR === "true") return "scripted-local";
  throw new LeetError(401, "signInRequired");
}
export const leetMockRoutes: FastifyPluginAsync = async app => {
  app.addHook("onRequest", async (_request, reply) => { reply.header("Cache-Control", "private, no-store"); });
  app.setErrorHandler<{ statusCode?: number }>((error, _request, reply) => {
    if (error instanceof LeetError) return reply.code(error.status).send({ code: error.code });
    if (error instanceof z.ZodError || error.statusCode && error.statusCode < 500) return reply.code(400).send({ code: "invalidRequest" });
    return reply.code(503).send({ code: "tryAgain" });
  });
  app.get("/availability", async request => { const account = await owner(request); return { enabled: mockEnabled(), saved: (await listMocks(account, 1)).results.length > 0 }; });
  app.post("/resolve", { bodyLimit: 2048 }, async request => { await owner(request); return previewMock(mockRequest.parse(request.body)); });
  app.post("/jobs", { bodyLimit: 2048 }, async (request, reply) => {
    const { assignment, version, operationId } = job.parse(request.body);
    return reply.code(202).send(await createMock(await owner(request), assignment, version, operationId));
  });
  app.get("/jobs/:id", async request => mockJob(await owner(request), params.parse(request.params).id));
  app.post("/jobs/:id/cancel", async request => cancelMock(await owner(request), params.parse(request.params).id, op.parse(request.body).operationId));
  app.get("/", async request => {
    const { limit, cursor } = page.parse(request.query);
    return listMocks(await owner(request), limit, cursor);
  });
  app.get("/:id", async request => currentAttempt(params.parse(request.params).id, await owner(request)));
  app.post("/:id/start", async request => mutateMock(await owner(request), params.parse(request.params).id,
    op.parse(request.body).operationId, { kind: "start" }));
  app.get("/:id/items/:slot", async request => {
    const { id, slot } = itemParams.parse(request.params);
    return mockItem(await owner(request), id, slot);
  });
  app.put("/:id/answers/:slot", async request => {
    const { id, slot } = itemParams.parse(request.params);
    const { operationId, revision, index } = mutation.extend({ index: choice.nullable() }).parse(request.body);
    const result = await mutateMock(await owner(request), id, operationId, { kind: "answer", index, revision, slot });
    return { revision: result.revision };
  });
  app.put("/:id/flags/:slot", async request => {
    const { id, slot } = itemParams.parse(request.params);
    const { operationId, revision, flagged } = mutation.extend({ flagged: z.boolean() }).parse(request.body);
    const result = await mutateMock(await owner(request), id, operationId, { kind: "flag", flagged, revision, slot });
    return { revision: result.revision };
  });
  app.post("/:id/submit", async request => {
    const { operationId, revision } = mutation.parse(request.body);
    return mutateMock(await owner(request), params.parse(request.params).id, operationId, { kind: "submit", revision });
  });
  app.get("/:id/review", async request => mockReview(await owner(request), params.parse(request.params).id));
  app.delete("/:id", async (request, reply) => {
    await deleteMock(await owner(request), params.parse(request.params).id, op.parse(request.query).operationId);
    return reply.code(204).send();
  });
};
