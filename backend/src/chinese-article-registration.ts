import { z } from "zod";
import { chineseGaps, validChinesePinyin } from "./chinese-article.js";
import { chineseReaderSentences } from "./chinese-article-view.js";
import type { ChineseArticleSentence, ChineseArticleWord, Example, ImportSession, WordMeaning } from "./types.js";

export const chineseArticleRegistrationInput = z.strictObject({
  sessionId: z.string().min(1).max(200).regex(/^[^/]+$/u).refine(value => value !== "." && value !== ".."),
  contentRevision: z.number().int().nonnegative(),
  sentenceIndex: z.number().int().nonnegative(),
  occurrenceId: z.string().min(1).max(200),
  destination: z.enum(["A", "B"]),
  groupIds: z.array(z.string().min(1).max(200)).max(100).optional(),
  groupBIds: z.array(z.string().min(1).max(200)).max(100).optional(),
  reuseVersion: z.string().min(1).max(200).optional(),
});
export type ChineseArticleRegistrationInput = z.infer<typeof chineseArticleRegistrationInput>;
export const chineseGlossLanguages = ["ko", "ja", "en"] as const;

export class ChineseArticleSelectionError extends Error {}

export function selectChineseArticleOccurrence(session: ImportSession | null, input: ChineseArticleRegistrationInput) {
  if (!session || session.language !== "chinese" || (session.contentRevision ?? 0) !== input.contentRevision ||
      session.activeRevisionId || session.analysisState === "queued" || session.analysisState === "running") {
    throw new ChineseArticleSelectionError("Reload the article before adding this word.");
  }
  const entry = chineseReaderSentences(session).find(({ sentence }) => sentence.index === input.sentenceIndex);
  const word = entry?.analysis.words.find(word => word.id === input.occurrenceId);
  if (!entry || !word || !word.lemma.trim() || entry.sentence.text.slice(word.range.start, word.range.end) !== word.surface ||
      !validRange(entry.sentence.text, word, 0)) {
    throw new ChineseArticleSelectionError("Reload the article before adding this word.");
  }
  return { ...entry, word };
}

function validRange(text: string, word: ChineseArticleWord, cursor: number) {
  const { start, end } = word.range;
  return Number.isInteger(start) && Number.isInteger(end) && start >= cursor && end > start && end <= text.length &&
    text.slice(start, end) === word.surface && word.surface.isWellFormed();
}

export function citationReading(word: ChineseArticleWord) {
  const reading = (word.lemmaPinyin ?? (word.lemma === word.surface ? word.pinyin : undefined))?.trim();
  return reading && validChinesePinyin(word.lemma, reading) ? reading : undefined;
}

export function prepareChineseArticleWord(text: string, analysis: ChineseArticleSentence, word: ChineseArticleWord) {
  const missing: string[] = [];
  const transliteration = citationReading(word);
  if (!transliteration && /\p{Script=Han}/u.test(word.lemma)) missing.push("lemmaPinyin");
  const definitions: WordMeaning[] = [{ text: {}, ...(transliteration ? { pinyins: [transliteration] } : {}) }];
  const translation: Record<string, string> = {};
  for (const lang of chineseGlossLanguages) {
    const gloss = word.definitions[lang];
    const sentenceTranslation = analysis.translations[lang];
    if (gloss?.trim()) definitions[0].text[lang] = gloss;
    else missing.push(`definition.${lang}`);
    if (sentenceTranslation?.trim()) translation[lang] = sentenceTranslation;
    else missing.push(`translation.${lang}`);
  }
  const segments: NonNullable<Example["segments"]> = [];
  let cursor = 0;
  for (const occurrence of analysis.words) {
    if (!validRange(text, occurrence, cursor)) {
      missing.push("segments");
      break;
    }
    if (occurrence.range.start > cursor) segments.push({ text: text.slice(cursor, occurrence.range.start) });
    const pinyin = occurrence.pinyin?.trim();
    if (!validChinesePinyin(occurrence.surface, pinyin ?? "")) missing.push(`pinyin.${occurrence.surface}`);
    segments.push({ text: occurrence.surface, ...(pinyin ? { transliteration: pinyin } : {}) });
    cursor = occurrence.range.end;
  }
  if (cursor < text.length) segments.push({ text: text.slice(cursor) });
  if (chineseGaps(text, analysis.words.map(({ range }) => range)).length ||
      segments.map(segment => segment.text).join("") !== text) missing.push("segments");
  if (missing.length) return { ok: false as const, missing: [...new Set(missing)] };
  return { ok: true as const, term: word.lemma.trim(), transliteration, definitions,
    example: { sentence: text, translation, segments }, topics: ["Language Fundamentals"] as const };
}
