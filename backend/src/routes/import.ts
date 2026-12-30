import { analyzeChineseArticle } from "../chinese-article-vocabulary.js";
import { canonical } from '../import-revisions.js';
import { chineseArticleWritesEnabled } from '../chinese-article.js';
import { detailedImportSchema, EXPLANATION_INSTRUCTIONS } from '../import-explanation-config.js';
import { validateMeaningUnits } from '../import-meaning-units.js';
import { parseSourceOrigin, ingestionDigest } from '../import-ingestions.js';
import { jobsConfigured, localJobs } from "../import-task-dispatch.js";
import { planImportBatches, jobActive, importSentenceTexts, sourceHash } from "../import-jobs.js";
import { splitImportSource, appendImportPart, subdivideImportPart, ImportCheckpointError } from "../import-parts.js";
import { sourceMatchesSentences } from "../import-reading-analysis.js";
import { compactImportSchema, COMPACT_IMPORT_INSTRUCTIONS, IMPORT_ELEMENT_INSTRUCTIONS } from "../import-analysis-config.js";
import type { FastifyPluginAsync } from "fastify";
import { callLLM, stripMarkdownFences } from "../llm.js";
import { openSSE } from "../sse.js";
import {
  lowercaseGrammarAbbreviations,
  normalizeAnalysis,
  repairChangedAnything,
} from "../import-analysis.js";
import {
  db,
  languageExists,
  getImportConfig,
  getAllGrammarItems,
  lookupWordsByTerms,
  saveImportSession,
  createImportIngestion,
  getImportSessions,
  getImportSession,
  mutateImportSession,
  deleteImportSession,
} from "../firestore.js";
import type {
  ImportAnalysisResult,
  ImportQuizPool,
  ImportSession,
  ImportSessionSummary,
} from "../types.js";

/** How many existing grammar `statement`s to show the model as style examples. */
const STYLE_EXAMPLE_LIMIT = 40;
/** Guard against a runaway article: terra over a long text is the app's priciest call. */
const MAX_TEXT_LENGTH = 8000;

function buildAnalyzeSystemPrompt(basePrompt: string, statements: string[]): string {
  if (statements.length === 0) return basePrompt;
  // Appended AFTER the static prompt so the cached prefix stays byte-identical
  // across requests (same rationale as routes/translation.ts).
  return (
    `${basePrompt}\n\n## Existing grammar statements (style reference)\n\n` +
    `Write the \`statement\` field in the same notation as these entries already in the user's database:\n\n` +
    statements.map((s) => `- ${lowercaseGrammarAbbreviations(s)}`).join("\n")
  );
}

function validateSavedReadings(paragraphs: ImportSession['paragraphs'] | undefined) {
  for (const paragraph of paragraphs ?? []) {
    if (!paragraph || !Array.isArray(paragraph.sentences)) throw new ImportCheckpointError(400, 'Invalid source paragraphs.');
    for (const sentence of paragraph.sentences) {
      if (!sentence || typeof sentence.text !== 'string') throw new ImportCheckpointError(400, 'Invalid source sentence.');
      const reading = sentence.readingAnalysis;
      if (reading?.comprehension?.meaningUnits !== undefined && (reading.sourceText !== sentence.text || !validateMeaningUnits(sentence.text, reading.comprehension.meaningUnits)
        || Buffer.byteLength(JSON.stringify(reading), 'utf8') > 150_000)) throw new ImportCheckpointError(400, 'Invalid or oversized meaning units.');
    }
  }
}

