import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { Firestore } from "@google-cloud/firestore";
import Fastify from "fastify";
import sensible from "@fastify/sensible";

if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error("An explicit emulator is required");
process.env.FIRESTORE_PROJECT = `word-group-test-${Date.now()}`;
process.env.FIRESTORE_DATABASE_ID = "vocab-database";
const db = new Firestore({ projectId: process.env.FIRESTORE_PROJECT, databaseId: "vocab-database" });
const actualLLM = await import("../../../src/llm.js");
let llmCalls = 0;
let missingLanguage: "ko" | "ja" | undefined;
let definitionInput: unknown;
let duringGeneration: (() => Promise<void>) | undefined;
let invalidAssignment = false;
let missingExample = false;
mock.module("../../../src/llm.js", { namedExports: {
  ...actualLLM,
  callLLM: async ({ route, user }: { route: string; user: string }) => {
    llmCalls++;
    const input = route === "vocab/smart-add" ? JSON.parse(user) : {};
    if (route === "vocab/smart-add") definitionInput = input.definitions;
    await duringGeneration?.();
    if (input.term === "花") return JSON.stringify({
      definitions: [
        { text: { en: "flower", ja: "花", ko: "꽃" } },
        { text: { en: "to spend", ja: "費やす", ko: "쓰다" } },
      ],
      examples: [
        { ...input.examples[0], definitionIndex: 0 },
        ...(!missingExample ? [{ sentence: "他花了五块钱。", translation: { en: "He spent five yuan." },
          inputExampleIndex: null, definitionIndex: 1 }] : []),
      ], topics: ["Education"], notes: "",
    });
    if (input.examples?.length) {
      const examples = input.examples.map(({ inputExampleIndex, sentence }: { inputExampleIndex: number; sentence: string }) => ({
        inputExampleIndex, sentence, definitionIndex: inputExampleIndex === 1 ? 1 : 0,
        translation: { en: `Generated ${inputExampleIndex}` },
      })).reverse();
      if (invalidAssignment) examples[0].definitionIndex = 99;
      return JSON.stringify({
        definitions: [
          { text: { en: "to grow", ja: "育つ", ko: "자라다" } },
          { text: { en: "chief", ja: "長", ko: "우두머리" } },
        ],
        examples, topics: ["Education"], notes: "",
      });
    }
    const text = { en: "test", ja: "試験", ko: "테스트" };
    return JSON.stringify({ transliteration: "test", definitions: [{ text: { ...text, ...(missingLanguage ? { [missingLanguage]: "" } : {}) } }], examples: [], topics: ["Education"], notes: "" });
  },
} });
await db.doc("config/vocabulary").set({ smartAddSchema: {}, smartAddPrompts: { default: "Generate word definitions" }, segmentPrompt: "", segmentSchema: {} });
await db.doc("config/grammar").set({});
const storage = await import("../../../src/firestore.js");
const app = Fastify();
await app.register(sensible);
await app.register((await import("../../../src/routes/vocab.js")).default, { prefix: "/api/vocab" });
await app.register((await import("../../../src/routes/grammar.js")).default, { prefix: "/api/grammar" });
const seed = async (id: string, createdAt: string, category?: "A" | "B", language = "chinese", order = 0) => {
  await db.doc(`word_groups/${id}`).set({ id, language, name: id, wordIds: [], createdAt, order, ...(category ? { category } : {}) });
};
const create = (term: string, groups: Record<string, unknown> = {}) => app.inject({ method: "POST", url: "/api/vocab/chinese/smart-add", payload: { term, ...groups } });
const members = async (id: string) => (await db.doc(`word_groups/${id}`).get()).data()!.wordIds as string[];

