import { asset, hash } from "./asset-files.js";
import type { ExceptionalKind } from "./exceptional.js";
import { auditAsset, importAudit } from "./audit.js";
import { proofPlan } from "./verify-proof.js";
import { checkPositionMaps, choicesForPosition, structureSignature, type Design, type Operation } from "./lr-design.js";
import { z } from "zod";

export { asset, hash };
export function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, entry: unknown) => {
    if (entry === null || typeof entry !== "object" || Array.isArray(entry)) return entry;
    return Object.fromEntries(Object.entries(entry).sort(([a], [b]) => a.localeCompare(b)));
  });
}
const category = z.enum(["RC", "LR"]);
const format = z.enum(["LSAT", "LEET"]);
const language = z.enum(["en", "ko"]);
const presentation = z.enum(["direct", "supplement", "combination", "diagram", "completion"]);
const positive = z.number().int().positive();
const reading = z.strictObject({ set: positive, kind: z.enum(["single", "pair"]), words: positive.optional(),
  words_A: positive.optional(), words_B: positive.optional() });
const position = z.strictObject({ q: positive, skill: z.string().min(1), task: z.string().min(1),
  mode: presentation, negative: z.boolean(), set: positive.optional(), stimulus_words: positive.optional() });
const pattern = z.strictObject({ id: z.string(), format, default_language: language, source_section: z.string(),
  source: z.url(), questions: positive, minutes: positive, readings: z.array(reading).optional(), items: z.array(position) });
const section = z.strictObject({ label: z.string(), unit: z.enum(["reading_set", "item"]),
  skills: z.record(z.string(), z.strictObject({ en: z.string(), ko: z.string() })),
  profiles: z.array(pattern), question_count: positive });
const catalogSchema = z.strictObject({ version: z.literal("3.0"), notes: z.array(z.string()),
  categories: z.strictObject({ RC: section, LR: section }) });

export function importCatalog(raw: string) {
  const catalog = catalogSchema.parse(JSON.parse(raw));
  const profiles = new Map<string, z.infer<typeof pattern> & { category: z.infer<typeof category> }>();
  const counts = { direct: 0, supplement: 0, combination: 0, diagram: 0, completion: 0, negative: 0 };
  for (const c of category.options) {
    const s = catalog.categories[c];
    if (s.profiles.reduce((sum, p) => sum + p.questions, 0) !== s.question_count ||
        s.question_count !== (c === "RC" ? 141 : 130)) throw new Error("Invalid LEET section count");
    for (const p of s.profiles) {
      if (profiles.has(p.id) || p.items.length !== p.questions || (p.format === "LSAT" ? "en" : "ko") !== p.default_language) {
        throw new Error(`Invalid LEET profile: ${p.id}`);
      }
      const sets = p.readings ?? [];
      if (c === "RC" ? !sets.length : p.readings !== undefined) throw new Error(`Invalid LEET readings: ${p.id}`);
      for (const [index, set] of sets.entries()) {
        const size = p.items.filter(item => item.set === set.set).length;
        if (set.set !== index + 1 || (p.format === "LSAT" ? size < 5 || size > 8 : size !== 3 || set.kind !== "single")) {
          throw new Error(`Invalid LEET set: ${p.id}`);
        }
        if (set.kind === "pair" ? set.words !== undefined : set.words_A !== undefined || set.words_B !== undefined) {
          throw new Error(`Invalid LEET length hints: ${p.id}`);
        }
      }
      for (const [index, item] of p.items.entries()) {
        if (item.q !== index + 1 || !Object.hasOwn(s.skills, item.skill) ||
            (c === "RC" ? !sets.some(set => set.set === item.set) : item.set !== undefined) ||
            (index > 0 && (item.set ?? 0) < (p.items[index - 1].set ?? 0))) {
          throw new Error(`Invalid LEET position: ${p.id} Q${item.q}`);
        }
        counts[item.mode]++;
        if (item.negative) counts.negative++;
      }
      profiles.set(p.id, { ...p, category: c });
    }
  }
  if (profiles.size !== 9 || Object.values(counts).join() !== "177,18,71,2,3,36") throw new Error("Invalid LEET inventory");
  return { catalog, profiles };
}

