import { ChineseArticleSelectionError, citationReading, prepareChineseArticleWord, selectChineseArticleOccurrence, type ChineseArticleRegistrationInput } from "./chinese-article-registration.js";
import { readEnglishContent } from "./services/english-vocabulary-content.js";
import type { EnglishContent } from "./services/english-vocabulary-contract.js";
import { resolveWordRegistrationGroups, type WordRegistrationGroups } from "./word-registration-groups.js";
import {
  CHINESE_GROUP_B_ID, chineseGroupB, chineseGroupBCollections, chineseGroupBMemberIds,
  chineseGroupBPatch, hasChineseGroupB, readChineseGroupBIds,
} from "./chinese-group-b.js";
import { assignDefinitionExamples, normalizeWordDefinitions, normalizeWordRecord, normalizeWordSession, retainDefinitionExamples } from "./word-format.js";
import { ingestionKey } from './import-ingestions.js';
import { ImportCheckpointError } from './import-parts.js';
import { normalizeQuizSitting } from "./quiz-sitting.js";
import { applyMixedOperation, type MixedOperation } from "./mixed-operations.js";
import { flattenChineseMixedBuckets, initializeMixedScope } from "./mixed-quiz-scope.js";
import { Firestore, FieldValue, FieldPath } from "@google-cloud/firestore";
import { createHash } from "crypto";
import { isLookupableTerm, wordIndexDocId } from "./word-index-id.js";
import { applyWordGroupMemberAction, liveWordGroupAddedAt } from "./word-group-recency.js";
import type {
  Word,
  ExampleSentence,
  Example,
  Meaning,
  WordMeaning,
  VocabFile,
  LanguageInfo,
  WordIndexEntry,
  WordProgress,
  ProgressFile,
  QuizSession,
  PaginatedResult,
  Topic,
  Grammar,
  GrammarDraft,
  WordDraft,
  GrammarGroup,
  GrammarProgress,
  GrammarQuizSession,
  CombinedQuizSession,
  TranslationEntry,
  TranslationResult,
  SpeakingWritingSession,
  TokenUsageRecord,
  TokenUsageDailySummary,
  TokenCostConfig,
  GrammarSettings,
  WordGroup,
  GroupCategory,
  GroupNormalizeChange,
  GroupNormalizeResult,
  Expression,
  ExpressionGroup,
  ExpressionRecallSession,
  ImportSession,
  LLMModelConfig,
  SearchIndexEntry,
  SearchIn,
} from "./types.js";

const db = new Firestore({
  // Unset (the deployed case) falls back to ADC, which on Cloud Run is already
  // the right project; locally it is whatever gcloud points at, which is why the
  // migration scripts set this.
  projectId: process.env.FIRESTORE_PROJECT || undefined,
  databaseId: process.env.FIRESTORE_DATABASE_ID || "vocab-database",
  ignoreUndefinedProperties: true,
});

const CACHE_TTL = 60_000; // 60s

// --- Collections ---
const languages = db.collection("languages");
const words = db.collection("words");
const idMaps = db.collection("id_maps");
const wordIndex = db.collection("word_index");
const progress = db.collection("progress");
const quizSessions = db.collection("quiz_sessions");
const exampleSentences = db.collection("example_sentences");
const exampleSentenceIndex = db.collection("example_sentence_index");
const wordGroups = db.collection("word_groups");

/** Internal type: Word with optional Firestore-stored ID arrays (pre-hydration). */
interface WordRaw extends Word {
  exampleIds?: string[];
  appearsInIds?: string[];
  plainDefinition?: string;
  englishContentSource?: FirebaseFirestore.DocumentData;
  /** Internal storage metadata; stripped from ordinary Word API responses. */
  addedToGroupAAt?: string;
  addedToGroupBAt?: string;
  inGroupB?: boolean;
}

/** A group doc id that resolved to no document — routes map this to 404. */
export class GroupNotFoundError extends Error {}
export class ChineseGroupBError extends Error {
  readonly statusCode = 400;
}

/** Recheck A homes and item existence in the membership transaction. */
async function changeChineseGroupB(
  kind: "word" | "grammar", itemIds: string[], inGroupB: boolean,
  { orphanCleanup = false, legacyAdd = false, requireItem = false } = {},
): Promise<boolean> {
  const collections = chineseGroupBCollections(kind);
  const ids = [...new Set(itemIds)];
  let changed = false;
  for (let start = 0; start < ids.length; start += 400) {
    const refs = ids.slice(start, start + 400).map(id => db.collection(collections.items).doc(id));
    changed = await db.runTransaction(async tx => {
      const [groups, items] = await Promise.all([
        tx.get(db.collection(collections.groups).where("language", "==", "chinese")),
        tx.getAll(...refs),
      ]);
      const a = chineseGroupBMemberIds(groups.docs, collections.members, "A");
      const b = chineseGroupBMemberIds(groups.docs, collections.members, "B");
      const live = items.filter(doc => doc.data()?.language === "chinese");
      if ((inGroupB || requireItem) && live.length !== items.length) throw new GroupNotFoundError("Chinese item not found");
      if (inGroupB && !legacyAdd && live.some(doc => !a.has(doc.id))) {
        throw new ChineseGroupBError("Choose a Group A home before adding the item to Group B");
      }
      let updated = false;
      for (const item of live) {
        if (orphanCleanup && a.has(item.id)) continue;
        const wasInB = hasChineseGroupB(item.data()!.inGroupB, b.has(item.id));
        if (wasInB === inGroupB) continue;
        tx.update(item.ref, chineseGroupBPatch(kind, wasInB, inGroupB));
        updated = true;
      }
      return updated;
    }) || changed;
  }
  return changed;
}

export async function setChineseGroupB(kind: "word" | "grammar", id: string, inGroupB: boolean) {
  return changeChineseGroupB(kind, [id], inGroupB, { requireItem: true });
}

/** A term rename would steal a LIVE word_index entry — routes map this to 409. */
export class DuplicateTermError extends Error {}

// ========== Languages ==========

export async function listLanguages(): Promise<LanguageInfo[]> {
  const snap = await languages.get();
  return snap.docs.map((doc) => {
    const d = doc.data();
    return {
      filename: `${doc.id}.json`,
      language: doc.id.charAt(0).toUpperCase() + doc.id.slice(1),
      topics: d.topics ?? [],
      levels: d.levels ?? [],
      wordCount: d.wordCount ?? 0,
    };
  });
}

export async function getLanguage(language: string): Promise<LanguageInfo | null> {
  const doc = await languages.doc(language).get();
  if (!doc.exists) return null;
  const d = doc.data()!;
  return {
    filename: `${language}.json`,
    language: language.charAt(0).toUpperCase() + language.slice(1),
    topics: d.topics ?? [],
    levels: d.levels ?? [],
    wordCount: d.wordCount ?? 0,
  };
}

export async function languageExists(language: string): Promise<boolean> {
  const doc = await languages.doc(language).get();
  return doc.exists;
}

export async function createLanguage(language: string): Promise<void> {
  await languages.doc(language).set({ wordCount: 0, topics: [] });
}

export async function deleteLanguage(language: string): Promise<boolean> {
  const doc = await languages.doc(language).get();
  if (!doc.exists) return false;
  await languages.doc(language).delete();
  return true;
}

async function updateLanguageMeta(language: string): Promise<void> {
  const snap = await words.where("language", "==", language).select("topics", "level").get();
  const topicSet = new Set<string>();
  const levelSet = new Set<string>();
  snap.docs.forEach((doc) => {
    const d = doc.data();
    const t = d.topics as string[];
    t?.forEach((topic) => topicSet.add(topic));
    if (d.level) levelSet.add(d.level as string);
  });
  await languages.doc(language).set(
    { wordCount: snap.size, topics: [...topicSet], levels: [...levelSet].sort() },
    { merge: true }
  );
}

// ========== Words ==========

// Search word_index (small docs) to find matching word IDs, then batch-fetch full words
async function searchWordIndex(language: string, searchTerm: string): Promise<string[]> {
  const snap = await wordIndex.where("language", "==", language).get();
  const q = searchTerm.toLowerCase();
  const matchingIds: string[] = [];
  for (const doc of snap.docs) {
    const d = doc.data();
    const term = (d.term as string || "").toLowerCase();
    if (term.includes(q)) {
      matchingIds.push(d.id as string);
    }
  }
  return matchingIds;
}

// Flatten word or grammar meanings into the plain text values the meaning-search matches
// against. Tolerates missing/loose data (drafts-era docs, stripped own-language
// glosses) — an item with no meanings simply can't match a meaning search.
function flattenMeaningTexts(meanings: WordMeaning[] | undefined): string[] {
  return (meanings ?? []).flatMap((m) =>
    Object.values(m?.text ?? {}).filter((v): v is string => typeof v === "string" && v.length > 0)
  );
}

// Meaning-side counterpart of searchWordIndex: projection scan of `words`
// (definitions only — never examples) returning matching word ids.
async function searchWordMeanings(language: string, searchTerm: string): Promise<string[]> {
  const snap = await words.where("language", "==", language).select("definitions").get();
  const q = searchTerm.toLowerCase();
  const matchingIds: string[] = [];
  for (const doc of snap.docs) {
    const texts = flattenMeaningTexts(doc.data().definitions as Meaning[] | undefined);
    if (texts.some((t) => t.toLowerCase().includes(q))) {
      matchingIds.push(doc.id);
    }
  }
  return matchingIds;
}

/** Slim per-word rows for the client-side search preview. Projection read —
 *  no example hydration (mirrors getGrammarStatements' approach). */
export async function getWordSearchIndex(language: string): Promise<SearchIndexEntry[]> {
  const snap = await words
    .where("language", "==", language)
    .select("term", "transliteration", "definitions")
    .get();
  return snap.docs.map((doc) => {
    const d = doc.data();
    const definitions = normalizeWordDefinitions(d);
    return {
      id: doc.id,
      label: (d.term as string) ?? "",
      ...(d.transliteration ? { transliteration: d.transliteration as string } : {}),
      pos: [],
      meanings: flattenMeaningTexts(definitions),
    };
  });
}

function applyFilters(
  results: Word[],
  filters: { search?: string; topic?: string; level?: string },
): Word[] {
  if (filters.topic) {
    const t = filters.topic;
    results = results.filter((w) => (w.topics as string[]).includes(t));
  }
  if (filters.level) {
    results = results.filter((w) => w.level === filters.level);
  }
  if (filters.search) {
    const q = filters.search.toLowerCase();
    results = results.filter((w) => w.term.toLowerCase().includes(q));
  }
  return results;
}

function paginateResults(results: Word[], page: number, limit: number): PaginatedResult<Word> {
  const total = results.length;
  const totalPages = Math.ceil(total / limit) || 1;
  const start = (page - 1) * limit;
  const items = results.slice(start, start + limit);
  return { items, total, page, limit, totalPages };
}

export async function getWords(
  language: string,
  filters?: { search?: string; searchIn?: SearchIn; topic?: string; level?: string; groupId?: string },
  pagination?: { page: number; limit: number }
): Promise<PaginatedResult<Word>> {
  const page = pagination?.page ?? 1;
  const limit = pagination?.limit ?? 50;

  // Group filter: fetch group's wordIds then apply all other filters in-memory
  if (filters?.groupId) {
    const group = await getWordGroup(filters.groupId);
    const groupWordIds = group?.wordIds ?? [];
    let results = await getWordsByIds(groupWordIds);

    const { groupId: _g, ...rest } = filters;
    results = applyFilters(results, rest);
    return paginateResults(results, page, limit);
  }

  // Search: use word_index (small docs) for term matches and/or a definitions
  // projection scan for meaning matches, then batch-fetch the union of full words.
  if (filters?.search) {
    const searchIn = filters.searchIn ?? "term";
    const idSet = new Set<string>();
    if (searchIn !== "meaning") {
      (await searchWordIndex(language, filters.search)).forEach((id) => idSet.add(id));
    }
    if (searchIn !== "term") {
      (await searchWordMeanings(language, filters.search)).forEach((id) => idSet.add(id));
    }
    let results = await getWordsByIds([...idSet]);
    results = applyFilters(results, { ...filters, search: undefined });
    return paginateResults(results, page, limit);
  }

  let query = words.where("language", "==", language) as FirebaseFirestore.Query;
  if (filters?.topic) {
    query = query.where("topics", "array-contains", filters.topic);
  }
  if (filters?.level) {
    query = query.where("level", "==", filters.level);
  }

  // Server-side pagination
  query = query.orderBy(FieldPath.documentId());
  const countSnap = await query.count().get();
  const total = countSnap.data().count;
  const totalPages = Math.ceil(total / limit) || 1;
  const offset = (page - 1) * limit;
  const snap = await query.offset(offset).limit(limit).get();
  const items = await hydrateWords(snap.docs.map(docToWord));

  return { items, total, page, limit, totalPages };
}

export async function getAllWords(language: string): Promise<Word[]> {
  const snap = await words.where("language", "==", language).get();
  return hydrateWords(snap.docs.map(docToWord));
}

/**
 * Every word id of a language, and nothing else. `addWord` does `delete data.id`
 * before `words.doc(word.id).set(data)`, so the id lives ONLY as the document name —
 * a zero-field projection (`__name__` only) is both the cheapest read and the
 * authoritative one. Mirrors the projections in `updateLanguageMeta` and
 * `getAllGrammarStatements`.
 *
 * Deliberately not `getAllWords` (full documents plus a `hydrateWords` fan-out into
 * `example_sentences`) and not `word_index` (a derived index that drifts — see
 * `scripts/sweep-orphaned-word-index.ts`).
 */
export async function getAllWordIds(language: string): Promise<string[]> {
  const snap = await words.where("language", "==", language).select().get();
  return snap.docs.map((d) => d.id);
}

export async function getFilteredWords(
  language: string,
  filters?: { topics?: string[]; levels?: string[]; groupIds?: string[] }
): Promise<Word[]> {
  // Firestore array-contains can only filter on one topic at a time,
  // so we fetch all words and filter client-side for multi-value filters
  const snap = await words.where("language", "==", language).get();
  let results = await hydrateWords(snap.docs.map(docToWord));

  const hasTopicFilter = filters?.topics && filters.topics.length > 0;
  const hasLevelFilter = filters?.levels && filters.levels.length > 0;
  const hasGroupFilter = filters?.groupIds && filters.groupIds.length > 0;

  // Group filter: resolve all selected groups and compute union of their wordIds
  let groupWordIdSet: Set<string> | null = null;
  if (hasGroupFilter) {
    const groupDocs = await Promise.all(filters!.groupIds!.map((id) => getWordGroup(id)));
    const union = new Set<string>();
    for (const g of groupDocs) {
      if (g) for (const wid of g.wordIds) union.add(wid);
    }
    groupWordIdSet = union;
  }

  if (hasTopicFilter || hasLevelFilter || hasGroupFilter) {
    results = results.filter((w) => {
      const matchesGroup = !groupWordIdSet || groupWordIdSet.has(w.id);
      const matchesLevel = !hasLevelFilter || (!!w.level && filters!.levels!.includes(w.level));
      const matchesContent = !hasTopicFilter || w.topics.some((t) => filters!.topics!.includes(t));
      return matchesGroup && matchesLevel && matchesContent;
    });
  }

  return results;
}

const wordFiltersCache = new Map<string, { data: { topics: Topic[]; levels: string[] }; ts: number }>();

export function invalidateWordFiltersCache(language: string): void {
  wordFiltersCache.delete(language);
}

export async function getWordFilters(language: string): Promise<{
  topics: Topic[];
  levels: string[];
}> {
  const cached = wordFiltersCache.get(language);
  if (cached && Date.now() - cached.ts < CACHE_TTL) {
    return cached.data;
  }

  const snap = await words.where("language", "==", language).get();
  const allWords = snap.docs.map(docToWord);
  const topics = [...new Set(allWords.flatMap((w) => w.topics))] as Topic[];
  const levels = [...new Set(allWords.map((w) => w.level).filter((l): l is string => !!l))].sort();
  const data = { topics, levels };
  wordFiltersCache.set(language, { data, ts: Date.now() });
  return data;
}

export async function getRawWord(wordId: string, language?: string): Promise<WordRaw | null> {
  const doc = await words.doc(wordId).get();
  return doc.exists && (!language || doc.data()?.language === language) ? docToWord(doc) : null;
}

export async function getWord(wordId: string): Promise<Word | null> {
  const raw = await getRawWord(wordId);
  if (!raw) return null;
  const [hydrated] = await hydrateWords([raw]);
  return hydrated;
}

/** Callers pass a quiz's whole question list, which repeats ids (retry re-queues) and can
 *  run into the hundreds — hence the dedupe and the chunking, mirroring
 *  `getExampleSentencesByIds` / `lookupWordsByTerms`. Result order is not meaningful;
 *  every caller maps by id. */
export async function getWordsByIds(wordIds: string[]): Promise<Word[]> {
  return hydrateWords(await getRawWordsByIds(wordIds));
}

async function getRawWordsByIds(wordIds: string[], language?: string): Promise<WordRaw[]> {
  const unique = [...new Set(wordIds)];
  if (unique.length === 0) return [];
  const CHUNK = 100;
  const chunks: string[][] = [];
  for (let i = 0; i < unique.length; i += CHUNK) chunks.push(unique.slice(i, i + CHUNK));
  const batches = await Promise.all(
    chunks.map((chunk) => db.getAll(...chunk.map((id) => words.doc(id))))
  );
  return batches.flat().filter((d) => d.exists && (!language || d.data()?.language === language)).map(docToWord);
}

/**
 * Quiz-only word hydration metadata. The timestamps live on word documents, while
 * group documents remain the source of truth for whether the word is currently in
 * A and/or B. Joining the two here prevents a stale timestamp from displaying after
 * the word leaves that category.
 */
export async function getWordsForQuizHydration(
  language: string,
  wordIds: string[]
): Promise<Array<{ word: Word; plainDefinition?: string; englishContent?: EnglishContent; groupAddedAt?: Partial<Record<GroupCategory, string>> }>> {
  const rawWords = await getRawWordsByIds(wordIds, language === "english" ? language : undefined);
  const [hydrated, groups] = await Promise.all([
    hydrateWords(rawWords),
    getWordGroups(language, true),
  ]);
  const rawById = new Map(rawWords.map((word) => [word.id, word]));
  const activeA = new Set(groups.filter((group) => group.category !== "B").flatMap((group) => group.wordIds));
  const activeB = new Set(groups.filter((group) => group.category === "B").flatMap((group) => group.wordIds));

  return hydrated.map((word) => {
    const raw = rawById.get(word.id);
    const groupAddedAt = liveWordGroupAddedAt(raw, {
      A: activeA.has(word.id),
      B: language === "chinese" ? hasChineseGroupB(raw?.inGroupB, activeB.has(word.id)) : activeB.has(word.id),
    });
    const englishContent = raw?.englishContentSource && readEnglishContent(raw.englishContentSource,
      new Map((word.examples ?? []).flatMap(example => example.id ? [[example.id, example.sentence] as const] : [])));
    if (englishContent && raw?.exampleIds) {
      const owned = new Set(raw.exampleIds);
      for (const example of word.examples ?? []) {
        if (example.id && !owned.has(example.id)) englishContent.unassignedExampleSentences.push(example.sentence);
      }
    }
    return {
      word,
      ...(englishContent ? { englishContent } : {}),
      ...(raw?.plainDefinition !== undefined ? { plainDefinition: raw.plainDefinition } : {}),
      ...(groupAddedAt ? { groupAddedAt } : {}),
    };
  });
}

