import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { useI18n } from "../i18n/context";
import { useSettings } from "../settings/context";
import {
  getGrammarItems,
  getGrammarItemsByIds,
  deleteGrammarItem,
  getGrammarGroups,
  modifyGrammarGroupMembers,
  removeGrammarFromGroupB,
  getGrammarDrafts,
  updateGrammarDraft,
  deleteGrammarDraft,
  uploadGrammarDrafts,
} from "../api/grammar";
import { LEVEL_OPTIONS } from "../constants/levels";
import { categoryGroups, latestGrammarGroup, type Grammar, type GrammarDraft, type GrammarGroup, type SearchIn } from "../types";
import SearchPreviewInput from "./SearchPreviewInput";
import { useSearchIndex, invalidateSearchIndex } from "../hooks/useSearchIndex";
import GrammarFormModal from "./GrammarFormModal";
import GroupPickerModal from "./GroupPickerModal";
import GroupBSelect from "./GroupBSelect";
import RubyText from "./RubyText";
import type { smartAddWord } from "../api/vocab";
import type { useGrammarQueue } from "../hooks/useGrammarQueue";

type SmartAddPayload = Parameters<typeof smartAddWord>[1];
type GrammarEnqueue = ReturnType<typeof useGrammarQueue>["enqueue"];
type GrammarEnqueueUpdate = ReturnType<typeof useGrammarQueue>["enqueueUpdate"];

interface Props {
  language: string;
  onBack: () => void;
  /** Passed straight through to the embedded GrammarFormModal so chip-clicks
   *  in the grammar editor enqueue into the shared word-add queue and surface
   *  in the global Dashboard "Generating:" pill. */
  onQueue?: (term: string, language: string, payload: SmartAddPayload) => void;
  /** When provided, grammar create-mode submits enqueue into the shared grammar
   *  queue instead of awaiting directly, keeping the modal open for rapid adds. */
  onGrammarQueue?: GrammarEnqueue;
  /** When provided, grammar edit-mode submits enqueue instead of awaiting. */
  onGrammarUpdateQueue?: GrammarEnqueueUpdate;
  pendingTerms?: Set<string>;
  succeededTerms?: Set<string>;
  /** Grammar queue's pending statements — marks drafts whose registration is
   *  in flight (Review/Discard disabled until the queue retires the draft). */
  grammarPendingTerms?: Set<string>;
  /** Grammar queue's pending draft IDs — the precise in-flight marker
   *  (statement matching is the legacy fallback). */
  grammarPendingDraftIds?: Set<string>;
  refreshSignal?: number;
}

interface ItemProps {
  item: Grammar;
  expanded: boolean;
  onToggle: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onAddToGroup: () => void;
  onRemoveFromGroup: (() => void) | null;
  /** Names of the category-B groups holding this item; absent = not in Group B. */
  groupBNames?: string[];
  onRemoveFromGroupB: () => void;
  removingFromB: boolean;
  removeFromBError: string | null;
  selected: boolean;
  onToggleSelect: () => void;
  displayGrammarDefEntries: (record: Record<string, string>) => [string, string][];
}

/** The detail footer's actions, rendered twice by `GrammarDetail`: phone-sized at the TOP
 *  below `md` (the detail can run long, and delete was buried at the bottom with 24px
 *  targets) and in the original bottom spot from `md`. */
function GrammarActionButtons({
  size,
  className,
  onEdit,
  onAddToGroup,
  onRemoveFromGroup,
  onDelete,
}: {
  size: "phone" | "desktop";
  className: string;
  onEdit: () => void;
  onAddToGroup: () => void;
  onRemoveFromGroup: (() => void) | null;
  onDelete: () => void;
}) {
  const { t } = useI18n();
  const pad = size === "phone" ? "px-3 py-2 text-sm" : "px-2 py-1 text-xs";
  return (
    <div className={className}>
      <button
        onClick={(e) => { e.stopPropagation(); onEdit(); }}
        className={`rounded bg-gray-600 ${pad} text-gray-200 hover:bg-gray-500`}
      >
        {t("editGrammar")}
      </button>
      <button
        onClick={(e) => { e.stopPropagation(); onAddToGroup(); }}
        className={`rounded bg-gray-600 ${pad} text-gray-200 hover:bg-gray-500`}
      >
        {t("addToGroup")}
      </button>
      {onRemoveFromGroup && (
        <button
          onClick={(e) => { e.stopPropagation(); onRemoveFromGroup(); }}
          className={`rounded bg-amber-900/50 ${pad} text-amber-200 hover:bg-amber-800/50`}
        >
          {t("removeFromGroup")}
        </button>
      )}
      <button
        onClick={(e) => { e.stopPropagation(); onDelete(); }}
        className={`rounded bg-red-900/50 ${pad} text-red-300 hover:bg-red-800/50`}
      >
        {t("deleteGrammar")}
      </button>
    </div>
  );
}

