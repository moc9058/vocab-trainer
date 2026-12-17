import type { Diagnostic, FiniteProof, Proof } from "../../src/leet/proof-contract.js";
import type { ProofPlan } from "../../src/leet/verify-proof.js";
import type { Operation } from "../../src/leet/lr-design.js";
import type { TripleWriter, Result } from "../../src/leet/contracts.js";
import { calculate, compare, condition, constant, event, logic, predicate, refs, rule, variable } from "./leet-proof-builders.js";

type Claim = Diagnostic["claim"];
type Draft = TripleWriter | (Result<"engineer"> & { contrast: TripleWriter["contrast"] });
type Judged = { claim: Claim; matches: boolean };

const graph = [
  [{ from: ["A", "B"], to: "C" }, { from: ["C", "D"], to: "E" }],
  [{ from: ["A"], to: "C" }, { from: ["B"], to: "C" }, { from: ["C", "D"], to: "E" }],
  [{ from: ["A", "B"], to: "E" }, { from: ["C", "D"], to: "E" }],
  [{ from: ["A", "B"], to: "C" }, { from: ["A", "D"], to: "E" }],
  [{ from: ["A", "B"], to: "C" }, { from: ["C"], to: "E" }, { from: ["D"], to: "E" }],
];
const graphText = (groups: typeof graph[number]) => groups.map(group => `(${group.from.join(" + ")}) → ${group.to}`).join("; ");
export const correctScriptedGraph = "(A + B) → C; (C + D) → E";

function finite(operation: Operation, rows: Judged[], negative: boolean): FiniteProof {
  const model: Omit<FiniteProof, "predicates"> = { method: "finite", version: 1, variables: [], permutations: [],
    expressions: [constant("zero", 0), constant("one", 1), constant("two", 2),
      compare("always", "eq", "one", "one")], rules: [rule("domain", "always")] };
  const expressions = model.expressions;
  if (operation === "procedure") {
    model.permutations.push({ positions: ["double", "add"], refs });
    expressions.push(constant("eight", 8), constant("ten", 10), constant("three", 3), constant("four", 4),
      compare("first", "lt", "double", "add"), compare("second", "gt", "double", "add"),
      calculate("twice", "multiply", "three", "two"), calculate("increment", "add", "three", "two"),
      event("slot1", "increment", "first", "twice"),
      calculate("afterAdd", "add", "slot1", "two"), calculate("afterDouble", "multiply", "slot1", "two"),
      event("slot2", "afterDouble", "first", "afterAdd"), compare("finish", "eq", "slot2", "eight"),
      calculate("start4Double", "multiply", "four", "two"), calculate("start4Add", "add", "four", "two"),
      event("hypotheticalSlot1", "start4Add", "first", "start4Double"),
      calculate("hypotheticalAdd", "add", "hypotheticalSlot1", "two"),
      calculate("hypotheticalDouble", "multiply", "hypotheticalSlot1", "two"),
      event("hypotheticalSlot2", "hypotheticalDouble", "first", "hypotheticalAdd"),
      compare("third", "eq", "hypotheticalSlot2", "ten"));
    model.rules.push(rule("publishedAmount", "finish"));
  } else if (operation === "quantities") {
    expressions.push(constant("todayDemand", 50), constant("todayCapacity", 40),
      constant("tomorrowDemand", 75), constant("tomorrowCapacity", 60), constant("twenty", 20), constant("five", 5),
      calculate("today", "min", "todayDemand", "todayCapacity"), calculate("tomorrow", "min", "tomorrowDemand", "tomorrowCapacity"),
      calculate("servedDifference", "subtract", "tomorrow", "today"), compare("first", "eq", "servedDifference", "twenty"),
      calculate("todayShare", "divide", "today", "todayDemand"), calculate("tomorrowShare", "divide", "tomorrow", "tomorrowDemand"),
      compare("second", "gt", "tomorrowShare", "todayShare"), calculate("todayMissed", "subtract", "todayDemand", "today"),
      calculate("tomorrowMissed", "subtract", "tomorrowDemand", "tomorrow"),
      calculate("missedDifference", "subtract", "tomorrowMissed", "todayMissed"), compare("third", "eq", "missedDifference", "five"));
  } else if (operation === "scientific_transfer") {
    model.variables.push(variable("power", [1, 2, 3]), variable("time", [1, 2, 3], "s"), variable("area", [1, 2, 3]));
    expressions.push(calculate("energy", "multiply", "time", "power"), calculate("density", "divide", "energy", "area"),
      calculate("power2", "multiply", "power", "two"), calculate("area2", "multiply", "area", "two"),
      calculate("energy2", "multiply", "time", "power2"), calculate("doubleEnergy", "multiply", "energy", "two"),
      compare("first", "eq", "energy2", "doubleEnergy"), calculate("density2", "divide", "energy2", "area2"),
      calculate("doubleDensity", "multiply", "density", "two"), compare("second", "eq", "density2", "doubleDensity"),
      calculate("newTime", "divide", "time", "two"), calculate("energy3", "multiply", "newTime", "power2"),
      calculate("density3", "divide", "energy3", "area2"), calculate("halfDensity", "divide", "density", "two"),
      compare("third", "eq", "density3", "halfDensity"));
  } else {
    model.variables.push(variable("leftRed", [0, 1]), variable("rightRed", [0, 1]));
    expressions.push(calculate("reds", "add", "leftRed", "rightRed"),
      compare("first", "ge", "reds", "one"), compare("second", "eq", "reds", "one"),
      compare("leftBlue", "eq", "leftRed", "zero"), compare("third", "eq", "rightRed", "one"));
    model.rules.push(rule("redRequired", "first"));
  }
  expressions.push(logic("noThird", "not", "third"), logic("noFirst", "not", "first"), logic("noSecond", "not", "second"),
    logic("onlySecond", "all", "second", "noFirst", "noThird"));
  const triple = rows.length === 3;
  const chosenTests = triple ? ["first", "second", "third"] :
    negative ? ["first", "second", "third", "always", "noSecond"] :
      ["first", "second", "noThird", "noFirst", "onlySecond"];
  return { ...model, predicates: rows.map(({ claim }, i) => {
    if (operation !== "finite_constraints") return predicate(claim, chosenTests[i]);
    // The compact fixture states the third inference as a conditional. Its
    // negation asks for a counterexample to that same conditional.
    if (i === 2) return predicate(claim, triple || negative ? "third" : "noThird",
      triple || negative ? "must" : "could", [condition("leftBlue")]);
    if (negative && i === 4) return predicate(claim, "noSecond", "could");
    return predicate(claim, chosenTests[i]);
  }) };
}

