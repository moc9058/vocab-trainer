import { registerQuizReviewRoutes, assertLegacyReviewAllowed } from "../quiz-review.js";
import { finishQuizSitting } from "../quiz-sitting.js";
import type { FastifyPluginAsync } from "fastify";
import {
  db,
  languageExists,
  getFilteredWords,
  getWordProgress,
  updateWordProgress,
  getProgressForLanguage,
  createQuizSession,
  mutateQuizSession,
  getWordsForQuizHydration,
  getWordGroup,
} from "../firestore.js";
import type { QuizSession, QuizQuestion, Word, WordProgress } from "../types.js";
import { shuffle, weightedInterleave, isMastered } from "../quiz-utils.js";
import { englishRelease } from "../services/english-vocabulary.js";

const quizRoutes: FastifyPluginAsync = async (fastify) => {
  registerQuizReviewRoutes(fastify, (language, fn) => mutateQuizSession(language, fn));
  // Start quiz session
  fastify.post<{
    Body: {
      language: string;
      questionCount?: number;
      topics?: string[];
      categories?: string[];
      levels?: string[];
      groupIds?: string[];
      groupWeights?: Record<string, number>;
      correctWeight?: number;
      questionType?: string;
    };
  }>(
    "/start",
    {
      schema: {
        body: {
          type: "object",
          required: ["language"],
          properties: {
            language: { type: "string" },
            questionCount: { type: "number", minimum: 1 },
            topics: { type: "array", items: { type: "string" } },
            categories: { type: "array", items: { type: "string" } },
            levels: { type: "array", items: { type: "string" } },
            groupIds: { type: "array", items: { type: "string" } },
            groupWeights: { type: "object", additionalProperties: { type: "number" } },
            correctWeight: { type: "number", minimum: 0 },
            questionType: { type: "string" },
          },
        },
      },
    },
    async (request, reply) => {
      const { language, questionCount, topics, levels, groupIds, groupWeights, correctWeight, questionType } = request.body;
      if (language === "english" && (await englishRelease(db).get()).data()?.ready !== true) {
        return reply.code(503).send({ code: "ENGLISH_UNAVAILABLE" });
      }
      const [exists, pool] = await Promise.all([
        languageExists(language),
        getFilteredWords(language, { topics, levels, groupIds }),
      ]);

      if (!exists) {
        return reply.notFound(`Language '${language}' not found`);
      }

      if (pool.length === 0) {
        if (language === "english") return reply.code(400).send({ code: "NO_WORDS" });
        return reply.badRequest("No words match the given filters");
      }
      const count = questionCount ? Math.min(questionCount, pool.length) : pool.length;

      // Optionally split already-mastered words into their own weighted bucket, peer to the
      // groups (correctWeight 0 = exclude them; >0 = mix them back in proportionally). Only
      // active when correctWeight is provided — otherwise behavior is unchanged.
      let freshPool = pool;
      let knownWords: Word[] = [];
      let correctMembership: string[] | undefined;
      if (correctWeight !== undefined) {
        const progress = await getProgressForLanguage(language);
        knownWords = pool.filter((w) => isMastered(progress.words[w.id]));
        freshPool = pool.filter((w) => !isMastered(progress.words[w.id]));
        correctMembership = knownWords.map((w) => w.id);
      }

      // When groups are selected, order the pool by a weighted interleave: each next word's
      // group is drawn proportionally to its weight (default 1), then a random word from it.
      // A group drops out of the draw once all its words have been placed; the existing retry
      // flow keeps a group "active" until its words are actually answered correct.
      let selected: Word[];
      let groupMembership: Record<string, string[]> | undefined;
      if (groupIds && groupIds.length > 0) {
        const membership = await buildGroupMembership(groupIds, freshPool);
        const buckets = groupIds.map((id) => ({
          weight: groupWeights?.[id] ?? 1,
          items: membership[id] ?? [],
        }));
        if (correctWeight !== undefined) buckets.push({ weight: correctWeight, items: knownWords });
        selected = weightedInterleave(buckets).slice(0, count);
        groupMembership = Object.fromEntries(
          Object.entries(membership).map(([id, ws]) => [id, ws.map((w) => w.id)])
        );
      } else if (correctWeight !== undefined) {
        // Ungrouped + already-correct: fresh vs mastered as two peer buckets.
        selected = weightedInterleave([
          { weight: 1, items: freshPool },
          { weight: correctWeight, items: knownWords },
        ]).slice(0, count);
      } else {
        selected = randomSample(pool, count);
      }

      if (selected.length === 0) {
        return reply.badRequest(
          "No words match the given filters (all matching words are already mastered — raise the 'already correct' weight to review them)"
        );
      }

      const questions: QuizQuestion[] = selected.map((w) => ({
        wordId: w.id,
        term: w.term,
        definitions: w.definitions,
        transliteration: w.transliteration,
        examples: w.examples,
        ...(w.hanjaReadings ? { hanjaReadings: w.hanjaReadings } : {}),
      }));

      const session: QuizSession = {
        sessionId: language,
        language,
        startedAt: new Date().toISOString(),
        status: "in-progress",
        reviewedQuestionCount: 0,
        score: { correct: 0, total: questions.length },
        questions,
        ...(questionType ? { questionType } : {}),
        wordIds: selected.map((w) => w.id),
        ...(groupWeights ? { groupWeights } : {}),
        ...(groupMembership ? { groupMembership } : {}),
        ...(correctWeight !== undefined ? { correctWeight } : {}),
        ...(correctMembership ? { correctMembership } : {}),
      };

      await createQuizSession(session);
      // Return lightweight session (no heavy word data)
      return reply.status(201).send({
        ...session,
        questions: session.questions.map((q) => ({
          wordId: q.wordId,
          term: q.term,
        })),
      });
    }
  );

  // Stateless filter + random sample for printable worksheets.
  // Does NOT create a quiz session.
  fastify.post<{
    Body: {
      language: string;
      questionCount?: number;
      topics?: string[];
      categories?: string[];
      levels?: string[];
      groupIds?: string[];
    };
  }>(
    "/sample",
    {
      schema: {
        body: {
          type: "object",
          required: ["language"],
          properties: {
            language: { type: "string" },
            questionCount: { type: "number", minimum: 1 },
            topics: { type: "array", items: { type: "string" } },
            categories: { type: "array", items: { type: "string" } },
            levels: { type: "array", items: { type: "string" } },
            groupIds: { type: "array", items: { type: "string" } },
          },
        },
      },
    },
    async (request, reply) => {
      const { language, questionCount, topics, levels, groupIds } = request.body;
      const [exists, pool] = await Promise.all([
        languageExists(language),
        getFilteredWords(language, { topics, levels, groupIds }),
      ]);
      if (!exists) return reply.notFound(`Language '${language}' not found`);
      if (pool.length === 0) return reply.badRequest("No words match the given filters");
      const count = questionCount ? Math.min(questionCount, pool.length) : pool.length;
      return { words: randomSample(pool, count) };
    }
  );

  // Hydrate quiz questions BY ID. Keyed by id rather than by session position because a
  // session's question order changes under the client's feet (retry re-queues, resume
  // reweighting, mid-session weight edits) while the SET of ids never does — so the client
  // can cache by id and re-order freely without ever re-fetching. Session-independent, so
  // the word, Group A and Group B quizzes all share this one endpoint.
  fastify.post<{
    Params: { language: string };
    Body: { wordIds: string[] };
  }>(
    "/hydrate/:language",
    {
      schema: {
        params: {
          type: "object",
          required: ["language"],
          properties: { language: { type: "string" } },
        },
        body: {
          type: "object",
          required: ["wordIds"],
          properties: { wordIds: { type: "array", items: { type: "string" } } },
        },
      },
    },
    async (request, reply) => {
      if (request.params.language === "english" && (await englishRelease(db).get()).data()?.ready !== true) {
        return reply.code(503).send({ code: "ENGLISH_UNAVAILABLE" });
      }
      const wordsData = await getWordsForQuizHydration(request.params.language, request.body.wordIds);
      const wordMap = new Map(wordsData.map((entry) => [entry.word.id, entry]));

      // Skip ids with no live word doc rather than emitting an empty-definition question —
      // the client keeps its slim entry and shows the term alone.
      const questions: QuizQuestion[] = [];
      for (const wordId of new Set(request.body.wordIds)) {
        const entry = wordMap.get(wordId);
        if (!entry) continue;
        const { word, groupAddedAt, plainDefinition, englishContent } = entry;
        questions.push({
          wordId,
          term: word.term,
          definitions: plainDefinition === undefined ? word.definitions ?? [] : [],
          ...(plainDefinition !== undefined ? { plainDefinition } : {}),
          ...(englishContent ? { englishContent } : {}),
          transliteration: word.transliteration,
          examples: word.examples ?? [],
          ...(word.hanjaReadings ? { hanjaReadings: word.hanjaReadings } : {}),
          ...(groupAddedAt ? { groupAddedAt } : {}),
        });
      }

      return { questions };
    }
  );

  // Submit answer
  fastify.post<{
    Body: { sessionId: string; wordId: string; correct: boolean; };
  }>(
    "/answer",
    {
      schema: {
        body: {
          type: "object",
          required: ["sessionId", "wordId", "correct"],
          properties: {
            sessionId: { type: "string" },
            wordId: { type: "string" },
            correct: { type: "boolean" },
          },
        },
      },
    },
    async (request) => {
      const { sessionId, wordId, correct,  } = request.body;
      const session = await mutateQuizSession(sessionId, (current) => {
        if (!current) throw fastify.httpErrors.notFound(`Session '${sessionId}' not found`);
        if (current.reviewState?.status === "active") throw fastify.httpErrors.conflict("Finish the active review first");
        if (current.status === "completed") throw fastify.httpErrors.badRequest("Session already completed");

        const question = current.questions.find((q) => q.wordId === wordId && q.userCorrect === undefined);
        if (!question) throw fastify.httpErrors.notFound(`Word '${wordId}' not in this session`);

        question.userCorrect = correct;
        if (correct) {
          current.score.correct++;
        } else {
          // A wrong answer means it's no longer "already-correct": drop it from the mastered
          // bucket so its retry is treated as a normal item for the rest of the session.
          if (current.correctMembership) {
            current.correctMembership = current.correctMembership.filter((id) => id !== wordId);
          }
        }

        if (current.questions.every((q) => q.userCorrect !== undefined)) {
          current.status = "completed";
          current.completedAt = new Date().toISOString();
        }
        return current;
      });

      // Update progress
      const wp: WordProgress = { ...(await getWordProgress(session.language, wordId)) };

      wp.timesSeen++;
      if (correct) {
        wp.timesCorrect++;
        wp.streak++;
      } else {
        wp.streak = 0;
      }
      wp.correctRate = wp.timesCorrect / wp.timesSeen;
      wp.lastReviewed = new Date().toISOString();
      await updateWordProgress(session.language, wordId, wp);


      return { session, wordProgress: wp };
    }
  );

  // Get current session for a language (lightweight — no word data)
  fastify.get<{ Params: { language: string } }>(
    "/session/language/:language",
    async (request) => mutateQuizSession(request.params.language, (session) => {
      if (!session) throw fastify.httpErrors.notFound("No session found for this language");

      const answered: QuizQuestion[] = [];
      const unanswered: QuizQuestion[] = [];
      for (const q of session.questions) {
        if (q.userCorrect !== undefined) answered.push(q);
        else unanswered.push(q);
      }
      // Preserve weighted ordering on resume when this was a weighted (grouped) session;
      // otherwise fall back to a uniform shuffle of the remaining questions.
      session.questions = [...answered, ...reweightUnanswered(unanswered, session)];
      return session;
    })
  );

  // Advance the durable End Session boundary after the user finishes that review.
  fastify.put<{ Params: { language: string }; Body: { startedAt: string } }>(
    "/session/language/:language/reviewed",
    async (request) => mutateQuizSession(request.params.language, (session) => {
      if (!session) throw fastify.httpErrors.notFound("No session found for this language");
      if (session.startedAt !== request.body.startedAt) {
        throw fastify.httpErrors.conflict("The quiz session has been replaced");
      }
      if (assertLegacyReviewAllowed(session)) Object.assign(session, finishQuizSitting(session));
      return { reviewedQuestionCount: session.reviewedQuestionCount };
    })
  );

  // Adjust per-group weights mid-session: store the new weights and reorder the
  // unanswered tail with them. Returns the full session, whose questions are SLIM
  // (`slimQuestions` is all Firestore holds) — the client re-attaches word data from
  // its own id-keyed cache, so a reorder costs no network.
  fastify.put<{
    Params: { language: string };
    Body: { groupWeights: Record<string, number>; correctWeight?: number };
  }>(
    "/session/language/:language/weights",
    {
      schema: {
        body: {
          type: "object",
          required: ["groupWeights"],
          properties: {
            groupWeights: { type: "object", additionalProperties: { type: "number", minimum: 0 } },
            correctWeight: { type: "number", minimum: 0 },
          },
        },
      },
    },
    async (request) => mutateQuizSession(request.params.language, async (session) => {
      if (!session) throw fastify.httpErrors.notFound("No session found for this language");
      if (session.status === "completed") throw fastify.httpErrors.badRequest("Session already completed");

      session.groupWeights = { ...session.groupWeights, ...request.body.groupWeights };
      if (request.body.correctWeight !== undefined) {
        session.correctWeight = request.body.correctWeight;
        // Activate the mastered partition on demand if the session didn't start with one.
        if (!session.correctMembership) {
          const progress = await getProgressForLanguage(request.params.language);
          session.correctMembership = session.questions
            .filter((q) => q.userCorrect === undefined && isMastered(progress.words[q.wordId]))
            .map((q) => q.wordId);
        }
      }
      const answered: QuizQuestion[] = [];
      const unanswered: QuizQuestion[] = [];
      for (const q of session.questions) {
        if (q.userCorrect !== undefined) answered.push(q);
        else unanswered.push(q);
      }
      session.questions = [...answered, ...reweightUnanswered(unanswered, session)];
      return session;
    })
  );
};