export async function addWord(
  language: string,
  word: Word,
  opts?: { exampleIds?: string[]; appearsInIds?: string[]; registrationGroups?: WordRegistrationGroups },
): Promise<void> {
  const data: Record<string, unknown> = { ...normalizeWordRecord(word as unknown as Record<string, unknown>), language };
  delete data.id;

  if (opts?.exampleIds) {
    // New format: store IDs instead of embedded examples
    delete data.examples;
    data.exampleIds = opts.exampleIds;
    // Invariant: appearsInIds ⊇ exampleIds. Callers don't need to include
    // own exampleIds in opts.appearsInIds — the union is enforced here.
    const appearsSet = new Set<string>(opts.appearsInIds ?? []);
    for (const exId of opts.exampleIds) appearsSet.add(exId);
    data.appearsInIds = [...appearsSet];
  }

  const indexRef = wordIndex.doc(wordIndexDocId(language, word.term));
  const indexData = {
    language, term: word.term, id: word.id,
    level: word.level ?? "", transliteration: word.transliteration ?? "",
  };
  if (opts?.registrationGroups) {
    await db.runTransaction(async tx => {
      // Re-resolve inside the transaction: the latest A group may have changed
      // while the LLM was running, or an explicitly chosen group may be deleted.
      const groups = await tx.get(wordGroups.where("language", "==", language));
      const selected = resolveWordRegistrationGroups(language, groups.docs.map(docToWordGroup), opts.registrationGroups!);
      const existingIndex = await tx.get(indexRef);
      if (existingIndex.exists) {
        const entry = existingIndex.data()! as WordIndexEntry;
        const existingWord = await tx.get(words.doc(entry.id));
        if (wordEntryIsLive(entry, existingWord)) throw new DuplicateTermError(`Word '${word.term}' already exists in ${language}`);
      }
      const addedAt = new Date().toISOString();
      tx.set(words.doc(word.id), {
        ...data, addedToGroupAAt: addedAt,
        ...(selected.inGroupB ? chineseGroupBPatch("word", false, true)
          : selected.b.length ? { addedToGroupBAt: addedAt } : {}),
      });
      tx.set(indexRef, indexData);
      for (const group of [selected.a, ...selected.b]) {
        tx.update(wordGroups.doc(group.id), { wordIds: FieldValue.arrayUnion(word.id) });
      }
    });
  } else {
    // Non-registration maintenance callers retain the existing storage API.
    const batch = db.batch();
    batch.set(words.doc(word.id), data);
    batch.set(indexRef, indexData);
    await batch.commit();
  }

  await updateLanguageMeta(language);
  invalidateWordFiltersCache(language);
}

export async function updateWord(
  language: string,
  wordId: string,
  updates: Partial<Word>,
  opts?: { exampleIds?: string[]; appearsInIds?: string[] },
): Promise<Word | null> {
  const changed = await db.runTransaction(async tx => {
  const doc = await tx.get(words.doc(wordId));
  if (!doc.exists) return false;

  const oldData = doc.data()!;
  const isNewFormat = Array.isArray(oldData.exampleIds);
  const data: Record<string, unknown> = { ...updates };
  if (updates.definitions || opts?.exampleIds) {
    data.definitions = retainDefinitionExamples(
      normalizeWordDefinitions(updates.definitions ? updates : oldData),
      opts?.exampleIds ?? oldData.exampleIds ?? [],
    );
  }
  delete data.partOfSpeech;
  delete data.flag;
  delete data.flaggedOnly;
  delete data.flagWordIds;
  data.grammaticalCategory = FieldValue.delete();
  delete data.id;

  if (isNewFormat) {
    // New format: don't store embedded examples on the word doc
    delete data.examples;
    if (opts?.exampleIds) {
      data.exampleIds = opts.exampleIds;
      // Invariant: appearsInIds ⊇ exampleIds. When the caller explicitly
      // overwrites appearsInIds, union in exampleIds before writing. Otherwise
      // use arrayUnion so concurrent writers are not clobbered.
      if (opts.appearsInIds) {
        const appearsSet = new Set<string>(opts.appearsInIds);
        for (const exId of opts.exampleIds) appearsSet.add(exId);
        data.appearsInIds = [...appearsSet];
      } else if (opts.exampleIds.length > 0) {
        data.appearsInIds = FieldValue.arrayUnion(...opts.exampleIds);
      }
    } else if (opts?.appearsInIds) {
      // Preserve invariant even when only appearsInIds is being updated:
      // always include the word's own exampleIds. The read of oldData is
      // acceptable here because the caller is explicitly overwriting.
      const existingExampleIds = (oldData.exampleIds ?? []) as string[];
      const appearsSet = new Set<string>(opts.appearsInIds);
      for (const exId of existingExampleIds) appearsSet.add(exId);
      data.appearsInIds = [...appearsSet];
    }
  } else if (Array.isArray(updates.examples) && Array.isArray(oldData.examples)) {
    // Legacy format: preserve per-example segments when sentence text is unchanged
    const oldBySentence = new Map<string, unknown>();
    for (const oldEx of oldData.examples as { sentence: string; segments?: unknown }[]) {
      if (oldEx?.segments) oldBySentence.set(oldEx.sentence, oldEx.segments);
    }
    data.examples = (updates.examples as { sentence: string; segments?: unknown }[]).map((ex) => {
      if (ex.segments) return ex;
      const oldSegs = oldBySentence.get(ex.sentence);
      return oldSegs ? { ...ex, segments: oldSegs } : ex;
    });
  }

  if (updates.term && updates.term !== (oldData.term as string)) {
    const newDoc = await tx.get(wordIndex.doc(wordIndexDocId(language, updates.term)));
    if (newDoc.exists && newDoc.data()!.id !== wordId) {
      const d = newDoc.data()!;
      const entry: WordIndexEntry = { term: d.term, id: d.id, level: d.level, transliteration: d.transliteration ?? d.pinyin };
      const otherWord = await tx.get(words.doc(entry.id));
      if (wordEntryIsLive(entry, otherWord)) {
        throw new DuplicateTermError(`Word '${updates.term}' already exists in ${language}`);
      }
    }
  }

    tx.update(words.doc(wordId), data);
    if (updates.term || updates.level !== undefined || updates.transliteration !== undefined) {
      const oldTerm = oldData.term as string;
      const newTerm = updates.term ?? oldTerm;
      if (newTerm !== oldTerm) tx.delete(wordIndex.doc(wordIndexDocId(language, oldTerm)));
      tx.set(wordIndex.doc(wordIndexDocId(language, newTerm)), {
        language, term: newTerm, id: wordId,
        level: updates.level ?? oldData.level ?? '',
        transliteration: updates.transliteration ?? oldData.transliteration ?? '',
      });
    }
    return true;
  });
  if (!changed) return null;
  const updated = await words.doc(wordId).get();
  if (!updated.exists) return null;
  if (updates.topics || updates.level || updates.definitions) {
    await updateLanguageMeta(language); invalidateWordFiltersCache(language);
  }
  const [hydrated] = await hydrateWords([docToWord(updated)]);
  return hydrated;
}

export async function deleteWord(language: string, wordId: string): Promise<boolean> {
  const doc = await words.doc(wordId).get();
  if (!doc.exists) return false;
  const d = doc.data()!;
  const term = d.term as string;

  // Delete example sentences that are no longer referenced by any other word
  // OR by any grammar item. The cross-domain check is required: a vocab word
  // and a grammar item can share an `example_sentences` doc via the sha256
  // dedup index — deleting the word must not clobber the grammar-owned copy.
  const exampleIds = (d.exampleIds ?? []) as string[];
  if (exampleIds.length > 0) {
    const toDelete: string[] = [];
    for (const exId of exampleIds) {
      const referenced = await isExampleReferencedByAny(language, exId, { exceptWordId: wordId });
      if (!referenced) toDelete.push(exId);
    }
    if (toDelete.length > 0) {
      await deleteExampleSentences(toDelete);
    }
  }

  // Clear this word's ID from segments in every example sentence it appears
  // in. This is independent of whether the word had its own `exampleIds` —
  // a word can be segment-referenced without owning any examples.
  const appearsIn = (d.appearsInIds ?? []) as string[];
  if (appearsIn.length > 0) {
    const exDocs = await getExampleSentencesByIds(appearsIn);
    for (const es of exDocs) {
      if (!es.segments) continue;
      let changed = false;
      for (const seg of es.segments) {
        if (seg.id === wordId) {
          delete seg.id;
          changed = true;
        }
      }
      if (changed) {
        await updateExampleSentence(es.id, { segments: es.segments });
      }
    }
  }

  // Everything keyed by this word commits in one batch: the word doc, its
  // word_index entry (a crash between the two is exactly the ghost-entry mode
  // sweep-orphaned-word-index.ts repairs), the progress docs (deletes
  // of missing docs are no-ops, so no existence pre-reads), and its membership
  // in every group — member counts render from wordIds.length, so a dangling
  // id inflates them forever. No language filter on the query: word ids carry
  // a per-language prefix, so a cross-language false positive is impossible.
  const memberGroups = await wordGroups.where("wordIds", "array-contains", wordId).get();

  // Defensive chunking (realistically ops ≈ 4 + a handful of groups): overflow
  // group updates commit first, and the four deletes always share the FINAL
  // batch so the word-doc/word-index pair can never be split.
  const MAX_BATCH = 400;
  const overflow = Math.max(0, memberGroups.docs.length - (MAX_BATCH - 4));
  for (let i = 0; i < overflow; i += MAX_BATCH) {
    const batch = db.batch();
    for (const g of memberGroups.docs.slice(i, Math.min(overflow, i + MAX_BATCH))) {
      batch.update(g.ref, { wordIds: FieldValue.arrayRemove(wordId) });
    }
    await batch.commit();
  }
  const final = db.batch();
  for (const g of memberGroups.docs.slice(overflow)) {
    final.update(g.ref, { wordIds: FieldValue.arrayRemove(wordId) });
  }
  final.delete(words.doc(wordId));
  final.delete(wordIndex.doc(wordIndexDocId(language, term)));
  final.delete(progress.doc(`${language}_${wordId}`));
  await final.commit();

  await updateLanguageMeta(language);
  invalidateWordFiltersCache(language);
  return true;
}

export async function wordIdExists(wordId: string): Promise<boolean> {
  const doc = await words.doc(wordId).get();
  return doc.exists;
}

function parseExample(ex: any): Example {
  return {
    sentence: ex.sentence,
    translation: ex.translation,
    segments: ex.segments?.map((seg: any) => ({
      text: seg.text,
      transliteration: seg.transliteration ?? seg.pinyin,
      ...(seg.id ? { id: seg.id } : {}),
    })),
  };
}

function docToWord(doc: FirebaseFirestore.DocumentSnapshot): WordRaw {
  const d = doc.data()!;
  const isNewFormat = Array.isArray(d.exampleIds);
  return {
    id: doc.id,
    term: d.term,
    transliteration: d.transliteration,
    definitions: d.language === "english" && d.englishDefinition !== undefined
      ? [{ text: typeof d.englishDefinition === "string" ? { en: d.englishDefinition } : d.englishDefinition }]
      : retainDefinitionExamples(normalizeWordDefinitions(d), isNewFormat ? d.exampleIds : []),
    ...(d.language === "english" ? { englishContentSource: {
      englishDefinition: d.englishDefinition, englishSenses: d.englishSenses,
      englishUnassignedExampleIds: d.englishUnassignedExampleIds,
      exampleIds: d.exampleIds, examples: d.examples, definitions: d.definitions, definition: d.definition,
    } } : {}),
    ...(d.language === "english" && typeof d.englishDefinition === "string" ? { plainDefinition: d.englishDefinition } : {}),
    // Old format: parse embedded examples; New format: empty (filled by hydration)
    examples: isNewFormat ? [] : (d.examples ?? []).map(parseExample),
    topics: d.topics ?? [],
    level: d.level,
    notes: d.notes,
    ...(d.hanjaReadings ? { hanjaReadings: d.hanjaReadings } : {}),
    ...(typeof d.addedToGroupAAt === "string" ? { addedToGroupAAt: d.addedToGroupAAt } : {}),
    ...(typeof d.addedToGroupBAt === "string" ? { addedToGroupBAt: d.addedToGroupBAt } : {}),
    ...(typeof d.inGroupB === "boolean" ? { inGroupB: d.inGroupB } : {}),
    // New format fields
    ...(isNewFormat ? { exampleIds: d.exampleIds, appearsInIds: d.appearsInIds ?? [] } : {}),
  };
}

// ========== ID Maps ==========

export async function getNextWordId(language: string): Promise<string> {
  const isoMap: Record<string, string> = {
    chinese: "zh", english: "en", french: "fr", german: "de",
    italian: "it", japanese: "ja", korean: "ko", portuguese: "pt",
    russian: "ru", spanish: "es",
  };

  const docRef = idMaps.doc(language);
  const prefix = isoMap[language.toLowerCase()] ?? language.slice(0, 2).toLowerCase();

  // Atomic read-modify-write. The smart-add queue runs up to CONCURRENCY adds
  // in parallel; a plain get()-then-increment() lets two callers read the same
  // next_id and be handed the SAME word ID. The duplicate then clobbers the
  // other word's doc on .set(), leaving an orphaned word_index entry that
  // makes a non-existent word look "green"/existing. The transaction
  // serializes the increment so every caller gets a distinct ID.
  const nextId = await db.runTransaction<number>(async (tx) => {
    const doc = await tx.get(docRef);
    if (doc.exists) {
      const current = doc.data()!.next_id as number;
      tx.update(docRef, { next_id: FieldValue.increment(1) });
      return current;
    }
    tx.set(docRef, { next_id: 2 });
    return 1;
  });

  return `${prefix}-${String(nextId).padStart(6, "0")}`;
}

const ISO_MAP: Record<string, string> = {
  chinese: "zh", english: "en", french: "fr", german: "de",
  italian: "it", japanese: "ja", korean: "ko", portuguese: "pt",
  russian: "ru", spanish: "es",
};

export async function getNextExampleId(language: string): Promise<string> {
  const docRef = idMaps.doc(`example_sentences_${language}`);
  const prefix = `exs-${ISO_MAP[language.toLowerCase()] ?? language.slice(0, 2).toLowerCase()}`;

  // Atomic read-modify-write — see getNextWordId. Concurrent example creation
  // (e.g. several queued smart-adds each creating sentences) must not be handed
  // duplicate example IDs.
  const nextId = await db.runTransaction<number>(async (tx) => {
    const doc = await tx.get(docRef);
    if (doc.exists) {
      const current = doc.data()!.next_id as number;
      tx.update(docRef, { next_id: FieldValue.increment(1) });
      return current;
    }
    tx.set(docRef, { next_id: 2 });
    return 1;
  });

  return `${prefix}-${String(nextId).padStart(6, "0")}`;
}

// ========== Example Sentences ==========

function exampleSentenceIndexId(language: string, sentence: string): string {
  const hash = createHash("sha256").update(sentence).digest("hex").slice(0, 16);
  return `${language}_${hash}`;
}

export async function addExampleSentence(es: ExampleSentence): Promise<void> {
  const data: Record<string, unknown> = { ...es };
  delete data.id;
  // Doc + dedup index commit atomically (mirrors addGrammar's batch). If the
  // index write were lost, findExampleByText would never see this sentence
  // again and the next add of the same text would mint a second doc — a dedup
  // break no validator can detect, since both docs stay legitimately referenced.
  const indexId = exampleSentenceIndexId(es.language, es.sentence);
  const batch = db.batch();
  batch.set(exampleSentences.doc(es.id), data);
  batch.set(exampleSentenceIndex.doc(indexId), { exampleId: es.id });
  await batch.commit();
}

export async function getExampleSentencesByIds(ids: string[]): Promise<ExampleSentence[]> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return [];
  const CHUNK = 100;
  // Chunks run in parallel: a quiz now hydrates its whole question set at once, and an
  // awaited loop made latency grow linearly with the number of example sentences.
  const chunks: string[][] = [];
  for (let i = 0; i < unique.length; i += CHUNK) chunks.push(unique.slice(i, i + CHUNK));
  const batches = await Promise.all(
    chunks.map((chunk) => db.getAll(...chunk.map((id) => exampleSentences.doc(id))))
  );
  const results: ExampleSentence[] = [];
  for (const docs of batches) {
    for (const doc of docs) {
      if (doc.exists) {
        const d = doc.data()!;
        results.push({
          id: doc.id,
          sentence: d.sentence,
          translation: d.translation,
          segments: d.segments?.map((seg: any) => ({
            text: seg.text,
            transliteration: seg.transliteration ?? seg.pinyin,
            ...(seg.id ? { id: seg.id } : {}),
          })),
          language: d.language,
        });
      }
    }
  }
  return results;
}

export async function findExampleByText(language: string, sentence: string): Promise<ExampleSentence | null> {
  const indexId = exampleSentenceIndexId(language, sentence);
  const indexDoc = await exampleSentenceIndex.doc(indexId).get();
  if (!indexDoc.exists) return null;
  const exId = indexDoc.data()!.exampleId as string;
  const doc = await exampleSentences.doc(exId).get();
  if (!doc.exists) return null;
  const d = doc.data()!;
  return {
    id: doc.id,
    sentence: d.sentence,
    translation: d.translation,
    segments: d.segments,
    language: d.language,
  };
}

export async function updateExampleSentence(id: string, updates: Partial<ExampleSentence>): Promise<void> {
  const data: Record<string, unknown> = { ...updates };
  delete data.id;

  // If the sentence text is changing, the dedup index (keyed by sha(sentence))
  // must be rekeyed. Detect by reading the existing doc's sentence + language
  // and compare. If the new text collides with a different example in the
  // language, the caller is attempting to "rename into" an already-dedup'd
  // slot — refuse so the two examples aren't silently conflated.
  if (typeof updates.sentence === "string") {
    const existing = await exampleSentences.doc(id).get();
    if (!existing.exists) {
      throw new Error(`Example sentence ${id} not found`);
    }
    const oldData = existing.data()!;
    const oldSentence = oldData.sentence as string;
    const language = oldData.language as string;
    if (oldSentence !== updates.sentence) {
      const newIndexId = exampleSentenceIndexId(language, updates.sentence);
      const newIndexDoc = await exampleSentenceIndex.doc(newIndexId).get();
      if (newIndexDoc.exists) {
        const existingId = newIndexDoc.data()!.exampleId as string;
        if (existingId !== id) {
          throw new Error(
            `Cannot rename example ${id} to "${updates.sentence}": another example (${existingId}) already uses that text`,
          );
        }
      }
      const oldIndexId = exampleSentenceIndexId(language, oldSentence);
      const batch = db.batch();
      batch.delete(exampleSentenceIndex.doc(oldIndexId));
      batch.set(exampleSentenceIndex.doc(newIndexId), { exampleId: id });
      batch.update(exampleSentences.doc(id), data);
      await batch.commit();
      return;
    }
  }

  await exampleSentences.doc(id).update(data);
}

