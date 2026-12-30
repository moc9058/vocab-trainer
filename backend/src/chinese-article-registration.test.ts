import assert from "node:assert/strict";
import { test } from "node:test";
import { appendChineseSentences, chineseSession } from "./chinese-article.js";
import { ChineseArticleSelectionError, prepareChineseArticleWord, selectChineseArticleOccurrence } from "./chinese-article-registration.js";

const first = "𠮷还没还书。", second = "走了。";
const source = `${first}\n\t${second}`;
const translations = { ko: "아직 책을 반납하지 않았다.", ja: "まだ本を返していない。", en: "The book has not been returned yet." };
const word = (surface: string, pinyin: string, ordinal = 0, definitions = translations) => ({ surface, ordinal, lemma: surface, pinyin, definitions });
const returning = { ko: "반납하다", ja: "返す", en: "to return" };
const still = { ko: "아직", ja: "まだ", en: "yet" };
const parts = [
  { text: first, pinyin: "Jí hái méi huán shū.", translations, words: [
    word("𠮷", "jí"), word("还", "hái", 0, still), word("没", "méi"), word("还", "huán", 1, returning), word("书", "shū"),
  ] },
  { text: second, pinyin: "Zǒu le.", translations, words: [
    { ...word("走", "zǒu"), lemma: "走路", lemmaPinyin: "zǒulù" }, word("了", "le"),
  ] },
];
const { sentences } = appendChineseSentences(source, [], parts, false, true);
const session = chineseSession("fixture", "Words", source, sentences);
const reference = { sessionId: session.id, sentenceIndex: 0, occurrenceId: "s0-w4-5", contentRevision: 0, destination: "A" as const };

test("selected homographs preserve their senses and UTF-16 sentence alignment", () => {
  for (const [occurrenceId, reading, text] of [["s0-w2-3", "hái", still], ["s0-w4-5", "huán", returning]] as const) {
    const selection = selectChineseArticleOccurrence(session, { ...reference, occurrenceId });
    const result = prepareChineseArticleWord(selection.sentence.text, selection.analysis, selection.word);
    assert.ok(result.ok);
    assert.equal(result.transliteration, reading);
    assert.deepEqual(result.definitions, [{ text, pinyins: [reading] }]);
    assert.equal(result.example.segments.map(segment => segment.text).join(""), first);
    assert.deepEqual(result.example.translation, translations);
  }
});

test("dictionary reading is independent of contextual reading and is never guessed for a different lemma", () => {
  const selection = selectChineseArticleOccurrence(session, { ...reference, sentenceIndex: 1, occurrenceId: "s1-w0-1" });
  const result = prepareChineseArticleWord(second, selection.analysis, selection.word);
  assert.ok(result.ok);
  assert.equal(result.term, "走路");
  assert.equal(result.transliteration, "zǒulù");
  assert.deepEqual(result.example.segments, [{ text: "走", transliteration: "zǒu" }, { text: "了", transliteration: "le" }, { text: "。" }]);
  assert.deepEqual(prepareChineseArticleWord(second, { ...selection.analysis, translations: { ...translations, ja: " " } },
    { ...selection.word, lemmaPinyin: undefined, definitions: { ...translations, ko: "" } }),
  { ok: false, missing: ["lemmaPinyin", "definition.ko", "translation.ja"] });
});

test("stale, hidden and malformed selections cannot resolve", () => {
  assert.throws(() => selectChineseArticleOccurrence(session, { ...reference, contentRevision: 1 }), ChineseArticleSelectionError);
  assert.throws(() => selectChineseArticleOccurrence({ ...session, activeRevisionId: "repair" }, reference), ChineseArticleSelectionError);
  const hidden = structuredClone(session);
  hidden.items.find(item => item.id === reference.occurrenceId)!.status = "skipped";
  assert.throws(() => selectChineseArticleOccurrence(hidden, reference), ChineseArticleSelectionError);
  const malformed = structuredClone(session);
  malformed.paragraphs[0].sentences[0].chinese!.words[3].range.start = 1;
  assert.throws(() => selectChineseArticleOccurrence(malformed, reference), ChineseArticleSelectionError);
});
