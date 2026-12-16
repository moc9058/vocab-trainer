import OpenAI from "openai";
import type { CompletionUsage } from "openai/resources/completions";
import { Firestore } from "@google-cloud/firestore";
import { config } from "dotenv";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";
import { TOPICS, type Word, type Topic, type LLMTier, type LLMModelConfig, type LLMModelSource } from "./types.js";
import { logTokenUsage, ensureModelInCostConfig, getLLMModelConfig } from "./firestore.js";
import { ROUTE_TO_FEATURE, LLM_FEATURES } from "./llm-features.js";
import {
  getLLMRequestSignal, withLLMBudget, awaitWithLLMSignal, LLM_BUDGET_MS,
  IMPORT_LLM_BUDGET_MS, LLM_ATTEMPT_TIMEOUT_MS, IMPORT_WORKER_BUDGET_MS,
} from "./llm-budget.js";

const __dirname = dirname(fileURLToPath(import.meta.url));

// Load .env from project root (takes priority over Firestore)
config({ path: resolve(__dirname, "../../.env") });

// Abort a streaming LLM call if no chunks arrive within this window
const STREAM_IDLE_MS = 30_000;

let client: OpenAI | null = null;
let modelMini = "";
let modelFull = "";
let modelFallback = "";
let initPromise: Promise<void> | null = null;

async function loadLLMConfig(): Promise<void> {
  // If all env vars are already set (from .env), skip Firestore
  if (
    process.env.OPENAI_API_KEY &&
    process.env.OPENAI_MODEL_MINI &&
    process.env.OPENAI_MODEL_FULL
  ) {
    return;
  }

  // Fetch from Firestore config/llm
  try {
    const db = new Firestore({
      // Honoured for the same reason firestore.ts does: without it the client
      // resolves the project from ADC, so a local run reads config/llm out of
      // whatever project gcloud is pointed at and silently finds no API key.
      // Unset (the deployed case) keeps the ADC behaviour.
      projectId: process.env.FIRESTORE_PROJECT || undefined,
      databaseId: process.env.FIRESTORE_DATABASE_ID || "vocab-database",
      ignoreUndefinedProperties: true,
    });
    const doc = await db.collection("config").doc("llm").get();
    if (doc.exists) {
      const data = doc.data()!;
      for (const key of [
        "OPENAI_API_KEY",
        "OPENAI_MODEL_MINI",
        "OPENAI_MODEL_FULL",
        "OPENAI_MODEL_FALLBACK",
      ]) {
        if (!process.env[key] && data[key]) {
          process.env[key] = data[key] as string;
        }
      }
      console.log("LLM config loaded from Firestore");
    } else {
      console.warn("No LLM config found in Firestore (config/llm)");
    }
  } catch (err) {
    console.error("Failed to load LLM config from Firestore:", err);
  }
}

// Single shared promise — all concurrent callers await the same initialization
async function ensureInit(): Promise<void> {
  if (!initPromise) {
    initPromise = (async () => {
      await loadLLMConfig();
      if (!process.env.OPENAI_API_KEY) {
        throw new Error("OPENAI_API_KEY is not configured");
      }
      if (!process.env.OPENAI_MODEL_MINI) {
        throw new Error("OPENAI_MODEL_MINI is not configured");
      }
      client = new OpenAI({
        apiKey: process.env.OPENAI_API_KEY,
        maxRetries: 2,
        timeout: LLM_ATTEMPT_TIMEOUT_MS,
      });
      modelMini = process.env.OPENAI_MODEL_MINI;
      modelFull = process.env.OPENAI_MODEL_FULL ?? "";
      modelFallback = process.env.OPENAI_MODEL_FALLBACK ?? "";
    })();
    // A rejected promise would otherwise stay cached for the process lifetime,
    // so a first call made before the config was reachable would keep rethrowing
    // the same stale error even after the config was fixed. Clearing lets the
    // next caller retry.
    initPromise.catch(() => {
      initPromise = null;
    });
  }
  return initPromise;
}

export async function createOpenAIClient(): Promise<OpenAI> {
  await ensureInit();
  return client!;
}

export async function getModelMini(): Promise<string> {
  await ensureInit();
  return modelMini;
}

export async function getModelFull(): Promise<string> {
  await ensureInit();
  return envModelForTier("full");
}

