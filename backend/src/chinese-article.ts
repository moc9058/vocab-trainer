import { z } from "zod";
import type { ChineseArticleWord, ImportParagraph, ImportSentence, ImportSession, ImportWordItem } from "./types.js";

const nonempty = (max: number) => z.string().min(1).max(max).refine(value => !!value.trim() && value.isWellFormed(), "Required and must be valid Unicode");
const han = /\p{Script=Han}/u;
const letter = /\p{L}/u;
const tone = /[\u0300\u0301\u0304\u030c]/u;
const pinyinLetters = /^[a-züêāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜńňǹḿ\u0300\u0301\u0304\u030c\u0308'’· -]+$/iu;
const neutral = /^(?:a|ba|de|ge|le|ma|me|men|ne|o|r|zi|zhe|ya|la|lo|ou|wa|yo|mo|tou|shang|xia|li|shangmian|mian|lian|huo|hu|sa|po|bo|dou|dao|xi|shi|si|xie|fu|hou|qu|qi|duo|dai|lai|wan|shuo|na|gege|mama|baba)$/iu;
export const chineseGlossInput = z.strictObject({ ko: nonempty(250), ja: nonempty(250), en: nonempty(250) });
const translations = z.strictObject({ ko: nonempty(4000), ja: nonempty(4000), en: nonempty(4000) });
export const chineseWordInput = z.strictObject({
  surface: nonempty(8000),
  ordinal: z.number().int().min(0).max(7999),
  lemma: nonempty(250),
  pinyin: z.string().max(8000),
  lemmaPinyin: nonempty(250).optional(),
  definitions: chineseGlossInput,
});
const sentenceFields = { text: nonempty(8000), pinyin: z.string().max(16000), translations, words: z.array(chineseWordInput).max(8000) };
export const chineseAnalysisInput = z.strictObject({ sentences: z.array(z.strictObject(sentenceFields)).max(8000) });
const referencedWord = chineseWordInput.extend({
  senseRef: z.string().min(1).max(100).describe("Reference from get_article_vocabulary for the same lemma and contextual sense."),
  definitions: chineseGlossInput.partial().optional().describe("Only glosses absent from the selected candidate."),
});
const submittedWords = z.array(z.union([chineseWordInput, referencedWord])).max(8000);
export const chineseSentencePart = z.union([
  z.strictObject({ ...sentenceFields, words: submittedWords, moreWords: z.boolean().optional() }),
  z.strictObject({ continueSentence: z.literal(true), words: submittedWords.min(1), moreWords: z.boolean().optional() }),
]);
export type ChineseSentencePart = z.infer<typeof chineseSentencePart>;
type ResolvedSentencePart = ChineseSentencePart extends infer Part
  ? Part extends { words: unknown } ? Omit<Part, "words"> & { words: z.infer<typeof chineseWordInput>[] } : never
  : never;

export class ChineseArticleError extends Error {
  readonly code: string;
  readonly retryable = false;
  constructor(readonly detail: string, code = "VALIDATION_ERROR") { super(detail); this.code = code; }
}

function boundary(text: string, at: number) {
  return !(at > 0 && /[\uD800-\uDBFF]/u.test(text[at - 1]) && /[\uDC00-\uDFFF]/u.test(text[at] ?? ""));
}

export function validChinesePinyin(surface: string, reading: string, sentence = false) {
  if (!han.test(surface)) return !han.test(reading);
  const value = reading.trim().normalize("NFC");
  if (!value || han.test(value)) return false;
  if (sentence) {
    const words = value.match(/[\p{Script=Latin}\p{M}]+/gu) ?? [];
    return words.length > 0 && (tone.test(value.normalize("NFD")) || words.every(part => neutral.test(part)));
  }
  return pinyinLetters.test(value) && (tone.test(value.normalize("NFD")) ||
    value.split(/[ '’·-]+/u).every(part => neutral.test(part)));
}

export function mapChineseWords(text: string, index: number, entries: readonly (Omit<z.infer<typeof chineseWordInput>, "definitions"> & { definitions: ChineseArticleWord["definitions"] })[],
  previous: readonly ChineseArticleWord[] = [], label = `Sentence ${index + 1}`) {
  const words = [...previous];
  const matches = new Map<string, number[]>();
  for (const [i, entry] of entries.entries()) {
    const { surface, ordinal, lemma, pinyin, lemmaPinyin, definitions } = entry;
    let hits = matches.get(surface);
    if (!hits) {
      hits = [];
      for (let at = text.indexOf(surface); at >= 0; at = text.indexOf(surface, at + 1)) {
        if (boundary(text, at) && boundary(text, at + surface.length)) hits.push(at);
      }
      matches.set(surface, hits);
    }
    const start = hits[ordinal];
    if (start === undefined || start < (words.at(-1)?.range.end ?? 0) || !letter.test(surface) ||
        /^[\s]|[\s]$/u.test(surface) || !validChinesePinyin(surface, pinyin) || (lemmaPinyin && !validChinesePinyin(lemma, lemmaPinyin))) {
      throw new ChineseArticleError(`${label}, word ${previous.length + i + 1}: check surface ordinal, order, overlap and pinyin.`);
    }
    const end = start + surface.length;
    words.push({ id: `s${index}-w${start}-${end}`, surface, lemma, range: { start, end }, ...(pinyin.trim() ? { pinyin } : {}), ...(lemmaPinyin ? { lemmaPinyin } : {}), definitions });
  }
  return words;
}

export function appendChineseSentences(source: string, prior: readonly ImportSentence[],
  parts: readonly ResolvedSentencePart[], wasOpen: boolean, final: boolean, partIndex = 0) {
  if (!source.isWellFormed()) throw new ChineseArticleError("Source text contains an invalid Unicode sequence.");
  const sentences = [...prior];
  let open = wasOpen;
  let cursor = prior.length ? prior.at(-1)!.chinese!.sourceStart + prior.at(-1)!.text.length : 0;
  for (const [position, part] of parts.entries()) {
    const label = `Part ${partIndex}, sentence entry ${position + 1}`;
    if ("continueSentence" in part) {
      const previous = sentences.at(-1);
      if (!open || !previous?.chinese || position !== 0) throw new ChineseArticleError(`${label}: no open sentence to continue.`);
      sentences[sentences.length - 1] = { ...previous, chinese: { ...previous.chinese,
        words: mapChineseWords(previous.text, previous.index, part.words, previous.chinese.words, label) } };
    } else {
      if (open) throw new ChineseArticleError(`${label}: finish the open sentence first.`);
      const start = source.indexOf(part.text, cursor);
      if (start < 0 || source.slice(cursor, start).trim() || !boundary(source, start) ||
          !boundary(source, start + part.text.length) || !validChinesePinyin(part.text, part.pinyin, true)) {
        throw new ChineseArticleError(`${label}: provide the next verbatim sentence and its complete pinyin.`);
      }
      const index = sentences.length;
      sentences.push({ index, text: part.text, chinese: { sourceStart: start, ...(part.pinyin.trim() ? { pinyin: part.pinyin } : {}),
        translations: part.translations, words: mapChineseWords(part.text, index, part.words, [], label) } });
      cursor = start + part.text.length;
    }
    open = part.moreWords ?? false;
    if (open && position !== parts.length - 1) throw new ChineseArticleError(`${label}: an open sentence must end its part.`);
  }
  if (final && (open || !sentences.length || source.slice(cursor).trim())) {
    throw new ChineseArticleError(`Part ${partIndex}: finish all sentences and account for the entire source before finalizing.`);
  }
  return { sentences, open };
}

export function chineseParagraphs(source: string, sentences: readonly ImportSentence[]): ImportParagraph[] {
  const paragraphs: ImportParagraph[] = [];
  let cursor = 0;
  for (const sentence of sentences) {
    const start = sentence.chinese!.sourceStart;
    if (!paragraphs.length || /[\r\n]/u.test(source.slice(cursor, start))) paragraphs.push({ sentences: [] });
    paragraphs.at(-1)!.sentences.push(sentence);
    cursor = start + sentence.text.length;
  }
  return paragraphs;
}

export function chineseWordRow(sentence: ImportSentence, word: ChineseArticleWord): ImportWordItem {
  return { id: word.id, occurrenceId: word.id, kind: "word", status: "pending", origin: "llm",
    sentenceIndex: sentence.index, order: word.range.start, term: word.lemma };
}

export function chineseGaps(text: string, covered: readonly { start: number; end: number }[]) {
  let at = 0;
  const gaps: { start: number; end: number }[] = [];
  for (const char of text) {
    const end = at + char.length;
    if (letter.test(char) && !covered.some(range => range.start <= at && range.end >= end)) {
      const previous = gaps.at(-1);
      if (previous?.end === at) previous.end = end;
      else gaps.push({ start: at, end });
    }
    at = end;
  }
  return gaps;
}

export function assertChineseArticleSize(value: unknown, max: number) {
  if (Buffer.byteLength(JSON.stringify(value), "utf8") > max) {
    throw new ChineseArticleError("The analysis is too large to save. Split the original at sentence boundaries and submit smaller articles.", "ARTICLE_TOO_LARGE");
  }
}

export function chineseSession(id: string, title: string, text: string, sentences: ImportSentence[]): ImportSession {
  const now = new Date().toISOString();
  const session: ImportSession = { id, title, text, language: "chinese", contentRevision: 0, analysisState: "completed",
    chineseArticle: { version: 1, source: "chat" }, paragraphs: chineseParagraphs(text, sentences),
    items: sentences.flatMap(sentence => sentence.chinese!.words.map(word => chineseWordRow(sentence, word))),
    groupBNames: [], focusedSentenceIndex: 0, status: "in-progress", createdAt: now, updatedAt: now };
  assertChineseArticleSize(session, 900_000);
  return session;
}

export function parseChineseAnalysis(source: string, raw: unknown, expected: readonly string[]) {
  const parsed = chineseAnalysisInput.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new ChineseArticleError(`Invalid article analysis at ${issue.path.join(".")}: ${issue.message}`);
  }
  const { sentences: input } = parsed.data;
  if (input.length !== expected.length || input.some((entry, i) => entry.text !== expected[i])) {
    throw new ChineseArticleError("Analysis changed the requested sentence boundaries or source text.");
  }
  const { sentences } = appendChineseSentences(source, [], input, false, true);
  return { chineseArticleVersion: 1 as const, paragraphs: chineseParagraphs(source, sentences), words: [], grammar: [] };
}

export function chineseArticleWritesEnabled() {
  return process.env.CHINESE_ARTICLE_WRITES_DISABLED !== "true";
}
