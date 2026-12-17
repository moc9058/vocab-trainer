import { test } from "node:test";
import assert from "node:assert/strict";
import { calculate, compare, condition, constant, event, logic, predicate, refs, rule, variable } from "../scripts/fixtures/leet-proof-builders.js";
import { finiteLimits, verifyFinite } from "./leet/finite-proof.js";
import { finiteProof, type FiniteProof, type Proof } from "./leet/proof-contract.js";
import { proofPlan, verifyProof } from "./leet/verify-proof.js";
import { menuIndex } from "./leet/menus.js";

const source = new Map([["lr_source", "Synthetic problem and its visible conditions."]]);
const labels = ["ㄱ", "ㄴ", "ㄷ"] as const;
const optionIds = ["1", "2", "3", "4", "5"] as const;
const check = (proof: FiniteProof) => verifyFinite(finiteProof.parse(proof), source, proof.predicates.map(row => row.claim));
const bits = (result: ReturnType<typeof check>) => result.predicates.map(row => Number(row.matches)).join("");
const base = (): FiniteProof => ({ method: "finite", version: 1, variables: [], permutations: [], expressions: [
  constant("zero", 0), constant("one", 1), constant("two", 2), compare("yes", "eq", "one", "one"),
], rules: [rule("tautology", "yes")], predicates: labels.map(label => predicate(label, "yes")) });

test("mixed branch quantifiers, counts and extrema match an independently enumerated oracle", () => {
  for (let width = 3; width <= 8; width++) {
    const domain = Array.from({ length: width }, (_, i) => i);
    const model = base();
    model.variables = [variable("x", domain), variable("y", domain)];
    model.expressions.push(constant("end", width - 1), compare("ordered", "le", "x", "y"),
      compare("xOne", "eq", "x", "one"), compare("xLast", "eq", "x", "end"), compare("yTwo", "eq", "y", "two"),
      compare("yZero", "eq", "y", "zero"));
    model.rules.push(rule("order", "ordered"), rule("fixed", "xOne", "fact"));
    model.predicates = [
      predicate("1", "yTwo", "must", [], [{ ...condition("xLast"), fact: "fixed" }]),
      predicate("2", "yTwo", "could"), predicate("3", "yZero", "cannot"), predicate("4", "yTwo", "undetermined"),
      { claim: "5", refs, assumptions: [], replacements: [], test: { kind: "extremum", expression: "y",
        quantifier: "maximum", expected: { value: String(width - 1), unit: "one" } } },
    ];
    const original: number[] = [];
    const branch: number[] = [];
    for (const x of domain) {
      for (const y of domain) {
        if (x === 1 && x <= y) original.push(y);
        if (x === width - 1 && x <= y) branch.push(y);
      }
    }
    const checked = check(model);
    assert.equal(checked.base, original.length);
    assert.deepEqual(checked.predicates.map(row => row.matches), [
      branch.every(y => y === 2), original.includes(2), !original.includes(0),
      original.includes(2) && original.some(y => y !== 2), Math.max(...original) === width - 1,
    ]);
    assert.deepEqual(checked.predicates.map(row => row.live), [branch.length, ...Array(4).fill(original.length)]);
    assert.equal(checked.predicates[1].witness?.y, "2");
    assert.equal(checked.predicates[4].bound?.value, String(width - 1));
    assert.equal(checked.predicates[3].counterexample?.y, "1");
    const optimum = model.predicates[4].test;
    if (optimum.kind !== "extremum") throw new Error("Expected an extremum");
    optimum.quantifier = "minimum";
    optimum.expected.value = "2";
    const failedMinimum = check(model).predicates[4];
    assert.equal(failedMinimum.matches, false);
    assert.equal(failedMinimum.witness?.y, "2");
    assert.equal(failedMinimum.counterexample?.y, "1");
  }
});