export async function deleteExampleSentences(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  // Fetch docs to get sentence text for index cleanup AND segment refs for
  // cleaning up dangling `appearsInIds` pointers on other words.
  const docs = await db.getAll(...ids.map((id) => exampleSentences.doc(id)));

  // Collect the wordId -> set<exampleId> cleanup map for appearsInIds.
  const cleanupMap = new Map<string, Set<string>>();
  // Collect the grammarId -> set<exampleId> cleanup map for appearsInGrammarIds.
  // (Read from each example's own `appearsInGrammarIds`, the reverse-link list.)
  const grammarCleanupMap = new Map<string, Set<string>>();
  for (const doc of docs) {
    if (!doc.exists) continue;
    const d = doc.data()!;
    const segs = (d.segments ?? []) as { id?: string }[];
    for (const seg of segs) {
      if (!seg.id) continue;
      if (!cleanupMap.has(seg.id)) cleanupMap.set(seg.id, new Set());
      cleanupMap.get(seg.id)!.add(doc.id);
    }
    const grammarIds = (d.appearsInGrammarIds ?? []) as string[];
    for (const gId of grammarIds) {
      if (!grammarCleanupMap.has(gId)) grammarCleanupMap.set(gId, new Set());
      grammarCleanupMap.get(gId)!.add(doc.id);
    }
  }

  // Remove the about-to-be-deleted example IDs from each referenced word's
  // appearsInIds. `arrayRemove` is atomic and idempotent, so we just try the
  // update and swallow NOT_FOUND errors for words that were concurrently
  // deleted (e.g., the owner being removed in the surrounding deleteWord).
  for (const [wId, exIds] of cleanupMap) {
    try {
      await words.doc(wId).update({ appearsInIds: FieldValue.arrayRemove(...exIds) });
    } catch (e: unknown) {
      const code = (e as { code?: number | string }).code;
      if (code !== 5 && code !== "not-found") throw e;
    }
  }

  // Mirror the cleanup for grammar items: strip the about-to-be-deleted
  // example IDs from each referenced grammar's exampleIds.
  for (const [gId, exIds] of grammarCleanupMap) {
    try {
      await grammarItems.doc(gId).update({ exampleIds: FieldValue.arrayRemove(...exIds) });
    } catch (e: unknown) {
      const code = (e as { code?: number | string }).code;
      if (code !== 5 && code !== "not-found") throw e;
    }
  }

  // Batch delete the example sentence docs and their dedup index entries.
  const BATCH_LIMIT = 500;
  let batch = db.batch();
  let count = 0;
  for (const doc of docs) {
    if (!doc.exists) continue;
    const d = doc.data()!;
    batch.delete(doc.ref);
    const indexId = exampleSentenceIndexId(d.language, d.sentence);
    batch.delete(exampleSentenceIndex.doc(indexId));
    count += 2;
    if (count >= BATCH_LIMIT) {
      await batch.commit();
      batch = db.batch();
      count = 0;
    }
  }
  if (count > 0) await batch.commit();
}

export async function getAllExampleSentencesForLanguage(language: string): Promise<ExampleSentence[]> {
  const snap = await exampleSentences.where("language", "==", language).get();
  return snap.docs.map((doc) => {
    const d = doc.data();
    return {
      id: doc.id,
      sentence: d.sentence,
      translation: d.translation,
      segments: d.segments,
      language: d.language,
    };
  });
}

/**
 * Reverse-link: find existing example sentences where a word appears as a segment,
 * set the segment's word ID, then set `appearsInIds` to the full invariant union
 * of (segment matches) ∪ (existing appearsInIds) ∪ (word's own exampleIds).
 */
export async function linkWordToExistingExamples(language: string, wordId: string, term: string): Promise<string[]> {
  const allEx = await getAllExampleSentencesForLanguage(language);
  const matches = allEx.filter(example => example.segments?.some(segment => segment.text === term && !segment.id));
  const linked: string[] = [];
  for (let i = 0; i < matches.length; i += 20) {
    const result = await Promise.all(matches.slice(i, i + 20).map(example => db.runTransaction(async tx => {
      const ref = exampleSentences.doc(example.id);
      const wordRef = words.doc(wordId);
      const [wordDoc, exampleDoc] = await Promise.all([tx.get(wordRef), tx.get(ref)]);
      const word = wordDoc.data();
      const data = exampleDoc.data() as ExampleSentence | undefined;
      if (word?.language !== language || word.term !== term || data?.language !== language ||
          !data.segments?.some(segment => segment.text === term && !segment.id)) return undefined;
      tx.update(ref, { segments: data.segments.map(segment => segment.text === term && !segment.id ? { ...segment, id: wordId } : segment) });
      tx.update(wordRef, { appearsInIds: FieldValue.arrayUnion(example.id) });
      return example.id;
    })));
    linked.push(...result.filter((id): id is string => !!id));
  }
  return linked;
}

/**
 * Reconcile `appearsInIds` on words referenced by an example sentence's segments
 * when that example sentence's segments array changes.
 *
 * - Words dropped from references: `appearsInIds` loses the example ID, unless
 *   the example is still in the word's own `exampleIds` (invariant keeps it).
 * - Words newly referenced: `appearsInIds` gains the example ID.
 */
export async function reconcileExampleSegmentRefs(
  exampleId: string,
  oldSegments: { id?: string }[] | undefined,
  newSegments: { id?: string }[] | undefined,
): Promise<void> {
  const oldIds = new Set<string>();
  for (const seg of oldSegments ?? []) if (seg.id) oldIds.add(seg.id);
  const newIds = new Set<string>();
  for (const seg of newSegments ?? []) if (seg.id) newIds.add(seg.id);

  // Words dropped from references. The decision to arrayRemove depends on a
  // read of `exampleIds` — run it in a per-word transaction so a concurrent
  // write that adds this example to the word's own exampleIds cannot sneak
  // in between the read and the remove.
  for (const wId of oldIds) {
    if (newIds.has(wId)) continue;
    await db.runTransaction(async (tx) => {
      const doc = await tx.get(words.doc(wId));
      if (!doc.exists) return;
      const d = doc.data()!;
      const ownExampleIds = (d.exampleIds ?? []) as string[];
      if (ownExampleIds.includes(exampleId)) return; // invariant keeps it
      tx.update(words.doc(wId), { appearsInIds: FieldValue.arrayRemove(exampleId) });
    });
  }

  // Words newly referenced — arrayUnion is atomic and idempotent, so no
  // read is needed. Swallow NOT_FOUND for concurrently-deleted words.
  for (const wId of newIds) {
    if (oldIds.has(wId)) continue;
    try {
      await words.doc(wId).update({ appearsInIds: FieldValue.arrayUnion(exampleId) });
    } catch (e: unknown) {
      const code = (e as { code?: number | string }).code;
      if (code !== 5 && code !== "not-found") throw e;
    }
  }
}

/**
 * Delete a word if, and only if, it has no remaining references anywhere
 * (no own example IDs AND no segment references across other examples).
 *
 * Relies on the word↔example invariant: `appearsInIds ⊇ exampleIds`, so
 * `appearsInIds.length === 0 && exampleIds.length === 0` is a reliable
 * "fully orphaned" check. Uses a transactional read so a concurrent write
 * that re-links the word cannot race with the delete decision.
 */
export async function deleteWordIfOrphaned(
  language: string,
  wordId: string,
): Promise<boolean> {
  const shouldDelete = await db.runTransaction<boolean>(async (tx) => {
    const doc = await tx.get(words.doc(wordId));
    if (!doc.exists) return false;
    const d = doc.data()!;
    const exampleIds = (d.exampleIds ?? []) as string[];
    const appearsInIds = (d.appearsInIds ?? []) as string[];
    return exampleIds.length === 0 && appearsInIds.length === 0;
  });
  if (!shouldDelete) return false;
  await deleteWord(language, wordId);
  return true;
}

/**
 * Remove one or more example IDs from a word's `appearsInIds`. `updateWord`
 * only `arrayUnion`s into `appearsInIds`, so callers that shrink
 * `exampleIds` must also strip the same ids from `appearsInIds` when the
 * word is no longer referenced via those examples (neither as own-example
 * nor as a segment). Atomic and idempotent.
 */
export async function removeFromAppearsInIds(
  wordId: string,
  exIds: string[],
): Promise<void> {
  if (exIds.length === 0) return;
  try {
    await words.doc(wordId).update({
      appearsInIds: FieldValue.arrayRemove(...exIds),
    });
  } catch (e: unknown) {
    const code = (e as { code?: number | string }).code;
    if (code !== 5 && code !== "not-found") throw e;
  }
}

/**
 * Return true if any word other than `exceptWordId` still references
 * `exampleId` in its `appearsInIds`. Since the invariant guarantees
 * `appearsInIds ⊇ exampleIds`, querying `appearsInIds` alone catches
 * both owned references and segment references.
 *
 * NOTE: This only checks vocab-side references. For full cross-domain
 * orphan checks (vocab + grammar), prefer `isExampleReferencedByAny`.
 */
export async function isExampleReferencedByOtherWord(
  language: string,
  exampleId: string,
  exceptWordId: string,
): Promise<boolean> {
  const snap = await words
    .where("language", "==", language)
    .where("appearsInIds", "array-contains", exampleId)
    .get();
  return snap.docs.some((d) => d.id !== exceptWordId);
}

/**
 * Return true if `exampleId` is still referenced by any word or any grammar
 * item in `language`, excluding the caller-specified word/grammar IDs.
 *
 * Used by delete-cascade paths in both vocab and grammar to decide whether an
 * example sentence should be orphan-deleted. Combines the vocab `appearsInIds`
 * check with a grammar `exampleIds` check so vocab deletes don't clobber
 * grammar-owned examples, and grammar deletes don't clobber vocab-owned ones.
 */
export async function isExampleReferencedByAny(
  language: string,
  exampleId: string,
  opts: { exceptWordId?: string; exceptGrammarId?: string } = {},
): Promise<boolean> {
  const [wordSnap, grammarSnap] = await Promise.all([
    words
      .where("language", "==", language)
      .where("appearsInIds", "array-contains", exampleId)
      .get(),
    grammarItems
      .where("language", "==", language)
      .where("exampleIds", "array-contains", exampleId)
      .get(),
  ]);
  const wordRef = wordSnap.docs.some((d) => d.id !== opts.exceptWordId);
  const grammarRef = grammarSnap.docs.some((d) => d.id !== opts.exceptGrammarId);
  return wordRef || grammarRef;
}

/**
 * Unlink a word from a specific example sentence (by sentence text).
 *
 * After removing the segment link and adjusting `appearsInIds`, the word is
 * deleted only if it is fully orphaned (no remaining `exampleIds` and no
 * remaining `appearsInIds`). A word that is still segment-referenced from
 * another example stays alive.
 */
export async function unlinkWordFromExampleSentence(
  language: string,
  wordId: string,
  sentence: string,
): Promise<{ action: "deleted" | "preserved" | "noop"; word?: Word }> {
  const es = await findExampleByText(language, sentence);
  if (!es) return { action: "noop" };

  // Transactionally clear the segment link on this example and, unless the
  // example is one of the word's own examples, remove it from appearsInIds.
  // The delete decision happens afterward via deleteWordIfOrphaned so the
  // cascading multi-doc delete doesn't run inside a transaction.
  type TxResult = { kind: "noop" } | { kind: "applied" };

  const txResult = await db.runTransaction<TxResult>(async (tx) => {
    const wordDoc = await tx.get(words.doc(wordId));
    if (!wordDoc.exists) return { kind: "noop" };
    const wData = wordDoc.data()!;
    const ownExampleIds = (wData.exampleIds ?? []) as string[];

    const exDoc = await tx.get(exampleSentences.doc(es.id));
    if (!exDoc.exists) return { kind: "noop" };
    const exData = exDoc.data()!;
    const segs = (exData.segments ?? []) as Record<string, unknown>[];
    let changed = false;
    const newSegs = segs.map((seg) => {
      if (seg.id === wordId) {
        changed = true;
        const { id: _id, ...rest } = seg;
        return rest;
      }
      return seg;
    });
    if (changed) {
      tx.update(exampleSentences.doc(es.id), { segments: newSegs });
    }
    if (!ownExampleIds.includes(es.id)) {
      tx.update(words.doc(wordId), { appearsInIds: FieldValue.arrayRemove(es.id) });
    }
    return { kind: "applied" };
  });

  if (txResult.kind === "noop") return { action: "noop" };

  const deleted = await deleteWordIfOrphaned(language, wordId);
  if (deleted) return { action: "deleted" };

  // Return rehydrated word
  const updated = await words.doc(wordId).get();
  if (!updated.exists) return { action: "deleted" };
  const raw = docToWord(updated);
  const [hydrated] = await hydrateWords([raw]);
  return { action: "preserved", word: hydrated };
}

/**
 * Return the canonical pinyin for a word to use as segment transliteration.
 *
 * Monophonic words (all definitions share one distinct pinyin, or none have a
 * pinyins array) get a deterministic value. Polyphonic words (e.g. 得: de /
 * děi / dé) return undefined so the caller keeps the LLM-generated contextual
 * value rather than overriding with the wrong reading.
 */
export function getCanonicalSegmentPinyin(word: Word): string | undefined {
  const allPinyins = new Set<string>();
  for (const def of word.definitions ?? []) {
    for (const py of def.pinyins ?? []) {
      const p = py.trim();
      if (p) allPinyins.add(p);
    }
  }
  if (allPinyins.size === 1) return [...allPinyins][0];
  if (allPinyins.size === 0) return word.transliteration;
  return undefined;
}

/**
 * Reconcile incoming segments against the previous persisted segments of an
 * example sentence so that:
 *   1. A missing `id` is preserved as an explicit deactivation from the
 *      segment editor. The caller owns activation state.
 *   2. For every segment that arrives with an `id`, overwrite its
 *      `transliteration` with the canonical value from the word DB so pinyin
 *      always tracks the word (monophonic words only; polyphonic words keep
 *      their LLM-generated contextual value).
 *
 * If an id refers to a word that no longer exists, the id is cleared so we do
 * not carry a broken reference forward.
 *
 * Mutates `newSegments` in place.
 */
export async function reconcileIncomingSegments(
  _oldSegments: { text: string; transliteration?: string; id?: string }[] | undefined,
  newSegments: { text: string; transliteration?: string; id?: string }[],
): Promise<void> {
  // Source transliteration from the word DB for every segment with an id.
  const idSet = new Set<string>();
  for (const seg of newSegments) if (seg.id) idSet.add(seg.id);
  if (idSet.size === 0) return;

  const wordDocs = await getWordsByIds([...idSet]);
  const idToWord = new Map(wordDocs.map((w) => [w.id, w]));
  for (const seg of newSegments) {
    if (!seg.id) continue;
    const w = idToWord.get(seg.id);
    if (!w) {
      // Dangling id — the referenced word no longer exists. Drop the id
      // so we don't carry a broken reference forward.
      delete seg.id;
      continue;
    }
    const py = getCanonicalSegmentPinyin(w);
    if (py) seg.transliteration = py;
  }
}

/** Collect wordIds present in `oldSegments` but absent from `newSegments`. */
export function droppedSegmentWordIds(
  oldSegments: { id?: string }[] | undefined,
  newSegments: { id?: string }[] | undefined,
): string[] {
  const oldIds = new Set<string>();
  for (const seg of oldSegments ?? []) if (seg.id) oldIds.add(seg.id);
  const newIds = new Set<string>();
  for (const seg of newSegments ?? []) if (seg.id) newIds.add(seg.id);
  const dropped: string[] = [];
  for (const id of oldIds) if (!newIds.has(id)) dropped.push(id);
  return dropped;
}

/**
 * For a given example sentence, look up all segment texts in word_index
 * and set segment.id. Also update appearsInIds on matched words.
 */
export async function updateSegmentWordLinks(exampleId: string, language: string): Promise<void> {
  const doc = await exampleSentences.doc(exampleId).get();
  if (!doc.exists) return;
  const es = doc.data()!;
  if (!Array.isArray(es.segments) || es.segments.length === 0) return;

  const segTexts = [...new Set(es.segments.map((s: any) => s.text as string).filter((t: string) => t.trim()))];
  const matches = await lookupWordsByTerms(language, segTexts);
  const termToEntry = new Map(matches.map((m) => [m.term, m]));

  let changed = false;
  const newlyLinkedIds: string[] = [];
  for (const seg of es.segments) {
    const entry = termToEntry.get(seg.text);
    if (entry && !seg.id) {
      seg.id = entry.id;
      newlyLinkedIds.push(entry.id);
      changed = true;
    }
  }
  if (changed) {
    // Apply canonical pinyin for newly linked segments (monophonic words only).
    const wordDocs = await getWordsByIds([...new Set(newlyLinkedIds)]);
    const idToWord = new Map(wordDocs.map((w) => [w.id, w]));
    for (const seg of es.segments) {
      if (!seg.id) continue;
      const w = idToWord.get(seg.id);
      if (!w) continue;
      const py = getCanonicalSegmentPinyin(w);
      if (py) seg.transliteration = py;
    }
    await exampleSentences.doc(exampleId).update({ segments: es.segments });
  }

  // Update appearsInIds on matched words. `arrayUnion` is atomic and
  // idempotent; swallow NOT_FOUND for concurrently-deleted words.
  for (const [, entry] of termToEntry) {
    const wId = entry.id;
    try {
      await words.doc(wId).update({ appearsInIds: FieldValue.arrayUnion(exampleId) });
    } catch (e: unknown) {
      const code = (e as { code?: number | string }).code;
      if (code !== 5 && code !== "not-found") throw e;
    }
  }
}

/** Hydrate WordRaw[] by fetching example sentences and filling the `examples` field. */
async function hydrateWords(rawWords: WordRaw[]): Promise<Word[]> {
  // Collect all example IDs needed
  const allIds = new Set<string>();
  for (const w of rawWords) {
    if (w.exampleIds) w.exampleIds.forEach((id) => allIds.add(id));
    if (w.appearsInIds) w.appearsInIds.forEach((id) => allIds.add(id));
  }

  if (allIds.size === 0) {
    // All words are either old-format (already have examples) or have no examples
    return rawWords.map(({ exampleIds, appearsInIds, addedToGroupAAt, addedToGroupBAt, inGroupB, plainDefinition, englishContentSource, ...word }) => word);
  }

  const exSentences = await getExampleSentencesByIds([...allIds]);
  const exMap = new Map(exSentences.map((es) => [es.id, es]));

  return rawWords.map(({ exampleIds, appearsInIds, addedToGroupAAt, addedToGroupBAt, inGroupB, plainDefinition, englishContentSource, ...word }) => {
    if (!exampleIds) return word; // Old format — examples already populated

    const ownExamples: Example[] = [];
    for (const id of exampleIds) {
      const es = exMap.get(id);
      if (es) ownExamples.push({ id: es.id, sentence: es.sentence, translation: es.translation, segments: es.segments });
    }
    const appearsExamples: Example[] = [];
    for (const id of appearsInIds ?? []) {
      if (exampleIds.includes(id)) continue; // Already in own examples
      const es = exMap.get(id);
      if (es) appearsExamples.push({ id: es.id, sentence: es.sentence, translation: es.translation, segments: es.segments });
    }

    return { ...word, examples: [...ownExamples, ...appearsExamples] };
  });
}

// ========== Word Index ==========

// Return true iff the word_index entry still has a backing word doc whose term
// matches. Guards against orphaned entries (word doc missing) and mislinked
// entries (the referenced word doc now holds a different term — e.g. after a
// duplicate-ID collision). Such entries must not be reported as "existing", or
// callers like check-terms (chip "✓ exists" state) and segment linking would
// treat a ghost word as real.
function wordEntryIsLive(
  entry: WordIndexEntry,
  wordDoc: FirebaseFirestore.DocumentSnapshot,
): boolean {
  if (!wordDoc.exists) return false;
  const data = wordDoc.data()!;
  return data.language === "english" && data.englishRevision
    ? data.term.trim() === entry.term
    : data.term === entry.term;
}

export async function lookupWordByTerm(language: string, term: string): Promise<WordIndexEntry | null> {
  const docId = wordIndexDocId(language, term);
  const doc = await wordIndex.doc(docId).get();
  if (!doc.exists) return null;
  const d = doc.data()!;
  const entry: WordIndexEntry = { term: d.term, id: d.id, level: d.level, transliteration: d.transliteration ?? d.pinyin };
  const wordDoc = await words.doc(entry.id).get();
  if (!wordEntryIsLive(entry, wordDoc)) return null;
  return entry;
}

