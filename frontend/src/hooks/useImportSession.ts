import type { ChineseArticleRegistrationResult } from "../api/vocab";
import { chineseReaderSentences, chineseRegistrationRow } from "../utils/chineseArticleView";
import type { ChineseArticleWord, ChineseGlossLanguage, ImportSentence } from "../types";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  createImportSession,
  getImportSession,
  updateImportSession,
} from "../api/import";
import { rebaseImportEdits } from "../utils/importEditConflict";
import { checkTerms, getGroups, modifyGroupMembers, setChineseWordGroupB } from "../api/vocab";
import { getGrammarGroups, getGrammarItemsByIds, modifyGrammarGroupMembers, setChineseGrammarGroupB } from "../api/grammar";
import { reconcileReadingSession } from "../utils/importReadingAnalysis";
import { CHINESE_GROUP_B_ID, resolveGroupBTargets } from "../utils/groupB";
import {
  claimedGrammarIds,
  deduplicateImportItems,
  flattenSentences,
  isLive,
  libraryClaimTerms,
  reconcileLibraryClaims,
  withRegistration,
} from "../utils/importSession";
import type {
  Grammar,
  ImportItem,
  ImportRegistrationState,
  ImportSession,
  ImportWordItem,
} from "../types";
import type { useWordQueue } from "./useWordQueue";
import type { useGrammarQueue } from "./useGrammarQueue";

type WordEnqueue = ReturnType<typeof useWordQueue>["enqueue"];
type GrammarEnqueue = ReturnType<typeof useGrammarQueue>["enqueue"];

export type SaveStatus = "idle" | "saving" | "saved" | "error";

/** Free-text edits settle at this cadence; everything consequential flushes at once. */
const AUTOSAVE_DEBOUNCE_MS = 1200;

export interface ChineseWordRegistration {
  sentence: ImportSentence;
  word: ChineseArticleWord;
  reuseVersion?: string;
  onResult: (result: ChineseArticleRegistrationResult) => void;
  wordGroupId?: string;
}

type NewSessionInput = Omit<ImportSession, "id" | "language" | "createdAt" | "updatedAt"> & { analyzeInParts?: boolean; analyzeAsJob?: boolean; ingestionId?: string };

interface Options {
  /** Backend full-name language, e.g. "chinese". */
  language: string;
  onQueue: WordEnqueue;
  onGrammarQueue: GrammarEnqueue;
  /** ISO code the grammar description is written in (from `config/grammar_settings`). */
  descriptionLanguage: string;
  /** Fired once a registration has written group membership, so the shared group
   *  read can catch up. Debounced by `useImportGroups`. */
  onMembershipChanged?: () => void;
}

/**
 * What one registration attempt achieved. `entityId` is the word/grammar ID the
 * write landed on — reported so the row (and every row sharing its term) can say
 * something about the entity without a `check-terms` round trip. `groupIds` are the
 * groups membership was written into, which feeds the optimistic chip overlay.
 */
type SettleResult =
  | { ok: true; entityId?: string; groupIds: string[] }
  | {
      ok: false;
      error: string;
      duplicate: boolean;
      rescuedAsDraft: boolean;
      /** Present when the entity WAS created and only the follow-up (group
       *  attach) failed — the row still learns its id, so the retry press takes
       *  the idempotent group-add path instead of re-creating. */
      entityId?: string;
    };

/** The term (word) or statement (grammar) two rows must share to be "the same item". */
function itemKey(item: ImportItem): string {
  return item.kind === "word" ? item.term.trim() : item.statement.trim();
}

