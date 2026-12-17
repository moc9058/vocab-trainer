import { verifyFinite, type FiniteResult } from "./finite-proof.js";
import type { Diagnostic, Proof } from "./proof-contract.js";
import type { Operation } from "./lr-design.js";

export type ProofMethod = Proof["method"];
const byOperation: Record<Operation, ProofMethod> = {
  rule_application: "rules", procedure: "finite", view_comparison: "viewpoints", argument_force: "argument",
  evidence: "experiment", finite_constraints: "finite", quantities: "finite", scientific_transfer: "finite",
  argument_graph: "graph",
};
const requiredFinite = new Set(["must", "could", "cannot", "logical_constraints", "truth_constraints",
  "numerical_constraints", "probability", "compare_calculations", "unit_conversion", "trace_procedure"]);

export function proofPlan(task: string, operation: Operation) {
  const method: ProofMethod = requiredFinite.has(task) ? "finite" : byOperation[operation];
  const activity = operation === "procedure" || task === "trace_procedure" ? "event" as const :
    operation === "quantities" || operation === "scientific_transfer" ? "arithmetic" as const :
      requiredFinite.has(task) && !["must", "could", "cannot", "logical_constraints", "truth_constraints"].includes(task) ? "numeric" as const : null;
  return { version: 1 as const, method, activity };
}
export type ProofPlan = ReturnType<typeof proofPlan>;
type QualitativeResult = { method: Exclude<ProofMethod, "finite">; predicates: { claim: string; matches: boolean }[] };
export type Verification = FiniteResult | QualitativeResult;

type Group = { from: string[]; to: string };
function graphSignature(groups: Group[], declared: Set<string>) {
  const normal = groups.map(({ from, to }) => {
    if (!declared.has(to) || from.some(id => !declared.has(id) || id === to) || new Set(from).size !== from.length) {
      throw new Error("Use distinct declared premises and conclusions in each support group.");
    }
    return JSON.stringify([[...from].sort(), to]);
  }).sort();
  if (new Set(normal).size !== normal.length) throw new Error("Do not duplicate support groups.");
  const active = new Set<string>();
  const done = new Set<string>();
  function visit(id: string) {
    if (active.has(id)) throw new Error("Support dependencies must be acyclic.");
    if (done.has(id)) return;
    active.add(id);
    groups.filter(group => group.to === id).forEach(group => group.from.forEach(visit));
    active.delete(id);
    done.add(id);
  }
  declared.forEach(visit);
  return normal.join("|");
}

export function verifyProof(proof: Proof, plan: ProofPlan, visible: ReadonlyMap<string, string>, claims: string[]): Verification {
  if (proof.version !== plan.version || proof.method !== plan.method) throw new Error(`Use the assigned ${plan.method} proof.`);
  if (proof.method === "finite") return verifyFinite(proof, visible, claims, plan.activity);
  if (proof.cases.map(row => row.claim).join() !== claims.join()) throw new Error("Record one case per printed claim in order.");
  const cited = (rows: { refs: string[] }[]) => {
    if (rows.some(row => row.refs.some(ref => !visible.has(ref)))) throw new Error("Cite visible evidence in each proof case.");
  };
  cited(proof.cases);
  let matches: boolean[];
  switch (proof.method) {
    case "rules":
    case "argument":
      // These rows document a reading; the independent prose solve is the semantic check.
      matches = proof.cases.map(row => row.matches);
      break;
    case "viewpoints":
      matches = proof.cases.map(row => {
        cited(row.commitments);
        const speakers = new Map(row.commitments.map(entry => [entry.speaker, entry.status]));
        if (speakers.size !== row.commitments.length || new Set(row.asks.map(entry => entry.speaker)).size !== row.asks.length ||
            row.asks.some(entry => !speakers.has(entry.speaker))) throw new Error("Resolve each cited viewpoint once in the same context.");
        return row.asks.every(entry => speakers.get(entry.speaker) === entry.status);
      });
      break;
    case "experiment":
      matches = proof.cases.map(row => {
        cited(row.predictions);
        const predictions = new Map(row.predictions.map(entry => [entry.hypothesis, entry.predicts]));
        if (predictions.size !== row.predictions.length || new Set(row.asks.map(entry => entry.hypothesis)).size !== row.asks.length ||
            row.asks.some(entry => !predictions.has(entry.hypothesis))) throw new Error("Predict the comparison separately for each named hypothesis.");
        return row.asks.every(entry => {
          const effect = !row.discriminates ? "neutral" :
            predictions.get(entry.hypothesis) === row.observed ? "strengthens" : "weakens";
          return entry.effect === effect;
        });
      });
      break;
    case "graph": {
      cited(proof.propositions);
      const declared = new Set(proof.propositions.map(p => p.id));
      if (declared.size !== proof.propositions.length) throw new Error("Declare each proposition once.");
      const correct = graphSignature(proof.correct, declared);
      const choices = proof.cases.map(row => graphSignature(row.groups, declared));
      if (new Set(choices).size !== choices.length) throw new Error("Graph options must express distinct dependencies.");
      matches = choices.map(graph => graph === correct);
      break;
    }
  }
  return { method: proof.method, predicates: claims.map((claim, i) => ({ claim, matches: matches[i] })) };
}

export function validDiagnostics(diagnostics: Diagnostic[], falseClaims: string[], visible: ReadonlyMap<string, string>) {
  return diagnostics.length === falseClaims.length &&
    new Set(diagnostics.map(row => row.claim)).size === diagnostics.length &&
    diagnostics.every(row => falseClaims.includes(row.claim) && row.refs.every(ref => visible.has(ref)));
}