// --- Per-feature model assignments (config/llm_models) ---
//
// Read through a SHORT TTL rather than memoized like `initPromise`: the settings
// screen writes this document at runtime, and Cloud Run serves several
// instances, so invalidating only the one that handled the PUT would leave the
// others on the old model until the next deploy. 30s is the worst-case lag for
// an instance that did not serve the write.
const MODEL_CONFIG_TTL_MS = 30_000;
let modelConfigCache: { data: LLMModelConfig | null; at: number } | null = null;
let modelConfigInFlight: Promise<LLMModelConfig | null> | null = null;

/**
 * NEVER THROWS. Seven code paths now depend on this read that previously needed
 * no Firestore at all, so a transient failure must degrade to the env defaults
 * rather than take every LLM call down — the same posture `loadLLMConfig` takes.
 */
async function readModelConfig(): Promise<LLMModelConfig | null> {
  const now = Date.now();
  if (modelConfigCache && now - modelConfigCache.at < MODEL_CONFIG_TTL_MS) {
    return modelConfigCache.data;
  }
  // Share one refresh between concurrent callers: the smart-add queue runs 4 at
  // a time, and without this each would fire its own read the moment the TTL
  // lapses.
  if (modelConfigInFlight) return modelConfigInFlight;

  modelConfigInFlight = (async () => {
    try {
      const data = await getLLMModelConfig();
      modelConfigCache = { data, at: Date.now() };
      return data;
    } catch (err) {
      console.error("Failed to read config/llm_models, using previous value:", err);
      return modelConfigCache?.data ?? null;
    } finally {
      modelConfigInFlight = null;
    }
  })();
  return modelConfigInFlight;
}

/** Called by `PUT /api/llm-config` so the writing instance reflects its own
 *  change immediately instead of waiting out the TTL. */
export function invalidateModelConfigCache(): void {
  modelConfigCache = null;
}

/**
 * Pick the model for one call.
 *
 * Order: explicit per-feature assignment -> tier default from the settings UI ->
 * the env / `config/llm` value.
 *
 * Note this INVERTS the rule in `loadLLMConfig`, where env always wins. That is
 * deliberate: per-feature assignment has no env equivalent, and a settings
 * screen whose saved value silently does nothing is broken. `.env` remains the
 * bootstrap fallback.
 */
export async function resolveModel(tier: LLMTier, route: string): Promise<string> {
  await ensureInit();
  const cfg = await readModelConfig();

  const featureKey = ROUTE_TO_FEATURE.get(route);
  const assigned = featureKey ? cfg?.features?.[featureKey] : undefined;
  if (assigned) return assigned;

  const tierDefault = cfg?.defaults?.[tier];
  if (tierDefault) return tierDefault;

  return envModelForTier(tier);
}

/** The env / `config/llm` floor of the resolution order. Assumes `ensureInit`
 *  has run. The full tier may legitimately be unconfigured, hence the throw —
 *  shared with `getModelFull` so the check exists once. */
function envModelForTier(tier: LLMTier): string {
  if (tier === "mini") return modelMini;
  if (!modelFull) {
    throw new Error("OPENAI_MODEL_FULL is not configured");
  }
  return modelFull;
}

/**
 * Apply the `resolveModel` rule to every feature in `LLM_FEATURES` at once, for
 * the settings screen: what would each feature use, and where did that come
 * from. Kept here beside `resolveModel` so the two cannot drift — this is the
 * ONLY other place the resolution order is written down.
 */
export function resolveEffectiveModels(
  config: LLMModelConfig,
  fallbacks: { mini: string; full: string }
): Record<string, { model: string; source: LLMModelSource }> {
  const out: Record<string, { model: string; source: LLMModelSource }> = {};
  for (const feature of LLM_FEATURES) {
    const assigned = config.features?.[feature.key];
    if (assigned) {
      out[feature.key] = { model: assigned, source: "feature" };
      continue;
    }
    const tierDefault = config.defaults?.[feature.defaultTier];
    if (tierDefault) {
      out[feature.key] = { model: tierDefault, source: "default" };
      continue;
    }
    out[feature.key] = { model: fallbacks[feature.defaultTier], source: "env" };
  }
  return out;
}

