import type { Atom, FiniteProof, Unit } from "../../src/leet/proof-contract.js";

export const refs = ["lr_source"];
export const value = (value: number | string, unit: Unit = "one"): Atom => ({ kind: "number", value: String(value), unit });
export const constant = (id: string, n: number | string, unit?: Unit): FiniteProof["expressions"][number] =>
  ({ id, op: "constant", value: value(n, unit) });
export const compare = (id: string, operator: "eq" | "ne" | "lt" | "le" | "gt" | "ge", left: string, right: string) =>
  ({ id, op: "compare" as const, operator, left, right });
export const calculate = (id: string, operator: "add" | "subtract" | "multiply" | "divide" | "min" | "max" | "mod",
  left: string, right: string) => ({ id, op: "calculate" as const, operator, left, right });
export const logic = (id: string, operator: "all" | "any" | "not" | "iff", ...args: string[]) =>
  ({ id, op: "logic" as const, operator, args });
export const event = (id: string, previous: string, when: string, next: string) =>
  ({ id, op: "event" as const, previous, when, next, refs });
export const variable = (id: string, numbers: (string | number)[], unit?: Unit) =>
  ({ id, values: numbers.map(n => value(n, unit)), refs });
export const rule = (id: string, test: string, kind: "rule" | "fact" = "rule") => ({ id, test, kind, refs });
export const condition = (test: string) => ({ test, refs });
export const predicate = (claim: FiniteProof["predicates"][number]["claim"], expression: string,
  quantifier: "must" | "could" | "cannot" | "undetermined" = "must",
  assumptions: FiniteProof["predicates"][number]["assumptions"] = [],
  replacements: FiniteProof["predicates"][number]["replacements"] = []): FiniteProof["predicates"][number] =>
  ({ claim, refs, assumptions, replacements, test: { kind: "boolean", expression, quantifier } });
