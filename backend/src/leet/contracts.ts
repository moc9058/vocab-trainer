import { z } from "zod";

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
const passage = z.strictObject({ label: z.enum(["", "A", "B"]), blocks: z.array(block).min(1).max(20) });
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
export const keySchema = z.strictObject({
  itemId: id, index: choice, support: z.enum(["DIRECT", "INFERENCE"]),
  expected: note, evidence: z.array(anchorSchema).min(1).max(16),
  reason: note, closest: choice,
  verdicts: z.array(z.strictObject({ index: choice, matches: z.boolean(), reason: note, refs: references })).length(5),
  judgments: z.array(z.strictObject({ label: z.enum(statementLabels), matches: z.boolean(), reason: note, refs: references })).max(4),
  finite: finite.nullable(),
});

export const roleSchemas = {
  architect: z.strictObject({ structure: text, constraints: text, tasks: z.array(z.strictObject({
    itemId: id, design: note, proof: note, competing: note, distinction: note, needsBoth: z.boolean(), finite: z.boolean(),
  })).min(1).max(8) }),
  author: z.strictObject({ directions: note, passages: z.array(passage).min(1).max(2),
    anchors: z.array(z.strictObject({ ref: id, quote: note, role: note, speaker: note, limits: note })).min(1).max(60) }),
  engineer: z.strictObject({ keys: z.array(keySchema).min(1).max(8), items: z.array(itemSchema).min(1).max(8) }),
  solver: z.strictObject({ index: choice.nullable(), confidence: z.number().min(0).max(1), refs: z.array(id).max(16), reason: note }),
  adversary: z.strictObject({ best: z.array(choice).max(5), verdicts: z.array(z.strictObject({
    index: choice, defensible: z.boolean(), reason: note, refs: z.array(id).max(16),
  })).length(5), defect: z.enum(["none", "source", "item"]), reason: note }),
  polisher: studentSchema,
  keycheck: z.strictObject({ defect: z.enum(["none", "source", "item"]), reason: note }),
  editor: z.strictObject({ defect: z.enum(["none", "source", "item"]), reason: note }),
};
export type Role = keyof typeof roleSchemas;
export type Result<R extends Role> = z.infer<typeof roleSchemas[R]>;
export type Student = z.infer<typeof studentSchema>;
export type Block = z.infer<typeof block>;
export type Key = z.infer<typeof keySchema>;

export function checkFinite(model: NonNullable<Key["finite"]>): boolean[] | null {
  const domains = new Map(model.variables.map(variable => [variable.id, variable.values]));
  if (domains.size !== model.variables.length || model.variables.some(v => new Set(v.values).size !== v.values.length) ||
      model.variables.reduce((n, v) => n * v.values.length, 1) > 4096) return null;
  const allClauses = [model.rules, ...model.predicates.map(p => p.clauses)].flat();
  if (allClauses.some(clause => clause.any.some(l => !domains.get(l.variable)?.includes(l.value)))) return null;

  let states: Record<string, string>[] = [{}];
  for (const { id, values } of model.variables) states = states.flatMap(state => values.map(value => ({ ...state, [id]: value })));
  function satisfies(state: Record<string, string>, rules: typeof model.rules) {
    return rules.every(rule => rule.any.some(literal => (state[literal.variable] === literal.value) === literal.equal));
  }
  const feasible = states.filter(state => satisfies(state, model.rules));
  if (!feasible.length) return null;
  return model.predicates.map(predicate => {
    const matches = feasible.filter(state => satisfies(state, predicate.clauses)).length;
    switch (model.quantifier) {
      case "must": return matches === feasible.length;
      case "could": return matches > 0;
      case "cannot": return matches === 0;
    }
  });
}

export function responseSchema(role: Role): Record<string, unknown> {
  const raw = z.toJSONSchema(roleSchemas[role]);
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
  return { name: `leet_${role}`, strict: true, schema };
}
