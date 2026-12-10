import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { ApiError } from "../api/client";
import {
  createEnglishGroup, createEnglishWord, deleteEnglishWord, englishGroups, englishWord, englishWords, updateEnglishWord,
  type EnglishDefinition, type EnglishEntry, type EnglishGroup, type EnglishPage, type EnglishRecord,
} from "../api/english-vocabulary";
import { useI18n } from "../i18n/context";

const home = "/english/vocabulary";
const control = "min-h-11 w-full rounded-lg border border-gray-600 bg-gray-950 px-3 py-2 text-gray-100";
const button = "inline-flex min-h-11 items-center rounded-lg border border-gray-600 px-3 py-2 hover:bg-gray-700 disabled:opacity-50";
const primary = `${button} border-blue-700 bg-blue-700 font-semibold hover:bg-blue-600`;
const languages = [["en", "englishMeaningEn"], ["ko", "englishMeaningKo"], ["ja", "englishMeaningJa"]] as const;
const blank: EnglishEntry = { word: "", definition: "", exampleSentences: [""], groups: [] };

function useLoad<T>(load: (signal: AbortSignal) => Promise<T>, key: string) {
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
  }, [key, attempt]);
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
    {languages.map(([code, label]) => <div key={code} className={`min-w-0 px-4 py-4 sm:px-6 ${
      code === "en" ? "sm:col-span-2" : "border-t border-teal-200/15 bg-gray-950/30"
    } ${code === "ja" ? "sm:border-l" : ""}`}>
      <dt className="text-sm font-medium text-teal-200/85">{t(label)}</dt>
      <dd lang={code} className={`mt-1 whitespace-pre-wrap [overflow-wrap:anywhere] ${
        code === "en" ? "text-lg/8" : "text-base/7 text-gray-200"
      }`}>{value[code]}</dd>
    </div>)}
  </dl>;
}

function EntryFields({ entry, groups }: { entry: EnglishEntry; groups: EnglishGroup[] }) {
  const { t } = useI18n();
  return <div className="space-y-5">
    <section className="overflow-hidden rounded-2xl border border-teal-200/20 bg-gradient-to-br from-teal-950/60 to-gray-900">
      <h2 className="border-b border-teal-200/15 px-4 py-3 text-sm font-semibold text-teal-200 sm:px-6">{t("definition")}</h2>
      <Definition value={entry.definition} />
    </section>
    <section className="overflow-hidden rounded-2xl border border-amber-200/20 bg-gray-950/55">
      <h2 className="border-b border-amber-200/15 bg-amber-200/5 px-4 py-3 text-sm font-semibold text-amber-200 sm:px-6">{t("englishExamples")}</h2>
      {entry.exampleSentences.length ? <ol lang="en" className="list-decimal divide-y divide-amber-200/10 pr-4 pl-10 sm:pr-6 sm:pl-12">
        {entry.exampleSentences.map((sentence, index) => <li key={index}
          className="py-4 pl-1 font-serif text-lg/7 whitespace-pre-wrap [overflow-wrap:anywhere] marker:font-sans marker:text-sm marker:font-medium marker:text-amber-300"
        >{sentence}</li>)}
      </ol> : <p className="px-4 py-4 text-sm text-gray-400 sm:px-6">{t("englishNoExamples")}</p>}
    </section>
    <section><h2 className="mb-2 font-semibold">{t("groups")}</h2>
      <ul className="flex flex-wrap gap-2">{entry.groups.map(id => {
        const group = groups.find(item => item.id === id);
        return <li className="rounded bg-gray-700 px-2 py-1" key={id}>{group ? `${group.category ?? "A"} · ${group.name}` : id}</li>;
      })}</ul>
    </section>
  </div>;
}