test("vacuous branches, broken references, bad units and unsafe arithmetic fail before release", () => {
  const model = base();
  model.expressions.push(compare("no", "eq", "one", "zero"));
  assert.throws(() => check({ ...model, rules: [rule("impossible", "no")] }), /base facts/);
  model.predicates[0] = predicate("ㄱ", "no", "cannot", [condition("no")]);
  assert.throws(() => check(model), /impossible antecedent/);
  model.predicates[0] = predicate("ㄱ", "no", "cannot");
  assert.equal(check(model).predicates[0].matches, true);
  model.predicates[0].replacements = [{ fact: "tautology", test: "yes", refs }];
  assert.throws(() => check(model), /explicitly named base fact/);
  model.predicates[0].replacements = [];
  assert.throws(() => check({ ...model, variables: [variable("z", [1, 1])] }), /duplicate domain/);
  assert.throws(() => check({ ...model, variables: [variable("z", [1]), variable("z", [2])] }), /identifiers/);
  assert.throws(() => check({ ...model, rules: [rule("missing", "unbound")] }), /earlier expression/);
  assert.throws(() => check({ ...model, rules: [{ ...rule("missing", "yes"), refs: ["gone"] }] }), /visible/);
  model.expressions.push(constant("length", 1, "m"), constant("time", 1, "s"));
  assert.throws(() => check({ ...model, expressions: [...model.expressions, compare("badUnits", "eq", "length", "time")] }), /same kind and units/);
  model.expressions.push(calculate("badDivision", "divide", "one", "zero"), compare("divideTest", "eq", "badDivision", "one"));
  model.predicates[0] = predicate("ㄱ", "divideTest");
  assert.throws(() => check(model), /Division by zero/);
  assert.throws(() => check({ ...model, expressions: [...model.expressions, { id: "bad", op: "eval" }] } as FiniteProof), /Invalid discriminator/);
  assert.throws(() => verifyFinite(base(), source, ["ㄴ", "ㄱ", "ㄷ"]), /printed claim in order/);
  const unused = base();
  unused.expressions.push(event("unusedEvent", "one", "yes", "two"));
  assert.throws(() => verifyFinite(unused, source, [...labels], "event"), /assigned event operations/);
});

test("retains the 4,096 ceiling, bounds dependencies and handles exact conversion and rounding", () => {
  const model = base();
  for (const id of ["a", "b", "c", "d"]) model.variables.push(variable(id, [0, 1, 2, 3, 4, 5, 6, 7]));
  assert.equal(check(model).raw, 4096);
  model.variables.push(variable("e", [0, 1]));
  assert.throws(() => check(model), /4,096/);
  assert.equal(finiteLimits.branchStates, 6 * 4096);
  const deep = base();
  for (let i = 0; i <= finiteLimits.depth; i++) deep.expressions.push(logic(`depth${i}`, "not", i === 0 ? "yes" : `depth${i - 1}`));
  assert.throws(() => check(deep), /nested expressions/);
  const units = base();
  units.expressions.push(constant("length", "121/2", "cm"), constant("half", "3/5", "m"),
    constant("cents", "105/2", "cent"), constant("roundedValue", "53/100", "USD"),
    { id: "rounded", op: "round", value: "cents", unit: "cent", places: 0, mode: "half_away" },
    compare("around", "gt", "length", "half"), compare("roundedSame", "eq", "rounded", "roundedValue"),
    constant("centimeters", 60, "cm"), compare("threshold", "ge", "centimeters", "half"),
    compare("strictThreshold", "gt", "centimeters", "half"));
  units.predicates = [predicate("1", "around"), predicate("2", "roundedSame"), predicate("3", "threshold"),
    predicate("4", "strictThreshold")];
  assert.equal(bits(check(units)), "1110");
});

