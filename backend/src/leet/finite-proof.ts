import { calculate, combineDimension, compare, numberValue, quantity, round, sameDimension, show,
  type Dimension, type Quantity, type Value } from "./exact.js";
import type { Atom, FiniteProof } from "./proof-contract.js";

export const finiteLimits = { states: 4096, branchStates: 24_576, expressions: 72, depth: 20,
  evaluations: 1_000_000, milliseconds: 750 } as const;

type Kind = "string" | "boolean" | Dimension;
type World = Record<string, Value>;
type Witness = Record<string, string | boolean>;
type Activity = "event" | "arithmetic" | "numeric";
type Node = { kind: Kind; depth: number; activity?: Activity; run: (read: (id: string) => Value) => Value };

function valueOf(atom: Atom): Value {
  return atom.kind === "number" ? quantity(atom.value, atom.unit) : atom.value;
}
const kindOf = (value: Value): Kind => numberValue(value) ? value.dimension : typeof value === "boolean" ? "boolean" : "string";
const sameKind = (a: Kind, b: Kind) => typeof a === "string" || typeof b === "string" ? a === b : sameDimension(a, b);

function requireThat(condition: unknown, error: string): asserts condition {
  if (!condition) throw new Error(error);
}

export type FiniteResult = {
  method: "finite";
  raw: number;
  base: number;
  predicates: { claim: string; matches: boolean; live: number; satisfying: number;
    witness: Witness | null; counterexample: Witness | null;
    bound?: { value: string; witness: Witness } }[];
};

