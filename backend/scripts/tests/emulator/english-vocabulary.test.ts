import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mock, test } from "node:test";
import Fastify from "fastify";

if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error("An explicit emulator is required");
process.env.FIRESTORE_PROJECT = `demo-english-crud-${Date.now()}`;
process.env.FIRESTORE_DATABASE_ID = "(default)";
const original = await import("../../../src/llm.js");
const definition = { en: "Defer consideration.", ko: "심의를 연기하다.", ja: "審議を延期する。" };
const generated = ["They decided to table the proposal."];
const generatedPaired = ["They introduced it for debate."];
const calls: { keys: string[]; input: Record<string, unknown> }[] = [];
let badDefinition: Record<string, string> | undefined;
let badAssignment = false;
let duringGeneration: (() => Promise<void>) | undefined;
mock.module("../../../src/llm.js", { namedExports: {
  ...original, callLLM: async (options: { route: string; user: string; schema: { strict: boolean; schema: { properties: Record<string, unknown> } } }) => {
    assert.equal(options.route, "vocab/english-create");
    assert.equal(options.schema.strict, true);
    const keys = Object.keys(options.schema.schema.properties).sort();
    const input = JSON.parse(options.user);
    calls.push({ keys, input });
    await duringGeneration?.();
    if (keys.includes("senses")) {
      if (input.word === "bank") return JSON.stringify({
        senses: [
          { definition: { en: "Financial institution.", ko: "은행.", ja: "銀行。" }, exampleIndices: [2, 0], generatedExample: null },
          { definition: { en: "Land beside a river.", ko: "강둑.", ja: "川岸。" }, exampleIndices: [1], generatedExample: null },
        ],
        unassignedExampleIndices: [badAssignment ? 1 : 3],
      });
      if (input.word === "light") return JSON.stringify({
        senses: [
          { definition: { en: "Visible illumination.", ko: "빛.", ja: "光。" }, exampleIndices: [0], generatedExample: null },
          { definition: { en: "Of little weight.", ko: "가벼운.", ja: "軽い。" }, exampleIndices: [],
            generatedExample: badAssignment ? null : "The suitcase is surprisingly light." },
        ], unassignedExampleIndices: [],
      });
      return JSON.stringify({ senses: [{ definition, exampleIndices: input.examples.map(({ index }: { index: number }) => index),
        generatedExample: null }],
        unassignedExampleIndices: [] });
    }
    return JSON.stringify(Object.fromEntries(keys.map(key => [key, key === "definition" ? badDefinition ?? definition : input.word === "table" ? generatedPaired : generated])));
  },
} });
const { db, getWord } = await import("../../../src/firestore.js");
const { default: routes } = await import("../../../src/routes/english-vocabulary.js");
const { default: quizRoutes } = await import("../../../src/routes/quiz.js");
const { LibraryIntegrationService } = await import("../../../src/integrations/service.js");
const { LibraryOAuth, oauthScopes, secret } = await import("../../../src/integrations/oauth.js");
const { runIntegrationOperation } = await import("../../../src/integrations/tasks.js");
const { wordIndexDocId } = await import("../../../src/word-index-id.js");
const app = Fastify();
const base = "/api/english/vocabulary";
await app.register(routes, { prefix: base });
await app.register((await import("@fastify/sensible")).default);
await app.register(quizRoutes, { prefix: "/api/quiz" });
const oauth = new LibraryOAuth(db, "https://library.test", email => email === "owner@test");
const principal = { connectionId: secret(), id: "owner", scopes: oauthScopes };
const service = new LibraryIntegrationService(db, oauth, "test-cursor", async () => {});
const owns = async () => (await db.collection("words").where("language", "==", "english").get()).size;

async function operation(action: "create_english_word" | "update_english_word" | "delete_english_word", input: Record<string, unknown>) {
  const operationId = (input.operationId ?? randomUUID()) as string;
  const accepted = await service.execute(action, { ...input, operationId }, principal);
  if (accepted.status === "queued") {
    const receipt = (await db.collection("integration_operations").where("operationId", "==", operationId).get()).docs[0];
    await runIntegrationOperation(db, oauth, receipt.id, app.log);
  }
  return service.execute("get_operation", { operationId }, principal);
}
const byId = async (id: string) => {
  const response = await app.inject({ url: `${base}/${id}` });
  assert.equal(response.statusCode, 200, response.body);
  return response.json();
};

