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
let allowModel = true;
const requests: { name: string; input: any; schema: any }[] = [];
const detection = (word: typeof sentence.words[number]) => {
  const { definitions, ...reading } = word;
  return { ...reading, lemmaPinyin: null, sense: word === sentence.words[0] ? "代词：自己" : "动词：返回住处" };
};
const llm = await import("../../../src/llm.js");
mock.module("../../../src/llm.js", { namedExports: {
  ...llm,
  resolveModel: async () => "fixture", stripMarkdownFences: (value: string) => value,
  toneMarkNumberedPinyin: (value: string) => value,
  callLLM: async (options: { schema: { name: string; schema: unknown }; user: string }) => {
    calls++;
    assert.ok(allowModel, "Unexpected model call during article registration");
    const name = options.schema.name, input = JSON.parse(options.user);
    requests.push({ name, input, schema: options.schema.schema });
    if (name === "chinese_article_detection_v2") {
      return JSON.stringify({ sentences: input.sentenceTexts.map((text: string) => ({ text, pinyin: sentence.pinyin,
        words: sentence.words.map(detection) })) });
    }
    if (name === "chinese_article_missing_vocabulary") {
      return JSON.stringify({ words: input.map((item: any) => {
        const fields = Object.keys((options.schema.schema as any).properties.words.items.properties).filter(key => key !== "id");
        const definitionsByWord = sentence.words.find(word => word.lemma === item.word.lemma)?.definitions ?? definitions;
        return { id: item.id, ...Object.fromEntries(fields.map(key => [key, definitionsByWord[key as keyof typeof definitions]])) };
      }) });
    }
    if (name === "chinese_article_missing_translations") return JSON.stringify({ sentences: input.map(({ index }: { index: number }) => ({ index, ...translations })) });
    if (name === "chinese_article_sense_match") {
      return JSON.stringify({ matches: input.map(({ id, candidates }: any) => ({ id,
        candidate: candidates.findIndex((candidate: any) => candidate.definitions.en === "I") >= 0
          ? candidates.findIndex((candidate: any) => candidate.definitions.en === "I") : null })) });
    }
    assert.equal(name, "chinese_article_gaps_v2");
    return JSON.stringify({ gaps: [{ start: 3, end: 4, words: [{ surface: "了", ordinal: 0, lemma: "了", pinyin: "le", lemmaPinyin: null, sense: "助词：完成" }] }] });
  },
} });
const { db, addWord } = await import("../../../src/firestore.js");
const { LibraryOAuth } = await import("../../../src/integrations/oauth.js");
const { LibraryIntegrationService } = await import("../../../src/integrations/service.js");
const { reconcileIntegrationOperations } = await import("../../../src/integrations/tasks.js");
const { articleVocabularyCandidates, redactExpiredArticleUploads } = await import("../../../src/integrations/articles.js");
const { default: importRoutes } = await import("../../../src/routes/import.js");
const { default: vocabRoutes } = await import("../../../src/routes/vocab.js");
const { default: revisionRoutes } = await import("../../../src/routes/import-revisions.js");
const { getAnalysisJob, runAnalysisTask, startAnalysisJob } = await import("../../../src/import-job-store.js");
const { planImportBatches } = await import("../../../src/import-jobs.js");
const email = "fixture@example.com", owner = "owner", connectionId = "a".repeat(43), otherId = "b".repeat(43);
const oauth = new LibraryOAuth(db, "https://example.test", candidate => candidate === email, "fixture-reference-key");
const service = new LibraryIntegrationService(db, oauth, "fixture", async () => {});
const app = Fastify({ logger: false });
await db.doc("config/vocabulary").set({});
await app.register(sensible);
await app.register(vocabRoutes, { prefix: "/api/vocab" });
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
  assert.equal(calls, 2);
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
  assert.equal(calls, 2);
});