export async function recordUsage(
  usage: CompletionUsage | undefined,
  model: string,
  caller: string,
  route: string
): Promise<void> {
  if (!usage) return;
  try {
    ensureModelInCostConfig(model).catch(() => {});
    await logTokenUsage({
      timestamp: new Date().toISOString(),
      model,
      caller,
      route,
      promptTokens: usage.prompt_tokens,
      completionTokens: usage.completion_tokens,
      totalTokens: usage.total_tokens,
      cachedTokens: usage.prompt_tokens_details?.cached_tokens ?? undefined,
    });
  } catch (err) {
    console.error("Failed to record token usage:", err);
  }
}

/**
 * THE one LLM entry point. Every model call in the app goes through here; the
 * three axes that used to be seven hand-expanded functions are now options:
 *
 * - `tier`   — "mini" (default) or "full". Only the FALLBACK when neither a
 *              per-feature assignment nor a tier default exists in
 *              `config/llm_models` (see `resolveModel`).
 * - `schema` — present → `response_format: json_schema`; absent → `json_object`.
 * - `onChunk`— present → streaming with a 30s idle abort; deltas are forwarded
 *              as they arrive and the full accumulated text is returned either way.
 * - `route`  — REQUIRED. Doubles as the per-feature token-accounting label and
 *              the model-assignment key: register it in `llm-features.ts` to make
 *              the feature configurable from the LLM Models screen (an
 *              unregistered route just falls through to the tier default).
 */
export interface LLMCallOptions {
  onUsage?: (usage: CompletionUsage | undefined, model: string) => void;
  model?: string; // Optional frozen model selection for versioned assessment sessions.
  system: string;
  user: string;
  route: string;
  tier?: LLMTier;
  schema?: Record<string, unknown>;
  onChunk?: (chunk: string) => void;
  maxOutputTokens?: number;
  maxInputBytes?: number;
  /** Server-owned worker settings; never taken from a public request body. */
  worker?: { model: string; timeoutMs?: number; onUsage: (usage: CompletionUsage | undefined, model: string) => Promise<void> };
}

export async function callLLM(opts: LLMCallOptions): Promise<string> {
  const timeoutMs = opts.worker ? (opts.worker.timeoutMs ?? IMPORT_WORKER_BUDGET_MS) : opts.route === "import/analyze-stream"
    ? IMPORT_LLM_BUDGET_MS : LLM_BUDGET_MS;
  return withLLMBudget(timeoutMs, getLLMRequestSignal(), async (signal) => {
    try {
      return await callLLMWithSignal(opts, signal);
    } catch (err) {
      // Preserve the deadline/disconnect reason instead of the SDK's generic abort.
      signal.throwIfAborted();
      throw err;
    }
  });
}

