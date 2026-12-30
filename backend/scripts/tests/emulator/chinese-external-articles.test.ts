// Use an isolated emulator project. Every model response is a fixture.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, mock, test } from "node:test";
import Fastify from "fastify";
import sensible from "@fastify/sensible";
if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error("Requires FIRESTORE_EMULATOR_HOST");
process.env.FIRESTORE_PROJECT = `demo-articles-${Date.now()}`;
process.env.FIRESTORE_DATABASE_ID = "(default)";
const definitions = { ko: "문맥 속 의미", ja: "文脈上の意味", en: "contextual meaning" };
const translations = { ko: "나는 집에 돌아왔다.", ja: "私は家に帰った。", en: "I came home." };
const source = "我回家了。";
const sentence = { text: source, pinyin: "Wǒ huí jiā le.", translations, words: [
  { surface: "我", ordinal: 0, lemma: "我", pinyin: "wǒ", definitions: { ko: "나", ja: "私", en: "I" } },
  { surface: "回家", ordinal: 0, lemma: "回家", pinyin: "huí jiā", definitions: { ko: "집에 돌아가다", ja: "家に帰る", en: "go home" } },
] };
let calls = 0;
const llm = await import("../../../src/llm.js");
mock.module("../../../src/llm.js", { namedExports: {
  ...llm,
  resolveModel: async () => "fixture", stripMarkdownFences: (value: string) => value,
  toneMarkNumberedPinyin: (value: string) => value,
  callLLM: async (options: { schema: { name: string } }) => {
    calls++;
    if (options.schema.name === "chinese_article_v1") return JSON.stringify({ sentences: [sentence] });
    assert.equal(options.schema.name, "chinese_article_gaps_v1");
    return JSON.stringify({ gaps: [{ start: 3, end: 4, words: [{ surface: "了", ordinal: 0, lemma: "了", pinyin: "le", definitions }] }] });
  },
} });
const { db } = await import("../../../src/firestore.js");
const { LibraryOAuth } = await import("../../../src/integrations/oauth.js");
const { LibraryIntegrationService } = await import("../../../src/integrations/service.js");
const { reconcileIntegrationOperations } = await import("../../../src/integrations/tasks.js");
const { redactExpiredArticleUploads } = await import("../../../src/integrations/articles.js");
const { default: importRoutes } = await import("../../../src/routes/import.js");
const { default: revisionRoutes } = await import("../../../src/routes/import-revisions.js");
const { getAnalysisJob, runAnalysisTask, startAnalysisJob } = await import("../../../src/import-job-store.js");
const { planImportBatches } = await import("../../../src/import-jobs.js");
const email = "fixture@example.com", owner = "owner", connectionId = "a".repeat(43), otherId = "b".repeat(43);
const oauth = new LibraryOAuth(db, "https://example.test", candidate => candidate === email);
const service = new LibraryIntegrationService(db, oauth, "fixture", async () => {});
const app = Fastify({ logger: false });
await app.register(sensible);
await app.register(importRoutes, { prefix: "/api/import" });
await app.register(revisionRoutes, { prefix: "/api/import" });
const base = "/api/import/chinese/sessions";
const grant = (id: string, scopes: string[]) => db.collection("integration_connections").doc(id).set({
  enabled: true, expiresAt: Date.now() + 300000, principalId: owner, email, scopes,
});
const principal = { id: owner, connectionId, scopes: ["articles.write"] };
const run = () => reconcileIntegrationOperations(db, oauth, app.log, true);
const read = (operationId: string) => service.execute("get_operation", { operationId }, principal);
const submit = async (input: Record<string, unknown>) => {
  await service.execute("create_external_article", input, principal);
  await run();
  return read(input.operationId as string);
};
const request = { operationId: randomUUID(), language: "zh", title: "回家", text: source,
  final: false, partIndex: 0, sentences: [{ ...sentence, words: [sentence.words[0]], moreWords: true }] };
const collectionNames = ["words", "word_index", "grammar_items", "example_sentences", "word_groups", "grammar_groups", "quiz_sessions", "combined_quiz_sessions"];
async function library() {
  return Promise.all(collectionNames.map(async name => (await db.collection(name).get()).docs.map(doc => doc.data())));
}
const task = (job: NonNullable<Awaited<ReturnType<typeof getAnalysisJob>>>) => runAnalysisTask({
  jobId: job.id, generation: job.generation, sequence: job.sequence, batch: job.nextBatch,
});

