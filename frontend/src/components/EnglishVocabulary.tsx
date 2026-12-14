import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { ApiError } from "../api/client";
import {
  createEnglishGroup, deleteEnglishWord, englishGroups, englishWord, englishWords, updateEnglishWord,
  maxEnglishExamples, maxEnglishSenses, type EnglishDefinition, type EnglishEntry, type EnglishGroup, type EnglishPage, type EnglishRecord, type EnglishSense,
} from "../api/english-vocabulary";
import { useI18n } from "../i18n/context";
import { dismissEnglishCreate, enqueueEnglishCreate, retryEnglishCreate, useEnglishCreateQueue, type FailedEnglishCreate } from "../hooks/useEnglishCreateQueue";

const home = "/english/vocabulary";
const control = "min-h-11 w-full rounded-lg border border-gray-600 bg-gray-950 px-3 py-2 text-gray-100";
const button = "inline-flex min-h-11 items-center rounded-lg border border-gray-600 px-3 py-2 hover:bg-gray-700 disabled:opacity-50";
const primary = `${button} border-blue-700 bg-blue-700 font-semibold hover:bg-blue-600`;
const languages = [["en", "englishMeaningEn"], ["ko", "englishMeaningKo"], ["ja", "englishMeaningJa"], ["zh", "englishMeaningZh"]] as const;
const blankSense: EnglishSense = { definition: "", exampleSentences: [""] };
const blank: EnglishEntry = { word: "", groups: [], senses: [], unassignedExampleSentences: [] };

function move<T>(items: T[], index: number, offset: number) {
  const reordered = [...items];
  [reordered[index], reordered[index + offset]] = [reordered[index + offset], reordered[index]];
  return reordered;
}

function useLoad<T>(load: (signal: AbortSignal) => Promise<T>, key: string, revision = 0) {
  const [state, setState] = useState<{ key: string; value?: T; error?: unknown }>();
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal).then(value => {
      if (!controller.signal.aborted) setState({ key, value });
    }).catch(error => {
      if (!controller.signal.aborted) setState({ key, error });
    });
    return () => controller.abort();
  // The key is the identity of the request.
  }, [key, attempt, revision]);
  return { ...(state?.key === key ? state : {}), retry: () => { setState(undefined); retry(value => value + 1); } };
}

function Failure({ error, retry }: { error: unknown; retry?: () => void }) {
  const { t } = useI18n();
  const code = error instanceof ApiError ? error.code : undefined;
  const key = code === "NOT_FOUND" ? "englishMissing"
    : code === "ENGLISH_GENERATION_FAILED" ? "englishGenerationFailed"
    : code === "VERSION_CONFLICT" ? "englishConflict"
    : code === "DUPLICATE_ITEM" ? "englishDuplicate"
    : code === "NO_GROUP_A" ? "englishNeedsA"
    : code === "INVALID_GROUP" ? "englishInvalidGroup"
    : code === "VALIDATION_ERROR" ? "englishInvalid"
    : code === "ENGLISH_UNAVAILABLE" ? "englishVersionPaused" : "englishRequestFailed";
  return <div className="rounded-lg bg-red-950 p-3 text-red-100" role="alert">
    <p>{t(key)}</p>
    {code === "DUPLICATE_ITEM" && error instanceof ApiError && error.itemId && <Link className={button} to={`${home}/${error.itemId}`}>{t("englishOpenExisting")}</Link>}
    {retry && <button className={button} onClick={retry}>{t("retry")}</button>}
  </div>;
}