export function withScriptedProof(draft: Draft, operation: Operation, plan: ProofPlan, negative: boolean) {
  const triple = "kind" in draft;
  const rows: Judged[] = "kind" in draft ?
    draft.judgments.map(j => ({ claim: j.label as Claim, matches: j.matches === true })) :
    draft.keys[0].verdicts.map(v => ({ claim: String(v.index) as Claim, matches: v.matches }));
  const diagnostics: Diagnostic[] = draft.contrast.corrections.map(row => ({
    ...row, family: operation === "argument_graph" ? "dependency" : operation === "evidence" ? "comparison" : "scope",
  }));
  const generic = rows.map(row => ({ ...row, refs }));
  const c = draft.contrast;
  let proof: Proof;
  switch (plan.method) {
    case "finite":
      proof = finite(operation, rows, negative);
      break;
    case "viewpoints":
      proof = { method: "viewpoints", version: 1, cases: rows.map((row, i) => {
        const minAccepts = triple && i === 2 || row.matches;
        return { claim: row.claim, refs, context: i === 0 ? "Print P" : "Print Q",
          proposition: "The print is original.",
          commitments: [{ speaker: "Ara", status: i === 0 ? "accepts" : "rejects", refs },
            { speaker: "Min", status: "accepts", refs }],
          asks: i === 0 || minAccepts ? [{ speaker: "Min", status: "accepts" }] : [{ speaker: "Ara", status: "accepts" }] };
      }) };
      break;
    case "experiment":
      proof = { method: "experiment", version: 1, cases: rows.map((row, i) => ({
        claim: row.claim, refs, population: "Equal sized plots", baseline: "Evening", exposure: "Morning",
        control: "Other growing conditions held fixed", unit: "Wilted plants", timing: "At the end of the trial",
        comparison: i === 1 ? "Pooled count" : "Morning minus evening",
        observed: i === 2 ? "equal" : "lower", discriminates: i !== 1,
        predictions: [{ hypothesis: "H", predicts: "lower", refs }, { hypothesis: "J", predicts: "equal", refs }],
        asks: [{ hypothesis: i === 2 ? "J" : "H", effect: row.matches ? "strengthens" : i === 2 ? "weakens" : "strengthens" }],
      })) };
      // The fourth and fifth ordinary alternatives both reverse established claims.
      if (!triple && !negative) {
        proof.cases[3].observed = "equal";
        proof.cases[4].observed = "equal";
      }
      break;
    case "argument":
      proof = { method: "argument", version: 1, cases: generic.map(row => ({ ...row, premise: c.agreementCase,
        bridge: c.readings[0], conclusion: c.affectedJudgment, competingReading: c.readings[1], decisiveComparison: c.separatingCase })) };
      break;
    case "rules":
      proof = { method: "rules", version: 1, cases: generic.map(row => ({ ...row, case: c.agreementCase, triggeringFact: c.separatingCase,
        priority: c.readings[0], displacedRule: c.readings[1], remainingDuty: c.affectedJudgment, outcome: c.readings[0] })) };
      break;
    case "graph":
      if ("kind" in draft) throw new Error("Scripted graph requires direct choices.");
      draft.items[0].choices = graph.map(groups => ({ text: graphText(groups), subset: [] }));
      proof = { method: "graph", version: 1, propositions: [..."ABCDE"].map(id => ({ id, refs })),
        correct: graph[0], cases: generic.map((row, i) => ({ claim: row.claim, refs, groups: graph[i] })) };
      break;
  }
  return { ...draft, proof, diagnostics };
}
