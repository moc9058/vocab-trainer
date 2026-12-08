import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { Firestore, Timestamp } from "@google-cloud/firestore";
import { test } from "node:test";

if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error("An explicit emulator is required");
const project = `demo-english-reset-${Date.now()}`;
const database = "(default)";
const db = new Firestore({ projectId: project, databaseId: database });
const restored = new Firestore({ projectId: `${project}-restore`, databaseId: database });
const exec = promisify(execFile);

test("the English reset checkpoints, restores snapshots and never deletes later creates on replay", async () => {
  const scratch = await mkdtemp(join(tmpdir(), "vocab-english-reset-"));
  const snapshot = join(scratch, "inventory.json");
  const args = ["--target=emulator", `--project=${project}`, `--database=${database}`];
  const command = (mode?: string, extra: string[] = [], targetArgs = args, file = snapshot) =>
    exec(process.execPath, ["--import", "tsx", "scripts/reset-english-vocabulary.ts", ...targetArgs, ...(mode ? [mode, `--manifest=${file}`, ...extra] : [])]);
  const batch = db.batch();
  const fixtures = {
    "languages/english": { language: "English", wordCount: 101, levels: ["Advanced"] },
    "words/legacy": { language: "english", term: "legacy", exampleIds: ["shared", "orphan"], appearsInIds: ["shared", "orphan"], at: new Timestamp(10, 20000) },
    "words/chinese": { language: "chinese", term: "same spelling", exampleIds: ["shared"] },
    "grammar_items/legacy-grammar": { language: "english", exampleIds: ["shared"] },
    "word_groups/home": { language: "english", wordIds: ["legacy"], order: 3, name: "home" },
    "grammar_groups/home": { language: "english", grammarIds: ["legacy-grammar"], order: 1 },
    "word_index/old-key": { id: "legacy" },
    "example_sentences/shared": { language: "english", sentence: "Shared", segments: [{ text: "legacy", id: "legacy" }], appearsInGrammarIds: ["legacy-grammar"] },
    "example_sentences/orphan": { language: "english", sentence: "Orphan", segments: [] },
    "example_sentence_index/old-key": { exampleId: "orphan" },
    "progress/english_legacy": { wordId: "legacy", timesSeen: 7 },
    "grammar_progress/english_legacy-grammar": { componentId: "legacy-grammar", timesSeen: 9 },
    "expression_items/english-iso": { language: "en", text: "Control" },
    "id_maps/english": { next_id: 5000 },
  };
  try {
    Object.entries(fixtures).forEach(([path, data]) => batch.set(db.doc(path), data));
    for (let i = 0; i < 100; i++) batch.set(db.doc(`words/en-old-${i}`), { language: "english", term: `legacy ${i}` });
    await batch.commit();
    const dry = await command();
    assert.equal(JSON.parse(dry.stdout).words, 101);
    assert.equal((await db.doc("config/english_vocabulary").get()).exists, false);
    await command("--freeze");
    const restoreArgs = ["--target=emulator", `--project=${project}-restore`, `--database=${database}`];
    const rehearsal = await command("--restore-rehearsal", [], restoreArgs);
    assert.match(rehearsal.stdout, /"restored":/);
    assert.deepEqual((await restored.doc("words/legacy").get()).data(), fixtures["words/legacy"]);
    const partial = await command("--apply", ["--batch-limit=1"]);
    assert.match(partial.stdout, /"checkpoint":100/);
    assert.equal((await db.doc("config/english_vocabulary").get()).data()?.ready, false);
    await command("--rollback");
    assert.deepEqual((await db.doc("words/legacy").get()).data(), fixtures["words/legacy"]);
    const next = join(scratch, "inventory-retry.json");
    await command("--freeze", [], args, next);
    await command("--apply", ["--batch-limit=1"], args, next);
    await command("--apply", [], args, next);
    await command("--verify", [], args, next);
    await command("--reopen", [], args, next);
    assert.equal((await db.doc("config/english_vocabulary").get()).data()?.ready, true);
    assert.equal((await db.doc("languages/english").get()).data()?.wordCount, 0);
    assert.deepEqual((await db.doc("word_groups/home").get()).data(), { ...fixtures["word_groups/home"], wordIds: [] });
    assert.deepEqual((await db.doc("example_sentences/shared").get()).data()?.segments, [{ text: "legacy" }]);
    for (const path of ["words/legacy", "grammar_items/legacy-grammar", "word_index/old-key", "example_sentences/orphan",
      "example_sentence_index/old-key", "progress/english_legacy", "grammar_progress/english_legacy-grammar"]) {
      assert.equal((await db.doc(path).get()).exists, false, path);
    }
    for (const path of ["words/chinese", "expression_items/english-iso", "id_maps/english"] as const) {
      assert.deepEqual((await db.doc(path).get()).data(), fixtures[path]);
    }
    await db.doc("words/new-word").set({ language: "english", term: "new" });
    await command("--apply", [], args, next);
    assert.equal((await db.doc("words/new-word").get()).exists, true);
    console.log(`Reset rehearsal snapshots: ${scratch}`);
  } finally {
    await Promise.all([db.terminate(), restored.terminate()]);
  }
});