test("REST and MCP worker share English validation, generation, persistence and concurrency", async () => {
  try {
    assert.equal((await app.inject({ url: base })).statusCode, 503);
    const startQuiz = () => app.inject({ method: "POST", url: "/api/quiz/start", payload: { language: "english" } });
    assert.equal((await startQuiz()).statusCode, 503);
    await db.doc("config/english_vocabulary").set({ ready: true });
    await db.doc("languages/english").set({ wordCount: 0, topics: [], levels: [] });
    assert.equal((await startQuiz()).json().code, "NO_WORDS");
    for (const [id, language, category] of [["home", "english", undefined], ["article", "english", "B"], ["foreign", "chinese", undefined]]) {
      await db.doc(`word_groups/${id}`).set({ language, ...(category ? { category } : {}), name: id, createdAt: "2026-01-01", wordIds: [] });
    }
    await db.doc("grammar_groups/grammar").set({ language: "english", name: "grammar", grammarIds: [] });
    await db.doc(`integration_connections/${principal.connectionId}`).set({
      principalId: principal.id, email: "owner@test", scopes: oauthScopes, enabled: true, expiresAt: Date.now() + 60000,
    });
    await assert.rejects(service.execute("search_english_words", {}, { ...principal, scopes: ["vocab.read"] }), { code: "FORBIDDEN" });
    assert.deepEqual((await app.inject({ url: base })).json().items, []);
    const examples = ["  We tabled it. ", "", "  We tabled it. ", "They tabled the agenda."];
    for (const transport of ["REST", "MCP"]) {
      for (const [index, [supplied, sentences]] of [
        ["  안건을 미루다. ", examples], ["  審議を延期する。 ", []], [" \n", examples], [undefined, undefined],
      ].entries()) {
        const previous = calls.length;
        const word = `  ${transport} ${index}/100%  `;
        const entry = { word, definition: supplied, exampleSentences: sentences, groups: ["article"] };
        const operationId = randomUUID();
        const create = async () => {
          if (transport === "MCP") {
            const receipt = await operation("create_english_word", { operationId, entry });
            assert.equal(receipt.status, "succeeded", JSON.stringify(receipt.error));
            return receipt.result as any;
          }
          const response = await app.inject({ method: "POST", url: base, payload: { entry, operationId } });
          assert.equal(response.statusCode, 201, response.body);
          return response.json();
        };
        const saved = await create();
        assert.deepEqual(await create(), saved);
        const fields = {
          word, definition: supplied?.trim() ? supplied : definition,
          exampleSentences: sentences?.length ? sentences.filter(Boolean) : generated, groups: ["article", "home"],
        };
        const expected = { ...fields, senses: [{ definition: fields.definition, exampleSentences: fields.exampleSentences }], unassignedExampleSentences: [] };
        assert.deepEqual(saved.entry, expected);
        assert.deepEqual(await byId(saved.id), saved);
        assert.deepEqual(await service.execute("get_english_word", { itemId: saved.id }, principal), saved);
        const requested = !supplied?.trim() && sentences?.length ? ["senses", "unassignedExampleIndices"]
          : [...(!supplied?.trim() ? ["definition"] : []), ...(!sentences?.length ? ["exampleSentences"] : [])];
        assert.deepEqual(calls.slice(previous).map(call => call.keys), requested.length ? [requested] : []);
        if (requested.length) assert.equal(calls.at(-1)?.input.word, word);
        const edit = await operation("update_english_word", {
          itemId: saved.id, expectedVersion: saved.version,
          patch: { definition: typeof saved.entry.definition === "string" ? "" : { ...definition, ko: "보류하다." } },
        });
        assert.equal(edit.status, "succeeded", JSON.stringify(edit.error));
        const updated = await byId(saved.id);
        const editedDefinition = typeof saved.entry.definition === "string" ? "" : { ...definition, ko: "보류하다." };
        assert.deepEqual(updated.entry, { ...fields, definition: editedDefinition,
          senses: editedDefinition ? [{ definition: editedDefinition, exampleSentences: fields.exampleSentences }] : [],
          unassignedExampleSentences: editedDefinition ? [] : fields.exampleSentences,
        });
        const stale = await app.inject({ method: "DELETE", url: `${base}/${saved.id}`, payload: { operationId: randomUUID(), expectedVersion: saved.version } });
        assert.equal(stale.statusCode, 409);
        assert.equal((await getWord(saved.id))?.term, word);
      }
    }

    const contextualExamples = ["  I went to the bank. ", "We sat on the river bank.", "The bank approved my loan.", "The river is wide."];
    const addBank = (operationId: string) => app.inject({ method: "POST", url: base, payload: {
      entry: { word: "bank", groups: ["home"], exampleSentences: contextualExamples }, operationId,
    } });
    const operationId = randomUUID();
    badAssignment = true;
    assert.equal((await addBank(operationId)).json().code, "ENGLISH_GENERATION_FAILED");
    badAssignment = false;
    const bank = await addBank(operationId);
    assert.equal(bank.statusCode, 201, bank.body);
    const bankRecord = await byId(bank.json().id);
    assert.deepEqual(bankRecord.entry.senses.map((sense: { exampleSentences: string[] }) => sense.exampleSentences),
      [[contextualExamples[0], contextualExamples[2]], [contextualExamples[1]]]);
    assert.deepEqual(bankRecord.entry.unassignedExampleSentences, [contextualExamples[3]]);

    const lightExample = "  Light poured through the window. ";
    const lightOperation = randomUUID();
    const addLight = () => app.inject({ method: "POST", url: base, payload: {
      entry: { word: "light", groups: ["home"], exampleSentences: [lightExample] }, operationId: lightOperation,
    } });
    badAssignment = true;
    assert.equal((await addLight()).json().code, "ENGLISH_GENERATION_FAILED");
    badAssignment = false;
    const light = await addLight();
    assert.equal(light.statusCode, 201, light.body);
    assert.deepEqual((await byId(light.json().id)).entry.senses.map((sense: { exampleSentences: string[] }) => sense.exampleSentences),
      [[lightExample], ["The suitcase is surprisingly light."]]);

    const repeated = "They tabled the motion.";
    const shared = [repeated, repeated];
    const pairedEntry = { word: "table", groups: ["home"], senses: [
      { definition: "  Postpone. ", exampleSentences: shared },
      { definition: { en: "Present for debate." } },
    ] };
    const createPaired = { entry: pairedEntry, operationId: randomUUID() };
    const previous = calls.length;
    const paired = await operation("create_english_word", createPaired);
    assert.equal(paired.status, "succeeded", JSON.stringify(paired.error));
    assert.deepEqual(await operation("create_english_word", createPaired), paired);
    const { id: pairedId, version: pairedVersion } = paired.result as { id: string; version: string };
    const expectedSenses = [
      pairedEntry.senses[0],
      { definition: { en: "Present for debate." }, exampleSentences: generatedPaired },
    ];
    assert.deepEqual(calls.slice(previous).map(({ keys, input }) => ({ keys, definition: input.definition })),
      [{ keys: ["exampleSentences"], definition: { en: "Present for debate." } }]);
    assert.deepEqual((await byId(pairedId)).entry.senses, expectedSenses);
    const pairedDoc = (await db.doc(`words/${pairedId}`).get()).data()!;
    assert.deepEqual(pairedDoc.englishSenses.flatMap((sense: { exampleIds: string[] }) => sense.exampleIds), pairedDoc.exampleIds);
    assert.equal(pairedDoc.exampleIds[0], pairedDoc.exampleIds[1]);

    const sensesWithBlank = [
      { definition: { en: "A long piece of wood.", ja: " " }, exampleSentences: ["He cut the plank in half."] },
      { definition: { en: "", ko: " ", ja: "" }, exampleSentences: ["They held the plank for 30 seconds."] },
    ];
    const generatedSense = await app.inject({ method: "POST", url: base, payload: {
      operationId: randomUUID(), entry: { word: "plank", groups: ["home"], senses: sensesWithBlank },
    } });
    assert.equal(generatedSense.statusCode, 201, generatedSense.body);
    const suppliedSense = { ...sensesWithBlank[0], definition: { en: "A long piece of wood." } };
    assert.deepEqual(generatedSense.json().entry.senses, [suppliedSense, { ...sensesWithBlank[1], definition }]);
    assert.deepEqual(calls.at(-1)?.keys, ["definition"]);
    assert.deepEqual(calls.at(-1)?.input.otherSenses, [suppliedSense]);

    const patchPaired = (patch: object, expectedVersion = pairedVersion) => app.inject({
      method: "PATCH", url: `${base}/${pairedId}`, payload: { operationId: randomUUID(), expectedVersion, patch },
    });
    assert.equal((await patchPaired({ senses: expectedSenses, definition: "Mixed payload" })).statusCode, 400);
    assert.equal((await patchPaired({ definition: "Old client edit." })).json().code, "ENGLISH_CLIENT_UPGRADE");
    const movedSenses = [
      { definition: { en: "Present for debate." }, exampleSentences: [repeated] },
      { definition: "  Postpone. ", exampleSentences: [] },
    ];
    const moved = await patchPaired({ senses: movedSenses });
    assert.equal(moved.statusCode, 200, moved.body);
    assert.deepEqual(moved.json().entry.senses, movedSenses);
    assert.equal((await patchPaired({ senses: [] })).json().code, "VERSION_CONFLICT");
    assert.equal((await db.doc(`example_sentences/${pairedDoc.exampleIds[0]}`).get()).exists, true);
    assert.equal((await db.doc(`example_sentences/${pairedDoc.exampleIds[2]}`).get()).exists, false);

    const oldSenses = [{ text: { ...definition, zh: "推迟审议。" } }, { text: { ja: "意味 2" } }];
    await db.doc("words/legacy-paired").set({
      language: "english", term: "legacy paired", definitions: oldSenses, exampleIds: [pairedDoc.exampleIds[0]],
    });
    const oldPaired = await byId("legacy-paired");
    const oldContent = oldSenses.map(({ text }) => ({ definition: text, exampleSentences: [] }));
    assert.deepEqual(oldPaired.entry.senses, oldContent);
    assert.deepEqual(oldPaired.entry.unassignedExampleSentences, [repeated]);
    const oldUpdate = await app.inject({ method: "PATCH", url: `${base}/legacy-paired`, payload: {
      operationId: randomUUID(), expectedVersion: oldPaired.version, patch: {
        senses: [{ ...oldContent[0], exampleSentences: [repeated] }, oldContent[1]], unassignedExampleSentences: [],
      },
    } });
    assert.equal(oldUpdate.statusCode, 200, oldUpdate.body);
    assert.deepEqual((await byId("legacy-paired")).entry.senses,
      [{ ...oldContent[0], exampleSentences: [repeated] }, oldContent[1]]);
    assert.deepEqual(oldUpdate.json().entry.unassignedExampleSentences, []);
    assert.deepEqual((await db.doc("words/legacy-paired").get()).data()?.exampleIds, [pairedDoc.exampleIds[0]]);

    const page = await service.execute("search_english_words", { limit: 3 }, principal);
    assert.equal((page.items as unknown[]).length, 3);
    await assert.rejects(service.execute("search_english_words", { query: "different", limit: 3, cursor: page.nextCursor }, principal), { code: "INVALID_CURSOR" });
    const next = await service.execute("search_english_words", { limit: 3, cursor: page.nextCursor }, principal);
    assert.notEqual((page.items as any[]).at(-1)?.id, (next.items as any[])[0]?.id);

    const plain = await app.inject({ method: "POST", url: base, payload: { operationId: randomUUID(),
      entry: { word: "suspend", definition: "일시 중단하다.", exampleSentences: ["They suspended it."], groups: ["home"] },
    } });
    assert.equal(plain.statusCode, 201, plain.body);
    const plainId = plain.json().id as string;
    const legacyTranslations = { en: "Inheritance", ko: "유산", ja: "遺産", zh: "遗产" };
    const legacy = { language: "english", term: "legacy", definitions: [{ text: legacyTranslations }] };
    await db.doc("words/legacy").set(legacy);
    await db.doc("words/foreign-quiz-word").set({ ...legacy, language: "chinese" });
    assert.equal((await byId("legacy")).entry.definition, "Inheritance\n유산\n遺産\n遗产");
    const started = await startQuiz();
    assert.equal(started.statusCode, 201, started.body);
    const ids: string[] = started.json().wordIds;
    assert.ok(ids.includes(plainId) && ids.includes("legacy") && !ids.includes("foreign-quiz-word"));
    const hydrated = await app.inject({ method: "POST", url: "/api/quiz/hydrate/english",
      payload: { wordIds: [...ids, "foreign-quiz-word"] },
    });
    assert.equal(hydrated.statusCode, 200, hydrated.body);
    const quizQuestions = new Map<string, import("../../../src/types.js").QuizQuestion>(
      hydrated.json().questions.map(question => [question.wordId, question]),
    );
    assert.equal(quizQuestions.size, ids.length);
    assert.deepEqual(quizQuestions.get(pairedId)?.englishContent, { senses: movedSenses, unassignedExampleSentences: [] });
    assert.equal(quizQuestions.get(plainId)?.plainDefinition, "일시 중단하다.");
    assert.deepEqual(quizQuestions.get(plainId)?.definitions, []);
    assert.equal(quizQuestions.get(plainId)?.examples?.[0].sentence, "They suspended it.");
    assert.deepEqual(quizQuestions.get("legacy")?.definitions, legacy.definitions);
    assert.deepEqual(quizQuestions.get("legacy")?.englishContent?.senses,
      [{ definition: legacyTranslations, exampleSentences: [] }]);
    assert.ok([...quizQuestions.values()].some(question => question.definitions[0]?.text.en === definition.en));
    const graded = await app.inject({ method: "POST", url: "/api/quiz/answer",
      payload: { sessionId: "english", wordId: plainId, correct: true },
    });
    assert.equal(graded.statusCode, 200, graded.body);
    const resumed = await app.inject({ url: "/api/quiz/session/language/english" });
    assert.equal(resumed.statusCode, 200, resumed.body);
    assert.equal(resumed.json().questions.find((question: { wordId: string }) => question.wordId === plainId)?.userCorrect, true);
    await db.doc("words/legacy").delete();

    const before = await owns();
    const countBefore = (await db.doc("languages/english").get()).data()?.wordCount;
    for (const language of ["en", "ko", "ja"]) {
      for (const value of [undefined, "  "]) {
        badDefinition = { ...definition, [language]: value } as Record<string, string>;
        const failure = await app.inject({ method: "POST", url: base, payload: { operationId: randomUUID(), entry: { word: "invalid generation", groups: ["home"] } } });
        assert.equal(failure.statusCode, 503, failure.body);
        assert.equal(failure.json().code, "ENGLISH_GENERATION_FAILED");
      }
    }
    badDefinition = { ...definition, fr: "unexpected" };
    assert.equal((await operation("create_english_word", { entry: { word: "extra key", groups: ["home"] } })).status, "failed");
    badDefinition = undefined;
    const invalidBefore = calls.length;
    for (const groups of [[], ["missing"], ["foreign"], ["grammar"], undefined]) {
      assert.equal((await app.inject({ method: "POST", url: base, payload: { operationId: randomUUID(), entry: { word: "invalid group", groups } } })).statusCode, 400);
    }
    assert.equal(calls.length, invalidBefore);
    await db.doc("word_groups/temporary").set({ language: "english", name: "temporary", createdAt: "2026-02-01", wordIds: [] });
    duringGeneration = () => db.doc("word_groups/temporary").delete().then(() => {});
    assert.equal((await app.inject({ method: "POST", url: base, payload: { operationId: randomUUID(), entry: { word: "vanishing group", groups: ["temporary"] } } })).statusCode, 400);
    duringGeneration = undefined;
    assert.equal(await owns(), before);

    const entry = { word: "  24/7%  ", definition: "all the time", exampleSentences: ["It works 24/7."], groups: ["home"] };
    const idx = db.doc(`word_index/${wordIndexDocId("english", "24/7%")}`);
    await idx.set({ id: "dangling" });
    await db.doc("words/control").set({ language: "chinese", term: "24/7%" });
    const competing = await Promise.all([0, 1].map(() => app.inject({ method: "POST", url: base, payload: { operationId: randomUUID(), entry } })));
    assert.deepEqual(competing.map(response => response.statusCode).sort(), [201, 409]);
    const winner = competing.find(response => response.statusCode === 201)!.json();
    assert.equal(competing.find(response => response.statusCode === 409)!.json().itemId, winner.id);
    assert.equal((await idx.get()).data()?.id, winner.id);
    assert.equal((await app.inject({ url: `${base}/control` })).statusCode, 404);
    const owned = (await db.doc(`words/${winner.id}`).get()).data()!.exampleIds[0];
    await db.doc("grammar_items/shared").set({ language: "english", exampleIds: [owned] });
    const clear = await app.inject({ method: "PATCH", url: `${base}/${winner.id}`, payload: {
      operationId: randomUUID(), expectedVersion: winner.version, patch: { exampleSentences: [] },
    } });
    assert.equal(clear.statusCode, 200, clear.body);
    assert.deepEqual(clear.json().entry.exampleSentences, []);
    assert.equal((await db.doc(`example_sentences/${owned}`).get()).exists, true);
    const removed = await operation("delete_english_word", { itemId: winner.id, expectedVersion: clear.json().version });
    assert.equal(removed.status, "succeeded");
    assert.equal((await idx.get()).exists, false);
    assert.equal(await owns(), before);
    assert.equal((await db.doc("languages/english").get()).data()?.wordCount, countBefore);
    assert.equal((await operation("delete_english_word", { itemId: pairedId, expectedVersion: moved.json().version })).status, "succeeded");
    assert.equal((await db.doc(`example_sentences/${pairedDoc.exampleIds[0]}`).get()).exists, true);
  } finally {
    await app.close();
    await db.terminate();
  }
});