test("app worker uses frozen Chinese schema and preserves exact source", async () => {
  const text = `  ${source}\r\n`;
  const now = new Date().toISOString();
  const ref = db.collection("import_sessions").doc("app-source");
  await ref.set({ language: "chinese", title: "Pasted", text, paragraphs: [], items: [], groupBNames: [],
    focusedSentenceIndex: 0, status: "in-progress", createdAt: now, updatedAt: now,
    analysisProgress: { version: 1, chunks: planImportBatches(text, "chinese"), nextChunk: 0 } });
  const initial = await startAnalysisJob("chinese", ref.id, "start", 0);
  assert.equal(initial.snapshot.schema.name, "chinese_article_detection_v2");
  await task(initial);
  const stored = (await ref.get()).data()!;
  assert.equal(stored.text, text);
  assert.equal(stored.analysisState, "completed");
  assert.equal(stored.chineseArticle.source, "app");
  assert.deepEqual(stored.paragraphs[0].sentences[0].chinese.translations, translations);
  assert.deepEqual((await app.inject(base)).json().pool, { wordIds: [], grammarIds: [] });
});

test("web job and part analysis request only missing glosses and will not copy a same-reading homonym", async () => {
  await addWord("chinese", { id: "fixture-wo", term: "我", transliteration: "wǒ", topics: [],
    definitions: [{ text: { ko: "나", en: "I" } }, { text: { ko: "자아", ja: "自我", en: "ego" } }], examples: [] });
  const text = `${source}
${source}`;
  const make = (id: string, chunks: string[]) => db.collection("import_sessions").doc(id).set({
    language: "chinese", title: "Reuse", text, paragraphs: [], items: [], groupBNames: [],
    focusedSentenceIndex: 0, status: "in-progress", createdAt: "", updatedAt: "",
    analysisProgress: { version: 1, chunks, nextChunk: 0 },
  });
  const before = await library();
  await make("reuse-job", [`${source}
`, source]);
  let job = await startAnalysisJob("chinese", "reuse-job", "start", 0);
  const start = requests.length;
  await task(job);
  job = (await getAnalysisJob("reuse-job"))!;
  await task(job);
  const generations = requests.slice(start).filter(request => request.name === "chinese_article_missing_vocabulary");
  assert.equal(generations.length, 2, "one call per missing-field shape in the first batch only");
  const partial = generations.find(request => request.input[0].word.lemma === "我")!;
  assert.deepEqual(Object.keys(partial.schema.properties.words.items.properties), ["id", "ja"]);
  const saved = (await app.inject(`${base}/reuse-job`)).json();
  assert.equal(saved.analysisState, "completed");
  assert.deepEqual(saved.paragraphs.flatMap((p: any) => p.sentences).map((row: any) => row.chinese.words[0].definitions),
    [sentence.words[0].definitions, sentence.words[0].definitions]);
  await make("reuse-part", [text]);
  const partStart = requests.length;
  const part = await app.inject({ method: "POST", url: `${base}/reuse-part/analyze-next`, payload: { chunkIndex: 0 } });
  assert.equal(part.statusCode, 200, part.body);
  const generated = requests.slice(partStart).filter(request => request.name === "chinese_article_missing_vocabulary");
  assert.equal(generated.length, 2);
  assert.ok(generated.every(request => request.input.length === 1));
  assert.deepEqual(await library(), before);

  await db.doc("words/fixture-wo").update({ definitions: [
    { text: sentence.words[0].definitions }, { text: { ko: "자아", ja: "自我", en: "ego" } },
  ] });
  await make("reuse-complete", [text]);
  const completeStart = requests.length;
  const complete = await app.inject({ method: "POST", url: `${base}/reuse-complete/analyze-next`, payload: { chunkIndex: 0 } });
  assert.equal(complete.statusCode, 200, complete.body);
  const requestedWords = requests.slice(completeStart).filter(call => call.name === "chinese_article_missing_vocabulary")
    .flatMap(call => call.input.map((entry: any) => entry.word.lemma));
  assert.deepEqual(requestedWords, ["回家"]);
  await db.doc("words/fixture-wo").update({ definitions: [
    { text: { ko: "나", en: "I" } }, { text: { ko: "자아", ja: "自我", en: "ego" } },
  ] });
});