function VocabularyList() {
  const { t } = useI18n();
  const [params, setParams] = useSearchParams();
  const query = params.get("q") ?? "";
  const after = params.get("after") ?? undefined;
  const [search, setSearch] = useState(query);
  useEffect(() => setSearch(query), [query]);
  const page = useLoad<EnglishPage>(signal => englishWords(query, after, signal), JSON.stringify([query, after]));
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
    <form className="flex gap-2" onSubmit={submit}>
      <input className={control} type="search" aria-label={t("englishSearch")} placeholder={t("englishSearch")} maxLength={500}
        value={search} onChange={event => setSearch(event.target.value)} />
      <button className={button}>{t("englishFind")}</button>
    </form>
    {page.error ? <Failure error={page.error} retry={page.retry} /> : !page.value ? <p role="status">{t("englishLoading")}</p> : <>
      <p className="text-sm text-gray-400">{page.value.total} {t("words")}</p>
      {!page.value.items.length && <p>{query ? t("englishNoMatches") : t("englishEmpty")}</p>}
      <ul className="divide-y divide-gray-700 rounded-xl border border-gray-700">
        {page.value.items.map(({ id, entry }) => <li key={id}>
          <Link className="block break-words px-4 py-3 font-medium hover:bg-gray-800" to={`${home}/${id}`} state={{ from: params.toString() }}>
            {entry.word}
          </Link>
        </li>)}
      </ul>
      <div className="flex gap-2">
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
    <div className="flex gap-2">
      <Link className={button} to={`${home}/${current.id}/edit`} state={{ from: back.split("?")[1] }}>{t("englishEdit")}</Link>
      <button className={`${button} text-red-200`} disabled={busy} onClick={remove}>{t(busy ? "englishSaving" : "englishDelete")}</button>
    </div>
  </>;
}

function Editor({ record, initialGroups, back }: { record?: EnglishRecord; initialGroups: EnglishGroup[]; back: string }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [entry, setEntry] = useState(record?.entry ?? blank);
  const [groups, setGroups] = useState(initialGroups);
  const [groupName, setGroupName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const [base, setBase] = useState(record);
  const [latest, setLatest] = useState<EnglishRecord>();
  const [changed, setChanged] = useState(new Set<keyof EnglishEntry>());
  const editedMeanings = useRef(new Set<"en" | "ko" | "ja">());
  const pending = useRef<{ payload: string; id: string } | null>(null);
  const running = useRef(false);
  const editing = Boolean(record);

  function set<K extends keyof EnglishEntry>(key: K, value: EnglishEntry[K]) {
    setEntry(current => ({ ...current, [key]: value }));
    setChanged(fields => new Set([...fields, key]));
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
    if (!entry.word.trim() || !entry.groups.length || (typeof entry.definition !== "string" &&
      Object.values(entry.definition).some(value => !value.trim()))) {
      setError(new ApiError(400, "", { code: "VALIDATION_ERROR" }));
      return;
    }
    const patch = Object.fromEntries([...changed].map(key => [key, entry[key]])) as Partial<EnglishEntry>;
    const create = { ...entry, definition: typeof entry.definition === "string" ? entry.definition : "" };
    const payload = JSON.stringify(base ? [base.version, patch] : create);
    if (pending.current?.payload !== payload) pending.current = { payload, id: crypto.randomUUID() };
    running.current = true;
    setBusy(true);
    setError(undefined);
    try {
      const result = base ? await updateEnglishWord(base.id, base.version, patch, pending.current.id)
        : await createEnglishWord(create, pending.current.id);
      navigate(`${home}/${result.id}`, { replace: true, state: { from: back.split("?")[1] } });
    } catch (error) {
      setError(error);
      if (base && error instanceof ApiError && error.code === "VERSION_CONFLICT") {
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
    setEntry(current => {
      const merged = { ...latest.entry, ...Object.fromEntries([...changed].map(key => [key, current[key]])) };
      if (editedMeanings.current.size && typeof current.definition !== "string" && typeof latest.entry.definition !== "string") {
        const meanings = { ...latest.entry.definition };
        for (const code of editedMeanings.current) meanings[code] = current.definition[code];
        merged.definition = meanings;
      }
      return merged;
    });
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
        <label className="block space-y-2"><span>{t("englishWordRequired")}</span>
          <input className={control} required maxLength={200} value={entry.word} onChange={event => set("word", event.target.value)} />
        </label>
        <fieldset className="space-y-2">
          <legend className="font-semibold">{t("definition")}</legend>
          {!editing && <p className="text-sm text-gray-400">{t("englishDefinitionHelp")}</p>}
          {typeof entry.definition === "string" ? <textarea aria-label={t("definition")} className={control} rows={3} maxLength={8000}
            value={entry.definition} onChange={event => set("definition", event.target.value)} /> :
            languages.map(([code, label]) => <label key={code} className="block space-y-1">
              <span>{t(label)}</span>
              <textarea className={control} rows={3} required maxLength={8000} value={typeof entry.definition === "string" ? "" : entry.definition[code]}
                onChange={event => {
                  if (typeof entry.definition === "string") return;
                  editedMeanings.current.add(code);
                  set("definition", { ...entry.definition, [code]: event.target.value });
                }} />
            </label>)}
          {typeof entry.definition !== "string" && <button className={button} type="button" onClick={() => { editedMeanings.current.clear(); set("definition", ""); }}>{t("englishUseText")}</button>}
        </fieldset>
        <fieldset className="space-y-2">
          <legend className="font-semibold">{t("englishExamples")}</legend>
          {!editing && <p className="text-sm text-gray-400">{t("englishExampleHelp")}</p>}
          {entry.exampleSentences.map((sentence, index) => <div className="flex items-start gap-2" key={index}>
            <textarea className={control} rows={2} maxLength={8000} aria-label={`${t("englishExamples")} ${index + 1}`}
              value={sentence} onChange={event => set("exampleSentences", entry.exampleSentences.map((value, row) => row === index ? event.target.value : value))} />
            <button type="button" className={button} onClick={() => set("exampleSentences", entry.exampleSentences.filter((_, row) => row !== index))}>{t("englishRemoveRow")}</button>
          </div>)}
          {entry.exampleSentences.length < 10 && <button type="button" className={button} onClick={() => set("exampleSentences", [...entry.exampleSentences, ""])}>{t("englishAddRow")}</button>}
        </fieldset>
        <fieldset className="space-y-2">
          <legend className="font-semibold">{t("englishGroupsRequired")}</legend>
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
        <div className="flex gap-2">
          <button className={primary} disabled={busy || (editing && changed.size === 0)}>{t(busy ? "englishSaving" : "save")}</button>
          <Link className={button} to={record ? `${home}/${record.id}` : back}>{t("cancel")}</Link>
        </div>
      </fieldset>
    </form>
  </>;
}

function VocabularyItem({ id, edit, back }: { id?: string; edit: boolean; back: string }) {
  const { t } = useI18n();
  const load = useLoad(signal => Promise.all([id ? englishWord(id, signal) : Promise.resolve(undefined), englishGroups(signal)]), id ?? "new");
  if (load.error) return <Failure error={load.error} retry={load.retry} />;
  if (!load.value) return <p role="status">{t("englishLoading")}</p>;
  const [record, groups] = load.value;
  return record ? <EntryView record={record} groups={groups} edit={edit} back={back} /> : <Editor initialGroups={groups} back={back} />;
}

export default function EnglishVocabulary({ warning }: { warning: ReactNode }) {
  const { t } = useI18n();
  const { pathname, state } = useLocation();
  const [, , , slug, action] = pathname.split("/");
  const back = typeof state?.from === "string" && state.from ? `${home}?${state.from}` : home;
  return <main className="min-h-screen bg-gray-900 p-4 text-gray-100 sm:p-8">
    <div className="mx-auto max-w-2xl space-y-5">
      <Link className={button} to={slug ? back : "/"}>← {t(slug ? "englishVocabulary" : "languages")}</Link>
      {warning}
      {slug ? <VocabularyItem key={pathname} id={slug === "new" ? undefined : slug} edit={action === "edit"} back={back} /> : <VocabularyList />}
    </div>
  </main>;
}
