import { apiFetch } from "./transport";
import { fetchJson, postJson, putJson, deleteRequest, deleteJson, CREDENTIALS, notifyIfUnauthorized } from "./client";
import type {
  Word,
  WordDraft,
  WordMeaning,
  PaginatedResult,
  WordGroup,
  GroupCategory,
  GroupNormalizeResult,
  SearchIndexEntry,
  SearchIn,
} from "../types";

interface WordFilters {
  search?: string;
  searchIn?: SearchIn;
  topic?: string;
  level?: string;
  groupId?: string;
}

export async function getWords(
  language: string,
  filters?: WordFilters,
  page = 1,
  limit = 50
): Promise<PaginatedResult<Word>> {
  const params = new URLSearchParams();
  params.set("page", String(page));
  params.set("limit", String(limit));
  if (filters?.search) params.set("search", filters.search);
  if (filters?.search && filters?.searchIn) params.set("searchIn", filters.searchIn);
  if (filters?.topic) params.set("topic", filters.topic);
  if (filters?.level) params.set("level", filters.level);
  if (filters?.groupId) params.set("groupId", filters.groupId);
  return fetchJson(`/api/vocab/${encodeURIComponent(language)}?${params}`);
}

/** Single word by id — used to open the edit modal from a search-preview
 *  selection, which may point at a word outside the current page/filter. */
export function getWord(language: string, wordId: string): Promise<Word> {
  return fetchJson(`/api/vocab/${encodeURIComponent(language)}/${encodeURIComponent(wordId)}`);
}

/** Slim search-preview index of the whole language (no examples). */
export function getWordSearchIndex(language: string): Promise<{ items: SearchIndexEntry[] }> {
  return fetchJson(`/api/vocab/${encodeURIComponent(language)}/search-index`);
}

export function getFilters(language: string): Promise<{ topics: string[];  levels: string[] }> {
  return fetchJson(`/api/vocab/${encodeURIComponent(language)}/filters`);
}

export function updateWord(language: string, wordId: string, updates: Partial<Word>): Promise<Word> {
  return putJson(`/api/vocab/${encodeURIComponent(language)}/${encodeURIComponent(wordId)}`, updates);
}

export function deleteWord(language: string, wordId: string): Promise<void> {
  return deleteRequest(`/api/vocab/${encodeURIComponent(language)}/${encodeURIComponent(wordId)}`);
}

export function unlinkSegmentFromExample(
  language: string,
  wordId: string,
  sentence: string,
): Promise<{ action: "deleted" | "preserved" | "noop"; word?: Word }> {
  return postJson(
    `/api/vocab/${encodeURIComponent(language)}/${encodeURIComponent(wordId)}/unlink-segment`,
    { sentence },
  );
}

export function checkTerms(language: string, terms: string[]): Promise<{ existing: Record<string, string> }> {
  return postJson(`/api/vocab/${encodeURIComponent(language)}/check-terms`, { terms });
}

export async function lookupWord(
  language: string,
  term: string,
): Promise<{ term: string; id: string; level: string; transliteration: string } | null> {
  const res = await apiFetch(
    `/api/vocab/${encodeURIComponent(language)}/lookup?term=${encodeURIComponent(term)}`,
    { credentials: CREDENTIALS },
  );
  if (res.status === 404) return null;
  if (!res.ok) {
    notifyIfUnauthorized(res);
    throw new Error(await res.text());
  }
  return res.json();
}

export function smartAddWord(
  language: string,
  data: {
    term: string;
    articleSelection?: ChineseArticleWordSelection;
    sourceContext?: import("../types").ImportSourceContext;
    transliteration?: string;
    definitions?: WordMeaning[];
    topics?: string[];
    examples?: { sentence: string; translation: string; userSplits?: string[]; segments?: { text: string; transliteration?: string; id?: string }[] }[];
    level?: string;
    groupIds?: string[];
    groupBIds?: string[];
    inGroupB?: boolean;
  }
): Promise<Word & { generatedWords?: Word[] }> {
  return postJson(`/api/vocab/${encodeURIComponent(language)}/smart-add`, data);
}

export interface ChineseArticleWordSelection {
  sessionId: string;
  contentRevision: number;
  sentenceIndex: number;
  occurrenceId: string;
  destination: "A" | "B";
  reuseVersion?: string;
}