test("multipart ingestion and revision recovery leave every library collection and article quiz pool fixed", async () => {
  await db.doc("languages/chinese").set({ language: "Chinese" });
  await Promise.all([grant(connectionId, ["articles.write"]), grant(otherId, ["articles.write"]),
    ...collectionNames.map(name => db.collection(name).doc("baseline").set({ marker: name }))]);
  const before = await library();
  await assert.rejects(service.execute("create_word", { operationId: randomUUID(), word: { term: "测试" } }, principal), { code: "FORBIDDEN" });
  await assert.rejects(service.execute("create_external_article", request, { ...principal, scopes: ["vocab.write"] }), { code: "FORBIDDEN" });
  const staged = await submit(request);
  assert.equal(staged.status, "succeeded");
  const { uploadId, nextPartIndex } = staged.result as { uploadId: string; nextPartIndex: number };
  assert.equal((await db.collection("import_sessions").get()).size, 0);
  assert.deepEqual(await submit(request), staged);
  await assert.rejects(service.execute("create_external_article", { ...request, title: "changed" }, principal), { code: "IDEMPOTENCY_CONFLICT" });
  await assert.rejects(service.execute("get_operation", { operationId: request.operationId }, { ...principal, connectionId: otherId }), { code: "NOT_FOUND" });

  const final = { operationId: randomUUID(), language: "zh", uploadId, partIndex: nextPartIndex, final: true,
    sentences: [{ continueSentence: true, words: [sentence.words[1]] }] };
  await service.execute("create_external_article", { ...final, operationId: randomUUID() }, { ...principal, connectionId: otherId });
  await run();
  assert.equal((await db.collection("import_sessions").get()).size, 0);
  const finished = await submit(final);
  assert.equal(finished.status, "succeeded", JSON.stringify(finished));
  assert.deepEqual(finished.result, { sessionId: uploadId, title: "回家", sentenceCount: 1, wordOccurrenceCount: 2, gapCount: 1, libraryWrites: 0 });
  assert.equal(calls, 0);
  const path = `${base}/${uploadId}`, repair = `${path}/fill-missing-vocabulary`;
  const initial = (await app.inject(path)).json();
  assert.equal(initial.text, source);
  assert.deepEqual((await app.inject(base)).json().pool, { wordIds: [], grammarIds: [] });
  const payload = { expectedRevision: initial.contentRevision, idempotencyKey: randomUUID() };
  assert.equal((await app.inject({ method: "POST", url: repair, payload: { ...payload, groupId: "baseline" } })).statusCode, 400);
  const [a, b] = await Promise.all([0, 1].map(() => app.inject({ method: "POST", url: repair, payload })));
  assert.equal(a.statusCode, 202, a.body);
  assert.deepEqual(a.json(), b.json());
  assert.equal((await app.inject({ method: "POST", url: repair, payload: { ...payload, idempotencyKey: randomUUID() } })).statusCode, 409);
  assert.equal((await app.inject({ method: "PUT", url: path, payload: initial })).statusCode, 409);
  await task((await getAnalysisJob(`revision-${uploadId}-${a.json().revisionId}`))!);
  const after = (await app.inject(path)).json();
  assert.equal(after.paragraphs[0].sentences[0].chinese.words.length, 3);
  assert.deepEqual(after.items.slice(0, 2), initial.items);
  const status = (await app.inject(`${path}/revisions/${a.json().revisionId}`)).json();
  assert.equal(status.state, "applied");
  assert.equal(status.repairCounts.remaining, 0);
  const complete = await app.inject({ method: "POST", url: repair, payload: { expectedRevision: after.contentRevision, idempotencyKey: randomUUID() } });
  assert.equal(complete.statusCode, 200, complete.body);
  assert.equal(complete.json().remaining, 0);
  assert.equal((await app.inject(path)).json().contentRevision, after.contentRevision);
  assert.equal(calls, 1);
  assert.deepEqual(await library(), before);
  assert.deepEqual((await app.inject(base)).json().pool, { wordIds: [], grammarIds: [] });
  await app.inject({ method: "DELETE", url: path });
  assert.deepEqual(await submit(final), finished);
  assert.equal((await app.inject(path)).statusCode, 404);
});

test("revocation stops queued ingestion and expired staging redacts source", async () => {
  const accepted = { ...request, operationId: randomUUID() };
  await service.execute("create_external_article", accepted, principal);
  await grant(connectionId, []);
  await run();
  await assert.rejects(read(accepted.operationId), { code: "FORBIDDEN" });
  await grant(connectionId, ["articles.write"]);
  const blocked = await read(accepted.operationId);
  assert.equal((blocked.error as { code: string }).code, "FORBIDDEN");
  const stage = await submit({ ...request, operationId: randomUUID() });
  const { uploadId, nextPartIndex } = stage.result as { uploadId: string; nextPartIndex: number };
  const ref = db.collection("integration_article_uploads").doc(uploadId);
  await ref.update({ expiresAt: 1 });
  await redactExpiredArticleUploads(db);
  assert.equal((await ref.get()).data()?.text, undefined);
  const late = await submit({ operationId: randomUUID(), language: "zh", uploadId, partIndex: nextPartIndex, final: true,
    sentences: [{ continueSentence: true, words: [sentence.words[1]] }] });
  assert.equal((late.error as { code: string }).code, "UPLOAD_CONFLICT");
  assert.equal(calls, 1);
});

test("app worker uses frozen Chinese schema and preserves exact source", async () => {
  const text = `  ${source}\r\n`;
  const now = new Date().toISOString();
  const ref = db.collection("import_sessions").doc("app-source");
  await ref.set({ language: "chinese", title: "Pasted", text, paragraphs: [], items: [], groupBNames: [],
    focusedSentenceIndex: 0, status: "in-progress", createdAt: now, updatedAt: now,
    analysisProgress: { version: 1, chunks: planImportBatches(text, "chinese"), nextChunk: 0 } });
  const initial = await startAnalysisJob("chinese", ref.id, "start", 0);
  assert.equal(initial.snapshot.schema.name, "chinese_article_v1");
  await task(initial);
  const stored = (await ref.get()).data()!;
  assert.equal(stored.text, text);
  assert.equal(stored.analysisState, "completed");
  assert.equal(stored.chineseArticle.source, "app");
  assert.deepEqual(stored.paragraphs[0].sentences[0].chinese.translations, translations);
  assert.deepEqual((await app.inject(base)).json().pool, { wordIds: [], grammarIds: [] });
});

after(async () => { await app.close(); await db.terminate(); });