test("chat reference requires read consent, survives multipart staging and rejects changed versions", async () => {
  const reader = { ...principal, scopes: [...principal.scopes, "vocab.read"] };
  await assert.rejects(service.execute("get_article_vocabulary", { lemmas: ["我"] }, principal), { code: "FORBIDDEN" });
  await grant(connectionId, reader.scopes);
  const lookup = await service.execute("get_article_vocabulary", { lemmas: ["我", "我", "我回"] }, reader);
  const items = lookup.items as { lemma: string; candidates: { definitions: { en: string }; senseRef: string }[] }[];
  assert.equal(items.length, 2);
  assert.deepEqual(items[1].candidates, []);
  const senseRef = items[0].candidates.find(sense => sense.definitions.en === "I")!.senseRef;
  const realNow = Date.now();
  const clock = mock.method(Date, "now", () => realNow - 31 * 60_000);
  let expired: Awaited<ReturnType<typeof articleVocabularyCandidates>>;
  try { expired = await articleVocabularyCandidates(["我"], connectionId, "fixture-reference-key"); }
  finally { clock.mock.restore(); }
  const staleReference = { ...request, operationId: randomUUID(), sentences: [{ ...sentence, words: [{
    ...sentence.words[0], senseRef: expired.items[0].candidates[0].senseRef, definitions: { ja: "私" },
  }], moreWords: true }] };
  await service.execute("create_external_article", staleReference, reader);
  await run();
  const expiredResult = await service.execute("get_operation", { operationId: staleReference.operationId }, reader);
  assert.equal((expiredResult.error as { code: string }).code, "ARTICLE_SENSE_STALE");

  const before = await library();
  const stagedInput = { ...request, operationId: randomUUID(), sentences: [{ ...sentence, words: [{
    ...sentence.words[0], senseRef, definitions: { ja: "私" },
  }], moreWords: true }] };
  await assert.rejects(service.execute("create_external_article", stagedInput, principal), { code: "FORBIDDEN" });
  await service.execute("create_external_article", stagedInput, reader);
  await run();
  const stage = (await service.execute("get_operation", { operationId: stagedInput.operationId }, reader)).result as { uploadId: string; nextPartIndex: number };
  await db.doc("words/fixture-wo").update({ notes: "Changed while staging" });
  const oldVersion = { ...stagedInput, operationId: randomUUID() };
  await service.execute("create_external_article", oldVersion, reader);
  await run();
  const oldVersionResult = await service.execute("get_operation", { operationId: oldVersion.operationId }, reader);
  assert.equal((oldVersionResult.error as { code: string }).code, "ARTICLE_SENSE_STALE");
  const final = { operationId: randomUUID(), language: "zh", uploadId: stage.uploadId, partIndex: stage.nextPartIndex, final: true,
    sentences: [{ continueSentence: true, words: [{ ...sentence.words[1], senseRef }] }] };
  await service.execute("create_external_article", final, reader);
  await run();
  const stale = await service.execute("get_operation", { operationId: final.operationId }, reader);
  assert.equal((stale.error as { code: string }).code, "ARTICLE_SENSE_STALE");
  const finished = await submit({ ...final, operationId: randomUUID(),
    sentences: [{ continueSentence: true, words: [sentence.words[1]] }] });
  assert.equal(finished.status, "succeeded", JSON.stringify(finished));
  const stored = (await app.inject(`${base}/${stage.uploadId}`)).json();
  assert.deepEqual(stored.paragraphs[0].sentences[0].chinese.words[0].definitions, sentence.words[0].definitions);
  const after = await library();
  assert.deepEqual(after.slice(1), before.slice(1));
  await grant(connectionId, principal.scopes);
});

