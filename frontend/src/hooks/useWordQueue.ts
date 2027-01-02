import { ApiError, isRetryableError } from "../api/client";
import { useState, useEffect, useCallback, useMemo } from "react";
import {
  modifyGroupMembers,
  smartAddWord,
  registerChineseArticleWord,
  type ChineseArticleRegistrationResult,
  updateWord,
  getGroups,
  createGroup,
  checkTerms,
  setChineseWordGroupB,
  uploadWordDrafts,
  deleteWordDraft,
} from "../api/vocab";
import type { Word, WordDraft } from "../types";

type SmartAddPayload = Parameters<typeof smartAddWord>[1];

/** Extra work a `create` item performs after a successful smart-add — used by
 *  draft registration so the review modal can close immediately. */
export interface WordCreateOptions {
  /** Import registration may reuse an existing entity; manual definitions must not be silently discarded. */
  reuseExisting?: boolean;
  /** Group NAMES to attach the new word to; missing groups are created. */
  groupNames?: string[];
  /** Draft to delete once the word (and its groups) are fully registered. */
  draftId?: string;
  /**
   * Per-item outcome, for callers that must report the fate of ONE enqueued item
   * (the article importer). `succeededTerms` cannot serve this: it is keyed by term
   * string, so two rows sharing a term are indistinguishable, it is success-only,
   * and it lives in memory so it cannot survive the reload. Held in queue state
   * only — never serialized.
   */
  onSettled?: (
    result:
      | {
          ok: true;
          /** The word that was created. Reported because `processItem` already holds
           *  it — without this the caller has to rediscover the ID with a
           *  `check-terms` round trip before it can say anything about the word's
           *  group membership. */
          wordId?: string;
          article?: ChineseArticleRegistrationResult;
        }
      | {
          ok: false;
          error: string;
          duplicate: boolean;
          rescuedAsDraft: boolean;
          /** Set when the word WAS created (or recovered from a 409) and only
           *  follow-up work — group attach / draft retirement — failed. The
           *  caller can then retry down the cheap group-membership-only path
           *  instead of re-creating. */
          wordId?: string;
          article?: ChineseArticleRegistrationResult;
        }
  ) => void;
}

// Maximum concurrent queue item executions. Higher = faster bulk adds,
// but raises the risk that two parallel adds touching the same example
// sentence write segment.id forward-links last-writer-wins. Reverse links
// (Word.appearsInIds) remain correct via arrayUnion; run syncSegmentLinks
// after a heavy batch if you spot a gap.
const CONCURRENCY = 4;

type QueueItem =
  | { id: string; type: "create"; term: string; language: string; payload: SmartAddPayload; reuseExisting?: boolean; groupNames?: string[]; draftId?: string; onSettled?: WordCreateOptions["onSettled"] }
  | { id: string; type: "update"; term: string; language: string; wordId: string; updates: Partial<Word>; groupsToAdd: string[]; groupsToRemove: string[]; inGroupB?: boolean };

export interface QueueResult {
  id: string;
  term: string;
  success: boolean;
  error?: string;
}

// A create that got PAST smart-add: the word exists in the DB, only follow-up
// work (group attach, draft retirement) failed. The catch below must treat this
// differently from a failed create — rescuing it as a draft would mint a
// guaranteed future duplicate of a word that is already stored.
class PostCreateError extends Error {
  constructor(public wordId: string, public cause: unknown) {
    super(String(cause));
  }
}

