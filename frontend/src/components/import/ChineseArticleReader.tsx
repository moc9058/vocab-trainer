import { ApiError } from "../../api/client";
import type { ChineseArticleRegistrationResult } from "../../api/vocab";
import ChineseWordEditor from './ChineseWordEditor';
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { getImportRevision, getImportSession, startChineseArticleRepair } from "../../api/import";
import type { ChineseWordRegistration } from "../../hooks/useImportSession";
import { useI18n } from "../../i18n/context";
import { defaultWordGroup, type ChineseArticleWord, type ChineseGlossLanguage, type ImportSession, type WordGroup } from "../../types";
import { chineseReaderSentences, chineseRegistrationRow } from "../../utils/chineseArticleView";

const preference = "chineseArticleGlossLanguage";
const choices = { ko: "한국어", ja: "日本語", en: "English" } as const;

export function chineseArticleLanguage(fallback: ChineseGlossLanguage): ChineseGlossLanguage {
  const stored = localStorage.getItem(preference);
  return stored === "ko" || stored === "ja" || stored === "en" ? stored : fallback;
}

type RepairKind = Parameters<typeof startChineseArticleRepair>[1];
interface Props {
  session: ImportSession;
  language: ChineseGlossLanguage;
  onLanguage: (language: ChineseGlossLanguage) => void;
  groups: WordGroup[];
  groupBNamesFromGrammar: string[];
  openSentence?: { index: number; sequence: number };
  prepare: () => Promise<ImportSession | null>;
  accept: (session: ImportSession) => void;
  register: (id: string, target: "A" | "B", article: ChineseWordRegistration) => void;
}