test("saved occurrence registration is model-free and concurrent calls share the word and example", async () => {
  const text = "我还没还书。";
  const words = [
    sentence.words[0],
    { surface: "还", ordinal: 0, lemma: "还", pinyin: "hái", definitions: { ko: "아직", ja: "まだ", en: "yet" } },
    { surface: "没", ordinal: 0, lemma: "没", pinyin: "méi", definitions },
    { surface: "还", ordinal: 1, lemma: "还", pinyin: "huán", definitions: { ko: "반납하다", ja: "返す", en: "to return" } },
    { surface: "书", ordinal: 0, lemma: "书", pinyin: "shū", definitions },
  ];
  const pinyin = "Wǒ hái méi huán shū.";
  const operationId = randomUUID();
  const saved = await submit({ language: "zh", text, operationId, final: true, partIndex: 0, sentences: [{ text, pinyin, translations, words }] });
  const { sessionId } = saved.result as { sessionId: string };
  const group = { language: "chinese", name: "Reader", createdAt: "2026-12-30", wordIds: [] };
  await db.doc("word_groups/article-a").set({ ...group, id: "article-a" });
  await db.doc("word_groups/article-b").set({ ...group, id: "article-b", category: "B" });
  const selection = { sessionId, sentenceIndex: 0, occurrenceId: "s0-w3-4", contentRevision: 0, destination: "B",
    groupIds: ["article-a"], groupBIds: ["article-b"] };
  const register = (fields: Record<string, unknown>) => app.inject({ method: "POST", url: "/api/vocab/chinese/article-word", payload: { ...selection, ...fields } });
  const before = calls;
  allowModel = false;
  try {
    const [left, right] = await Promise.all([register({ groupBIds: undefined }), register({})]);
    assert.deepEqual([left.statusCode, right.statusCode].sort(), [200, 201], [left.body, right.body].join("\n"));
    const id = left.json().id;
    assert.equal(id, right.json().id);
    const raw = (await db.collection("words").doc(id).get()).data()!;
    assert.equal(raw.transliteration, "huán");
    assert.deepEqual(raw.definitions, [{ text: words[3].definitions, pinyins: ["huán"], exampleIds: raw.exampleIds }]);
    const example = (await db.collection("example_sentences").doc(raw.exampleIds[0]).get()).data()!;
    assert.equal(example.sentence, text);
    assert.deepEqual(example.translation, translations);
    assert.equal(example.segments.map((segment: any) => segment.text).join(""), text);
    assert.deepEqual(example.segments.filter((segment: any) => segment.text === "还").map((segment: any) => segment.transliteration), ["hái", "huán"]);
    assert.equal(raw.inGroupB, true);
    assert.deepEqual((await db.doc("word_groups/article-a").get()).data()!.wordIds, [id]);
    assert.deepEqual((await db.doc("word_groups/article-b").get()).data()!.wordIds, []);
    assert.equal((await register({ contentRevision: 1 })).statusCode, 409);
    const other = (await register({ occurrenceId: "s0-w1-2" })).json();
    assert.equal(other.status, "reuse-required");
    assert.equal(other.definitions[0].text.en, "to return");
    assert.equal((await register({ occurrenceId: "s0-w1-2", reuseVersion: other.version })).json().status, "reused");
    const book = await register({ occurrenceId: "s0-w4-5", destination: "A", groupBIds: [] });
    assert.equal(book.statusCode, 201, book.body);
    assert.deepEqual((await db.collection("words").doc(book.json().id).get()).data()?.exampleIds, raw.exampleIds);
    await db.runTransaction(async tx => {
      const ref = db.collection("import_sessions").doc(sessionId);
      const doc = (await tx.get(ref)).data()!;
      doc.paragraphs[0].sentences[0].chinese.words[2].definitions = { en: "not" };
      tx.update(ref, { paragraphs: doc.paragraphs, contentRevision: 1 });
    });
    const incomplete = (await register({ occurrenceId: "s0-w2-3", contentRevision: 1 })).json();
    assert.deepEqual(incomplete, { status: "incomplete", missing: ["definition.ko", "definition.ja"] });
    assert.equal(calls, before);
  } finally { allowModel = true; }
});

after(async () => { await app.close(); await db.terminate(); });
