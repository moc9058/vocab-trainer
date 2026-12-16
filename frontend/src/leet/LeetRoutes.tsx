import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, Route, Routes, useNavigate, useParams } from "react-router-dom";
import { ApiError, isRetryableError } from "../api/client";
import {
  cancelLeetJob, generateLeet, getLeetHistory, getLeetJob, getLeetLibrary, getLeetOptions, questionPath, resolveLeet,
  type Assignment, type Category, type Format, type Job, type Options, type PracticeLanguage, type Preview, type QuestionLink, type SavedUnit,
} from "../api/leet";
import { useI18n } from "../i18n/context";
import type { TranslationKey } from "../i18n/translations";
import GenerationCost from "./GenerationCost";
import Practice from "./Practice";
import "./leet.css";

const statuses = {
  queued: "leetQueued", writing: "leetWriting", checking: "leetChecking", ready: "leetReady",
  withheld: "leetWithheld", failed: "leetFailed", cancelled: "leetCancelled",
} as const;

const reasons: Partial<Record<string, TranslationKey>> = {
  noMatch: "leetNoMatch", unknownSet: "leetNoMatch", unknownSkill: "leetNoMatch", unknownProfile: "leetNoMatch",
  generationDisabled: "leetDisabled", previewChanged: "leetPreviewChanged", queueFull: "leetQueueFull",
  answerDisputed: "leetDisputed", sourceInsufficient: "leetSourceInsufficient", invalidModelOutput: "leetInvalidModel",
  workerUnavailable: "leetWorkerUnavailable", budgetExhausted: "leetBudget", versionUnavailable: "leetWorkerUnavailable",
};
export function errorMessage(error: unknown): TranslationKey {
  if (error instanceof ApiError) {
    if (error.status === 401) return "leetSignIn";
    if (error.status === 404) return "leetMissing";
    if (error.code && reasons[error.code]) return reasons[error.code]!;
    if (error.status === 409) return "leetConflict";
  }
  return "leetUnavailable";
}
export const sectionKey = (category: Category) => category === "RC" ? "leetRC" : "leetLR";
const languageName = (lang: PracticeLanguage) => lang === "en" ? "English" : "한국어";

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="leet-field"><span>{label}</span>{children}</label>;
}