function GrammarDetail({ item, onEdit, onDelete, onAddToGroup, onRemoveFromGroup, groupBNames, onRemoveFromGroupB, removingFromB, removeFromBError, displayGrammarDefEntries }: ItemProps) {
  const { t } = useI18n();
  return (
    <div className="mt-3 border-t border-gray-700 pt-3">
      <GrammarActionButtons
        size="phone"
        className="mb-3 flex flex-wrap gap-2 md:hidden"
        onEdit={onEdit}
        onAddToGroup={onAddToGroup}
        onRemoveFromGroup={onRemoveFromGroup}
        onDelete={onDelete}
      />
      {item.descriptions?.map((d, di) => {
        const entries = displayGrammarDefEntries(d.text || {});
        return (
          <div key={di} className="mb-2">
            {d.partOfSpeech && (
              <span className="mr-2 rounded-full bg-gray-700 px-2 py-0.5 text-xs text-gray-300">
                {d.partOfSpeech}
              </span>
            )}
            {d.pinyins && d.pinyins.length > 0 && (
              <span className="mr-2 text-xs text-gray-400">{d.pinyins.join(", ")}</span>
            )}
            <div className="ml-1 mt-1 space-y-0.5">
              {entries.length > 0
                ? entries.map(([lang, text]) => (
                    <p key={lang} className="text-sm text-gray-300">
                      <span className="text-xs text-gray-500">[{lang}] </span>
                      {text}
                    </p>
                  ))
                : Object.entries(d.text || {}).map(([lang, text]) => (
                    <p key={lang} className="text-sm text-gray-300">
                      <span className="text-xs text-gray-500">[{lang}] </span>
                      {text}
                    </p>
                  ))}
            </div>
          </div>
        );
      })}

      {item.words && item.words.length > 0 && (
        <p className="mt-2 text-sm text-gray-300">
          {t("grammarTerms")}: {item.words.join(", ")}
        </p>
      )}

      {item.examples && item.examples.length > 0 && (
        <div className="mt-2 space-y-1">
          <p className="text-xs font-medium text-gray-400">{t("examples")}</p>
          {item.examples.map((ex, i) => (
            <div key={i} className="rounded bg-gray-700/50 px-3 py-2">
              <p className="text-sm text-gray-100">
                <RubyText text={ex.sentence} segments={ex.segments} />
              </p>
              {ex.transliteration && (
                <p className="text-xs text-gray-400">{ex.transliteration}</p>
              )}
              {typeof ex.translation === "string" ? (
                <p className="text-xs text-gray-400">{ex.translation}</p>
              ) : (
                displayGrammarDefEntries(ex.translation).map(([lang, text]) => (
                  <p key={lang} className="text-xs text-gray-400">
                    <span className="mr-1.5 text-xs font-medium uppercase text-gray-500">{lang}</span>
                    {text}
                  </p>
                ))
              )}
            </div>
          ))}
        </div>
      )}

      {groupBNames && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="min-w-0 max-w-full [overflow-wrap:anywhere] rounded border border-amber-600/60 bg-amber-900/30 px-1.5 py-0.5 text-xs font-medium text-amber-300">
            ✓ {t("importInGroupB")}: {groupBNames.join(", ")}
          </span>
          <button
            disabled={removingFromB}
            onClick={(e) => { e.stopPropagation(); onRemoveFromGroupB(); }}
            className="rounded bg-amber-900/50 px-3 py-2 text-sm text-amber-200 hover:bg-amber-800/50 disabled:opacity-50 md:px-2 md:py-1 md:text-xs"
          >
            {removingFromB ? "…" : t("removeFromGroupB")}
          </button>
        </div>
      )}
      {removeFromBError && <p className="mt-1 text-xs text-red-400">{removeFromBError}</p>}
      <GrammarActionButtons
        size="desktop"
        className="mt-3 hidden md:flex flex-wrap gap-2"
        onEdit={onEdit}
        onAddToGroup={onAddToGroup}
        onRemoveFromGroup={onRemoveFromGroup}
        onDelete={onDelete}
      />
    </div>
  );
}

function GrammarCard(props: ItemProps) {
  const { t } = useI18n();
  const { item, expanded, onToggle, selected, onToggleSelect } = props;
  return (
    <div className="rounded-lg border border-gray-700 bg-gray-800 p-3 hover:border-gray-500">
      <div className="flex items-start gap-3">
        <label className="selection-target">
          <input
            type="checkbox"
            checked={selected}
            onChange={onToggleSelect}
            aria-label={`${t("selectLibraryItem")}: ${item.statement}`}
            className="accent-red-500"
          />
        </label>
        <button type="button" aria-expanded={expanded} className="min-w-0 flex-1 rounded text-left hover:bg-gray-700/60" onClick={onToggle}>
          <span className="block">
            <span className="block min-w-0">
              <span className="block text-sm font-medium text-gray-100">
                {props.groupBNames && (
                  <span className="mr-2 rounded-full bg-amber-900/40 px-2 py-0.5 text-xs font-medium text-amber-300">
                    B
                  </span>
                )}
                {item.statement}
              </span>
              {item.transliteration && (
                <span className="block text-xs text-gray-400">{item.transliteration}</span>
              )}
              {(item.level || item.descriptions?.[0]?.partOfSpeech) && (
                <span className="block text-xs text-gray-400">
                  {item.descriptions?.[0]?.partOfSpeech ?? ""}
                  {item.descriptions?.[0]?.partOfSpeech && item.level ? " · " : ""}
                  {item.level ?? ""}
                </span>
              )}
            </span>
            {item.tags && item.tags.length > 0 && (
              <span className="flex flex-wrap gap-1">
                {item.tags.map((tag) => (
                  <span key={tag} className="rounded bg-gray-700 px-2 py-0.5 text-xs text-gray-400">
                    {tag}
                  </span>
                ))}
              </span>
            )}
          </span>
        </button>
      </div>
      {expanded && <GrammarDetail {...props} />}
    </div>
  );
}

