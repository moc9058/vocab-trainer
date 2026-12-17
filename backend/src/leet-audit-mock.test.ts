import assert from "node:assert/strict";
import { test } from "node:test";
import { auditAsset, importAudit } from "./leet/audit.js";
import { lrAudit, profiles, resolveGeneration } from "./leet/catalog.js";
import { decodeFour, rankOptions } from "./leet/exceptional.js";
import { addOriginalResponse, assembleMock, mockPin } from "./leet/mock-plan.js";
import { advance, initialWorkflow } from "./leet/controller.js";
import { scriptedModel } from "../scripts/fixtures/leet-model.js";

const native = [...profiles.values()].filter(p => p.category === "LR" && p.format === "LEET");
test("source audit crosswalk accounts for 240 unique positions and rejects drift", () => {
  assert.equal(lrAudit.length, 240);
  assert.equal(new Set(lrAudit.map(r => `${r.year}:${r.question}`)).size, 240);
  assert.equal(lrAudit.filter(r => r.sourceProfile).length, 80);
  assert.equal(lrAudit.filter(r => r.reviewStatus === "source_review_required").length, 160);
  assert.deepEqual(importAudit(auditAsset(), native), lrAudit);
  for (const corrupt of [
    (raw: any) => { raw.papers[0].formats[0] = "0000000000"; },
    (raw: any) => { raw.papers[0].year = 2023; },
    (raw: any) => { raw.papers[0].stems.pop(); },
  ]) {
    const raw = JSON.parse(auditAsset()); corrupt(raw);
    assert.throws(() => importAudit(JSON.stringify(raw), native));
  }
  const wrong = structuredClone(native);
  wrong[0].items[0].mode = "direct";
  assert.throws(() => importAudit(auditAsset(), wrong), /crosswalk/);
});

test("all four-bit vectors follow the rewrite policy and rankings reject ties and duplicates", () => {
  const labels = ["ㄱ", "ㄴ", "ㄷ", "ㄹ"];
  for (let i = 0; i < 16; i++) {
    const mask = i.toString(2).padStart(4, "0"), decoded = decodeFour(mask, "test-seed");
    if (!i) { assert.equal(decoded, null); continue; }
    assert.ok(decoded);
    assert.equal(new Set(decoded.rows.map(row => row.join())).size, 5);
    assert.deepEqual(decoded.rows[decoded.index - 1], labels.filter((_, i) => mask[i] === "1"));
  }
  const historical = [[0, 2], [0, 3], [1, 3], [0, 1, 2], [1, 2, 3]].map(row => row.map(i => labels[i]).join(""));
  assert.deepEqual(historical, ["ㄱㄷ", "ㄱㄹ", "ㄴㄹ", "ㄱㄴㄷ", "ㄴㄷㄹ"]);
  const amounts = (values: number[]) => (["ㄱ", "ㄴ", "ㄷ"] as const)
    .map((label, i) => ({ label, base: String(values[i]), factor: "1", adjustment: "0" }));
  const spec = { kind: "ranking" as const, unit: "one" as const, direction: "descending" as const, ties: "rewrite" as const,
    correct: amounts([112500, 127500, 88500]), alternatives: [[3, 2, 1], [1, 3, 2], [2, 3, 1], [2, 1, 3], [1, 2, 3]]
      .map((row, i) => ({ amounts: amounts(row), error: String(i) })) };
  assert.equal(rankOptions(spec).index, 3);
  assert.equal(rankOptions(spec).choices[2], "ㄴ–ㄱ–ㄷ");
  assert.throws(() => rankOptions({ ...spec, correct: amounts([1, 1, 2]) }), /tie/);
  assert.throws(() => rankOptions({ ...spec, alternatives: spec.alternatives.map(() => spec.alternatives[0]) }), /distinct/);
});

const input = { language: "ko" as const, nonce: "00000000-0000-4000-8000-000000000001" };
test("frozen 40-slot policy, reserve identity and compatible exceptions", () => {
  const plan = assembleMock(input);
  assert.equal(plan.length, 40);
  assert.deepEqual(plan, assembleMock(input));
  assert.equal(mockPin(plan), mockPin(assembleMock(input)));
  assert.equal(new Set(plan.map(slot => slot.id)).size, 40);
  const count = (mode: string) => plan.filter(slot => slot.primary.items[0].mode === mode).length;
  assert.equal(count("combination"), 33);
  assert.equal(count("diagram"), 1);
  assert.equal(count("direct") + count("completion"), 6);
  assert.deepEqual(["foundation", "standard", "advanced", "stretch"].map(level =>
    plan.filter(slot => slot.primary.mockTarget?.difficulty === level).length), [6, 20, 11, 3]);
  assert.ok(plan.every(({ primary, reserve }) => primary.seed !== reserve.seed &&
    primary.lrDesign?.operation === reserve.lrDesign?.operation && primary.items[0].q === reserve.items[0].q));
  const unusual = new Set(Array.from({ length: 20 }, (_, n) => assembleMock({
    ...input, nonce: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
  }, true)).flat().map(slot => slot.primary.lrResponse));
  for (const response of ["four", "ranking", "graph", "paired"] as const) assert.ok(unusual.has(response));
});

test("original exceptional practice sends the same canonical rendered copy to the solver", async () => {
  const picked = new Map();
  for (let i = 0; picked.size < 4 && i < 600; i++) {
    const base = resolveGeneration({ category: "LR", language: "ko", topic: `test ${i}` }, [], true, true);
    const a = addOriginalResponse({ ...base, seed: i.toString(16).padStart(8, "0") + base.seed.slice(8) });
    if (a.lrResponse) picked.set(a.lrResponse, a);
  }
  assert.equal(picked.size, 4);
  for (const [kind, a] of picked) {
    const write = await advance(initialWorkflow(), a, [], scriptedModel);
    assert.equal(write.state.stage, "solve", `${kind}: ${JSON.stringify(write.rejection)}`);
    const solve = await advance(write.state, a, [], async (role, input) => {
      assert.equal(role, "solver");
      assert.doesNotMatch(JSON.stringify(input), /"response"|"proof"|"diagnostics"|"jointCheck"|"alternatives"/);
      return scriptedModel(role, input);
    });
    assert.equal(solve.state.stage, "approved", `${kind}: ${JSON.stringify(solve.rejection)}`);
  }
});