function Setup() {
  const { t, language: interfaceLanguage } = useI18n();
  const navigate = useNavigate();
  const [assignment, setAssignment] = useState<Assignment>({ language: "en", category: "LR" });
  const [options, setOptions] = useState<Options | null>(null);
  const [preview, setPreview] = useState<{ request: Assignment; value: Preview } | null>(null);
  const [previewError, setPreviewError] = useState<TranslationKey | null>(null);
  const [error, setError] = useState<TranslationKey | null>(null);
  const [optionsError, setOptionsError] = useState<TranslationKey | null>(null);
  const [historyError, setHistoryError] = useState<TranslationKey | null>(null);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [latest, setLatest] = useState<QuestionLink | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [sending, setSending] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const pending = useRef<{ version: string; operation: string } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    getLeetOptions(controller.signal).then(setOptions, err => {
      if (!controller.signal.aborted) setOptionsError(errorMessage(err));
    });
    return () => controller.abort();
  }, [refresh]);
  useEffect(() => {
    let active = true;
    getLeetHistory().then(page => {
      if (!active) return;
      setJobs(page.results);
      setLatest(page.latest ?? null);
      setCursor(page.cursor);
      setHistoryError(null);
    }, err => { if (active) setHistoryError(errorMessage(err)); })
      .finally(() => { if (active) setLoadingHistory(false); });
    return () => { active = false; };
  }, [refresh]);

  useEffect(() => {
    const controller = new AbortController();
    setPreviewError(null);
    if (!options) return;
    const timer = window.setTimeout(() => {
      resolveLeet(assignment, controller.signal).then(value => setPreview({ request: assignment, value }), err => {
        if (!controller.signal.aborted) setPreviewError(errorMessage(err));
      });
    }, 200);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [assignment, options, refresh]);

  const current = preview?.request === assignment ? preview.value : null;
  const category = assignment.category ?? "LR";
  const language = assignment.language ?? "en";
  const format = assignment.format ?? current?.format ?? (language === "ko" ? "LEET" : "LSAT");
  const profile = options?.profiles.find(p => p.id === assignment.profile);
  const profiles = options?.profiles.filter(p => (p.category === category && p.format === format) || p.id === profile?.id) ?? [];
  async function generate() {
    if (!current || sending) return;
    pending.current = pending.current?.version === current.version ? pending.current :
      { version: current.version, operation: crypto.randomUUID() };
    setSending(true);
    setError(null);
    try {
      const job = await generateLeet(assignment, current.version, pending.current.operation);
      pending.current = null;
      navigate(`/leet/jobs/${job.id}`);
    } catch (err) {
      if (!isRetryableError(err)) pending.current = null;
      if (err instanceof ApiError && err.code === "previewChanged") {
        setPreview(null);
        setRefresh(n => n + 1);
      }
      setError(errorMessage(err));
    } finally { setSending(false); }
  }
  async function more() {
    if (!cursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const page = await getLeetHistory(cursor);
      setJobs(existing => [...existing, ...page.results]);
      setCursor(page.cursor);
      setHistoryError(null);
    } catch (err) { setHistoryError(errorMessage(err)); }
    finally { setLoadingMore(false); }
  }
  function update(values: Partial<Assignment>) {
    setError(null);
    setAssignment(old => ({ ...old, ...values }));
  }
  function retry() {
    setOptionsError(null);
    setRefresh(n => n + 1);
  }

  return <main className="app-page py-6">
    <Link to="/" className="app-button app-button-secondary">← {t("back")}</Link>
    <h1 className="app-heading mt-4">LEET</h1>
    <p className="app-meta mt-2">{t("leetUnofficial")}</p>
    <div className="action-row mt-4">
      <Link to="/leet/library" className="app-button app-button-secondary">{t("leetAllQuestions")}</Link>
      {latest && <Link to={questionPath(latest.sessionId, latest.itemId)} className="app-button app-button-secondary">{t("leetLatestQuestion")}</Link>}
    </div>
    <section className="leet-card mt-6" aria-label={t("leetSetup")}>
      {optionsError && <p role="alert">{t(optionsError)} <button className="app-button app-button-secondary" onClick={retry}>{t("leetRetry")}</button></p>}
      {options && !options.available && <p className="app-meta">{t("leetDisabled")}</p>}
      <fieldset disabled={sending} className="leet-fields">
        <Field label={t("leetLanguage")}>
          <select className="app-field" value={language} onChange={e => update({ language: e.target.value as PracticeLanguage })}>
            <option value="en">English</option><option value="ko">한국어</option>
          </select>
        </Field>
        <Field label={t("leetSection")}>
          <select className="app-field" value={category} onChange={e => update({ category: e.target.value as Category, skill: undefined, set: undefined })}>
            <option value="RC">{t("leetRC")}</option><option value="LR">{t("leetLR")}</option>
          </select>
        </Field>
      </fieldset>
      <details className="mt-4">
        <summary>{t("leetAdvanced")}</summary>
        <fieldset disabled={sending} className="leet-fields mt-4">
          <Field label={t("leetFormat")}>
            <select className="app-field" value={assignment.format ?? ""} onChange={e => update({ format: (e.target.value || undefined) as Format | undefined, set: undefined })}>
              <option value="">{t("leetAutomatic")}</option><option>LSAT</option><option>LEET</option>
            </select>
          </Field>
          <Field label={t("leetProfile")}>
            <select className="app-field" value={assignment.profile ?? ""} onChange={e => update({ profile: e.target.value || undefined, set: undefined })}>
              <option value="">{t("leetPracticeMix")}</option>
              {profiles.map(p => <option key={p.id}>{p.id}</option>)}
            </select>
          </Field>
          {!!profile?.sets.length && category === "RC" && <Field label={t("leetSet")}>
            <select className="app-field" value={assignment.set ?? ""} onChange={e => update({ set: Number(e.target.value) || undefined })}>
              <option value="">{t("leetAutomatic")}</option>
              {profile.sets.map(set => <option key={set}>{set}</option>)}
            </select>
          </Field>}
          <Field label={t("leetSkill")}>
            <select className="app-field" value={assignment.skill ?? ""} onChange={e => update({ skill: e.target.value || undefined })}>
              <option value="">{t("leetAutomatic")}</option>
              {Object.entries(options?.skills[category] ?? {}).map(([id, label]) =>
                <option value={id} key={id}>{label[interfaceLanguage === "ko" ? "ko" : "en"]}</option>)}
            </select>
          </Field>
          <Field label={t("leetTopic")}>
            <input className="app-field" value={assignment.topic ?? ""} placeholder={t("leetAutomatic")} maxLength={160}
              onChange={e => update({ topic: e.target.value || undefined })} />
          </Field>
          <Field label={t("leetDifficulty")}>
            <select className="app-field" value={assignment.difficulty ?? "mixed"} onChange={e => update({ difficulty: e.target.value as Assignment["difficulty"] })}>
              <option value="mixed">{t("leetMixed")}</option><option value="easy">{t("leetEasy")}</option>
              <option value="medium">{t("leetMedium")}</option><option value="hard">{t("leetHard")}</option>
            </select>
          </Field>
          <label className="leet-check"><input type="checkbox" checked={assignment.output === "student_only"}
            onChange={e => update({ output: e.target.checked ? "student_only" : undefined })} /> {t("leetStudentOnly")}</label>
        </fieldset>
      </details>
      {!current && !previewError && options && <p role="status" className="app-meta mt-4">{t("leetResolving")}</p>}
      {current && <p role="status" className="app-meta mt-4">
        {current.format} · {current.profile || t("leetPracticeMix")} · {t("leetQuestionCount").replace("{count}", String(current.size))}
        {current.paired && ` · ${t("leetPair")}`}{current.adapted && ` · ${t("leetAdapted")}`}
        {current.substituted && <span className="block">{t("leetSubstituted")}</span>}
      </p>}
      {(error || previewError) && <p role="alert" className="mt-3">{t((error || previewError)!)}
        {previewError === "leetUnavailable" && <button onClick={retry} className="app-button app-button-secondary ml-3">{t("leetRetry")}</button>}
      </p>}
      <button className="app-button app-button-primary mt-4" disabled={!current || !options?.available || sending} onClick={() => void generate()}>
        {t(sending ? "leetStarting" : "leetGenerate")}
      </button>
    </section>
    <section className="mt-6">
      <h2 className="app-section-title">{t("leetRecent")}</h2>
      {historyError && <p role="alert">{t(historyError)} <button onClick={retry} className="app-button app-button-secondary">{t("leetRetry")}</button></p>}
      {loadingHistory && <p role="status" className="app-meta">{t("leetLoading")}</p>}
      {!loadingHistory && !jobs.length && !historyError && <p className="app-meta">{t("leetNoHistory")}</p>}
      <ul className="leet-history">
        {jobs.map(job => <li key={job.id}><Link className="leet-card block"
          to={job.sessionId ? `/leet/sessions/${job.sessionId}` : `/leet/jobs/${job.id}`}>
          {job.format} · {languageName(job.language)} · {t(sectionKey(job.category))}
          <span className="app-meta block">{t(statuses[job.status])} · {new Date(job.createdAt).toLocaleString(interfaceLanguage, { dateStyle: "medium", timeStyle: "short" })}</span>
          <span className="app-meta block"><GenerationCost estimate={job.cost} /></span>
        </Link></li>)}
      </ul>
      {cursor && <button disabled={loadingMore} className="app-button app-button-secondary mt-3" onClick={() => void more()}>{t("leetMore")}</button>}
    </section>
  </main>;
}

