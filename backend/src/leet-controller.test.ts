import { test } from "node:test";
import assert from "node:assert/strict";
import { acceptsLeetModel, outputTokens } from "./leet/assets.js";
import { assignmentRequest, generationRequest, resolve, resolveGeneration, profiles, options } from "./leet/catalog.js";
import { checkFinite, type Result } from "./leet/contracts.js";
import { advance, initialWorkflow, RoleContractError, type Model, type Step } from "./leet/controller.js";
import { printedProblem } from "./leet/render.js";
import { scriptedModel, stems } from "../scripts/fixtures/leet-model.js";

const assignment = resolveGeneration({ category: "LR", skill: "dialogue" });
async function run(model: Model, a = assignment, checkpoint?: (step: Step) => void) {
  let state = initialWorkflow();
  for (let attempts = 0; attempts < 80; attempts++) {
    const step = await advance(state, a, [], model);
    checkpoint?.(step);
    state = step.state;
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

test("every advertised skill is resolvable in both languages", () => {
  const offered = options(true, true);
  assert.deepEqual(offered.profiles, []);
  for (const category of ["LR", "RC"] as const) {
    for (const skill of Object.keys(offered.skills[category])) {
      for (const language of ["en", "ko"] as const) {
        for (const mode of category === "RC" ? ["one_item", "one_set"] as const : ["one_item"] as const) {
          assert.ok(resolveGeneration({ category, language, skill, mode }).items.some(item => item.skill === skill));
        }
      }
    }
  }
});

for (const language of ["en", "ko"] as const) {
  for (const category of ["LR", "RC"] as const) {
    test(`Standard ${language} ${category} uses one writer and one blind call per item`, async () => {
      const a = resolveGeneration({ category, language, ...(category === "LR" ? { skill: "dialogue" } : {}) });
      const calls: string[] = [];
      let candidateSize = 0;
      const state = await run(async (role, input) => {
        calls.push(role);
        if (role === "solver") {
          const p = input as ReturnType<typeof printedProblem>;
          assert.deepEqual(Object.keys(p), ["directions", "sections", "display", "statements", "choices"]);
          assert.equal(p.choices[0].label, "①");
          assert.equal("stem" in p.sections[0], category === "LR");
          assert.doesNotMatch(JSON.stringify(p), /"keys"|"expected"|"itemId"|"verdicts"|"closest"/);
          assert.equal(stems[language].filter(stem => JSON.stringify(p).includes(stem)).length, 1);
        }
        const result = await scriptedModel(role, input);
        const bytes = Buffer.byteLength(JSON.stringify(result));
        if (role === "engineer") candidateSize = bytes;
        else if (language === "ko" && category === "RC") assert.ok(bytes < outputTokens.solver);
        return result;
      }, a);
      assert.equal(state.stage, "approved");
      assert.deepEqual(calls, ["engineer", ...a.items.map(() => "solver")]);
      assert.equal(state.printed?.language, language);
      assert.equal(state.approvals.length, a.items.length);
      assert.equal(state.printed?.items[0].choices[1].text, state.printed?.items[0].statements.length ? "ㄴ" : language === "ko" ? "정오" : "At noon");
      if (language === "ko" && category === "RC") {
        assert.ok(candidateSize < outputTokens.engineer);
        const block = state.printed?.passages[0].blocks[0];
        assert.ok(block?.kind === "text" && block.text.length >= 1_800 && block.text.length <= 2_200);
      }
    });
  }
}

test("one reading question costs two calls", async () => {
  const calls: string[] = [];
  const state = await run(async (role, input) => {
    calls.push(role);
    return scriptedModel(role, input);
  }, resolveGeneration({ category: "RC", mode: "one_item" }));
  assert.equal(state.stage, "approved");
  assert.deepEqual(calls, ["engineer", "solver"]);
});

test("normalize duplicate displays, ornamental labels and shuffled verdicts; use alternative solver evidence", async () => {
  const result = await run(async (role, input) => {
    if (role === "engineer") {
      const draft = await scriptedModel(role, input) as Result<"engineer">;
      draft.passages![0].label = "Ornamental";
      const block = draft.passages![0].blocks[0];
      draft.items[0].display.push(structuredClone(block));
      draft.passages![0].blocks.push({ kind: "text", id: "backup", label: "", text: "The ledger confirms noon." });
      draft.keys[0].evidence.push({ ref: "s1", quote: "at noon." });
      draft.keys[0].verdicts.reverse();
      return draft;
    }
    const solver = await scriptedModel(role, input) as Result<"solver">;
    solver.evidence = [{ ref: "backup", quote: "confirms noon." }];
    solver.verdicts[1].refs = ["backup"];
    solver.verdicts.reverse();
    return solver;
  });
  assert.equal(result.stage, "approved");
  assert.equal(result.printed?.passages[0].label, "");
  assert.deepEqual(result.printed?.items[0].display, []);
  assert.deepEqual(result.candidate?.keys[0].verdicts.map(v => v.index), [1, 2, 3, 4, 5]);
  assert.deepEqual(result.approvals[0].publishedKey.evidence, [{ ref: "backup", quote: "confirms noon." }]);
  assert.notEqual(result.candidate?.keys[0].reason, result.approvals[0].publishedKey.reason);
});

test("conflicting IDs and missing citations give scoped feedback and withhold", async () => {
  const state = await run(async (role, input) => {
    assert.equal(role, "engineer");
    const draft = await scriptedModel(role, input) as Result<"engineer">;
    const { repair } = input as { repair: { defect: { feedback: string } } | null };
    if (!repair) draft.items[0].display.push({ kind: "text", id: "s1", label: "", text: "Different." });
    else draft.keys[0].evidence[0].ref = "missing";
    return draft;
  }, assignment, step => {
    if (step.rejection?.rule === "conflictingDisplay") assert.match(step.rejection.feedback, /"s1"/);
  });
  assert.equal(state.stage, "withheld");
  assert.equal(state.itemRewrites, 2);
  assert.equal(state.defect?.rule, "invalidQuote");
  assert.match(state.defect?.feedback ?? "", /"missing"/);
});

test("correct choice length is an advisory", async () => {
  const a = { ...assignment, items: assignment.items.map(i => ({ ...i, mode: "direct" as const, negative: false })) };
  const state = await run(async (role, payload) => {
    const result = await scriptedModel(role, payload);
    if (role === "engineer") {
      const { choices } = (result as Result<"engineer">).items[0];
      choices[0].text = "At the moment of dawn";
      choices[1].text = "At noon, during the midday break in activity at the archive";
      choices[2].text = "At the first signs of dusk";
      choices[3].text = "At exactly midnight";
      choices[4].text = "At the first sign of sunrise";
    }
    return result;
  }, a, step => {
    if (step.evaluation) assert.ok(step.evaluation.advisories.includes("choiceLength"));
  });
  assert.equal(state.stage, "approved");
});

test("finite enumeration matches independent enumeration and identifies impossible or out-of-domain constraints", () => {
  type Finite = NonNullable<Result<"engineer">["keys"][number]["finite"]>;
  const equals = (variable: string, value: string) => ({ any: [{ variable, value, equal: true }] });
  const unique = ["a", "b", "c"].map(value => ({ any: ["x", "y"].map(variable => ({ variable, value, equal: false })) }));
  const model: Finite = {
    variables: ["x", "y"].map(id => ({ id, values: ["a", "b", "c"] })), rules: [...unique, equals("x", "a")],
    ruleRefs: ["s1"], quantifier: "must", predicates: [equals("x", "a"), equals("y", "b"), equals("y", "c")].map(c => ({ clauses: [c] })),
  };
  const schedules = ["a", "b", "c"].flatMap(x => ["a", "b", "c"].map(y => [x, y])).filter(([x, y]) => x === "a" && x !== y);
  assert.deepEqual(checkFinite(model), { feasible: schedules.length, verified: [
    schedules.every(([x]) => x === "a"), schedules.every(([, y]) => y === "b"), schedules.every(([, y]) => y === "c"),
  ] });
  assert.match(JSON.stringify(checkFinite({ ...model, rules: [...model.rules, equals("x", "c")] })), /No state/);
  assert.match(JSON.stringify(checkFinite({ ...model, rules: [equals("x", "unknown")] })), /outside the declared domain/);
  assert.match(JSON.stringify(checkFinite({ ...model, variables: Array.from({ length: 7 }, (_, i) => ({
    id: String(i), values: ["a", "b", "c", "d"],
  })) })), /16384 states/);
});

for (const defect of ["swap", "tie", "missing premise"] as const) {
  test(`blind review withholds ${defect} after the appropriate repair budget`, async () => {
    const a = { ...assignment, items: assignment.items.map(i => ({ ...i, mode: "direct" as const, negative: false })) };
    const state = await run(async (role, input) => {
      const result = await scriptedModel(role, input);
      if (role !== "engineer") return result;
      const draft = result as Result<"engineer">;
      const choices = draft.items[0].choices;
      if (defect === "swap") [choices[0], choices[1]] = [choices[1], choices[0]];
      if (defect === "tie") choices[0].text = choices[1].text + " exactly";
      if (defect === "missing premise") {
        const block = draft.passages![0].blocks[0];
        if (block.kind !== "text") assert.fail();
        block.text = "The archive opens at noon.";
        draft.keys[0].evidence[0].quote = "noon.";
      }
      return draft;
    }, a);
    assert.equal(state.stage, "withheld");
    assert.equal(state.defect?.stage, "answerDisputed");
    assert.equal(state.sourceRewrites, defect === "missing premise" ? 1 : 0);
    assert.equal(state.itemRewrites, defect === "missing premise" ? 0 : 2);
  });
}

for (const scope of ["item", "source"] as const) {
  test(`a ${scope} RC repair revokes only affected approvals across JSON checkpoints`, async () => {
    const a = resolveGeneration({ category: "RC" });
    const calls: string[] = [];
    let solves = 0;
    const state = await run(async (role, input) => {
      calls.push(role);
      const result = await scriptedModel(role, input);
      if (role === "engineer" && calls.length > 1) {
        const writer = result as Result<"engineer">;
        if (scope === "source") writer.directions += " Consider every detail.";
        else {
          assert.equal(writer.passages, null);
          assert.equal(writer.items.length, 1);
          writer.items[0].stem += " Use the passage.";
        }
      }
      if (role === "solver" && ++solves === 3) {
        const solver = result as Result<"solver">;
        solver.defect = scope;
        solver.feedback = "Clarify the deciding detail.";
      }
      return result;
    }, a, step => {
      if (step.rejection) assert.equal(step.state.approvals.length, scope === "source" ? 0 : 2);
    });
    assert.equal(state.stage, "approved");
    assert.deepEqual(calls, ["engineer", "solver", "solver", "solver", "engineer",
      ...(scope === "source" ? ["solver", "solver", "solver"] : ["solver"])]);
  });
}

test("malformed solver evidence never sends a sound item back to the writer", async () => {
  let writers = 0;
  await assert.rejects(run(async (role, input) => {
    const result = await scriptedModel(role, input);
    if (role === "engineer") writers++;
    if (role === "solver") (result as Result<"solver">).evidence[0].quote = "Invented fact";
    return result;
  }), RoleContractError);
  assert.equal(writers, 1);
});

test("LEET accepts official release IDs and dated snapshots without permitting arbitrary aliases", () => {
  assert.equal(acceptsLeetModel("gpt-6.3-astra"), true);
  assert.equal(acceptsLeetModel("gpt-6.2-sol"), true);
  assert.equal(acceptsLeetModel("model-2026-09-01"), true);
  assert.equal(acceptsLeetModel("latest"), false);
  assert.equal(acceptsLeetModel(undefined), false);
});

test("a required formal check blocks an invalid encoding before any solver call", async () => {
  const a = { ...assignment, items: assignment.items.map(i => ({ ...i, mode: "direct" as const, negative: false, task: "must" })) };
  let writes = 0;
  const state = await run(async (role, input) => {
    assert.equal(role, "engineer");
    const draft = await scriptedModel(role, input) as Result<"engineer">;
    if (writes++ === 0) return draft;
    const clauses = (value: string) => [{ any: [{ variable: "slot", value, equal: true }] }];
    draft.keys[0].finite = { variables: [{ id: "slot", values: ["day", "night"] }], rules: clauses("day"),
      ruleRefs: ["s1"], quantifier: "must", predicates: ["night", "day", "evening", "night", "night"].map(value => ({ clauses: clauses(value) })) };
    return draft;
  }, a, step => {
    if (!step.rejection) assert.fail();
    if (writes === 1) assert.equal(step.rejection.rule, "missingFiniteModel");
    else {
      assert.equal(step.rejection.field, "key.finite.predicates[2]");
      assert.match(step.rejection.feedback, /evening.*slot/);
    }
  });
  assert.equal(state.stage, "withheld");
});

test("a scope violation cannot replace frozen directions during an item repair", async () => {
  const state = await run(async (role, input) => {
    const result = await scriptedModel(role, input);
    if (role === "engineer") {
      const draft = result as Result<"engineer">;
      if (draft.directions === null) draft.directions = "Changed outside the requested scope.";
      else draft.keys[0].evidence[0].ref = "missing";
    }
    return result;
  });
  assert.equal(state.defect?.rule, "scopeViolation");
  assert.equal(state.candidate?.directions, "Select the best response.");
  assert.equal(state.itemRewrites, 2);
});