export async function lookupWordsByTerms(language: string, terms: string[],
  onMatch?: (entry: WordIndexEntry, doc: FirebaseFirestore.DocumentSnapshot) => void): Promise<WordIndexEntry[]> {
  const candidates: WordIndexEntry[] = [];
  const CHUNK_SIZE = 100;

  // Callers hand this whatever the segmenter produced — LLM segment texts, import
  // rows, chip splits — and a token with neither a letter nor a digit can never be
  // a word. Skipping it here rather than at each call site means every caller
  // (smart-add segment linking, the word PUT, check-terms, grammar, the import
  // analysis) gets the same guard. A skipped term simply yields no match, which is
  // the shape every caller already handles. The single-term lookup below is NOT
  // filtered: a false "not found" there would wave through a duplicate word.
  const lookupable = terms.filter(isLookupableTerm);

  for (let i = 0; i < lookupable.length; i += CHUNK_SIZE) {
    const chunk = lookupable.slice(i, i + CHUNK_SIZE);
    const refs = chunk.map((t) => wordIndex.doc(wordIndexDocId(language, t)));
    const docs = await db.getAll(...refs);
    for (const doc of docs) {
      if (doc.exists) {
        const d = doc.data()!;
        candidates.push({ term: d.term, id: d.id, level: d.level, transliteration: d.transliteration ?? d.pinyin });
      }
    }
  }

  if (candidates.length === 0) return [];

  // Verify each candidate's backing word doc (see wordEntryIsLive). Batch by
  // unique id so multiple index entries pointing at the same (clobbered) word
  // are resolved with a single read each.
  const uniqueIds = [...new Set(candidates.map((c) => c.id))];
  const liveById = new Map<string, FirebaseFirestore.DocumentSnapshot>();
  for (let i = 0; i < uniqueIds.length; i += CHUNK_SIZE) {
    const chunk = uniqueIds.slice(i, i + CHUNK_SIZE);
    const wordDocs = await db.getAll(...chunk.map((id) => words.doc(id)));
    for (const wd of wordDocs) liveById.set(wd.id, wd);
  }

  return candidates.filter((c) => {
    const wd = liveById.get(c.id);
    if (!wd || !wordEntryIsLive(c, wd)) return false;
    onMatch?.(c, wd);
    return true;
  });
}

// ========== Progress ==========

export async function getProgressForLanguage(language: string): Promise<ProgressFile> {
  const snap = await progress.where("language", "==", language).get();
  const wordsMap: Record<string, WordProgress> = {};
  snap.docs.forEach((doc) => {
    const d = doc.data();
    wordsMap[d.wordId] = {
      timesSeen: d.timesSeen,
      timesCorrect: d.timesCorrect,
      correctRate: d.correctRate,
      lastReviewed: d.lastReviewed,
      streak: d.streak,
    };
  });
  return { language, words: wordsMap };
}

export async function getWordProgress(language: string, wordId: string): Promise<WordProgress> {
  const docId = `${language}_${wordId}`;
  const doc = await progress.doc(docId).get();
  if (!doc.exists) {
    return { timesSeen: 0, timesCorrect: 0, correctRate: 0, lastReviewed: "", streak: 0 };
  }
  const d = doc.data()!;
  return {
    timesSeen: d.timesSeen,
    timesCorrect: d.timesCorrect,
    correctRate: d.correctRate,
    lastReviewed: d.lastReviewed,
    streak: d.streak,
  };
}

export async function updateWordProgress(
  language: string,
  wordId: string,
  wp: WordProgress
): Promise<void> {
  if (language === "english") return;
  const docId = `${language}_${wordId}`;
  await progress.doc(docId).set({
    language,
    wordId,
    ...wp,
  });
}

export async function deleteProgressForLanguage(language: string): Promise<void> {
  const snap = await progress.where("language", "==", language).get();
  const batch = db.batch();
  snap.docs.forEach((doc) => batch.delete(doc.ref));
  await batch.commit();
}

// ========== Quiz Sessions (keyed by language — one session per language) ==========

export async function getQuizSession(sessionId: string): Promise<QuizSession | null> {
  const doc = await quizSessions.doc(sessionId).get();
  if (!doc.exists) return null;
  return normalizeQuizSitting(docToSession(doc));
}

export async function getQuizSessionByLanguage(language: string): Promise<QuizSession | null> {
  const doc = await quizSessions.doc(language).get();
  if (!doc.exists) return null;
  return normalizeQuizSitting(docToSession(doc));
}

/** Strip heavy word data — only persist wordId, term, and answer state. */
function slimQuestions(questions: QuizSession["questions"]) {
  return questions.map((q) => ({
    wordId: q.wordId,
    term: q.term,
    ...(q.userCorrect !== undefined ? { userCorrect: q.userCorrect } : {}),
  }));
}

export async function createQuizSession(session: QuizSession): Promise<void> {
  const data: Record<string, unknown> = {
    ...session,
    questions: slimQuestions(session.questions),
  };
  delete data.sessionId;
  const clean = Object.fromEntries(Object.entries(data).filter(([_, v]) => v !== undefined));
  await quizSessions.doc(session.language).set(clean);
}

export async function updateQuizSession(session: QuizSession): Promise<void> {
  const data: Record<string, unknown> = {
    ...session,
    questions: slimQuestions(session.questions),
  };
  delete data.sessionId;
  const clean = Object.fromEntries(Object.entries(data).filter(([_, v]) => v !== undefined));
  await quizSessions.doc(session.language).set(clean);
}

/** Serialize session-wide mutations (resume reorder, review boundary and weights) with
 * answer writes. Firestore retries this callback when the session document changes after
 * it was read, so an older snapshot cannot restore an already-answered question. */
export async function mutateQuizSession<T>(
  language: string,
  mutate: (session: QuizSession | null) => Promise<T> | T,
): Promise<T> {
  return db.runTransaction(async tx => {
    const ref = quizSessions.doc(language);
    const doc = await tx.get(ref);
    const session = doc.exists ? normalizeQuizSitting(docToSession(doc)) : null;
    const result = await mutate(session);
    if (session) {
      const data: Record<string, unknown> = { ...session, questions: slimQuestions(session.questions) };
      delete data.sessionId;
      tx.set(ref, Object.fromEntries(Object.entries(data).filter(([_, value]) => value !== undefined)));
    }
    return result;
  });
}

function docToSession(doc: FirebaseFirestore.DocumentSnapshot): QuizSession {
  const d = normalizeWordSession(doc.data()!);
  return {
    sessionId: doc.id,
    language: d.language,
    startedAt: d.startedAt,
    completedAt: d.completedAt,
    status: d.status,
    reviewedQuestionCount: d.reviewedQuestionCount,
    reviewState: d.reviewState,
    score: d.score,
    questions: d.questions,
    questionType: d.questionType,
    wordIds: d.wordIds,
    groupWeights: d.groupWeights,
    groupMembership: d.groupMembership,
    correctWeight: d.correctWeight,
    correctMembership: d.correctMembership,
    pendingWordIds: d.pendingWordIds,
    questionTarget: d.questionTarget,
  };
}

// ========== Grammar ==========

const grammarItems = db.collection("grammar_items");
const grammarGroups = db.collection("grammar_groups");
const grammarProgress = db.collection("grammar_progress");
const grammarQuizSessions = db.collection("grammar_quiz_sessions");

/**
 * Hydrate a Grammar's `examples` field from the normalized `example_sentences`
 * collection using its `exampleIds`. Preserves the existing inline `examples`
 * if the doc hasn't been migrated yet (transitional fallback).
 */
async function hydrateGrammarItems(items: Grammar[]): Promise<Grammar[]> {
  const allIds = new Set<string>();
  for (const it of items) {
    for (const id of it.exampleIds ?? []) allIds.add(id);
  }
  if (allIds.size === 0) return items;

  const docs = await getExampleSentencesByIds([...allIds]);
  const byId = new Map(docs.map((d) => [d.id, d]));

  return items.map((it) => {
    if (!it.exampleIds || it.exampleIds.length === 0) return it;
    const examples = it.exampleIds
      .map((exId) => {
        const es = byId.get(exId);
        if (!es) return null;
        return { sentence: es.sentence, translation: es.translation, ...(es.segments ? { segments: es.segments } : {}) };
      })
      .filter((ex): ex is { sentence: string; translation: string | Record<string, string> } => ex !== null);
    return { ...it, examples };
  });
}

export async function getGrammarItems(
  language: string,
  filters?: { level?: string; search?: string; searchIn?: SearchIn; groupId?: string },
  pagination?: { page: number; limit: number }
): Promise<PaginatedResult<Grammar>> {
  const page = pagination?.page ?? 1;
  const limit = pagination?.limit ?? 50;

  // Group filter: fetch group's grammarIds then apply other filters in-memory.
  let results: Grammar[];
  if (filters?.groupId) {
    const group = await getGrammarGroup(filters.groupId);
    const ids = group?.grammarIds ?? [];
    if (ids.length === 0) {
      return { items: [], total: 0, page, limit, totalPages: 1 };
    }
    const docs = await Promise.all(ids.map((id) => grammarItems.doc(id).get()));
    results = docs
      .filter((d) => d.exists && d.data()?.language === language)
      .map((d) => ({ id: d.id, ...d.data() } as Grammar));
  } else {
    let query = grammarItems.where("language", "==", language) as FirebaseFirestore.Query;
    if (filters?.level) {
      query = query.where("level", "==", filters.level);
    }
    const snap = await query.get();
    results = snap.docs.map((doc) => ({ id: doc.id, ...doc.data() } as Grammar));
  }

  if (filters?.search) {
    const q = filters.search.toLowerCase();
    const searchIn = filters.searchIn ?? "term";
    results = results.filter((item) => {
      if (searchIn !== "meaning" && (item.statement ?? "").toLowerCase().includes(q)) return true;
      if (searchIn !== "term" && flattenMeaningTexts(item.descriptions).some((t) => t.toLowerCase().includes(q))) return true;
      return false;
    });
  }

  const total = results.length;
  const totalPages = Math.ceil(total / limit) || 1;
  const start = (page - 1) * limit;
  const items = await hydrateGrammarItems(results.slice(start, start + limit));

  return { items, total, page, limit, totalPages };
}

export async function getAllGrammarItems(language: string): Promise<Grammar[]> {
  const snap = await grammarItems.where("language", "==", language).get();
  const items = snap.docs.map((doc) => ({ id: doc.id, ...doc.data() } as Grammar));
  return hydrateGrammarItems(items);
}

/** Lightweight: fetch just the `statement` of every grammar item for a language
 *  (used by the drafts bulk-upload duplicate check — avoids hydrating examples). */
export async function getGrammarStatements(language: string): Promise<string[]> {
  const snap = await grammarItems.where("language", "==", language).select("statement").get();
  return snap.docs.map((d) => (d.data().statement as string | undefined) ?? "");
}

/** Slim per-grammar rows for the client-side search preview (label = statement). */
export async function getGrammarSearchIndex(language: string): Promise<SearchIndexEntry[]> {
  const snap = await grammarItems
    .where("language", "==", language)
    .select("statement", "transliteration", "descriptions")
    .get();
  return snap.docs.map((doc) => {
    const d = doc.data();
    const descriptions = (d.descriptions ?? []) as Meaning[];
    return {
      id: doc.id,
      label: (d.statement as string) ?? "",
      ...(d.transliteration ? { transliteration: d.transliteration as string } : {}),
      pos: descriptions.map((m) => m?.partOfSpeech).filter((p): p is string => !!p),
      meanings: flattenMeaningTexts(descriptions),
    };
  });
}

export async function getGrammarItem(grammarId: string): Promise<Grammar | null> {
  const doc = await grammarItems.doc(grammarId).get();
  if (!doc.exists) return null;
  const raw = { id: doc.id, ...doc.data() } as Grammar;
  const [hydrated] = await hydrateGrammarItems([raw]);
  return hydrated;
}

/** Bulk counterpart of `getGrammarItem`, mirroring `getWordsByIds`. The quiz screens
 *  hydrate every grammar item of a session up front, which used to be one HTTP request
 *  (and one Firestore read) per item. */
export async function getGrammarItemsByIds(ids: string[]): Promise<Grammar[]> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return [];
  const CHUNK = 100;
  const chunks: string[][] = [];
  for (let i = 0; i < unique.length; i += CHUNK) chunks.push(unique.slice(i, i + CHUNK));
  const batches = await Promise.all(
    chunks.map((chunk) => db.getAll(...chunk.map((id) => grammarItems.doc(id))))
  );
  const raw = batches
    .flat()
    .filter((d) => d.exists)
    .map((d) => ({ id: d.id, ...d.data() } as Grammar));
  return hydrateGrammarItems(raw);
}

/**
 * Legacy whole-doc set. Prefer `addGrammar` / `updateGrammar` when the
 * caller has resolved `exampleIds` — those maintain the grammar↔example
 * back-references (`appearsInGrammarIds`) atomically. This function is kept
 * for routes that haven't been migrated yet and for callers that store
 * inline examples without normalizing them.
 */
export async function upsertGrammarItem(item: Grammar): Promise<void> {
  const data: Record<string, unknown> = { ...item };
  delete data.id;
  await grammarItems.doc(item.id).set(data);
}

/**
 * Create a grammar item with normalized example references. Mirrors `addWord`:
 *
 * - Writes `grammar_items` doc with `exampleIds` (and without inline `examples`).
 * - For every example id, atomically arrayUnion the grammar id into the
 *   example's `appearsInGrammarIds` so the reverse link is in lockstep.
 *
 * The grammar doc write and back-link writes happen in a single Firestore
 * batch (capped at 500 ops) so a partial crash leaves no orphaned half-link.
 */
export async function addGrammar(
  item: Grammar,
  opts: { exampleIds?: string[] } = {},
): Promise<void> {
  const data: Record<string, unknown> = { ...item };
  delete data.id;
  delete data.examples; // normalized — never write inline alongside exampleIds
  data.exampleIds = opts.exampleIds ?? [];

  const batch = db.batch();
  batch.set(grammarItems.doc(item.id), data);
  for (const exId of opts.exampleIds ?? []) {
    batch.update(exampleSentences.doc(exId), {
      appearsInGrammarIds: FieldValue.arrayUnion(item.id),
    });
  }
  await batch.commit();
}

/**
 * Update a grammar item, reconciling example back-references atomically.
 *
 * - If `opts.exampleIds` is provided, computes the delta vs the existing
 *   `grammar_items.exampleIds` and:
 *     · arrayUnion(grammarId) into `appearsInGrammarIds` of added examples
 *     · arrayRemove(grammarId) from `appearsInGrammarIds` of dropped examples
 * - The orphan-delete decision for dropped examples is left to the caller
 *   (route handler), which can apply `isExampleReferencedByAny` and call
 *   `deleteExampleSentences` before invoking `updateGrammar`. This mirrors
 *   the vocab PUT path's ordering: delete-then-update.
 * - All writes (grammar doc + back-link updates) happen in one batch.
 */
export async function updateGrammar(
  grammarId: string,
  patch: Partial<Grammar>,
  opts: { exampleIds?: string[] } = {},
): Promise<Grammar | null> {
  const doc = await grammarItems.doc(grammarId).get();
  if (!doc.exists) return null;
  const oldData = doc.data()!;
  const oldExampleIds = (oldData.exampleIds ?? []) as string[];

  const data: Record<string, unknown> = { ...patch };
  delete data.id;
  delete data.examples; // never coexist with exampleIds

  let added: string[] = [];
  let removed: string[] = [];
  if (opts.exampleIds) {
    const newSet = new Set(opts.exampleIds);
    const oldSet = new Set(oldExampleIds);
    added = opts.exampleIds.filter((id) => !oldSet.has(id));
    removed = oldExampleIds.filter((id) => !newSet.has(id));
    data.exampleIds = opts.exampleIds;
  }

  const batch = db.batch();
  batch.update(grammarItems.doc(grammarId), data);
  for (const exId of added) {
    batch.update(exampleSentences.doc(exId), {
      appearsInGrammarIds: FieldValue.arrayUnion(grammarId),
    });
  }
  for (const exId of removed) {
    batch.update(exampleSentences.doc(exId), {
      appearsInGrammarIds: FieldValue.arrayRemove(grammarId),
    });
  }
  await batch.commit();

  const updated = await grammarItems.doc(grammarId).get();
  return { id: updated.id, ...updated.data() } as Grammar;
}

export async function deleteGrammarItem(grammarId: string): Promise<boolean> {
  const doc = await grammarItems.doc(grammarId).get();
  if (!doc.exists) return false;
  const data = doc.data()!;
  const language = data.language as string;
  const exampleIds = (data.exampleIds ?? []) as string[];

  // Cross-domain orphan check: an example survives the grammar delete if any
  // word's appearsInIds or any other grammar item's exampleIds still references
  // it. Otherwise it is orphan-deleted.
  if (exampleIds.length > 0) {
    const toDelete: string[] = [];
    const toUnlink: string[] = [];
    for (const exId of exampleIds) {
      const referenced = await isExampleReferencedByAny(
        language,
        exId,
        { exceptGrammarId: grammarId },
      );
      if (referenced) toUnlink.push(exId);
      else toDelete.push(exId);
    }

    // For survivors, strip this grammar id from appearsInGrammarIds.
    if (toUnlink.length > 0) {
      const batch = db.batch();
      for (const exId of toUnlink) {
        batch.update(exampleSentences.doc(exId), {
          appearsInGrammarIds: FieldValue.arrayRemove(grammarId),
        });
      }
      await batch.commit();
    }

    if (toDelete.length > 0) {
      await deleteExampleSentences(toDelete);
    }
  }

  // The item delete and its removal from every grammar_groups.grammarIds
  // commit together — member counts render from grammarIds.length, so a
  // dangling id inflates them forever (deleteWord mirrors this for words).
  const memberGroups = await grammarGroups.where("grammarIds", "array-contains", grammarId).get();
  const batch = db.batch();
  for (const g of memberGroups.docs) {
    batch.update(g.ref, { grammarIds: FieldValue.arrayRemove(grammarId) });
  }
  batch.delete(grammarItems.doc(grammarId));
  await batch.commit();
  return true;
}

// ========== Word Drafts ==========

const wordDrafts = db.collection("word_drafts");

export async function getWordDrafts(language: string): Promise<WordDraft[]> {
  const snap = await wordDrafts.where("language", "==", language).get();
  const items = snap.docs.map((d) => ({ id: d.id, ...normalizeWordRecord(d.data()) } as WordDraft));
  // In-memory sort avoids a composite index on language + createdAt.
  // Tiebreak by id: within one upload all drafts share createdAt, and the id
  // encodes ts + zero-padded index (see POST handler), so this keeps upload order.
  return items.sort(
    (a, b) => (a.createdAt ?? "").localeCompare(b.createdAt ?? "") || a.id.localeCompare(b.id)
  );
}

export async function getWordDraft(draftId: string): Promise<WordDraft | null> {
  const doc = await wordDrafts.doc(draftId).get();
  if (!doc.exists) return null;
  return { id: doc.id, ...normalizeWordRecord(doc.data()!) } as WordDraft;
}

export async function addWordDrafts(drafts: WordDraft[]): Promise<void> {
  const batch = db.batch();
  for (const draft of drafts) {
    const { id, ...data } = draft;
    batch.set(wordDrafts.doc(id), normalizeWordRecord(data));
  }
  await batch.commit();
}

export async function updateWordDraft(
  draftId: string,
  updates: Partial<Omit<WordDraft, "id" | "language" | "createdAt">>
): Promise<WordDraft | null> {
  const ref = wordDrafts.doc(draftId);
  const doc = await ref.get();
  if (!doc.exists) return null;
  const clean = Object.fromEntries(Object.entries(updates).filter(([, v]) => v !== undefined));
  await ref.set({ ...normalizeWordRecord(clean), grammaticalCategory: FieldValue.delete(), partOfSpeech: FieldValue.delete(), flag: FieldValue.delete() }, { merge: true });
  const after = await ref.get();
  return { id: after.id, ...normalizeWordRecord(after.data()!) } as WordDraft;
}