export function verifyFinite(proof: FiniteProof, visible: ReadonlyMap<string, string>, expectedClaims: string[], required: Activity | null = null): FiniteResult {
  const started = performance.now();
  const nodes = new Map<string, Node>();
  const activity = new Set<Activity>();
  const symbols = new Set<string>();
  const checkRefs = (refs: string[]) => requireThat(refs.length && refs.every(ref => visible.has(ref)), "Cite visible model references.");
  const bind = (id: string, node: Node) => {
    requireThat(!nodes.has(id), "Model identifiers must be unique.");
    requireThat(node.depth <= finiteLimits.depth, "Simplify nested expressions.");
    nodes.set(id, node);
  };
  const get = (id: string) => {
    const node = nodes.get(id);
    requireThat(node, "Use a declared variable or earlier expression.");
    return node;
  };
  const bool = (id: string) => requireThat(get(id).kind === "boolean", "A rule, condition or test must be Boolean.");
  const numeric = (id: string) => {
    const kind = get(id).kind;
    requireThat(typeof kind !== "string", "Use a numeric expression with compatible units.");
    return kind;
  };

  let raw = 1;
  const factors: { ids: string[]; values: Value[]; permutation: boolean }[] = [];
  for (const { id, values, refs } of proof.variables) {
    checkRefs(refs);
    const domain = values.map(valueOf);
    const kind = kindOf(domain[0]);
    requireThat(domain.every(value => sameKind(kindOf(value), kind)), "A domain must use compatible values and units.");
    requireThat(new Set(domain.map(value => JSON.stringify(show(value)))).size === domain.length, "Remove duplicate domain values.");
    for (const value of domain) if (typeof value === "string") symbols.add(value);
    bind(id, { kind, depth: 0, run: read => read(id) });
    factors.push({ ids: [id], values: domain, permutation: false });
    raw *= domain.length;
  }
  for (const { positions, refs } of proof.permutations) {
    checkRefs(refs);
    positions.forEach(id => bind(id, { kind: {}, depth: 0, run: read => read(id) }));
    const values = positions.map((_, i) => quantity(String(i + 1), "one"));
    factors.push({ ids: positions, values, permutation: true });
    raw *= positions.reduce((factorial, _, i) => factorial * (i + 1), 1);
  }
  requireThat(raw <= finiteLimits.states, "The model exceeds the 4,096 candidate state limit.");
  requireThat(raw * (1 + proof.predicates.length) <= finiteLimits.branchStates, "Simplify the total branch search.");

  for (const expr of proof.expressions) {
    function add(kind: Kind, deps: string[], run: Node["run"], activity?: Activity) {
      bind(expr.id, { kind, depth: 1 + Math.max(0, ...deps.map(id => get(id).depth)), run, activity });
    }
    switch (expr.op) {
      case "constant": {
        const value = valueOf(expr.value);
        requireThat(typeof value !== "string" || symbols.has(value), "Use a symbol declared in a domain.");
        add(kindOf(value), [], () => value);
        break;
      }
      case "calculate": {
        const a = numeric(expr.left), b = numeric(expr.right);
        const product = expr.operator === "multiply" || expr.operator === "divide";
        requireThat(product || sameDimension(a, b), "Add, compare or take remainders only in compatible units.");
        add(product ? combineDimension(a, b, expr.operator === "multiply" ? 1 : -1) : a,
          [expr.left, expr.right], read => calculate(expr.operator, read(expr.left) as Quantity,
            read(expr.right) as Quantity), "arithmetic");
        break;
      }
      case "compare": {
        const a = get(expr.left).kind, b = get(expr.right).kind;
        requireThat(sameKind(a, b), "Compare expressions of the same kind and units.");
        requireThat(typeof a !== "string" || ["eq", "ne"].includes(expr.operator), "Only equality compares symbols or Booleans.");
        add("boolean", [expr.left, expr.right], read => {
          const left = read(expr.left), right = read(expr.right);
          const diff = numberValue(left) && numberValue(right) ? compare(left, right) : left === right ? 0n : 1n;
          switch (expr.operator) {
            case "eq": return diff === 0n;
            case "ne": return diff !== 0n;
            case "lt": return diff < 0n;
            case "le": return diff <= 0n;
            case "gt": return diff > 0n;
            case "ge": return diff >= 0n;
          }
        }, typeof a === "string" ? undefined : "numeric");
        break;
      }
      case "logic":
        expr.args.forEach(bool);
        requireThat(expr.operator !== "not" || expr.args.length === 1, "Negation needs one argument.");
        requireThat(expr.operator !== "iff" || expr.args.length === 2, "Equivalence needs two arguments.");
        add("boolean", expr.args, read => {
          switch (expr.operator) {
            case "all": return expr.args.every(id => read(id) === true);
            case "any": return expr.args.some(id => read(id) === true);
            case "not": return read(expr.args[0]) === false;
            case "iff": return read(expr.args[0]) === read(expr.args[1]);
          }
        });
        break;
      case "round": {
        const kind = numeric(expr.value);
        requireThat(sameDimension(kind, quantity("1", expr.unit).dimension), "Round using a compatible unit.");
        add(kind, [expr.value], read => round(read(expr.value) as Quantity, expr.unit, expr.places, expr.mode), "arithmetic");
        break;
      }
      case "event": {
        checkRefs(expr.refs);
        bool(expr.when);
        const kind = get(expr.previous).kind;
        requireThat(sameKind(kind, get(expr.next).kind), "An event must preserve the type of the state it updates.");
        add(kind, [expr.previous, expr.when, expr.next], read => read(read(expr.when) ? expr.next : expr.previous), "event");
        break;
      }
    }
  }

  const byRule = new Map(proof.rules.map(rule => [rule.id, rule]));
  requireThat(proof.rules.length === byRule.size, "Name each rule or fact once.");
  for (const rule of proof.rules) {
    bool(rule.test);
    checkRefs(rule.refs);
  }
  requireThat(proof.predicates.map(p => p.claim).join() === expectedClaims.join(), "Encode one predicate per printed claim in order.");
  const branches = proof.predicates.map(predicate => {
    checkRefs(predicate.refs);
    for (const row of [...predicate.assumptions, ...predicate.replacements]) {
      bool(row.test);
      checkRefs(row.refs);
    }
    const replaced = new Set(predicate.replacements.map(row => row.fact));
    requireThat(replaced.size === predicate.replacements.length &&
      [...replaced].every(id => byRule.get(id)?.kind === "fact"), "Replace each explicitly named base fact at most once.");
    const { test } = predicate;
    if (test.kind === "boolean") bool(test.expression);
    else requireThat(sameDimension(numeric(test.expression), quantity(test.expected.value, test.expected.unit).dimension),
      "Use the same units for the target and its extrema.");
    return {
      predicate,
      constraints: [...proof.rules.filter(rule => !replaced.has(rule.id)), ...predicate.replacements, ...predicate.assumptions]
        .map(row => row.test),
    };
  });

  let evaluations = 0;
  let base = 0;
  const all = proof.rules.map(rule => rule.test);
  const counts = branches.map(() => ({ live: 0, satisfying: 0, better: 0, witness: null as Witness | null,
    counterexample: null as Witness | null, violation: null as Witness | null,
    optimum: null as { value: Quantity; witness: Witness } | null }));
  const snapshot = (world: World) => Object.fromEntries(Object.entries(world).map(([key, value]) => [key, show(value)]));
  function check(world: World) {
    const cache = new Map<string, Value>();
    function read(id: string): Value {
      if (Object.hasOwn(world, id)) return world[id];
      const previous = cache.get(id);
      if (previous !== undefined) return previous;
      requireThat(++evaluations <= finiteLimits.evaluations, "The proof exceeds the expression work budget.");
      if (evaluations % 128 === 0) requireThat(performance.now() - started <= finiteLimits.milliseconds, "The proof exceeded its execution budget.");
      const node = get(id);
      if (node.activity) activity.add(node.activity);
      const value = node.run(read);
      cache.set(id, value);
      return value;
    }
    const satisfies = (ids: string[]) => ids.every(id => read(id) === true);
    if (satisfies(all)) base++;
    for (const [i, { predicate, constraints }] of branches.entries()) {
      if (!satisfies(constraints)) continue;
      const count = counts[i];
      count.live++;
      const test = predicate.test;
      const value = read(test.expression);
      let passes = value === true;
      if (test.kind === "extremum") {
        const measured = value as Quantity;
        const difference = compare(measured, quantity(test.expected.value, test.expected.unit));
        const best = count.optimum ? compare(measured, count.optimum.value) : 0n;
        if (!count.optimum || (test.quantifier === "maximum" ? best > 0n : best < 0n)) {
          count.optimum = { value: measured, witness: snapshot(world) };
        }
        passes = difference === 0n;
        if (test.quantifier === "maximum" ? difference > 0n : difference < 0n) {
          count.better++;
          count.violation ??= snapshot(world);
        }
      }
      if (passes) {
        count.satisfying++;
        count.witness ??= snapshot(world);
      } else {
        count.counterexample ??= snapshot(world);
      }
    }
  }

  const world: World = Object.create(null);
  function enumerate(factorIndex: number) {
    if (factorIndex === factors.length) return check(world);
    const { ids, values, permutation } = factors[factorIndex];
    function fill(position: number, used: number) {
      if (position === ids.length) return enumerate(factorIndex + 1);
      for (const [index, value] of values.entries()) {
        if (permutation && (used & (1 << index))) continue;
        world[ids[position]] = value;
        fill(position + 1, used | (1 << index));
      }
    }
    fill(0, 0);
  }
  enumerate(0);
  requireThat(performance.now() - started <= finiteLimits.milliseconds, "The proof exceeded its execution budget.");
  requireThat(base > 0, "The base facts must have a feasible world.");
  requireThat(!required || activity.has(required) || (required === "numeric" && activity.has("arithmetic")),
    `Use the assigned ${required} operations in a live rule or claim.`);
  return { method: "finite", raw, base, predicates: branches.map(({ predicate }, i) => {
    const { live, satisfying, better, witness, counterexample, violation, optimum } = counts[i];
    requireThat(live > 0, `Claim ${predicate.claim} has an impossible antecedent.`);
    const { test } = predicate;
    let matches: boolean;
    if (test.kind === "extremum") matches = satisfying > 0 && better === 0;
    else switch (test.quantifier) {
      case "must": matches = satisfying === live; break;
      case "could": matches = satisfying > 0; break;
      case "cannot": matches = satisfying === 0; break;
      case "undetermined": matches = satisfying > 0 && satisfying < live; break;
    }
    return { claim: predicate.claim, matches, live, satisfying, witness,
      counterexample: test.kind === "extremum" ? violation : counterexample,
      ...(optimum ? { bound: { value: String(show(optimum.value)), witness: optimum.witness } } : {}) };
  }) };
}