test("§9.1 changes one date and one irrelevant fact, with an exact independent cutoff oracle", () => {
  const model = base();
  model.variables = [variable("plan", [10, 11, 12]), variable("other", [8, 10]), variable("paperWeight", [1, 2])];
  model.expressions.push(...[8, 9, 10, 11, 12].map(n => constant(`d${n}`, n)),
    calculate("correctBy", "add", "d9", "two"), compare("timely", "le", "plan", "correctBy"),
    event("filing", "plan", "timely", "d8"),
    compare("earlier", "lt", "filing", "other"), compare("sameDate", "eq", "filing", "other"),
    compare("earlierPlan", "lt", "plan", "other"), logic("tieWins", "all", "sameDate", "earlierPlan"),
    logic("applicantWins", "any", "earlier", "tieWins"), logic("otherWins", "not", "applicantWins"),
    compare("arrived", "le", "plan", "d10"), compare("otherArrived", "le", "other", "d10"),
    logic("onePasses", "all", "applicantWins", "arrived"), logic("otherPasses", "all", "otherWins", "otherArrived"),
    compare("plan11", "eq", "plan", "d11"), compare("plan12", "eq", "plan", "d12"),
    compare("plan10", "eq", "plan", "d10"), compare("other10", "eq", "other", "d10"), compare("other8", "eq", "other", "d8"),
    compare("light", "eq", "paperWeight", "one"), compare("heavy", "eq", "paperWeight", "two"));
  model.rules.push(rule("correctionDate", "plan11", "fact"), rule("otherDate", "other10", "fact"),
    rule("paper", "light", "fact"));
  model.predicates = [predicate("ㄱ", "onePasses"), predicate("ㄴ", "otherPasses", "must", [], [{ fact: "correctionDate", ...condition("plan12") }]),
    predicate("ㄷ", "otherWins", "must", [], [{ fact: "otherDate", ...condition("other8") }])];
  const original = check(model);
  assert.equal(bits(original), "011");
  assert.equal(menuIndex("B", "011"), 4);
  model.rules.find(row => row.id === "paper")!.test = "heavy";
  assert.equal(bits(check(model)), "011");
  model.rules.find(row => row.id === "correctionDate")!.test = "plan10";
  assert.equal(bits(check(model)), "111");
  assert.equal(menuIndex("B", "111"), 5);
});

test("§9.2 and §9.3 distinguish criteria and evaluate both predicted comparisons", () => {
  const view: Proof = { method: "viewpoints", version: 1, cases: labels.map((claim, i) => ({ claim, refs,
    context: i === 2 ? "Reviewer C withheld approval" : "All approved",
    proposition: i === 0 ? "A qualifies as decision-maker" : "B qualifies as decision-maker",
    commitments: [{ speaker: "form", status: i === 0 ? "accepts" : "rejects", refs },
      { speaker: "effect", status: i === 1 ? "rejects" : "accepts", refs },
      { speaker: "proposal", status: "accepts", refs }],
    asks: i === 0 ? [{ speaker: "form", status: "accepts" }, { speaker: "effect", status: "accepts" }] :
      i === 1 ? [{ speaker: "proposal", status: "accepts" }, { speaker: "effect", status: "accepts" }] :
        [{ speaker: "form", status: "rejects" }, { speaker: "effect", status: "accepts" }],
  })) };
  assert.deepEqual(verifyProof(view, proofPlan("debate", "view_comparison"), source, [...labels]).predicates.map(p => p.matches), [true, false, true]);
  assert.equal(menuIndex("A", "101"), 3);
  const scores = [[80, 60], [70, 70], [60, 80]];
  assert.deepEqual(scores.map(([x, y]) => (x + y) / 2), [70, 70, 70]);
  const evidence: Proof = { method: "experiment", version: 1, cases: labels.map((claim, i) => ({
    claim, refs, population: "Equal groups", baseline: "Guided", exposure: "Choice", control: "Equal time and route",
    unit: "Percent correct", timing: "Following day", comparison: "Choice minus guided",
    observed: i === 0 ? "higher" : i === 1 ? "equal" : "lower", discriminates: i !== 1,
    predictions: [{ hypothesis: "A", predicts: "higher", refs }, { hypothesis: "B", predicts: "equal", refs }],
    asks: i === 1 ? [{ hypothesis: "A", effect: "strengthens" }] :
      [{ hypothesis: "A", effect: i === 0 ? "strengthens" : "weakens" }, { hypothesis: "B", effect: i === 0 ? "weakens" : "strengthens" }],
  })) };
  const proof = verifyProof(evidence, proofPlan("evaluate_experiment", "evidence"), source, [...labels]);
  assert.deepEqual(proof.predicates.map(p => p.matches), [true, false, false]);
  assert.equal(menuIndex("B", "100"), 1);
  evidence.cases[2].asks[1].effect = "weakens";
  assert.equal(verifyProof(evidence, proofPlan("evaluate_experiment", "evidence"), source, [...labels]).predicates[2].matches, true);
});