async function callLLMWithSignal(opts: LLMCallOptions, signal: AbortSignal): Promise<string> {
  const { system, user, route, tier = "mini", schema, onChunk } = opts;
  if (opts.maxInputBytes && Buffer.byteLength(system + user) > opts.maxInputBytes) throw new Error("LLM_INPUT_LIMIT");
  const cl = await awaitWithLLMSignal(createOpenAIClient(), signal);
  const model = opts.model ?? opts.worker?.model ?? await awaitWithLLMSignal(resolveModel(tier, route), signal);
  signal.throwIfAborted();
  const messages = [
    { role: "system" as const, content: system },
    { role: "user" as const, content: user },
  ];
  // The SDK's response_format type predates json_schema — the API accepts it,
  // the type does not, hence the one cast in the codebase.
  const response_format = (schema
    ? { type: "json_schema", json_schema: schema }
    : { type: "json_object" }) as { type: "json_object" };

  let streamedContent = false;
  const emitChunk = onChunk
    ? (chunk: string) => {
        streamedContent = true;
        onChunk(chunk);
      }
    : undefined;

  try {
    return await runCompletion(model, emitChunk);
  } catch (err) {
    signal.throwIfAborted();
    if (
      opts.worker ||
      !modelFallback ||
      modelFallback === model ||
      streamedContent ||
      !isModelUnavailable(err)
    ) {
      throw err;
    }
    console.warn(
      `LLM model '${model}' is unavailable for ${route}; retrying once with '${modelFallback}'.`
    );
    return runCompletion(modelFallback, emitChunk);
  }

  async function runCompletion(activeModel: string, chunkHandler?: (chunk: string) => void) {
    if (!chunkHandler) {
      const response = await cl.chat.completions.create(
        { model: activeModel, messages, response_format, ...(opts.maxOutputTokens ? { max_completion_tokens: opts.maxOutputTokens } : {}) }, { signal, ...(opts.worker ? { timeout: opts.worker.timeoutMs ?? IMPORT_WORKER_BUDGET_MS, maxRetries: 0 } : {}) },
      );
      signal.throwIfAborted();
      opts.onUsage?.(response.usage, activeModel);
      if (opts.worker) await opts.worker.onUsage(response.usage, activeModel);
      else if (opts.model) await recordUsage(response.usage, activeModel, "callLLM", route);
      else recordUsage(response.usage, activeModel, "callLLM", route);
      if (opts.worker && response.choices[0]?.finish_reason !== "stop") throw new Error("IMPORT_OUTPUT_LIMIT");
      return response.choices[0]?.message?.content ?? "";
    }

    const abortController = new AbortController();
    const stream = await cl.chat.completions.create(
      {
        model: activeModel,
        messages,
        response_format,
        ...(opts.maxOutputTokens ? { max_completion_tokens: opts.maxOutputTokens } : {}),
        stream: true,
        stream_options: { include_usage: true },
      },
      { signal: AbortSignal.any([signal, abortController.signal]), ...(opts.worker ? { timeout: opts.worker.timeoutMs ?? IMPORT_WORKER_BUDGET_MS, maxRetries: 0 } : {}) }
    );
    let full = "";
    let usage: CompletionUsage | undefined;
    let idledOut = false;
    let finishReason: string | null = null;
    const armIdle = () => setTimeout(() => {
      idledOut = true;
      abortController.abort();
    }, opts.worker ? (opts.worker.timeoutMs ?? IMPORT_WORKER_BUDGET_MS) : STREAM_IDLE_MS);
    let idleTimer = armIdle();
    try {
      for await (const chunk of stream) {
        clearTimeout(idleTimer);
        idleTimer = armIdle();
        if (chunk.choices[0]?.finish_reason) finishReason = chunk.choices[0].finish_reason;
        const delta = chunk.choices[0]?.delta?.content ?? "";
        if (delta) {
          full += delta;
          chunkHandler(delta);
        }
        if (chunk.usage) {
          usage = chunk.usage;
        }
      }
    } catch (err) {
      if (idledOut) throw new Error("LLM stream stalled for 30s.");
      throw err;
    } finally {
      clearTimeout(idleTimer);
    }
    signal.throwIfAborted();
    opts.onUsage?.(usage, activeModel);
    if (opts.worker) await opts.worker.onUsage(usage, activeModel);
    else if (opts.model) await recordUsage(usage, activeModel, "callLLM", route);
    else recordUsage(usage, activeModel, "callLLM", route);
    if (opts.worker && finishReason !== "stop") throw new Error("IMPORT_OUTPUT_LIMIT");
    return full;
  }
}

/** Retry only failures that mean the selected model is absent or inaccessible.
 * Rate limits, authentication failures, timeouts and content errors must retain
 * their original semantics rather than silently doubling work or cost. */
function isModelUnavailable(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const apiError = err as { status?: number; code?: string | null };
  return apiError.status === 403 || apiError.status === 404 || apiError.code === "model_not_found";
}

export function stripMarkdownFences(text: string): string {
  return text.replace(/^```(?:json)?\s*\n?/gm, "").replace(/\n?```\s*$/gm, "").trim();
}

const topicsSet = new Set<string>(TOPICS);

export function validateWord(w: unknown): w is Omit<Word, "id" | "level"> {
  if (!w || typeof w !== "object") return false;
  const obj = w as Record<string, unknown>;
  if (typeof obj.term !== "string" || !obj.term) return false;
  if (typeof obj.transliteration !== "string") return false;
  if (!Array.isArray(obj.definitions) || obj.definitions.length === 0) return false;
  for (const m of obj.definitions as Record<string, unknown>[]) {
    if (!m.text || typeof m.text !== "object") return false;
    const txt = m.text as Record<string, string>;
    if (Object.keys(txt).length === 0) return false;
  }
  if (!Array.isArray(obj.examples) || obj.examples.length === 0) return false;
  // Pass through segments on examples if present (generated by LLM)
  for (const ex of obj.examples as Record<string, unknown>[]) {
    if (Array.isArray(ex.segments)) {
      // Keep segments as-is — validated downstream or by add-pinyin-segments script
    }
  }
  if (!Array.isArray(obj.topics)) return false;
  // Filter topics to valid ones
  obj.topics = (obj.topics as string[]).filter((t) => topicsSet.has(t));
  if ((obj.topics as string[]).length === 0) return false;
  return true;
}

