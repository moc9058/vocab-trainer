import assert from "node:assert/strict";
import { test } from "node:test";
import { appendChineseSentences, assertChineseArticleSize, chineseGaps, chineseSession, parseChineseAnalysis } from "./chinese-article.js";
import { applyChineseRepair } from "./chinese-article-repair.js";
import { parseToolInput } from "./integrations/contracts.js";
import { appendImportPart } from "./import-parts.js";
import type { ImportSession } from "./types.js";

const definitions = { ko: "돌아오다", ja: "帰る", en: "come back" };
const translations = { ko: "집에 돌아왔다.", ja: "家に帰った。", en: "I came home." };
const word = (surface: string, pinyin: string, ordinal = 0) => ({ surface, lemma: surface, pinyin, ordinal, definitions });
const sentence = { text: "我回家了。", pinyin: "Wǒ huí jiā le.", translations, words: [word("我", "wǒ"), word("回家", "huí jiā")] };
const polyphones = { text: "「我还没还书。」", pinyin: "「Wǒ hái méi huán shū.」", translations,
  words: [word("我", "wǒ"), word("还", "hái"), word("没", "méi"), { ...word("还", "huán", 1), definitions: { ...definitions, en: "return" } }, word("书", "shū")] };
const payload = { operationId: "a9629888-7f88-47bd-9421-e182ca4d470e", language: "zh",
  partIndex: 0, final: true, title: "回家", text: sentence.text, sentences: [sentence] };

test("canonical words distinguish repeat senses and preserve paragraphs, emoji and plain characters", () => {
  const latin = { text: "😀 Alice 还了 123。", pinyin: "😀 Alice huán le 123.", translations,
    words: [word("Alice", ""), word("还", "huán"), word("了", "le")] };
  const text = `  ${sentence.text}\r\n\n${polyphones.text} ${latin.text}  `;
  const entries = [sentence, polyphones, latin];
  const { sentences } = appendChineseSentences(text, [], entries, false, true);
  const article = chineseSession("saved", "回家", text, sentences);
  assert.equal(article.text, text);
  assert.equal(article.paragraphs.length, 2);
  assert.deepEqual(sentences[1].chinese!.words.filter(w => w.surface === "还").map(w => [w.range.start, w.pinyin]), [[2, "hái"], [4, "huán"]]);
  assert.equal(chineseGaps(latin.text, sentences[2].chinese!.words.map(w => w.range)).length, 0);
  assert.ok(article.items.every(item => item.kind === "word" && !item.existingWordId && !item.meaning));
});

test("word batches share ordinals across the complete sentence", () => {
  const { sentences, open } = appendChineseSentences(polyphones.text, [], [{ ...polyphones, words: polyphones.words.slice(0, 2), moreWords: true }], false, false);
  assert.throws(() => appendChineseSentences(polyphones.text, sentences, [], open, true), /finish all sentences/);
  const next = appendChineseSentences(polyphones.text, sentences, [{ continueSentence: true, words: polyphones.words.slice(2) }], open, true, 1);
  assert.equal(next.sentences[0].chinese!.words[3].pinyin, "huán");
  const inner = { ...sentence, text: "大跌和齐跌。", words: [word("大跌", "dà diē"), word("跌", "diē", 1)] };
  assert.equal(appendChineseSentences(inner.text, [], [inner], false, true).sentences[0].chinese!.words[1].range.start, 4);
});

test("strict payloads reject extra nested fields, omissions in translations and size overflow", () => {
  assert.deepEqual(parseToolInput("create_external_article", payload), payload);
  assert.throws(() => parseToolInput("create_external_article", { ...payload, grammar: [] }), /Unrecognized/);
  assert.throws(() => parseToolInput("create_external_article", { ...payload, sentences: [{ ...sentence, translations: { en: "OK" } }] }), /Invalid/);
  assert.throws(() => parseToolInput("create_external_article", { ...payload, sentences: [{ ...sentence, words: [{ ...sentence.words[0], libraryId: "word" }] }] }), /Unrecognized/);
  assert.throws(() => parseToolInput("create_external_article", { ...payload, sentences: Array(200).fill(sentence) }), /64 KiB/);
  assert.throws(() => parseToolInput("create_external_article", { ...payload, text: "文".repeat(8001) }));
  assert.throws(() => appendChineseSentences(sentence.text, [], [{ ...sentence, text: "我回家。" }], false, true), /Part 0/);
  assert.throws(() => appendChineseSentences(sentence.text, [], [{ ...sentence, words: [word("我", "wo3")] }], false, true), /word 1/);
  assert.throws(() => appendChineseSentences(sentence.text, [], [{ ...sentence, words: [word("我", "wǒ", 2)] }], false, true), /word 1/);
  assert.throws(() => appendChineseSentences(sentence.text, [], [{ ...sentence, words: [word("回家", "huí jiā"), word("家", "jiā")] }], false, true), /word 2/);
  for (const limit of [850_000, 900_000]) {
    assert.doesNotThrow(() => assertChineseArticleSize("文".repeat(Math.floor((limit - 2) / 3)), limit));
    assert.throws(() => assertChineseArticleSize("文".repeat(Math.ceil(limit / 3)), limit), { code: "ARTICLE_TOO_LARGE" });
  }
});

