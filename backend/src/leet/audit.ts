import { z } from "zod";
import { asset } from "./asset-files.js";

const schema = z.strictObject({
  version: z.literal(1), provenance: z.string().min(1),
  papers: z.array(z.strictObject({ year: z.number().int(), formats: z.array(z.string().regex(/^[ABCDGFO]{10}$/)).length(4),
    stems: z.array(z.string().regex(/^[IAEX]{10}$/)).length(4) })).length(6),
});
type Existing = { id: string; items: { q: number; mode: string; task: string; skill: string; negative: boolean }[] };
const historicalTags: Record<string, string> = {
  "2022:6": "rule_application", "2022:34": "finite_constraints", "2023:28": "evidence", "2023:32": "finite_constraints",
  "2024:2": "procedure", "2024:26": "view_comparison", "2024:34": "finite_constraints",
  "2027:3": "quantities", "2027:40": "scientific_transfer",
};
const graphPositions = [36, 19, 25, 21, 23, 23];

export function importAudit(raw: string, existing: Existing[]) {
  const { papers, provenance } = schema.parse(JSON.parse(raw));
  const crosswalk = new Map(existing.map(profile => [profile.id, profile]));
  if (crosswalk.size !== 2 || !crosswalk.has("LEET_2025_T") || !crosswalk.has("LEET_2026_T")) throw new Error("Invalid LR crosswalk");
  const rows = papers.flatMap((paper, i) => {
    const { year } = paper;
    if (year !== 2022 + i) throw new Error("LR audit papers must be unique and ordered");
    const profile = crosswalk.get(`LEET_${year}_T`);
    const formats = [...paper.formats.join("")], stems = [...paper.stems.join("")];
    if (formats.indexOf("G") + 1 !== graphPositions[i] || profile && profile.items.length !== 40) throw new Error("Invalid LR paper");
    return formats.map((format, index) => {
      const question = index + 1, position = profile?.items[index];
      const response = "ABC".includes(format) ? "standard_three" : format === "G" ? "graph" :
        format === "F" ? "four" : format === "O" ? "ranking" : position?.mode ?? "direct_family";
      if (position && (position.q !== question || (response === "standard_three" ? position.mode !== "combination" :
          response === "graph" ? position.mode !== "diagram" : !["direct", "completion"].includes(position.mode)))) {
        throw new Error(`Inconsistent LR crosswalk at ${year} Q${question}`);
      }
      const operation = historicalTags[`${year}:${question}`] ?? (format === "G" ? "argument_graph" : null);
      return { year, question, observedFormat: format, observedStem: stems[index], response, operation,
        sourceProfile: profile?.id ?? null, task: position?.task ?? null, skill: position?.skill ?? null,
        negative: position?.negative ?? null, proof: operation === "argument_graph" ? "graph" : operation === "finite_constraints" ? "finite" : null,
        edition: year === 2027 ? "supplied edition" : "odd-numbered edition", location: Math.ceil(question / 2),
        provenance, annotation: operation ? "guide §§2.4, 5–6" : position ? "QuestionProfiles v3.0" : null,
        reviewStatus: position ? "catalog" : "source_review_required",
        reason: position ? null : "Full paper and polarity/task review required before historical generation." };
    });
  });
  const count = (column: "observedFormat" | "observedStem", codes: string) => [...codes].map(code => rows.filter(row => row[column] === code).length).join();
  if (rows.length !== 240 || count("observedFormat", "ABCDGFO") !== "94,75,30,33,6,1,1" ||
      count("observedStem", "IAEX") !== "80,67,46,47" ||
      rows.find(r => r.observedFormat === "F")?.year !== 2022 || rows.find(r => r.observedFormat === "F")?.question !== 6 ||
      rows.find(r => r.observedFormat === "O")?.year !== 2027 || rows.find(r => r.observedFormat === "O")?.question !== 3) {
    throw new Error("Unexpected LR audit distribution");
  }
  return rows;
}
export const auditAsset = () => asset("lr-audit.json");
