import { expect, test, vi } from "vitest";
import type { Grammar, ImportOccurrence, ImportSession, QuizQuestion } from "../types";
import { buildArticle, prepareArticles } from "./articleData";
import { buildQuizQuestions, freezeQuiz } from "./quizData";

test("copies quiz slots in order, retains retries and separates equal IDs across kinds", () => {
  const word: QuizQuestion = { wordId: "same", term: "银行", definitions: [{ pinyins: ["yínháng"], text: { en: "bank" } }, { pinyins: ["yínhàng"], text: { ko: "은행" } }] };
  const grammar: Grammar = { id: "same", language: "chinese", statement: "虽然", transliteration: "suīrán", descriptions: [{ partOfSpeech: "", text: { en: "although" } }] };
  const pending: QuizQuestion = { wordId: "school", term: "学校", definitions: [] };
  const answered = { ...word, userCorrect: false };
  const source = [answered, { grammarId: "same", statement: "虽然", userCorrect: true }, word, pending];
  const slots = freezeQuiz("chinese", source, false);
  const remaining = freezeQuiz("chinese", source, true);
  answered.term = "changed";
  expect(remaining.map(slot => slot.prompt)).toEqual(["银行", "学校"]);
  const words = new Map([[word.wordId, word]]);
  const grammarItems = new Map([[grammar.id, grammar]]);
  const printed = buildQuizQuestions(slots, true, "en", words, grammarItems);
  expect(printed.questions.map(q => [q.kind, q.prompt])).toEqual([
    ["word", "银行"], ["grammar", "虽然"], ["word", "银行"], ["word", "学校"],
  ]);
  expect(printed.questions.map(q => q.answers)).toEqual([
    ["yínháng · bank", "yínhàng · [ko] 은행"], ["suīrán · although"], ["yínháng · bank", "yínhàng · [ko] 은행"], undefined,
  ]);
  expect(printed.unavailable).toEqual([4]);
  expect(buildQuizQuestions(slots, true, "en", new Map([[word.wordId, { ...word, term: "银行家" }]]), grammarItems).unavailable).toEqual([1, 3, 4]);
  const questionsOnly = buildQuizQuestions(slots, false, "en", new Map(), new Map());
  expect(questionsOnly.questions.every(q => !("answers" in q))).toBe(true);
  expect(questionsOnly.unavailable).toEqual([]);
  expect(() => freezeQuiz("japanese", source, false)).toThrow();
});

function article(id = "one"): ImportSession {
  const sentence = "行，行！行。";
  function occurrence(start: number, reading: string, contextualMeaning: string, language: string): ImportOccurrence {
    return { id: String(start), surface: "行", lemma: "行", range: { start, end: start + 1 },
      transliteration: reading, contextualMeaning, explanationLanguage: language,
      senseKey: contextualMeaning, partOfSpeech: "", reasoning: "", contrast: "", role: "", constructionIds: [] };
  }
  return {
    id, text: `  ${sentence}\r\n\r\nABC 123！`, title: id, language: "chinese",
    createdAt: "", updatedAt: "v1", status: "in-progress", groupBNames: [], focusedSentenceIndex: 0,
    paragraphs: [{ sentences: [{ index: 0, text: sentence, readingAnalysis: {
      version: 1, sourceText: sentence, explanationLanguage: "en", overview: "", ambiguityNotes: [], constructions: [],
      occurrences: [occurrence(0, "xíng", "okay", "en"), occurrence(2, "háng", "列", "ja"), occurrence(4, "xíng", "okay", "en")],
    } }] }, { sentences: [{ index: 1, text: "ABC 123！" }] }],
    items: [],
  };
}

test("uses verified occurrences, preserves source separators and deduplicates only identical senses", () => {
  const saved = article();
  const before = structuredClone(saved);
  const result = buildArticle(saved);
  expect(result.body.map(piece => piece.base).join("")).toBe(saved.text.replaceAll("\r\n", "\n"));
  expect(result.body.filter(piece => piece.reading).map(piece => piece.reading)).toEqual(["xíng", "háng", "xíng"]);
  expect(result.glossary).toEqual([["行", "xíng", "[en] okay"], ["行", "háng", "[ja] 列"]]);
  expect(result.body.map(piece => piece.glossaryIndex).filter(index => index !== undefined)).toEqual([0, 1, 0]);
  expect(saved).toEqual(before);
});

