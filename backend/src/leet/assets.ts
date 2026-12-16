import { asset, catalogVersion, hash } from "./catalog.js";
import { z } from "zod";
import { roleSchemas, type Role } from "./contracts.js";

export const roles = Object.keys(roleSchemas) as Role[];
const guide = asset("DesignGuide.md").split("\n## 7. Worked examples")[0];
const writer = asset("ExamWriter.md");
const inventory = new Map(asset("SHA256SUMS").trim().split("\n").map(line => {
  const [digest, name] = line.split("  ");
  return [name, digest];
}));
for (const name of ["DesignGuide.md", "ExamWriter.md", "QuestionProfiles.json", "choice-policy.json", "model-ids.json", ...roles.map(role => `roles/${role}.md`)]) {
  if (hash(asset(name)) !== inventory.get(name)) throw new Error(`LEET asset hash mismatch: ${name}`);
}
export const prompts = Object.fromEntries(roles.map(role => [role, asset(`roles/${role}.md`)])) as Record<Role, string>;
export function rolePrompt(role: Role) {
  // Reference prose is part of the writing instructions only. The worked examples are editorial references.
  return role === "architect" ? [prompts[role], writer, guide].join("\n\n") : prompts[role];
}
// The provider currently publishes these release IDs without dated snapshots.
const modelIds = new Set(z.array(z.string()).parse(JSON.parse(asset("model-ids.json"))));
export const acceptsLeetModel = (id: string | undefined) =>
  !!id && (modelIds.has(id) || /\d{4}-\d{2}-\d{2}$/.test(id));

const policyText = asset("choice-policy.json");
export const choicePolicy = z.strictObject({
  lengthRatio: z.number().gt(1), lengthDifference: z.number().positive(), minMeanLength: z.number().positive(),
  englishOverlap: z.number().min(0).max(1), koreanOverlap: z.number().min(0).max(1),
  overlapLead: z.number().min(0).max(1),
}).parse(JSON.parse(policyText));
export const pins = {
  catalog: catalogVersion,
  prompts: Object.fromEntries(roles.map(role => [role, hash(rolePrompt(role))])),
  schema: "leet-contract-v1",
  rendering: "leet-printed-v1",
  policy: `leet-release-v1-${hash(policyText)}`,
};
export const pinVersion = hash(JSON.stringify(pins));
