import type { FastifyInstance } from "fastify";
import { db } from "../firestore.js";
import { englishRelease } from "./english-vocabulary.js";

/** Old clients cannot express the English contract, even when the release is open. */
export function protectEnglishLegacyRoutes(fastify: FastifyInstance, kind: "word" | "grammar") {
  fastify.addHook("preHandler", async (request, reply) => {
    if (request.method === "GET" || request.method === "HEAD") return;
    const params = request.params as { language?: string; wordId?: string; grammarId?: string; groupId?: string; draftId?: string };
    const route = request.routeOptions.url ?? "";

    const body = request.body as { wordIds?: string[]; grammarIds?: string[]; exampleIds?: string[] } | undefined;
    const upgrade = () => reply.code(409).send({ code: "ENGLISH_CLIENT_UPGRADE", message: "Use the English vocabulary screen to change English entries." });
    if (params.language === "english") {
      if (kind === "word" && request.method === "POST" && route.endsWith("/:language/groups")) {
        if ((await englishRelease(db).get()).data()?.ready === true) return;
        return reply.code(503).send({ code: "ENGLISH_UNAVAILABLE" });
      }
      if (route.endsWith("/check-terms") || route.endsWith("/items/batch")) return;
      return upgrade();
    }
    const itemId = params.wordId ?? params.grammarId;
    const ids = itemId ? [itemId] : body?.wordIds ?? body?.grammarIds ?? [];
    const refs = [
      ...ids.filter(safeId).map(id => db.collection(kind === "word" ? "words" : "grammar_items").doc(id)),
      ...((body?.exampleIds && route.endsWith("/sync-segment-links")) ?
        body.exampleIds.filter(safeId).map(id => db.collection("example_sentences").doc(id)) : []),
    ];
    if (params.groupId && safeId(params.groupId)) refs.push(db.collection(`${kind}_groups`).doc(params.groupId));
    if (params.draftId && safeId(params.draftId)) refs.push(db.collection(`${kind}_drafts`).doc(params.draftId));
    if (refs.length && (await db.getAll(...refs)).some(doc => doc.data()?.language === "english")) return upgrade();
  });
}

function safeId(value: unknown): value is string {
  return typeof value === "string" && Boolean(value) && !value.includes("/");
}
