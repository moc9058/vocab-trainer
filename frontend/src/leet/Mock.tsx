import StudyHeader, { StudyHeaderControls } from "../components/StudyHeader";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useI18n } from "../i18n/context";
import type { TranslationKey } from "../i18n/translations";
import { useAuth } from "../auth/context";
import { useAnswerOutbox } from "../hooks/useAnswerOutbox";
import { acknowledgeLeetFailure, enqueueMockWrite, pendingMockWrites, waitForAnswers } from "../utils/answerOutbox";
import { mockAvailability, mockCancel, mockCreate, mockDelete, mockGet, mockList, mockReadItem,
  mockResolve, mockStart, mockSubmit, type MockAttempt, type MockItem, type MockJob, type MockWrite } from "../api/leet-mocks";
import { ApiError } from "../api/client";
import Display, { linkId } from "./Display";
import { useMockPilot } from "./mockPilot";
import GenerationCost from "./GenerationCost";

const states: Record<MockJob["status"], TranslationKey> = { planning: "leetQueued", generating: "leetWriting",
  checking: "leetChecking", ready: "leetReady", failed: "leetFailed", withheld: "leetWithheld", cancelled: "leetCancelled" };
const active = (job: MockJob) => ["planning", "generating", "checking"].includes(job.status);
const notice = (error: unknown): TranslationKey => error instanceof ApiError ?
  error.status === 404 ? "leetMissing" : error.status === 401 ? "leetSignIn" :
    error.status === 409 ? "leetConflict" : error.status === 422 ? "leetBudget" : "leetUnavailable" : "leetUnavailable";

export function MockHome() {
  const { t } = useI18n(), navigate = useNavigate();
  const [jobs, setJobs] = useState<MockJob[]>([]), [cursor, setCursor] = useState<string | null>(null);
  const [enabled, setEnabled] = useState(false), [error, setError] = useState<TranslationKey>();
  const [preview, setPreview] = useState<Awaited<ReturnType<typeof mockResolve>>>();
  const [busy, setBusy] = useState(false);
  const draft = useRef({ language: "ko" as const, nonce: crypto.randomUUID() });
  const operation = useRef(crypto.randomUUID());
  async function load(next?: string) {
    try {
      const result = await mockList(next);
      setJobs(current => next ? [...current, ...result.results] : result.results);
      setCursor(result.cursor);
    } catch (err) { setError(notice(err)); }
  }
  useEffect(() => {
    void load();
    void mockAvailability().then(result => setEnabled(result.enabled)).catch(err => setError(notice(err)));
  }, []);
  async function generate() {
    setError(undefined); setBusy(true);
    try {
      if (!preview) setPreview(await mockResolve(draft.current));
      else {
        const job = await mockCreate(draft.current, preview.version, operation.current);
        navigate(`/leet/mocks/${job.id}`);
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) setPreview(undefined);
      setError(notice(err));
    } finally { setBusy(false); }
  }
  return <main className="app-page leet-page py-6">
    <StudyHeader title={t("leetMock")} back={{ to: "/leet", label: "LEET" }} controls={<StudyHeaderControls />} />
    <p className="app-meta">{t("leetMockDescription")}</p>
    {enabled && <section className="leet-card mt-4"><button className="app-button app-button-primary" disabled={busy} onClick={() => void generate()}>
      {t(preview ? "leetGenerate" : "leetMockPreview")}</button>
      {preview && <p>{t("leetMockCeiling").replace("{cost}", preview.maximumUsd.toFixed(2))}</p>}</section>}
    {error && <p role="alert">{t(error)} <button onClick={() => void load()}>{t("leetRetry")}</button></p>}
    <ul className="leet-history mt-4">{jobs.map(job => <li key={job.id} className="leet-card">
      <Link to={`/leet/mocks/${job.id}`}>{new Date(job.createdAt).toLocaleString()} · {t(states[job.status])}</Link>
      <div><GenerationCost estimate={job.cost} /></div>
    </li>)}</ul>
    {cursor && <button className="app-button app-button-secondary" onClick={() => void load(cursor)}>{t("leetMore")}</button>}
  </main>;
}