function GrammarRow(props: ItemProps) {
  const { t } = useI18n();
  const { item, expanded, onToggle, selected, onToggleSelect } = props;
  return (
    <>
      <tr className="cursor-pointer border-b border-gray-700 hover:bg-gray-700/40" onClick={onToggle}>
        <td className="py-2 pr-3" onClick={event => event.stopPropagation()}>
          <label className="selection-target">
          <input
            type="checkbox"
            checked={selected}
            onChange={(e) => { e.stopPropagation(); onToggleSelect(); }}
            onClick={(e) => e.stopPropagation()}
            aria-label={`${t("selectLibraryItem")}: ${item.statement}`}
            className="accent-red-500"
          />
          </label>
        </td>
        <td className="py-2 pr-4 text-sm text-gray-100">
          <button type="button" aria-expanded={expanded} className="rounded text-left"
            onClick={event => { event.stopPropagation(); onToggle(); }}>
          {item.statement}
          {item.transliteration && <span className="ml-2 text-xs text-gray-500">{item.transliteration}</span>}
          {props.groupBNames && (
            <span className="ml-2 rounded-full bg-amber-900/40 px-2 py-0.5 text-xs font-medium text-amber-300">
              B
            </span>
          )}
          </button>
        </td>
        <td className="py-2 pr-4 text-sm text-gray-300">{item.descriptions?.[0]?.partOfSpeech ?? ""}</td>
        <td className="py-2 pr-4 text-sm text-gray-300">{item.level ?? ""}</td>
        <td className="py-2 text-sm text-gray-400">{item.tags?.join(", ") ?? ""}</td>
      </tr>
      {expanded && (
        <tr className="border-b border-gray-700 bg-gray-800/60">
          <td colSpan={5} className="px-3 pb-3">
            <GrammarDetail {...props} />
          </td>
        </tr>
      )}
    </>
  );
}

