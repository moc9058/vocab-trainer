import { test } from "node:test";
import assert from "node:assert/strict";
import { acceptsLeetModel } from "./leet/assets.js";
import { assignmentRequest, generationRequest, resolve, resolveGeneration, profiles } from "./leet/catalog.js";
import { checkFinite, type Result } from "./leet/contracts.js";
import { advance, initialWorkflow, RoleContractError, type Model } from "./leet/controller.js";
import { printedProblem, render } from "./leet/render.js";
import { engineer, scriptedModel, source } from "../scripts/fixtures/leet-model.js";

const assignment = resolve({ category: "LR", profile: "LSAT_2025_04_LR1", skill: "dialogue" });
async function run(model: Model, a = assignment) {
  let state = initialWorkflow();
  for (let attempts = 0; attempts < 80; attempts++) {
    state = (await advance(state, a, [], model)).state;
    // Reconstitute the exact saved JSON on every stage, as a replacement worker does.
    state = JSON.parse(JSON.stringify(state));
    if (state.stage === "approved" || state.stage === "withheld") return state;
  }
  assert.fail("Controller never terminated");
}

test("the exact nine profiles resolve in both languages and keep section conventions separate", () => {
  for (const profile of profiles.values()) {
    for (const language of ["en", "ko"] as const) {
      const a = resolve({ profile: profile.id, language });
      assert.equal(a.profile, profile.id);
      assert.equal(a.format, profile.format);
      assert.equal(a.category, profile.category);
      assert.equal(a.adapted, language !== profile.default_language);
      assert.ok(a.items.length === 1 || a.items.every(i => i.set === a.set));
    }
  }
  const a = resolve({ category: "RC", format: "LSAT", language: "ko", profile: "LSAT_2025_04_RC", set: 2 });
  assert.equal(a.reading?.kind, "pair");
  assert.deepEqual(a.items.map(i => i.q), [7, 8, 9, 10, 11, 12, 13, 14]);
  const b = resolve({ category: "LR", format: "LEET", language: "en", profile: "LEET_2026_T", skill: "rules",
    difficulty: "medium", topic: "eligibility for archive access" });
  assert.deepEqual(b.items.map(({ q, mode, task }) => [q, mode, task]), [[1, "combination", "classify"]]);
  assert.equal(resolve({ profile: "LSAT_2025_04_RC", category: "LR" }).substituted, true);
  assert.throws(() => resolve({ profile: "LSAT_2025_04_RC", set: 99 }), /unknownSet/);
  assert.throws(() => resolve({ profile: "LEET_2026_U", mode: "full_exam" }), /unsupportedMode/);
  assert.equal(resolve(assignmentRequest.parse({ category: " 언어이해 " })).category, "RC");
  assert.throws(() => assignmentRequest.parse({ recent_history: [] }));
  assert.equal(resolve({}).format, "LSAT");
  assert.equal(resolve({ language: "ko", category: "RC" }).items.length, 3);
});

test("public generation chooses LEET profiles internally and defaults difficulty to medium", () => {
  for (const language of ["en", "ko"] as const) {
    for (const category of ["RC", "LR"] as const) {
      const a = resolveGeneration(generationRequest.parse({ language, category }));
      assert.equal(a.format, "LEET");
      assert.equal(a.language, language);
      assert.equal(a.difficulty, "medium");
      assert.equal(a.adapted, language === "en");
      assert.equal(a.profile, null);
      assert.equal(a.items.length, category === "RC" ? 3 : 1);
      assert.ok(profilesFor(category).some(pattern =>
        a.items.every(item => pattern.items.some(position => position.q === item.q && position.mode === item.mode))));
    }
  }
  assert.equal(resolveGeneration({ difficulty: "hard" }).difficulty, "hard");
  function profilesFor(category: "RC" | "LR") {
    return [...profiles.values()].filter(p => p.format === "LEET" && p.category === category);
  }
});

