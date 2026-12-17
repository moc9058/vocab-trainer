import { z } from "zod";
import { hash } from "./asset-files.js";
import { calculate, compare, quantity } from "./exact.js";
import { unit } from "./proof-contract.js";

const labels = ["ㄱ", "ㄴ", "ㄷ", "ㄹ"] as const;
const short = z.string().trim().min(1).max(320);
const exact = z.string().regex(/^-?(?:0|[1-9]\d{0,10})(?:\/[1-9]\d{0,10})?$/);
const amount = z.strictObject({ label: z.enum(["ㄱ", "ㄴ", "ㄷ"]), base: exact, factor: exact, adjustment: exact });
const computation = z.array(amount).length(3);
export const exceptionalSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("four") }),
  z.strictObject({ kind: z.literal("ranking"), unit, ties: z.enum(["rewrite", "label_order"]), direction: z.enum(["ascending", "descending"]),
    correct: computation, alternatives: z.array(z.strictObject({ error: short, amounts: computation })).length(5) }),
  z.strictObject({ kind: z.literal("paired"), alternatives: z.array(z.strictObject({ a: short, b: short, jointCheck: short })).length(5) }),
  z.strictObject({ kind: z.literal("graph"), labels: z.array(z.strictObject({ id: z.string(), label: z.string().regex(/^[㉠-㉻A-Z]$/u) })).min(2).max(12) }),
]);
export type Exceptional = z.infer<typeof exceptionalSchema>;
export type ExceptionalKind = Exceptional["kind"];
export function decodeFour(mask: string, seed: string) {
  if (!/^[01]{4}$/.test(mask) || mask === "0000") return null;
  const distance = (other: string) => Array.from(other).filter((bit, i) => bit !== mask[i]).length;
  const ranked = Array.from({ length: 15 }, (_, i) => (i + 1).toString(2).padStart(4, "0"))
    .filter(value => value !== mask).sort((a, b) => distance(a) - distance(b) || hash(seed + a).localeCompare(hash(seed + b)));
  const rows = [mask, ...ranked.slice(0, 4)].sort((a, b) => hash(seed + "row" + a).localeCompare(hash(seed + "row" + b)));
  return { index: rows.indexOf(mask) + 1, rows: rows.map(row => labels.filter((_, i) => row[i] === "1")) };
}
export function rankOptions(spec: Extract<Exceptional, { kind: "ranking" }>) {
  function ordering(rows: typeof spec.correct) {
    if (new Set(rows.map(row => row.label)).size !== 3) throw new Error("Declare one amount per ranked label.");
    const values = rows.map(({ label, base, factor, adjustment }) => ({ label,
      value: calculate("add", calculate("multiply", quantity(base, spec.unit), quantity(factor, "one")), quantity(adjustment, spec.unit)),
    })).sort((a, b) => {
      const diff = compare(a.value, b.value);
      if (!diff && spec.ties === "rewrite") throw new Error("Resolve a numeric tie or specify a printed tie rule.");
      return diff === 0n ? a.label.localeCompare(b.label, "ko") :
        (diff < 0n ? -1 : 1) * (spec.direction === "ascending" ? 1 : -1);
    });
    return values.map(row => row.label).join("–");
  }
  const correct = ordering(spec.correct);
  const rows = spec.alternatives.map(row => ordering(row.amounts));
  if (new Set(rows).size !== 5 || new Set(spec.alternatives.map(row => row.error)).size !== 5 || !rows.includes(correct)) {
    throw new Error("Provide five distinct ranked orders from the baseline and four distinct errors.");
  }
  return { choices: rows, index: rows.indexOf(correct) + 1 };
}

import type { Key, Student } from "./contracts.js";
import type { Proof } from "./proof-contract.js";

type Item = Student["items"][number];
export function materializeResponse(spec: Exceptional, item: Item, key: Key, proof: Proof, seed: string, ko: boolean) {
  if (spec.kind === "four") {
    if (item.statements.map(row => row.label).join() !== labels.join() || key.judgments.map(row => row.label).join() !== labels.join()) {
      throw new Error("Provide four ordered independent component judgments.");
    }
    const groups = decodeFour(key.judgments.map(row => Number(row.matches)).join(""), seed);
    if (!groups) throw new Error("The empty qualifying set requires an item rewrite.");
    const exact = groups.rows[groups.index - 1];
    const distance = (group: string[]) => labels.filter(label => group.includes(label) !== exact.includes(label)).length;
    key.index = groups.index;
    key.expected = exact.join(", ");
    key.closest = groups.rows.map((row, i) => ({ i: i + 1, n: distance(row) }))
      .filter(row => row.i !== key.index).sort((a, b) => a.n - b.n || a.i - b.i)[0].i;
    key.verdicts = groups.rows.map((row, i) => ({
      index: i + 1, matches: i + 1 === key.index,
      reason: key.judgments.filter(j => j.matches !== row.includes(j.label)).map(j => j.reason).join(" ").slice(0, 750) || key.reason,
      refs: [...new Set(key.judgments.flatMap(j => j.refs))].slice(0, 16),
    }));
    item.choices = groups.rows.map(subset => ({ subset, text: "" }));
    return;
  }
  let choices: string[];
  if (spec.kind === "ranking") {
    const ranked = rankOptions(spec);
    if (ranked.index !== key.index) throw new Error("The exact ranking and writer key disagree.");
    choices = ranked.choices;
  } else if (spec.kind === "paired") {
    choices = spec.alternatives.map(row => `A: ${row.a} / B: ${row.b}`);
    if (new Set(spec.alternatives.map(row => row.jointCheck)).size !== 5 || choices.some(text => /\[BLANK[_\]]/.test(text))) {
      throw new Error("Substitute both blanks in each alternative and check each complete result.");
    }
  } else {
    if (proof.method !== "graph") throw new Error("A grouped graph proof is required.");
    const names = new Map(spec.labels.map(row => [row.id, row.label]));
    if (names.size !== spec.labels.length || new Set(names.values()).size !== names.size ||
        names.size !== proof.propositions.length || proof.propositions.some(row => !names.has(row.id))) {
      throw new Error("Use one distinct visible label per graph proposition.");
    }
    choices = proof.cases.map(row => row.groups.map(group =>
      `(${group.from.map(id => names.get(id) ?? "?").join(" + ")}) → ${names.get(group.to) ?? "?"}`).join(" · "));
    if (choices.some(text => text.includes("?"))) throw new Error("Use only declared graph labels.");
    item.display.push({ kind: "text", id: "graph_legend", label: "", text: ko ?
      "괄호 안의 명제들은 함께 화살표가 가리키는 결론을 지지한다." :
      "Propositions inside parentheses jointly support the conclusion at the arrow." });
  }
  if (choices.length !== 5 || new Set(choices).size !== 5 || choices.some(choice => choice.length > 1000)) {
    throw new Error("Provide five distinct displayable alternatives.");
  }
  item.choices = choices.map(text => ({ text, subset: [] }));
}