export async function deleteWordDraft(draftId: string): Promise<boolean> {
  const doc = await wordDrafts.doc(draftId).get();
  if (!doc.exists) return false;
  await wordDrafts.doc(draftId).delete();
  return true;
}

// ========== Grammar Drafts ==========

const grammarDrafts = db.collection("grammar_drafts");

export async function getGrammarDrafts(language: string): Promise<GrammarDraft[]> {
  const snap = await grammarDrafts.where("language", "==", language).get();
  const items = snap.docs.map((d) => ({ id: d.id, ...d.data() } as GrammarDraft));
  // In-memory sort avoids a composite index on language + createdAt.
  // Tiebreak by id: within one upload all drafts share createdAt, and the id
  // encodes ts + zero-padded index (see POST handler), so this keeps upload order.
  return items.sort(
    (a, b) => (a.createdAt ?? "").localeCompare(b.createdAt ?? "") || a.id.localeCompare(b.id)
  );
}

export async function getGrammarDraft(draftId: string): Promise<GrammarDraft | null> {
  const doc = await grammarDrafts.doc(draftId).get();
  if (!doc.exists) return null;
  return { id: doc.id, ...doc.data() } as GrammarDraft;
}

export async function addGrammarDrafts(drafts: GrammarDraft[]): Promise<void> {
  const batch = db.batch();
  for (const draft of drafts) {
    const { id, ...data } = draft;
    batch.set(grammarDrafts.doc(id), data);
  }
  await batch.commit();
}

export async function updateGrammarDraft(
  draftId: string,
  updates: Partial<Omit<GrammarDraft, "id" | "language" | "createdAt">>
): Promise<GrammarDraft | null> {
  const ref = grammarDrafts.doc(draftId);
  const doc = await ref.get();
  if (!doc.exists) return null;
  const clean = Object.fromEntries(Object.entries(updates).filter(([, v]) => v !== undefined));
  await ref.set(clean, { merge: true });
  const after = await ref.get();
  return { id: after.id, ...after.data() } as GrammarDraft;
}

export async function deleteGrammarDraft(draftId: string): Promise<boolean> {
  const doc = await grammarDrafts.doc(draftId).get();
  if (!doc.exists) return false;
  await grammarDrafts.doc(draftId).delete();
  return true;
}

// ========== Grammar Groups ==========

function docToGrammarGroup(doc: FirebaseFirestore.DocumentSnapshot): GrammarGroup {
  const d = doc.data()!;
  return {
    id: d.id as string,
    language: d.language as string,
    name: d.name as string,
    grammarIds: (d.grammarIds ?? []) as string[],
    createdAt: d.createdAt as string,
    // Only "B" is ever persisted — a missing field means category A, so pre-existing
    // groups become Group A with zero migration.
    ...(d.category === "B" ? { category: "B" as const } : {}),
  };
}

export async function getGrammarGroups(language: string, legacy = false): Promise<GrammarGroup[]> {
  const snap = await grammarGroups.where("language", "==", language).get();
  const groups = snap.docs.map(docToGrammarGroup).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  if (language !== "chinese" || legacy) return groups;
  const grammarIds = await readChineseGroupBIds(db, "grammar", chineseGroupBMemberIds(snap.docs, "grammarIds", "B"));
  return [...groups.filter(group => group.category !== "B"), { ...chineseGroupB, grammarIds }];
}

export async function getGrammarGroup(groupId: string): Promise<GrammarGroup | null> {
  if (groupId === CHINESE_GROUP_B_ID) {
    return (await getGrammarGroups("chinese")).find(group => group.id === groupId)!;
  }
  const doc = await grammarGroups.doc(groupId).get();
  if (!doc.exists) return null;
  const group = docToGrammarGroup(doc);
  if (group.language !== "chinese" || group.category !== "B") return group;
  return { ...(await getGrammarGroup(CHINESE_GROUP_B_ID))!, id: groupId };
}

export async function createGrammarGroup(
  language: string,
  name: string,
  category?: GroupCategory
): Promise<GrammarGroup> {
  if (language === "chinese" && category === "B") return (await getGrammarGroup(CHINESE_GROUP_B_ID))!;
  const id = `${language}_${Date.now()}${Math.random().toString(36).slice(2, 6)}`;
  const group: GrammarGroup = {
    id,
    language,
    name,
    grammarIds: [],
    createdAt: new Date().toISOString(),
    ...(category === "B" ? { category: "B" as const } : {}),
  };
  await grammarGroups.doc(id).set(group);
  return group;
}

export async function updateGrammarGroup(groupId: string, patch: { name?: string }): Promise<GrammarGroup> {
  await guardChineseGroupBGroupChange(grammarGroups, groupId);
  await grammarGroups.doc(groupId).update(patch);
  const updated = await grammarGroups.doc(groupId).get();
  return docToGrammarGroup(updated);
}

export async function deleteGrammarGroup(groupId: string): Promise<void> {
  const doc = await grammarGroups.doc(groupId).get();
  guardChineseGroupBGroupDocument(groupId, doc);
  await grammarGroups.doc(groupId).delete();
  if (!doc.exists) return;
  const data = doc.data()!;
  const memberIds: string[] = data.grammarIds ?? [];
  // Same B ⊆ A cascade as deleteWordGroup; the orphan check keeps items that
  // still sit in another A group inside their B sets.
  if (data.category !== "B" && memberIds.length > 0) {
    try {
      await removeOrphanedGrammarFromCategoryBGroups(data.language as string, memberIds);
    } catch (err) {
      console.error(`[deleteGrammarGroup] post-delete B-strip failed for group ${groupId}:`, err);
    }
  }
}

export async function modifyGrammarGroupMembers(
  groupId: string,
  grammarIds: string[],
  action: "add" | "remove"
): Promise<GrammarGroup> {
  if (await isStoredChineseGroupBAlias(grammarGroups, groupId)) {
    // Older create queues attach a B destination before resolving their A group name.
    await changeChineseGroupB("grammar", grammarIds, action === "add", { legacyAdd: true });
    return (await getGrammarGroup(CHINESE_GROUP_B_ID))!;
  }
  const group = await db.runTransaction(async (tx) => {
    const ref = grammarGroups.doc(groupId);
    const doc = await tx.get(ref);
    if (!doc.exists) throw new GroupNotFoundError(`Grammar group '${groupId}' not found`);
    const current: string[] = doc.data()!.grammarIds ?? [];
    let next: string[];
    if (action === "add") {
      const items = await Promise.all([...new Set(grammarIds)].map(id => tx.get(grammarItems.doc(id))));
      if (items.some(d => !d.exists || d.data()!.language !== doc.data()!.language)) throw new GroupNotFoundError('Grammar item not found in group language');
      const toAdd = new Set(current);
      for (const id of grammarIds) toAdd.add(id);
      next = [...toAdd];
    } else {
      const toRemove = new Set(grammarIds);
      next = current.filter((id) => !toRemove.has(id));
    }
    tx.update(ref, { grammarIds: next });
    return {
      id: doc.data()!.id as string,
      language: doc.data()!.language as string,
      name: doc.data()!.name as string,
      grammarIds: next,
      createdAt: doc.data()!.createdAt as string,
      ...(doc.data()!.category === "B" ? { category: "B" as const } : {}),
    };
  });
  // B ⊆ A on the remove side, mirroring modifyWordGroupMembers (see the comment
  // there). Grammar is not A-exclusive, so the helper's remaining-A-membership
  // check is what keeps an item still sitting in another A group inside its B sets.
  if (action === "remove" && group.category !== "B" && grammarIds.length > 0) {
    try {
      await removeOrphanedGrammarFromCategoryBGroups(group.language, grammarIds);
    } catch (err) {
      console.error(`[modifyGrammarGroupMembers] post-remove B-strip failed for group ${group.id}:`, err);
    }
  }
  return group;
}

/** Drop `grammarId` from every category-B group of `language`. Returns the affected group IDs. */
export async function removeGrammarFromCategoryBGroups(
  language: string,
  grammarId: string
): Promise<string[]> {
  if (language === "chinese") {
    return await changeChineseGroupB("grammar", [grammarId], false) ? [CHINESE_GROUP_B_ID] : [];
  }
  const groups = await getGrammarGroups(language);
  const affected = groups.filter((g) => g.category === "B" && g.grammarIds.includes(grammarId));
  if (affected.length === 0) return [];
  const batch = db.batch();
  for (const g of affected) {
    // arrayRemove — see removeWordsFromOtherCategoryAGroups for why a
    // filtered-array overwrite from this stale read would lose concurrent adds.
    batch.update(grammarGroups.doc(g.id), {
      grammarIds: FieldValue.arrayRemove(grammarId),
    });
  }
  await batch.commit();
  return affected.map((g) => g.id);
}

/**
 * Drop those of `grammarIds` that belong to NO category-A grammar group of
 * `language` from every category-B grammar group. Returns the affected group IDs.
 *
 * Grammar twin of `removeOrphanedWordsFromCategoryBGroups` — see its comment for
 * the invariant, the remaining-A-membership rule and the race direction. The
 * re-check matters even more here: grammar is not A-exclusive, so an item removed
 * from one A group may legitimately remain in another and must then keep its B sets.
 */
export async function removeOrphanedGrammarFromCategoryBGroups(
  language: string,
  grammarIds: string[]
): Promise<string[]> {
  if (language === "chinese") {
    return await changeChineseGroupB("grammar", grammarIds, false, { orphanCleanup: true }) ? [CHINESE_GROUP_B_ID] : [];
  }
  const groups = await getGrammarGroups(language);
  const stillInA = new Set<string>();
  for (const g of groups) {
    if (g.category === "B") continue;
    for (const id of g.grammarIds) stillInA.add(id);
  }
  const orphaned = new Set(grammarIds.filter((id) => !stillInA.has(id)));
  if (orphaned.size === 0) return [];
  const affected = groups.filter(
    (g) => g.category === "B" && g.grammarIds.some((id) => orphaned.has(id))
  );
  if (affected.length === 0) return [];
  const batch = db.batch();
  for (const g of affected) {
    // arrayRemove — see removeWordsFromOtherCategoryAGroups for why a
    // filtered-array overwrite from this stale read would lose concurrent adds.
    batch.update(grammarGroups.doc(g.id), {
      grammarIds: FieldValue.arrayRemove(...orphaned),
    });
  }
  await batch.commit();
  return affected.map((g) => g.id);
}

// ========== Grammar Progress ==========

export async function getGrammarProgressForLanguage(
  language: string
): Promise<Record<string, GrammarProgress>> {
  const snap = await grammarProgress.where("language", "==", language).get();
  const result: Record<string, GrammarProgress> = {};
  snap.docs.forEach((doc) => {
    const d = doc.data();
    result[d.componentId] = {
      timesSeen: d.timesSeen,
      timesCorrect: d.timesCorrect,
      correctRate: d.correctRate,
      lastReviewed: d.lastReviewed,
      streak: d.streak,
    };
  });
  return result;
}

export async function getGrammarComponentProgress(
  language: string,
  componentId: string
): Promise<GrammarProgress> {
  const docId = `${language}_${componentId}`;
  const doc = await grammarProgress.doc(docId).get();
  if (!doc.exists) {
    return { timesSeen: 0, timesCorrect: 0, correctRate: 0, lastReviewed: "", streak: 0 };
  }
  const d = doc.data()!;
  return {
    timesSeen: d.timesSeen,
    timesCorrect: d.timesCorrect,
    correctRate: d.correctRate,
    lastReviewed: d.lastReviewed,
    streak: d.streak,
  };
}

export async function updateGrammarComponentProgress(
  language: string,
  componentId: string,
  gp: GrammarProgress
): Promise<void> {
  if (language === "english") return;
  const docId = `${language}_${componentId}`;
  await grammarProgress.doc(docId).set({ language, componentId, ...gp });
}

export async function deleteGrammarProgressForLanguage(language: string): Promise<void> {
  const snap = await grammarProgress.where("language", "==", language).get();
  const batch = db.batch();
  snap.docs.forEach((doc) => batch.delete(doc.ref));
  await batch.commit();
}

// ========== Grammar Quiz Sessions ==========

export async function getGrammarQuizSession(language: string): Promise<GrammarQuizSession | null> {
  const doc = await grammarQuizSessions.doc(language).get();
  if (!doc.exists) return null;
  return docToGrammarQuizSession(doc);
}

function docToGrammarQuizSession(doc: FirebaseFirestore.DocumentSnapshot): GrammarQuizSession {
  const d = doc.data()!;
  return normalizeQuizSitting({
    sessionId: doc.id,
    language: d.language,
    startedAt: d.startedAt,
    completedAt: d.completedAt,
    status: d.status,
    reviewedQuestionCount: d.reviewedQuestionCount,
    reviewState: d.reviewState,
    score: d.score,
    questions: d.questions,
    groupFilter: d.groupFilter,
    groupWeights: d.groupWeights,
    groupMembership: d.groupMembership,
    correctWeight: d.correctWeight,
    correctMembership: d.correctMembership,
  });
}

export async function saveGrammarQuizSession(session: GrammarQuizSession): Promise<void> {
  const data: Record<string, unknown> = { ...session };
  delete data.sessionId;
  const clean = Object.fromEntries(Object.entries(data).filter(([_, v]) => v !== undefined));
  await grammarQuizSessions.doc(session.language).set(clean);
}

export async function mutateGrammarQuizSession<T>(
  language: string,
  mutate: (session: GrammarQuizSession | null) => Promise<T> | T,
): Promise<T> {
  return db.runTransaction(async tx => {
    const ref = grammarQuizSessions.doc(language);
    const doc = await tx.get(ref);
    const session = doc.exists ? docToGrammarQuizSession(doc) : null;
    const result = await mutate(session);
    if (session) {
      const data: Record<string, unknown> = { ...session };
      delete data.sessionId;
      tx.set(ref, Object.fromEntries(Object.entries(data).filter(([_, value]) => value !== undefined)));
    }
    return result;
  });
}

// ========== Expression Recall Quiz Sessions (keyed by language) ==========
//
// Its OWN collection, unlike the LLM-graded writing quiz which is a subfield of
// the speaking&writing session doc. That co-tenancy means a full-document
// overwrite from either side can clobber the other, and
// `DELETE /api/speaking-writing/session/:language` destroys an in-progress quiz
// as collateral. Not a pattern worth repeating.

const expressionRecallSessions = db.collection("expression_recall_sessions");

export async function getExpressionRecallSession(
  language: string
): Promise<ExpressionRecallSession | null> {
  const doc = await expressionRecallSessions.doc(language).get();
  if (!doc.exists) return null;
  return docToExpressionRecallSession(doc);
}

function docToExpressionRecallSession(
  doc: FirebaseFirestore.DocumentSnapshot
): ExpressionRecallSession {
  const d = doc.data()!;
  return normalizeQuizSitting({
    sessionId: doc.id,
    language: d.language,
    startedAt: d.startedAt,
    completedAt: d.completedAt,
    status: d.status,
    reviewedQuestionCount: d.reviewedQuestionCount,
    reviewState: d.reviewState,
    score: d.score,
    questions: d.questions,
    direction: d.direction,
    purposeFilter: d.purposeFilter,
    groupFilter: d.groupFilter,
    groupWeights: d.groupWeights,
    groupMembership: d.groupMembership,
  });
}

export async function saveExpressionRecallSession(
  session: ExpressionRecallSession
): Promise<void> {
  const data: Record<string, unknown> = { ...session };
  delete data.sessionId;
  const clean = Object.fromEntries(Object.entries(data).filter(([_, v]) => v !== undefined));
  await expressionRecallSessions.doc(session.language).set(clean);
}

export async function mutateExpressionRecallSession<T>(
  language: string,
  mutate: (session: ExpressionRecallSession | null) => Promise<T> | T,
): Promise<T> {
  return db.runTransaction(async tx => {
    const ref = expressionRecallSessions.doc(language);
    const doc = await tx.get(ref);
    const session = doc.exists ? docToExpressionRecallSession(doc) : null;
    const result = await mutate(session);
    if (session) {
      const data: Record<string, unknown> = { ...session };
      delete data.sessionId;
      tx.set(ref, Object.fromEntries(Object.entries(data).filter(([_, value]) => value !== undefined)));
    }
    return result;
  });
}

export async function deleteExpressionRecallSession(language: string): Promise<boolean> {
  const doc = await expressionRecallSessions.doc(language).get();
  if (!doc.exists) return false;
  await expressionRecallSessions.doc(language).delete();
  return true;
}

// ========== Combined Quiz Sessions (words + grammar, keyed by language) ==========

const combinedQuizSessions = db.collection("combined_quiz_sessions");

/** Strip heavy word data — persist only what the paged hydration endpoint can't rebuild. */
function slimCombinedQuestions(questions: CombinedQuizSession["questions"]) {
  return questions.map((q) =>
    q.kind === "word"
      ? {
          kind: "word",
          wordId: q.wordId,
          term: q.term,
          ...(q.userCorrect !== undefined ? { userCorrect: q.userCorrect } : {}),
        }
      : {
          kind: "grammar",
          grammarId: q.grammarId,
          statement: q.statement,
          ...(q.userCorrect !== undefined ? { userCorrect: q.userCorrect } : {}),
        }
  );
}

/**
 * `sessionKey` is the Firestore doc ID, NOT the language: the Group B quiz reuses
 * this collection under `${language}__groupB` so both sessions can coexist.
 * `session.language` stays the plain language for the client's API calls.
 */
export async function getCombinedQuizSession(sessionKey: string): Promise<CombinedQuizSession | null> {
  const doc = await combinedQuizSessions.doc(sessionKey).get();
  if (!doc.exists) return null;
  const d = normalizeWordSession(doc.data()!);
  return normalizeQuizSitting({
    sessionId: doc.id,
    language: d.language,
    startedAt: d.startedAt,
    completedAt: d.completedAt,
    status: d.status,
    reviewedQuestionCount: d.reviewedQuestionCount,
    reviewState: d.reviewState,
    score: d.score,
    questions: d.questions,
    domainWeights: d.domainWeights,
    initialTotal: d.initialTotal,
    wordGroupWeights: d.wordGroupWeights,
    wordGroupMembership: d.wordGroupMembership,
    grammarGroupWeights: d.grammarGroupWeights,
    grammarGroupMembership: d.grammarGroupMembership,
    mixWeights: d.mixWeights,
    mixedScope: d.mixedScope,
    correctWeight: d.correctWeight,
    correctMembership: d.correctMembership,
    randomOrder: d.randomOrder,
  });
}

export async function saveCombinedQuizSession(session: CombinedQuizSession): Promise<void> {
  const data: Record<string, unknown> = {
    ...session,
    questions: slimCombinedQuestions(session.questions),
  };
  delete data.sessionId;
  const clean = Object.fromEntries(Object.entries(data).filter(([_, v]) => v !== undefined));
  // `sessionId` IS the doc key (plain language for the combined quiz, suffixed for
  // Group B) — keying off `session.language` would collapse the two sessions.
  await combinedQuizSessions.doc(session.sessionId).set(clean);
}

// ========== Translation History ==========

const translationHistory = db.collection("translation_history");

export async function saveTranslationEntry(
  entry: Omit<TranslationEntry, "id">
): Promise<TranslationEntry> {
  const docRef = translationHistory.doc();
  await docRef.set(entry);
  return { id: docRef.id, ...entry };
}

