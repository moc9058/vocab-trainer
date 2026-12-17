import { test } from "node:test";
import assert from "node:assert/strict";
import { scriptedModel } from "../scripts/fixtures/leet-model.js";
import { asset, hash, options, resolve, resolveGeneration, profiles, type Assignment } from "./leet/catalog.js";
import { lrPinVersion, pinVersion, previewVersion, rolePrompt, outputTokens, verifyAsset } from "./leet/assets.js";
import { advance, initialWorkflow, RoleContractError, type Model } from "./leet/controller.js";
import { responseSchema, type TripleWriter } from "./leet/contracts.js";
import { cards, choicesForPosition, structureSignature } from "./leet/lr-design.js";
import { matchesPrintedMenu, materializeTriple, menuIndex, menus, selectMenu, validateMenus } from "./leet/menus.js";
import { printedProblem } from "./leet/render.js";

const labels = ["ㄱ", "ㄴ", "ㄷ"];
const a = resolveGeneration({ category: "LR", skill: "dialogue", language: "ko" }, [], true);
assert.equal(a.lrDesign?.response, "standard_three");

test("all 24 menu-vector pairs follow exact membership and preserve printed ordering", async () => {
  const oracle = {
    A: [null, null, 2, 4, 1, 3, null, 5],
    B: [null, 2, null, 4, 1, null, 3, 5],
    C: [null, 2, 1, null, null, 4, 3, 5],
  };
  let accepted = 0, rejected = 0;
  for (const menu of Object.keys(oracle) as (keyof typeof oracle)[]) {
    for (let number = 0; number < 8; number++) {
      const vector = number.toString(2).padStart(3, "0");
      const index = menuIndex(menu, vector);
      assert.equal(index, oracle[menu][number]);
      if (index === null) rejected++;
      else accepted++;
    }
  }
  assert.deepEqual([accepted, rejected], [15, 9]);
  assert.equal(menuIndex("A", "101"), 3);
  assert.equal(menuIndex("C", "101"), 4);
  for (const malformed of ["0", "0110", " 101", "10?", "ㄱㄷ"]) assert.equal(selectMenu(malformed, a.seed), null);
  for (const rows of [[...menus.A].reverse(), ["100", "100", "101", "011", "111"], ["", ...menus.A.slice(1)]]) {
    assert.throws(() => validateMenus({ ...menus, A: rows }), /Invalid LR menu/);
  }

  const step = await advance(initialWorkflow(), a, [], scriptedModel);
  const { items, keys } = step.state.candidate!;
  const [item] = items, [key] = keys;
  assert.ok(matchesPrintedMenu(item.choices, key.judgments, a.seed));
  assert.ok(!matchesPrintedMenu([...item.choices].reverse(), key.judgments, a.seed));
  const empty = item.choices.map((choice, i) => i === 0 ? { ...choice, subset: [] } : choice);
  assert.ok(!matchesPrintedMenu(empty, key.judgments, a.seed));
  const printed = printedProblem(step.state.printed!, 0);
  const target = labels.filter((_, i) => key.judgments[i].matches).join(", ");
  assert.equal(printed.choices[key.index - 1].text, target);
  assert.ok(key.closest !== key.index);
  assert.equal(key.verdicts.filter(v => v.matches).length, 1);
});

test("Phase 1 pins preserve baseline versions and distinguish policies and writer schemas", () => {
  assert.notEqual(lrPinVersion, pinVersion);
  assert.notEqual(previewVersion(lrPinVersion, a), previewVersion(pinVersion, a));
  const name = "lr-menus.json";
  verifyAsset(name, asset(name));
  assert.throws(() => verifyAsset(name, asset(name) + "\n"), /asset hash mismatch/);
  assert.notEqual(previewVersion(lrPinVersion, a), previewVersion(hash(lrPinVersion + name), a));
  assert.notDeepEqual(responseSchema("engineer", "standard_three"), responseSchema("engineer", "legacy"));
  assert.notDeepEqual(responseSchema("engineer", "designed"), responseSchema("engineer", "standard_three"));
  assert.deepEqual(responseSchema("solver", "standard_three"), responseSchema("solver", "legacy"));
  assert.deepEqual(outputTokens, { engineer: 12288, solver: 4096 });
});