test("blind calls receive exactly one printed problem and final review runs even for identical polish", async () => {
  const calls: string[] = [];
  const state = await run(async (role, input) => {
    calls.push(role);
    if (role === "solver" || role === "adversary") {
      const p = input as ReturnType<typeof printedProblem>;
      assert.deepEqual(Object.keys(p), ["directions", "sections", "display", "statements", "choices"]);
      assert.equal(p.choices[0].label, "A");
      assert.equal(p.sections.length, 2);
      assert.ok(!JSON.stringify(p).includes("closest"));
    }
    if (role === "polisher") assert.deepEqual(Object.keys(input as object), ["directions", "passages", "items"]);
    if (role === "editor") assert.deepEqual(Object.keys(input as object), ["before", "after"]);
    return scriptedModel(role, input);
  });
  assert.equal(state.stage, "approved");
  const p = render(assignment, state.polished!);
  assert.equal(p.items[0].choices[1].text, "At noon");
  assert.deepEqual(calls, ["architect", "author", "engineer", "solver", "adversary", "polisher", "solver", "adversary", "keycheck", "editor"]);
});

test("duplicate options and missing citations exhaust local repairs before any paid review", async () => {
  let drafts = 0;
  const state = await run(async (role, input) => {
    assert.ok(role !== "solver" && role !== "adversary");
    const value = await scriptedModel(role, input);
    if (role === "engineer") {
      const block = value as Result<"engineer">;
      if (drafts++ === 0) block.items[0].choices[1] = block.items[0].choices[0];
      else block.keys[0].evidence[0].ref = "missing";
    }
    return value;
  });
  assert.equal(drafts, 3);
  assert.equal(state.stage, "withheld");
  assert.equal(state.defect?.code, "missingEvidence");
});

test("source rewrite and item rewrites persist across abstention, polish regression and adversarial ties", async () => {
  let authors = 0, adversaries = 0, polishes = 0, solvers = 0;
  const state = await run(async (role, payload) => {
    if (role === "author") {
      if (++authors === 1) {
        const broken = structuredClone(source);
        broken.anchors[0].ref = "unknown";
        return broken;
      }
    }
    if (role === "solver" && ++solvers === 1) return { index: null, confidence: 0, refs: [], reason: "Cannot decide." };
    if (role === "polisher" && ++polishes === 1) {
      const copy = structuredClone(payload) as ReturnType<typeof engineer>;
      copy.items[0].stem += " Never?";
      return copy;
    }
    if (role === "adversary" && ++adversaries === 3) {
      const verdict = await scriptedModel(role, payload) as Result<"adversary">;
      verdict.best = [1, 2];
      verdict.verdicts[0].defensible = true;
      return verdict;
    }
    return scriptedModel(role, payload);
  });
  assert.equal(state.stage, "withheld");
  assert.equal(state.sourceRewrites, 1);
  assert.equal(state.itemRewrites, 2);
  assert.equal(state.revision, 3);
});

test("malformed blind contracts halt and a final cross-item hint withholds the unit", async () => {
  await assert.rejects(run(async (role, input) => role === "solver" ? { index: 2 } : scriptedModel(role, input)), RoleContractError);
  const state = await run(async (role, input) => role === "editor" ?
    { defect: "item", reason: "A visible cue gives away the intended choice." } : scriptedModel(role, input));
  assert.equal(state.stage, "withheld");
  assert.equal(state.defect?.code, "editorDefect");
});

test("finite rule enumeration rejects impossible models and evaluates the actual quantifier", () => {
  type Model = NonNullable<Result<"engineer">["keys"][number]["finite"]>;
  const equals = (value: string) => ({ any: [{ variable: "slot", value, equal: true }] });
  const model: Model = { variables: [{ id: "slot", values: ["day", "night"] }], rules: [equals("day")],
    ruleRefs: ["s1"], quantifier: "cannot", predicates: [equals("night"), equals("day"), equals("night")].map(c => ({ clauses: [c] })) };
  assert.deepEqual(checkFinite(model), [true, false, true]);
  assert.equal(checkFinite({ ...model, rules: [...model.rules, equals("night")] }), null);
  assert.equal(checkFinite({ ...model, predicates: [{ clauses: [equals("unknown")] }] }), null);
});