const raw = asset("QuestionProfiles.json");
export const catalogVersion = hash(raw);
export const { catalog, profiles } = importCatalog(raw);
const lrProfiles = [...profiles.values()].filter(p => p.category === "LR" && p.format === "LEET");
checkPositionMaps(lrProfiles);
export const lrAudit = importAudit(auditAsset(), lrProfiles);
const aliases = new Map([
  ["rc", "RC"], ["reading comprehension", "RC"], ["언어이해", "RC"], ["reading comprehension / 언어이해", "RC"],
  ["language comprehension", "RC"], ["언어 이해", "RC"],
  ["lr", "LR"], ["logical reasoning", "LR"], ["추리논증", "LR"], ["logical reasoning / 추리논증", "LR"],
  ["reasoning and argumentation", "LR"], ["추리 논증", "LR"],
] as const);
export const assignmentRequest = z.strictObject({
  category: z.string().trim().toLowerCase().pipe(z.enum([...aliases.keys()])).transform(value => aliases.get(value)!).optional(),
  format: format.optional(), language: language.optional(), mode: z.enum(["one_item", "one_set", "section", "full_exam"]).optional(),
  profile: z.string().min(1).max(50).optional(), set: positive.optional(), skill: z.string().min(1).max(40).optional(),
  topic: z.string().trim().min(1).max(160).optional(), difficulty: z.enum(["easy", "medium", "hard", "mixed"]).optional(),
  output: z.enum(["student_only", "student_and_key"]).optional(),
});
export const generationRequest = assignmentRequest.pick({
  category: true, language: true, mode: true, skill: true, topic: true,
}).extend({
  format: z.literal("LEET").optional(),
  output: z.literal("student_and_key").optional(),
  difficulty: z.enum(["easy", "medium", "hard"]).optional(),
});
export type GenerationRequest = z.output<typeof generationRequest>;

export type AssignmentRequest = z.output<typeof assignmentRequest>;
export type Recent = { topic: string; skills: string[]; operation?: Operation; contrastFamily?: string; structure?: string }[];
export class Unresolvable extends Error {}
const topics = ["library collections", "urban shade", "ceramic restoration", "concert acoustics", "allotment gardens",
  "textile archives", "seasonal markets", "observatory schedules", "local cartography", "water mills", "museum lighting"];
const count = (recent: Recent, skill: string) => recent.filter(entry => entry.skills.includes(skill)).length;
function choose<T>(options: T[], seed: string, usage: (value: T) => number = () => 0): T {
  if (!options.length) throw new Unresolvable("noMatch");
  return [...options].sort((a, b) => usage(a) - usage(b) ||
    hash(seed + JSON.stringify(a)).localeCompare(hash(seed + JSON.stringify(b))))[0];
}
export function specializePosition(item: z.infer<typeof position>, seed: string) {
  const tasks: Record<string, string[]> = {
    meaning: ["main_point", "primary_purpose"], detail: ["qualified_paraphrase", "stated_relationship"],
    structure: ["paragraph_role", "role_of_example"], inference: ["implication_of_limit", "supported_inference"],
    application: ["apply", "analogy"], evaluation: ["strengthen", "weaken", "discriminate"],
    rules: ["classify", "apply_principle"], model: ["cannot", "could", "must"],
    viewpoint: ["scope_of_agreement", "qualified_commitment"], comparison: ["cross_reaction", "shared_method"],
    dialogue: ["disagreement", "agreement"], assumption: ["necessary_assumption", "sufficient_assumption"],
    flaw: ["causal_flaw", "scope_shift"],
  };
  return { ...item, task: item.task === item.skill ? choose(tasks[item.skill], seed + item.q) : item.task };
}

