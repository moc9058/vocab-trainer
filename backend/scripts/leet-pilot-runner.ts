import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { advance, initialWorkflow, RoleContractError } from "../src/leet/controller.js";
import { outputTokens, pinsFor, pinVersion, rolePrompt, writerContractFor } from "../src/leet/assets.js";
import { hash, profiles, resolveGeneration, specializePosition, type Assignment, type GenerationRequest } from "../src/leet/catalog.js";
import { responseSchema, type Key, type Role } from "../src/leet/contracts.js";
import { choicesForPosition, type Operation } from "../src/leet/lr-design.js";
import { proofPlan } from "../src/leet/verify-proof.js";
import { type PrintedUnit } from "../src/leet/render.js";

type Arm = "baseline" | "candidate";
type Pair = { id: string; operation: Operation; request: GenerationRequest;
  matched: { templateId: string; sourceQuestion: number; mode: string; negative: boolean;
    candidateSeed: string; baselineSeed: string; baselineMatch: string } };
const manifestText = readFileSync(new URL("./fixtures/leet/phase-1-baseline.json", import.meta.url), "utf8");
export const manifest = JSON.parse(manifestText) as { pinVersion: string; history: never[]; pairs: Pair[]; englishSmoke: GenerationRequest };

export type Start = { id: string; pair: string; arm: Arm; operation: Operation; assignment: Assignment; smoke?: true };
export function pilotStarts(): Start[] {
  if (manifest.pinVersion !== pinVersion || manifest.pairs.length !== 60) throw new Error("The frozen baseline no longer matches the workflow.");
  const starts = manifest.pairs.flatMap(pair => {
    const frozen = pair.matched;
    const item = profiles.get(frozen.templateId)?.items.find(position => position.q === frozen.sourceQuestion);
    if (!item || item.skill !== pair.request.skill || item.mode !== frozen.mode || item.negative !== frozen.negative) {
      throw new Error(`Frozen presentation drift at ${pair.id}.`);
    }
    const base = resolveGeneration(pair.request, manifest.history);
    const design = choicesForPosition(frozen.templateId, item, base.difficulty).find(card => card.operation === pair.operation);
    if (!design) throw new Error(`Invalid paired design at ${pair.id}.`);
    const candidateTask = item.task === "inference" ? "supported_inference" : specializePosition(item, frozen.candidateSeed).task;
    const baseline: Assignment = { ...base, seed: frozen.baselineSeed, items: [specializePosition(item, frozen.baselineSeed)] };
    const candidate: Assignment = { ...base, seed: frozen.candidateSeed, items: [{ ...item, task: candidateTask }],
      lrDesign: design, lrProof: proofPlan(candidateTask, design.operation) };
    return (["baseline", "candidate"] as const).map(arm => ({ id: `${pair.id}-${arm}`,
      pair: pair.id, arm, operation: pair.operation, assignment: arm === "baseline" ? baseline : candidate }));
  });
  starts.sort((a, b) => hash(manifestText + a.id).localeCompare(hash(manifestText + b.id)));
  const smoke = resolveGeneration(manifest.englishSmoke, [], true, true);
  return [...starts, { id: "english-smoke", pair: "english-smoke", arm: "candidate", operation: smoke.lrDesign!.operation,
    assignment: smoke, smoke: true }];
}

export type Usage = { input: number; output: number };
type Rates = { input: number; output: number }; // USD per million tokens
export type Config = { mode: "scripted" | "live"; models: Record<Role, string>; capUsd: number; rates: Rates };
type Call = { role: Role; model: string; reserved: number; cost: number | null; usage: Usage | null; error?: string };
export type PilotRow = { id: string; pair: string; arm: Arm; operation: Operation; smoke: boolean;
  status: "running" | "approved" | "withheld" | "failed" | "interrupted" | "budget";
  startedAt: number; finishedAt: number | null; retries: number; calls: Call[]; rejections: string[];
  repairs: { source: number; item: number }; copy?: PrintedUnit; key?: Key; error?: string };
export type PilotJournal = { fingerprint: string; secret: string; config: Config; rows: PilotRow[] };
type ProviderInput = { role: Role; system: string; user: string; schema: Record<string, unknown>; model: string; maxOutput: number };
export type Provider = (call: ProviderInput) => Promise<{ value: unknown; usage: Usage | null; error?: "truncated" | "json" }>;
const cap = 170_000;
const maxRepairs = 3;
const attemptsPerCheckpoint = 3;
const tokenSafety = 512;