export interface Segment {
  text: string;
  transliteration?: string;
}

/**
 * Shared response parser for `segmentBatch` and `fillSegmentPinyin` — both ask
 * for the same `{results: [{index, segments: [{text, pinyin?}]}]}` shape.
 */
function parseSegmentResponse(raw: string): Map<number, Segment[]> {
  const parsed = JSON.parse(stripMarkdownFences(raw));
  const results = new Map<number, Segment[]>();

  for (const entry of parsed.results ?? []) {
    if (typeof entry?.index !== "number" || !Array.isArray(entry?.segments)) continue;
    const segs: Segment[] = [];
    for (const seg of entry.segments) {
      if (typeof seg?.text !== "string" || seg.text.length === 0) continue;
      // Drop dirty segments: text must be composed entirely of Han characters
      // or Latin letters. This catches pure punctuation ("，") and mixed
      // content ("，所以") alike.
      if (!/^[\p{Script=Han}a-zA-Z]+$/u.test(seg.text)) continue;
      if (typeof seg.pinyin === "string" && seg.pinyin.length > 0) {
        segs.push({ text: seg.text, transliteration: seg.pinyin });
      } else {
        segs.push({ text: seg.text });
      }
    }
    if (segs.length > 0) {
      results.set(entry.index, segs);
    }
  }

  return results;
}

/** Call LLM to segment a batch of sentences into words with pinyin */
export async function segmentBatch(
  sentences: string[],
  config?: { prompt: string; schema: Record<string, unknown> }
): Promise<Map<number, Segment[]>> {
  const systemPrompt = config?.prompt
    ?? `You are a Chinese language expert. Segment Chinese sentences into individual words, providing pinyin with tone marks for each Chinese word. Non-Chinese tokens (punctuation, numbers, English text) should have no pinyin.

Return a JSON object with a "results" key containing an array. Each entry has:
- "index": the sentence number (0-based)
- "segments": array of {"text": "...", "pinyin": "..."} objects. Omit "pinyin" for non-Chinese tokens.

Rules:
- Segment into natural Chinese words (not individual characters unless they are standalone words)
- Use tone marks on pinyin (e.g. "nǐ hǎo" not "ni3 hao3")
- Multi-syllable words get space-separated pinyin (e.g. "xuéshēng" for 学生)
- Exclude punctuation, numbers, and all non-word tokens — only include actual Chinese words or terms`;

  const numbered = sentences
    .map((s, i) => `${i}. ${s}`)
    .join("\n");
  const userPrompt = `Segment these Chinese sentences:\n\n${numbered}`;

  const raw = await callLLM({
    system: systemPrompt,
    user: userPrompt,
    schema: config?.schema,
    route: "llm/segment-batch",
  });
  return parseSegmentResponse(raw);
}

const TONE_MARKS: Record<string, string[]> = {
  a: ["ā", "á", "ǎ", "à"],
  e: ["ē", "é", "ě", "è"],
  i: ["ī", "í", "ǐ", "ì"],
  o: ["ō", "ó", "ǒ", "ò"],
  u: ["ū", "ú", "ǔ", "ù"],
  "ü": ["ǖ", "ǘ", "ǚ", "ǜ"],
};

/**
 * Rewrite numbered pinyin into tone marks: "hao3" → "hǎo", "lv4" → "lǜ", "de5" → "de".
 *
 * A deterministic safety net under the prompt, not a replacement for it — the model
 * is told to emit marks directly, but a stray "shuo1" must never reach storage, since
 * tone marks are the whole point of the field. Mark placement follows the standard
 * rule (a/e win; in "ou" the o takes it; otherwise the last vowel), the same one
 * `frontend/src/components/PinyinInput.tsx` applies to typed input.
 */