export type ChineseArticleRegistrationResult =
  | { status: "created" | "reused"; id: string; groupIds: string[] }
  | { status: "reuse-required"; version: string; reading?: string; definitions: WordMeaning[] }
  | { status: "incomplete"; missing: string[] };

export function registerChineseArticleWord(selection: ChineseArticleWordSelection, groupIds?: string[], groupBIds?: string[]) {
  return postJson<ChineseArticleRegistrationResult>("/api/vocab/chinese/article-word", { ...selection, groupIds, groupBIds });
}

export function syncSegmentLinks(language: string, exampleIds: string[]): Promise<void> {
  return postJson(`/api/vocab/${encodeURIComponent(language)}/sync-segment-links`, { exampleIds });
}

// ----- Word Drafts -----

export function getWordDrafts(language: string): Promise<WordDraft[]> {
  return fetchJson(`/api/vocab/${encodeURIComponent(language)}/drafts`);
}

export function uploadWordDrafts(
  language: string,
  drafts: Array<Omit<WordDraft, "id" | "language" | "createdAt">>
): Promise<{ created: number; drafts: WordDraft[] }> {
  return postJson(`/api/vocab/${encodeURIComponent(language)}/drafts`, { drafts });
}

export function updateWordDraft(
  language: string,
  draftId: string,
  updates: Partial<Omit<WordDraft, "id" | "language" | "createdAt">>
): Promise<WordDraft> {
  return putJson(
    `/api/vocab/${encodeURIComponent(language)}/drafts/${encodeURIComponent(draftId)}`,
    updates
  );
}

export function deleteWordDraft(language: string, draftId: string): Promise<void> {
  return deleteRequest(
    `/api/vocab/${encodeURIComponent(language)}/drafts/${encodeURIComponent(draftId)}`
  );
}

export function getGroups(language: string): Promise<WordGroup[]> {
  return fetchJson(`/api/vocab/${encodeURIComponent(language)}/groups`);
}

export function createGroup(
  language: string,
  name: string,
  category?: GroupCategory
): Promise<WordGroup> {
  return postJson(`/api/vocab/${encodeURIComponent(language)}/groups`, { name, ...(category ? { category } : {}) });
}

export function setChineseWordGroupB(wordId: string, inGroupB: boolean): Promise<{ inGroupB: boolean }> {
  return putJson(`/api/vocab/chinese/group-b/members/${encodeURIComponent(wordId)}`, { inGroupB });
}

export function removeWordFromGroupB(
  language: string,
  wordId: string
): Promise<{ removedFromGroupIds: string[] }> {
  return deleteJson(
    `/api/vocab/${encodeURIComponent(language)}/group-b/members/${encodeURIComponent(wordId)}`
  );
}

export function renameGroup(language: string, groupId: string, name: string): Promise<WordGroup> {
  return putJson(`/api/vocab/${encodeURIComponent(language)}/groups/${encodeURIComponent(groupId)}`, { name });
}

export function reorderGroups(language: string, groupIds: string[]): Promise<WordGroup[]> {
  return putJson(`/api/vocab/${encodeURIComponent(language)}/groups/order`, { groupIds });
}

export function deleteGroup(language: string, groupId: string): Promise<void> {
  return deleteRequest(`/api/vocab/${encodeURIComponent(language)}/groups/${encodeURIComponent(groupId)}`);
}

export function modifyGroupMembers(
  language: string,
  groupId: string,
  wordIds: string[],
  action: "add" | "remove"
): Promise<WordGroup> {
  return postJson(
    `/api/vocab/${encodeURIComponent(language)}/groups/${encodeURIComponent(groupId)}/words`,
    { wordIds, action }
  );
}

/**
 * Re-file every word by category-A group priority: a word in several A groups keeps
 * only its highest-priority membership, a word in none joins the top group, and
 * category B is untouched. `dryRun` previews the same result without writing.
 *
 * `expectedGroupIds` asserts the priority the preview was computed against is still
 * in force; the server answers 409 (an `ApiError`) if another tab reordered since.
 * A body is always sent — Fastify rejects a bodyless `application/json` POST.
 */
export function normalizeGroups(
  language: string,
  opts: { dryRun?: boolean; expectedGroupIds?: string[] } = {}
): Promise<GroupNormalizeResult> {
  return postJson(`/api/vocab/${encodeURIComponent(language)}/groups/normalize`, {
    dryRun: opts.dryRun ?? false,
    ...(opts.expectedGroupIds ? { expectedGroupIds: opts.expectedGroupIds } : {}),
  });
}
