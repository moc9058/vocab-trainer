import { lrAudit, profiles, resolveGeneration } from "../src/leet/catalog.js";
import { selectMenu, menuIndex } from "../src/leet/menus.js";

const coverage = Array.from({ length: 6 }, (_, i) => {
  const year = 2022 + i, rows = lrAudit.filter(row => row.year === year);
  return { year, positions: rows.length, catalogEligible: rows.filter(row => row.reviewStatus === "catalog").length,
    auditOnly: rows.filter(row => row.reviewStatus !== "catalog").map(({ question, operation, reason }) => ({ question, operation, reason })) };
});
const sample = { resolved: {} as Record<string, number>, drills: {} as Record<string, number>, menus: {} as Record<string, number>,
  keys: {} as Record<string, number>, masks: {} as Record<string, number>, rejected: 0 };
for (let i = 0; i < 4096; i++) {
  const a = resolveGeneration({ category: "LR", topic: `audit case ${i}`, ...(i % 2 ? { skill: "inference" } : {}) }, [], true, true);
  const design = a.lrDesign!;
  const frequencies = i % 2 ? sample.drills : sample.resolved;
  frequencies[design.operation] = (frequencies[design.operation] ?? 0) + 1;
  if (design.response !== "standard_three") continue;
  const bits = (i % 8).toString(2).padStart(3, "0");
  sample.masks[bits] = (sample.masks[bits] ?? 0) + 1;
  const menu = selectMenu(bits, a.seed);
  if (!menu) { sample.rejected++; continue; }
  sample.menus[menu] = (sample.menus[menu] ?? 0) + 1;
  const key = String(menuIndex(menu, bits));
  sample.keys[key] = (sample.keys[key] ?? 0) + 1;
}
console.log(JSON.stringify({ coverage, catalogProfiles: profiles.size, sample, historical: {
  qualifyingSizes: [92, 78, 29], masks: [38, 27, 27, 24, 25, 29, 29], keys: [54, 50, 53, 43, 40],
}, interpretation: "Synthetic mask distribution and skill filter are separate from writer rejections or historical rates." }, null, 2));
