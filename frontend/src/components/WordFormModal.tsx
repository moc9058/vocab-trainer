import AppDialog from "./AppDialog";
import { useId, useState, useEffect } from "react";
import { useI18n } from "../i18n/context";
import { getFilters, smartAddWord, getGroups } from "../api/vocab";
import { categoryGroups, displayTranslation, type Word, type WordMeaning, type WordGroup } from "../types";
import ExampleSentenceEditor, { type ExampleFormState } from "./ExampleSentenceEditor";
import PinyinInput from "./PinyinInput";
import GroupBMembership from "./GroupBMembership";

interface MeaningFormState {
  translations: { lang: string; text: string }[];
  pinyinsRaw?: string;
  exampleIds?: string[];
}

type SmartAddPayload = Parameters<typeof smartAddWord>[1];

interface Props {
  language: string;
  word?: Word;
  onSave: (word: Omit<Word, "id"> & { id?: string; groupIds?: string[]; groupBIds?: string[]; inGroupB?: boolean }) => Promise<void>;
  onClose: () => void;
  onQueue?: (term: string, language: string, payload: SmartAddPayload) => void;
  onQueueEdit?: (data: Omit<Word, "id"> & { id: string; groupIds?: string[]; groupBIds?: string[]; inGroupB?: boolean }) => void;
  pendingTerms?: Set<string>;
  succeededTerms?: Set<string>;
  refreshSignal?: number;
}

