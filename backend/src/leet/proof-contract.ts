import { z } from "zod";

const id = z.string().regex(/^[A-Za-z0-9_-]{1,40}$/);
const text = z.string().trim().min(1).max(320);
const refs = z.array(z.string().regex(/^[A-Za-z0-9_-]{1,80}$/)).min(1).max(8);
export const claim = z.enum(["ㄱ", "ㄴ", "ㄷ", "1", "2", "3", "4", "5"]);
export const unit = z.enum(["one", "percent", "count", "m", "cm", "km", "s", "min", "h", "L", "mL",
  "USD", "cent", "count_per_min", "m_per_s", "L_per_min"]);
const exact = z.string().regex(/^-?(?:0|[1-9][0-9]{0,11})(?:\/[1-9][0-9]{0,11})?$/);
const number = z.strictObject({ value: exact, unit });
const atom = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("number"), ...number.shape }),
  z.strictObject({ kind: z.literal("symbol"), value: id }),
  z.strictObject({ kind: z.literal("bool"), value: z.boolean() }),
]);
const entry = { id };
const expression = z.discriminatedUnion("op", [
  z.strictObject({ ...entry, op: z.literal("constant"), value: atom }),
  z.strictObject({ ...entry, op: z.literal("calculate"), operator: z.enum(["add", "subtract", "multiply", "divide", "min", "max", "mod"]),
    left: id, right: id }),
  z.strictObject({ ...entry, op: z.literal("compare"), operator: z.enum(["eq", "ne", "lt", "le", "gt", "ge"]), left: id, right: id }),
  z.strictObject({ ...entry, op: z.literal("logic"), operator: z.enum(["all", "any", "not", "iff"]),
    args: z.array(id).min(1).max(8) }),
  z.strictObject({ ...entry, op: z.literal("round"), value: id, unit, places: z.number().int().min(0).max(6),
    mode: z.enum(["floor", "ceil", "half_away"]) }),
  z.strictObject({ ...entry, op: z.literal("event"), previous: id, when: id, next: id, refs }),
]);
const namedTest = z.strictObject({ id, test: id, kind: z.enum(["rule", "fact"]), refs });
const assumption = z.strictObject({ test: id, refs });
const replacement = assumption.extend({ fact: id });
const test = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("boolean"), expression: id, quantifier: z.enum(["must", "could", "cannot", "undetermined"]) }),
  z.strictObject({ kind: z.literal("extremum"), expression: id, quantifier: z.enum(["maximum", "minimum"]), expected: number }),
]);
export const finiteProof = z.strictObject({
  method: z.literal("finite"), version: z.literal(1),
  variables: z.array(z.strictObject({ id, values: z.array(atom).min(1).max(16), refs })).max(12),
  permutations: z.array(z.strictObject({ positions: z.array(id).min(2).max(7), refs })).max(3),
  expressions: z.array(expression).min(1).max(72),
  rules: z.array(namedTest).min(1).max(20),
  predicates: z.array(z.strictObject({
    claim, refs, assumptions: z.array(assumption).max(8), replacements: z.array(replacement).max(8), test,
  })).min(3).max(5),
});

const decision = { claim, refs };
const commitment = z.enum(["accepts", "rejects", "uncommitted", "inapplicable"]);
const direction = z.enum(["higher", "lower", "equal"]);
const ruleCase = z.strictObject({ ...decision, case: text, triggeringFact: text, priority: text,
  displacedRule: text.nullable(), remainingDuty: text, outcome: text, matches: z.boolean() });
const argumentCase = z.strictObject({ ...decision, premise: text, bridge: text, conclusion: text,
  competingReading: text, decisiveComparison: text, matches: z.boolean() });
const viewCase = z.strictObject({ ...decision, context: text, proposition: text,
  commitments: z.array(z.strictObject({ speaker: id, status: commitment, refs })).min(1).max(5),
  asks: z.array(z.strictObject({ speaker: id, status: commitment })).min(1).max(5),
});
const comparisonCase = z.strictObject({ ...decision, population: text, baseline: text, exposure: text,
  control: text, unit: text, timing: text, comparison: text, observed: direction,
  predictions: z.array(z.strictObject({ hypothesis: id, predicts: direction, refs })).min(1).max(4),
  asks: z.array(z.strictObject({ hypothesis: id, effect: z.enum(["strengthens", "weakens", "neutral"]) })).min(1).max(4),
  discriminates: z.boolean(),
});
const group = z.strictObject({ from: z.array(id).min(1).max(8), to: id });
const graphCase = z.strictObject({ ...decision, groups: z.array(group).min(1).max(12) });
export const proofSchema = z.discriminatedUnion("method", [
  finiteProof,
  z.strictObject({ method: z.literal("rules"), version: z.literal(1), cases: z.array(ruleCase).min(3).max(5) }),
  z.strictObject({ method: z.literal("argument"), version: z.literal(1), cases: z.array(argumentCase).min(3).max(5) }),
  z.strictObject({ method: z.literal("viewpoints"), version: z.literal(1), cases: z.array(viewCase).min(3).max(5) }),
  z.strictObject({ method: z.literal("experiment"), version: z.literal(1), cases: z.array(comparisonCase).min(3).max(5) }),
  z.strictObject({ method: z.literal("graph"), version: z.literal(1),
    propositions: z.array(z.strictObject({ id, refs })).min(2).max(12),
    correct: z.array(group).min(1).max(12), cases: z.array(graphCase).length(5) }),
]);
export const diagnosticSchema = z.strictObject({
  claim, family: z.enum(["scope", "priority", "time", "modality", "attribution", "comparison", "units",
    "threshold", "witness", "dependency", "premise", "other"]), correction: text, refs,
});

export type Proof = z.infer<typeof proofSchema>;
export type FiniteProof = z.infer<typeof finiteProof>;
export type Diagnostic = z.infer<typeof diagnosticSchema>;
export type Unit = z.infer<typeof unit>;
export type Atom = z.infer<typeof atom>;