function JobProgress({ id }: { id: string }) {
  const { t } = useI18n();
  const [job, setJob] = useState<Job | null>(null);
  const [error, setError] = useState<TranslationKey | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [cancelling, setCancelling] = useState(false);
  const pending = !job || ["queued", "writing", "checking"].includes(job.status);
  useEffect(() => {
    if (!pending) return;
    const controller = new AbortController();
    let timer: number | undefined;
    async function poll() {
      try {
        const current = await getLeetJob(id, controller.signal);
        if (controller.signal.aborted) return;
        setJob(current);
        setError(null);
        if (["queued", "writing", "checking"].includes(current.status)) timer = window.setTimeout(poll, 2000);
      } catch (err) {
        if (controller.signal.aborted) return;
        setError(errorMessage(err));
        if (isRetryableError(err)) timer = window.setTimeout(poll, 4500);
      }
    }
    void poll();
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [id, refresh, pending]);

  async function cancel() {
    setCancelling(true);
    try { setJob(await cancelLeetJob(id)); setError(null); }
    catch (err) { setError(errorMessage(err)); }
    finally { setCancelling(false); }
  }
  return <main className="app-page py-6">
    <Link className="app-button app-button-secondary" to="/leet">← {t("back")}</Link>
    <h1 className="app-heading mt-4">{t("leetGeneration")}</h1>
    <section className="leet-card mt-5">
      <p role="status">{t(job ? statuses[job.status] : "leetLoading")}</p>
      {job && <p className="app-meta mt-1"><GenerationCost estimate={job.cost} /></p>}
      {job?.status === "checking" && <p className="app-meta">{t("leetVerified").replace("{done}", String(job.completed)).replace("{count}", String(job.count))}</p>}
      {job?.reason && <p className="app-meta">{t(reasons[job.reason] ?? "leetWorkerUnavailable")}</p>}
      {job?.status === "withheld" && <p className="app-meta">{t("leetShortfall").replace("{count}", String(job.count))}</p>}
      {error && <p role="alert" className="mt-3">{t(error)} <button className="app-button app-button-secondary" onClick={() => setRefresh(n => n + 1)}>{t("leetRetry")}</button></p>}
      {pending && job && <div className="mt-4"><button disabled={cancelling} className="app-button app-button-secondary" onClick={() => void cancel()}>{t("leetCancel")}</button>
        <p className="app-meta mt-2">{t("leetLeave")}</p></div>}
      {job?.sessionId && <Link className="app-button app-button-primary mt-4" to={`/leet/sessions/${job.sessionId}`}>{t("leetOpenPractice")}</Link>}
      {job && !pending && !job.sessionId && <Link className="app-button app-button-secondary mt-4" to="/leet">{t("leetNewRequest")}</Link>}
    </section>
  </main>;
}

function JobRoute() {
  const { id } = useParams();
  return id ? <JobProgress key={id} id={id} /> : null;
}
function QuestionLibrary() {
  const { t, language } = useI18n();
  const [units, setUnits] = useState<SavedUnit[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<TranslationKey | null>(null);
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    getLeetLibrary(undefined, controller.signal).then(page => {
      setUnits(page.results);
      setCursor(page.cursor);
      setError(null);
    }, err => {
      if (!controller.signal.aborted) setError(errorMessage(err));
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [refresh]);

  async function loadMore() {
    if (!cursor || loading) return;
    setLoading(true);
    try {
      const page = await getLeetLibrary(cursor);
      setUnits(list => [...list, ...page.results]);
      setCursor(page.cursor);
      setError(null);
    } catch (err) { setError(errorMessage(err)); }
    finally { setLoading(false); }
  }

  return <main className="app-page py-6">
    <Link to="/leet" className="app-button app-button-secondary">← {t("back")}</Link>
    <h1 className="app-heading mt-4">{t("leetAllQuestions")}</h1>
    {loading && <p role="status" className="app-meta mt-3">{t("leetLoading")}</p>}
    {error && <p role="alert" className="mt-3">{t(error)} <button className="app-button app-button-secondary"
      onClick={() => cursor ? void loadMore() : setRefresh(n => n + 1)}>{t("leetRetry")}</button></p>}
    {!loading && !error && !units.length && <p className="app-meta mt-3">{t("leetNoSavedQuestions")}</p>}
    <ul className="leet-history">
      {units.map(unit => <li key={unit.id} className="leet-card">
        <h2 className="app-section-title">{unit.format} · {languageName(unit.language)} · {t(sectionKey(unit.category))}</h2>
        <p className="app-meta">{new Date(unit.createdAt).toLocaleString(language, { dateStyle: "medium", timeStyle: "short" })}
          {" · "}<GenerationCost estimate={unit.cost} /></p>
        <ol className="leet-library-questions mt-3">
          {unit.questions.map(item => <li key={item.id}>
            <Link lang={unit.language} to={questionPath(unit.id, item.id)}><b>{item.number}.</b> {item.stem}</Link>
          </li>)}
        </ol>
      </li>)}
    </ul>
    {cursor && <button className="app-button app-button-secondary mt-3" disabled={loading} onClick={() => void loadMore()}>{t("leetMore")}</button>}
  </main>;
}

function SessionRoute() {
  const { id, itemId } = useParams();
  return id ? <Practice key={`${id}/${itemId ?? ""}`} id={id} initialItemId={itemId} /> : null;
}
export default function LeetRoutes() {
  return <Routes>
    <Route index element={<Setup />} />
    <Route path="library" element={<QuestionLibrary />} />
    <Route path="jobs/:id" element={<JobRoute />} />
    <Route path="sessions/:id" element={<SessionRoute />} />
    <Route path="sessions/:id/questions/:itemId" element={<SessionRoute />} />
  </Routes>;
}