const importRoutes: FastifyPluginAsync = async (fastify) => {
  // Loaded lazily (and cached) rather than at registration: `config/import` is
  // seeded by a separate migration step, and a missing doc must not stop the
  // whole API from booting.
  let configPromise: ReturnType<typeof getImportConfig> | null = null;
  function loadConfig() {
    if (!configPromise) {
      configPromise = getImportConfig().catch((err) => {
        configPromise = null;
        throw err;
      });
    }
    return configPromise;
  }

  // SSE over POST — the article is too large for a query string, and the client
  // renders paragraphs as they stream in. Same transport shape as
  // /api/translation/translate-stream.
  fastify.post<{ Params: { language: string }; Body: { text: string; streamFormat?: "chunks" } }>(
    "/:language/analyze-stream",
    {
      schema: {
        body: {
          type: "object",
          required: ["text"],
          properties: {
            text: { type: "string", minLength: 1, maxLength: MAX_TEXT_LENGTH },
            streamFormat: { type: "string", enum: ["chunks"] },
          },
        },
      },
    },
    async (request, reply) => {
      const { language } = request.params;
      const { text } = request.body;
      if (language === "chinese" && chineseArticleWritesEnabled()) return reply.code(409).send({ code: "IMPORT_USE_JOB", message: "Refresh to start Chinese article analysis with the current reader." });
      if (text.length > 600) return reply.badRequest("Reload the page to use resumable article analysis for long sources.");

      if (!(await languageExists(language))) {
        return reply.notFound(`Language '${language}' not found`);
      }
      let analyzeSchema: Record<string, unknown>;
      let basePrompt: string;
      try {
        const config = await loadConfig();
        analyzeSchema = config.analyzeSchema;
        basePrompt = config.analyzePrompts?.[language];
      } catch (err) {
        return reply.internalServerError(
          `Import config unavailable (seed it with migrate-db-config-to-firestore.ts --prompts): ${
            err instanceof Error ? err.message : String(err)
          }`
        );
      }
      if (!basePrompt) {
        return reply.badRequest(`No import prompt configured for language '${language}'`);
      }

      const { sendEvent, close } = openSSE(request, reply);

      try {
        const grammarItems = await getAllGrammarItems(language);
        const statements = grammarItems
          .map((g) => g.statement)
          .filter(Boolean)
          .slice(0, STYLE_EXAMPLE_LIMIT);

        analyzeSchema = compactImportSchema(analyzeSchema);
        basePrompt += COMPACT_IMPORT_INSTRUCTIONS;
        sendEvent("analysis-start", {});
        let legacyText = "";
        const raw = await callLLM({
          system: buildAnalyzeSystemPrompt(basePrompt, statements),
          user: text,
          schema: analyzeSchema,
          tier: "full",
          onChunk: (chunk) => {
            if (request.body.streamFormat === "chunks") {
              sendEvent("analysis-chunk", { chunk });
            } else {
              // Cached clients keep working while the backend deploys first.
              legacyText += chunk;
              sendEvent("analysis-delta", { text: legacyText });
            }
          },
          route: "import/analyze-stream",
        });

        const { analysis, repair } = normalizeAnalysis(stripMarkdownFences(raw), language);
        if (!sourceMatchesSentences(text, analysis.paragraphs.flatMap(p => p.sentences).map(s => s.text))) {
          throw new Error("Analysis changed or omitted source text. Try importing fewer paragraphs.");
        }
        if (Buffer.byteLength(JSON.stringify(analysis), "utf8") > 850_000) {
          throw new Error("Analysis is too large to save. Import the source in smaller sections.");
        }
        if (repairChangedAnything(repair)) {
          // The model still files the odd word under a sentence it does not occur in.
          // Log what was corrected: silently reshaping the analysis would make a
          // systematic drift (a whole paragraph shifted by one) invisible.
          request.log.info({ repair }, "import: repaired word/grammar sentence attribution");
        }

        // Existence check reuses the vocab check-terms path (orphaned/mislinked
        // word_index entries are filtered out by `wordEntryIsLive`).
        const terms = [...new Set(analysis.words.map((w) => w.term.trim()).filter(Boolean))];
        const existing: Record<string, string> = {};
        if (terms.length > 0) {
          for (const m of await lookupWordsByTerms(language, terms)) existing[m.term] = m.id;
        }

        // Grammar has no `check-terms` equivalent, but the whole collection is
        // already in hand for the style examples above, so the same "already in your
        // library" answer costs nothing extra. Keyed by the normalized statement so a
        // stored 「把＋O＋V」 matches a freshly generated 「把＋o＋v」.
        const existingGrammar: Record<string, string> = {};
        for (const g of grammarItems) {
          const key = lowercaseGrammarAbbreviations(g.statement ?? "").trim();
          if (key && !existingGrammar[key]) existingGrammar[key] = g.id;
        }

        sendEvent("analysis-result", { analysis, existing, existingGrammar });
        sendEvent("done", {});
      } catch (err) {
        request.log.error(err);
        sendEvent("error", { message: err instanceof Error ? err.message : String(err) });
      } finally {
        close();
      }
    }
  );

  // Each request handles one small part and commits it before returning. No long browser stream.
  fastify.post<{ Params: { language: string; sessionId: string }; Body: { chunkIndex: number } }>(
    "/:language/sessions/:sessionId/analyze-next",
    { schema: { body: { type: "object", required: ["chunkIndex"], additionalProperties: false,
      properties: { chunkIndex: { type: "integer", minimum: 0 } } } } },
    async (request, reply) => {
      const { language, sessionId } = request.params;
      const expected = request.body.chunkIndex;
      const session = await getImportSession(sessionId);
      if (!session || session.language !== language) return reply.notFound("Import session not found");
      if (session.analysisJobRef || (!localJobs() && jobsConfigured())) return reply.code(409).send({ code: "IMPORT_USE_JOB", message: "Reload to monitor the existing analysis job." });
      const progress = session.analysisProgress;
      if (!progress) return reply.badRequest("This article has no pending analysis");
      if (progress.nextChunk > expected || progress.nextChunk === progress.chunks.length) return session;
      if (progress.nextChunk !== expected) return reply.conflict("Reload the article before continuing analysis.");
      const source = progress.chunks[expected];
      const checkpoint = (analysis: ImportAnalysisResult, existing: Record<string, string> = {}, existingGrammar: Record<string, string> = {}) => mutateImportSession(sessionId, current => {
        if (!current || current.analysisJobRef || current.language !== language || (current.text !== session.text || (current.analysisProgress?.nextChunk === expected && current.analysisProgress.chunks[expected] !== source))) throw new ImportCheckpointError(409, "The article changed. Reload before continuing.");
        if (analysis.chineseArticleVersion && current.analysisProgress?.nextChunk === expected &&
            (current.contentRevision ?? 0) !== (session.contentRevision ?? 0)) throw new ImportCheckpointError(409, "The article changed. Reload before continuing.");
        return appendImportPart(current, expected, analysis, existing, existingGrammar);
      });
      try {
        if (language === "chinese" && chineseArticleWritesEnabled()) {
          const article = db.collection("import_sessions").doc(sessionId);
          const revision = session.contentRevision ?? 0;
          const steps = article.collection("part_analysis").doc(`${expected}-${revision}`);
          const analysis = await analyzeChineseArticle(source, importSentenceTexts(source, language), async (step, system, schema, input, validate) => {
            const ref = steps.collection("steps").doc(sourceHash(JSON.stringify([step, schema, input])));
            const saved = (await ref.get()).data();
            if (saved) return JSON.parse(saved.output);
            const output = stripMarkdownFences(await callLLM({ system, schema, tier: "full", user: JSON.stringify(input), route: "import/analyze-part" }));
            const value = JSON.parse(output);
            validate?.(value);
            if (Buffer.byteLength(output) > 850_000) throw new ImportCheckpointError(413, "Analysis is too large. Split the source into smaller articles.");
            await db.runTransaction(async tx => {
              const current = (await tx.get(article)).data() as ImportSession | undefined;
              if (!current || current.analysisJobRef || current.activeRevisionId || (current.contentRevision ?? 0) !== revision ||
                  current.analysisProgress?.nextChunk !== expected || current.analysisProgress.chunks[expected] !== source) {
                throw new ImportCheckpointError(409, "The article changed. Reload before continuing.");
              }
              tx.set(ref, { output });
            });
            return value;
          }, session, { before: progress.chunks[expected - 1]?.slice(-300), after: progress.chunks[expected + 1]?.slice(0, 300) });
          if (Buffer.byteLength(JSON.stringify(analysis), "utf8") > 850_000) throw new ImportCheckpointError(413, "Analysis is too large. Import the remaining text in a separate article.");
          const updated = await checkpoint(analysis);
          await db.recursiveDelete(steps).catch(error => request.log.warn({ err: error }, "Could not remove completed article part checkpoints"));
          return updated;
        }
        if (!source.trim()) return await checkpoint({ paragraphs: [], words: [], grammar: [] });
        const config = await loadConfig();
        const prompt = config.analyzePrompts?.[language];
        if (!prompt) return reply.badRequest("No import prompt configured for language");
        const grammarItems = await getAllGrammarItems(language);
        const raw = await callLLM({ system: buildAnalyzeSystemPrompt(prompt + COMPACT_IMPORT_INSTRUCTIONS +
          "\nAnalyze ONLY target. before/after are context, never output them. Preserve target verbatim; it may be a section of a long sentence.",
          grammarItems.map(g => g.statement).filter(Boolean).slice(0, STYLE_EXAMPLE_LIMIT)),
          user: JSON.stringify({ target: source, before: progress.chunks[expected - 1]?.slice(-100) ?? "", after: progress.chunks[expected + 1]?.slice(0, 100) ?? "" }),
          schema: compactImportSchema(config.analyzeSchema), tier: "full", route: "import/analyze-part" });
        const { analysis } = normalizeAnalysis(stripMarkdownFences(raw), language);
        if (!sourceMatchesSentences(source, analysis.paragraphs.flatMap(p => p.sentences).map(s => s.text))) {
          return reply.badGateway("Analysis changed or omitted source text. Retry this part.");
        }
        const existing: Record<string, string> = {};
        for (const match of await lookupWordsByTerms(language, [...new Set(analysis.words.map(w => w.term.trim()).filter(Boolean))])) existing[match.term] = match.id;
        const existingGrammar: Record<string, string> = {};
        for (const point of grammarItems) {
          const key = lowercaseGrammarAbbreviations(point.statement ?? "").trim();
          if (key && !existingGrammar[key]) existingGrammar[key] = point.id;
        }
        return await checkpoint(analysis, existing, existingGrammar);
      } catch (err) {
        request.log.error({ err, sessionId, chunkIndex: expected }, "import part analysis failed");
        if (err instanceof ImportCheckpointError) return reply.code(err.statusCode).send({ message: err.message });
        const message = err instanceof Error ? err.message : "";
        if (/time limit|timeout|timed out/i.test(message)) {
          await mutateImportSession(sessionId, current => {
            if (!current || current.language !== language) throw new ImportCheckpointError(404, "Import session not found");
            return subdivideImportPart(current, expected, source);
          });
        }
        return reply.code(/time limit|timeout|timed out/i.test(message) ? 504 : 502).send({
          code: /time limit|timeout|timed out/i.test(message) ? "IMPORT_TIMEOUT" : "IMPORT_ANALYSIS_FAILED",
          message: /time limit|timeout|timed out/i.test(message) ? "Analysis timed out. Completed parts are saved. Retry the remaining part." : "Could not analyze this part. Completed parts are saved. Retry to continue." });
      }
    },
  );

  // Return explanations only. Existing candidates, registrations and groups are never rewritten.
  fastify.post<{ Params: { language: string; sessionId: string; sentenceIndex: string } }>(
    "/:language/sessions/:sessionId/sentences/:sentenceIndex/explanation",
    async (request, reply) => {
      const { language, sessionId } = request.params;
      const session = await getImportSession(sessionId);
      if (!session || session.language !== language) return reply.notFound("Import session not found");
      if (session.chineseArticle || session.paragraphs.some(p => p.sentences.some(s => s.chinese))) {
        return reply.conflict("Use the Chinese article reader to complete missing fields.");
      }
      if (session.activeRevisionId || jobActive(session.analysisState)) return reply.conflict("Pause analysis before generating an explanation.");
      const index = Number(request.params.sentenceIndex);
      if (!Number.isInteger(index) || index < 0) return reply.badRequest("Invalid sentence index");
      const sentences = session.paragraphs.flatMap(p => p.sentences);
      const at = sentences.findIndex(s => s.index === index);
      if (at < 0) return reply.notFound("Sentence not found");
      const sentence = sentences[at];
      try {
        const config = await loadConfig();
        const prompt = config.analyzePrompts?.[language];
        if (!prompt) return reply.badRequest("No import prompt configured for language");
        const raw = await callLLM({
          system: prompt + IMPORT_ELEMENT_INSTRUCTIONS + EXPLANATION_INSTRUCTIONS + "\nAnalyze ONLY target as exactly one sentence. before/after are context, never output them. Preserve target verbatim, even if it contains sentence punctuation.",
          user: JSON.stringify({ target: sentence.text, before: sentences[at - 1]?.text ?? "", after: sentences[at + 1]?.text ?? "" }),
          schema: detailedImportSchema(config.analyzeSchema), tier: "full", route: "import/sentence-explanation",
        });
        const { analysis } = normalizeAnalysis(stripMarkdownFences(raw), language);
        const result = analysis.paragraphs.flatMap(p => p.sentences);
        if (result.length !== 1 || result[0].text !== sentence.text || !result[0].readingAnalysis) {
          return reply.badGateway("The explanation did not match the source. Check the import prompt configuration and retry.");
        }
        const readingAnalysis = result[0].readingAnalysis;
        if (!readingAnalysis.comprehension?.meaningUnits) return reply.badGateway("Missing meaning units in the explanation. Please retry.");
        // The one-sentence model response is normalized at position 0; retain the article namespace.
        const reindex = (id: string) => id.replace(/^s0-/, `s${index}-`);
        readingAnalysis.occurrences = readingAnalysis.occurrences.map(word => ({ ...word,
          id: reindex(word.id), constructionIds: word.constructionIds.map(reindex) }));
        readingAnalysis.constructions = readingAnalysis.constructions.map(point => ({ ...point,
          id: reindex(point.id), elements: point.elements.map(element => ({ ...element, occurrenceIds: element.occurrenceIds.map(reindex) })) }));
        if (Buffer.byteLength(JSON.stringify(readingAnalysis), "utf8") > 150_000) return reply.badGateway("Explanation is too large");
        return { sentenceIndex: index, readingAnalysis };
      } catch (err) {
        request.log.error(err);
        return reply.badGateway("Failed to generate the sentence explanation. Please retry.");
      }
    },
  );

  // ===== Import sessions =====
  // A review of one article, persisted so it can be paused and resumed days later.
  // Nested under :language to match the drafts convention (/api/vocab/:language/drafts)
  // and to keep these paths clear of the existing /:language/analyze-stream route.

  fastify.get<{ Params: { language: string } }>(
    "/:language/sessions",
    async (request) => {
      const sessions = await getImportSessions(request.params.language);

      // The article quizzes drill every saved article at once, so their pool is the union
      // of the entities these sessions point at. It rides along with the list rather than
      // living on its own endpoint because this handler ALREADY reads every session
      // document in full — a sibling route would read the same heavy docs a second time on
      // one screen load. (Same call `useImportGroups` makes on the client: one read, two
      // consumers.) Which item went to Group A vs Group B is deliberately NOT decided here:
      // the session records a destination, not per-item membership, so the client
      // intersects these ids against the group documents it already holds.
      const wordIds = new Set<string>();
      const grammarIds = new Set<string>();
      for (const s of sessions) {
        for (const item of s.items ?? []) {
          // Merges and splits leave their sources behind as `skipped` tombstones so the
          // operation stays undoable; they are not live rows. Mirrors `isLive` in
          // frontend/src/utils/importSession.ts, which has no backend twin to import.
          if (item.status === "skipped" || (item.kind === "word" && item.suppressedByGrammar)) continue;
          if (item.kind === "word") {
            if (item.existingWordId) wordIds.add(item.existingWordId);
          } else if (item.existingGrammarId) {
            grammarIds.add(item.existingGrammarId);
          }
        }
      }

      // Projected summary: the resume list never needs text/paragraphs/items, and
      // shipping them would make listing cost as much as opening every session.
      return {
        sessions: sessions.map(
          (s): ImportSessionSummary => ({
            id: s.id,
            language: s.language,
            title: s.title,
            ...(s.sourceOrigin ? { sourceOrigin: s.sourceOrigin } : {}),
            totalCount: (s.items ?? []).filter(i => !i.hiddenByRevision && !(i.kind === "word" && i.suppressedByGrammar)).length,
            registeredCount: (s.items ?? []).filter((i) => i.status === "registered" && !i.hiddenByRevision && !(i.kind === "word" && i.suppressedByGrammar)).length,
            status: s.status,
            ...(s.analysisState ? { analysisState: s.analysisState } : {}),
            createdAt: s.createdAt,
            updatedAt: s.updatedAt,
          })
        ),
        pool: { wordIds: [...wordIds], grammarIds: [...grammarIds] } satisfies ImportQuizPool,
      };
    }
  );

  fastify.post<{
    Params: { language: string };
    Body: Omit<ImportSession, "id" | "language" | "createdAt" | "updatedAt"> & { analyzeInParts?: boolean; analyzeAsJob?: boolean; ingestionId?: string };
  }>(
    "/:language/sessions",
    {
      schema: {
        body: {
          type: "object",
          required: ["text", "paragraphs", "items"],
          properties: {
            analyzeInParts: { type: "boolean" },
            analyzeAsJob: { type: "boolean" },
            ingestionId: { type: "string", pattern: "^[0-9a-fA-F-]{36}$" },
            sourceOrigin: { type: "object" },
            title: { type: "string" },
            text: { type: "string" },
            paragraphs: { type: "array" },
            items: { type: "array" },
            wordGroupId: { type: "string" },
            grammarGroupId: { type: "string" },
            groupBNames: { type: "array", items: { type: "string" } },
            focusedSentenceIndex: { type: "number" },
            status: { type: "string", enum: ["in-progress", "done"] },
          },
        },
      },
    },
    async (request, reply) => {
      const { language } = request.params;
      if (!(await languageExists(language))) {
        return reply.notFound(`Language '${language}' not found`);
      }
      const body = request.body;
      if (language === "chinese" && chineseArticleWritesEnabled() && !body.analyzeAsJob && !body.analyzeInParts) return reply.conflict("Refresh to create a Chinese article.");
      if (Buffer.byteLength(JSON.stringify(body), "utf8") > 900_000) return reply.badRequest("Article is too large. Split it into smaller sections.");
      if ((body.analyzeInParts || body.analyzeAsJob) && (!body.text.trim() || body.text.length > MAX_TEXT_LENGTH)) return reply.badRequest("Source text must contain 1–8000 characters");
      const now = new Date().toISOString();
      try {
        const sourceOrigin = parseSourceOrigin(body.sourceOrigin);
        if (sourceOrigin && (!body.analyzeAsJob || body.items.length || body.paragraphs.length)) return reply.badRequest('Screen sources must start with confirmed text and empty analysis.');
        validateSavedReadings(body.paragraphs);
        const data: Omit<ImportSession, 'id'> = {
          language, contentRevision: 0,
          ...(body.analyzeAsJob ? { analysisRevision: 0 } : {}),
          title: body.title?.trim() || body.text.slice(0, 40),
          text: body.text,
          paragraphs: (body.analyzeInParts || body.analyzeAsJob) ? [] : body.paragraphs ?? [],
          items: (body.analyzeInParts || body.analyzeAsJob) ? [] : body.items ?? [],
          ...(body.analyzeInParts || body.analyzeAsJob ? { analysisProgress: { version: 1 as const, chunks: body.analyzeAsJob ? planImportBatches(body.text, language) : splitImportSource(body.text), nextChunk: 0 } } : {}),
          wordGroupId: body.wordGroupId,
          grammarGroupId: body.grammarGroupId,
          groupBNames: body.groupBNames ?? [],
          focusedSentenceIndex: body.focusedSentenceIndex ?? 0,
          status: body.status ?? "in-progress",
          createdAt: now,
          updatedAt: now,
          ...(sourceOrigin ? { sourceOrigin } : {}),
        };
        if (body.ingestionId) {
          const { ingestionId, ...request } = body;
          const result = await createImportIngestion(data, ingestionId, ingestionDigest(request));
          return reply.status(result.created ? 201 : 200).send(result.session);
        }
        return reply.status(201).send(await saveImportSession(data));
      } catch (err) {
        if (err instanceof ImportCheckpointError) return reply.code(err.statusCode).send({ message: err.message });
        throw err;
      }
    }
  );

  fastify.get<{ Params: { language: string; sessionId: string } }>(
    "/:language/sessions/:sessionId",
    async (request, reply) => {
      const session = await getImportSession(request.params.sessionId);
      if (!session || session.language !== request.params.language) return reply.notFound("Import session not found");
      return session;
    }
  );

  // Autosave target. `items` replaces wholesale so deleted/merged rows disappear;
  // `updatedAt` is stamped server-side.
  fastify.put<{
    Params: { language: string; sessionId: string };
    Body: Partial<Omit<ImportSession, "id" | "language" | "createdAt" | "updatedAt">> & { analysisCheckpoint?: number; analysisRevision?: number; chineseReaderVersion?: number };
  }>(
    "/:language/sessions/:sessionId",
    {
      schema: {
        body: {
          type: "object",
          properties: {
            chineseReaderVersion: { type: "integer", enum: [1] },
            contentRevision: { type: "integer", minimum: 0 },
            analysisCheckpoint: { type: "integer", minimum: 0 },
            analysisRevision: { type: "integer", minimum: 0 },
            title: { type: "string" },
            text: { type: "string" },
            paragraphs: { type: "array" },
            items: { type: "array" },
            wordGroupId: { type: "string" },
            grammarGroupId: { type: "string" },
            groupBNames: { type: "array", items: { type: "string" } },
            focusedSentenceIndex: { type: "number" },
            status: { type: "string", enum: ["in-progress", "done"] },
          },
        },
      },
    },
    async (request, reply) => {
      const existing = await getImportSession(request.params.sessionId);
      if (!existing || existing.language !== request.params.language) return reply.notFound("Import session not found");
      if (Buffer.byteLength(JSON.stringify({ ...existing, ...request.body }), "utf8") > 900_000) return reply.badRequest("Article is too large. Split it into smaller sections.");
      try {
        if ('sourceOrigin' in request.body) return reply.badRequest('Source details cannot be overwritten.');
        validateSavedReadings(request.body.paragraphs);
        return await mutateImportSession(request.params.sessionId, current => {
          if (!current || current.language !== request.params.language) throw new ImportCheckpointError(404, "Import session not found");
          if (current.activeRevisionId || (current.contentRevision ?? 0) !== (request.body.contentRevision ?? 0)) throw new ImportCheckpointError(409, "The article changed. Reload and compare your edits before retrying.");
          if (current.analysisJobRef && (jobActive(current.analysisState) || request.body.analysisRevision !== current.analysisRevision)) throw new ImportCheckpointError(409, "Pause analysis and reload before saving edits.");
          if (current.analysisProgress && ((request.body.text !== undefined && request.body.text !== current.text) || request.body.analysisCheckpoint !== current.analysisProgress.nextChunk)) throw new ImportCheckpointError(409, "Analysis progressed in another window. Reload before saving edits.");
          if (current.chineseArticle || current.paragraphs.some(p => p.sentences.some(s => s.chinese))) {
            const { chineseReaderVersion, paragraphs, items, text } = request.body;
            const legacyGrammar = (rows: ImportSession["items"]) => rows.filter(item => item.kind === "grammar");
            if (chineseReaderVersion !== 1 || (paragraphs && canonical(paragraphs) !== canonical(current.paragraphs)) ||
                (text !== undefined && text !== current.text) || (items && canonical(legacyGrammar(items)) !== canonical(legacyGrammar(current.items)))) {
              throw new ImportCheckpointError(409, "Refresh to edit this version of the Chinese article.");
            }
          }
          const { chineseReaderVersion: _reader, chineseArticle: _article, analysisProgress: _progress, analysisCheckpoint: _checkpoint, analysisJobRef: _job, analysisRevision: _revision, analysisState: _state, contentRevision: _content, activeRevisionId: _active, latestRevisionId: _latest, ...updates } = request.body;
          const next = { ...current, ...updates, contentRevision: (current.contentRevision ?? 0) + 1, updatedAt: new Date().toISOString() };
          if (Buffer.byteLength(JSON.stringify(next), "utf8") > 900_000) throw new ImportCheckpointError(413, "Article is too large. Split it into smaller sections.");
          return next;
        });
      } catch (err) {
        if (err instanceof ImportCheckpointError) return reply.code(err.statusCode).send({ message: err.message });
        throw err;
      }
    }
  );

  fastify.delete<{ Params: { language: string; sessionId: string } }>(
    "/:language/sessions/:sessionId",
    async (request, reply) => {
      const deleted = await deleteImportSession(request.params.sessionId);
      if (!deleted) return reply.notFound("Import session not found");
      return { deleted: true };
    }
  );
};

export default importRoutes;