test("registration chooses an A home and supports flat Chinese B with older clients", async () => {
  try {
    await storage.createLanguage("chinese");
    const missing = await create("missing-A");
    assert.equal(missing.statusCode, 400, missing.body);
    assert.equal(llmCalls, 0);
    await seed("old-a", "2026-10-01", undefined, "chinese", 0);
    await seed("new-a", "2026-11-01", "A", "chinese", 9);
    await seed("b1", "2026-11-02", "B");
    await seed("b2", "2026-11-02", "B");
    await seed("foreign", "2026-12-01", "A", "japanese");
    for (const groups of [{ groupIds: ["missing"] }, { groupIds: ["foreign"] }, { groupIds: ["old-a", "new-a"] }, { groupBIds: ["old-a"] }]) {
      const before = llmCalls;
      const invalid = await create("invalid", groups);
      assert.equal(invalid.statusCode, 400, invalid.body);
      assert.equal(llmCalls, before);
    }
    const automatic = await create("automatic", { definitions: [{ text: { ja: " ", ko: "" } }, { text: {} }] });
    assert.equal(automatic.statusCode, 201, automatic.body);
    assert.equal(definitionInput, null);
    assert.deepEqual(automatic.json().definitions[0].text, { en: "test", ja: "試験", ko: "테스트" });
    assert.ok((await members("new-a")).includes(automatic.json().id));
    assert.equal((await members("old-a")).length, 0);
    const examples = [
      { sentence: "孩子长得真快。", translation: { en: "The child grows quickly." } },
      { sentence: "他是校长。", translation: "" },
      { sentence: "树长高了。", translation: "" },
    ];
    const contextual = await create("长", { examples });
    assert.equal(contextual.statusCode, 201, contextual.body);
    assert.equal(definitionInput, null);
    const contextualWord = contextual.json();
    assert.deepEqual(contextualWord.examples.map((ex: { sentence: string }) => ex.sentence), examples.map(ex => ex.sentence));
    assert.deepEqual(contextualWord.examples.map((ex: { translation: unknown }) => ex.translation),
      [examples[0].translation, { en: "Generated 1" }, { en: "Generated 2" }]);
    const readWord = async () => (await app.inject({ url: `/api/vocab/chinese/${contextualWord.id}` })).json();
    const [grow, chief] = (await readWord()).definitions;
    assert.deepEqual(grow.exampleIds, [contextualWord.examples[0].id, contextualWord.examples[2].id]);
    assert.deepEqual(chief.exampleIds, [contextualWord.examples[1].id]);
    const edited = await app.inject({ method: "PUT", url: `/api/vocab/chinese/${contextualWord.id}`,
      payload: { examples: contextualWord.examples.slice(0, 2) } });
    assert.equal(edited.statusCode, 200, edited.body);
    assert.deepEqual((await readWord()).definitions[0].exampleIds, [contextualWord.examples[0].id]);
    invalidAssignment = true;
    const invalidContext = await create("invalid-context", { examples });
    assert.equal(invalidContext.statusCode, 502, invalidContext.body);
    assert.equal(await storage.lookupWordByTerm("chinese", "invalid-context"), null);
    invalidAssignment = false;
    const flower = { examples: [{ sentence: "她买了一束花。", translation: "She bought a bouquet." }] };
    missingExample = true;
    assert.equal((await create("花", flower)).statusCode, 502);
    assert.equal(await storage.lookupWordByTerm("chinese", "花"), null);
    missingExample = false;
    const completed = await create("花", flower);
    assert.equal(completed.statusCode, 201, completed.body);
    const saved = (await app.inject({ url: `/api/vocab/chinese/${completed.json().id}` })).json();
    assert.deepEqual(saved.examples.map((example: { sentence: string }) => example.sentence),
      [flower.examples[0].sentence, "他花了五块钱。"]);
    assert.deepEqual(saved.definitions.map((meaning: { exampleIds: string[] }) => meaning.exampleIds),
      [[saved.examples[0].id], [saved.examples[1].id]]);
    const explicit = await create("explicit", { groupIds: ["old-a", "b1"], groupBIds: ["b1", "b2"] });
    assert.equal(explicit.statusCode, 201, explicit.body);
    const id = explicit.json().id;
    assert.ok((await members("old-a")).includes(id));
    assert.equal((await members("new-a")).includes(id), false);
    assert.deepEqual(await members("b1"), []);
    assert.deepEqual(await members("b2"), []);
    const stored = (await db.doc(`words/${id}`).get()).data()!;
    assert.equal(stored.inGroupB, true);
    assert.equal(typeof stored.addedToGroupAAt, "string");
    assert.equal(typeof stored.addedToGroupBAt, "string");
    assert.equal("groupIds" in stored, false);
    assert.equal("groupBIds" in stored, false);
    const clock = stored.addedToGroupBAt;
    await storage.modifyWordGroupMembers("b1", [id], "add");
    assert.equal((await db.doc(`words/${id}`).get()).data()!.addedToGroupBAt, clock);
    const onlyB = await create("only-b", { groupBIds: ["b1"] });
    assert.equal(onlyB.statusCode, 201, onlyB.body);
    assert.ok((await members("new-a")).includes(onlyB.json().id));
    assert.equal((await db.doc(`words/${onlyB.json().id}`).get()).data()?.inGroupB, true);
    // Default is resolved again at commit, not frozen before a long generation.
    duringGeneration = () => seed("newest-a", "2026-12-01", "A", "chinese", 99);
    const changedDefault = await create("new-default");
    assert.equal(changedDefault.statusCode, 201, changedDefault.body);
    assert.ok((await members("newest-a")).includes(changedDefault.json().id));
    // Deleting an explicit target during generation cannot leave a word/index behind.
    duringGeneration = async () => { await db.doc("word_groups/b2").delete(); };
    const beforeWords = (await db.collection("words").get()).size;
    const deleted = await create("deleted-group", { groupBIds: ["b2"] });
    assert.equal(deleted.statusCode, 400, deleted.body);
    assert.equal((await db.collection("words").get()).size, beforeWords);
    assert.equal(await storage.lookupWordByTerm("chinese", "deleted-group"), null);
    duringGeneration = undefined;
    for (const code of ["ko", "ja"] as const) {
      missingLanguage = code;
      const missingGloss = await create(`missing-${code}`);
      assert.equal(missingGloss.statusCode, 502, missingGloss.body);
      assert.equal(await storage.lookupWordByTerm("chinese", `missing-${code}`), null);
    }
    missingLanguage = undefined;
    await storage.createLanguage("korean");
    await seed("korean-a", "2026-11-01", "A", "korean");
    const korean = await app.inject({ method: "POST", url: "/api/vocab/korean/smart-add", payload: { term: "시험" } });
    assert.equal(korean.statusCode, 201, korean.body);
    assert.equal(korean.json().definitions[0].text.ko, "테스트");
    // Concurrent creation of one term commits exactly one word and A/B membership.
    const duplicates = await Promise.all([create("same-term", { groupBIds: ["b1"] }), create("same-term", { groupBIds: ["b1"] })]);
    assert.deepEqual(duplicates.map(response => response.statusCode).sort(), [201, 409]);
    const same = await db.collection("words").where("term", "==", "same-term").get();
    assert.equal(same.size, 1);
    assert.ok((await members("newest-a")).includes(same.docs[0].id));
    assert.equal(same.docs[0].data().inGroupB, true);

    // The same existing member in multiple saved groups appears once, until
    // an explicit removal overrides both historical memberships.
    const legacyId = automatic.json().id;
    await db.doc("word_groups/b1").update({ wordIds: [legacyId] });
    await seed("b2", "2026-11-02", "B");
    await db.doc("word_groups/b2").update({ wordIds: [legacyId, "deleted-word"] });
    const wordPool = async () => (await app.inject("/api/vocab/chinese/groups")).json()
      .filter((group: { category?: string }) => group.category === "B");
    assert.deepEqual((await wordPool()).map((group: { id: string }) => group.id), ["__groupB"]);
    assert.equal((await wordPool())[0].wordIds.filter((item: string) => item === legacyId).length, 1);
    assert.ok(!(await wordPool())[0].wordIds.includes("deleted-word"));
    const compatibilityGroup = await app.inject({ method: "POST", url: "/api/vocab/chinese/groups",
      payload: { name: "Outdated named destination", category: "B" } });
    assert.equal(compatibilityGroup.json().id, "__groupB");
    assert.equal((await app.inject({ method: "DELETE", url: "/api/vocab/chinese/groups/b1" })).statusCode, 400);
    const legacyRemoval = await app.inject({ method: "POST", url: "/api/vocab/chinese/groups/b1/words",
      payload: { wordIds: [legacyId], action: "remove" } });
    assert.equal(legacyRemoval.statusCode, 200, legacyRemoval.body);
    assert.ok(!(await wordPool())[0].wordIds.includes(legacyId));
    assert.deepEqual(await members("b2"), [legacyId, "deleted-word"]);
    const memberUrl = `/api/vocab/chinese/group-b/members/${legacyId}`;
    const addAgain = await app.inject({ method: "PUT", url: memberUrl, payload: { inGroupB: true } });
    assert.equal(addAgain.statusCode, 200, addAgain.body);
    assert.ok((await wordPool())[0].wordIds.includes(legacyId));
    await storage.modifyWordGroupMembers("new-a", [legacyId], "remove");
    assert.ok(!(await wordPool())[0].wordIds.includes(legacyId));

    await db.doc("grammar_items/pattern").set({ language: "chinese", statement: "把+O+V" });
    for (const [groupId, category] of [["ga1", "A"], ["ga2", "A"], ["gb1", "B"], ["gb2", "B"]]) {
      await db.doc(`grammar_groups/${groupId}`).set({
        id: groupId, language: "chinese", name: groupId, category, createdAt: "2026-10-01", grammarIds: ["pattern"],
      });
    }
    const grammarPool = async () => (await storage.getGrammarGroups("chinese")).find(group => group.category === "B")?.grammarIds;
    assert.deepEqual(await grammarPool(), ["pattern"]);
    await storage.modifyGrammarGroupMembers("ga1", ["pattern"], "remove");
    assert.deepEqual(await grammarPool(), ["pattern"]);
    await storage.deleteGrammarGroup("ga2");
    assert.deepEqual(await grammarPool(), []);
    assert.equal((await db.doc("grammar_items/pattern").get()).data()?.inGroupB, false);
    const rejected = await app.inject({ method: "PUT", url: "/api/grammar/chinese/group-b/members/pattern", payload: { inGroupB: true } });
    assert.equal(rejected.statusCode, 400, rejected.body);
  } finally {
    await app.close();
    await db.terminate();
  }
});