function randomSample(words: Word[], count: number): Word[] {
  return shuffle(words).slice(0, count);
}

// Assign each pooled word to exactly one of the selected groups — the first group (in
// groupIds order) whose membership contains it — so weighted draws have well-defined
// denominators and each word appears once.
async function buildGroupMembership(
  groupIds: string[],
  pool: Word[]
): Promise<Record<string, Word[]>> {
  const groupDocs = await Promise.all(groupIds.map((id) => getWordGroup(id)));
  const wordById = new Map(pool.map((w) => [w.id, w]));
  const assigned = new Set<string>();
  const membership: Record<string, Word[]> = {};
  for (const id of groupIds) membership[id] = [];
  for (const g of groupDocs) {
    if (!g) continue;
    for (const wid of g.wordIds) {
      if (wordById.has(wid) && !assigned.has(wid)) {
        assigned.add(wid);
        membership[g.id].push(wordById.get(wid)!);
      }
    }
  }
  return membership;
}

// Re-order the unanswered tail on resume. For weighted (grouped) sessions, rebuild the
// order with the stored per-group weights so resuming keeps the weighting; otherwise just
// shuffle uniformly.
function reweightUnanswered(unanswered: QuizQuestion[], session: QuizSession): QuizQuestion[] {
  const membership = session.groupMembership;
  const hasCorrect = session.correctWeight !== undefined;
  if ((!membership || Object.keys(membership).length === 0) && !hasCorrect) {
    return shuffle(unanswered);
  }
  const knownSet = new Set(session.correctMembership ?? []);
  const byWordId = new Map<string, QuizQuestion>();
  for (const q of unanswered) byWordId.set(q.wordId, q);

  const buckets: { weight: number; items: QuizQuestion[] }[] = [];
  if (membership && Object.keys(membership).length > 0) {
    for (const [gid, wordIds] of Object.entries(membership)) {
      buckets.push({
        weight: session.groupWeights?.[gid] ?? 1,
        items: wordIds
          .filter((wid) => byWordId.has(wid) && !knownSet.has(wid))
          .map((wid) => byWordId.get(wid)!),
      });
    }
  } else if (hasCorrect) {
    // Ungrouped + already-correct: fresh = unanswered minus mastered.
    buckets.push({ weight: 1, items: unanswered.filter((q) => !knownSet.has(q.wordId)) });
  }
  if (hasCorrect) {
    buckets.push({
      weight: session.correctWeight ?? 0,
      items: unanswered.filter((q) => knownSet.has(q.wordId)),
    });
  }
  const ordered = weightedInterleave(buckets);
  // Append any unanswered question not covered by a bucket (e.g. a zero-weight bucket).
  const covered = new Set(ordered.map((q) => q.wordId));
  for (const q of unanswered) {
    if (!covered.has(q.wordId)) ordered.push(q);
  }
  return ordered;
}

export default quizRoutes;