export function useImportSession({
  language,
  onQueue,
  onGrammarQueue,
  descriptionLanguage,
  onMembershipChanged,
}: Options) {
  const [session, setSessionState] = useState<ImportSession | null>(null);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>("idle");
  const [saveError, setSaveError] = useState<string | null>(null);
  /**
   * Group IDs each just-registered entity was written into, `entityId → groupIds`.
   *
   * Deliberately NOT persisted on the items: the server is the real record, and a
   * re-read of the group collections answers the same question. This exists only to
   * cover the gap between "the write returned" and "the re-read landed", which is
   * what makes the Group A/B chips feel immediate. It is cleared whenever the
   * session changes, since the IDs belong to that review.
   */
  const [membershipOverlay, setMembershipOverlay] = useState<Map<string, string[]>>(
    () => new Map()
  );

  // The autosave timer and the queue's settle callbacks both fire outside React's
  // render flow, so they read the session through a ref rather than a stale closure.
  const sessionRef = useRef<ImportSession | null>(null);
  const baseRef = useRef<ImportSession | null>(null);
  const savingRef = useRef(false);
  const pendingRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dirtyRef = useRef(false);
  const saveWaiters = useRef<(() => void)[]>([]);
  const registrationWaiters = useRef(new Set<() => void>());
  const saveFailure = useRef<string | null>(null);
  /**
   * `kind term` → the CREATE currently running for it.
   *
   * Group A and Group B are independent presses, and both can be aimed at a row whose
   * word does not exist yet. Without this they would each call smart-add for the same
   * term and race — the server's duplicate check can pass both, storing the word twice.
   * The second press waits here instead, then finds the id the first one learned and
   * only has group membership left to write. A ref, not state: it coordinates callbacks
   * that run outside the render flow and must never trigger one.
   */
  const createChain = useRef(new Map<string, Promise<void>>());

  const setSession = useCallback((next: ImportSession | null) => {
    sessionRef.current = next;
    setSessionState(next);
    if (!next?.items.some(item => item.status === "queued")) registrationWaiters.current.forEach(resolve => resolve());
  }, []);

  // ---------- saving ----------

  const save = useCallback(async () => {
    const current = sessionRef.current;
    if (!current) { pendingRef.current = false; saveWaiters.current.splice(0).forEach(resolve => resolve()); return; }
    if (savingRef.current) {
      // Exactly one PUT in flight; the follow-up re-reads current state, so the
      // last write always carries the newest edits.
      pendingRef.current = true;
      return;
    }
    savingRef.current = true;
    dirtyRef.current = false;
    setSaveStatus("saving");
    try {
      const saved = await updateImportSession(language, current.id, {
        title: current.title,
        ...(current.language === "chinese" ? { chineseReaderVersion: 1 as const } : {}),
        contentRevision: current.contentRevision ?? 0,
        ...(current.analysisJobRef ? { analysisRevision: current.analysisRevision } : {}),
        ...(current.analysisProgress ? { analysisCheckpoint: current.analysisProgress.nextChunk } : {}),
        items: current.items,
        paragraphs: current.paragraphs,
        wordGroupId: current.wordGroupId,
        grammarGroupId: current.grammarGroupId,
        ...(current.language !== "chinese" ? { groupBNames: current.groupBNames } : {}),
        focusedSentenceIndex: current.focusedSentenceIndex,
        status: current.status,
      });
      baseRef.current = saved;
      // Only the server-owned stamp is taken back; local state stays authoritative
      // so edits made during the request are not reverted.
      if (sessionRef.current?.id === current.id) {
        setSession({ ...sessionRef.current, updatedAt: saved.updatedAt, contentRevision: saved.contentRevision });
      }
      setSaveStatus("saved");
      setSaveError(null);
      saveFailure.current = null;
    } catch (err) {
      dirtyRef.current = true;
      setSaveStatus("error");
      saveFailure.current = err instanceof Error ? err.message : String(err);
      setSaveError(saveFailure.current);
    } finally {
      savingRef.current = false;
      if (pendingRef.current) {
        pendingRef.current = false;
        void save();
      } else {
        saveWaiters.current.splice(0).forEach(resolve => resolve());
      }
    }
  }, [language, setSession]);

  /** Save now, skipping the debounce — used for anything costly to lose. */
  const flush = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    void save();
  }, [save]);

  const drainSave = useCallback(async () => {
    if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null; }
    if (savingRef.current || dirtyRef.current) await new Promise<void>(resolve => {
      saveWaiters.current.push(resolve);
      if (!savingRef.current) void save();
      else if (dirtyRef.current) pendingRef.current = true;
    });
    if (dirtyRef.current) throw new Error(saveFailure.current ?? "Save pending changes first.");
  }, [save]);

  const snapshotSaved = useCallback(async (id: string) => {
    if (sessionRef.current?.id !== id) return null;
    if (dirtyRef.current && saveFailure.current) throw new Error(saveFailure.current);
    await drainSave();
    const current = sessionRef.current;
    return current?.id === id ? {
      updatedAt: current.updatedAt,
      revisions: { content: current.contentRevision ?? 0, analysis: current.analysisRevision ?? 0 },
    } : null;
  }, [drainSave]);

  /** Pause UI edits and drain autosave before handing the session to server-side analysis. */
  const prepareAnalysis = useCallback(async () => {
    const current = sessionRef.current;
    if (current?.items.some(item => item.status === "queued")) {
      if (current.language !== "chinese") throw new Error("Wait for pending registrations before continuing analysis.");
      await new Promise<void>((resolve, reject) => {
        const done = () => { clearTimeout(timer); registrationWaiters.current.delete(done); resolve(); };
        const timer = setTimeout(() => {
          registrationWaiters.current.delete(done);
          reject(new Error("The word registration is still in progress. Try again once it finishes."));
        }, 60_000);
        registrationWaiters.current.add(done);
      });
      if (sessionRef.current?.id !== current.id) return null;
    }
    if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null; }
    if (savingRef.current || dirtyRef.current) await new Promise<void>(resolve => {
      saveWaiters.current.push(resolve);
      if (savingRef.current) pendingRef.current = true;
      else void save();
    });
    if (dirtyRef.current) throw new Error(saveFailure.current ?? "Save the article before continuing analysis.");
    return sessionRef.current;
  }, [save]);

  const acceptAnalysisSession = useCallback((next: ImportSession) => {
    if (dirtyRef.current || savingRef.current) throw new Error("Unsaved edits must be saved before loading analysis.");
    baseRef.current = next;
    setSession(next);
    setSaveStatus("saved"); setSaveError(null);
  }, [setSession]);

  const scheduleSave = useCallback(() => {
    dirtyRef.current = true;
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      void save();
    }, AUTOSAVE_DEBOUNCE_MS);
  }, [save]);

  // A pending debounce would otherwise be dropped when the view unmounts.
  useEffect(
    () => () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        if (sessionRef.current && dirtyRef.current) void save();
      }
    },
    [save]
  );

  // Last line of defence for a tab closed mid-edit.
  useEffect(() => {
    function onBeforeUnload(e: BeforeUnloadEvent) {
      if (!dirtyRef.current) return;
      e.preventDefault();
      e.returnValue = "";
    }
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, []);

  // ---------- lifecycle ----------

  /** Created the moment the analysis lands, so the expensive LLM result is never at risk. */
  const create = useCallback(
    async (input: NewSessionInput, signal?: AbortSignal): Promise<ImportSession> => {
      const created = await createImportSession(language, input, signal);
      signal?.throwIfAborted();
      setMembershipOverlay(new Map());
      baseRef.current = created;
      setSession(created);
      setSaveStatus("saved");
      return created;
    },
    [language, setSession]
  );

  /**
   * Loads a session and reconciles EVERY library claim it carries with the DB —
   * not just rows left `queued` by a tab that closed mid-flight. A word deleted
   * from the browse screen since the last visit must stop rendering "already in
   * your library" and become registrable again, so word claims are re-verified by
   * term through `check-terms` (authoritative: `deleteWord` retires the
   * `word_index` entry in the same batch) and grammar claims by id through the
   * items/batch endpoint (missing ids are omitted from its response). The two
   * probes are independent and best-effort — a failure leaves that domain
   * untouched, which is the old bare-catch semantics per domain. Cleaned items
   * are flushed straight back so the session doc (and the `registeredCount` /
   * article-quiz pool derived from it) self-heals on open, not on the next edit.
   */
  const load = useCallback(
    async (sessionId: string): Promise<ImportSession> => {
      const loaded = await getImportSession(language, sessionId);
      baseRef.current = loaded;
      if (loaded.activeRevisionId || loaded.analysisState === "queued" || loaded.analysisState === "running") {
        setMembershipOverlay(new Map()); setSession(loaded); setSaveStatus("saved"); return loaded;
      }
      const terms = libraryClaimTerms(loaded.items);
      const grammarIds = claimedGrammarIds(loaded.items);
      const [wordProbe, grammarProbe] = await Promise.allSettled([
        terms.length > 0
          ? checkTerms(language, terms)
          : Promise.resolve({ existing: {} as Record<string, string> }),
        grammarIds.length > 0
          ? getGrammarItemsByIds(language, grammarIds)
          : Promise.resolve({ items: [] as Grammar[] }),
      ]);
      const wordsOk = wordProbe.status === "fulfilled";
      const { items, changed } = reconcileLibraryClaims(loaded.items, {
        wordIdByTerm: wordsOk ? wordProbe.value.existing : {},
        checkedTerms: wordsOk ? new Set(terms) : new Set<string>(),
        liveGrammarIds:
          grammarProbe.status === "fulfilled"
            ? new Set(grammarProbe.value.items.map((g) => g.id))
            : null,
      });
      const cleaned = loaded.language === "chinese" ? loaded.items.map((item, i) =>
        item.status === "queued" && item.kind === "word" ? (["A", "B"] as const).reduce<ImportItem>((value, destination) =>
          value.registrations?.[destination]?.status === "queued"
            ? withRegistration(value, destination, { ...value.registrations[destination], status: "failed" })
            : value, item) : item) : deduplicateImportItems(items, loaded.paragraphs);
      const next = loaded.language === "chinese" ? { ...loaded, items: cleaned } : reconcileReadingSession({ ...loaded, items: cleaned });
      setMembershipOverlay(new Map());
      setSession(next);
      setSaveStatus("saved");
      if (loaded.language === "chinese" ? JSON.stringify(cleaned) !== JSON.stringify(loaded.items)
        : changed || JSON.stringify(next.items) !== JSON.stringify(items)) flush();
      return next;
    },
    [language, setSession, flush]
  );

  /** Leaving the review must not drop a debounce that has not fired yet. */
  const close = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (dirtyRef.current) void save();
    dirtyRef.current = false;
    setMembershipOverlay(new Map());
    setSession(null);
    setSaveStatus("idle");
    setSaveError(null);
  }, [save, setSession]);

  // ---------- editing ----------

  /** Every mutation goes through here so nothing can change without an autosave. */
  const patch = useCallback(
    (updater: (s: ImportSession) => ImportSession, immediate = false) => {
      const current = sessionRef.current;
      if (!current || current.activeRevisionId) return;
      const updated = updater(current);
      setSession(current.language === "chinese" ? updated : reconcileReadingSession(updated));
      if (immediate) flush();
      else scheduleSave();
    },
    [flush, scheduleSave, setSession]
  );

  const setItems = useCallback(
    (updater: (items: ImportItem[]) => ImportItem[], immediate = false) => {
      patch((s) => ({ ...s, items: updater(s.items) }), immediate);
    },
    [patch]
  );

  const patchItem = useCallback(
    (id: string, updates: Partial<ImportItem>, immediate = false) => {
      setItems(
        (items) => items.map((i) => (i.id === id ? ({ ...i, ...updates, ...(("meaning" in updates || "description" in updates) ? { explanationLanguage: descriptionLanguage } : {}), edited: true } as ImportItem) : i)),
        immediate
      );
    },
    [setItems, descriptionLanguage]
  );

  /**
   * Set one destination's registration state, always `immediate`.
   *
   * Goes through `withRegistration` so the row-level `status`/`target`/`error` summary
   * is re-derived in the same update — everything downstream (`isLocked`, the progress
   * counter, the load-time reconciliation, the backend's `registeredCount`) still reads
   * that triple, and it must never drift from the per-destination record it summarizes.
   */
  const patchRegistration = useCallback(
    (id: string, target: "A" | "B", state: ImportRegistrationState) => {
      setItems(
        (items) => items.map((i) => (i.id === id ? withRegistration(i, target, state) : i)),
        true
      );
    },
    [setItems]
  );

  // ---------- registration ----------

  // `resolveGroupBTargets` CREATES the missing side of a Group B group, so calling
  // it per add would be both wasteful and racy. One in-flight promise per domain,
  // invalidated whenever the selected names change.
  const groupBCache = useRef<{
    key: string;
    word?: Promise<string[]>;
    grammar?: Promise<string[]>;
  }>({ key: "" });

  const groupBIdsFor = useCallback(
    (kind: "word" | "grammar"): Promise<string[]> => {
      const names = sessionRef.current?.groupBNames ?? [];
      if (names.length === 0) return Promise.resolve([]);
      // The key carries the language: this ref survives a language switch
      // (ImportView is not remounted per language), and a same-named B set in
      // another language must not reuse these group ids.
      const key = [language, ...names].join("\0");
      if (groupBCache.current.key !== key) groupBCache.current = { key };
      const cached = groupBCache.current[kind];
      if (cached) return cached;
      const promise = resolveGroupBTargets(language, names, {
        words: kind === "word",
        grammar: kind === "grammar",
      })
        .then((r) => (kind === "word" ? r.wordGroupIds : r.grammarGroupIds))
        .catch((err) => {
          groupBCache.current[kind] = undefined; // let the next attempt retry
          throw err;
        });
      groupBCache.current[kind] = promise;
      return promise;
    },
    [language]
  );

  const sentenceText = useCallback((sentenceIndex: number): string => {
    const s = sessionRef.current;
    if (!s) return "";
    return flattenSentences(s.paragraphs).find((x) => x.index === sentenceIndex)?.text ?? "";
  }, []);

  /**
   * Writes one registration outcome to the row AND to every live row that holds the
   * same term (word) or statement (grammar).
   *
   * An article repeats its vocabulary, so the entity ID learned here is knowledge
   * about the TERM, not about this row: propagating it is what makes the other rows
   * show their real library and group state, and what makes their add button take the
   * cheap group-membership-only path instead of a smart-add that would come back 409
   * with its group work skipped.
   *
   * Status, by contrast, is per-row truth and is NOT propagated — marking untouched
   * rows `registered` would inflate the progress counter and lock them out of
   * "Add to groups" after the destination changes. The one exception is a row left
   * `queued` by the piggyback guard below: it has no write of its own to wait for, so
   * it takes this one's terminal status or it would spin forever.
   *
   * Everything lands in a SINGLE `setItems` — two `immediate` patches would each
   * flush, costing a second PUT for one logical change.
   */
  const applySettle = useCallback(
    (id: string, destination: "A" | "B", result: SettleResult, articleOccurrence = false) => {
      setItems((items) => {
        const target = items.find((i) => i.id === id);
        if (!target) return items;
        const key = itemKey(target);
        const idField = target.kind === "word" ? "existingWordId" : "existingGrammarId";
        // Recorded against `destination` alone, so a failed Group B write never puts the
        // ✗ on the Group A button — which may have succeeded a minute earlier, or may
        // still be in flight beside it.
        const terminal = result.ok
          ? { status: "registered" as const, error: undefined }
          : result.duplicate
          ? { status: "duplicate" as const, error: undefined }
          : { status: "failed" as const, error: result.error };

        return items.map((i) => {
          // The id is knowledge about the TERM and is learned even on failure
          // (created-but-group-attach-failed): status stays `failed`, but the
          // retry press can now take the group-add path.
          const learnedId = result.entityId && (!articleOccurrence || result.ok) ? { [idField]: result.entityId } : {};
          if (i.id === id) {
            // Only the row that actually attempted the write can claim the rescue.
            return withRegistration({ ...i, ...learnedId } as ImportItem, destination, {
              ...terminal,
              groupIds: i.registrations?.[destination]?.groupIds,
              ...(result.ok ? {} : { rescuedAsDraft: result.rescuedAsDraft }),
            });
          }
          if (articleOccurrence || !isLive(i) || i.kind !== target.kind || itemKey(i) !== key) return i;
          const withId = { ...i, ...learnedId } as ImportItem;
          // Only a sibling parked by the piggyback guard for THIS destination is waiting
          // on this outcome. One parked for the other destination has its own write.
          return i.registrations?.[destination]?.status === "queued"
            ? withRegistration(withId, destination, terminal)
            : withId;
        });
      }, true);

      if (result.ok && result.entityId && result.groupIds.length > 0) {
        const { entityId, groupIds } = result;
        setMembershipOverlay((prev) => {
          const next = new Map(prev);
          next.set(entityId, [...new Set([...(next.get(entityId) ?? []), ...groupIds])]);
          return next;
        });
      }
      if (result.ok && result.groupIds.length > 0) onMembershipChanged?.();
    },
    [onMembershipChanged, setItems]
  );

  /**
   * Hands ONE item to the shared add queue for ONE destination and records its real
   * outcome. A row is registered into its Group A destination and its Group B
   * destination by two separate presses, so this is called once per destination.
   */
  const registerItem = useCallback(
    async (id: string, target: "A" | "B" = "A", article?: ChineseWordRegistration) => {
      let current = sessionRef.current;
      if (article && current && !current.activeRevisionId) {
        const { sentence, word } = article;
        const existing = chineseRegistrationRow(current, sentence, word);
        id = existing?.id ?? word.id;
        if (!existing) {
          const row: ImportWordItem = { kind: "word", id, occurrenceId: word.id, term: word.lemma,
            sentenceIndex: sentence.index, order: word.range.start, range: word.range, sourceTerm: word.lemma, surface: word.surface,
            origin: "llm", status: "pending" };
          current = { ...current, items: [...current.items, row] };
          setSession(current);
        }
      }
      const started = current?.items.find((i) => i.id === id);
      // Refused only for THIS destination: Group A and Group B are separate writes, so a
      // press for one must not be swallowed while the other is running — that is what
      // made the second button dead until the first finished. NOT `isLocked` either,
      // which covers `registered`: a row already in Group A must still accept a Group B
      // press. `isLocked` stays the rule for EDITING the row's text.
      if (!current || current.activeRevisionId || !started || (!article && !isLive(started))) return;
      if (started.registrations?.[target]?.status === "queued") return;
      const key = itemKey(started);
      if (!key) return;

      // An identical row already in flight for the SAME destination will settle this
      // one through sibling propagation. Enqueueing a second write for the same term
      // would race the first (the queue runs 4 at a time) and at best come back 409 —
      // which skips the group work entirely. A press for the OTHER destination has to
      // go through, since the leader is not writing those groups.
      // Read from the entry snapshot, so this call never sees the `queued` it is about
      // to set on itself.
      const piggyback = !article && current.items.some(
        (i) =>
          i.id !== id &&
          isLive(i) &&
          i.registrations?.[target]?.status === "queued" &&
          i.kind === started.kind &&
          itemKey(i) === key
      );

      // In flight before any await, so the button spins immediately and a second press
      // for the same destination is refused by the guard above.
      patchRegistration(id, target, {
        status: "queued",
        groupIds: started.registrations?.[target]?.status === "failed"
          ? started.registrations[target]?.groupIds : undefined,
      });
      if (piggyback) return;
      try { await drainSave(); } catch (error) {
        applySettle(id, target, { ok: false, duplicate: false, rescuedAsDraft: false, error: error instanceof Error ? error.message : String(error) }, !!article);
        return;
      }

      /**
       * Wait for any CREATE already running for this term — from this row's other
       * destination or from a sibling row.
       *
       * This is what makes the two buttons safe to press together. Both presses on a row
       * whose entity does not exist yet would otherwise each call smart-add for the same
       * term; the two race, and the server's duplicate check can let both through, which
       * stores the word twice. Waiting costs nothing and turns the second press into the
       * cheap group-add path, because by then the id has been learned.
       *
       * Group adds are set-based and idempotent, so they are NOT chained — only creates.
       */
      const chainKey = `${started.kind}\0${key}`;
      const runningCreate = createChain.current.get(chainKey);
      if (runningCreate) await runningCreate;

      // Re-read after the await: the create may have learned the entity id, and the row
      // may have been settled by sibling propagation or deleted while we waited.
      const session = sessionRef.current;
      const item = session?.items.find((i) => i.id === id);
      if (!session || !item || item.status === "skipped") return;
      if (item.registrations?.[target]?.status !== "queued") return;

      // Released when this call's own create settles; a no-op for the group-add paths,
      // which never claim the chain.
      let releaseCreate: (() => void) | undefined;
      const claimCreateChain = () => {
        const promise = new Promise<void>((resolve) => {
          releaseCreate = () => {
            if (createChain.current.get(chainKey) === promise) createChain.current.delete(chainKey);
            resolve();
          };
        });
        createChain.current.set(chainKey, promise);
      };

      const settle = (result: SettleResult) => {
        applySettle(id, target, result, !!article);
        releaseCreate?.();
      };
      const fail = (err: unknown) =>
        settle({
          ok: false,
          error: err instanceof Error ? err.message : String(err),
          duplicate: false,
          rescuedAsDraft: false,
        });

      const aGroupId = article ? article.wordGroupId : item.kind === "word" ? current.wordGroupId : current.grammarGroupId;
      const flatB = language === "chinese" && target === "B";
      const alreadyInLibrary = Boolean(
        article ? undefined : item.kind === "word" ? item.existingWordId : item.existingGrammarId
      );
      // Claim early so the two destinations cannot both create the item.
      if (!alreadyInLibrary) claimCreateChain();
      let groupBIds: string[] = [];
      if (target === "B" && !flatB) {
        try {
          groupBIds = await groupBIdsFor(item.kind);
        } catch (err) {
          fail(err);
          return;
        }
      }
      // Previously saved Chinese B destinations are folded into the flat
      // membership. The actual A home of a reused item takes precedence.
      const groupIds = (!article && !flatB ? item.registrations?.[target]?.groupIds : undefined) ?? [
        ...new Set([
          ...(aGroupId && (target === "A" || !alreadyInLibrary) ? [aGroupId] : []),
          ...groupBIds,
        ]),
      ];
      const recordedGroupIds = flatB ? [...groupIds, CHINESE_GROUP_B_ID] : groupIds;
      patchRegistration(id, target, { status: "queued", groupIds: recordedGroupIds });

      if (item.kind === "word") {
        /** Group membership for a word already in the DB. Firestore's group add is
         *  set-based, so re-adding a word that is already a member is a no-op. */
        const addToGroups = async (wordId: string) => {
          await Promise.all(groupIds.map((gid) => modifyGroupMembers(language, gid, [wordId], "add")));
        };

        if (item.existingWordId && !article) {
          // Already in the DB: never re-created, only given group membership.
          const wordId = item.existingWordId;
          try {
            if (flatB) {
              const groups = (await getGroups(language)).filter(group => group.category !== "B");
              if (!groups.some(group => group.wordIds.includes(wordId))) {
                const home = aGroupId ?? groups[0]?.id;
                if (home) await modifyGroupMembers(language, home, [wordId], "add");
              }
              await setChineseWordGroupB(wordId, true);
            } else await addToGroups(wordId);
            settle({ ok: true, entityId: wordId, groupIds: recordedGroupIds });
          } catch (err) {
            fail(err);
          }
          return;
        }
        if (article) {
          try {
            await drainSave();
            const saved = sessionRef.current;
            const sameWord = saved && chineseReaderSentences(saved).find(({ sentence }) => sentence.index === article.sentence.index && sentence.text === article.sentence.text)
              ?.analysis.words.find(word => word.id === article.word.id);
            if (saved?.id !== current.id || !sameWord || JSON.stringify(sameWord) !== JSON.stringify(article.word)) {
              fail(new Error("ARTICLE_WORD_STALE"));
              return;
            }
            onQueue(article.word.lemma, language, {
              term: article.word.lemma,
              articleSelection: { sessionId: current.id, contentRevision: saved.contentRevision ?? 0,
                sentenceIndex: article.sentence.index, occurrenceId: article.word.id, destination: target, reuseVersion: article.reuseVersion },
              groupIds: aGroupId ? [aGroupId] : [],
            }, {
              onSettled: result => {
                if (result.article) article.onResult(result.article);
                if (result.ok && result.article && "groupIds" in result.article) {
                  settle({ ok: true, entityId: result.wordId, groupIds: result.article.groupIds });
                } else if (!result.ok) settle(result);
              },
            });
          } catch (error) { fail(error); }
          return;
        }
        const sentence = sentenceText(item.sentenceIndex);
        const meaning = item.meaning;
        const reading = item.transliteration;
        const glossLanguage = item.explanationLanguage ?? (item.origin === "llm" ? "ja" : descriptionLanguage);
        // A throw here would leave the chain claimed and every later press for this term
        // waiting on a promise nobody will resolve, so `fail` (which releases it) has to
        // cover the enqueue itself, not just the queue's own outcome.
        try {
          onQueue(
            item.term.trim(),
            language,
            {
              term: item.term.trim(),
              ...(reading?.trim()
                ? { transliteration: reading.trim() }
                : {}),
              // The row's gloss is an ANCHOR, not the final definition: smart-add still
              // asks the LLM for all four languages. It is what makes the meaning the
              // user typed after a split or a merge actually reach the new word.
              ...(meaning?.trim()
                ? {
                    definitions: [
                      { text: { [glossLanguage]: meaning.trim() } },
                    ],
                  }
                : {}),
              ...(sentence && meaning?.trim() ? { sourceContext: {
                sentence, surface: item.sourceTerm === item.term.trim() ? item.surface ?? item.term.trim() : item.term.trim(), contextualMeaning: meaning.trim(),
                explanationLanguage: glossLanguage,
              } } : {}),
              ...(sentence ? { examples: [{ sentence, translation: "" }] } : {}),
              ...(groupIds.length > 0 ? { groupIds } : {}),
              ...(flatB ? { inGroupB: true } : {}),
            },
            {
              reuseExisting: true,
              onSettled: (result) => {
                if (result.ok) settle({ ok: true, entityId: result.wordId, groupIds: recordedGroupIds });
                else settle({ ...result, duplicate: false, entityId: result.wordId });
              },
            }
          );
        } catch (err) {
          fail(err);
        }
        return;
      }

      const sentence = sentenceText(item.sentenceIndex);

      // The same pattern is usually illustrated by several sentences, so the article
      // yields several rows for it. Once one of them has been registered its ID is on
      // all of them, and the rest extend group membership instead of creating a
      // duplicate — grammar smart-add has no existence check of its own, so without
      // this the same statement would be stored three times over.
      if (item.existingGrammarId) {
        const grammarId = item.existingGrammarId;
        try {
          if (flatB) {
            const groups = (await getGrammarGroups(language)).filter(group => group.category !== "B");
            if (!groups.some(group => group.grammarIds.includes(grammarId))) {
              const home = aGroupId ?? groups.at(-1)?.id;
              if (home) await modifyGrammarGroupMembers(language, home, [grammarId], "add");
            }
            await setChineseGrammarGroupB(grammarId, true);
          } else {
            await Promise.all(groupIds.map((gid) => modifyGrammarGroupMembers(language, gid, [grammarId], "add")));
          }
          settle({ ok: true, entityId: grammarId, groupIds: recordedGroupIds });
        } catch (err) {
          fail(err);
        }
        return;
      }

      try {
        onGrammarQueue(
          item.statement.trim(),
          language,
          {
            id: `grammar-${language}-${Date.now()}${Math.random().toString(36).slice(2, 6)}`,
            statement: item.statement.trim(),
            descriptions: [
              { partOfSpeech: "", text: { [item.explanationLanguage ?? (item.origin === "llm" ? "ja" : descriptionLanguage)]: item.description.trim() } },
            ],
            ...(sentence ? { examples: [{ sentence, translation: "" }] } : {}),
          },
          {
            ...(groupIds.length > 0 ? { groupIds } : {}),
            ...(flatB ? { inGroupB: true } : {}),
            // Grammar smart-add never returns 409 (no duplicate check server-side), so
            // there is no duplicate branch to recover here. On failure,
            // `grammarId` is set when only the group attach failed — carried so
            // the row (and its siblings) learn the entity id.
            onSettled: (result) =>
              settle(
                result.ok
                  ? { ok: true, entityId: result.grammarId, groupIds: recordedGroupIds }
                  : { ...result, entityId: result.grammarId }
              ),
          }
        );
      } catch (err) {
        fail(err);
      }
    },
    [
      applySettle,
      drainSave,
      descriptionLanguage,
      setSession,
      groupBIdsFor,
      language,
      onGrammarQueue,
      onQueue,
      patchRegistration,
      sentenceText,
    ]
  );

  const compareSaved = useCallback(async () => {
    const local = sessionRef.current;
    if (!local) throw new Error("No article is open.");
    if (savingRef.current) throw new Error("Wait for the current save.");
    if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null; }
    return { local, remote: await getImportSession(language, local.id) };
  }, [language]);
  const resolveSaved = useCallback((remote: ImportSession, reapply: boolean) => {
    const local = sessionRef.current;
    if (!local || savingRef.current) throw new Error("Wait for the current save.");
    const next = reapply && baseRef.current ? rebaseImportEdits(baseRef.current, local, remote) : remote;
    baseRef.current = remote;
    dirtyRef.current = false; pendingRef.current = false; saveFailure.current = null;
    setSession(next); setSaveError(null); setSaveStatus("saved");
    if (reapply) { dirtyRef.current = true; flush(); }
  }, [flush, setSession]);
  return {
    session,
    compareSaved,
    resolveSaved,
    prepareAnalysis,
    snapshotSaved,
    acceptAnalysisSession,
    saveStatus,
    saveError,
    membershipOverlay,
    create,
    load,
    close,
    patch,
    setItems,
    patchItem,
    registerItem,
    flush,
    retrySave: flush,
  };
}
