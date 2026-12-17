import { z } from "zod";
import { hash } from "./asset-files.js";
import { canonical, resolveGeneration, type Assignment } from "./catalog.js";
import { cards, type Operation } from "./lr-design.js";
import { proofPlan } from "./verify-proof.js";
import { pinsFor } from "./assets.js";

export const mockPolicy = { version: "ko-lr-1", count: 40, minutes: 125, maxCalls: 240, reserves: 5, deadlineMinutes: 240 };
export const mockRequest = z.strictObject({ language: z.literal("ko").default("ko"), nonce: z.string().uuid() });
export type MockRequest = z.output<typeof mockRequest>;
const bands: Operation[][] = [
  ["rule_application", "procedure", "view_comparison", "argument_force"],
  ["view_comparison", "argument_force", "rule_application", "evidence"],
  ["evidence", "quantities", "argument_force", "view_comparison"],
  ["finite_constraints", "procedure", "quantities", "rule_application"],
  ["scientific_transfer", "evidence", "quantities", "finite_constraints"],
];
const topics = [
  "equipment loan renewals", "rehearsal room waivers", "archive exhibits", "plant nursery permits", "audio library deposits",
  "communal workshop training", "art fair invitations", "waterfront access", "observatory booking", "ceramic firing slots",
  "small business licences", "tree planting notices", "print authenticity", "credit for revisions", "design committee rules",
  "theater reviewing", "library restoration", "regional music notation", "community ownership", "translation attribution",
  "book conservation", "orchard transport proposal", "hearing testimony", "music festival funding", "rooftop cooling",
  "differential bus demand", "shared childcare", "repair subsidies", "pollinator trials", "museum admission",
  "volunteer scheduling", "market packaging", "storage order", "elevator maintenance", "shared deliveries",
  "water filtration", "optical attenuation", "soil measurements", "thermal storage", "acoustic reflection",
];
type Mode = Assignment["items"][number]["mode"];
type Choice = { operation: Operation; mode: Mode; exceptional?: Assignment["lrResponse"] };

function recipe(choice: Choice, slot: number, seed: string, difficulty: string, reserve: boolean): Assignment {
  const { operation, mode, exceptional } = choice;
  const card = cards[operation];
  const skill = ({ rule_application: "rules", procedure: "model", view_comparison: "dialogue", argument_force: "structure",
    evidence: "evaluation", finite_constraints: "inference", quantities: "model", scientific_transfer: "model",
    argument_graph: "structure" })[operation];
  const q = slot;
  const task = operation === "argument_graph" ? "map_argument" : operation === "procedure" ? "trace_procedure" : "original_mock";
  const negative = mode === "direct" && slot % 3 === 0 && !exceptional;
  const a = resolveGeneration({ category: "LR", language: "ko", difficulty: difficulty === "foundation" ? "easy" :
    difficulty === "standard" ? "medium" : "hard", topic: (reserve ? "Alternative case about " : "") + topics[slot - 1] });
  return { ...a, seed: hash(seed + ":" + slot + ":" + Number(reserve)), items: [{ q, skill, task, mode, negative }],
    lrDesign: { templateId: "original_mock_v1", sourceQuestion: q, operation, domain: card.domain,
      contrastFamily: card.contrastFamily, construction: card.construction, proofKind: card.proofKind,
      response: mode === "combination" ? "standard_three" : mode, negative,
      difficultyTarget: difficulty === "stretch" ? "advanced" : difficulty as "foundation" | "standard" | "advanced",
      provenance: "original_mock_recipe" },
    lrProof: proofPlan(task, operation), mockTarget: { slot, difficulty }, ...(exceptional ? { lrResponse: exceptional } : {}) };
}
export type SlotPlan = { id: string; primary: Assignment; reserve: Assignment };
export function assembleMock(request: MockRequest, exceptions = false): SlotPlan[] {
  const seed = hash(canonical([mockPolicy, request]));
  const sort = <T>(values: T[], salt: string) => [...values].sort((a, b) =>
    hash(seed + salt + JSON.stringify(a)).localeCompare(hash(seed + salt + JSON.stringify(b))));
  const direct = new Set([[3, 4, 5], [9, 10, 11], [17, 18, 19], [26, 27, 28], [31, 32], [33, 34, 35]]
    .map((group, i) => sort(group, "direct" + i)[0]));
  const graph = sort([20, 21, 22, 23, 24], "graph")[0];
  const shuffled = sort(Array.from({ length: 40 }, (_, i) => i + 1), "difficulty");
  const ranking = exceptions && parseInt(seed[0], 16) % 4 === 0 ? [...direct].find(n => n >= 31) : undefined;
  const four = exceptions && parseInt(seed[1], 16) % 4 === 0 ? 8 : undefined;
  const paired = exceptions && parseInt(seed[2], 16) % 4 === 0 ? [...direct].find(n => n >= 17 && n <= 19) : undefined;
  let previous: Operation | undefined;
  return Array.from({ length: 40 }, (_, i) => {
    const slot = i + 1, rank = shuffled.indexOf(slot);
    const difficulty = rank < 6 ? "foundation" : rank < 26 ? "standard" : rank < 37 ? "advanced" : "stretch";
    const band = slot <= 12 ? 0 : slot <= 24 ? 1 : slot <= 30 ? 2 : slot <= 35 ? 3 : 4;
    const operation = slot === graph ? "argument_graph" : slot === ranking ? "quantities" : slot === four ? "rule_application" : slot === paired ? "argument_force" :
      sort(bands[band], "card" + slot).find(card => card !== previous)!;
    previous = operation;
    const mode = slot === graph ? "diagram" : slot === ranking ? "direct" : slot === paired || direct.has(slot) && slot % 5 === 0 ? "completion" :
      direct.has(slot) ? "direct" : "combination";
    const exceptional = slot === graph ? "graph" : slot === ranking ? "ranking" : slot === four ? "four" :
      slot === paired ? "paired" : undefined;
    const choice = { operation, mode, exceptional } as const;
    return { id: `s${String(slot).padStart(2, "0")}`, primary: recipe(choice, slot, seed, difficulty, false),
      reserve: recipe(choice, slot, seed, difficulty, true) };
  });
}
export function mockPin(plan: SlotPlan[]) {
  return hash(canonical([mockPolicy, plan.map(slot => [slot.id, pinsFor(slot.primary).version, pinsFor(slot.reserve).version])]));
}

// This pool is expressly original practice. It cannot activate audit-only paper rows.
export function addOriginalResponse(assignment: Assignment, explicitSkill?: string): Assignment {
  if (!assignment.lrProof || parseInt(assignment.seed.slice(0, 4), 16) % 20 !== 0) return assignment;
  const choices: Choice[] = [
    { operation: "rule_application", mode: "combination", exceptional: "four" },
    { operation: "quantities", mode: "direct", exceptional: "ranking" },
    { operation: "argument_force", mode: "completion", exceptional: "paired" },
    { operation: "argument_graph", mode: "diagram", exceptional: "graph" },
  ];
  const allowed = choices.filter((_, index) => !explicitSkill || explicitSkill === ["rules", "model", "structure", "structure"][index]);
  if (!allowed.length) return assignment;
  const choice = allowed[parseInt(assignment.seed.slice(4, 8), 16) % allowed.length];
  const design = recipe(choice, 1, assignment.seed, assignment.lrDesign!.difficultyTarget, false);
  return { ...assignment, items: design.items, lrDesign: { ...design.lrDesign!,
    templateId: "original_lr_response_v1", provenance: "original_response_recipe" },
    lrProof: design.lrProof!, lrResponse: design.lrResponse! };
}
