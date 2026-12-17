import { asset, catalogVersion, hash } from "./catalog.js";
import { z } from "zod";
import { responseSchema, roleSchemas, type Role, type WriterContract } from "./contracts.js";

const lrNames = ["lr-operations.json", "lr-positions.json", "lr-menus.json",
  "roles/engineer-lr.md", "roles/solver-lr.md"];
export const roles = Object.keys(roleSchemas) as Role[];
const inventory = new Map(asset("SHA256SUMS").trim().split("\n").map(line => {
  const [digest, name] = line.split("  ");
  return [name, digest];
}));
export function verifyAsset(name: string, content: string) {
  if (hash(content) !== inventory.get(name)) throw new Error(`LEET asset hash mismatch: ${name}`);
}
for (const name of ["DesignGuide.md", "ExamWriter.md", "QuestionProfiles.json", "choice-policy.json", "model-ids.json",
  ...roles.map(role => `roles/${role}.md`), ...lrNames]) verifyAsset(name, asset(name));
export const prompts = Object.fromEntries(roles.map(role => [role, asset(`roles/${role}.md`)])) as Record<Role, string>;
const lrPrompts = Object.fromEntries(roles.map(role => [role, `${prompts[role]}\n\n${asset(`roles/${role}-lr.md`)}`])) as Record<Role, string>;
export function rolePrompt(role: Role, contract: WriterContract = "legacy") {
  return contract === "legacy" ? prompts[role] : lrPrompts[role];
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
export const outputTokens: Record<Role, number> = { engineer: 12_288, solver: 4_096 };
export const pins = {
  catalog: catalogVersion,
  prompts: Object.fromEntries(roles.map(role => [role, hash(rolePrompt(role))])),
  workflow: "leet-standard-v2",
  schemas: Object.fromEntries(roles.map(role => [role, hash(JSON.stringify(responseSchema(role)))])),
  outputTokens,
  rendering: "leet-printed-v2",
  policy: `leet-standard-release-v2-${hash(policyText)}`,
};
export const pinVersion = hash(JSON.stringify(pins));

export const lrPins = {
  ...pins,
  workflow: "leet-lr-phase-1-v1",
  rendering: "leet-printed-v2-exact-set-v1",
  policy: `leet-lr-release-v1-${hash(policyText)}`,
  lrAssets: Object.fromEntries(lrNames.map(name => [name, inventory.get(name)])),
  lrWriterSchemas: Object.fromEntries((["standard_three", "designed"] as const).map(contract =>
    [contract, hash(JSON.stringify(responseSchema("engineer", contract)))])),
};
export const lrPinVersion = hash(JSON.stringify(lrPins));

export function previewVersion(pin: string, assignment: unknown) {
  return hash(JSON.stringify([pin, assignment]));
}