test("uses edited glosses and compact fixed grammar elements", () => {
  const saved = article();
  saved.text = "虽然行。";
  saved.paragraphs = [{ sentences: [{ index: 0, text: saved.text }] }];
  saved.items = [
    { id: "g", kind: "grammar", status: "pending", origin: "llm", description: "although", statement: "虽然", order: 0, sentenceIndex: 0, explanationLanguage: "en",
      fixedElements: [{ range: { start: 0, end: 2 }, surface: "虽然", transliteration: "suīrán", meaning: "although" }] },
    { id: "w", kind: "word", status: "pending", origin: "split", order: 2, sentenceIndex: 0, term: "行",
      sourceTerm: "行", surface: "行", range: { start: 2, end: 3 }, transliteration: "xíng", meaning: "works", explanationLanguage: "en" },
  ];
  const printed = buildArticle(saved);
  expect(printed.glossary).toEqual([["虽然", "suīrán", "although"], ["行", "xíng", "works"]]);
  expect(printed.grammar).toMatchObject([{ sentence: 1, statement: "虽然", meaning: "although",
    parts: [{ text: "虽然", reading: "suīrán", fixed: true }] }]);
});

test("exports verified grammar slots and the learner's edits without restoring skipped grammar", () => {
  const saved = article();
  const reading = saved.paragraphs[0].sentences[0].readingAnalysis!;
  reading.candidatesManaged = true;
  reading.constructions = [
    { id: "detailed", statement: "行 + A", meaning: "Old meaning", roleInSentence: "Affirmation", ranges: [],
      elements: [{ occurrenceIds: ["0"], role: "Affirmation", explanation: "Starts the response", fixed: true },
        { occurrenceIds: ["2"], role: "Content", explanation: "The next word", fixed: false }] },
    { id: "renamed", statement: "行……行", meaning: "Old pattern", roleInSentence: "", ranges: [], elements: [] },
    { id: "skipped", statement: "行！", meaning: "Skip this", roleInSentence: "", ranges: [], elements: [] },
  ];
  saved.items = [
    { id: "g", kind: "grammar", status: "pending", origin: "llm", edited: true, statement: "行 + A",
      description: "Edited meaning", constructionId: "detailed", order: 0, sentenceIndex: 0 },
    { id: "r", kind: "grammar", status: "pending", origin: "llm", edited: true, statement: "行 + B",
      description: "Renamed meaning", constructionId: "renamed", order: 1, sentenceIndex: 0 },
    { id: "s", kind: "grammar", status: "skipped", origin: "llm", statement: "行！",
      description: "Skip this", constructionId: "skipped", order: 2, sentenceIndex: 0 },
  ];
  expect(buildArticle(saved).grammar).toMatchObject([
    { statement: "行 + A", meaning: "Edited meaning", role: "Affirmation", parts: [
      { fixed: true, text: "行", reading: "xíng", explanation: "Starts the response" },
      { fixed: false, text: "行", reading: "háng", label: "A", explanation: "The next word" },
    ] },
    { statement: "行 + B", meaning: "Renamed meaning", parts: [] },
  ]);
});

test("rejects unfinished analysis, gaps, invalid readings, invalid ranges and empty meanings", () => {
  const saved = article();
  const first = saved.paragraphs[0].sentences[0].readingAnalysis!.occurrences[0];
  expect(() => buildArticle({ ...saved, activeRevisionId: "active" })).toThrow("incomplete");
  expect(() => buildArticle({ ...saved, analysisProgress: { version: 1, chunks: ["1"], nextChunk: 0 } })).toThrow("incomplete");
  expect(() => buildArticle({ ...saved, text: "好" + saved.text })).toThrow("coverage");
  first.transliteration = "bad";
  expect(() => buildArticle(saved)).toThrow("reading");
  first.transliteration = "xíng";
  first.contextualMeaning = "";
  expect(() => buildArticle(saved)).toThrow("meaning");
  first.contextualMeaning = "okay";
  first.range.end = 2;
  expect(() => buildArticle(saved)).toThrow("range");
});

test("keeps selection order across two concurrent reads and reports every failed revision", async () => {
  const selected = ["two", "one", "three", "four"].map(id => ({ id, title: "Same title", updatedAt: "v1" }));
  let inFlight = 0;
  let peak = 0;
  const read = vi.fn(async (id: string) => {
    peak = Math.max(peak, ++inFlight);
    await new Promise(resolve => setTimeout(resolve, id === "two" ? 15 : 1));
    inFlight--;
    if (id === "four") throw new Error("offline");
    return { ...article(id), updatedAt: id === "three" ? "v2" : "v1" };
  });
  const { articles, issues } = await prepareArticles(selected, read, new AbortController().signal, () => {}, () => "network");
  expect(peak).toBe(2);
  expect(articles.map(result => result.title)).toEqual(["two", "one"]);
  expect(issues.map(({ id, kind }) => [id, kind])).toEqual([["three", "changed"], ["four", "network"]]);
});