test("each current position supports a compatible design and all visible skills resolve with both languages", async () => {
  const coverage = new Set<string>();
  let total = 0;
  for (const profile of profiles.values()) {
    if (profile.format !== "LEET" || profile.category !== "LR") continue;
    total += profile.items.length;
    for (const item of profile.items) {
      const designs = choicesForPosition(profile.id, item, "hard");
      for (const design of designs) {
        coverage.add(design.operation);
        assert.equal(design.templateId, profile.id);
        assert.equal(design.sourceQuestion, item.q);
        assert.equal(design.negative, item.negative);
        assert.equal(design.difficultyTarget, "advanced");
        for (const language of ["en", "ko"] as const) {
          const picked = { ...a, language, items: [item], lrDesign: design };
          const write = await advance(initialWorkflow(), picked, [], scriptedModel);
          assert.equal(write.state.stage, "solve", `${profile.id} ${item.q}: ${JSON.stringify(write.rejection)}`);
          const solve = await advance(write.state, picked, [], scriptedModel);
          assert.equal(solve.state.stage, "approved", `${profile.id} ${item.q}: ${JSON.stringify(solve.rejection)}`);
        }
      }
    }
  }
  assert.equal(total, 80);
  assert.deepEqual([...coverage].sort(), Object.keys(cards).sort());
  for (const skill of Object.keys(options(true, true).skills.LR)) {
    for (const language of ["en", "ko"] as const) {
      for (const [difficulty, target] of [["easy", "foundation"], ["medium", "standard"], ["hard", "advanced"]] as const) {
        const picked = resolveGeneration({ category: "LR", skill, language, difficulty }, [], true);
        assert.equal(picked.items[0].skill, skill);
        assert.equal(picked.lrDesign?.difficultyTarget, target);
        assert.equal(picked.adapted, language === "en");
      }
    }
  }
  const position = profiles.get("LEET_2025_T")!.items[11];
  assert.equal(choicesForPosition("LEET_2025_T", position, "hard")[0].operation, "procedure");
  assert.equal(resolveGeneration({ category: "RC" }, [], true).lrDesign, undefined);
  assert.equal(resolve({ format: "LSAT" }, [], true).lrDesign, undefined);
});

test("recent operation rotation preserves the requested skill and legacy history works", () => {
  const request = { category: "LR", skill: "inference" } as const;
  const picked = resolveGeneration(request, [{ skills: ["inference"], topic: "old" }], true);
  const design = picked.lrDesign!;
  const recent = [{ topic: picked.topic, skills: ["inference"], operation: design.operation,
    contrastFamily: design.contrastFamily, structure: structureSignature(design) }];
  const rotated = resolveGeneration(request, recent, true);
  assert.equal(rotated.items[0].skill, "inference");
  assert.notEqual(rotated.lrDesign?.operation, design.operation);
  assert.deepEqual(resolveGeneration(request, recent, true), rotated);
  assert.equal(picked.profile, null);
});

async function attempt(mutate: (triple: TripleWriter) => void, picked: Assignment = a) {
  const model: Model = async (role, input) => {
    const result = await scriptedModel(role, input);
    if (role === "engineer") mutate(result as TripleWriter);
    return result;
  };
  return advance(initialWorkflow(), picked, [], model);
}

test("unusable components, stale refs and bad corrections request substantive repair", async () => {
  for (const mutate of [
    (draft: TripleWriter) => draft.judgments.forEach(j => { j.matches = false; }),
    (draft: TripleWriter) => { draft.judgments[0].matches = null; },
    (draft: TripleWriter) => { draft.judgments.pop(); },
    (draft: TripleWriter) => { draft.judgments[2].label = "ㄴ"; },
  ]) {
    const step = await attempt(mutate);
    assert.equal(step.state.stage, "write");
    assert.equal(step.rejection?.rule, "unusableJudgments");
    assert.ok(step.state.rejectedTriple);
    assert.equal(step.state.printed, null);
  }
  assert.equal((await attempt(draft => { draft.judgments[0].refs = ["missing"]; })).rejection?.rule, "missingReference");
  assert.equal((await attempt(draft => { draft.contrast.refs = ["missing"]; })).rejection?.rule, "invalidContrast");
  assert.equal((await attempt(draft => { draft.contrast.corrections = []; })).rejection?.rule, "invalidContrast");
});