function Definition({ value }: { value: EnglishDefinition }) {
  const { t } = useI18n();
  if (typeof value === "string") {
    return value.trim()
      ? <p className="px-4 py-4 text-lg/8 whitespace-pre-wrap [overflow-wrap:anywhere] sm:px-6">{value}</p>
      : <p className="px-4 py-4 text-sm text-gray-400 sm:px-6">{t("englishNoDefinition")}</p>;
  }
  return <dl className="grid sm:grid-cols-2">
    {languages.filter(([code]) => value[code]).map(([code, label]) => <div key={code} className={`min-w-0 px-4 py-4 sm:px-6 ${
      code === "en" ? "" : "border-t border-teal-200/15 bg-gray-950/30"
    } ${code === "en" || code === "zh" ? "sm:col-span-2" : ""} ${code === "ja" && value.ko ? "sm:border-l" : ""}`}>
      <dt className="text-sm font-medium text-teal-200/85">{t(label)}</dt>
      <dd lang={code} className={`mt-1 whitespace-pre-wrap [overflow-wrap:anywhere] ${
        code === "en" ? "text-lg/8" : "text-base/7 text-gray-200"
      }`}>{value[code]}</dd>
    </div>)}
  </dl>;
}

function ExampleList({ sentences, heading }: { sentences: string[]; heading: string }) {
  const { t } = useI18n();
  return <section className="border-t border-amber-200/15 bg-gray-950/55">
    <h3 className="border-b border-amber-200/15 bg-amber-200/5 px-4 py-3 text-sm font-semibold text-amber-200 sm:px-6">{heading}</h3>
    {sentences.length ? <ol lang="en" className="list-decimal divide-y divide-amber-200/10 pr-4 pl-10 sm:pr-6 sm:pl-12">
      {sentences.map((sentence, index) => <li key={index}
        className="py-4 pl-1 font-serif text-lg/7 whitespace-pre-wrap [overflow-wrap:anywhere] marker:font-sans marker:text-sm marker:font-medium marker:text-amber-300"
      >{sentence}</li>)}
    </ol> : <p className="px-4 py-4 text-sm text-gray-400 sm:px-6">{t("englishNoExamples")}</p>}
  </section>;
}

function EntryFields({ entry, groups }: { entry: EnglishEntry; groups: EnglishGroup[] }) {
  const { t } = useI18n();
  return <div className="space-y-5">
    {entry.senses.map(({ definition, exampleSentences }, index) => <section key={index}
      className="overflow-hidden rounded-2xl border border-teal-200/20 bg-gradient-to-br from-teal-950/60 to-gray-900">
      <h2 className="border-b border-teal-200/15 px-4 py-3 text-sm font-semibold text-teal-200 sm:px-6">{t("definition")} {index + 1}</h2>
      <Definition value={definition} />
      <ExampleList sentences={exampleSentences} heading={t("englishExamples")} />
    </section>)}
    {!entry.senses.length && <Definition value="" />}
    {!!entry.unassignedExampleSentences.length && <ExampleList sentences={entry.unassignedExampleSentences} heading={t("englishUnassignedExamples")} />}
    <section><h2 className="mb-2 font-semibold">{t("groups")}</h2>
      <ul className="flex flex-wrap gap-2">{entry.groups.map(id => {
        const group = groups.find(item => item.id === id);
        return <li className="max-w-full rounded bg-gray-700 px-2 py-1 [overflow-wrap:anywhere]" key={id}>{group ? `${group.category ?? "A"} · ${group.name}` : id}</li>;
      })}</ul>
    </section>
  </div>;
}