export default function GrammarList({ language, onBack, onQueue, onGrammarQueue, onGrammarUpdateQueue, pendingTerms, succeededTerms, grammarPendingTerms, grammarPendingDraftIds, refreshSignal }: Props) {
  const navigate = useNavigate();
  const { t } = useI18n();
  const { displayGrammarDefEntries } = useSettings();
  const [items, setItems] = useState<Grammar[]>([]);
  const [groups, setGroups] = useState<GrammarGroup[]>([]);
  // Category-B slice of the same fetch, beside the A-only `groups` so no A flow changes.
  // Feeds the per-row "B" chip and the remove-from-Group-B action.
  const [groupsB, setGroupsB] = useState<GrammarGroup[]>([]);
  const [removingFromBId, setRemovingFromBId] = useState<string | null>(null);
  const [removeFromBError, setRemoveFromBError] = useState<string | null>(null);
  const [selectedGroupId, setSelectedGroupId] = useState<string>("");
  const [level, setLevel] = useState<string>("");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [searchIn, setSearchIn] = useState<SearchIn>("term");
  const [previewEnabled, setPreviewEnabled] = useState(false);
  const { entries: previewEntries } = useSearchIndex("grammar", language, previewEnabled);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingItem, setEditingItem] = useState<Grammar | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [groupPickerIds, setGroupPickerIds] = useState<string[] | null>(null);
  const [groupPickerCategory, setGroupPickerCategory] = useState<"A" | "B">("A");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [showBulkDeleteConfirm, setShowBulkDeleteConfirm] = useState(false);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [drafts, setDrafts] = useState<GrammarDraft[]>([]);
  const [draftsOpen, setDraftsOpen] = useState(true);
  const [reviewingDraft, setReviewingDraft] = useState<GrammarDraft | null>(null);
  const [discardingDraftId, setDiscardingDraftId] = useState<string | null>(null);
  const [uploadStatus, setUploadStatus] = useState<{ ok: boolean; message: string } | null>(null);
  const [uploading, setUploading] = useState(false);
  const jsonFileInputRef = useRef<HTMLInputElement>(null);
  // Registration target for the drafts panel's one-click "Register" button.
  // Defaults to the most recently CREATED group; a user pick sticks.
  const [draftGroupId, setDraftGroupId] = useState<string>("");
  // Category-B grammar groups every draft registration additionally joins.
  const [draftGroupBIds, setDraftGroupBIds] = useState<string[]>([]);
  const draftGroupTouchedRef = useRef(false);

  const levelOptions = LEVEL_OPTIONS[language];

  useEffect(() => {
    getGrammarGroups(language)
      // Group A flow — see WordList for the same rationale; the B slice feeds the chip.
      .then((gs) => {
        setGroups(categoryGroups(gs, "A"));
        setGroupsB(categoryGroups(gs, "B"));
      })
      .catch(() => {
        setGroups([]);
        setGroupsB([]);
      });
  }, [language]);

  // grammar id → names of the category-B groups holding it (the "B" chip + expanded badge).
  const groupBNamesById = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const g of groupsB) for (const id of g.grammarIds) m.set(id, [...(m.get(id) ?? []), g.name]);
    return m;
  }, [groupsB]);

  /** Same shape as the quiz's handler: awaited, success-only, and the local `groupsB`
   *  patched from the server's `removedFromGroupIds` — no refetch needed. */
  async function handleRemoveFromGroupB(grammarId: string) {
    if (removingFromBId) return;
    setRemovingFromBId(grammarId);
    setRemoveFromBError(null);
    try {
      const { removedFromGroupIds } = await removeGrammarFromGroupB(language, grammarId);
      const removed = new Set(removedFromGroupIds);
      setGroupsB((prev) =>
        prev.map((g) =>
          removed.has(g.id) ? { ...g, grammarIds: g.grammarIds.filter((id) => id !== grammarId) } : g
        )
      );
    } catch {
      setRemoveFromBError(t("removeFromGroupBFailed"));
    } finally {
      setRemovingFromBId(null);
    }
  }

  function toggleExpanded(id: string) {
    setRemoveFromBError(null);
    setExpandedId(expandedId === id ? null : id);
  }

  useEffect(() => {
    if (draftGroupTouchedRef.current) return;
    setDraftGroupId(latestGrammarGroup(groups)?.id ?? "");
  }, [groups]);

  useEffect(() => {
    draftGroupTouchedRef.current = false;
  }, [language]);

  // Debounce the search input — it used to fire a request (and a full
  // grammar-collection scan on the server) per keystroke.
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 300);
    return () => clearTimeout(timer);
  }, [search]);

  // Reset page when the effective search changes.
  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, searchIn]);

  const fetchItems = useCallback(() => {
    setLoading(true);
    getGrammarItems(
      language,
      {
        groupId: selectedGroupId || undefined,
        search: debouncedSearch || undefined,
        searchIn: debouncedSearch ? searchIn : undefined,
        level: level || undefined,
      },
      page,
      20
    )
      .then((result) => {
        setItems(result.items);
        setTotalPages(result.totalPages);
      })
      .catch(() => setItems([]))
      .finally(() => setLoading(false));
  }, [language, selectedGroupId, debouncedSearch, searchIn, level, page, refreshSignal]);

  useEffect(() => {
    fetchItems();
  }, [fetchItems]);

  // Queue-driven adds bump refreshSignal — refresh the search preview too.
  useEffect(() => {
    if (refreshSignal !== undefined) invalidateSearchIndex("grammar", language);
  }, [refreshSignal, language]);

  const fetchDrafts = useCallback(() => {
    getGrammarDrafts(language)
      .then(setDrafts)
      .catch(() => setDrafts([]));
  }, [language, refreshSignal]);

  useEffect(() => {
    fetchDrafts();
  }, [fetchDrafts]);

  // See docs/draft-json-format.md for the accepted file format (kind: "grammar-drafts").
  async function handleDraftsJsonFile(file: File) {
    setUploading(true);
    setUploadStatus(null);
    try {
      let parsed: unknown;
      try {
        parsed = JSON.parse(await file.text());
      } catch {
        throw new Error(t("draftsJsonInvalid"));
      }
      const obj = parsed as Record<string, unknown>;
      if (!obj || typeof obj !== "object" || !Array.isArray(obj.drafts) || obj.drafts.length === 0) {
        throw new Error(t("draftsJsonInvalid"));
      }
      if (obj.kind !== undefined && obj.kind !== "grammar-drafts") {
        throw new Error(t("draftsJsonInvalid"));
      }
      if (obj.language !== language) {
        throw new Error(`${t("draftsJsonLanguageMismatch")} (${String(obj.language)} ≠ ${language})`);
      }
      const payload = (obj.drafts as Record<string, unknown>[]).map((d, i) => {
        if (typeof d.statement !== "string" || !d.statement.trim() ||
            !Array.isArray(d.descriptions) || d.descriptions.length === 0) {
          throw new Error(`${t("draftsJsonInvalid")} (drafts[${i}])`);
        }
        return {
          statement: d.statement.trim(),
          descriptions: d.descriptions as GrammarDraft["descriptions"],
          ...(Array.isArray(d.examples) ? { examples: d.examples as GrammarDraft["examples"] } : {}),
          ...(typeof d.level === "string" && d.level ? { level: d.level } : {}),
          ...(Array.isArray(d.tags) ? { tags: d.tags as string[] } : {}),
          ...(typeof d.sourceImage === "string" && d.sourceImage ? { sourceImage: d.sourceImage } : {}),
        };
      });
      const result = await uploadGrammarDrafts(language, payload);
      setUploadStatus({ ok: true, message: `${result.created} ${t("draftsUploaded")}` });
      setDraftsOpen(true);
      fetchDrafts();
    } catch (e) {
      setUploadStatus({ ok: false, message: e instanceof Error ? e.message : t("draftsJsonInvalid") });
    } finally {
      setUploading(false);
    }
  }

  // One-click registration: skip the review modal and enqueue the draft as-is.
  // The queue attaches the selected group and deletes the draft only on full
  // success, so a failed add leaves the draft in place for a retry/review.
  function handleRegisterDraft(draft: GrammarDraft) {
    if (!onGrammarQueue) return;
    const isChinese = language === "chinese";
    const examples = (draft.examples ?? [])
      .filter((ex) => ex.sentence.trim())
      .map((ex) => {
        const trimmed = ex.sentence.trim();
        if (!isChinese) return { sentence: trimmed, translation: ex.translation };
        // Grammar drafts keep the user's chip splits as spaces in the sentence.
        const sentence = trimmed.replace(/[\s　]+/g, "");
        const splits = /[\s　]/.test(trimmed)
          ? (trimmed.match(/[\p{Script=Han}a-zA-Z]+/gu) ?? [])
          : [];
        return splits.length >= 2
          ? { sentence, translation: ex.translation, userSplits: splits }
          : { sentence, translation: ex.translation };
      });
    const groupName = groups.find((g) => g.id === draftGroupId)?.name;
    onGrammarQueue(
      draft.statement,
      language,
      {
        id: `grammar-${language}-${Date.now()}${Math.random().toString(36).slice(2, 6)}`,
        statement: draft.statement.trim(),
        transliteration: draft.transliteration?.trim() || undefined,
        descriptions: draft.descriptions ?? [],
        examples: examples.length > 0 ? examples : undefined,
        level: draft.level || undefined,
        tags: draft.tags && draft.tags.length > 0 ? draft.tags : undefined,
      },
      {
        draftId: draft.id,
        ...(groupName ? { groupNames: [groupName] } : {}),
        ...(draftGroupBIds.length > 0 ? { groupIds: draftGroupBIds } : {}),
      },
    );
  }

  async function handleDiscardDraft(draftId: string) {
    try {
      await deleteGrammarDraft(language, draftId);
    } catch {
      // draft may already be gone; refresh either way
    }
    setDiscardingDraftId(null);
    fetchDrafts();
  }

  async function handleDelete(grammarId: string) {
    try {
      await deleteGrammarItem(language, grammarId);
      invalidateSearchIndex("grammar", language);
      setDeletingId(null);
      setSelectedIds((prev) => {
        if (!prev.has(grammarId)) return prev;
        const next = new Set(prev);
        next.delete(grammarId);
        return next;
      });
      fetchItems();
    } catch {
      // keep dialog open on error
    }
  }

  async function handleRemoveFromGroup(grammarId: string) {
    if (!selectedGroupId) return;
    const updated = await modifyGrammarGroupMembers(language, selectedGroupId, [grammarId], "remove");
    setGroups((prev) => prev.map((g) => (g.id === updated.id ? updated : g)));
    fetchItems();
  }

  function toggleSelected(itemId: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(itemId)) next.delete(itemId);
      else next.add(itemId);
      return next;
    });
  }

  function toggleSelectAllOnPage() {
    const pageIds = items.map((i) => i.id);
    if (pageIds.length === 0) return;
    const allSelected = pageIds.every((id) => selectedIds.has(id));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allSelected) {
        for (const id of pageIds) next.delete(id);
      } else {
        for (const id of pageIds) next.add(id);
      }
      return next;
    });
  }

  async function handleBulkDelete() {
    if (selectedIds.size === 0) return;
    setBulkDeleting(true);
    try {
      const ids = Array.from(selectedIds);
      // Delete sequentially to keep load on the backend predictable.
      for (const id of ids) {
        await deleteGrammarItem(language, id);
      }
      invalidateSearchIndex("grammar", language);
      setSelectedIds(new Set());
      setExpandedId(null);
      setShowBulkDeleteConfirm(false);
      await fetchItems();
    } finally {
      setBulkDeleting(false);
    }
  }

  const pageIds = items.map((i) => i.id);
  const allPageSelected = pageIds.length > 0 && pageIds.every((id) => selectedIds.has(id));
  const somePageSelected = pageIds.some((id) => selectedIds.has(id));

  return (
    <div className="mx-auto max-w-4xl p-4 sm:p-6">
      {/* flex-wrap on both: four px-4 buttons beside the title overflow a 375px viewport. */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold text-gray-100">{t("grammarBrowse")}</h2>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => setShowAddModal(true)}
            className="rounded-lg border border-gray-600 px-4 py-1.5 text-sm text-gray-300 hover:bg-gray-700"
          >
            {t("addGrammar")}
          </button>
          <button
            disabled={uploading}
            onClick={() => jsonFileInputRef.current?.click()}
            className="rounded-lg border border-gray-600 px-4 py-1.5 text-sm text-gray-300 hover:bg-gray-700 disabled:opacity-50"
          >
            {uploading ? "..." : t("uploadDraftsJson")}
          </button>
          <input
            ref={jsonFileInputRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) handleDraftsJsonFile(file);
            }}
          />
          <button
            onClick={() => navigate(`/${language}/import`)}
            className="rounded-lg border border-violet-700/60 px-4 py-1.5 text-sm text-violet-300 hover:bg-gray-700"
          >
            {t("importFromSource")}
          </button>
          <button
            onClick={onBack}
            className="rounded-lg border border-gray-600 px-4 py-1.5 text-sm text-gray-300 hover:bg-gray-700"
          >
            {t("back")}
          </button>
        </div>
      </div>

      {uploadStatus && (
        <p className={`mb-3 text-sm ${uploadStatus.ok ? "text-green-400" : "text-red-400"}`}>
          {uploadStatus.message}
        </p>
      )}

      {/* Group + level filters */}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <select
          value={selectedGroupId}
          onChange={(e) => { setSelectedGroupId(e.target.value); setPage(1); }}
          className="rounded-lg border border-gray-600 bg-gray-800 px-3 py-1.5 text-sm text-gray-100 focus:border-blue-400 focus:outline-none"
        >
          <option value="">{t("grammarGroups")}: All</option>
          {groups.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name} ({g.grammarIds.length})
            </option>
          ))}
        </select>
        {levelOptions && (
          <select
            value={level}
            onChange={(e) => { setLevel(e.target.value); setPage(1); }}
            className="rounded-lg border border-gray-600 bg-gray-800 px-3 py-1.5 text-sm text-gray-100 focus:border-blue-400 focus:outline-none"
          >
            <option value="">{t("level")}</option>
            {levelOptions.map((lv) => (
              <option key={lv} value={lv}>{lv}</option>
            ))}
          </select>
        )}
        <button
          onClick={() => { setGroupPickerCategory("A"); setGroupPickerIds([]); }}
          className="rounded-lg border border-gray-600 px-3 py-1.5 text-sm text-gray-300 hover:bg-gray-700"
        >
          {t("manageGroups")}
        </button>
        <button
          onClick={() => { setGroupPickerCategory("B"); setGroupPickerIds([]); }}
          className="rounded-lg border border-amber-700/60 px-3 py-1.5 text-sm text-amber-300 hover:bg-gray-700"
        >
          {t("manageGroupB")}
        </button>
      </div>

      {/* Search */}
      <SearchPreviewInput
        value={search}
        onChange={setSearch}
        entries={previewEntries}
        onSelect={(entry) => {
          // Fetch by id — the selection may sit outside the current page/filter.
          getGrammarItemsByIds(language, [entry.id])
            .then(({ items: fetched }) => { if (fetched[0]) setEditingItem(fetched[0]); })
            .catch(() => {});
        }}
        onFirstFocus={() => setPreviewEnabled(true)}
        allowMeaningToggle
        searchIn={searchIn}
        onSearchInChange={setSearchIn}
        placeholder={t("searchGrammar")}
        className="mb-4 w-full"
      />

      {/* OCR drafts panel */}
      {drafts.length > 0 && (
        <div className="mb-4 rounded-lg border border-amber-700/60 bg-amber-950/30">
          <div className="flex items-center gap-2 px-3 py-2">
            <button
              onClick={() => setDraftsOpen((o) => !o)}
              className="flex flex-1 items-center justify-between text-sm font-medium text-amber-200"
            >
              <span>
                {t("grammarDrafts")} ({drafts.length})
              </span>
              <span className="text-xs">{draftsOpen ? "▾" : "▸"}</span>
            </button>
            {/* Target group for the per-row "Register" button (defaults to the
                newest group). */}
            {onGrammarQueue && (
              <select
                value={draftGroupId}
                onChange={(e) => {
                  draftGroupTouchedRef.current = true;
                  setDraftGroupId(e.target.value);
                }}
                title={t("registerToGroup")}
                className="max-w-[10rem] rounded border border-amber-700/60 bg-gray-800 px-2 py-1 text-xs text-gray-200"
              >
                <option value="">{t("noGroupOption")}</option>
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            )}
          </div>
          {onGrammarQueue && (
            <div className="px-3 pb-2">
              <GroupBSelect
                kind="grammar"
                language={language}
                selectedIds={draftGroupBIds}
                onChange={setDraftGroupBIds}
              />
            </div>
          )}
          {draftsOpen && (
            <div className="space-y-2 px-3 pb-3">
              {drafts.map((draft) => {
                const firstDesc = Object.values(draft.descriptions?.[0]?.text ?? {})[0] ?? "";
                const registering =
                  (grammarPendingDraftIds?.has(draft.id) || grammarPendingTerms?.has(draft.statement)) ?? false;
                return (
                  <div
                    key={draft.id}
                    className="flex flex-wrap items-center gap-3 rounded border border-gray-700 bg-gray-800/80 px-3 py-2"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm text-gray-100">
                        {draft.statement}
                        {draft.duplicate && (
                          <span className="ml-2 rounded bg-orange-900/60 px-1.5 py-0.5 align-middle text-[10px] font-medium text-orange-200">
                            {t("duplicateBadge")}
                          </span>
                        )}
                      </p>
                      {draft.transliteration && (
                        <p className="truncate text-xs text-gray-500">{draft.transliteration}</p>
                      )}
                      <p className="truncate text-xs text-gray-400">{firstDesc}</p>
                      <p className="text-xs text-gray-500">
                        {draft.sourceImage ? `${draft.sourceImage} · ` : ""}
                        {draft.createdAt ? new Date(draft.createdAt).toLocaleDateString() : ""}
                      </p>
                    </div>
                    {registering ? (
                      <span className="flex items-center gap-1 rounded border border-amber-400/60 bg-amber-900/40 px-3 py-1.5 text-xs text-amber-100">
                        <span className="animate-spin inline-block">⟳</span>
                        {t("registering")}
                      </span>
                    ) : (
                      <>
                        {onGrammarQueue && (
                          <button
                            onClick={() => handleRegisterDraft(draft)}
                            className="rounded bg-emerald-600 px-3 py-1.5 text-xs text-white hover:bg-emerald-500"
                          >
                            {t("registerDraft")}
                          </button>
                        )}
                        <button
                          onClick={() => setReviewingDraft(draft)}
                          className="rounded bg-indigo-600 px-3 py-1.5 text-xs text-white hover:bg-indigo-500"
                        >
                          {t("reviewDraft")}
                        </button>
                        <button
                          onClick={() => setDiscardingDraftId(draft.id)}
                          className="rounded bg-red-900/60 px-3 py-1.5 text-xs text-red-200 hover:bg-red-800/60"
                        >
                          {t("discardDraft")}
                        </button>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Bulk action bar */}
      {selectedIds.size > 0 && (
        <div className="mb-4 flex items-center justify-between gap-3 rounded-lg border border-gray-700 bg-gray-800/80 px-3 py-2">
          <span className="text-sm text-gray-300">
            {selectedIds.size} {t("selectedCount")}
          </span>
          <div className="action-row">
            <button
              onClick={() => setSelectedIds(new Set())}
              className="rounded-lg border border-gray-600 px-3 py-1.5 text-sm text-gray-300 hover:bg-gray-700"
            >
              {t("clearSelection")}
            </button>
            <button
              onClick={() => setGroupPickerIds([...selectedIds])}
              className="rounded-lg bg-indigo-600 px-3 py-1.5 text-sm text-white hover:bg-indigo-500"
            >
              {t("addToGroup")}
            </button>
            <button
              onClick={() => setShowBulkDeleteConfirm(true)}
              className="rounded-lg bg-red-600 px-3 py-1.5 text-sm text-white hover:bg-red-500"
            >
              {t("deleteSelected")}
            </button>
          </div>
        </div>
      )}

      {/* Items list */}
      {loading ? (
        <p className="text-gray-400">Loading...</p>
      ) : items.length === 0 ? (
        <p className="text-gray-400">{t("noGrammarItems")}</p>
      ) : (
        <>
          {/* Mobile card layout */}
          <div className="space-y-2 md:hidden">
            {items.map((item) => (
              <GrammarCard
                key={item.id}
                item={item}
                expanded={expandedId === item.id}
                onToggle={() => toggleExpanded(item.id)}
                onEdit={() => setEditingItem(item)}
                onDelete={() => setDeletingId(item.id)}
                onAddToGroup={() => setGroupPickerIds([item.id])}
                onRemoveFromGroup={selectedGroupId ? () => handleRemoveFromGroup(item.id) : null}
                groupBNames={groupBNamesById.get(item.id)}
                onRemoveFromGroupB={() => handleRemoveFromGroupB(item.id)}
                removingFromB={removingFromBId === item.id}
                removeFromBError={expandedId === item.id ? removeFromBError : null}
                selected={selectedIds.has(item.id)}
                onToggleSelect={() => toggleSelected(item.id)}
                displayGrammarDefEntries={displayGrammarDefEntries}
              />
            ))}
          </div>
          {/* Desktop table layout */}
          <table className="hidden md:table w-full table-fixed text-left text-sm [overflow-wrap:anywhere]">
            <thead>
              <tr className="border-b border-gray-700 text-gray-400">
                <th className="w-14 pb-2 pr-2 font-medium">
                  <label className="selection-target">
                    <input
                      type="checkbox"
                      aria-label="Select all on page"
                      checked={allPageSelected}
                      ref={(el) => {
                        if (el) el.indeterminate = !allPageSelected && somePageSelected;
                      }}
                      onChange={toggleSelectAllOnPage}
                      className="accent-red-500"
                    />
                  </label>
                </th>
                <th className="pb-2 pr-4 font-medium">{t("grammarStatement")}</th>
                <th className="pb-2 pr-4 font-medium">{t("grammarDescriptions")}</th>
                <th className="pb-2 pr-4 font-medium">{t("level")}</th>
                <th className="pb-2 font-medium">Tags</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <GrammarRow
                  key={item.id}
                  item={item}
                  expanded={expandedId === item.id}
                  onToggle={() => toggleExpanded(item.id)}
                  onEdit={() => setEditingItem(item)}
                  onDelete={() => setDeletingId(item.id)}
                  onAddToGroup={() => setGroupPickerIds([item.id])}
                  onRemoveFromGroup={selectedGroupId ? () => handleRemoveFromGroup(item.id) : null}
                  groupBNames={groupBNamesById.get(item.id)}
                  onRemoveFromGroupB={() => handleRemoveFromGroupB(item.id)}
                  removingFromB={removingFromBId === item.id}
                  removeFromBError={expandedId === item.id ? removeFromBError : null}
                  selected={selectedIds.has(item.id)}
                  onToggleSelect={() => toggleSelected(item.id)}
                  displayGrammarDefEntries={displayGrammarDefEntries}
                />
              ))}
            </tbody>
          </table>
        </>
      )}

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="mt-4 flex items-center justify-center gap-4">
          <button
            disabled={page <= 1}
            onClick={() => setPage((p) => p - 1)}
            className="rounded-lg px-3 py-1 text-sm text-gray-300 hover:bg-gray-700 disabled:opacity-50"
          >
            {t("previous")}
          </button>
          <span className="text-sm text-gray-400">
            {t("page")} {page} {t("of")} {totalPages}
          </span>
          <button
            disabled={page >= totalPages}
            onClick={() => setPage((p) => p + 1)}
            className="rounded-lg px-3 py-1 text-sm text-gray-300 hover:bg-gray-700 disabled:opacity-50"
          >
            {t("next")}
          </button>
        </div>
      )}

      {/* Add modal */}
      {showAddModal && (
        <GrammarFormModal
          language={language}
          onSave={() => { setShowAddModal(false); invalidateSearchIndex("grammar", language); fetchItems(); }}
          onClose={() => setShowAddModal(false)}
          onQueue={onQueue}
          onGrammarQueue={onGrammarQueue}
          pendingTerms={pendingTerms}
          succeededTerms={succeededTerms}
          refreshSignal={refreshSignal}
        />
      )}

      {/* Edit modal */}
      {editingItem && (
        <GrammarFormModal
          language={language}
          editItem={editingItem}
          onSave={() => { setEditingItem(null); invalidateSearchIndex("grammar", language); fetchItems(); }}
          onClose={() => setEditingItem(null)}
          onQueue={onQueue}
          onGrammarUpdateQueue={onGrammarUpdateQueue}
          pendingTerms={pendingTerms}
          succeededTerms={succeededTerms}
          refreshSignal={refreshSignal}
        />
      )}

      {/* Draft review modal — create mode with prefill.
          onDraftSave (the "Save Draft" button / Enter) writes edits back to the
          draft; the explicit "Register" button enqueues into the shared grammar
          queue (the drafts panel's selected group + draftId ride along so the
          QUEUE attaches groups and deletes the draft on success) and the modal closes immediately so the
          next draft can be reviewed. Without onGrammarQueue the modal falls back
          to awaiting smartAddGrammarItem directly, where onSave — firing only on
          success — is the delete-draft signal. */}
      {reviewingDraft && (
        <GrammarFormModal
          language={language}
          initialItem={{
            statement: reviewingDraft.statement,
            transliteration: reviewingDraft.transliteration,
            descriptions: reviewingDraft.descriptions,
            examples: reviewingDraft.examples,
            level: reviewingDraft.level,
            tags: reviewingDraft.tags,
          }}
          initialGroups={
            draftGroupId ? [groups.find((g) => g.id === draftGroupId)?.name ?? ""].filter(Boolean) : undefined
          }
          onGrammarQueue={
            onGrammarQueue
              ? (statement, lang, payload, opts) =>
                  onGrammarQueue(statement, lang, payload, { ...opts, draftId: reviewingDraft.id })
              : undefined
          }
          onDraftSave={async (updates) => {
            await updateGrammarDraft(language, reviewingDraft.id, updates);
            setReviewingDraft(null);
            fetchDrafts();
          }}
          onSave={async () => {
            await deleteGrammarDraft(language, reviewingDraft.id).catch(() => {});
            setReviewingDraft(null);
            invalidateSearchIndex("grammar", language);
            fetchDrafts();
            fetchItems();
          }}
          onClose={() => setReviewingDraft(null)}
          onQueue={onQueue}
          pendingTerms={pendingTerms}
          succeededTerms={succeededTerms}
          refreshSignal={refreshSignal}
        />
      )}

      {/* Discard draft confirmation dialog */}
      {discardingDraftId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60" onClick={() => setDiscardingDraftId(null)}>
          <div className="rounded-xl bg-gray-800 p-6 shadow-lg" onClick={(e) => e.stopPropagation()}>
            <p className="mb-4 text-sm text-gray-200">{t("discardDraftConfirm")}</p>
            <div className="flex justify-end gap-3">
              <button
                onClick={() => setDiscardingDraftId(null)}
                className="rounded-lg border border-gray-600 px-4 py-2 text-sm text-gray-300 hover:bg-gray-700"
              >
                {t("cancel")}
              </button>
              <button
                onClick={() => handleDiscardDraft(discardingDraftId)}
                className="rounded-lg bg-red-600 px-4 py-2 text-sm text-white hover:bg-red-500"
              >
                {t("discardDraft")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Group picker modal */}
      {groupPickerIds && (
        <GroupPickerModal
          kind="grammar"
          language={language}
          itemIds={groupPickerIds}
          category={groupPickerCategory}
          onClose={() => setGroupPickerIds(null)}
          onDone={(updated) => {
            setGroups(categoryGroups(updated as GrammarGroup[], "A"));
            setGroupsB(categoryGroups(updated as GrammarGroup[], "B"));
            fetchItems();
          }}
        />
      )}

      {/* Delete confirmation dialog */}
      {deletingId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60" onClick={() => setDeletingId(null)}>
          <div className="rounded-xl bg-gray-800 p-6 shadow-lg" onClick={(e) => e.stopPropagation()}>
            <p className="mb-4 text-sm text-gray-200">{t("deleteGrammarConfirm")}</p>
            <div className="flex justify-end gap-3">
              <button
                onClick={() => setDeletingId(null)}
                className="rounded-lg border border-gray-600 px-4 py-2 text-sm text-gray-300 hover:bg-gray-700"
              >
                {t("cancel")}
              </button>
              <button
                onClick={() => handleDelete(deletingId)}
                className="rounded-lg bg-red-600 px-4 py-2 text-sm text-white hover:bg-red-500"
              >
                {t("deleteGrammar")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bulk delete confirmation dialog */}
      {showBulkDeleteConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60" onClick={() => !bulkDeleting && setShowBulkDeleteConfirm(false)}>
          <div className="rounded-xl bg-gray-800 p-6 shadow-lg" onClick={(e) => e.stopPropagation()}>
            <p className="mb-4 text-sm text-gray-200">
              {selectedIds.size} {t("selectedCount")} — {t("deleteGrammarConfirm")}
            </p>
            <div className="flex justify-end gap-3">
              <button
                disabled={bulkDeleting}
                onClick={() => setShowBulkDeleteConfirm(false)}
                className="rounded-lg border border-gray-600 px-4 py-2 text-sm text-gray-300 hover:bg-gray-700 disabled:opacity-50"
              >
                {t("cancel")}
              </button>
              <button
                disabled={bulkDeleting}
                onClick={handleBulkDelete}
                className="rounded-lg bg-red-600 px-4 py-2 text-sm text-white hover:bg-red-500 disabled:opacity-50"
              >
                {t("deleteSelected")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