export function toneMarkNumberedPinyin(text: string): string {
  return text.replace(/([a-zA-ZüÜ]+)([1-5])/g, (whole, syllable: string, digit: string) => {
    const tone = Number(digit);
    let out = syllable.replace(/v/g, "ü").replace(/V/g, "Ü");
    if (tone === 5) return out; // neutral tone carries no mark
    const lower = out.toLowerCase();
    let idx = -1;
    if (lower.includes("a")) idx = lower.indexOf("a");
    else if (lower.includes("e")) idx = lower.indexOf("e");
    else if (lower.includes("ou")) idx = lower.indexOf("o");
    else {
      for (let i = lower.length - 1; i >= 0; i--) {
        if ("iouü".includes(lower[i])) { idx = i; break; }
      }
    }
    const marked = idx === -1 ? undefined : TONE_MARKS[lower[idx]]?.[tone - 1];
    if (!marked) return whole; // not a romanizable syllable — leave it alone
    out = out.slice(0, idx) + marked + out.slice(idx + 1);
    return out;
  });
}

const GRAMMAR_TRANSLITERATION_SCHEMA = {
  name: "grammar_transliterations",
  strict: false,
  schema: {
    type: "object",
    required: ["results"],
    properties: {
      results: {
        type: "array",
        items: {
          type: "object",
          required: ["index", "tokens"],
          properties: {
            index: { type: "integer" },
            tokens: {
              type: "array",
              items: {
                type: "object",
                required: ["text", "pinyin"],
                properties: {
                  text: { type: "string" },
                  pinyin: { type: "string" },
                },
              },
            },
          },
        },
      },
    },
  },
};

const KANA = /[\p{Script=Hiragana}\p{Script=Katakana}ー]/u;
const CJK_CHAR = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー々〆]/u;

interface StatementPiece {
  text: string;
  /** True for a pure-Han run — the only kind that is a romanization candidate. */
  candidate: boolean;
}

/**
 * Cut a statement into maximal CJK and non-CJK runs.
 *
 * This is what makes the reading structurally safe: the placeholders, connectors
 * and Latin text never reach the model at all, so they cannot be dropped,
 * reordered or re-cased — an earlier whole-string prompt silently ate the leading
 * "s+" of 「s+使役動詞+人/もの+v」. Only pure-Han runs are candidates; a run holding
 * any kana is Japanese annotation (「状態を表す述語」) and is kept verbatim.
 */
export function splitStatementForReading(statement: string): StatementPiece[] {
  const pieces: StatementPiece[] = [];
  let buf = "";
  let bufIsCjk: boolean | null = null;
  const flush = () => {
    if (!buf) return;
    pieces.push({ text: buf, candidate: bufIsCjk === true && !KANA.test(buf) });
    buf = "";
  };
  for (const ch of statement) {
    const isCjk = CJK_CHAR.test(ch);
    if (bufIsCjk !== null && isCjk !== bufIsCjk) flush();
    bufIsCjk = isCjk;
    buf += ch;
  }
  flush();
  return pieces;
}

/**
 * Romanize Chinese grammar `statement`s into the `Grammar.transliteration` field.
 *
 * A statement is pattern notation, not a sentence ("敢+v", "v+得+很+adj"), so this is
 * NOT a plain romanization: only the Chinese lexical material may be converted, and
 * the element placeholders (v/o/s/n/adj…), connectors and Japanese metalanguage
 * labels have to survive byte-for-byte or the reading stops lining up with the
 * pattern it annotates.
 *
 * That alignment is guaranteed STRUCTURALLY, not by prompting: `splitStatementForReading`
 * cuts the statement in code, only the pure-Han runs are sent to the model, and the
 * result is reassembled here. The model's sole decision per run is "Chinese → pinyin"
 * or "Japanese grammatical term → leave it"; it is never in a position to drop or
 * reorder anything.
 *
 * Batched in one call (like `fillSegmentPinyin`) so a backfill amortizes the cost.
 * Returns a map of input index → transliteration. An index is absent when the
 * statement holds no Chinese at all ("adv+v/adj", "可能補語") — storing an echo of the
 * statement would print the quiz prompt twice instead of a reading.
 */
