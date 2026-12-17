import { z } from "zod";
import { exceptionalSchema } from "./exceptional.js";
import { diagnosticSchema, proofSchema } from "./proof-contract.js";

export const id = z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/);
export const operation = z.string().uuid();
export const choice = z.number().int().min(1).max(5);
const text = z.string().trim().min(1).max(2600);
const note = z.string().trim().min(1).max(750);
const references = z.array(id).min(1).max(16);
const statementLabels = ["ㄱ", "ㄴ", "ㄷ", "ㄹ"] as const;
const statements = z.array(z.strictObject({ label: z.enum(statementLabels), text })).max(4);
export const block = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("text"), id, label: z.string().max(60), text }),
  z.strictObject({ kind: z.literal("table"), id, label: note, columns: z.array(note).min(1).max(8),
    rows: z.array(z.strictObject({ id, cells: z.array(z.strictObject({ id, text: note })).min(1).max(8) })).min(1).max(20) }),
  z.strictObject({ kind: z.literal("diagram"), id, label: note, equivalent: text,
    nodes: z.array(z.strictObject({ id, text: note })).min(2).max(12),
    edges: z.array(z.strictObject({ id, from: id, to: id, text: note })).min(1).max(24) }),
]);
const passage = z.strictObject({ label: z.string().max(60), blocks: z.array(block).min(1).max(20) });
const option = z.strictObject({ text: z.string().max(1000), subset: z.array(z.enum(statementLabels)).max(4) });
export const itemSchema = z.strictObject({ id, stem: text, display: z.array(block).max(6), statements, choices: z.array(option).length(5) });
export const studentSchema = z.strictObject({ directions: note, passages: z.array(passage).min(1).max(2),
  items: z.array(itemSchema).min(1).max(8) });

const literal = z.strictObject({ variable: id, value: id, equal: z.boolean() });
const clauses = z.array(z.object({ any: z.array(literal).min(1).max(8) }).strict()).min(1).max(24);
const finite = z.strictObject({
  variables: z.array(z.strictObject({ id, values: z.array(id).min(2).max(8) })).min(1).max(8),
  rules: clauses, ruleRefs: references,
  quantifier: z.enum(["must", "could", "cannot"]),
  predicates: z.array(z.strictObject({ clauses })).min(3).max(5),
});
export const anchorSchema = z.strictObject({ ref: id, quote: note });
const judgments = z.array(z.strictObject({
  label: z.enum(statementLabels), matches: z.boolean(), reason: note, refs: references,
})).max(4);

export const keySchema = z.strictObject({
  itemId: id, index: choice, support: z.enum(["DIRECT", "INFERENCE"]),
  expected: note, evidence: z.array(anchorSchema).min(1).max(16),
  reason: note, closest: choice,
  verdicts: z.array(z.strictObject({ index: choice, matches: z.boolean(), reason: note, refs: references })).length(5),
  judgments,
  requiresFinite: z.boolean(), finite: finite.nullable(),
});

export const stimulusSchema = studentSchema.pick({ directions: true, passages: true });

const contrastSchema = z.strictObject({
  readings: z.array(note).length(2), agreementCase: note, separatingCase: note,
  changedFact: note, affectedJudgment: note, refs: references,
  closestMisconception: note,
  corrections: z.array(z.strictObject({
    claim: z.enum(["ㄱ", "ㄴ", "ㄷ", "1", "2", "3", "4", "5"]), correction: note, refs: references,
  })).max(5),
});
export const tripleWriterSchema = z.strictObject({
  kind: z.literal("standard_three"),
  directions: note.nullable(), passages: z.array(passage).max(1).nullable(),
  item: itemSchema.omit({ choices: true }),
  judgments: z.array(z.strictObject({
    label: z.enum(statementLabels), matches: z.boolean().nullable(), reason: note, refs: references,
  })).max(4),
  evidence: z.array(anchorSchema).min(1).max(16),
  requiresFinite: z.boolean(), finite: finite.nullable(),
  contrast: contrastSchema,
});