function VocabularyList({ revision }: { revision: number }) {
  const { t } = useI18n();
  const [params, setParams] = useSearchParams();
  const query = params.get("q") ?? "";
  const after = params.get("after") ?? undefined;
  const [search, setSearch] = useState(query);
  useEffect(() => setSearch(query), [query]);
  const page = useLoad<EnglishPage>(signal => englishWords(query, after, signal), JSON.stringify([query, after]), revision);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setParams(search.trim() ? { q: search.trim() } : {});
  };
  return <>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-2xl font-bold">{t("englishVocabulary")}</h1>
      <div className="flex flex-wrap gap-2">
        <Link className={primary} to="/english/quiz">{t("englishVocabularyQuiz")}</Link>
        <Link className={button} to={`${home}/new`}>{t("englishAdd")}</Link>
      </div>
    </div>
    <form className="action-row" onSubmit={submit}>
      <input className={`${control} min-w-0 flex-1`} type="search" aria-label={t("englishSearch")} placeholder={t("englishSearch")} maxLength={500}
        value={search} onChange={event => setSearch(event.target.value)} />
      <button className={button}>{t("englishFind")}</button>
    </form>
    {page.error ? <Failure error={page.error} retry={page.retry} /> : !page.value ? <p role="status">{t("englishLoading")}</p> : <>
      <p className="text-sm text-gray-400">{page.value.total} {t("words")}</p>
      {!page.value.items.length && <p>{query ? t("englishNoMatches") : t("englishEmpty")}</p>}
      <ul className="divide-y divide-gray-700 rounded-xl border border-gray-700">
        {page.value.items.map(({ id, entry }) => <li key={id}>
          <Link data-action className="flex items-center [overflow-wrap:anywhere] px-4 py-3 font-medium hover:bg-gray-800" to={`${home}/${id}`} state={{ from: params.toString() }}>
            {entry.word}
          </Link>
        </li>)}
      </ul>
      <div className="action-row">
        {after && <Link className={button} to={query ? `${home}?q=${encodeURIComponent(query)}` : home}>{t("englishFirstPage")}</Link>}
        {page.value.after && <Link className={button} to={`${home}?${new URLSearchParams({ q: query, after: page.value.after })}`}>{t("englishNextPage")}</Link>}
      </div>
    </>}
  </>;
}

function EntryView({ record, groups, edit, back }: { record: EnglishRecord; groups: EnglishGroup[]; edit: boolean; back: string }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [current, setCurrent] = useState(record);
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const pending = useRef<{ payload: string; id: string } | null>(null);
  const running = useRef(false);
  const operationId = (payload: string) => {
    if (pending.current?.payload !== payload) pending.current = { payload, id: crypto.randomUUID() };
    return pending.current.id;
  };
  async function remove() {
    if (running.current || !window.confirm(t("englishDeleteConfirm"))) return;
    running.current = true;
    setBusy(true);
    setError(undefined);
    try {
      await deleteEnglishWord(current.id, current.version, operationId(current.version));
      navigate(back, { replace: true });
    } catch (error) {
      setError(error);
      if (error instanceof ApiError && error.code === "VERSION_CONFLICT") {
        try { setCurrent(await englishWord(current.id)); } catch (refetchError) { setError(refetchError); }
      }
    } finally {
      running.current = false;
      setBusy(false);
    }
  }
  if (edit) return <Editor record={record} initialGroups={groups} back={back} />;
  return <>
    <h1 lang="en" className="text-3xl font-bold tracking-tight whitespace-pre-wrap [overflow-wrap:anywhere] sm:text-4xl">{current.entry.word}</h1>
    <EntryFields entry={current.entry} groups={groups} />
    {error !== undefined && <Failure error={error} />}
    <div className="action-row">
      <Link className={button} to={`${home}/${current.id}/edit`} state={{ from: back.split("?")[1] }}>{t("englishEdit")}</Link>
      <button className={`${button} text-red-200`} disabled={busy} onClick={remove}>{t(busy ? "englishSaving" : "englishDelete")}</button>
    </div>
  </>;
}

