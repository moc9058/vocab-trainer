import { chineseReaderSentences } from "../utils/chineseArticleView";
import type { ChineseGlossLanguage, ImportGrammarItem, ImportSession } from "../types";
import { constructionParts, fixedGrammarOccurrenceIds, readingConstructions, readingOccurrences, reconcileReadingSession, validReading } from "../utils/importReadingAnalysis";
import { deduplicateImportItems, isMandarinPinyin, termOccurrences } from "../utils/importSession";
import type { ArticleGrammar, ArticleSheet, Ruby } from "./model";

const han = /\p{Script=Han}/u;
const pinyin = /^[a-züêāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜńňǹḿ\u0300\u0301\u0304\u030c\u0308'’· -]+$/iu;
const normalizeLines = (value: string) => value.replace(/\r\n?/g, "\n");

export type ArticleIssueKind = "incomplete" | "source" | "coverage" | "reading" | "meaning" | "range" | "changed" | "unavailable" | "network" | "save";
export class ArticlePdfError extends Error {
  constructor(readonly kind: ArticleIssueKind, readonly sentence?: number, readonly excerpt?: string) {
    super(kind);
  }
}

export function buildArticle(record: ImportSession, language: ChineseGlossLanguage = "en"): ArticleSheet["articles"][number] {
  if (record.language !== "chinese" || record.activeRevisionId ||
      (record.analysisJobRef && record.analysisState !== "completed") ||
      (record.analysisState && record.analysisState !== "completed") ||
      (record.analysisProgress && record.analysisProgress.nextChunk !== record.analysisProgress.chunks.length)) {
    throw new ArticlePdfError("incomplete");
  }
  if (record.chineseArticle) {
    const body: Ruby[] = [];
    const glossary = new Map<string, { index: number; row: [string, string, string] }>();
    let offset = 0;
    function plain(text: string) { if (text) body.push({ base: normalizeLines(text) }); }
    for (const { sentence, analysis } of chineseReaderSentences(record)) {
      plain(record.text.slice(offset, analysis.sourceStart));
      let cursor = 0;
      for (const word of analysis.words) {
        plain(sentence.text.slice(cursor, word.range.start));
        cursor = word.range.end;
        if (!han.test(word.surface)) { plain(word.surface); continue; }
        const reading = word.pinyin?.trim().normalize("NFC");
        if (!reading || !pinyin.test(reading) || !isMandarinPinyin(reading)) throw new ArticlePdfError("reading", sentence.index + 1, word.surface);
        const meaning = word.definitions[language];
        if (!meaning) throw new ArticlePdfError("meaning", sentence.index + 1, word.surface);
        const key = JSON.stringify([word.surface, reading, meaning]);
        if (!glossary.has(key)) glossary.set(key, { index: glossary.size, row: [word.surface, reading, meaning] });
        body.push({ base: word.surface, reading, glossaryIndex: glossary.get(key)!.index });
      }
      plain(sentence.text.slice(cursor));
      offset = analysis.sourceStart + sentence.text.length;
    }
    plain(record.text.slice(offset));
    return { title: record.title, body, grammar: [], glossary: [...glossary.values()].map(entry => entry.row) };
  }
  const copy = structuredClone(record);
  const { items, paragraphs } = reconcileReadingSession({ ...copy, items: deduplicateImportItems(copy.items, copy.paragraphs) });
  const source = normalizeLines(copy.text);
  const body: Ruby[] = [];
  const grammar: ArticleGrammar[] = [];
  const glossary = new Map<string, { index: number; cells: [string, string, string]; language: string }>();
  let offset = 0;
  function plain(base: string, sentence?: number) {
    if (han.test(base)) throw new ArticlePdfError("coverage", sentence, base.trim().slice(0, 40));
    if (base) body.push({ base });
  }
  const sentenceIds = new Set<number>();
  const bySentence = new Map<number, typeof items>();
  for (const item of items) {
    if (!bySentence.has(item.sentenceIndex)) bySentence.set(item.sentenceIndex, []);
    bySentence.get(item.sentenceIndex)!.push(item);
  }
  for (const paragraph of paragraphs) {
    for (const sentence of paragraph.sentences) {
      const number = sentence.index + 1;
      const text = normalizeLines(sentence.text);
      const start = source.indexOf(text, offset);
      if (!text.trim() || start < 0 || sentenceIds.has(sentence.index)) throw new ArticlePdfError("source", number, text.slice(0, 40));
      sentenceIds.add(sentence.index);
      plain(source.slice(offset, start), number);
      offset = start + text.length;

      const originals = validReading(sentence)?.occurrences ?? [];
      if (sentence.readingAnalysis && !validReading(sentence)) throw new ArticlePdfError("range", number, text.slice(0, 40));
      function validateRanges(words: { surface: string; range: { start: number; end: number } }[]) {
        let cursor = 0;
        for (const { surface, range } of words) {
          if (!Number.isInteger(range.start) || !Number.isInteger(range.end) ||
              range.start < cursor || range.end <= range.start || range.end > sentence.text.length ||
              sentence.text.slice(range.start, range.end) !== surface) {
            throw new ArticlePdfError("range", number, surface);
          }
          cursor = range.end;
        }
      }
      validateRanges([...originals].sort((a, b) => a.range.start - b.range.start));
      const rows = bySentence.get(sentence.index) ?? [];
      const chosenRanges: { surface: string; range: { start: number; end: number } }[] = [];
      for (const row of rows) {
        if (row.status === "skipped" || row.hiddenByRevision) continue;
        if (row.kind === "word") {
          const chosen = !originals.length || row.edited || row.origin !== "llm";
          if (row.range && row.sourceTerm === row.term.trim()) {
            const span = { surface: row.surface ?? row.term.trim(), range: row.range };
            validateRanges([span]);
            if (chosen && han.test(span.surface)) chosenRanges.push(span);
          } else if (chosen && han.test(row.term)) {
            const surface = row.term.trim();
            const hits = termOccurrences(sentence.text, surface);
            if (hits.length > 1) throw new ArticlePdfError("range", number, row.term);
            if (hits.length) chosenRanges.push({ surface, range: { start: hits[0], end: hits[0] + surface.length } });
          }
        } else if (!row.edited) {
          validateRanges([...(row.fixedElements ?? [])].sort((a, b) => a.range.start - b.range.start));
        }
      }
      validateRanges(chosenRanges.sort((a, b) => a.range.start - b.range.start));
      const words = readingOccurrences(sentence, rows);
      validateRanges(words);
      let cursor = 0;
      for (const word of words) {
        plain(normalizeLines(sentence.text.slice(cursor, word.range.start)), number);
        cursor = word.range.end;
        const base = normalizeLines(word.surface);
        if (!han.test(base)) { plain(base, number); continue; }
        const reading = word.transliteration?.trim().normalize("NFC");
        if (!reading || !pinyin.test(reading) || !isMandarinPinyin(reading) || /\n/u.test(base)) {
          throw new ArticlePdfError("reading", number, base);
        }
        const meaning = word.contextualMeaning?.trim();
        const language = word.explanationLanguage?.trim();
        if (!meaning || !language) throw new ArticlePdfError("meaning", number, base);
        const key = JSON.stringify([base, reading, word.senseKey, meaning, language]);
        let entry = glossary.get(key);
        if (!entry) {
          entry = { index: glossary.size, cells: [base, reading, meaning], language };
          glossary.set(key, entry);
        }
        body.push({ base, reading, glossaryIndex: entry.index });
      }
      plain(normalizeLines(sentence.text.slice(cursor)), number);
      const constructions = readingConstructions(sentence, rows);
      const fixed = fixedGrammarOccurrenceIds(sentence, rows, words);
      const grammarRows = rows.filter((row): row is ImportGrammarItem => row.kind === "grammar" && row.status !== "skipped" && !row.hiddenByRevision);
      for (const point of constructions) {
        const row = grammarRows.find(row => (row.constructionId ?? row.id) === point.id)
          ?? grammarRows.find(row => !row.constructionId && row.statement === point.statement);
        const parts = constructionParts(sentence, point, words, fixed).map(part => ({
          text: sentence.text.slice(part.words[0].range.start, part.words.at(-1)!.range.end),
          reading: part.words.map(word => word.transliteration).filter(Boolean).join(" "),
          label: part.label,
          fixed: part.fixed,
          role: part.role,
          explanation: part.explanation,
        }));
        grammar.push({
          sentence: number, statement: row?.edited ? row.statement : point.statement,
          meaning: row?.edited ? row.description : point.meaning, role: point.roleInSentence, parts,
        });
      }
      // A renamed candidate may no longer project against the original construction.
      for (const row of grammarRows) {
        if (constructions.some(point => point.id === (row.constructionId ?? row.id) || point.statement === row.statement)) continue;
        grammar.push({ sentence: number, statement: row.statement, meaning: row.description, role: "", parts: [] });
      }
    }
  }
  plain(source.slice(offset));
  if (!sentenceIds.size || body.map(piece => piece.base).join("") !== source) throw new ArticlePdfError("source");
  const mixed = new Set([...glossary.values()].map(row => row.language)).size > 1;
  return { title: copy.title, body, grammar, glossary: [...glossary.values()].map(({ cells, language }) =>
    mixed ? [cells[0], cells[1], `[${language}] ${cells[2]}`] : cells) };
}

export interface ArticleSelection {
  id: string;
  title: string;
  updatedAt: string;
  revisions?: { content: number; analysis: number };
}

export type ArticleIssue = ArticleSelection & Pick<ArticlePdfError, "kind" | "sentence" | "excerpt">;

export async function prepareArticles(
  selected: ArticleSelection[],
  read: (id: string) => Promise<ImportSession>,
  signal: AbortSignal,
  progress: (value: number) => void,
  classifyReadError: (error: unknown) => ArticleIssueKind,
  language?: ChineseGlossLanguage,
) {
  const articles: ArticleSheet["articles"] = [];
  const issues: ArticleIssue[] = [];
  let cursor = 0;
  let finished = 0;
  async function next() {
    while (cursor < selected.length) {
      signal.throwIfAborted();
      const index = cursor++;
      const selection = selected[index];
      try {
        let saved: ImportSession;
        try { saved = await read(selection.id); }
        catch (error) { throw new ArticlePdfError(classifyReadError(error)); }
        signal.throwIfAborted();
        if (saved.id !== selection.id || saved.updatedAt !== selection.updatedAt || (selection.revisions && (
          selection.revisions.content !== (saved.contentRevision ?? 0) ||
          selection.revisions.analysis !== (saved.analysisRevision ?? 0)
        ))) throw new ArticlePdfError("changed");
        articles[index] = buildArticle(saved, language);
      } catch (error) {
        signal.throwIfAborted();
        const detail = error instanceof ArticlePdfError ? error : new ArticlePdfError("source");
        issues[index] = { ...selection, kind: detail.kind, sentence: detail.sentence, excerpt: detail.excerpt };
      }
      progress(++finished / selected.length);
    }
  }
  await Promise.all([next(), next()]);
  return { articles, issues: issues.filter(Boolean) };
}