export default function ChineseArticleReader({ session, language, onLanguage, groups, groupBNamesFromGrammar, openSentence, prepare, accept, register }: Props) {
  const { t } = useI18n();
  const [selected, setSelected] = useState<{ index: number; id: string; gap?: ChineseArticleWord }>();
  const [addOpen, setAddOpen] = useState(false);
  const [registration, setRegistration] = useState<{ id: string; target: "A" | "B"; result: ChineseArticleRegistrationResult }>();
  const [editOpen, setEditOpen] = useState(false);
  const [wordGroupId, setWordGroupId] = useState<string>();
  const [groupBNames, setGroupBNames] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [revisionId, setRevisionId] = useState(session.activeRevisionId);
  const [pollAttempt, setPollAttempt] = useState(0);
  const repairKey = useRef<{ kind: RepairKind; revision: number; sentenceIndex?: number; key: string } | undefined>(undefined);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const panel = useRef<HTMLElement>(null);
  const sentenceList = useRef<HTMLOListElement>(null);
  const [anchor, setAnchor] = useState({ left: 12, top: 12 });
  const sentences = useMemo(() => chineseReaderSentences(session), [session]);
  const chosen = sentences.find(entry => entry.sentence.index === selected?.index);
  const word = chosen?.analysis.words.find(entry => entry.id === selected?.id) ?? selected?.gap;
  const preferredDefinition = word?.definitions[language]?.trim();
  const definitionLanguages = preferredDefinition ? [language] :
    (Object.keys(choices) as ChineseGlossLanguage[]).filter(key => word?.definitions[key]?.trim());
  const row = word && chosen ? chineseRegistrationRow(session, chosen.sentence, word) : undefined;
  const nextWord = word && chosen && !selected?.gap ? chosen.analysis.words[chosen.analysis.words.indexOf(word) + 1] : undefined;
  const nextRow = nextWord && chosen ? chineseRegistrationRow(session, chosen.sentence, nextWord) : undefined;
  const editable = (item: typeof row) => !item?.existingWordId && !Object.values(item?.registrations ?? {}).some(value => value.status !== "failed") && item?.status !== "registered" && item?.status !== "duplicate";
  const incomplete = !!session.analysisProgress && session.analysisProgress.nextChunk < session.analysisProgress.chunks.length;
  const registering = session.items.some(item => Object.values(item.registrations ?? {}).some(state => state.status === "queued"));
  const busy = submitting || !!revisionId || !!session.activeRevisionId;
  const aGroups = groups.filter(group => (group.category ?? "A") === "A");
  const bNames = [...new Set([...groups.filter(group => group.category === "B").map(group => group.name), ...groupBNamesFromGrammar, ...session.groupBNames])];

  const outcome = registration?.id === word?.id ? registration?.result : undefined;

  function close(restore = true) {
    setSelected(undefined);
    setAddOpen(false);
    setEditOpen(false);
    if (restore) trigger.current?.focus({ preventScroll: true });
  }

  function open(button: HTMLButtonElement, index: number, word: ChineseArticleWord) {
    trigger.current = button;
    setSelected({ index, id: word.id });
    setRegistration(undefined);
    setAddOpen(false);
    setEditOpen(false);
    setWordGroupId(session.wordGroupId ?? defaultWordGroup(aGroups)?.id);
    setGroupBNames(session.groupBNames);
  }

  useEffect(() => {
    if (openSentence) sentenceList.current?.querySelector<HTMLElement>(`[data-sentence-index="${openSentence.index}"]`)?.scrollIntoView({ block: "nearest" });
  }, [openSentence?.sequence]);

  useLayoutEffect(() => {
    if (!selected) return;
    function place() {
      const rect = trigger.current?.getBoundingClientRect();
      const popup = panel.current;
      if (!rect || !popup) return;
      const left = Math.max(12, Math.min(rect.left, window.innerWidth - popup.offsetWidth - 12));
      const below = rect.bottom + 8;
      const top = below + popup.offsetHeight <= window.innerHeight - 12 ? below :
        Math.max(12, Math.min(rect.top - popup.offsetHeight - 8, window.innerHeight - popup.offsetHeight - 12));
      setAnchor({ left, top });
    }
    function key(event: KeyboardEvent) {
      if (event.key === "Escape") { event.preventDefault(); close(); }
    }
    function outside(event: PointerEvent) {
      if (event.target instanceof Element && event.target.closest("[data-article-language]")) return;
      if (event.target instanceof Node && !panel.current?.contains(event.target) && !trigger.current?.contains(event.target)) close(false);
    }
    place();
    const resize = new ResizeObserver(place);
    if (panel.current) resize.observe(panel.current);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    window.addEventListener("keydown", key);
    document.addEventListener("pointerdown", outside);
    return () => {
      resize.disconnect();
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("keydown", key);
      document.removeEventListener("pointerdown", outside);
    };
  }, [selected]);
  useEffect(() => {
    if (!selected || !panel.current) return;
    panel.current.scrollTop = 0;
    panel.current.focus({ preventScroll: true });
  }, [selected]);

  useEffect(() => {
    if (!revisionId) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let failures = 0;
    async function poll() {
      try {
        const revision = await getImportRevision("chinese", session.id, revisionId!, controller.signal);
        failures = 0;
        setError("");
        if (["queued", "running"].includes(revision.state)) {
          timer = setTimeout(() => void poll(), 2500);
          return;
        }
        const saved = await getImportSession("chinese", session.id, controller.signal);
        if (controller.signal.aborted) return;
        accept(saved);
        setRevisionId(saved.activeRevisionId);
        if (revision.repairCounts) {
          setNotice(t(revision.kind === "fill-missing-vocabulary" ? "chineseGapResult" : "chineseFieldResult")
            .replace("{added}", String(revision.repairCounts.added))
            .replace("{completed}", String(revision.repairCounts.completed))
            .replace("{remaining}", String(revision.repairCounts.remaining)));
        } else if (revision.state === "failed") {
          setError(t(revision.error === "IMPORT_STORAGE_LIMIT" ? "importAnalysisTooLarge" : "chineseRepairFailed"));
        }
      } catch {
        if (controller.signal.aborted) return;
        failures++;
        setError(t("chineseRepairReconnect"));
        timer = setTimeout(() => void poll(), Math.min(15000, 1500 * 2 ** failures));
      }
    }
    void poll();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [session.id, revisionId, accept, t, pollAttempt]);

  async function repair(kind: RepairKind, sentenceIndex?: number) {
    if (busy || incomplete) return;
    setError(""); setNotice(""); setSubmitting(true);
    try {
      const saved = await prepare();
      if (!saved) return;
      const revision = saved.contentRevision ?? 0;
      const key = repairKey.current?.kind === kind && repairKey.current.revision === revision && repairKey.current.sentenceIndex === sentenceIndex ? repairKey.current.key : crypto.randomUUID();
      repairKey.current = { revision, kind, key, sentenceIndex };
      const result = await startChineseArticleRepair(saved.id, kind, revision, key, sentenceIndex);
      repairKey.current = undefined;
      if (result.revisionId) {
        close();
        setRevisionId(result.revisionId);
      } else {
        setNotice(t(kind === "fill-missing-vocabulary" ? "chineseNoGaps" : "chineseNoFields"));
      }
    } catch (err) {
      setError(err instanceof ApiError && err.status === 503 ? t("chineseRepairPaused") : err instanceof Error ? err.message : t("chineseRepairFailed"));
    } finally {
      setSubmitting(false);
    }
  }

  function add(target: "A" | "B", reuseVersion?: string) {
    if (!word || !chosen || busy || registering) return;
    setRegistration(undefined);
    register(row?.id ?? word.id, target, { sentence: chosen.sentence, word,
      wordGroupId, groupBNames, reuseVersion, onResult: result => setRegistration({ id: word.id, target, result }) });
  }

  let sourceCursor = 0;
  const raw = sentences.map(({ sentence, analysis, protectedRanges }) => {
    const before = session.text.slice(sourceCursor, analysis.sourceStart);
    sourceCursor = analysis.sourceStart + sentence.text.length;
    const words = analysis.words;
    const gaps: { start: number; end: number }[] = [];
    let at = 0;
    for (const char of sentence.text) {
      const end = at + char.length;
      if (/\p{L}/u.test(char) && !words.some(word => word.range.start <= at && word.range.end >= end) &&
          !protectedRanges.some(range => range.start <= at && range.end >= end)) {
        const prior = gaps.at(-1);
        if (prior?.end === at) prior.end = end;
        else gaps.push({ start: at, end });
      }
      at = end;
    }
    const spans = [...words.map(word => ({ ...word.range, word })), ...gaps.map(gap => ({ ...gap, word: undefined }))]
      .sort((a, b) => a.start - b.start);
    let cursor = 0;
    return <Fragment key={sentence.index}>{before}{spans.map(span => {
      const plain = sentence.text.slice(cursor, span.start);
      cursor = span.end;
      return <Fragment key={span.start}>{plain}{span.word ?
        <button type="button" aria-haspopup="dialog" aria-expanded={selected?.index === sentence.index && selected.id === span.word.id}
          className="inline whitespace-pre-wrap rounded-sm underline decoration-indigo-400 underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-300"
          onClick={event => open(event.currentTarget, sentence.index, span.word!)}>{span.word.surface}</button> :
        <button type="button" aria-label={`${t("chineseUncovered")} ${sentence.text.slice(span.start, span.end)}`}
          className="inline whitespace-pre-wrap rounded-sm underline decoration-dotted decoration-amber-400 underline-offset-4"
          disabled={busy || incomplete} onClick={event => {
            const surface = sentence.text.slice(span.start, span.end);
            const gap = { id: `gap-${span.start}`, surface, lemma: surface, range: { start: span.start, end: span.end }, definitions: {} };
            open(event.currentTarget, sentence.index, gap);
            setSelected({ index: sentence.index, id: gap.id, gap });
            setEditOpen(true);
          }}>{sentence.text.slice(span.start, span.end)}</button>}</Fragment>;
    })}{sentence.text.slice(cursor)}</Fragment>;
  });

  return <div className="space-y-5">
    <div className="flex flex-wrap items-center gap-2">
      <div role="group" data-article-language aria-label={t("chineseGlossLanguage")} className="flex rounded-lg border border-gray-700">
        {(Object.keys(choices) as ChineseGlossLanguage[]).map(key =>
          <button key={key} lang={key} type="button" aria-pressed={language === key} className={`min-h-10 px-3 text-sm ${language === key ? "bg-indigo-900 text-white" : "text-gray-300"}`}
            onClick={() => { localStorage.setItem(preference, key); onLanguage(key); }}>{choices[key]}</button>)}
      </div>
      <button type="button" className="app-button" disabled={busy || incomplete} onClick={() => void repair("fill-missing-vocabulary")}>{t("chineseFillGaps")}</button>
      <button type="button" className="app-button" disabled={busy || incomplete} onClick={() => void repair("complete-missing-fields")}>{t("chineseCompleteFields")}</button>
    </div>
    {busy && <p role="status" className="text-sm text-indigo-200">{t("chineseRepairWorking")}</p>}
    {notice && <p role="status" className="text-sm text-indigo-200">{notice}</p>}
    {error && <p role="alert" className="text-sm text-rose-300">{error} {revisionId &&
      <button className="underline" onClick={() => { setError(""); setPollAttempt(value => value + 1); }}>{t("importRetry")}</button>}</p>}
    <div lang="zh" data-testid="chinese-article-source" className="whitespace-pre-wrap break-words rounded-xl border border-gray-700 bg-gray-900 p-4 text-lg leading-[2] text-gray-100">
      {raw}{session.text.slice(sourceCursor)}
    </div>
    <ol ref={sentenceList} aria-label={t("chineseSentenceList")} className="divide-y divide-gray-800 rounded-xl border border-gray-700 bg-gray-900">
      {sentences.map(({ sentence, analysis }) => <li key={sentence.index} data-sentence-index={sentence.index} className="break-words p-4">
        <div lang="zh" className="whitespace-pre-wrap text-base text-gray-100">{sentence.text}</div>
        <div lang="zh-Latn" className="text-sm text-indigo-200">{analysis.pinyin ?? t("chineseMissingReading")}</div>
        <div lang={language} className="text-sm text-gray-300">{analysis.translations[language] ?? t("chineseMissingTranslation")}</div>
        {!analysis.translations[language] && (Object.entries(analysis.translations).filter(([, value]) => !!value).map(([key, value]) =>
          <div key={key} lang={key} className="text-sm text-gray-400">{choices[key as ChineseGlossLanguage]} · {value}</div>))}
      </li>)}
    </ol>
    {word && chosen && <section ref={panel} role="dialog" aria-label={word.surface} tabIndex={-1}
      style={anchor} className="fixed z-50 max-h-[min(calc(100dvh-24px),32rem)] w-[min(28rem,calc(100vw-24px))] overflow-auto overscroll-contain rounded-2xl border border-gray-600 bg-gray-900 px-4 pb-4 shadow-2xl outline-none sm:px-5 sm:pb-5">
      <header className="sticky top-0 z-10 -mx-4 flex items-start justify-between gap-3 bg-gray-900 px-4 pt-4 pb-3 sm:-mx-5 sm:px-5">
        <div className="min-w-0 break-words">
          <h2 lang="zh" className="text-2xl leading-tight font-semibold text-gray-100">{word.surface}</h2>
          <p lang={word.pinyin ? "zh-Latn" : undefined} className="mt-1 text-sm text-[var(--study-accent)]">
            {word.pinyin ?? t("chineseMissingReading")}
          </p>
        </div>
        <button type="button" aria-label={t("chineseCloseWord")} onClick={() => close()}
          className="shrink-0 rounded-lg border border-gray-600 text-gray-300 hover:bg-gray-700">✕</button>
      </header>
      <div role="group" aria-label={t("chineseContextualDefinition")} className="rounded-xl border border-gray-600 bg-gray-800 p-4">
        <h3 className="text-sm font-semibold text-gray-300">{t("chineseContextualDefinition")}</h3>
        {definitionLanguages.length ? <dl className="mt-2 space-y-3">
          {definitionLanguages.map(key => <div key={key} lang={key}>
            <dt className="text-xs font-medium text-[var(--study-accent)]">{choices[key]}</dt>
            <dd className="mt-1 text-lg leading-relaxed break-words text-gray-100">{word.definitions[key]}</dd>
          </div>)}
        </dl> : <p className="mt-2 text-sm text-gray-300">{t("chineseMissingMeaning")}</p>}
        {!preferredDefinition && definitionLanguages.length > 0 &&
          <p className="mt-3 border-t border-gray-600 pt-2 text-sm text-gray-400">{t("chineseMissingPreferredDefinition")}</p>}
      </div>
      {editOpen ? <ChineseWordEditor sentence={chosen.sentence} word={word} next={editable(nextRow) ? nextWord : undefined}
        gap={!!selected?.gap} translations={chosen.analysis.translations} prepare={prepare} accept={accept} onClose={() => selected?.gap ? close() : setEditOpen(false)} /> :
        !addOpen ? <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" disabled={busy || incomplete} className="app-button" onClick={() => setAddOpen(true)}>{t("chineseAddWord")}</button>
          {editable(row) && <button type="button" disabled={busy || incomplete} className="app-button" onClick={() => setEditOpen(true)}>{t("chineseEditWord")}</button>}
        </div> :
        <div className="mt-3 space-y-3 text-sm">
          <label className="block">{t("importAddToDestA")}
            <select className="app-input mt-1 w-full" value={wordGroupId ?? ""} onChange={event => setWordGroupId(event.target.value || undefined)}>
              <option value="">{t("noGroupOption")}</option>
              {aGroups.map(group => <option key={group.id} value={group.id}>{group.name}</option>)}
            </select>
          </label>
          <button type="button" disabled={busy || registering} className="app-button" onClick={() => add("A")}>{t("importAddToDestA")}</button>
          {bNames.length > 0 && <fieldset className="space-y-1">
            <legend>{t("importAddToDestB")}</legend>
            {bNames.map(name => <label className="block" key={name}><input type="checkbox" checked={groupBNames.includes(name)}
              onChange={event => setGroupBNames(names => event.target.checked ? [...names, name] : names.filter(value => value !== name))} /> {name}</label>)}
            <button type="button" disabled={busy || registering || !groupBNames.length}
              className="app-button" onClick={() => add("B")}>{t("importAddToDestB")}</button>
          </fieldset>}
          {error && <p role="alert">{error}</p>}
          {row?.status === "queued" && <p role="status">{t("importSaving")}</p>}
          {row?.status === "registered" && <p role="status">{t(outcome?.status === "reused" ? "chineseReusedWord" : "importRegistered")}</p>}
          {outcome?.status === "reuse-required" && <div role="group" aria-label={t("chineseExistingWord")} className="space-y-2">
            <p>{t("chineseExistingWord")} {outcome.reading}</p>
            <ul className="pl-4 list-disc">{outcome.definitions.map(({ text, pinyins }, index) =>
              <li key={index}>{pinyins?.join(", ")} {text[language] ?? text.en ?? text.ko ?? text.ja}</li>)}</ul>
            <button type="button" className="app-button" disabled={busy || registering || !registration ||
              (registration.target === "B" && !groupBNames.length)} onClick={() => add(registration!.target, outcome.version)}>{t("chineseReuseWord")}</button>
          </div>}
          {outcome?.status === "incomplete" && <div role="alert" className="space-y-2">
            <p>{t("chineseIncompleteWord")}</p>
            <ul className="pl-4 list-disc">{outcome.missing.map(field => {
              const [kind, value] = field.split(".", 2);
              const label = kind === "definition" ? t("pdfMeaning") : kind === "translation" ? t("chineseMissingTranslation") :
                kind === "segments" ? t("chineseFillGaps") : kind === "lemmaPinyin" ? t("chineseLemmaPinyin") : t("pdfPinyin");
              return <li key={field}>{label}{value ? ` · ${choices[value as ChineseGlossLanguage] ?? value}` : ""}</li>;
            })}</ul>
            <button type="button" className="app-button" disabled={busy} onClick={() => void repair(outcome.missing.includes("segments") ? "fill-missing-vocabulary" : "complete-missing-fields", chosen.sentence.index)}>
              {t(outcome.missing.includes("segments") ? "chineseFillGaps" : "chineseCompleteFields")}
            </button>{" "}
            {editable(row) && <button type="button" className="app-button" disabled={busy} onClick={() => setEditOpen(true)}>{t("chineseEditWord")}</button>}
          </div>}
          {row?.error && !outcome && !["incomplete", "reuse-required"].includes(row.error) && <p role="alert">
            {row.error.includes("ARTICLE_WORD_STALE") ? t("chineseStaleWord") : `${t("importAddFailed")} · ${row.error}`}
            {row.error.includes("ARTICLE_WORD_STALE") && <button type="button" className="app-button" onClick={() => {
              void getImportSession("chinese", session.id).then(saved => { accept(saved); close(); }).catch(() => setError(t("chineseRepairReconnect")));
            }}>{t("importRetry")}</button>}
          </p>}
        </div>}
    </section>}
  </div>;
}