export async function fillGrammarTransliteration(
  statements: string[]
): Promise<Map<number, string>> {
  if (statements.length === 0) return new Map();

  const pieceLists = statements.map(splitStatementForReading);
  // Only statements with something romanizable cost a slot in the prompt.
  const asked = pieceLists
    .map((pieces, index) => ({ index, runs: [...new Set(pieces.filter((p) => p.candidate).map((p) => p.text))] }))
    .filter((entry) => entry.runs.length > 0);
  if (asked.length === 0) return new Map();

  const systemPrompt = `You are a Chinese language expert. Each input is one Chinese GRAMMAR PATTERN statement together with the Han-character runs that were extracted from it. For every run, decide what it is and answer accordingly.

- If the run is CHINESE material belonging to the pattern, give its Hanyu Pinyin. ALWAYS use tone marks (ā á ǎ à ē é ě è ī í ǐ ì ō ó ǒ ò ū ú ǔ ù ǖ ǘ ǚ ǜ). NEVER use tone numbers ("hao3") and never leave a toned syllable unmarked ("hao"). A neutral-tone syllable correctly carries no mark (的 → de, 了 → le, 着 → zhe). Join the syllables of one word without spaces (越来越 → yuèláiyuè, 学生 → xuéshēng).
- If the run is JAPANESE metalanguage — grammatical terminology naming a slot rather than Chinese to be read (程度副詞, 可能補語, 名詞句, 使役動詞, 形容詞化, 数量) — return an EMPTY pinyin. Use the surrounding statement to judge: a run standing next to kana or beside other Japanese labels is part of the annotation, not the pattern.
- Return every run you were given for that statement, with its text copied exactly.`;

  const userPrompt = asked
    .map(
      (entry) =>
        `${entry.index}. statement: ${statements[entry.index]}\n   runs: ${JSON.stringify(entry.runs)}`
    )
    .join("\n");

  const raw = await callLLM({
    system: systemPrompt,
    user: `Classify and read the Han runs of each grammar statement:\n\n${userPrompt}`,
    schema: GRAMMAR_TRANSLITERATION_SCHEMA,
    route: "llm/fill-grammar-transliteration",
  });
  const parsed = JSON.parse(stripMarkdownFences(raw));

  // index → (run text → pinyin)
  const readings = new Map<number, Map<string, string>>();
  for (const entry of parsed.results ?? []) {
    if (!Number.isInteger(entry?.index) || !Array.isArray(entry?.tokens)) continue;
    if (entry.index < 0 || entry.index >= statements.length) continue;
    const byText = new Map<string, string>();
    for (const token of entry.tokens) {
      if (typeof token?.text !== "string" || typeof token?.pinyin !== "string") continue;
      const pinyin = toneMarkNumberedPinyin(token.pinyin.trim());
      if (pinyin) byText.set(token.text, pinyin);
    }
    readings.set(entry.index, byText);
  }

  const results = new Map<number, string>();
  for (let i = 0; i < statements.length; i++) {
    const byText = readings.get(i);
    if (!byText || byText.size === 0) continue;
    let converted = false;
    const rebuilt = pieceLists[i]
      .map((piece) => {
        const pinyin = piece.candidate ? byText.get(piece.text) : undefined;
        if (!pinyin) return piece.text;
        converted = true;
        return pinyin;
      })
      .join("");
    // Nothing was Chinese after all — leave the field unset rather than storing
    // the statement as its own reading.
    if (converted) results.set(i, rebuilt);
  }

  return results;
}

/** Call LLM to fill pinyin for user-provided segment splits (no re-segmentation) */
export async function fillSegmentPinyin(
  items: Array<{ sentence: string; splits: string[] }>,
  config?: { prompt: string; schema: Record<string, unknown> }
): Promise<Map<number, Segment[]>> {
  const systemPrompt = config?.prompt
    ?? `You are a Chinese language expert. Each sentence has already been split into segments by the user. Your ONLY task is to provide pinyin with tone marks for each segment. Do NOT re-segment, merge, or split — use the provided splits exactly.

Return a JSON object with a "results" key containing an array. Each entry has:
- "index": the sentence number (0-based)
- "segments": array of {"text": "...", "pinyin": "..."} objects. The "text" values must match the input splits exactly. Omit "pinyin" for non-Chinese tokens (numbers, Latin text, punctuation).

Rules:
- Use tone marks on pinyin (e.g. "nǐ" not "ni3")
- Multi-syllable words get space-separated syllables (e.g. "xuéshēng" for 学生)
- Keep every input split as its own segment — no merging, no splitting`;

  const numbered = items
    .map((item, i) => `${i}. Sentence: ${item.sentence}\n   Segments: ${JSON.stringify(item.splits)}`)
    .join("\n");
  const userPrompt = `Fill pinyin for these Chinese sentences and their pre-defined segments:\n\n${numbered}`;

  const raw = await callLLM({
    system: systemPrompt,
    user: userPrompt,
    schema: config?.schema,
    route: "llm/fill-segment-pinyin",
  });
  return parseSegmentResponse(raw);
}