test("a repaired, restarted Korean or adapted English item keeps its design and blind input", async () => {
  for (const language of ["en", "ko"] as const) {
    const assignment = resolveGeneration({ category: "LR", skill: "dialogue", language, difficulty: "hard" }, [], true);
    let payload: unknown;
    const model: Model = async (role, input) => {
      assert.ok(Buffer.byteLength(rolePrompt(role, "standard_three") + JSON.stringify(input)) < 170_000);
      const output = await scriptedModel(role, input);
      if (role === "engineer") {
        const { tasks, repair } = input as { tasks: unknown; repair: unknown };
        if (!payload) {
          payload = tasks;
          assert.equal(repair, null);
          (output as TripleWriter).judgments.forEach(j => { j.matches = false; });
        } else {
          assert.deepEqual(tasks, payload);
          assert.ok(repair);
        }
      } else {
        assert.deepEqual(Object.keys(input as object), ["directions", "sections", "display", "statements", "choices"]);
        assert.doesNotMatch(JSON.stringify(input), /"contrast"|"templateId"|"sourceQuestion"|"judgments"|proofKind|closestMisconception/);
      }
      assert.ok(Buffer.byteLength(JSON.stringify(output)) < outputTokens[role]);
      return output;
    };
    const failed = await advance(initialWorkflow(), assignment, [], model);
    const restored = JSON.parse(JSON.stringify({ state: failed.state, assignment }));
    const repaired = await advance(restored.state, restored.assignment, [], model);
    assert.equal(repaired.state.stage, "solve");
    assert.ok(repaired.state.contrast);
    const approved = await advance(repaired.state, restored.assignment, [], model);
    assert.equal(approved.state.stage, "approved");
    assert.doesNotMatch(JSON.stringify(approved.state.approvals), /closestMisconception|separatingCase/);
  }
});

test("malformed LR recovery excludes private material", async () => {
  await assert.rejects(advance(initialWorkflow(), a, [], async (role, input) => {
    const triple = await scriptedModel(role, input) as TripleWriter;
    return { ...triple, choices: [] };
  }), error => {
    assert.ok(error instanceof RoleContractError);
    assert.equal(error.rule, "schema");
    assert.equal(error.visible?.draft, null);
    assert.doesNotMatch(JSON.stringify(error.visible), /closestMisconception|judgments|separatingCase|choices/);
    return true;
  });
});

test("separate benefit cutoff changes only one judgment, and the menu key follows it", async () => {
  function oracle(arrival: number) {
    function decide(planDay: number, otherDay: number) {
      const applicantDate = planDay <= 11 ? 8 : planDay;
      const applicantWins = applicantDate < otherDay || (applicantDate === otherDay && planDay < otherDay);
      return { applicantWins, support: (applicantWins ? planDay : otherDay) <= 10 };
    }
    const base = decide(arrival, 10);
    const late = decide(12, 10);
    return [base.applicantWins && base.support, !late.applicantWins && late.support, !decide(arrival, 8).applicantWins];
  }
  let writer!: TripleWriter;
  await advance(initialWorkflow(), a, [], async (role, input) => (writer = await scriptedModel(role, input) as TripleWriter));
  const seed = Array.from({ length: 20 }, (_, i) => String(i)).find(seed => selectMenu("011", seed) === "B")!;
  for (const [date, target, key] of [[11, "011", 4], [10, "111", 5]] as const) {
    const judgments = oracle(date);
    assert.equal(judgments.map(Number).join(""), target);
    writer.judgments.forEach((j, i) => { j.matches = judgments[i]; });
    const derived = materializeTriple(writer, seed, "ko")!;
    assert.equal(derived.key.index, key);
  }
});

test("actual pivotality differs from rule-level necessity, and pooled evidence cannot choose rivals", () => {
  const adopts = ([chair, left, right]: boolean[]) => chair && (left || right);
  const others = [true, true, true];
  const pivotal = (ballots: boolean[], person: number) => adopts(ballots) &&
    !adopts(ballots.map((vote, index) => index === person ? false : vote));
  assert.deepEqual(others.map((_, person) => pivotal(others, person)), [true, false, false]);
  assert.deepEqual(others.map((_, person) => pivotal([true, true, false], person)), [true, true, false]);
  assert.equal(adopts([true, false, true]), true);
  assert.equal(menuIndex("A", "101"), 3);
  const results = [[80, 60], [70, 70], [60, 80]];
  assert.deepEqual(results.map(([x, y]) => (x + y) / 2), [70, 70, 70]);
  assert.deepEqual(results.map(([x, y]) => [x > y, x === y]), [[true, false], [false, true], [false, false]]);
  assert.equal(menuIndex("B", "100"), 1);
});