export function resolve(request: AssignmentRequest, recent: Recent = [], designLR = false, verifyLR = false) {
  const preferred = request.profile ? profiles.get(request.profile) : undefined;
  if (request.profile && !preferred) throw new Unresolvable("unknownProfile");
  const category = request.category ?? preferred?.category ?? "LR";
  const format = request.format ?? preferred?.format ?? (request.language === "ko" ? "LEET" : "LSAT");
  const language = request.language ?? (format === "LSAT" ? "en" : "ko");
  const mode = request.mode ?? (category === "RC" ? "one_set" : "one_item");
  if (mode === "section" || mode === "full_exam" || (category === "LR" && mode !== "one_item")) throw new Unresolvable("unsupportedMode");
  if (request.skill && !Object.hasOwn(catalog.categories[category].skills, request.skill)) throw new Unresolvable("unknownSkill");
  const seed = hash(JSON.stringify([request, recent]));
  const compatible = [...profiles.values()].filter(p => p.category === category && p.format === format);
  const substituted = !!preferred && (preferred.category !== category || preferred.format !== format);
  const eligible = (p: typeof compatible[number]) => p.items.filter(item =>
    (!request.set || request.set === item.set) && (!request.skill || request.skill === item.skill));
  const profile = substituted ? choose(compatible.filter(p => eligible(p).length), seed) : preferred;
  if (request.set && !profile?.readings?.some(reading => reading.set === request.set)) throw new Unresolvable("unknownSet");
  const nativeMix = category === "RC" && format === "LSAT" ? compatible.filter(p => p.id === "LSAT_2025_04_RC") : compatible;
  const designed = designLR && category === "LR" && format === "LEET" ? choose(
    (profile ? [profile] : nativeMix).flatMap(template => eligible(template).flatMap(item =>
      choicesForPosition(template.id, item, request.difficulty ?? "mixed").map(design => ({ template, item, design })))),
    seed, ({ item, design }) => recent.reduce((score, entry, index) => score +
      (entry.operation === design.operation ? (recent.length - index) * 4 : 0) +
      (entry.contrastFamily === design.contrastFamily ? 2 : 0) +
      (entry.structure === structureSignature(design) ? 1 : 0) + Number(entry.skills.includes(item.skill)), 0)) : null;
  const template = designed?.template ?? profile ?? choose(nativeMix.filter(p => eligible(p).length), seed);
  const candidates = eligible(template);
  const selected = designed?.item ?? (profile && category === "LR" && request.skill && candidates.length
    ? candidates[count(recent, request.skill) % candidates.length]
    : choose(candidates, seed, item => count(recent, item.skill)));
  const reading = template.readings?.find(r => r.set === selected.set);
  const items = (mode === "one_set" ? template.items.filter(item => item.set === selected.set) : [selected])
    .map(item => specializePosition(item, seed));
  const lrDesign: Design | null = designed?.design ?? null;
  // Generic LR stems describe the scoring instruction. The design controls what is inferred.
  if (lrDesign && selected.task === "inference") items[0].task = "supported_inference";
  const topic = request.topic ?? choose(topics, seed, t => recent.filter(entry => entry.topic === t).length);
  return { category, format, language, mode, profile: profile?.id ?? null, substituted,
    set: reading?.set ?? null, reading: reading ?? null, items, topic, seed,
    ...(lrDesign ? { lrDesign } : {}),
    ...(lrDesign && verifyLR ? { lrProof: proofPlan(items[0].task, lrDesign.operation) } : {}),
    adapted: (format === "LSAT" ? "en" : "ko") !== language,
    length: category === "LR" && language === "en" && format === "LSAT" ? "45–85 English words" :
      category === "RC" && language === "ko" && format === "LEET" ? "1,800–2,200 Korean characters including spaces" :
      category === "RC" && language === "en" && format === "LSAT" ? "Use the reading's English length hints if present" :
      "Use idiomatic length for the practice language, preserving reasoning load",
    difficulty: request.difficulty ?? "mixed", output: request.output ?? "student_and_key" };
}
export type Assignment = ReturnType<typeof resolve> & { lrResponse?: ExceptionalKind; mockTarget?: { slot: number; difficulty: string } };

export function resolveGeneration(request: GenerationRequest, recent: Recent = [], designLR = false, verifyLR = false) {
  return resolve({ ...request, format: "LEET", language: request.language ?? "en",
    difficulty: request.difficulty ?? "medium" }, recent, designLR, verifyLR);
}

export function options(enabled: boolean, available: boolean) {
  const skills = (category: "RC" | "LR") => {
    const eligible = new Set([...profiles.values()].filter(p => p.format === "LEET" && p.category === category)
      .flatMap(p => p.items.map(item => item.skill)));
    return Object.fromEntries(Object.entries(catalog.categories[category].skills).filter(([skill]) => eligible.has(skill)));
  };
  // Older bundled clients expect a profile array even when no profiles are selectable.
  return { enabled, available, formats: ["LEET"], profiles: [],
    skills: { RC: skills("RC"), LR: skills("LR") } };
}