function SenseEditor({ sense, index, count, editing, onChange, onMove, onRemove }: {
  sense: EnglishSense; index: number; count: number; editing: boolean;
  onChange: (sense: EnglishSense) => void; onMove: (offset: number) => void; onRemove: () => void;
}) {
  const { t } = useI18n();
  const label = `${t("definition")} ${index + 1}`;
  const { definition, exampleSentences } = sense;
  const setDefinition = (definition: EnglishDefinition) => onChange({ ...sense, definition });
  const setExamples = (exampleSentences: string[]) => onChange({ ...sense, exampleSentences });
  return <fieldset className="space-y-3 rounded-xl border border-gray-700 p-3">
    <legend className="px-1 font-semibold">{label}</legend>
    {!editing && <p className="text-sm text-gray-400">{t("generateDefinitionHelp")}</p>}
    <div className="flex flex-wrap gap-2">
      {count > 1 && <ReorderButtons label={label} index={index} count={count} onMove={onMove} />}
      {(editing || count > 1) && <button className={button} type="button" onClick={onRemove}>{t("englishRemoveSense")}</button>}
    </div>
    {typeof definition === "string" ? <>
      <textarea aria-label={label} className={control} rows={3} maxLength={8000}
        value={definition} onChange={event => setDefinition(event.target.value)} />
      <button className={button} type="button" onClick={() => setDefinition({ en: definition })}>{t("englishUseTranslations")}</button>
    </> : <>
      {languages.map(([code, label]) => <label key={code} className="block space-y-1">
        <span>{t(label)}</span>
        <textarea className={control} rows={2} maxLength={8000} value={definition[code] ?? ""}
          onChange={event => setDefinition({ ...definition, [code]: event.target.value })} />
      </label>)}
      <button className={button} type="button" onClick={() => setDefinition(Object.values(definition).filter(Boolean).join("\n"))}>{t("englishUseText")}</button>
    </>}
    <fieldset className="space-y-2">
      <legend className="font-semibold">{t("englishExamples")}</legend>
      {!editing && <p className="text-sm text-gray-400">{t("englishExampleHelp")}</p>}
      {exampleSentences.map((sentence, row) => {
        const exampleLabel = `${label} · ${t("englishExamples")} ${row + 1}`;
        return <div className="space-y-1" key={row}>
          <textarea className={control} rows={2} maxLength={8000} aria-label={exampleLabel} value={sentence}
            onChange={event => setExamples(exampleSentences.map((value, item) => item === row ? event.target.value : value))} />
          <div className="flex flex-wrap gap-2">
            {exampleSentences.length > 1 && <ReorderButtons label={exampleLabel} index={row} count={exampleSentences.length}
              onMove={offset => setExamples(move(exampleSentences, row, offset))} />}
            <button type="button" className={button} onClick={() => setExamples(exampleSentences.filter((_, item) => item !== row))}>{t("englishRemoveRow")}</button>
          </div>
        </div>;
      })}
      {exampleSentences.length < maxEnglishExamples && <button type="button" className={button}
        onClick={() => setExamples([...exampleSentences, ""])}>{t("englishAddRow")}</button>}
    </fieldset>
  </fieldset>;
}

function ReorderButtons({ label, index, count, onMove }: {
  label: string; index: number; count: number; onMove: (offset: number) => void;
}) {
  const { t } = useI18n();
  return <>
    <button type="button" className={button} disabled={index === 0} aria-label={`${t("englishMoveUp")} · ${label}`} onClick={() => onMove(-1)}>↑</button>
    <button type="button" className={button} disabled={index === count - 1} aria-label={`${t("englishMoveDown")} · ${label}`} onClick={() => onMove(1)}>↓</button>
  </>;
}