test("combination mapping is derived from component judgments and LEET LR prints the stem first", async () => {
  const a = resolve({ category: "LR", format: "LEET", profile: "LEET_2026_T", language: "en", skill: "rules", difficulty: "medium" });
  let saw = false;
  const state = await run(async (role, payload) => {
    const value = await scriptedModel(role, payload);
    if (role === "engineer") {
      const block = value as Result<"engineer">;
      block.items[0].statements = [
        { label: "ㄱ", text: "It was placed at noon." },
        { label: "ㄴ", text: "It was placed at dawn." },
        { label: "ㄷ", text: "It was placed at dusk." },
      ];
      block.items[0].choices = [[], ["ㄱ"], ["ㄱ", "ㄴ"], ["ㄱ", "ㄷ"], ["ㄴ", "ㄷ"]]
        .map(subset => ({ text: "", subset })) as typeof block.items[0]["choices"];
      block.keys[0].judgments = block.items[0].statements.map(({ label }, i) =>
        ({ label, matches: i === 0, reason: i === 0 ? "The stated time." : "A different time.", refs: ["s1"] }));
    }
    if (role === "solver") {
      const p = payload as ReturnType<typeof printedProblem>;
      assert.ok("stem" in p.sections[0]);
      assert.equal(p.choices[1].label, "②");
      assert.equal(p.choices[1].text, "ㄱ");
      saw = true;
    }
    return value;
  }, a);
  assert.equal(state.stage, "approved");
  assert.ok(saw);
});

test("paired drills hide all other questions from blind reviews and require both readings", async () => {
  const a = resolve({ profile: "LSAT_2025_04_RC", language: "ko", set: 2 });
  let removed = 0, intact = 0;
  const state = await run(async (role, input) => {
    const output = await scriptedModel(role, input);
    if (role === "architect") (output as Result<"architect">).tasks[0].needsBoth = true;
    if (role === "author") {
      (output as Result<"author">).passages[0].label = "A";
      (output as Result<"author">).passages.push({ label: "B", blocks: [{ id: "s2", kind: "text", label: "", text: "The clock struck twelve." }] });
      (output as Result<"author">).anchors.push({ ref: "s2", quote: "The clock struck twelve.", role: "Report", speaker: "Narrator", limits: "A chime" });
    }
    if (role === "engineer") {
      const block = output as Result<"engineer">;
      block.keys[0].evidence.push({ ref: "s2", quote: "The clock struck twelve." });
    }
    if (role === "solver") {
      const p = input as ReturnType<typeof printedProblem>;
      assert.equal(p.choices.length, 5);
      assert.doesNotMatch(JSON.stringify(p), /"items"|"q7"|"q8"/);
      const passages = p.sections.find(section => "passages" in section)!.passages!;
      if (passages.length === 1) {
        removed++;
        return { index: null, confidence: 0, reason: "One text is insufficient.", refs: [] };
      }
      intact++;
    }
    return output;
  }, a);
  assert.equal(state.stage, "approved");
  assert.equal(intact, 16);
  assert.equal(removed, 4);
});

test("LEET accepts official release IDs and dated snapshots without permitting arbitrary aliases", () => {
  assert.equal(acceptsLeetModel("gpt-6.3-astra"), true);
  assert.equal(acceptsLeetModel("gpt-6.2-sol"), true);
  assert.equal(acceptsLeetModel("model-2026-09-01"), true);
  assert.equal(acceptsLeetModel("latest"), false);
  assert.equal(acceptsLeetModel(undefined), false);
});

test("index-keyed verdicts can arrive in any order without changing the printed choices", async () => {
  const state = await run(async (role, input) => {
    const result = await scriptedModel(role, input);
    if (role === "engineer") (result as Result<"engineer">).keys[0].verdicts.reverse();
    if (role === "adversary") (result as Result<"adversary">).verdicts.reverse();
    return result;
  });
  assert.equal(state.stage, "approved");
  assert.deepEqual(state.keys?.[0].verdicts.map(v => v.index), [1, 2, 3, 4, 5]);
  assert.equal(state.polished?.items[0].choices[1].text, "At noon");
});

test("single-stimulus layout and multiple verbatim anchors do not block the question stage", async () => {
  const a = resolveGeneration({ category: "LR", language: "ko", skill: "dialogue" });
  const result = await run(async (role, input) => {
    const output = await scriptedModel(role, input);
    if (role !== "author") return output;
    const stimulus = output as Result<"author">;
    stimulus.passages[0].label = "A";
    stimulus.anchors.push({ ...stimulus.anchors[0], quote: "at noon." });
    return stimulus;
  }, a);
  assert.equal(result.stage, "approved");
  assert.equal(result.sourceRewrites, 0);
  assert.equal(result.polished?.passages[0].label, "");
});
