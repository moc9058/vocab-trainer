import { z } from "zod";
import { asset, hash } from "./asset-files.js";
import type { Key, TripleWriter } from "./contracts.js";

const bits = z.string().regex(/^[01]{3}$/);
const menu = z.array(bits).length(5);
const parsed = z.strictObject({
  version: z.literal(1), menus: z.strictObject({ A: menu, B: menu, C: menu }),
}).parse(JSON.parse(asset("lr-menus.json")));
const labels = ["ㄱ", "ㄴ", "ㄷ"] as const;
const subset = (value: string) => labels.filter((_, i) => value[i] === "1");
const width = (value: string) => subset(value).length;

export function validateMenus(menus: Record<string, string[]>) {
  const expectedWidths = "11223";
  const ordered = (a: string, b: string) => width(a) - width(b) || b.localeCompare(a);
  for (const [id, rows] of Object.entries(menus)) {
    if (rows.length !== 5 || rows.some(row => !bits.safeParse(row).success) ||
        new Set(rows).size !== 5 || rows.map(width).join("") !== expectedWidths ||
        rows.join() !== [...rows].sort(ordered).join() ||
        labels.some((_, i) => rows.filter(row => row[i] === "1").length !== 3)) {
      throw new Error(`Invalid LR menu ${id}`);
    }
  }
  if (new Set(Object.values(menus).map(rows => rows.join())).size !== 3) throw new Error("Duplicate LR menus");
}

export const menus = parsed.menus;
validateMenus(menus);
type MenuId = keyof typeof menus;

export function menuIndex(menuId: MenuId, target: string) {
  if (!bits.safeParse(target).success) return null;
  return menus[menuId].includes(target) ? menus[menuId].indexOf(target) + 1 : null;
}

export function selectMenu(target: string, seed: string) {
  const candidates = (Object.keys(menus) as MenuId[]).filter(id => menuIndex(id, target) !== null);
  return candidates.sort((a, b) => hash(seed + a).localeCompare(hash(seed + b)))[0] ?? null;
}

export function materializeTriple(output: TripleWriter, seed: string, language: "en" | "ko") {
  const { item } = output;
  const judgments = output.judgments.flatMap(judgment => judgment.matches === null ? [] : [{ ...judgment, matches: judgment.matches }]);
  if (item.statements.map(s => s.label).join() !== labels.join() ||
      judgments.length !== output.judgments.length || judgments.map(j => j.label).join() !== labels.join()) return null;
  const truth = judgments.map(j => Number(j.matches)).join("");
  const selected = selectMenu(truth, seed);
  if (!selected) return null;
  const rows = menus[selected];
  const index = rows.indexOf(truth) + 1;
  const distance = (row: string) => labels.filter((_, i) => row[i] !== truth[i]).length;
  const closest = rows.map((row, i) => ({ index: i + 1, difference: distance(row) }))
    .filter(row => row.index !== index).sort((a, b) => a.difference - b.difference || a.index - b.index)[0].index;
  const key: Key = {
    itemId: item.id, index, closest, support: "INFERENCE",
    expected: subset(truth).join(", "), evidence: output.evidence,
    reason: judgments.map(j => `${j.label}: ${j.reason}`).join(" ").slice(0, 750),
    verdicts: rows.map((row, i) => {
      const omitted = labels.filter((_, j) => truth[j] === "1" && row[j] === "0");
      const added = labels.filter((_, j) => truth[j] === "0" && row[j] === "1");
      const differences = [...omitted, ...added];
      const applicable = judgments.filter(j => differences.length === 0 || differences.some(label => label === j.label));
      const summary = language === "ko"
        ? [omitted.length && `빠진 옳은 진술: ${omitted.join(", ")}.`, added.length && `포함된 부적절한 진술: ${added.join(", ")}.`]
        : [omitted.length && `Omits qualifying statements ${omitted.join(", ")}.`, added.length && `Adds nonqualifying statements ${added.join(", ")}.`];
      const reason = [...summary.filter(Boolean), ...applicable.map(j => `${j.label}: ${j.reason}`)].join(" ");
      return { index: i + 1, matches: row === truth, reason: reason.slice(0, 750),
        refs: [...new Set(applicable.flatMap(j => j.refs))].slice(0, 16) };
    }),
    judgments, requiresFinite: output.requiresFinite, finite: output.finite,
  };
  return { item: { ...item, choices: rows.map(row => ({ text: "", subset: subset(row) })) }, key };
}

export function matchesPrintedMenu(choices: { subset: readonly string[]; text: string }[], judgments: Key["judgments"], seed: string) {
  const truth = judgments.map(j => Number(j.matches)).join("");
  const selected = selectMenu(truth, seed);
  return !!selected && choices.length === 5 && choices.every((choice, i) =>
    !choice.text && choice.subset.join(", ") === subset(menus[selected][i]).join(", "));
}