export function upperBound(config: Config, starts: Start[]) {
  // Both arms get the same checkpoint limits. Use each actual provider schema.
  return starts.reduce((total, start) => total + (1 + maxRepairs) * attemptsPerCheckpoint *
    (["engineer", "solver"] as const).reduce((sum, role) => {
      const schema = responseSchema(role, writerContractFor(start.assignment));
      return sum + Math.ceil((cap + tokenSafety + Buffer.byteLength(JSON.stringify(schema))) * config.rates.input +
        outputTokens[role] * config.rates.output);
    }, 0), 0) / 1e6;
}
const spent = (rows: PilotRow[]) => rows.flatMap(row => row.calls).reduce((total, call) => total + (call.cost ?? call.reserved), 0);
const fingerprint = (config: Config, starts: Start[]) => hash(JSON.stringify([manifestText, config,
  starts.map(start => [start.id, pinsFor(start.assignment).version, start.assignment])]));
class BudgetStop extends Error {}

export async function runPilot(config: Config, starts: Start[], provider: Provider,
  save: (journal: PilotJournal) => void, restored?: PilotJournal): Promise<PilotJournal> {
  const identity = fingerprint(config, starts);
  if (restored && restored.fingerprint !== identity) throw new Error("The saved pilot uses different assignments, pins, models or budget.");
  const journal: PilotJournal = restored ?? { fingerprint: identity, secret: randomBytes(24).toString("hex"), config, rows: [] };
  for (const row of journal.rows.filter(row => row.status === "running")) {
    row.status = "interrupted";
    row.error = "stopped_during_start";
    row.finishedAt = Date.now();
  }
  save(journal);
  if (journal.rows.some(row => row.status === "budget")) return journal;
  let charged = spent(journal.rows);
  for (const start of starts) {
    if (journal.rows.some(row => row.id === start.id)) continue;
    if (charged >= Math.floor(config.capUsd * 1e6) && config.mode === "live") break;
    const row: PilotRow = { id: start.id, pair: start.pair, arm: start.arm, operation: start.operation,
      smoke: !!start.smoke, status: "running", startedAt: Date.now(), finishedAt: null, retries: 0,
      calls: [], rejections: [], repairs: { source: 0, item: 0 } };
    journal.rows.push(row);
    save(journal);
    const contract = writerContractFor(start.assignment);
    let state = initialWorkflow();
    try {
      for (let checkpoints = 0; checkpoints < 2 * (1 + maxRepairs) && !["approved", "withheld"].includes(state.stage); checkpoints++) {
        for (let attempt = 0; attempt < attemptsPerCheckpoint; attempt++) {
          try {
            const step = await advance(state, start.assignment, manifest.history, async (role, input) => {
              const system = rolePrompt(role, contract), user = JSON.stringify(input);
              const bytes = Buffer.byteLength(system + user);
              if (bytes > cap) throw new RoleContractError(role, "inputLimit");
              const model = config.models[role], schema = responseSchema(role, contract), maxOutput = outputTokens[role];
              const reserved = Math.ceil((bytes + tokenSafety + Buffer.byteLength(JSON.stringify(schema))) *
                config.rates.input + maxOutput * config.rates.output);
              if (config.mode === "live" && charged + reserved > Math.floor(config.capUsd * 1e6)) throw new BudgetStop();
              const receipt: Call = { role, model, reserved, usage: null, cost: null };
              row.calls.push(receipt);
              charged += reserved;
              save(journal);
              const result = await provider({ role, model, schema, system, user, maxOutput }).catch(error => {
                receipt.error = "provider_failure";
                save(journal);
                throw error;
              });
              if (result.usage) {
                receipt.usage = result.usage;
                receipt.cost = Math.ceil(result.usage.input * config.rates.input + result.usage.output * config.rates.output);
                charged += receipt.cost - reserved;
              }
              if (result.error) {
                receipt.error = result.error;
                save(journal);
                throw new RoleContractError(role, result.error);
              }
              save(journal);
              return result.value;
            });
            state = step.state;
            if (step.rejection) row.rejections.push(step.rejection.rule);
            row.repairs = { source: state.sourceRewrites, item: state.itemRewrites };
            break;
          } catch (error) {
            if (error instanceof BudgetStop || error instanceof RoleContractError || attempt + 1 === attemptsPerCheckpoint) throw error;
            row.retries++;
          } finally {
            save(journal);
          }
        }
      }
      row.status = state.stage === "approved" ? "approved" : state.stage === "withheld" ? "withheld" : "failed";
      if (state.stage === "approved") {
        row.copy = state.printed!;
        row.key = state.approvals[0].publishedKey;
      }
      if (row.status === "failed") row.error = "checkpoint_budget";
    } catch (error) {
      row.status = error instanceof BudgetStop ? "budget" : "failed";
      row.error = error instanceof BudgetStop ? "spend_cap" : error instanceof RoleContractError ?
        `${error.role}:${error.rule}` : "provider_failure";
    }
    row.finishedAt = Date.now();
    save(journal);
    if (row.status === "budget") break;
  }
  return journal;
}