test("repair handles multiword gaps, rejects crossing boundaries, preserves ids and ignores gap placeholders", () => {
  const text = "我回家了。";
  const input = [{ ...sentence, words: [word("我", "wǒ")] }];
  const article = chineseSession("saved", "回家", text, appendChineseSentences(text, [], input, false, true).sentences);
  article.items.push({ kind: "word", term: "回家了", surface: "回家了", id: "gap", sentenceIndex: 0, order: 1,
    range: { start: 1, end: 4 }, origin: "gap", status: "pending" });
  const repair = (words: ReturnType<typeof word>[]) => new Map([[0, { gaps: [{ start: 1, end: 4, words }] }]]);
  assert.equal(applyChineseRepair(article, "fill-missing-vocabulary", repair([word("我", "wǒ")])).next, article);
  const { next, counts } = applyChineseRepair(article, "fill-missing-vocabulary", repair([word("回家", "huí jiā"), word("了", "le")]));
  assert.deepEqual(counts, { added: 2, remaining: 0, completed: 1 });
  assert.deepEqual(next.items.slice(0, 2), article.items);
  assert.equal(applyChineseRepair(next, "fill-missing-vocabulary", new Map()).next, next);
});

test("field-only repair preserves recorded legacy meanings, skips and quiz IDs", () => {
  const article = { ...chineseSession("saved", "回家", sentence.text, []), chineseArticle: undefined,
    paragraphs: [{ sentences: [{ index: 0, text: sentence.text }] }],
    items: [
      { kind: "word", id: "row", term: "我", origin: "llm", status: "registered", existingWordId: "word", sentenceIndex: 0, order: 0, explanationLanguage: "ja", meaning: "私" },
      { kind: "word", id: "skip", term: "回家", origin: "manual", status: "skipped", sentenceIndex: 0, order: 1 },
    ] } satisfies ImportSession;
  const result = new Map([[0, { pinyin: sentence.pinyin, translations,
    words: [{ id: "row", pinyin: "wǒ", definitions: { ko: "나", ja: "上書き", en: "I" } }] }]]);
  const { next } = applyChineseRepair(article, "complete-missing-fields", result);
  assert.deepEqual(next.items, article.items);
  assert.deepEqual(next.paragraphs[0].sentences[0].chinese!.words[0].definitions, { ko: "나", ja: "私", en: "I" });
  assert.equal(applyChineseRepair(next, "fill-missing-vocabulary", new Map()).counts.remaining, 1);
});

test("app chunks rebase occurrences and keep completed parts at the session size guard", () => {
  const source = `${sentence.text} ${polyphones.text}`;
  const session: ImportSession = { ...chineseSession("saved", "回家", source, []),
    analysisProgress: { version: 1, chunks: [sentence.text, ` ${polyphones.text}`], nextChunk: 0 } };
  const first = appendImportPart(session, 0, parseChineseAnalysis(sentence.text, { sentences: [sentence] }, [sentence.text]), {}, {});
  const second = appendImportPart(first, 1, parseChineseAnalysis(` ${polyphones.text}`, { sentences: [polyphones] }, [polyphones.text]), {}, {});
  assert.equal(second.paragraphs.length, 1);
  assert.equal(second.paragraphs[0].sentences[1].chinese!.sourceStart, sentence.text.length + 1);
  assert.ok(second.items.some(item => item.id.startsWith("s1-")));
  assert.throws(() => appendImportPart({ ...first, title: "文".repeat(300000) }, 1,
    parseChineseAnalysis(` ${polyphones.text}`, { sentences: [polyphones] }, [polyphones.text]), {}, {}), { statusCode: 413 });
  assert.equal(first.analysisProgress?.nextChunk, 1);
});

test("manual split changes segmentation without touching sentence fields or the library", async () => {
  const { editChineseVocabulary } = await import("./chinese-article-repair.js");
  const saved = chineseSession("saved", "回家", sentence.text, appendChineseSentences(sentence.text, [], [sentence], false, true).sentences);
  const selected = saved.paragraphs[0].sentences[0].chinese!.words[1];
  const edit = { sentenceIndex: 0, wordIds: [selected.id], words: [word("回", "huí"), word("家", "jiā")],
    expectedRevision: 0, idempotencyKey: "a9629888-7f88-47bd-9421-e182ca4d470e" };
  const { next } = editChineseVocabulary(saved, edit, "revision");
  const changed = next.paragraphs[0].sentences[0].chinese!;
  assert.deepEqual(changed.words.map(word => word.surface), ["我", "回", "家"]);
  assert.deepEqual(changed.translations, translations);
  assert.equal(next.items.find(item => item.id === selected.id)?.status, "skipped");
  assert.equal(next.items.filter(item => item.kind === "word" && item.existingWordId).length, 0);
  assert.throws(() => editChineseVocabulary(saved, { ...edit, words: [word("回", "huí")] }, "revision"), /exactly/);
});