test("§9.4 permutation rules preserve the six independent solutions and the negative key", () => {
  const model = base();
  model.permutations = [{ positions: [..."ABCDE"], refs }];
  model.expressions.push(...[3, 4, 5].map(n => constant(`n${n}`, n)),
    compare("aBeforeC", "lt", "A", "C"), compare("cBeforeD", "lt", "C", "D"),
    calculate("cNext", "add", "C", "one"), calculate("dNext", "add", "D", "one"),
    compare("cThenD", "eq", "cNext", "D"), compare("dThenC", "eq", "dNext", "C"), logic("touching", "any", "cThenD", "dThenC"),
    compare("bNotFirst", "ne", "B", "one"), compare("eBeforeD", "lt", "E", "D"),
    compare("bBeforeA", "lt", "B", "A"), logic("iff", "iff", "bBeforeA", "cBeforeD"),
    compare("aThird", "eq", "A", "n3"), compare("bSecond", "eq", "B", "two"), compare("bLast", "eq", "B", "n5"),
    compare("eFirst", "eq", "E", "one"), compare("cFourth", "eq", "C", "n4"), compare("dFourth", "eq", "D", "n4"),
    compare("bBeforeD", "lt", "B", "D"));
  model.rules = ["aBeforeC", "touching", "bNotFirst", "eBeforeD", "iff"].map((r, i) => rule(`r${i}`, r));
  model.predicates = [
    predicate("1", "bSecond", "must", [condition("aThird")]), predicate("2", "bLast", "could"),
    predicate("3", "cFourth", "must", [condition("eFirst")]), predicate("4", "eFirst", "must", [condition("cBeforeD")]),
    predicate("5", "bBeforeD", "must", [condition("dFourth")]),
  ];
  const expand = (remaining: string): string[] => remaining ? [...remaining].flatMap(letter =>
    expand(remaining.replace(letter, "")).map(tail => letter + tail)) : [""];
  const independently = expand("ABCDE").filter(order => {
    const [a, b, c, d, e] = [..."ABCDE"].map(letter => order.indexOf(letter));
    return a < c && Math.abs(c - d) === 1 && b !== 0 && e < d && (b < a) === (c < d);
  });
  assert.deepEqual(independently, ["ABEDC", "AEBDC", "AEDCB", "EABDC", "EADCB", "EBACD"]);
  const checked = check(model);
  assert.equal(checked.base, independently.length);
  assert.equal(bits(checked), "11011");
  assert.equal(checked.predicates.find(row => !row.matches)?.claim, "3");
  const witness = checked.predicates[2].counterexample!;
  assert.equal(witness.E, "1");
  assert.notEqual(witness.C, "4");
  assert.ok(independently.includes(Object.keys(witness).sort((a, b) => Number(witness[a]) - Number(witness[b])).join("")));
});

test("§9.5 joint support normalizes group order and detects splits and changed dependencies", () => {
  const g = (from: string, to: string) => ({ from: from.split(""), to });
  const correct = [g("ab", "c"), g("de", "f"), g("cfg", "h")];
  const proof: Proof = { method: "graph", version: 1, propositions: [..."abcdefgh"].map(id => ({ id, refs })), correct,
    cases: [
      [g("a", "c"), g("b", "c"), ...correct.slice(1)], [g("ed", "f"), g("gfc", "h"), g("ba", "c")],
      [g("ab", "c"), g("de", "f"), g("bfg", "h")], [g("ab", "c"), g("de", "f"), g("c", "h"), g("fg", "h")],
      [g("ab", "c"), g("de", "f"), g("cf", "h")],
    ].map((groups, i) => ({ claim: optionIds[i], refs, groups })),
  };
  assert.deepEqual(verifyProof(proof, proofPlan("map_argument", "argument_graph"), source, [...optionIds]).predicates
    .map(row => row.matches), [false, true, false, false, false]);
  proof.cases[0].groups.push(g("h", "a"));
  assert.throws(() => verifyProof(proof, proofPlan("map_argument", "argument_graph"), source, [...optionIds]), /acyclic/);
});