export async function getTranslationHistory(
  page = 1,
  limit = 20,
  language?: string
): Promise<{ entries: TranslationEntry[]; total: number }> {
  const snap = await translationHistory.orderBy("createdAt", "desc").get();
  const allDocs = snap.docs.map((doc) => ({ id: doc.id, ...doc.data() })) as TranslationEntry[];
  const filtered = language ? allDocs.filter((e) => e.targetLanguages?.includes(language)) : allDocs;
  const total = filtered.length;
  const offset = (page - 1) * limit;
  const entries = filtered.slice(offset, offset + limit);
  return { entries, total };
}

export async function deleteTranslationEntry(id: string): Promise<boolean> {
  const doc = await translationHistory.doc(id).get();
  if (!doc.exists) return false;
  await translationHistory.doc(id).delete();
  return true;
}

export async function clearTranslationHistory(language?: string): Promise<void> {
  const snap = language
    ? await translationHistory.where("targetLanguages", "array-contains", language).get()
    : await translationHistory.get();
  const BATCH_LIMIT = 500;
  for (let i = 0; i < snap.docs.length; i += BATCH_LIMIT) {
    const batch = db.batch();
    snap.docs.slice(i, i + BATCH_LIMIT).forEach((doc) => batch.delete(doc.ref));
    await batch.commit();
  }
}

// ========== Speaking & Writing Sessions ==========

const speakingWritingSessions = db.collection("speaking_writing_sessions");

export async function getSpeakingWritingSession(
  language: string
): Promise<SpeakingWritingSession | null> {
  const doc = await speakingWritingSessions.doc(language).get();
  if (!doc.exists) return null;
  const d = doc.data()!;
  return {
    sessionId: doc.id,
    language: d.language,
    mode: d.mode,
    useCase: d.useCase ?? "",
    startedAt: d.startedAt,
    status: d.status,
    corrections: d.corrections ?? [],
    currentIndex: d.currentIndex ?? 0,
    ...(d.expressionQuiz !== undefined ? { expressionQuiz: d.expressionQuiz } : {}),
  };
}

export async function saveSpeakingWritingSession(
  session: SpeakingWritingSession
): Promise<void> {
  const { sessionId, ...data } = session;
  const clean = Object.fromEntries(Object.entries(data).filter(([_, v]) => v !== undefined));
  await speakingWritingSessions.doc(session.language).set(clean);
}

export async function deleteSpeakingWritingSession(
  language: string
): Promise<boolean> {
  const doc = await speakingWritingSessions.doc(language).get();
  if (!doc.exists) return false;
  await speakingWritingSessions.doc(language).delete();
  return true;
}

// ========== Expressions ==========

const expressionItems = db.collection("expression_items");
const expressionGroups = db.collection("expression_groups");

function docToExpression(doc: FirebaseFirestore.DocumentSnapshot): Expression {
  const d = doc.data()!;
  return {
    id: d.id as string,
    language: d.language as string,
    phrase: d.phrase as string,
    context: d.context as string,
    ...(d.description !== undefined ? { description: d.description as string } : {}),
    ...(d.purpose !== undefined ? { purpose: d.purpose as ("speaking" | "writing")[] } : {}),
    ...(d.groupIds !== undefined ? { groupIds: d.groupIds as string[] } : {}),
  };
}

export async function getExpressions(
  language: string,
  filters?: { search?: string; purpose?: string; groupId?: string },
  pagination?: { page: number; limit: number }
): Promise<PaginatedResult<Expression>> {
  const page = pagination?.page ?? 1;
  const limit = pagination?.limit ?? 50;

  let snap: FirebaseFirestore.QuerySnapshot;
  if (filters?.groupId) {
    const group = await getExpressionGroup(filters.groupId);
    const ids = group?.expressionIds ?? [];
    if (ids.length === 0) return { items: [], total: 0, page, limit, totalPages: 1 };
    const chunks: Expression[] = [];
    for (let i = 0; i < ids.length; i += 10) {
      const batch = ids.slice(i, i + 10);
      const batchSnap = await expressionItems.where("id", "in", batch).get();
      chunks.push(...batchSnap.docs.map(docToExpression));
    }
    let results = chunks;
    if (filters.search) {
      const q = filters.search.toLowerCase();
      results = results.filter((e) => e.phrase.toLowerCase().includes(q) || e.context.toLowerCase().includes(q));
    }
    if (filters.purpose) {
      results = results.filter((e) => !e.purpose || e.purpose.includes(filters.purpose as "speaking" | "writing"));
    }
    const total = results.length;
    const offset = (page - 1) * limit;
    return { items: results.slice(offset, offset + limit), total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) };
  }

  snap = await expressionItems.where("language", "==", language).get();
  let results = snap.docs.map(docToExpression);
  if (filters?.search) {
    const q = filters.search.toLowerCase();
    results = results.filter((e) => e.phrase.toLowerCase().includes(q) || e.context.toLowerCase().includes(q));
  }
  if (filters?.purpose) {
    results = results.filter((e) => !e.purpose || e.purpose.includes(filters.purpose as "speaking" | "writing"));
  }
  const total = results.length;
  const offset = (page - 1) * limit;
  return { items: results.slice(offset, offset + limit), total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) };
}

export async function getAllExpressions(language: string): Promise<Expression[]> {
  const snap = await expressionItems.where("language", "==", language).get();
  return snap.docs.map(docToExpression);
}

export async function getExpression(id: string): Promise<Expression | null> {
  const doc = await expressionItems.doc(id).get();
  return doc.exists ? docToExpression(doc) : null;
}

/** Bulk hydration for the recall quiz. Chunked at 10 because that is Firestore's
 *  `in` limit — same shape as the group filter in `getExpressions`. */
export async function getExpressionsByIds(ids: string[]): Promise<Expression[]> {
  if (ids.length === 0) return [];
  const out: Expression[] = [];
  for (let i = 0; i < ids.length; i += 10) {
    const snap = await expressionItems.where("id", "in", ids.slice(i, i + 10)).get();
    out.push(...snap.docs.map(docToExpression));
  }
  return out;
}

export async function addExpression(expr: Expression): Promise<void> {
  const { id, ...data } = expr;
  await expressionItems.doc(id).set({ id, ...data });
}

export async function updateExpression(id: string, patch: Partial<Expression>): Promise<Expression> {
  const cleanPatch = Object.fromEntries(Object.entries(patch).filter(([_, v]) => v !== undefined));
  await expressionItems.doc(id).update(cleanPatch);
  const updated = await expressionItems.doc(id).get();
  return docToExpression(updated);
}

export async function deleteExpression(id: string): Promise<boolean> {
  const doc = await expressionItems.doc(id).get();
  if (!doc.exists) return false;
  await expressionItems.doc(id).delete();
  return true;
}

// ========== Expression Groups ==========

function docToExpressionGroup(doc: FirebaseFirestore.DocumentSnapshot): ExpressionGroup {
  const d = doc.data()!;
  return {
    id: d.id as string,
    language: d.language as string,
    name: d.name as string,
    expressionIds: (d.expressionIds as string[]) ?? [],
    createdAt: d.createdAt as string,
  };
}