export function MockRoute() {
  const { id } = useParams();
  return id ? <MockAttemptScreen key={id} id={id} /> : null;
}
function MockAttemptScreen({ id }: { id: string }) {
  const { t } = useI18n(), { resumeEpoch } = useAuth(), outbox = useAnswerOutbox(), navigate = useNavigate();
  const [search, setSearch] = useSearchParams();
  const [attempt, setAttempt] = useState<MockAttempt>();
  const [question, setQuestion] = useState<{ slot: string; result: MockItem }>();
  const [error, setError] = useState<TranslationKey>(), [problemError, setProblemError] = useState<TranslationKey>();
  const [busy, setBusy] = useState(false), [onlyUnanswered, setOnlyUnanswered] = useState(false), [expiredUnsynced, setExpiredUnsynced] = useState(false);
  const [seconds, setSeconds] = useState(0), [refresh, setRefresh] = useState(0);
  const h = useRef<HTMLHeadingElement>(null);
  const op = useRef({ start: crypto.randomUUID(), cancel: crypto.randomUUID(), delete: crypto.randomUUID(), submit: crypto.randomUUID() });
  const expireRef = useRef<number | undefined>(undefined);
  const latest = useRef<MockAttempt | undefined>(undefined);
  const accept = useCallback((a: MockAttempt) => {
    if (latest.current && a.revision < latest.current.revision) return;
    if (a.attempt === "locked" && pendingMockWrites(id).length > 0) setExpiredUnsynced(true);
    latest.current = a; setAttempt(a);
  }, [id]);
  const load = useCallback(async () => {
    try { accept(await mockGet(id)); setError(undefined); }
    catch (err) { setError(notice(err)); }
  }, [id, accept]);
  useEffect(() => { void load(); }, [load, resumeEpoch, refresh]);
  useEffect(() => {
    if (!attempt || !active(attempt)) return;
    const timer = setInterval(() => void load(), 2_000);
    return () => clearInterval(timer);
  }, [load, attempt?.status]);
  useEffect(() => {
    if (!attempt?.deadline || attempt.attempt !== "open") return;
    const offset = attempt.serverNow - Date.now();
    const tick = () => {
      const remaining = Math.max(0, Math.ceil((attempt.deadline! - Date.now() - offset) / 1000));
      setSeconds(remaining);
      if (!remaining && expireRef.current !== attempt.deadline) {
        expireRef.current = attempt.deadline!;
        if (pendingMockWrites(id).length) setExpiredUnsynced(true);
        void load();
      }
    };
    tick();
    const timer = setInterval(tick, 250);
    const visible = () => { if (!document.hidden) { tick(); void load(); } };
    document.addEventListener("visibilitychange", visible);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", visible); };
  }, [id, attempt?.deadline, attempt?.attempt, attempt?.serverNow, load]);

  const position = attempt?.slots.indexOf(search.get("q") ?? "") ?? -1;
  const slot = position >= 0 ? attempt?.slots[position] : attempt?.slots[0];
  const pilot = useMockPilot(id, attempt, slot);
  useEffect(() => {
    if (!slot || !attempt?.attempt) return;
    let current = true;
    setProblemError(undefined);
    void mockReadItem(id, slot).then(result => {
      if (current) setQuestion({ slot, result });
    }).catch(err => { if (current) setProblemError(notice(err)); });
    return () => { current = false; };
  }, [slot, id, attempt?.attempt, resumeEpoch, refresh]);

  const queued = pendingMockWrites(id);
  const answers = { ...attempt?.answers }, flags = { ...attempt?.flags };
  for (const write of queued) {
    if ("index" in write) {
      if (write.index === null) delete answers[write.slot]; else answers[write.slot] = write.index;
    } else flags[write.slot] = write.flagged;
  }
  const unanswered = attempt?.slots.filter(k => answers[k] === undefined) ?? [];
  function edit(write: { index: number | null } | { flagged: boolean }) {
    if (!slot || !latest.current || latest.current.attempt !== "open" || seconds === 0) return;
    if ("index" in write) pilot.selected(write.index);
    const tail = pendingMockWrites(id).at(-1);
    const change: MockWrite = { ...write, slot, revision: tail ? tail.revision + 1 : latest.current.revision, operationId: crypto.randomUUID() };
    acknowledgeLeetFailure(id);
    void enqueueMockWrite(id, change).then(result => {
      const current = latest.current;
      if (!current || current.revision >= result.revision) return;
      const next = { ...current, revision: result.revision, answers: { ...current.answers }, flags: { ...current.flags } };
      if ("index" in change) {
        if (change.index === null) delete next.answers[slot]; else next.answers[slot] = change.index;
      } else next.flags[slot] = change.flagged;
      accept(next);
    }).catch(err => { setError(notice(err)); void load(); if (seconds === 0) setExpiredUnsynced(true); });
  }
  async function action(kind: "start" | "cancel" | "delete" | "submit") {
    if (kind === "submit" && unanswered.length && !window.confirm(t("leetMockOmissions").replace("{count}", String(unanswered.length)))) return;
    if (kind === "delete" && !window.confirm(t("leetDeleteConfirm"))) return;
    setBusy(true); setError(undefined);
    try {
      if (kind === "start") accept(await mockStart(id, op.current.start));
      if (kind === "cancel") { await mockCancel(id, op.current.cancel); await load(); }
      if (kind === "delete") { await mockDelete(id, op.current.delete); navigate("/leet/mocks"); }
      if (kind === "submit") {
        if (pendingMockWrites(id).length && await waitForAnswers() !== "synced") { setError("leetMockUnsynced"); return; }
        if (latest.current) accept(await mockSubmit(id, latest.current.revision, op.current.submit));
      }
    } catch (err) { setError(notice(err)); } finally { setBusy(false); }
  }
  const current = question?.slot === slot ? question?.result : undefined;
  useLayoutEffect(() => {
    if (current) h.current?.focus();
  }, [current]);
  const item = current?.copy.items[0];
  const choicesLocked = attempt?.attempt !== "open" || seconds === 0 || busy;
  const time = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  return <main className="app-page leet-page py-6">
    <StudyHeader title={t("leetMock")} back={{ to: "/leet/mocks", label: t("leetMock") }} controls={<StudyHeaderControls />} />
    {error && <p role="alert">{t(error)} <button onClick={() => setRefresh(v => v + 1)}>{t("leetRetry")}</button></p>}
    {expiredUnsynced && <p role="alert">{t("leetMockUnsynced")}</p>}
    {attempt && !attempt.attempt && <section className="leet-card mt-4">
      <p role="status">{t(states[attempt.status])} · {attempt.completed}/{attempt.count}</p><GenerationCost estimate={attempt.cost} />
      {attempt.reason && <p>{t(attempt.reason === "budgetExhausted" ? "leetBudget" : "leetMockIncomplete")}</p>}
      {attempt.status === "ready" && search.get("pilot") === "1" && <label><input type="checkbox" checked={pilot.enabled}
        onChange={event => event.target.checked ? pilot.optIn() : pilot.discard()} /> {t("leetMockPilotConsent")}</label>}
      <div className="action-row mt-3">{attempt.status === "ready" && <button className="app-button app-button-primary" disabled={busy}
        onClick={() => void action("start")}>{t("leetMockStart")}</button>}
      {active(attempt) && <button className="app-button app-button-secondary" disabled={busy} onClick={() => void action("cancel")}>{t("leetCancel")}</button>}
      <button className="app-button app-button-secondary" disabled={busy} onClick={() => void action("delete")}>{t("leetDeleteQuiz")}</button></div>
    </section>}
    {attempt?.attempt && <>
      <div className="leet-card mt-4">
        {attempt.attempt === "open" && <p role="timer" aria-label={t("leetMockTime")}>{time}</p>}
        {attempt.counts && <p role="status">{t("leetMockScore").replace("{right}", String(attempt.counts.correct))
          .replace("{wrong}", String(attempt.counts.incorrect)).replace("{omitted}", String(attempt.counts.omitted))}</p>}
        {attempt.attempt === "open" && queued.length > 0 && <p role="status">{t(outbox.authBlocked ? "leetSignIn" : "leetMockSaving")}</p>}
        <label><input type="checkbox" checked={onlyUnanswered} onChange={e => setOnlyUnanswered(e.target.checked)} /> {t("leetMockUnanswered")} ({unanswered.length})</label>
        <nav aria-label={t("leetMockNavigator")} className="leet-mock-nav">{(onlyUnanswered ? unanswered : attempt.slots).map(k =>
          <button type="button" className="app-button app-button-secondary" key={k} aria-current={slot === k ? "step" : undefined}
            aria-label={`${t("leetMockQuestion")} ${attempt.slots.indexOf(k) + 1}${flags[k] ? ` · ${t("leetMockFlag")}` : ""}${answers[k] === undefined ? ` · ${t("leetMockUnanswered")}` : ""}`}
            onClick={() => setSearch(previous => { const next = new URLSearchParams(previous); next.set("q", k); return next; })}>{attempt.slots.indexOf(k) + 1}{flags[k] && " ⚑"}</button>)}</nav>
      </div>
      {problemError && <p role="alert">{t(problemError)} <button onClick={() => setRefresh(v => v + 1)}>{t("leetRetry")}</button></p>}
      {item && current && <section className="leet-card mt-4" lang={current.copy.language}>
        <h2 className="app-section-title" ref={h} tabIndex={-1}>{item.number}. {item.stem}</h2>
        {current.copy.passages.flatMap(p => p.blocks).map(block => <Display key={block.id} block={block} />)}
        {item.display.map(block => <Display key={block.id} block={block} />)}
        {!!item.statements.length && <ul className="leet-statements">{item.statements.map(row => <li key={row.label}><b>{row.label}</b> {row.text}</li>)}</ul>}
        <fieldset disabled={choicesLocked} aria-label={item.stem}>{item.choices.map(choice =>
          <label className="leet-choice" key={choice.index} data-key={choice.index === current.explanation?.index}>
            <input type="radio" name={slot} checked={answers[item.id] === choice.index} onChange={() => edit({ index: choice.index })} /> {choice.label} {choice.text}
          </label>)}</fieldset>
        {attempt.attempt === "open" && <div className="action-row mt-3">
          <button className="app-button app-button-secondary" disabled={choicesLocked} onClick={() => edit({ flagged: !flags[item.id] })}>
            {t(flags[item.id] ? "leetMockUnflag" : "leetMockFlag")}</button>
          <button className="app-button app-button-secondary" disabled={choicesLocked || answers[item.id] === undefined} onClick={() => edit({ index: null })}>{t("leetClear")}</button>
        </div>}
        {current.explanation && <section className="leet-key mt-4" aria-label={t("leetKey")}>
          <h3>{t("leetKey")} · {item.choices[current.explanation.index - 1].label}</h3>
          <p>{current.explanation.reason}</p>
          <ul>{current.explanation.evidence.map((e, i) => <li key={i}><a href={`#${linkId(e.ref)}`}>{e.quote}</a></li>)}</ul>
          <ul>{current.explanation.judgments.map(j => <li key={j.label}>{j.label} {j.matches ? "✓" : "✗"} {j.reason}</li>)}</ul>
          <ul>{current.explanation.choices.map(c => <li key={c.index}>{item.choices[c.index - 1].label} {c.reason}</li>)}</ul>
        </section>}
      </section>}
      <div className="action-row mt-4">
        {attempt.attempt === "open" ? <button className="app-button app-button-primary" disabled={busy || !seconds} onClick={() => void action("submit")}>{t("leetMockSubmit")}</button> :
          <button className="app-button app-button-secondary" disabled={busy} onClick={() => void action("delete")}>{t("leetDeleteQuiz")}</button>}
        {attempt.attempt === "locked" && pilot.enabled && <button className="app-button app-button-secondary"
          onClick={() => void pilot.download().catch(err => setError(notice(err)))}>{t("leetMockPilotExport")}</button>}
      </div>
    </>}
  </main>;
}