test("§9.6 cap and denominator changes use independent case assignments", () => {
  const model = base();
  model.variables = [variable("rate", [6, 12]), variable("duration", [5, 10]), variable("cells", [4, 8])];
  model.expressions.push(...[4, 5, 6, 8, 10, 12, 24].map(n => constant(`n${n}`, n)),
    compare("rate6", "eq", "rate", "n6"), compare("rate12", "eq", "rate", "n12"),
    compare("time10", "eq", "duration", "n10"), compare("time5", "eq", "duration", "n5"),
    compare("cells4", "eq", "cells", "n4"), compare("cells8", "eq", "cells", "n8"),
    calculate("offered", "multiply", "rate", "duration"), calculate("cap", "multiply", "cells", "n12"),
    calculate("amount", "min", "offered", "cap"), calculate("share", "divide", "amount", "offered"),
    constant("startShare", "4/5"), constant("doubleShare", "8/5"), compare("doubles", "eq", "share", "doubleShare"),
    compare("unchanged", "eq", "share", "startShare"), compare("moreThanHalf", "gt", "amount", "n24"));
  model.rules = [rule("rateFact", "rate6", "fact"), rule("durationFact", "time10", "fact"), rule("cellsFact", "cells4", "fact")];
  model.predicates = [
    predicate("ㄱ", "doubles", "must", [], [{ fact: "cellsFact", ...condition("cells8") }]),
    predicate("ㄴ", "unchanged", "must", [], [{ fact: "cellsFact", ...condition("cells8") }, { fact: "rateFact", ...condition("rate12") }]),
    predicate("ㄷ", "moreThanHalf", "must", [], [{ fact: "durationFact", ...condition("time5") }]),
  ];
  const amount = (rate: number, duration: number, cells: number) => Math.min(rate * duration, 12 * cells);
  assert.deepEqual([amount(6, 10, 8) / 60 === 1.6, amount(12, 10, 8) / 120 === 0.8, amount(6, 5, 4) > 24], [false, true, true]);
  assert.equal(bits(check(model)), "011");
  assert.equal(menuIndex("A", "011"), 4);
  assert.equal(menuIndex("C", "011"), null);
});

test("§10 parity rules select only CDE and CEFG", () => {
  const model = base();
  model.variables = [..."ABCDEFG"].map(letter => variable(letter, [0, 1]));
  for (const [i, letters] of ["ABC", "ABCE", "ACDF", "BDEG", "CEFG"].entries()) {
    let total = "zero";
    for (const [j, letter] of [...letters].entries()) {
      const id = `sum${i}_${j}`;
      model.expressions.push(calculate(id, "add", total, letter));
      total = id;
    }
    const residue = `residue${i}`;
    model.expressions.push(calculate(residue, "mod", total, "two"),
      compare(`constraint${i}`, "eq", i === 0 ? total : residue, i === 0 ? "one" : "zero"));
    model.rules.push(rule(`parity${i}`, `constraint${i}`));
  }
  model.expressions.push(compare("aOff", "eq", "A", "zero"), compare("dOn", "eq", "D", "one"),
    compare("fOn", "eq", "F", "one"), compare("gOn", "eq", "G", "one"));
  model.predicates = [predicate("ㄱ", "aOff"), predicate("ㄴ", "dOn", "could"),
    predicate("ㄷ", "gOn", "must", [condition("fOn")])];
  const selects = ["CDE", "CEFG"];
  const oracle = Array.from({ length: 128 }, (_, mask) => [..."ABCDEFG"].filter((_, i) => mask & 1 << i).join(""))
    .filter(set => [..."ABC"].filter(c => set.includes(c)).length === 1 &&
      ["ABCE", "ACDF", "BDEG", "CEFG"].every(group => [...group].filter(c => set.includes(c)).length % 2 === 0));
  assert.deepEqual(oracle.sort(), selects);
  const checked = check(model);
  assert.equal(checked.base, 2);
  assert.equal(bits(checked), "111");
  const named = checked.predicates[1].witness!;
  assert.equal(Object.keys(named).filter(letter => named[letter] === "1").sort().join(""), "CDE");
});