export async function getExpressionGroups(language: string): Promise<ExpressionGroup[]> {
  const snap = await expressionGroups.where("language", "==", language).get();
  return snap.docs.map(docToExpressionGroup).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export async function getExpressionGroup(groupId: string): Promise<ExpressionGroup | null> {
  const doc = await expressionGroups.doc(groupId).get();
  return doc.exists ? docToExpressionGroup(doc) : null;
}

export async function createExpressionGroup(language: string, name: string): Promise<ExpressionGroup> {
  const id = `${language}_${Date.now()}${Math.random().toString(36).slice(2, 6)}`;
  const group: ExpressionGroup = { id, language, name, expressionIds: [], createdAt: new Date().toISOString() };
  await expressionGroups.doc(id).set(group);
  return group;
}

export async function updateExpressionGroup(groupId: string, patch: { name?: string }): Promise<ExpressionGroup> {
  await expressionGroups.doc(groupId).update(patch);
  const updated = await expressionGroups.doc(groupId).get();
  return docToExpressionGroup(updated);
}

export async function deleteExpressionGroup(groupId: string): Promise<void> {
  await expressionGroups.doc(groupId).delete();
}

export async function modifyExpressionGroupMembers(
  groupId: string,
  expressionIds: string[],
  action: "add" | "remove"
): Promise<ExpressionGroup> {
  return db.runTransaction(async (tx) => {
    const ref = expressionGroups.doc(groupId);
    const doc = await tx.get(ref);
    if (!doc.exists) throw new Error(`Expression group '${groupId}' not found`);
    const current: string[] = doc.data()!.expressionIds ?? [];
    let next: string[];
    if (action === "add") {
      const toAdd = new Set(expressionIds);
      next = [...current.filter((id) => !toAdd.has(id)), ...expressionIds];
    } else {
      const toRemove = new Set(expressionIds);
      next = current.filter((id) => !toRemove.has(id));
    }
    tx.update(ref, { expressionIds: next });
    return {
      id: doc.data()!.id as string,
      language: doc.data()!.language as string,
      name: doc.data()!.name as string,
      expressionIds: next,
      createdAt: doc.data()!.createdAt as string,
    };
  });
}

// ========== Token Usage Metrics ==========

const tokenUsage = db.collection("token_usage");
const tokenUsageDaily = db.collection("token_usage_daily");

export async function logTokenUsage(
  record: Omit<TokenUsageRecord, "id">
): Promise<void> {
  // Write individual record
  await tokenUsage.doc().set(record);

  // Increment daily aggregate
  const date = record.timestamp.slice(0, 10); // YYYY-MM-DD
  const dailyDocId = `${record.model}_${date}`;
  const dailyRef = tokenUsageDaily.doc(dailyDocId);

  await dailyRef.set(
    {
      model: record.model,
      date,
      totalCalls: FieldValue.increment(1),
      promptTokens: FieldValue.increment(record.promptTokens),
      completionTokens: FieldValue.increment(record.completionTokens),
      totalTokens: FieldValue.increment(record.totalTokens),
      cachedTokens: FieldValue.increment(record.cachedTokens ?? 0),
      thoughtsTokens: FieldValue.increment(record.thoughtsTokens ?? 0),
      [`byRoute.${record.route}.calls`]: FieldValue.increment(1),
      [`byRoute.${record.route}.promptTokens`]: FieldValue.increment(record.promptTokens),
      [`byRoute.${record.route}.completionTokens`]: FieldValue.increment(record.completionTokens),
      [`byRoute.${record.route}.totalTokens`]: FieldValue.increment(record.totalTokens),
    },
    { merge: true }
  );
}

export async function getTokenUsageLogs(filters?: {
  model?: string;
  route?: string;
  from?: string;
  to?: string;
  page?: number;
  limit?: number;
}): Promise<{ records: TokenUsageRecord[]; total: number }> {
  let query = tokenUsage.orderBy("timestamp", "desc") as FirebaseFirestore.Query;

  if (filters?.model) {
    query = query.where("model", "==", filters.model);
  }
  if (filters?.route) {
    query = query.where("route", "==", filters.route);
  }
  if (filters?.from) {
    query = query.where("timestamp", ">=", filters.from);
  }
  if (filters?.to) {
    query = query.where("timestamp", "<=", filters.to);
  }

  const countSnap = await query.count().get();
  const total = countSnap.data().count;

  const page = filters?.page ?? 1;
  const limit = filters?.limit ?? 50;
  const offset = (page - 1) * limit;

  const snap = await query.offset(offset).limit(limit).get();
  const records = snap.docs.map((doc) => ({
    id: doc.id,
    ...doc.data(),
  })) as TokenUsageRecord[];

  return { records, total };
}

export async function getDailyUsageSummaries(
  from?: string,
  to?: string
): Promise<TokenUsageDailySummary[]> {
  let query = tokenUsageDaily.orderBy("date", "desc") as FirebaseFirestore.Query;

  if (from) {
    query = query.where("date", ">=", from);
  }
  if (to) {
    query = query.where("date", "<=", to);
  }

  const snap = await query.get();
  return snap.docs.map((doc) => ({
    ...doc.data(),
  })) as TokenUsageDailySummary[];
}

const knownModels = new Set<string>();

export async function ensureModelInCostConfig(model: string): Promise<void> {
  if (knownModels.has(model)) return;
  const docRef = db.collection("config").doc("token_costs");
  const doc = await docRef.get();
  if (doc.exists) {
    const data = doc.data() as TokenCostConfig;
    if (data.models?.[model]) {
      knownModels.add(model);
      return;
    }
  }
  // Add model with zero rates
  await docRef.set(
    {
      models: {
        [model]: {
          input: 0,
          cachedInput: 0,
          output: 0,
          thoughtsInput: 0,
        },
      },
      updatedAt: new Date().toISOString(),
    },
    { merge: true }
  );
  knownModels.add(model);
}

export async function getTokenCostConfig(): Promise<TokenCostConfig | null> {
  const doc = await db.collection("config").doc("token_costs").get();
  if (!doc.exists) return null;
  return doc.data() as TokenCostConfig;
}

export async function setTokenCostConfig(config: TokenCostConfig): Promise<void> {
  await db.collection("config").doc("token_costs").set(config);
}

export async function clearTokenUsage(): Promise<void> {
  const BATCH_LIMIT = 500;

  // Clear individual records
  const usageSnap = await tokenUsage.get();
  for (let i = 0; i < usageSnap.docs.length; i += BATCH_LIMIT) {
    const batch = db.batch();
    usageSnap.docs.slice(i, i + BATCH_LIMIT).forEach((doc) => batch.delete(doc.ref));
    await batch.commit();
  }

  // Clear daily summaries
  const dailySnap = await tokenUsageDaily.get();
  for (let i = 0; i < dailySnap.docs.length; i += BATCH_LIMIT) {
    const batch = db.batch();
    dailySnap.docs.slice(i, i + BATCH_LIMIT).forEach((doc) => batch.delete(doc.ref));
    await batch.commit();
  }
}

// ========== Config: LLM model assignments ==========

/** Deliberately NOT `config/llm` — that doc holds the API key and is replaced
 *  wholesale by `migrate-llm-config-to-firestore.ts` on every `--llm` deploy. */
export async function getLLMModelConfig(): Promise<LLMModelConfig | null> {
  const doc = await db.collection("config").doc("llm_models").get();
  if (!doc.exists) return null;
  return doc.data() as LLMModelConfig;
}

export async function setLLMModelConfig(config: LLMModelConfig): Promise<void> {
  await db.collection("config").doc("llm_models").set(config);
}

// ========== Config: Speaking & Writing ==========

export async function getSpeakingWritingConfig(): Promise<{
  outputSchema: Record<string, unknown>;
  prompts: Record<string, string>;
  useCases: Record<string, Record<string, Record<string, string>>>;
}> {
  const doc = await db.collection("config").doc("speaking_writing").get();
  if (!doc.exists) throw new Error("Missing config/speaking_writing in Firestore");
  const d = doc.data()!;
  return {
    outputSchema: d.outputSchema,
    prompts: d.prompts,
    useCases: d.useCases,
  };
}

// ========== Config: Translation ==========

export async function getTranslationConfig(): Promise<{
  decomposeSchema: Record<string, unknown>;
  decomposePrompts: Record<string, string>;
  translateSchema: Record<string, unknown>;
  translatePrompts: Record<string, string>;
}> {
  const doc = await db.collection("config").doc("translation").get();
  if (!doc.exists) throw new Error("Missing config/translation in Firestore");
  const d = doc.data()!;
  return {
    decomposeSchema: d.decomposeSchema,
    decomposePrompts: d.decomposePrompts,
    translateSchema: d.translateSchema,
    translatePrompts: d.translatePrompts,
  };
}

// ========== Config: Vocabulary ==========

export async function getVocabularyConfig(): Promise<{
  smartAddSchema: Record<string, unknown>;
  smartAddPrompts: Record<string, string>;
  segmentSchema: Record<string, unknown>;
  segmentPrompt: string;
}> {
  const doc = await db.collection("config").doc("vocabulary").get();
  if (!doc.exists) throw new Error("Missing config/vocabulary in Firestore");
  const d = doc.data()!;
  return {
    smartAddSchema: d.smartAddSchema,
    smartAddPrompts: d.smartAddPrompts,
    segmentSchema: d.segmentSchema,
    segmentPrompt: d.segmentPrompt,
  };
}

// ========== Config: Grammar ==========

export async function getGrammarConfig(): Promise<{
  smartAddSchema: Record<string, unknown>;
  smartAddPrompts: Record<string, string>;
}> {
  const doc = await db.collection("config").doc("grammar").get();
  if (!doc.exists) throw new Error("Missing config/grammar in Firestore");
  const d = doc.data()!;
  return {
    smartAddSchema: d.smartAddSchema,
    smartAddPrompts: d.smartAddPrompts,
  };
}

// ========== Config: Import (external-source article analysis) ==========

export async function getImportConfig(): Promise<{
  analyzeSchema: Record<string, unknown>;
  analyzePrompts: Record<string, string>;
}> {
  const doc = await db.collection("config").doc("import").get();
  if (!doc.exists) throw new Error("Missing config/import in Firestore");
  const d = doc.data()!;
  return {
    analyzeSchema: d.analyzeSchema,
    analyzePrompts: d.analyzePrompts,
  };
}

export async function getGrammarSettings(): Promise<GrammarSettings | null> {
  const doc = await db.collection("config").doc("grammar_settings").get();
  if (!doc.exists) return null;
  return doc.data() as GrammarSettings;
}

export async function setGrammarSettings(settings: GrammarSettings): Promise<void> {
  await db.collection("config").doc("grammar_settings").set(settings);
}

// ========== Word Groups ==========

function docToWordGroup(doc: FirebaseFirestore.DocumentSnapshot): WordGroup {
  const d = doc.data()!;
  return {
    id: d.id as string,
    language: d.language as string,
    name: d.name as string,
    wordIds: (d.wordIds ?? []) as string[],
    createdAt: d.createdAt as string,
    order: typeof d.order === "number" ? d.order : undefined,
    // Only "B" is ever persisted — a missing field means category A, so pre-existing
    // groups become Group A with zero migration.
    ...(d.category === "B" ? { category: "B" as const } : {}),
  };
}

/**
 * Category-A group PRIORITY order — and, being the same array, the display order of
 * every group list. Index 0 is the highest priority.
 *
 * An explicit `order` (only `reorderWordGroups` writes it) wins. Without one — a
 * language nobody has ever dragged — the NEWEST group comes first: the group you
 * just created is the lesson you are filling, so it is both the default add target
 * (`frontend/src/types.ts:defaultWordGroup`) and the group that
 * `normalizeWordGroupMembership` files ungrouped words into, until you drag
 * something above it. A group with no `order` still sorts after every group that
 * HAS one: a stated priority beats an implied one.
 */
function compareWordGroups(a: WordGroup, b: WordGroup): number {
  const ao = a.order ?? Number.MAX_SAFE_INTEGER;
  const bo = b.order ?? Number.MAX_SAFE_INTEGER;
  if (ao !== bo) return ao - bo;
  return b.createdAt.localeCompare(a.createdAt); // newest first
}

export async function getWordGroups(language: string, legacy = false): Promise<WordGroup[]> {
  const snap = await wordGroups.where("language", "==", language).get();
  const groups = snap.docs.map(docToWordGroup).sort(compareWordGroups);
  if (language !== "chinese" || legacy) return groups;
  const wordIds = await readChineseGroupBIds(db, "word", chineseGroupBMemberIds(snap.docs, "wordIds", "B"));
  return [...groups.filter(group => group.category !== "B"), { ...chineseGroupB, wordIds }];
}

export async function getWordGroup(groupId: string): Promise<WordGroup | null> {
  if (groupId === CHINESE_GROUP_B_ID) {
    return (await getWordGroups("chinese")).find(group => group.id === groupId)!;
  }
  const doc = await wordGroups.doc(groupId).get();
  if (!doc.exists) return null;
  const group = docToWordGroup(doc);
  if (group.language !== "chinese" || group.category !== "B") return group;
  return { ...(await getWordGroup(CHINESE_GROUP_B_ID))!, id: groupId };
}

function guardChineseGroupBGroupDocument(groupId: string, group: FirebaseFirestore.DocumentSnapshot) {
  if (groupId === CHINESE_GROUP_B_ID || (group.data()?.language === "chinese" && group.data()?.category === "B")) {
    throw new ChineseGroupBError("Chinese Group B has no groups to rename or delete");
  }
}

async function guardChineseGroupBGroupChange(groups: FirebaseFirestore.CollectionReference, id: string) {
  guardChineseGroupBGroupDocument(id, await groups.doc(id).get());
}

async function isStoredChineseGroupBAlias(groups: FirebaseFirestore.CollectionReference, id: string) {
  if (id === CHINESE_GROUP_B_ID) return true;
  const group = (await groups.doc(id).get()).data();
  return group?.language === "chinese" && group.category === "B";
}

export async function createWordGroup(
  language: string,
  name: string,
  category?: GroupCategory
): Promise<WordGroup> {
  if (language === "chinese" && category === "B") return (await getWordGroup(CHINESE_GROUP_B_ID))!;
  const existingGroups = (await getWordGroups(language, true)).filter(group => language !== "chinese" || group.category !== "B");
  const id = `${language}_${Date.now()}${Math.random().toString(36).slice(2, 6)}`;
  const group: WordGroup = {
    id,
    language,
    name,
    wordIds: [],
    createdAt: new Date().toISOString(),
    ...(existingGroups.some((existingGroup) => existingGroup.order !== undefined)
      ? {
          // min-1, i.e. the TOP of the priority order: a new group is the lesson
          // you are about to fill, so it becomes the default add target and the
          // normalize absorb target — the same thing the newest-first `createdAt`
          // fallback in `compareWordGroups` says for a never-reordered language.
          // Not `existingGroups.length`: after a delete, length collides with a
          // surviving order (0,1,2 → delete the middle → the next create was also
          // handed 2). min-1 is strictly below every existing value, so it cannot
          // collide. Negative values are fine and transient — `reorderWordGroups`
          // renumbers 0..n-1 on the next drag.
          order:
            Math.min(
              ...existingGroups
                .map((g) => g.order)
                .filter((o): o is number => typeof o === "number"),
            ) - 1,
        }
      : {}),
    ...(category === "B" ? { category: "B" as const } : {}),
  };
  if (language === "english") {
    await db.runTransaction(async tx => {
      const gate = await tx.get(db.collection("config").doc("english_vocabulary"));
      if (gate.data()?.ready !== true) throw Object.assign(new Error("English vocabulary is unavailable"), { statusCode: 503 });
      tx.create(wordGroups.doc(id), group);
    });
  } else {
    await wordGroups.doc(id).set(group);
  }
  return group;
}

export async function updateWordGroup(groupId: string, patch: { name?: string }): Promise<WordGroup> {
  await guardChineseGroupBGroupChange(wordGroups, groupId);
  await wordGroups.doc(groupId).update(patch);
  const updated = await wordGroups.doc(groupId).get();
  return docToWordGroup(updated);
}

export async function reorderWordGroups(language: string, groupIds: string[]): Promise<WordGroup[]> {
  const stored = await getWordGroups(language, true);
  const groups = language === "chinese" ? stored.filter(group => group.category !== "B") : stored;
  if (language === "chinese") {
    const aliases = new Set([CHINESE_GROUP_B_ID, ...stored.filter(group => group.category === "B").map(group => group.id)]);
    groupIds = groupIds.filter(id => !aliases.has(id));
  }
  const existingIds = new Set(groups.map((group) => group.id));
  if (
    groupIds.length !== groups.length
    || new Set(groupIds).size !== groupIds.length
    || groupIds.some((id) => !existingIds.has(id))
  ) {
    throw new Error("Group order must contain every group exactly once");
  }

  const batch = db.batch();
  groupIds.forEach((id, order) => batch.update(wordGroups.doc(id), { order }));
  await batch.commit();

  const byId = new Map(groups.map((group) => [group.id, group]));
  const ordered = groupIds.map((id, order) => ({ ...byId.get(id)!, order }));
  if (language !== "chinese") return ordered;
  return [...ordered, (await getWordGroup(CHINESE_GROUP_B_ID))!];
}

export async function deleteWordGroup(groupId: string): Promise<void> {
  const doc = await wordGroups.doc(groupId).get();
  guardChineseGroupBGroupDocument(groupId, doc);
  await wordGroups.doc(groupId).delete();
  if (!doc.exists) return;
  const data = doc.data()!;
  const memberIds: string[] = data.wordIds ?? [];
  // Deleting an A group orphans every member the same way a remove does (words
  // are A-exclusive, so for them it is every member): strip the ones now in no
  // A group from the B sets. Best-effort after the committed delete, same
  // contract as modifyWordGroupMembers.
  if (data.category !== "B" && memberIds.length > 0) {
    try {
      await removeOrphanedWordsFromCategoryBGroups(data.language as string, memberIds);
    } catch (err) {
      console.error(`[deleteWordGroup] post-delete B-strip failed for group ${groupId}:`, err);
    }
  }
}

export async function modifyWordGroupMembers(
  groupId: string,
  wordIds: string[],
  action: "add" | "remove"
): Promise<WordGroup> {
  if (await isStoredChineseGroupBAlias(wordGroups, groupId)) {
    await changeChineseGroupB("word", wordIds, action === "add");
    return (await getWordGroup(CHINESE_GROUP_B_ID))!;
  }
  // One group write plus at most 400 word timestamp writes stays below Firestore's
  // 500-write transaction limit. De-duplication also prevents a repeated id within
  // one request from being mistaken for two additions.
  const MEMBER_MUTATION_CHUNK = 400;
  const uniqueWordIds = [...new Set(wordIds)];
  const chunks = uniqueWordIds.length > 0
    ? Array.from({ length: Math.ceil(uniqueWordIds.length / MEMBER_MUTATION_CHUNK) }, (_, index) =>
        uniqueWordIds.slice(index * MEMBER_MUTATION_CHUNK, (index + 1) * MEMBER_MUTATION_CHUNK)
      )
    : [[]];
  let group: WordGroup | null = null;

  for (const chunk of chunks) {
    group = await db.runTransaction(async (tx) => {
      const ref = wordGroups.doc(groupId);
      const doc = await tx.get(ref);
      if (!doc.exists) throw new GroupNotFoundError(`Group '${groupId}' not found`);
      const data = doc.data()!;
      const current: string[] = data.wordIds ?? [];
      const { next, newlyAdded } = applyWordGroupMemberAction(current, chunk, action);

      // Validate live members inside the transaction so deletion cannot race a membership add.
      const wordDocs = newlyAdded.length > 0
        ? await Promise.all(newlyAdded.map((id) => tx.get(words.doc(id))))
        : [];
      if (action === 'add' && wordDocs.some(d => !d.exists || d.data()!.language !== data.language)) throw new GroupNotFoundError('Word not found in group language');
      tx.update(ref, { wordIds: next });
      if (action === "add" && newlyAdded.length > 0) {
        const timestampField = data.category === "B" ? "addedToGroupBAt" : "addedToGroupAAt";
        const addedAt = new Date().toISOString();
        wordDocs.forEach((wordDoc, index) => {
          if (wordDoc.exists && wordDoc.data()!.language === data.language) {
            tx.update(words.doc(newlyAdded[index]), { [timestampField]: addedAt });
          }
        });
      }

      return {
        id: data.id as string,
        language: data.language as string,
        name: data.name as string,
        wordIds: next,
        createdAt: data.createdAt as string,
        order: typeof data.order === "number" ? data.order as number : undefined,
        ...(data.category === "B" ? { category: "B" as const } : {}),
      };
    });
  }

  // The loop always runs once, including for an empty id list.
  const updatedGroup = group!;

  // Category A is EXCLUSIVE: adding a word to an A group MOVES it there. The A
  // groups are the lesson structure — a partition of the library, not overlapping
  // tags — so a word that reappears in a later lesson belongs to that lesson only.
  // Category B is untouched: a B group is the not-yet-memorized subset drawn ON TOP
  // of A, and several of them may hold the same word.
  //
  // Existing-word membership changes (queue recovery, the group picker, the word
  // editor and article imports) use this function. New smart-add registrations
  // create exactly one A membership in their word/index/group transaction.
  if (action === "add" && updatedGroup.category !== "B" && uniqueWordIds.length > 0) {
    try {
      await removeWordsFromOtherCategoryAGroups(updatedGroup.language, uniqueWordIds, updatedGroup.id);
    } catch (err) {
      // The add above is already committed, so a throw here must not turn the
      // route into a failure the client would retry — the response has to
      // report the add truthfully. The leftover state is "word in two A
      // groups", which the next add self-repairs and
      // scripts/dedupe-word-group-membership.ts sweeps in bulk.
      console.error(`[modifyWordGroupMembers] post-add A-move failed for group ${updatedGroup.id} (self-healing):`, err);
    }
  }
  // The REMOVE side of the same invariant: a category-B group is the
  // not-yet-memorized SUBSET of the A structure, so a word that just left its
  // last category-A group must leave every B set too. The helper re-checks
  // remaining A membership from a fresh read, so a move (whose add committed
  // first) keeps B intact.
  if (action === "remove" && updatedGroup.category !== "B" && uniqueWordIds.length > 0) {
    try {
      await removeOrphanedWordsFromCategoryBGroups(updatedGroup.language, uniqueWordIds);
    } catch (err) {
      // Same contract as the add branch: the remove is committed, so this
      // cleanup must not fail the route. The leftover is a stranded B
      // membership — unlike the two-A-groups race it does NOT self-heal, but
      // every in-app remove funnels through here, so the window is a lost
      // request, not a code path.
      console.error(`[modifyWordGroupMembers] post-remove B-strip failed for group ${updatedGroup.id}:`, err);
    }
  }
  return updatedGroup;
}

/**
 * Drop `wordIds` from every category-A group of `language` except `keepGroupId`.
 * Returns the affected group IDs.
 *
 * Deliberately outside the caller's transaction, mirroring
 * `removeWordFromCategoryBGroups`: Firestore requires all of a transaction's reads
 * before its first write, while "which other A groups hold this word" is only
 * knowable after the target group's document has been read. Losing the race with a
 * concurrent add leaves a word in two groups — which the next add repairs on its
 * own, and which `scripts/dedupe-word-group-membership.ts` sweeps in bulk.
 */
export async function removeWordsFromOtherCategoryAGroups(
  language: string,
  wordIds: string[],
  keepGroupId: string
): Promise<string[]> {
  const ids = new Set(wordIds);
  const groups = await getWordGroups(language);
  const affected = groups.filter(
    (g) => g.id !== keepGroupId && g.category !== "B" && g.wordIds.some((id) => ids.has(id))
  );
  if (affected.length === 0) return [];
  const batch = db.batch();
  for (const g of affected) {
    // arrayRemove, not a filtered-array overwrite: the read above is stale by
    // the time this commits, and writing the whole array back would erase a
    // word concurrently added to `g` (lost update, worse than the documented
    // two-groups race). The read only SELECTS the affected groups; removing a
    // non-member is a no-op, so the staleness is harmless here.
    batch.update(wordGroups.doc(g.id), { wordIds: FieldValue.arrayRemove(...wordIds) });
  }
  await batch.commit();
  return affected.map((g) => g.id);
}

/** Drop `wordId` from every category-B group of `language`. Returns the affected group IDs. */
export async function removeWordFromCategoryBGroups(
  language: string,
  wordId: string
): Promise<string[]> {
  if (language === "chinese") {
    return await changeChineseGroupB("word", [wordId], false) ? [CHINESE_GROUP_B_ID] : [];
  }
  const groups = await getWordGroups(language);
  const affected = groups.filter((g) => g.category === "B" && g.wordIds.includes(wordId));
  if (affected.length === 0) return [];
  const batch = db.batch();
  for (const g of affected) {
    // arrayRemove — see removeWordsFromOtherCategoryAGroups for why a
    // filtered-array overwrite from this stale read would lose concurrent adds.
    batch.update(wordGroups.doc(g.id), { wordIds: FieldValue.arrayRemove(wordId) });
  }
  await batch.commit();
  return affected.map((g) => g.id);
}

/**
 * Drop those of `wordIds` that belong to NO category-A group of `language` from
 * every category-B group. Returns the affected group IDs.
 *
 * The REMOVE side of the B ⊆ A invariant: a category-B group is the
 * not-yet-memorized subset drawn on top of the A structure, so a word leaving its
 * last A group must leave the B sets with it. Remaining A membership is re-checked
 * from a fresh read rather than stripping unconditionally — a word moved between A
 * groups keeps its B sets, legacy duplicate A memberships are handled, and the same
 * rule works for grammar, where multiple A memberships are legal.
 *
 * Deliberately outside the caller's transaction, mirroring
 * `removeWordsFromOtherCategoryAGroups` — but note the race direction differs:
 * losing a race with a concurrent A-add wrongly strips B, and nothing re-adds B on
 * its own. Acceptable because removing a word from its A group is a rare deliberate
 * gesture, and the in-app "move between A groups" paths sequence their add before
 * their remove so this read sees the new membership.
 */
export async function removeOrphanedWordsFromCategoryBGroups(
  language: string,
  wordIds: string[]
): Promise<string[]> {
  if (language === "chinese") {
    return await changeChineseGroupB("word", wordIds, false, { orphanCleanup: true }) ? [CHINESE_GROUP_B_ID] : [];
  }
  const groups = await getWordGroups(language);
  const stillInA = new Set<string>();
  for (const g of groups) {
    if (g.category === "B") continue;
    for (const id of g.wordIds) stillInA.add(id);
  }
  const orphaned = new Set(wordIds.filter((id) => !stillInA.has(id)));
  if (orphaned.size === 0) return [];
  const affected = groups.filter(
    (g) => g.category === "B" && g.wordIds.some((id) => orphaned.has(id))
  );
  if (affected.length === 0) return [];
  const batch = db.batch();
  for (const g of affected) {
    // arrayRemove — see removeWordsFromOtherCategoryAGroups for why a
    // filtered-array overwrite from this stale read would lose concurrent adds.
    batch.update(wordGroups.doc(g.id), { wordIds: FieldValue.arrayRemove(...orphaned) });
  }
  await batch.commit();
  return affected.map((g) => g.id);
}

/** Firestore caps a WriteBatch at 500 ops (same constant as `scripts/`). */
const NORMALIZE_MAX_BATCH = 400;
/** Elements per array transform, so one write payload stays small. */
const NORMALIZE_ARRAY_CHUNK = 2_000;
/**
 * Refuse to drive one group document toward Firestore's 1 MiB limit. Word ids run
 * ~11-13 bytes each, so the true ceiling is ~80k; stop well short, because this is
 * the one operation that deliberately concentrates every ungrouped word into a
 * single document.
 */
const NORMALIZE_MAX_GROUP_WORD_IDS = 20_000;

/**
 * Enforce "one word = exactly one category-A group" over a whole language, using the
 * user's group PRIORITY (`compareWordGroups`) to decide which membership survives:
 *
 *  - a word in several A groups is kept in the highest-priority one and dropped from
 *    the rest;
 *  - a word in no A group at all — including one that only sits in a Group B set,
 *    which violates the "a B item is always also in A" invariant — is added to the
 *    top-priority group;
 *  - category B is never touched.
 *
 * This is `scripts/dedupe-word-group-membership.ts` driven by user intent instead of
 * `createdAt`, plus the ungrouped sweep, reachable from the UI. Idempotent: a second
 * run reports zero changes, which is what makes every race below self-healing.
 *
 * Dangling ids (a word deleted long ago) are NOT pruned here — `deleteWord` now strips
 * membership in the same batch as the delete, and the backlog belongs to
 * `scripts/sweep-dangling-group-members.ts`. A dangling id in `claimed` is harmless:
 * `toAdd` is computed as `liveIds - claimed`, so it can only ever fail to add a word
 * that does not exist.
 *
 * NO cache invalidation is needed and none should be added: `wordFiltersCache` holds
 * topics/levels read off WORD documents, `updateLanguageMeta` tracks word
 * counts, and neither is affected by group membership. Group member counts are not
 * cached anywhere — the UI reads `wordIds.length` off the documents this returns.
 */
export async function normalizeWordGroupMembership(
  language: string,
  opts: { dryRun?: boolean } = {}
): Promise<GroupNormalizeResult> {
  // READ ORDER IS LOAD-BEARING — do NOT collapse these two into a Promise.all.
  //
  // Groups first, then words. A word created BETWEEN the two reads is then absent
  // from the group snapshot but present in `liveIds`, so it reads as "ungrouped":
  // it gets added to the top group while its real add lands too, leaving a transient
  // duplicate membership that the next add, a re-run, or the dedupe script repairs.
  //
  // Reading words first would invert that into data loss: the same word would be in
  // a later group snapshot and absent from `liveIds`, so it would read as a deleted
  // word's leftover and be removed from the group it had just been added to.
  const groups = await getWordGroups(language);
  const aGroups = groups.filter((g) => g.category !== "B");
  const liveIds = new Set(await getAllWordIds(language));

  if (aGroups.length === 0) {
    return {
      language,
      applied: false,
      groupCount: 0,
      topGroup: null,
      totalWords: liveIds.size,
      movedWords: 0,
      addedWords: 0,
      unchangedGroups: 0,
      changes: [],
    };
  }

  // ONE pass in priority order. `getWordGroups` already sorted, so "the first group
  // that claims a word" IS "the highest-priority group holding it" — no per-word
  // scoring, no second sort.
  const claimed = new Set<string>();
  const movedWordIds = new Set<string>();
  const toRemove = new Map<string, string[]>();

  for (const g of aGroups) {
    const remove: string[] = [];
    for (const wid of g.wordIds) {
      if (claimed.has(wid)) {
        // A lower-priority duplicate. Note `claimed` only ever holds ids seen in an
        // EARLIER group, so a value repeated inside this same group's array is not
        // collected — `arrayRemove` deletes every copy of a value and would take the
        // keeper with it. Set-union writes mean that state should not arise, and if
        // it does it only inflates a count until the next add normalizes it.
        remove.push(wid);
        movedWordIds.add(wid);
      } else {
        claimed.add(wid);
      }
    }
    if (remove.length > 0) toRemove.set(g.id, remove);
  }

  const top = aGroups[0];
  // Sorted so a re-run produces byte-identical writes.
  const toAdd = [...liveIds].filter((id) => !claimed.has(id)).sort();

  const changes: GroupNormalizeChange[] = [];
  aGroups.forEach((g, priority) => {
    const removedCount = toRemove.get(g.id)?.length ?? 0;
    const addedCount = g.id === top.id ? toAdd.length : 0;
    if (removedCount === 0 && addedCount === 0) return;
    changes.push({
      groupId: g.id,
      name: g.name,
      priority,
      removedCount,
      addedCount,
      before: g.wordIds.length,
      after: g.wordIds.length - removedCount + addedCount,
    });
  });

  const result: GroupNormalizeResult = {
    language,
    applied: false,
    groupCount: aGroups.length,
    topGroup: { id: top.id, name: top.name },
    totalWords: liveIds.size,
    movedWords: movedWordIds.size,
    addedWords: toAdd.length,
    unchangedGroups: aGroups.length - changes.length,
    changes,
  };

  if (opts.dryRun || changes.length === 0) return result;

  const projectedTop = top.wordIds.length - (toRemove.get(top.id)?.length ?? 0) + toAdd.length;
  if (projectedTop > NORMALIZE_MAX_GROUP_WORD_IDS) {
    throw new Error(
      `Top-priority group '${top.name}' would hold ${projectedTop} words, over the `
      + `${NORMALIZE_MAX_GROUP_WORD_IDS} limit. Split it, or move a smaller group to the top first.`
    );
  }

  // Phase 1 — removals. Array transforms, not filtered-array overwrites: the reads
  // above are already stale, and a whole-array write would erase anything added
  // concurrently (see removeWordsFromOtherCategoryAGroups).
  let batch = db.batch();
  let ops = 0;
  for (const [groupId, ids] of toRemove) {
    for (let s = 0; s < ids.length; s += NORMALIZE_ARRAY_CHUNK) {
      batch.update(wordGroups.doc(groupId), {
        wordIds: FieldValue.arrayRemove(...ids.slice(s, s + NORMALIZE_ARRAY_CHUNK)),
      });
      if (++ops >= NORMALIZE_MAX_BATCH) {
        await batch.commit();
        batch = db.batch();
        ops = 0;
      }
    }
  }
  if (ops > 0) await batch.commit();

  // Phase 2 — the top group's additions, in their own commits. A batch must not carry
  // two writes for one document, and the top group may need both a removal above and
  // an addition here.
  // Each newly admitted word is also timestamped as a real Group-A addition.
  // Keep one group write + word writes under the batch cap and commit them together.
  const normalizeAddedAt = new Date().toISOString();
  const NORMALIZE_ADD_CHUNK = NORMALIZE_MAX_BATCH - 1;
  for (let s = 0; s < toAdd.length; s += NORMALIZE_ADD_CHUNK) {
    const ids = toAdd.slice(s, s + NORMALIZE_ADD_CHUNK);
    const addBatch = db.batch();
    addBatch.update(wordGroups.doc(top.id), {
      wordIds: FieldValue.arrayUnion(...ids),
    });
    for (const id of ids) {
      addBatch.update(words.doc(id), { addedToGroupAAt: normalizeAddedAt });
    }
    await addBatch.commit();
  }

  return { ...result, applied: true, groups: await getWordGroups(language) };
}

// ========== Import Sessions ==========

// Auto-ID docs rather than one-per-language: a user can have several articles
// paused at once, so this follows the translation_history pattern, not the
// singleton-per-language quiz/speaking session pattern.
const importSessions = db.collection("import_sessions");

export async function createImportIngestion(session: Omit<ImportSession, 'id'>, ingestionId: string, digest: string): Promise<{ session: ImportSession; created: boolean }> {
  const receiptRef = db.collection('import_ingestion_receipts').doc(ingestionKey(session.language, ingestionId));
  const newRef = importSessions.doc();
  return db.runTransaction(async tx => {
    const receipt = await tx.get(receiptRef);
    if (receipt.exists) {
      const data = receipt.data()!;
      if (data.digest !== digest) throw new ImportCheckpointError(409, 'This ingestion ID was already used with different inputs.');
      const saved = await tx.get(importSessions.doc(data.sessionId));
      if (!saved.exists) throw new ImportCheckpointError(410, 'This source was deleted. Start a new import explicitly.');
      return { session: { id: saved.id, ...saved.data() } as ImportSession, created: false };
    }
    tx.set(newRef, session);
    tx.set(receiptRef, { sessionId: newRef.id, digest, expiresAt: Date.now() + 7 * 86400000 });
    return { session: { id: newRef.id, ...session }, created: true };
  });
}

export async function saveImportSession(
  session: Omit<ImportSession, "id">
): Promise<ImportSession> {
  const docRef = importSessions.doc();
  await docRef.set(session);
  return { id: docRef.id, ...session };
}

export async function getImportSessions(language?: string): Promise<ImportSession[]> {
  const snap = language
    ? await importSessions.where("language", "==", language).get()
    : await importSessions.get();
  const items = snap.docs.map((d) => ({ id: d.id, ...d.data() } as ImportSession));
  // In-memory sort avoids a composite index on language + updatedAt.
  return items.sort((a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? ""));
}

export async function getImportSession(sessionId: string): Promise<ImportSession | null> {
  const doc = await importSessions.doc(sessionId).get();
  if (!doc.exists) return null;
  return { id: doc.id, ...doc.data() } as ImportSession;
}

/** Recheck the article, exact word index and destinations in the same write transaction. */
export async function registerChineseArticleWord(input: ChineseArticleRegistrationInput) {
  const language = "chinese";
  let newWordId: Promise<string> | undefined;
  let newExampleId: Promise<string> | undefined;
  const result = await db.runTransaction(async tx => {
    const document = await tx.get(importSessions.doc(input.sessionId));
    const session = document.exists ? { ...document.data(), id: document.id } as ImportSession : null;
    const { sentence, analysis, word } = selectChineseArticleOccurrence(session, input);
    const term = word.lemma.trim();
    const index = wordIndex.doc(wordIndexDocId(language, term));
    const [indexDoc, groupsSnapshot] = await Promise.all([
      tx.get(index), tx.get(wordGroups.where("language", "==", language)),
    ]);
    const groups = groupsSnapshot.docs.map(docToWordGroup);
    const entry = indexDoc.data() as WordIndexEntry | undefined;
    const existingDoc = entry?.term === term ? await tx.get(words.doc(entry.id)) : undefined;
    const existing = existingDoc && wordEntryIsLive(entry!, existingDoc) && existingDoc.data()?.language === language
      ? existingDoc.data()! : undefined;
    const { a, inGroupB } = resolveWordRegistrationGroups(language, groups, {
      ...input, inGroupB: input.destination === "B",
    });
    const now = new Date().toISOString();
    if (existing && existingDoc) {
      const id = existingDoc.id;
      const definitions = normalizeWordDefinitions(existing);
      const reading = citationReading(word);
      const compatible = !!reading && definitions.some(definition =>
        (definition.pinyins?.length ? definition.pinyins : [existing.transliteration ?? existing.pinyin]).includes(reading) &&
        Object.entries(word.definitions).some(([lang, gloss]) => gloss?.trim() && definition.text[lang]?.trim() === gloss.trim()) &&
        Object.entries(word.definitions).every(([lang, gloss]) => !gloss?.trim() || !definition.text[lang]?.trim() ||
          definition.text[lang].trim() === gloss.trim()));
      const version = `${id}:${existingDoc.updateTime?.seconds}:${existingDoc.updateTime?.nanoseconds}`;
      if ((!compatible || input.reuseVersion) && input.reuseVersion !== version) {
        return { status: "reuse-required" as const, version, reading: existing.transliteration ?? existing.pinyin,
          definitions: definitions.map(({ text, pinyins }) => ({ text, pinyins })) };
      }
      const homes = groups.filter(group => group.category !== "B" && group.wordIds.includes(id));
      const home = (input.destination === "B" || !input.groupIds?.length) && homes.length ? homes[0] : a;
      if (!home.wordIds.includes(id)) tx.update(wordGroups.doc(home.id), { wordIds: FieldValue.arrayUnion(id) });
      for (const old of homes) {
        if (old.id !== home.id) tx.update(wordGroups.doc(old.id), { wordIds: FieldValue.arrayRemove(id) });
      }
      const wasInB = hasChineseGroupB(existing.inGroupB, groups.some(group => group.category === "B" && group.wordIds.includes(id)));
      const stamps = {
        ...(!homes.length ? { addedToGroupAAt: now } : {}),
        ...(inGroupB && !wasInB ? chineseGroupBPatch("word", false, true) : {}),
      };
      if (Object.keys(stamps).length) tx.update(existingDoc.ref, stamps);
      return { status: "reused" as const, id, term, groupIds: [home.id, ...(inGroupB ? [CHINESE_GROUP_B_ID] : [])] };
    }

    if (input.reuseVersion) throw new ChineseArticleSelectionError("The existing entry was removed. Reload the article and choose the word again.");
    const prepared = prepareChineseArticleWord(sentence.text, analysis, word);
    if (!prepared.ok) return { status: "incomplete" as const, missing: prepared.missing };
    const { example, definitions, transliteration, topics } = prepared;
    const exampleIndex = exampleSentenceIndex.doc(exampleSentenceIndexId(language, example.sentence));
    const priorId = (await tx.get(exampleIndex)).data()?.exampleId;
    const priorDoc = typeof priorId === "string" ? await tx.get(exampleSentences.doc(priorId)) : undefined;
    const prior = priorDoc?.data() as ExampleSentence | undefined;
    const shared = prior?.sentence === example.sentence && prior.language === language ? prior : undefined;
    const segments = shared?.segments?.length ? shared.segments : example.segments;
    const terms = [...new Set(segments.map(segment => segment.text).filter(isLookupableTerm))];
    const links = new Map<string, FirebaseFirestore.DocumentSnapshot>();
    for (let i = 0; i < terms.length; i += 100) {
      const refs = terms.slice(i, i + 100).map(text => wordIndex.doc(wordIndexDocId(language, text)));
      const candidates = (await tx.getAll(...refs)).flatMap(doc => {
        const hit = doc.data() as WordIndexEntry | undefined;
        return hit ? [hit] : [];
      });
      const ids = [...new Set(candidates.map(candidate => candidate.id))];
      if (!ids.length) continue;
      const documents = await tx.getAll(...ids.map(id => words.doc(id)));
      const byId = new Map(documents.map(doc => [doc.id, doc]));
      for (const candidate of candidates) {
        const doc = byId.get(candidate.id)!;
        if (wordEntryIsLive(candidate, doc) && doc.data()?.language === language) links.set(candidate.term, doc);
      }
    }
    const [id, exampleId] = await Promise.all([
      newWordId ??= getNextWordId(language),
      shared ? priorDoc!.id : newExampleId ??= getNextExampleId(language),
    ]);
    const linkedSegments = segments.map(segment => {
      const linkedId = segment.id ?? (segment.text === term ? id : links.get(segment.text)?.id);
      return linkedId ? { ...segment, id: linkedId } : segment;
    });
    const translation = typeof shared?.translation === "string" && shared.translation.trim() ? shared.translation : {
      ...example.translation, ...Object.fromEntries(Object.entries(typeof shared?.translation === "object" ? shared.translation : {})
        .filter(([, value]) => value?.trim())),
    };
    tx.set(exampleSentences.doc(exampleId), { language, sentence: example.sentence, translation, segments: linkedSegments }, { merge: true });
    if (!shared) tx.set(exampleIndex, { exampleId });
    const linkedIds = new Set(linkedSegments.map(segment => segment.id));
    for (const doc of new Set(links.values())) {
      if (linkedIds.has(doc.id)) tx.update(doc.ref, { appearsInIds: FieldValue.arrayUnion(exampleId) });
    }
    tx.create(words.doc(id), {
      language, term, ...(transliteration ? { transliteration } : {}), topics: [...topics],
      definitions: assignDefinitionExamples(definitions, [0], [exampleId]),
      exampleIds: [exampleId], appearsInIds: [exampleId], addedToGroupAAt: now,
      ...(inGroupB ? chineseGroupBPatch("word", false, true) : {}),
    });
    tx.set(index, { language, term, id, level: "", transliteration: transliteration ?? "" });
    tx.update(wordGroups.doc(a.id), { wordIds: FieldValue.arrayUnion(id) });
    return { status: "created" as const, id, term, groupIds: [a.id, ...(inGroupB ? [CHINESE_GROUP_B_ID] : [])] };
  });
  if (result.status === "created") {
    await updateLanguageMeta(language);
    invalidateWordFiltersCache(language);
  }
  return result;
}

export async function updateImportSession(
  sessionId: string,
  updates: Partial<Omit<ImportSession, "id" | "language" | "createdAt">>
): Promise<ImportSession | null> {
  const ref = importSessions.doc(sessionId);
  const doc = await ref.get();
  if (!doc.exists) return null;
  const clean = Object.fromEntries(Object.entries(updates).filter(([, v]) => v !== undefined));
  // `items` is replaced wholesale rather than merged: a merge would leave deleted
  // rows behind, since Firestore merges arrays by replacement only at the top level.
  await ref.set({ ...clean, updatedAt: new Date().toISOString() }, { merge: true });
  const after = await ref.get();
  return { id: after.id, ...after.data() } as ImportSession;
}

export async function deleteImportSession(sessionId: string): Promise<boolean> {
  const deleted = await db.runTransaction(async tx => {
    const ref = importSessions.doc(sessionId), jref = db.collection("import_analysis_jobs").doc(sessionId);
    const [doc, job] = await Promise.all([tx.get(ref), tx.get(jref)]);
    if (!doc.exists) return false;
    if (job.exists) tx.update(jref, { state: "cancelled", generation: (job.data()!.generation ?? 0) + 1, nextWakeAt: Number.MAX_SAFE_INTEGER, cleanupAt: Date.now() + 7 * 86400000 });
    tx.delete(ref); return true;
  });
  if (deleted) await db.recursiveDelete(importSessions.doc(sessionId));
  return deleted;
}

export { db };

/** Session read/modify/write guard shared with mixed answer transactions. */
export async function mutateCombinedQuizSession<T>(
  key: string, mutate: (session: CombinedQuizSession | null) => Promise<T>,
): Promise<T> {
  return db.runTransaction(async tx => {
    const ref = combinedQuizSessions.doc(key);
    const doc = await tx.get(ref);
    const session = doc.exists ? normalizeQuizSitting({ ...doc.data(), sessionId: doc.id } as CombinedQuizSession) : null;
    const result = await mutate(session);
    if (session) {
      const { sessionId: _, ...data } = session;
      tx.set(ref, { ...data, questions: slimCombinedQuestions(session.questions) });
    }
    return result;
  });
}

export class MixedOperationError extends Error {
  constructor(public statusCode: number, message: string) { super(message); }
}

/** Group removal, grade, progress and retry receipt either all commit or none do. */
export async function commitMixedQuizOperation(
  key: string, input: MixedOperation & { startedAt: string; operationId: string },
): Promise<CombinedQuizSession> {
  return db.runTransaction(async tx => {
    const ref = combinedQuizSessions.doc(key);
    const receipt = ref.collection("operations").doc(input.operationId);
    const [doc, prior] = await tx.getAll(ref, receipt);
    if (!doc.exists) throw new MixedOperationError(404, "No mixed quiz session found");
    const session = normalizeQuizSitting({ ...doc.data(), sessionId: doc.id } as CombinedQuizSession);
    if (session.startedAt !== input.startedAt) throw new MixedOperationError(409, "The quiz session has been replaced");
    const signature = JSON.stringify([input.startedAt, input.kind, input.refId, input.correct ?? null, !!input.removeFromGroupB]);
    if (prior.exists) {
      if (prior.data()!.signature !== signature) throw new MixedOperationError(409, "Operation ID reused for a different answer");
      return session;
    }
    if (session.language === "english") throw new MixedOperationError(409, "English quiz items are unavailable");
    if (session.reviewState?.status === "active") throw new MixedOperationError(409, "Finish the active review first");
    if (session.status === "completed") throw new MixedOperationError(409, "Session already completed");
    if (!session.questions.some(q => q.userCorrect === undefined && q.kind === input.kind &&
      (q.kind === "word" ? q.wordId : q.grammarId) === input.refId)) {
      throw new MixedOperationError(409, "Question is no longer pending");
    }
    const needsGroups = input.removeFromGroupB || !session.mixedScope?.wordB || !session.mixedScope?.grammarB;
    const [wgDocs, ggDocs] = needsGroups ? await Promise.all([
      tx.get(wordGroups.where("language", "==", session.language)),
      tx.get(grammarGroups.where("language", "==", session.language)),
    ]) : [{ docs: [] }, { docs: [] }];
    const wg = wgDocs.docs.map(docToWordGroup).sort(compareWordGroups);
    const gg = ggDocs.docs.map(docToGrammarGroup).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    initializeMixedScope(session, wg, gg);
    const scope = session.mixedScope!;
    const chinese = session.language === "chinese";
    if (chinese && (!scope.wordB || !scope.grammarB ||
      Object.keys(scope.wordB).some(id => id !== CHINESE_GROUP_B_ID) ||
      Object.keys(scope.grammarB).some(id => id !== CHINESE_GROUP_B_ID))) {
      flattenChineseMixedBuckets(session, wg, gg);
    }
    if (needsGroups && !chinese) {
      scope.wordB = Object.fromEntries(wg.filter(g => g.category === "B").map(g => [g.id, g.wordIds]));
      scope.grammarB = Object.fromEntries(gg.filter(g => g.category === "B").map(g => [g.id, g.grammarIds]));
    }
    const home = input.kind === "word"
      ? wg.find(g => g.category !== "B" && g.wordIds.includes(input.refId))?.id
      : gg.find(g => g.category !== "B" && g.grammarIds.includes(input.refId))?.id;
    const progressRef = (input.kind === "word" ? progress : grammarProgress).doc(`${session.language}_${input.refId}`);
    const progressDoc = input.correct !== undefined ? await tx.get(progressRef) : null;
    const memberDoc = chinese && input.removeFromGroupB
      ? await tx.get((input.kind === "word" ? words : grammarItems).doc(input.refId)) : null;
    const next = applyMixedOperation(session, input, home ?? "__ungroupedA");
    // All reads precede writes, including the progress read above.
    if (input.removeFromGroupB) {
      if (chinese) {
        const data = memberDoc?.data();
        const legacy = input.kind === "word"
          ? wg.some(group => group.category === "B" && group.wordIds.includes(input.refId))
          : gg.some(group => group.category === "B" && group.grammarIds.includes(input.refId));
        if (memberDoc && data?.language === "chinese" && hasChineseGroupB(data.inGroupB, legacy)) {
          tx.update(memberDoc.ref, chineseGroupBPatch(input.kind, true, false));
        }
      } else if (input.kind === "word") {
        for (const g of wg.filter(g => g.category === "B" && g.wordIds.includes(input.refId)))
          tx.update(wordGroups.doc(g.id), { wordIds: FieldValue.arrayRemove(input.refId) });
      } else {
        for (const g of gg.filter(g => g.category === "B" && g.grammarIds.includes(input.refId)))
          tx.update(grammarGroups.doc(g.id), { grammarIds: FieldValue.arrayRemove(input.refId) });
      }
    }
    if (input.correct !== undefined) {
      const old = progressDoc?.data();
      const timesSeen = (old?.timesSeen ?? 0) + 1;
      const timesCorrect = (old?.timesCorrect ?? 0) + (input.correct ? 1 : 0);
      tx.set(progressRef, { language: session.language,
        [input.kind === "word" ? "wordId" : "componentId"]: input.refId,
        timesSeen, timesCorrect, correctRate: timesCorrect / timesSeen,
        streak: input.correct ? (old?.streak ?? 0) + 1 : 0,
        lastReviewed: new Date().toISOString(),
      });
    }
    const { sessionId: _, ...data } = next;
    tx.set(ref, { ...data, questions: slimCombinedQuestions(next.questions) });
    tx.set(receipt, { signature, createdAt: new Date().toISOString() });
    return next;
  });
}

/** Atomic checkpoints keep completed analysis and concurrent registration/edit writes intact. */
export async function mutateImportSession(
  sessionId: string, mutate: (session: ImportSession | null) => ImportSession,
): Promise<ImportSession> {
  return db.runTransaction(async tx => {
    const ref = importSessions.doc(sessionId);
    const snapshot = await tx.get(ref);
    const current = snapshot.exists ? { id: snapshot.id, ...snapshot.data() } as ImportSession : null;
    const next = mutate(current);
    const { id: _id, ...data } = next;
    tx.set(ref, data);
    return next;
  });
}

/** Refresh derived library metadata after an external transaction has committed. */
export async function refreshWordLibraryMetadata(language: string): Promise<void> {
  await updateLanguageMeta(language);
  invalidateWordFiltersCache(language);
}
