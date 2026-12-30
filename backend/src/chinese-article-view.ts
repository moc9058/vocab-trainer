import type { ChineseArticleSentence, ChineseArticleWord, ChineseGlossLanguage, ImportSentence, ImportSession, ImportTextRange, ImportWordItem } from "./types.js";

const languages = ["ko", "ja", "en"] as const;
const languageKey = (value?: string): ChineseGlossLanguage | undefined => languages.find(key => key === value);
const overlaps = (a: ImportTextRange, b: ImportTextRange) => a.start < b.end && b.start < a.end;
const valid = (text: string, range: ImportTextRange, surface: string) =>
  Number.isInteger(range.start) && Number.isInteger(range.end) && range.start >= 0 && range.end > range.start &&
  range.end <= text.length && !/[\uDC00-\uDFFF]/u.test(text[range.start]) &&
  !/[\uD800-\uDBFF]/u.test(text[range.end - 1]) && text.slice(range.start, range.end) === surface;

export function chineseReaderSentences(session: ImportSession) {
  let cursor = 0;
  return session.paragraphs.flatMap(p => p.sentences).flatMap(sentence => {
    const sourceStart = session.text.indexOf(sentence.text, cursor);
    if (sourceStart < 0 || !sentence.text.trim() || session.text.slice(cursor, sourceStart).trim()) return [];
    cursor = sourceStart + sentence.text.length;
    const rows = session.items.filter((item): item is ImportWordItem => item.kind === "word" && item.sentenceIndex === sentence.index);
    const reading = sentence.readingAnalysis?.sourceText === sentence.text ? sentence.readingAnalysis : undefined;
    function ranges(row: ImportWordItem) {
      const surface = row.surface ?? row.term;
      if (row.range && valid(sentence.text, row.range, surface)) return [{ ...row.range, surface }];
      if (row.occurrenceId) {
        const occurrence = reading?.occurrences.find(word => word.id === row.occurrenceId);
        if (occurrence && valid(sentence.text, occurrence.range, occurrence.surface)) return [{ ...occurrence.range, surface: occurrence.surface }];
      }
      if (!surface.trim()) return [];
      const start = sentence.text.indexOf(surface);
      // Older unpositioned rows only identify an occurrence when it is unambiguous.
      return start < 0 || sentence.text.indexOf(surface, start + 1) >= 0 ? [] : [{ start, end: start + surface.length, surface }];
    }
    const hidden = rows.filter(row => row.status === "skipped" || row.hiddenByRevision);
    const liveIds = new Set(rows.filter(row => row.status !== "skipped" && !row.hiddenByRevision).map(row => row.id));
    const protectedRanges: ImportTextRange[] = hidden.filter(row => !row.supersededByIds?.some(id => liveIds.has(id))).flatMap(ranges);
    if (sentence.chinese) {
      const byId = new Map(rows.map(row => [row.occurrenceId ?? row.id, row]));
      const words = sentence.chinese.words.filter(word => {
        const row = byId.get(word.id);
        if (!row || (!row.hiddenByRevision && row.status !== "skipped")) return true;
        protectedRanges.push(word.range);
        return false;
      });
      return [{ sentence, analysis: { ...sentence.chinese, sourceStart, words }, protectedRanges }];
    }
    const words: ChineseArticleWord[] = [];
    function add(word: ChineseArticleWord) {
      if (valid(sentence.text, word.range, word.surface) && !words.some(earlier => overlaps(word.range, earlier.range)) &&
          !protectedRanges.some(range => overlaps(word.range, range))) words.push(word);
    }
    for (const row of rows.filter(row => row.origin !== "gap" && !hidden.includes(row))) {
      for (const { start, end, surface } of ranges(row)) {
        const original = reading?.occurrences.find(word => word.range.start === start && word.range.end === end);
        const key = languageKey(row.explanationLanguage ?? original?.explanationLanguage ?? reading?.explanationLanguage);
        const gloss = row.meaning ?? original?.contextualMeaning;
        const pinyin = row.transliteration ?? original?.transliteration;
        add({ id: row.occurrenceId ?? original?.id ?? row.id, surface, lemma: row.term, range: { start, end },
          ...(pinyin ? { pinyin } : {}), definitions: key && gloss ? { [key]: gloss } : {} });
      }
    }
    for (const occurrence of reading?.occurrences ?? []) {
      const key = languageKey(occurrence.explanationLanguage ?? reading?.explanationLanguage);
      add({ id: occurrence.id, surface: occurrence.surface, lemma: occurrence.lemma, range: occurrence.range,
        ...(occurrence.transliteration ? { pinyin: occurrence.transliteration } : {}),
        definitions: key && occurrence.contextualMeaning ? { [key]: occurrence.contextualMeaning } : {} });
    }
    for (const row of session.items) {
      if (row.kind !== "grammar" || row.sentenceIndex !== sentence.index || row.hiddenByRevision || row.status === "skipped" || row.edited) continue;
      for (const element of row.fixedElements ?? []) {
        const key = languageKey(row.explanationLanguage);
        add({ id: `legacy-${sentence.index}-${element.range.start}-${element.range.end}`, surface: element.surface, lemma: element.surface, range: element.range,
          ...(element.transliteration ? { pinyin: element.transliteration } : {}), definitions: key && element.meaning ? { [key]: element.meaning } : {} });
      }
    }
    const key = languageKey(reading?.explanationLanguage);
    const analysis: ChineseArticleSentence = { sourceStart, words: words.sort((a, b) => a.range.start - b.range.start),
      translations: key && sentence.translation ? { [key]: sentence.translation } : {} };
    return [{ sentence, analysis, protectedRanges }];
  });
}

export function chineseRegistrationRow(session: ImportSession, sentence: ImportSentence, word: ChineseArticleWord) {
  return session.items.find((item): item is ImportWordItem => item.kind === "word" && item.sentenceIndex === sentence.index &&
    (item.occurrenceId === word.id || item.id === word.id || (item.origin !== "gap" && item.range?.start === word.range.start && item.range.end === word.range.end)));
}