function Editor({ record, initialGroups, back, correction }: {
  record?: EnglishRecord; initialGroups: EnglishGroup[]; back: string; correction?: FailedEnglishCreate;
}) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [failed, setFailed] = useState(correction);
  const restored = correction?.entry;
  const [entry, setEntry] = useState(record?.entry ?? (restored ? {
    ...blank,
    word: restored.word,
    groups: restored.groups.filter(id => initialGroups.some(group => group.id === id)),
    senses: "senses" in restored ? restored.senses : [],
  } : blank));
  const [examples, setExamples] = useState(restored && "exampleSentences" in restored && restored.exampleSentences.length
    ? restored.exampleSentences : [""]);
  const [manual, setManual] = useState(Boolean(restored && "senses" in restored));
  const [groups, setGroups] = useState(initialGroups);
  const [groupName, setGroupName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const [base, setBase] = useState(record);
  const [latest, setLatest] = useState<EnglishRecord>();
  const [changed, setChanged] = useState(new Set<keyof EnglishEntry>());
  const pending = useRef<{ payload: string; id: string } | null>(null);
  const running = useRef(false);
  const termInput = useRef<HTMLInputElement>(null);
  const editing = Boolean(record);
  const hasCreateFields = Boolean(entry.word.trim()) && entry.groups.length > 0;

  function set<K extends keyof EnglishEntry>(key: K, value: EnglishEntry[K]) {
    setEntry(current => ({ ...current, [key]: value }));
    if (editing) setChanged(fields => new Set([...fields, key]));
  }
  async function addGroup() {
    if (running.current || !groupName.trim()) return;
    running.current = true;
    setBusy(true);
    setError(undefined);
    try {
      const group = await createEnglishGroup(groupName.trim());
      setGroups(current => [group, ...current]);
      setGroupName("");
    } catch (error) { setError(error); }
    finally { running.current = false; setBusy(false); }
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (running.current || latest) return;
    if (!base && !hasCreateFields) return;
    const senses = entry.senses.map(({ definition, exampleSentences }) => ({
      definition: typeof definition === "string" ? definition
        : Object.fromEntries(Object.entries(definition).filter(([, value]) => value.trim())),
      exampleSentences,
    }));
    if (!base) {
      enqueueEnglishCreate({
        word: entry.word,
        groups: entry.groups,
        ...(manual ? { senses } : { exampleSentences: examples.filter(sentence => sentence.trim()) }),
      }, failed);
      setFailed(undefined);
      setEntry({ ...blank, groups: entry.groups });
      setExamples([""]);
      setManual(false);
      setError(undefined);
      termInput.current?.focus();
      return;
    }
    if (!entry.word.trim() || (changed.has("groups") && !entry.groups.length) || senses.some(({ definition }) =>
      typeof definition === "string" ? !definition.trim() : !Object.keys(definition).length)) {
      setError(new ApiError(400, "", { code: "VALIDATION_ERROR" }));
      return;
    }
    const values = { ...entry, senses };
    const patch = Object.fromEntries([...changed].map(key => [key, values[key]])) as Partial<EnglishEntry>;
    const payload = JSON.stringify([base.version, patch]);
    if (pending.current?.payload !== payload) pending.current = { payload, id: crypto.randomUUID() };
    running.current = true;
    setBusy(true);
    setError(undefined);
    try {
      const result = await updateEnglishWord(base.id, base.version, patch, pending.current.id);
      navigate(`${home}/${result.id}`, { replace: true, state: { from: back.split("?")[1] } });
    } catch (error) {
      setError(error);
      if (error instanceof ApiError && error.code === "VERSION_CONFLICT") {
        try {
          const [current, currentGroups] = await Promise.all([englishWord(base.id), englishGroups()]);
          setLatest(current);
          setGroups(currentGroups);
        } catch (refetchError) { setError(refetchError); }
      }
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  function reviewLatest() {
    if (!latest) return;
    setEntry(current => ({ ...latest.entry, ...Object.fromEntries([...changed].map(key => [key, current[key]])) }));
    setBase(latest);
    setLatest(undefined);
    setError(undefined);
  }

  return <>
    <h1 className="text-2xl font-bold">{t(editing ? "englishEdit" : "englishAdd")}</h1>
    {error !== undefined && <Failure error={error} />}
    {latest && <section className="space-y-3 rounded-xl border border-amber-700 p-4">
      <h2 className="text-lg font-semibold">{t("englishLatest")} · {latest.entry.word}</h2>
      <EntryFields entry={latest.entry} groups={groups} />
      <button type="button" className={button} onClick={reviewLatest}>{t("englishApplyMine")}</button>
    </section>}
    <form onSubmit={save}>
      <fieldset disabled={busy || !!latest} className="space-y-5">
        <section className={editing ? "" : "space-y-5 rounded-2xl border border-gray-700 bg-gray-800/60 p-4 sm:p-6"}>
          <label className="block space-y-2 font-medium"><span>{t("englishWordRequired")}</span>
            <input ref={termInput} className={control} required maxLength={200} value={entry.word} onChange={event => set("word", event.target.value)} />
          </label>
          {!editing && !manual && <>
            <fieldset className="space-y-3">
              <legend className="pb-2 font-medium">{t("wordAddExamples")}</legend>
              <p className="text-sm text-gray-400">{t("wordAddExamplesHelp")}</p>
              {examples.map((sentence, row) => <div key={row} className="flex flex-wrap items-start gap-2">
                <textarea className={`${control} min-w-0 flex-1`} rows={2} maxLength={8000}
                  aria-label={`${t("sentence")} ${row + 1}`} value={sentence}
                  onChange={event => setExamples(examples.map((value, index) => index === row ? event.target.value : value))} />
                {examples.length > 1 && <button type="button" className={button}
                  onClick={() => setExamples(examples.filter((_, index) => index !== row))}>{t("englishRemoveRow")}</button>}
              </div>)}
              {examples.length < maxEnglishExamples && <button type="button" className={button}
                onClick={() => setExamples([...examples, ""])}>{t("englishAddRow")}</button>}
            </fieldset>
            <button className="text-sm text-blue-300 underline underline-offset-4 hover:text-blue-200" type="button"
              onClick={() => {
                set("senses", [{ ...blankSense, exampleSentences: examples }]);
                setManual(true);
              }}>{t("englishManualSenses")}</button>
          </>}
        </section>
        {entry.senses.map((sense, index) => <SenseEditor key={index} sense={sense} index={index} count={entry.senses.length} editing={editing}
          onChange={value => set("senses", entry.senses.map((item, row) => row === index ? value : item))}
          onMove={offset => set("senses", move(entry.senses, index, offset))}
          onRemove={() => set("senses", entry.senses.filter((_, row) => row !== index))} />)}
        {(editing || manual) && entry.senses.length < maxEnglishSenses && <button className={button} type="button"
          onClick={() => set("senses", [...entry.senses, blankSense])}>{t("englishAddSense")}</button>}
        {!!entry.unassignedExampleSentences.length && <fieldset className="space-y-2">
          <legend className="font-semibold">{t("englishUnassignedExamples")}</legend>
          {entry.unassignedExampleSentences.map((sentence, index) => <div key={index} className="space-y-2 rounded-lg border border-gray-700 p-3">
            <p lang="en" className="whitespace-pre-wrap break-words">{sentence}</p>
            <div className="flex flex-wrap gap-2">
              <select className={control} aria-label={t("englishAssignExample")} value=""
                disabled={entry.senses.every(sense => sense.exampleSentences.filter(example => example.trim()).length >= maxEnglishExamples)}
                onChange={event => {
                  const target = Number(event.target.value);
                  set("senses", entry.senses.map((sense, row) => row === target
                    ? { ...sense, exampleSentences: [...sense.exampleSentences.filter(example => example.trim()), sentence] } : sense));
                  set("unassignedExampleSentences", entry.unassignedExampleSentences.filter((_, row) => row !== index));
                }}>
                <option value="" disabled>{t("englishAssignExample")}</option>
                {entry.senses.map((sense, row) => <option key={row} value={row} disabled={sense.exampleSentences.filter(example => example.trim()).length >= maxEnglishExamples}>
                  {t("definition")} {row + 1}
                </option>)}
              </select>
              <button type="button" className={button} onClick={() => set("unassignedExampleSentences",
                entry.unassignedExampleSentences.filter((_, row) => row !== index))}>{t("englishRemoveRow")}</button>
            </div>
          </div>)}
        </fieldset>}
        <fieldset className="space-y-2">
          <legend className="font-semibold">{t(editing ? "groups" : "englishGroupsRequired")}</legend>
          {groups.every(group => group.category === "B") && <div className="space-y-2">
            <label className="block space-y-2"><span>{t("englishNeedsA")}</span>
              <input className={control} maxLength={200} value={groupName} onChange={event => setGroupName(event.target.value)} />
            </label>
            <button type="button" className={button} disabled={!groupName.trim()} onClick={addGroup}>{t("englishCreateGroup")}</button>
          </div>}
          {groups.map(group => <label key={group.id} className="flex min-h-11 items-center gap-2 rounded border border-gray-700 px-3">
            <input type="checkbox" checked={entry.groups.includes(group.id)} onChange={event => {
              const allowed = group.category === "B" ? entry.groups : entry.groups.filter(id => groups.find(g => g.id === id)?.category === "B");
              set("groups", event.target.checked ? [...allowed.filter(id => id !== group.id), group.id] : entry.groups.filter(id => id !== group.id));
            }} />{group.category ?? "A"} · {group.name}
          </label>)}
        </fieldset>
        <div className="action-row">
          <button className={primary} disabled={busy || (editing ? changed.size === 0 : !hasCreateFields)}>{t(busy ? "englishSaving" : editing ? "save" : "englishAdd")}</button>
          <Link className={button} to={record ? `${home}/${record.id}` : back}>{t("cancel")}</Link>
        </div>
      </fieldset>
    </form>
  </>;
}

function VocabularyItem({ id, edit, back, correction }: { id?: string; edit: boolean; back: string; correction?: FailedEnglishCreate }) {
  const { t } = useI18n();
  const load = useLoad(signal => Promise.all([id ? englishWord(id, signal) : Promise.resolve(undefined), englishGroups(signal)]), id ?? "new");
  if (load.error) return <Failure error={load.error} retry={load.retry} />;
  if (!load.value) return <p role="status">{t("englishLoading")}</p>;
  const [record, groups] = load.value;
  return record ? <EntryView record={record} groups={groups} edit={edit} back={back} /> : <Editor initialGroups={groups} back={back} correction={correction} />;
}

export default function EnglishVocabulary({ warning }: { warning: ReactNode }) {
  const { t } = useI18n();
  const { pathname, state, key } = useLocation();
  const { jobs, revision } = useEnglishCreateQueue();
  const [, , , slug, action] = pathname.split("/");
  const back = typeof state?.from === "string" && state.from ? `${home}?${state.from}` : home;
  const correction = jobs.find((job): job is FailedEnglishCreate => job.status === "failed" && job.id === state?.correctionId);
  return <main className="min-h-screen bg-gray-900 p-4 text-gray-100 sm:p-8">
    <div className="mx-auto max-w-2xl space-y-5">
      <Link className={button} to={slug ? back : "/"}>← {t(slug ? "englishVocabulary" : "languages")}</Link>
      {warning}
      {slug ? <VocabularyItem key={slug === "new" ? key : pathname} id={slug === "new" ? undefined : slug}
        edit={action === "edit"} back={back} correction={correction} /> : <VocabularyList revision={revision} />}
      {jobs.length > 0 && <ul aria-label={t("englishAddQueue")} className="divide-y divide-gray-700 rounded-xl border border-gray-700">
        {jobs.map(job => <li key={job.id} className="space-y-2 p-3">
          <p role="status" className="break-words">
            {job.status === "saved" ? job.word : job.entry.word} · {t(job.status === "saved" ? "englishAdded"
              : job.status === "failed" ? "englishAddFailed" : job.status === "saving" ? "englishSaving" : "englishQueued")}
          </p>
          {job.status === "failed" && <Failure error={job.error} retry={() => retryEnglishCreate(job.id)} />}
          <div className="flex flex-wrap gap-2">
            {job.status === "saved" && <Link className={button} to={`${home}/${job.wordId}`} state={{ from: state?.from }}>{t("englishOpenWord")}</Link>}
            {job.status === "failed" && <Link className={button} to={`${home}/new`} state={{ ...state, correctionId: job.id }}>{t("englishEditSubmission")}</Link>}
            {(job.status === "saved" || job.status === "failed") && <button type="button" className={button} onClick={() => dismissEnglishCreate(job.id)}>{t("englishDismissResult")}</button>}
          </div>
        </li>)}
      </ul>}
    </div>
  </main>;
}
