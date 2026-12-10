import { createHash, randomUUID } from "node:crypto";
import type { FastifyPluginAsync } from "fastify";
import { z, type ZodType } from "zod";
import { db, invalidateWordFiltersCache } from "../firestore.js";
import { englishCreate, englishId, englishPatch, englishVersion } from "../services/english-vocabulary-contract.js";
import {
  commitEnglishMutation, EnglishVocabularyError, englishRelease, getEnglishWord, listEnglishWords, prepareEnglishCreate,
} from "../services/english-vocabulary.js";

const operationId = z.string().uuid();
const create = z.strictObject({ operationId, entry: englishCreate });
const patch = z.strictObject({ operationId, expectedVersion: englishVersion, patch: englishPatch });
const remove = z.strictObject({ operationId, expectedVersion: englishVersion });
const item = z.strictObject({ id: englishId });
const list = z.strictObject({ query: z.string().max(500).default(""), after: englishId.optional(),
  limit: z.string().regex(/^\d{1,2}$/).transform(Number).pipe(z.number().min(1).max(50)).optional() });

function parse<T>(schema: ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new EnglishVocabularyError("VALIDATION_ERROR");
  return result.data;
}

function stringify(value: unknown): string {
  return JSON.stringify(value, (_, entry) => entry && typeof entry === "object" && !Array.isArray(entry)
    ? Object.fromEntries(Object.entries(entry).sort(([a], [b]) => a.localeCompare(b))) : entry);
}

const englishVocabularyRoutes: FastifyPluginAsync = async fastify => {
  fastify.setErrorHandler((error, request, reply) => {
    if (!(error instanceof EnglishVocabularyError)) {
      const status = (error as { statusCode?: number }).statusCode;
      if (status && status < 500) return reply.code(status).send({ code: "VALIDATION_ERROR" });
      request.log.error({ err: error }, "English vocabulary request failed");
      return reply.code(503).send({ code: "TEMPORARILY_UNAVAILABLE", retryable: true });
    }
    const status = error.code === "NOT_FOUND" ? 404 : error.retryable ? 503 :
      ["DUPLICATE_ITEM", "VERSION_CONFLICT", "IDEMPOTENCY_CONFLICT", "ID_CONFLICT", "ENGLISH_CLIENT_UPGRADE"].includes(error.code) ? 409 : 400;
    return reply.code(status).send({ code: error.code, retryable: error.retryable, ...(error.itemId ? { itemId: error.itemId } : {}) });
  });
  fastify.get("/availability", async () => ({ ready: (await englishRelease(db).get()).data()?.ready === true }));
  fastify.get("/", async request => {
    const { limit = 20, ...input } = parse(list, request.query);
    return listEnglishWords(db, { ...input, limit });
  });
  fastify.get("/:id", async request => getEnglishWord(db, parse(item, request.params).id));

  const execute = async (body: { operationId: string }, method: string, id?: string) => {
    const ref = db.collection("english_vocabulary_operations").doc(body.operationId);
    const hash = createHash("sha256").update(stringify({ method, id, body })).digest("hex");
    const replay = (doc: FirebaseFirestore.DocumentSnapshot) => {
      const stored = doc.data();
      if (!stored) return undefined;
      if (stored.hash !== hash) throw new EnglishVocabularyError("IDEMPOTENCY_CONFLICT");
      return stored.result;
    };
    const prior = replay(await ref.get());
    if (prior) return prior;
    let mutation: Parameters<typeof commitEnglishMutation>[2];
    if (method === "POST") {
      try {
        mutation = { kind: "create", id: `en-vocab-${randomUUID()}`, entry: await prepareEnglishCreate(db, parse(create, body).entry) };
      } catch (error) {
        const raced = replay(await ref.get());
        if (raced) return raced;
        throw error;
      }
    } else if (method === "PATCH") {
      const { expectedVersion, patch: changes } = parse(patch, body);
      mutation = { kind: "update", id: id!, expectedVersion, patch: changes };
    } else {
      mutation = { kind: "delete", id: id!, expectedVersion: parse(remove, body).expectedVersion };
    }
    const result = await db.runTransaction(async tx => {
      const prior = replay(await tx.get(ref));
      if (prior) return prior;
      const result = await commitEnglishMutation(db, tx, mutation);
      tx.create(ref, { hash, result, cleanupAt: new Date(Date.now() + 30 * 86400000) });
      return result;
    });
    return result;
  };

  fastify.post("/", { bodyLimit: 65536 }, async (request, reply) => {
    const result = await execute(parse(create, request.body), "POST");
    invalidateWordFiltersCache("english");
    return reply.code(201).send(result);
  });
  fastify.patch("/:id", { bodyLimit: 65536 }, async request => {
    const result = await execute(parse(patch, request.body), "PATCH", parse(item, request.params).id);
    invalidateWordFiltersCache("english");
    return result;
  });
  fastify.delete("/:id", { bodyLimit: 65536 }, async (request, reply) => {
    await execute(parse(remove, request.body), "DELETE", parse(item, request.params).id);
    invalidateWordFiltersCache("english");
    return reply.code(204).send();
  });
};

export default englishVocabularyRoutes;
