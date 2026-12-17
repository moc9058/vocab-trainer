import { z } from "zod";
import { asset } from "./asset-files.js";

export const operations = z.enum(["rule_application", "procedure", "view_comparison", "argument_force",
  "evidence", "finite_constraints", "quantities", "scientific_transfer", "argument_graph"]);
export type Operation = z.infer<typeof operations>;

const card = z.strictObject({
  domain: z.string().min(1), contrastFamily: z.string().min(1), construction: z.string().min(1),
  model: z.string().min(1), temptingError: z.string().min(1), proofKind: z.string().min(1),
  evidence: z.string().min(1), example: z.string().min(1),
});
export const cards = z.strictObject({ version: z.literal(1), cards: z.record(operations, card) })
  .parse(JSON.parse(asset("lr-operations.json"))).cards;

const mapping = z.strictObject({
  q: z.number().int().positive(), operations: z.array(operations).min(1),
  provenance: z.string().regex(/^(?:guide_\d+_\d+|editorial_catalog_task|editorial_compatible_cards)$/),
});
const positionMaps = z.strictObject({
  version: z.literal(1), profiles: z.record(z.string(), z.array(mapping)),
}).parse(JSON.parse(asset("lr-positions.json"))).profiles;

type Position = { q: number; task: string; mode: string; negative: boolean };

export function checkPositionMaps(profiles: Iterable<{ id: string; items: Position[] }>) {
  const entries = [...profiles];
  if (entries.length !== Object.keys(positionMaps).length ||
      entries.reduce((total, p) => total + p.items.length, 0) !== 80) throw new Error("Invalid LR position inventory");
  for (const profile of entries) {
    const mapped = positionMaps[profile.id];
    if (!mapped || mapped.length !== profile.items.length) throw new Error(`Invalid LR map: ${profile.id}`);
    for (const [i, item] of profile.items.entries()) {
      const row = mapped[i];
      if (row.q !== item.q || new Set(row.operations).size !== row.operations.length ||
          (row.operations.length > 1 && row.provenance !== "editorial_compatible_cards") ||
          (item.mode === "combination" && item.negative) ||
          (item.task === "map_argument" && (item.mode !== "diagram" || row.operations.join() !== "argument_graph")) ||
          (row.operations.includes("argument_graph") && item.task !== "map_argument")) {
        throw new Error(`Invalid LR design: ${profile.id} Q${item.q}`);
      }
    }
  }
}

export const difficultyTargets = { easy: "foundation", medium: "standard", hard: "advanced", mixed: "standard" } as const;

export function choicesForPosition(templateId: string, item: Position, difficulty: keyof typeof difficultyTargets) {
  const row = positionMaps[templateId][item.q - 1];
  return row.operations.map(operation => {
    const { domain, contrastFamily, construction, proofKind } = cards[operation];
    const response = item.mode === "combination" ? "standard_three" : item.mode;
    return { templateId, sourceQuestion: item.q, operation, domain, contrastFamily, construction, response,
      negative: item.negative, difficultyTarget: difficultyTargets[difficulty], proofKind, provenance: row.provenance };
  });
}

export type Design = ReturnType<typeof choicesForPosition>[number];

export function structureSignature({ construction, response, negative }: Design) {
  return JSON.stringify([construction, response, negative]);
}