// Serializes group-by-NAME resolution across the parallel workers: two queued
// drafts sharing a brand-new group name would otherwise both miss the lookup
// and each create a duplicate group.
let groupOpsChain: Promise<void> = Promise.resolve();
function withGroupLock<T>(fn: () => Promise<T>): Promise<T> {
  const run = groupOpsChain.then(fn);
  groupOpsChain = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

/** Resolves to the created word's ID for a `create`, and to undefined for an `update`. */
async function processItem(item: QueueItem): Promise<{ wordId?: string; article?: ChineseArticleRegistrationResult }> {
  if (item.type === "create") {
    if (item.payload.articleSelection) {
      const article = await registerChineseArticleWord(item.payload.articleSelection, item.payload.groupIds, item.payload.groupBIds);
      return { wordId: "id" in article ? article.id : undefined, article };
    }
    let wordId: string;
    let reused = false;
    const lookup = async () => (await checkTerms(item.language, [item.term.trim()])).existing[item.term.trim()];
    // An import retry first resolves an earlier write whose response may have been lost.
    const known = item.reuseExisting ? await lookup() : undefined;
    try {
      wordId = known ?? (await smartAddWord(item.language, item.payload)).id;
      reused = !!known;
    } catch (err) {
      const conflict = err instanceof ApiError && err.status === 409;
      if (!((item.draftId && conflict) || (item.reuseExisting && (conflict || isRetryableError(err))))) throw err;
      const recovered = await lookup();
      if (!recovered) throw err;
      wordId = recovered;
      reused = true;
    }
    try {
      let groupIds = [...new Set([...(item.payload.groupIds ?? []), ...(item.payload.groupBIds ?? [])])];
      const addToChineseB = item.language === "chinese" && item.payload.inGroupB === true;
      if (reused && addToChineseB && item.reuseExisting) {
        const groups = await getGroups(item.language);
        if (groups.some(group => group.category !== "B" && group.wordIds.includes(wordId))) groupIds = [];
        else if (!groupIds.length) {
          const home = groups.find(group => group.category !== "B");
          if (home) groupIds = [home.id];
        }
      }
      if (groupIds.length > 0) {
        await Promise.all(
          groupIds.map((groupId) =>
            modifyGroupMembers(item.language, groupId, [wordId], "add"),
          ),
        );
      }
      if (item.groupNames && item.groupNames.length > 0) {
        const names = [...new Set(item.groupNames.map((n) => n.trim()).filter(Boolean))];
        await withGroupLock(async () => {
          const existing = await getGroups(item.language);
          for (const name of names) {
            const group =
              existing.find((g) => (item.language !== "chinese" || g.category !== "B") && g.name === name) ??
              (await createGroup(item.language, name));
            await modifyGroupMembers(item.language, group.id, [wordId], "add");
          }
        });
      }
      if (reused && addToChineseB) await setChineseWordGroupB(wordId, true);
      // Retire the source draft only after the word and its groups all succeeded,
      // so a failed registration keeps the draft available for another attempt.
      if (item.draftId) {
        await deleteWordDraft(item.language, item.draftId);
      }
    } catch (err) {
      throw new PostCreateError(wordId, err);
    }
    return { wordId };
  }
  await updateWord(item.language, item.wordId, item.updates);
  // Adds strictly before removes — the remove path's Group B strip must see the
  // new A membership first (see WordList.handleUpdateWord).
  await Promise.all(
    item.groupsToAdd.map((gid) => modifyGroupMembers(item.language, gid, [item.wordId], "add"))
  );
  await Promise.all(
    item.groupsToRemove.map((gid) => modifyGroupMembers(item.language, gid, [item.wordId], "remove"))
  );
  if (item.inGroupB !== undefined) await setChineseWordGroupB(item.wordId, item.inGroupB);
  return {};
}

// A failed create would silently lose the user's input (segment-chip adds have
// no other record), so it is preserved as a word draft for review/retry. Draft
// examples carry the chip segmentation as `segments` (plain segment texts) so
// the review modal restores the splits. Drafts no longer carry group targets —
// the group is chosen again at registration time. Draft-originated items never
// reach this: their source draft is only deleted on success and thus still exists.
async function saveFailedCreateAsDraft(
  item: Extract<QueueItem, { type: "create" }>,
): Promise<void> {
  const p = item.payload;
  const draft: Omit<WordDraft, "id" | "language" | "createdAt"> = {
    term: p.term,
    ...(p.transliteration ? { transliteration: p.transliteration } : {}),
    ...(p.definitions?.length ? { definitions: p.definitions } : {}),
    ...(p.examples?.length
      ? {
          examples: p.examples.map((ex) => ({
            sentence: ex.sentence,
            translation: ex.translation,
            ...(ex.userSplits && ex.userSplits.length >= 2 ? { segments: ex.userSplits } : {}),
          })),
        }
      : {}),
    ...(p.level ? { level: p.level } : {}),
    ...(p.topics?.length ? { topics: p.topics } : {}),
  };
  await uploadWordDrafts(item.language, [draft]);
}

export function useWordQueue() {
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [processing, setProcessing] = useState<QueueItem[]>([]);
  const [recentResults, setRecentResults] = useState<QueueResult[]>([]);
  const [refreshSignal, setRefreshSignal] = useState(0);
  // Cumulative set of terms whose add/update has succeeded this session. This is
  // the authoritative "now in the DB" signal consumers (segment chips) use to
  // flip a word from "generating" → "added" the instant the queue finishes —
  // no DB re-poll required. Monotonic, so a confirmed chip can never revert.
  const [succeededTerms, setSucceededTerms] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (queue.length === 0) return;
    if (processing.length >= CONCURRENCY) return;
    const slots = CONCURRENCY - processing.length;
    const toStart = queue.slice(0, slots);
    if (toStart.length === 0) return;

    setQueue((prev) => prev.slice(toStart.length));
    setProcessing((prev) => [...prev, ...toStart]);

    for (const item of toStart) {
      processItem(item)
        .then(({ wordId, article }) => {
          if (article && !wordId) {
            if (item.type === "create") item.onSettled?.({ ok: false, error: article.status, article, duplicate: false, rescuedAsDraft: false });
            return;
          }
          if (item.type === "create") item.onSettled?.({ ok: true, wordId, article });
          setRecentResults((prev) =>
            [{ id: item.id, term: item.term, success: true }, ...prev].slice(0, 5),
          );
          setSucceededTerms((prev) => new Set(prev).add(item.term));
          setRefreshSignal((s) => s + 1);
        })
        .catch((err: unknown) => {
          if (item.type === "create" && err instanceof PostCreateError) {
            // The word IS stored — only group attach / draft retirement failed.
            // No draft rescue (the word exists; a rescue draft is a guaranteed
            // future duplicate), and the term counts as succeeded for the
            // chips, whose green-✓ invariant is "now in the DB". The failure
            // settle carries the id so callers (the importer) can retry down
            // the idempotent group-add path.
            setRecentResults((prev) =>
              [{
                id: item.id,
                term: item.term,
                success: false,
                error: `created, but follow-up failed: ${String(err.cause)}`,
              }, ...prev].slice(0, 5),
            );
            setSucceededTerms((prev) => new Set(prev).add(item.term));
            item.onSettled?.({
              ok: false,
              error: String(err.cause),
              duplicate: false,
              rescuedAsDraft: false,
              wordId: err.wordId,
            });
            setRefreshSignal((s) => s + 1);
            return;
          }
          setRecentResults((prev) =>
            [{ id: item.id, term: item.term, success: false, error: String(err) }, ...prev].slice(0, 5),
          );
          // Rescue failed creates into a draft — except 409 duplicates (the word
          // is already in the DB) and draft-originated items (draft still exists).
          if (item.type !== "create") return;
          const duplicate = err instanceof ApiError && err.status === 409;
          const settle = (rescuedAsDraft: boolean) =>
            item.onSettled?.({ ok: false, error: String(err), duplicate, rescuedAsDraft });
          if (!item.payload.articleSelection && !item.draftId && !item.reuseExisting && !duplicate) {
            // Settle only once the rescue resolves, so `rescuedAsDraft` is accurate.
            saveFailedCreateAsDraft(item)
              .then(() => {
                setRefreshSignal((s) => s + 1);
                settle(true);
              })
              .catch(() => settle(false));
          } else {
            settle(false);
          }
        })
        .finally(() => {
          setProcessing((prev) => prev.filter((p) => p.id !== item.id));
        });
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [processing, queue]);

  const enqueue = useCallback((term: string, language: string, payload: SmartAddPayload, opts?: WordCreateOptions) => {
    setQueue((prev) => [
      ...prev,
      { id: crypto.randomUUID(), type: "create", term, language, payload, ...(opts ?? {}) },
    ]);
  }, []);

  const enqueueUpdate = useCallback((
    term: string,
    language: string,
    wordId: string,
    updates: Partial<Word>,
    groupsToAdd: string[],
    groupsToRemove: string[],
    inGroupB?: boolean,
  ) => {
    setQueue((prev) => [
      ...prev,
      { id: crypto.randomUUID(), type: "update", term, language, wordId, updates, groupsToAdd, groupsToRemove, inGroupB },
    ]);
  }, []);

  const clearResults = useCallback(() => setRecentResults([]), []);

  const pendingTerms = useMemo(() => {
    const s = new Set<string>();
    for (const item of processing) s.add(item.term);
    for (const item of queue) s.add(item.term);
    return s;
  }, [processing, queue]);

  const processingTerms = useMemo(() => {
    const s = new Set<string>();
    for (const item of processing) s.add(item.term);
    return s;
  }, [processing]);

  // Draft IDs whose registration is queued or in flight — drives the
  // "Registering…" badge on draft rows. Clears on success (draft deleted) AND
  // on failure (draft kept, actions re-enabled for another attempt).
  const pendingDraftIds = useMemo(() => {
    const s = new Set<string>();
    for (const item of [...processing, ...queue]) {
      if (item.type === "create" && item.draftId) s.add(item.draftId);
    }
    return s;
  }, [processing, queue]);

  return {
    enqueue,
    enqueueUpdate,
    pendingTerms,
    processingTerms,
    succeededTerms,
    pendingDraftIds,
    queueLength: queue.length,
    activeCount: processing.length,
    recentResults,
    clearResults,
    refreshSignal,
  };
}