export const roleSchemas = {
  engineer: z.strictObject({
    directions: note.nullable(), passages: z.array(passage).max(2).nullable(),
    items: z.array(itemSchema).max(8), keys: z.array(keySchema).max(8),
  }),
  solver: z.strictObject({
    index: choice.nullable(), negative: z.boolean(), defensible: z.array(choice).max(5),
    defect: z.enum(["none", "source", "item"]), feedback: z.string().max(750),
    evidence: z.array(anchorSchema).max(16),
    verdicts: z.array(z.strictObject({
      index: choice, defensible: z.boolean(), reason: note, refs: z.array(id).max(16),
    })).length(5),
    judgments,
  }),
};
export const designedWriterSchema = roleSchemas.engineer.extend({ contrast: contrastSchema });
export type TripleWriter = z.infer<typeof tripleWriterSchema>;
export type Contrast = z.infer<typeof contrastSchema>;
const verificationFields = { proof: proofSchema, diagnostics: z.array(diagnosticSchema).max(5) };
export const verifiedTripleSchema = tripleWriterSchema.extend(verificationFields);
export const verifiedDesignedSchema = designedWriterSchema.extend(verificationFields);
export const exceptionalWriterSchema = verifiedDesignedSchema.extend({ response: exceptionalSchema });
export type WriterContract = "exceptional" | "standard_three" | "designed" | "legacy" | "verified_triple" | "verified_direct";
export const writerSchema = (contract: WriterContract) =>
  contract === "exceptional" ? exceptionalWriterSchema :
    contract === "verified_triple" ? verifiedTripleSchema :
    contract === "verified_direct" ? verifiedDesignedSchema :
    contract === "standard_three" ? tripleWriterSchema :
    contract === "designed" ? designedWriterSchema : roleSchemas.engineer;
export type Role = keyof typeof roleSchemas;
export type Result<R extends Role> = z.infer<typeof roleSchemas[R]>;
export type Student = z.infer<typeof studentSchema>;
export type Block = z.infer<typeof block>;
export type Key = z.infer<typeof keySchema>;

export function checkFinite(model: NonNullable<Key["finite"]>): { verified: boolean[]; feasible: number } | { field: string; feedback: string } {
  const domains = new Map(model.variables.map(variable => [variable.id, variable.values]));
  if (domains.size !== model.variables.length) return { field: "variables", feedback: "Declare each variable once." };
  const duplicate = model.variables.find(v => new Set(v.values).size !== v.values.length);
  if (duplicate) return { field: "variables", feedback: `Remove duplicate values from ${duplicate.id}.` };
  const size = model.variables.reduce((n, v) => n * v.values.length, 1);
  if (size > 4096) return { field: "variables", feedback: `The encoding has ${size} states. Use a smaller equivalent encoding or a simpler problem (limit 4,096).` };
  for (const [field, clauses] of [["rules", model.rules] as const,
    ...model.predicates.map((p, i) => [`predicates[${i}]`, p.clauses] as const)]) {
    for (const { any } of clauses) {
      for (const { variable, value } of any) {
        if (!domains.has(variable)) return { field, feedback: `Declare variable ${variable} or correct its reference.` };
        if (!domains.get(variable)!.includes(value)) return { field, feedback: `Value ${value} is outside the declared domain of ${variable}.` };
      }
    }
  }

  let states: Record<string, string>[] = [{}];
  for (const { id, values } of model.variables) states = states.flatMap(state => values.map(value => ({ ...state, [id]: value })));
  function satisfies(state: Record<string, string>, rules: typeof model.rules) {
    return rules.every(rule => rule.any.some(literal => (state[literal.variable] === literal.value) === literal.equal));
  }
  const feasible = states.filter(state => satisfies(state, model.rules));
  if (!feasible.length) return { field: "rules", feedback: "No state satisfies every rule. Reconcile the contradictory constraints." };
  const verified = model.predicates.map(predicate => {
    const matches = feasible.filter(state => satisfies(state, predicate.clauses)).length;
    switch (model.quantifier) {
      case "must": return matches === feasible.length;
      case "could": return matches > 0;
      case "cannot": return matches === 0;
    }
  });
  return { verified, feasible: feasible.length };
}

export function responseSchema(role: Role, contract: WriterContract = "legacy"): Record<string, unknown> {
  const raw = z.toJSONSchema(role === "engineer" ? writerSchema(contract) : roleSchemas.solver);
  const schema: unknown = JSON.parse(JSON.stringify(raw, (key, value) => {
    if (key === "$schema") return undefined;
    if (value && typeof value === "object" && Object.hasOwn(value, "const")) {
      const { const: literal, ...rest } = value;
      return { ...rest, enum: [literal] };
    }
    if (value && typeof value === "object" && Array.isArray(value.oneOf)) {
      const { oneOf, ...rest } = value;
      return { ...rest, anyOf: oneOf };
    }
    return value;
  }));
  return { name: role === "engineer" && contract !== "legacy" ? `leet_engineer_${contract}` : `leet_${role}`, strict: true, schema };
}