export function anonymize(journal: PilotJournal) {
  return journal.rows.filter(row => row.status === "approved" && !row.smoke).map(row => ({
    id: hash(journal.secret + row.id).slice(0, 20), row,
  })).sort((a, b) => a.id.localeCompare(b.id));
}

export type Ratings = { id: string; key: number | null; alternative: string; decisiveFact: string; attractiveError: string;
  alignment: number; distractors: number; korean: number; evidence: number };
function wilson(successes: number, total: number) {
  const z = 1.96, p = successes / total, denominator = 1 + z * z / total;
  const mid = (p + z * z / (2 * total)) / denominator;
  const half = z * Math.sqrt(p * (1 - p) / total + z * z / (4 * total * total)) / denominator;
  return [Math.max(0, mid - half), Math.min(1, mid + half)];
}

export function pilotSummary(journal: PilotJournal, adjudicated?: Ratings[]) {
  const anonymous = new Map(anonymize(journal).map(({ id, row }) => [id, row]));
  const usable = new Set(adjudicated?.filter(rating => {
    const row = anonymous.get(rating.id);
    return row?.key?.index === rating.key && !rating.alternative.trim() &&
      [rating.alignment, rating.distractors, rating.korean, rating.evidence].every(value => value === 2);
  }).map(rating => anonymous.get(rating.id)!.id));
  const arms = Object.fromEntries((["baseline", "candidate"] as const).map(arm => {
    const rows = journal.rows.filter(row => row.arm === arm && !row.smoke);
    const calls = rows.flatMap(row => row.calls);
    const counted = rows.filter(row => usable.has(row.id)).length;
    const elapsed = rows.map(row => (row.finishedAt ?? row.startedAt) - row.startedAt).sort((a, b) => a - b);
    const knownUsd = calls.reduce((sum, call) => sum + (call.cost ?? 0), 0) / 1e6;
    const incomplete = calls.some(call => call.cost === null);
    return [arm, { assigned: 60, started: rows.length, unstarted: 60 - rows.length,
      approved: rows.filter(row => row.status === "approved").length, approvalRate: rows.length ? rows.filter(row => row.status === "approved").length / rows.length : null,
      repaired: rows.filter(row => row.repairs.source || row.repairs.item).length,
      repairRate: rows.length ? rows.filter(row => row.repairs.source || row.repairs.item).length / rows.length : null,
      retries: rows.reduce((sum, row) => sum + row.retries, 0),
      unresolved: rows.filter(row => ["running", "interrupted", "budget"].includes(row.status)).length,
      failed: rows.filter(row => row.status === "failed" || row.status === "withheld").length, calls: calls.length,
      knownUsd, costIncomplete: incomplete, medianMilliseconds: elapsed.length ? elapsed[Math.floor(elapsed.length / 2)] : null,
      usable: adjudicated ? counted : null, usableRateInterval: adjudicated ? wilson(counted, 60) : null,
      usdPerUsable: adjudicated && counted && !incomplete ? knownUsd / counted : null }];
  }));
  const paired = adjudicated ? manifest.pairs.reduce((result, pair) => {
    const b = usable.has(`${pair.id}-baseline`), c = usable.has(`${pair.id}-candidate`);
    if (b === c) result.ties++;
    else if (c) result.candidateWins++;
    else result.baselineWins++;
    return result;
  }, { candidateWins: 0, baselineWins: 0, ties: 0 }) : null;
  return { mode: journal.config.mode, arms, paired, reviewComplete: !!adjudicated,
    englishSmoke: journal.rows.find(row => row.smoke)?.status ?? "unstarted",
    budgetExposureUsd: spent(journal.rows) / 1e6 };
}
