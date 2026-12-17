import { closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, realpathSync, renameSync,
  unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import OpenAI from "openai";
import { z } from "zod";
import { acceptsLeetModel } from "../src/leet/assets.js";
import { scriptedModel } from "./fixtures/leet-model.js";
import { anonymize, pilotStarts, pilotSummary, runPilot, upperBound, type Config, type PilotJournal, type Provider } from "./leet-pilot-runner.js";

const { values: args } = parseArgs({ options: {
  live: { type: "boolean" }, "dry-run": { type: "boolean" }, "out-dir": { type: "string" },
  "cap-usd": { type: "string" }, "input-rate": { type: "string" }, "output-rate": { type: "string" },
  "engineer-model": { type: "string" }, "solver-model": { type: "string" }, "review-file": { type: "string" },
} });
const rate = (value: string | undefined, label: string) => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) throw new Error(`Supply a positive ${label}.`);
  return parsed;
};

const repo = realpathSync(fileURLToPath(new URL("../..", import.meta.url)));
const inside = (parent: string, target: string) => {
  const part = relative(parent, target);
  return part === "" || (!part.startsWith("..") && !isAbsolute(part));
};
function outputDirectory(path: string | undefined) {
  if (!path) return mkdtempSync(join(tmpdir(), "leet-pilot-"));
  const target = resolve(path);
  let existing = target;
  while (!existsSync(existing)) existing = dirname(existing);
  const prospective = resolve(realpathSync(existing), relative(existing, target));
  if (inside(repo, prospective)) throw new Error("Choose a private output directory outside the Git checkout.");
  mkdirSync(target, { recursive: true, mode: 0o700 });
  return realpathSync(target);
}
function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, "utf8"));
}
function writePrivate(dir: string, name: string, value: unknown) {
  const temporary = join(dir, `.${name}.${process.pid}.tmp`);
  writeFileSync(temporary, JSON.stringify(value, null, 2) + "\n", { mode: 0o600, flag: "wx" });
  renameSync(temporary, join(dir, name));
}
const rating = z.strictObject({ id: z.string(), key: z.number().int().min(1).max(5).nullable(),
  alternative: z.string(), decisiveFact: z.string().min(1), attractiveError: z.string().min(1),
  alignment: z.number().int().min(0).max(2), distractors: z.number().int().min(0).max(2),
  korean: z.number().int().min(0).max(2), evidence: z.number().int().min(0).max(2) });
const reviewer = z.strictObject({ reviewer: z.string().trim().min(1), ratings: z.array(rating) });
const reviews = z.strictObject({ independent: z.array(reviewer).length(2), adjudicated: z.array(rating) });

const starts = pilotStarts();
const estimated = args.live || args["dry-run"];
const config: Config = {
  mode: args.live ? "live" : "scripted",
  models: { engineer: args["engineer-model"] ?? "scripted", solver: args["solver-model"] ?? "scripted" },
  capUsd: args.live ? rate(args["cap-usd"], "--cap-usd") : 0,
  rates: { input: estimated ? rate(args["input-rate"], "--input-rate") : 0,
    output: estimated ? rate(args["output-rate"], "--output-rate") : 0 },
};
if (args["dry-run"]) {
  console.log(JSON.stringify({ starts: 120, englishSmokes: 1, cleanCalls: 242, worstCaseUsd: upperBound(config, starts) }, null, 2));
} else {
  if (args.live && (!args["out-dir"] || !process.env.OPENAI_API_KEY ||
      !Object.values(config.models).every(acceptsLeetModel))) {
    throw new Error("Live mode requires an explicit output directory, OPENAI_API_KEY, and both supported model IDs.");
  }
  if (args["review-file"] && !args["out-dir"]) throw new Error("Review import requires the existing --out-dir.");
  const dir = outputDirectory(args["out-dir"]);
  const journalPath = join(dir, "journal.json");
  const lock = join(dir, "run.lock");
  const locked = openSync(lock, "wx", 0o600);
  const stop = (code: number) => {
    unlinkSync(lock);
    process.exit(code);
  };
  process.once("SIGINT", () => stop(130));
  process.once("SIGTERM", () => stop(143));
  try {
    writeFileSync(locked, String(process.pid));
    const prior = existsSync(journalPath) ? readJson(journalPath) as PilotJournal : undefined;
    if (args["review-file"]) {
      if (!prior || prior.config.mode !== "live" || prior.rows.filter(row => !row.smoke).length !== 120 ||
          prior.rows.some(row => row.status === "running" || row.status === "budget")) {
        throw new Error("Review import requires a finished live comparison.");
      }
      const review = reviews.parse(readJson(args["review-file"]));
      const ids = anonymize(prior).map(entry => entry.id).sort().join();
      if (review.independent[0].reviewer === review.independent[1].reviewer ||
          [...review.independent.map(entry => entry.ratings), review.adjudicated].some(rows =>
            rows.map(row => row.id).sort().join() !== ids)) throw new Error("Collect two independent ratings and one adjudication per anonymized item.");
      writePrivate(dir, "review-retained.json", review);
      writePrivate(dir, "summary.json", pilotSummary(prior, review.adjudicated));
    } else {
      const client = args.live ? new OpenAI({ timeout: 110_000, maxRetries: 0 }) : null;
      const provider: Provider = async ({ role, system, user, schema, model, maxOutput }) => {
        if (!client) return { value: await scriptedModel(role, JSON.parse(user)), usage: { input: 0, output: 0 } };
        const response = await client.chat.completions.create({ model, messages: [{ role: "system", content: system },
          { role: "user", content: user }], max_completion_tokens: maxOutput,
          response_format: { type: "json_schema", json_schema: schema as { name: string; strict: boolean; schema: Record<string, unknown> } } });
        const usage = response.usage ? { input: response.usage.prompt_tokens, output: response.usage.completion_tokens } : null;
        if (response.choices[0]?.finish_reason !== "stop") return { value: null, usage, error: "truncated" };
        try { return { value: JSON.parse(response.choices[0].message.content ?? ""), usage }; }
        catch { return { value: null, usage, error: "json" }; }
      };
      const journal = await runPilot(config, starts, provider, value => writePrivate(dir, "journal.json", value), prior);
      const anonymous = anonymize(journal);
      writePrivate(dir, "blind-review.json", anonymous.map(({ id, row }) => ({ id, problem: row.copy })));
      writePrivate(dir, "review-key.json", anonymous.map(({ id, row }) => ({ id, operation: row.operation,
        index: row.key?.index, reason: row.key?.reason })));
      writePrivate(dir, "summary.json", pilotSummary(journal));
    }
    console.log(`Pilot records saved to ${dir}`);
  } finally { closeSync(locked); unlinkSync(lock); }
}