export default function WordFormModal({ language, word, onSave, onClose, onQueue, onQueueEdit, pendingTerms, succeededTerms, refreshSignal }: Props) {
  const { t } = useI18n();
  const formId = useId();
  const [term, setTerm] = useState(word?.term ?? "");
  const [transliteration, setTransliteration] = useState(word?.transliteration ?? "");
  const [meanings, setMeanings] = useState<MeaningFormState[]>(() => {
    if (word?.definitions && word.definitions.length > 0) {
      return word.definitions.map((m) => ({
        translations: Object.entries(m.text || {}).map(([lang, text]) => ({ lang, text })),
        pinyinsRaw: m.pinyins?.join(", ") ?? "",
        exampleIds: m.exampleIds,
      }));
    }
    return [{  translations: [{ lang: "en", text: "" }], pinyinsRaw: "" }];
  });
  const [topics, setTopics] = useState<Set<string>>(new Set(word?.topics ?? []));
  const [level, setLevel] = useState(word?.level ?? "");
  const [examples, setExamples] = useState<ExampleFormState[]>(
    word?.examples?.map((e) => ({
      id: e.id,
      sentence: e.sentence,
      translation: displayTranslation(e.translation),
      originalTranslation: e.translation ?? "",
      locked: true,
    })) ?? []
  );
  const [notes, setNotes] = useState(word?.notes ?? "");
  const [availableTopics, setAvailableTopics] = useState<string[]>([]);
  const [groups, setGroups] = useState<WordGroup[]>([]);
  const [selectedGroupIds, setSelectedGroupIds] = useState<Set<string>>(new Set());
  const [groupsB, setGroupsB] = useState<WordGroup[]>([]);
  const [selectedGroupBIds, setSelectedGroupBIds] = useState<Set<string>>(new Set());
  const [loadedMembership, setLoadedMembership] = useState(false);
  const [inGroupB, setInGroupB] = useState(false);
  const [originalInGroupB, setOriginalInGroupB] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  // True while ExampleSentenceEditor has at least one chip mid-smartAddWord.
  // Used to lock Cancel + backdrop click so we don't drop the modal while a
  // word is being half-created.
  const [chipsInFlight, setChipsInFlight] = useState(false);

  useEffect(() => {
    getFilters(language)
      .then((f) => setAvailableTopics(f.topics))
      .catch(() => {});
  }, [language]);

  useEffect(() => {
    setLoadedMembership(false);
    if (!word?.id) {
      setGroups([]);
      setSelectedGroupIds(new Set());
      setGroupsB([]);
      setSelectedGroupBIds(new Set());
      return;
    }
    let cancelled = false;
    getGroups(language)
      .then((all) => {
        if (cancelled) return;
        const loadedGroups = categoryGroups(all, "A");
        setGroups(loadedGroups);
        setSelectedGroupIds(new Set(
          loadedGroups.filter((group) => group.wordIds.includes(word.id)).map((group) => group.id)
        ));
        const loadedB = categoryGroups(all, "B");
        setGroupsB(loadedB);
        const membership = loadedB.some(group => group.wordIds.includes(word.id));
        setInGroupB(membership);
        setOriginalInGroupB(membership);
        setLoadedMembership(true);
        setSelectedGroupBIds(new Set(
          loadedB.filter((group) => group.wordIds.includes(word.id)).map((group) => group.id)
        ));
      })
      .catch(() => {
        if (cancelled) return;
        setGroups([]);
        setSelectedGroupIds(new Set());
        setGroupsB([]);
        setSelectedGroupBIds(new Set());
      });
    return () => { cancelled = true; };
  }, [language, word?.id]);

  function buildDefinitions(): WordMeaning[] {
    const result: WordMeaning[] = [];
    for (const m of meanings) {
      const text: Record<string, string> = {};
      for (const tr of m.translations) {
        if (tr.lang.trim() && tr.text.trim()) text[tr.lang.trim()] = tr.text.trim();
      }
      if (Object.keys(text).length > 0) {
        const pinyins = m.pinyinsRaw
          ? m.pinyinsRaw.split(",").map((s) => s.trim()).filter(Boolean)
          : undefined;
        result.push({ text, ...(pinyins?.length ? { pinyins } : {}), ...(m.exampleIds ? { exampleIds: m.exampleIds } : {}) });
      }
    }
    return result;
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!term.trim()) return;
    const defs = buildDefinitions();
    if (defs.length === 0) return;

    const isChinese = language === "chinese";
    const cleanExamples = examples
      .filter((ex) => ex.sentence.trim())
      .map(({ id, sentence, translation, originalTranslation }) => {
        const trimmed = sentence.trim();
        // If the user hasn't changed the translation display value, round-trip the
        // original (possibly multi-lang) translation object so we don't flatten it.
        const resolvedTranslation: string | Record<string, string> =
          translation === displayTranslation(originalTranslation) ? originalTranslation : translation;
        if (isChinese) {
          const cleanSentence = trimmed.replace(/[\s　]+/g, "");
          if (/[\s　]/.test(trimmed)) {
            const splits = trimmed.match(/[\p{Script=Han}a-zA-Z]+/gu) ?? [];
            if (splits.length >= 2) return { id, sentence: cleanSentence, translation: resolvedTranslation, userSplits: splits };
          }
          return { id, sentence: cleanSentence, translation: resolvedTranslation };
        }
        return { id, sentence: trimmed, translation: resolvedTranslation };
      });

    const payload = {
      term: term.trim(),
      transliteration: transliteration.trim() || undefined,
      definitions: defs,
      topics: [...topics],
      level: level.trim() || undefined,
      examples: cleanExamples,
      notes: notes.trim() || undefined,
    };

    const membership = loadedMembership
      ? {
          groupIds: [...selectedGroupIds],
          ...(language === "chinese"
            ? inGroupB !== originalInGroupB ? { inGroupB: inGroupB && selectedGroupIds.size > 0 } : {}
            : { groupBIds: [...selectedGroupBIds] }),
        }
      : {};
    if (word?.id && onQueueEdit) {
      onQueueEdit({ ...payload, id: word.id, ...membership });
      onClose();
      return;
    }

    setSaving(true);
    setError("");
    try {
      await onSave({
        ...(word ? { id: word.id } : {}),
        ...payload,
        ...(word?.id ? membership : language === "chinese" ? { inGroupB } : {}),
      });
      onClose();
    } catch (err) {
      setError(String(err));
    } finally {
      setSaving(false);
    }
  }

  function updateMeaning(idx: number, update: Partial<MeaningFormState>) {
    setMeanings((prev) => prev.map((m, i) => (i === idx ? { ...m, ...update } : m)));
  }

  function updateTranslation(meaningIdx: number, trIdx: number, update: Partial<{ lang: string; text: string }>) {
    setMeanings((prev) =>
      prev.map((m, i) =>
        i === meaningIdx
          ? { ...m, translations: m.translations.map((tr, j) => (j === trIdx ? { ...tr, ...update } : tr)) }
          : m
      )
    );
  }

  return (
    <AppDialog label={t(word ? "editWord" : "addWord")} onClose={chipsInFlight ? undefined : onClose}>
      <div className="dialog-panel">
        <h2 className="app-section-title mb-2">
          {word ? t("editWord") : t("addWord")}
        </h2>

        {error && <p className="mb-3 text-sm text-red-400">{error}</p>}

        <form onSubmit={handleSubmit} className="dialog-form">
          <div className="dialog-body space-y-4">
          {/* Term */}
          <div>
            <label className="mb-1 block text-sm text-gray-400">{t("term")} *</label>
            <input
              type="text"
              value={term}
              onChange={(e) => setTerm(e.target.value)}
              required
              readOnly={!!word}
              className={`w-full rounded-lg border border-gray-600 px-3 py-2 text-sm text-gray-100 focus:outline-none ${
                word
                  ? "cursor-not-allowed bg-gray-800 text-gray-400"
                  : "bg-gray-700 focus:border-blue-400"
              }`}
            />
          </div>

          {/* Transliteration */}
          <div>
            <label className="mb-1 block text-sm text-gray-400">{t("transliteration")}</label>
            {language === "chinese" ? (
              <PinyinInput
                value={transliteration}
                onChange={setTransliteration}
                className="app-field w-full"
              />
            ) : (
              <input
                type="text"
                value={transliteration}
                onChange={(e) => setTransliteration(e.target.value)}
                className="app-field w-full"
              />
            )}
          </div>

          {/* Examples */}
          <ExampleSentenceEditor
            language={language}
            examples={examples}
            setExamples={setExamples}
            selectedGroupIds={word?.id ? selectedGroupIds : new Set()}
            currentTerm={term}
            pendingTerms={pendingTerms}
            succeededTerms={succeededTerms}
            refreshSignal={refreshSignal}
            onQueue={onQueue}
            extraGroupIds={language !== "chinese" ? [...selectedGroupBIds] : undefined}
            inGroupB={language === "chinese" && inGroupB ? true : undefined}
            onChipInFlightChange={setChipsInFlight}
          />

          {/* Groups */}
          {word?.id && groups.length > 0 && (
            <div>
              <label className="mb-1 block text-sm text-gray-400">{t("groups")}</label>
              <div className="flex max-h-32 flex-wrap gap-1.5 overflow-y-auto rounded-lg border border-gray-600 bg-gray-700 p-2">
                {groups.map((group) => {
                  const selected = selectedGroupIds.has(group.id);
                  return (
                    <button
                      key={group.id}
                      type="button"
                      onClick={() => {
                        // Single-select: a word belongs to at most ONE category-A
                        // group and the server enforces it on write, so letting two
                        // be checked here would only promise what the save cannot keep.
                        setSelectedGroupIds((prev) =>
                          prev.has(group.id) ? new Set() : new Set([group.id])
                        );
                      }}
                      className={`rounded-full px-2 py-0.5 text-xs ${
                        selected
                          ? "bg-indigo-600 text-white"
                          : "bg-gray-600 text-gray-300 hover:bg-gray-500"
                      }`}
                    >
                      {group.name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {language === "chinese" && (
            <GroupBMembership checked={inGroupB} onChange={setInGroupB}
              disabled={!!word?.id && (!loadedMembership || (!inGroupB && selectedGroupIds.size === 0))} />
          )}
          {language !== "chinese" && word?.id && groupsB.length > 0 && (
            <div>
              <label className="mb-1 block text-sm text-amber-300/80">Group B</label>
              <div className="flex max-h-32 flex-wrap gap-1.5 overflow-y-auto rounded-lg border border-gray-600 bg-gray-700 p-2">
                {groupsB.map((group) => {
                  const selected = selectedGroupBIds.has(group.id);
                  return (
                    <button
                      key={group.id}
                      type="button"
                      onClick={() => {
                        setSelectedGroupBIds((prev) => {
                          const next = new Set(prev);
                          if (next.has(group.id)) next.delete(group.id);
                          else next.add(group.id);
                          return next;
                        });
                      }}
                      className={`rounded-full border px-2 py-0.5 text-xs ${
                        selected
                          ? "border-amber-500 bg-amber-600/30 text-amber-200"
                          : "border-gray-600 text-gray-400 hover:border-amber-600/60 hover:text-amber-300"
                      }`}
                    >
                      {group.name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Definitions (Meanings) */}
          <div>
            <div className="mb-1 flex items-center justify-between">
              <label className="text-sm text-gray-400">{t("definition")} *</label>
              <button
                type="button"
                onClick={() => setMeanings([...meanings, {  translations: [{ lang: "en", text: "" }], pinyinsRaw: "" }])}
                className="text-xs text-blue-400 hover:text-blue-300"
              >
                + {t("addDefinition")}
              </button>
            </div>
            {meanings.map((meaning, mi) => (
              <div key={mi} className="mb-3 rounded-lg border border-gray-600 bg-gray-700 p-3">
                <div className="mb-2 flex items-center gap-2">
                  {meanings.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setMeanings(meanings.filter((_, j) => j !== mi))}
                      className="text-xs text-red-400 hover:text-red-300"
                    >
                      {t("removeDefinition")}
                    </button>
                  )}
                </div>
                {language === "chinese" && (
                  <div className="mb-2">
                    <PinyinInput
                      value={meaning.pinyinsRaw ?? ""}
                      onChange={(v) => updateMeaning(mi, { pinyinsRaw: v })}
                      placeholder="Pinyin(s), comma-separated (e.g. hǎo, hào)"
                      className="w-full rounded border border-gray-600 bg-gray-800 px-2 py-1 text-sm text-gray-100 focus:border-blue-400 focus:outline-none"
                    />
                  </div>
                )}
                {meaning.translations.map((tr, ti) => (
                  <div key={ti} className="mb-1 flex gap-2">
                    <input
                      type="text"
                      value={tr.lang}
                      onChange={(e) => updateTranslation(mi, ti, { lang: e.target.value })}
                      placeholder={t("definitionLanguage")}
                      className="w-20 rounded border border-gray-600 bg-gray-800 px-2 py-1 text-sm text-gray-100 focus:border-blue-400 focus:outline-none"
                    />
                    <textarea
                      rows={2}
                      value={tr.text}
                      onChange={(e) => updateTranslation(mi, ti, { text: e.target.value })}
                      placeholder={t("definitionText")}
                      className="flex-1 resize-y rounded border border-gray-600 bg-gray-800 px-2 py-1 text-sm text-gray-100 focus:border-blue-400 focus:outline-none"
                    />
                    {meaning.translations.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          updateMeaning(mi, { translations: meaning.translations.filter((_, j) => j !== ti) })
                        }
                        className="text-xs text-red-400 hover:text-red-300 shrink-0"
                      >
                        x
                      </button>
                    )}
                  </div>
                ))}
                <button
                  type="button"
                  onClick={() =>
                    updateMeaning(mi, { translations: [...meaning.translations, { lang: "", text: "" }] })
                  }
                  className="mt-1 text-xs text-blue-400 hover:text-blue-300"
                >
                  + {t("addDefinition")}
                </button>
              </div>
            ))}
          </div>

          {/* Level */}
          <div>
            <label className="mb-1 block text-sm text-gray-400">{t("level")}</label>
            <input
              type="text"
              value={level}
              onChange={(e) => setLevel(e.target.value)}
              className="app-field w-full"
            />
          </div>

          {/* Topics */}
          {availableTopics.length > 0 && (
            <div>
              <label className="mb-1 block text-sm text-gray-400">{t("topic")}</label>
              <div className="flex max-h-32 flex-wrap gap-1.5 overflow-y-auto rounded-lg border border-gray-600 bg-gray-700 p-2">
                {availableTopics.map((tp) => (
                  <button
                    key={tp}
                    type="button"
                    onClick={() => {
                      const next = new Set(topics);
                      if (next.has(tp)) next.delete(tp);
                      else next.add(tp);
                      setTopics(next);
                    }}
                    className={`rounded-full px-2 py-0.5 text-xs ${
                      topics.has(tp)
                        ? "bg-blue-600 text-white"
                        : "bg-gray-600 text-gray-300 hover:bg-gray-500"
                    }`}
                  >
                    {tp}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Notes */}
          <div>
            <label htmlFor={`${formId}-notes`} className="mb-1 block text-sm text-gray-400">{t("notes")}</label>
            <textarea
              id={`${formId}-notes`}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={2}
              className="app-field w-full"
            />
          </div>

          {/* Actions */}
          </div>
          <div className="dialog-footer">
            <button
              type="button"
              disabled={chipsInFlight}
              onClick={onClose}
              className="app-button app-button-secondary"
              title={chipsInFlight ? "Wait for word generation to finish" : ""}
            >
              {t("cancel")}
            </button>
            <button
              type="submit"
              disabled={saving || !term.trim() || buildDefinitions().length === 0}
              aria-busy={saving || undefined}
              className="app-button app-button-primary"
            >
              {saving ? "..." : t("save")}
            </button>
          </div>
        </form>
      </div>
    </AppDialog>
  );
}
