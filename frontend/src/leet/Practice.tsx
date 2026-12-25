import { useEffect, useLayoutEffect, useRef, useState } from "react";
import StudyHeader, { StudyHeaderControls } from "../components/StudyHeader";
import { useReadingPosition } from "../hooks/useReadingPosition";
import { useI18n } from "../i18n/context";
import type { TranslationKey } from "../i18n/translations";
import { useAuth } from "../auth/context";
import { useAnswerOutbox } from "../hooks/useAnswerOutbox";
import { acknowledgeLeetFailure, enqueueLeetWrite, pendingLeetWrites } from "../utils/answerOutbox";
import { getLeetExplanation, getLeetSession, type Explanation, type LeetWrite, type Session } from "../api/leet";
import Display, { linkId } from "./Display";
import GenerationCost from "./GenerationCost";
import { errorMessage, sectionKey } from "./LeetRoutes";

type Reveal = { state: "loading" } | { state: "ready"; answer: Explanation } |
  { state: "error"; message: TranslationKey };

const answerId = (itemId: string) => `leet-answer-${itemId}`;

export default function Practice({ id, initialItemId }: { id: string; initialItemId?: string }) {
  const { t } = useI18n();
  const { resumeEpoch } = useAuth();
  const outbox = useAnswerOutbox();
  const writes = pendingLeetWrites(id);
  const [session, setSession] = useState<Session | null>(null);
  const [selectedItem, setSelectedItem] = useState(initialItemId);
  const [pane, setPane] = useState<"reading" | "question">(initialItemId ? "question" : "reading");
  const [error, setError] = useState<TranslationKey | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [reveals, setReveals] = useState<Record<string, Reveal>>({});
  const [jump, setJump] = useState<string | null>(null);
  const [citation, setCitation] = useState<string | null>(null);
  const [focusRequest, setFocusRequest] = useState<{
    kind: "question" | "choice" | "explanation" | "return";
    itemId: string;
  } | null>(null);
  const { reader, remember } = useReadingPosition(pane === "reading" && !!session);
  const lastChoice = useRef<{ itemId: string; index: number } | null>(null);
  const explanationLink = useRef<HTMLElement | null>(null);
  const question = useRef<HTMLElement>(null);
  const back = initialItemId ? { to: "/leet/library", label: t("leetAllQuestions") } : { to: "/leet", label: "LEET" };
  const questionTitle = useRef<HTMLHeadingElement>(null);
  const loaded = useRef(false);
  const deferredLoad = !loaded.current && writes.length > 0;
  useEffect(() => {
    if (deferredLoad) return;
    const controller = new AbortController();
    getLeetSession(id, controller.signal).then(value => {
      if (controller.signal.aborted) return;
      loaded.current = true;
      acknowledgeLeetFailure(id);
      setSession(existing => !existing || value.revision >= existing.revision ? value : existing);
      setError(null);
    }, err => { if (!controller.signal.aborted) setError(errorMessage(err)); });
    return () => controller.abort();
  }, [id, refresh, resumeEpoch, deferredLoad]);
  useEffect(() => {
    if (!jump) return;
    const target = document.getElementById(linkId(jump));
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: "nearest" });
    setJump(null);
  }, [jump, pane, selectedItem]);
  useLayoutEffect(() => {
    if (!citation) return;
    const target = document.getElementById(linkId(citation));
    target?.setAttribute("data-cited", "");
    return () => target?.removeAttribute("data-cited");
  }, [citation, selectedItem]);

  const foundItem = session?.copy.items.findIndex(question => question.id === selectedItem) ?? 0;
  const itemIndex = Math.max(0, foundItem);
  const activeItemId = session?.copy.items[itemIndex]?.id;
  useLayoutEffect(() => {
    if (!focusRequest || (focusRequest.kind === "explanation" && focusRequest.itemId !== activeItemId)) return;
    if (focusRequest.kind === "explanation") {
      document.getElementById(answerId(focusRequest.itemId))?.focus();
    } else if (focusRequest.kind === "return") {
      explanationLink.current?.focus();
    } else {
      const current = lastChoice.current;
      const choice = focusRequest.kind === "choice" && current?.itemId === focusRequest.itemId
        ? question.current?.querySelector<HTMLInputElement>(`input[value="${current.index}"]`)
        : null;
      (choice ?? questionTitle.current)?.focus({ preventScroll: true });
    }
  }, [focusRequest]);

  if (!session) return <main className="app-page py-6">
    <StudyHeader title="LEET" back={back} controls={<StudyHeaderControls />} />
    {error ? <p role="alert" className="mt-4">{t(error)} <button className="app-button app-button-secondary" onClick={() => setRefresh(n => n + 1)}>{t("leetRetry")}</button></p> :
      <p role="status" className="mt-4">{t(deferredLoad ? "leetSaving" : "leetLoading")}</p>}
  </main>;

  const { copy } = session;
  const answers = { ...session.answers };
  for (const write of writes) {
    if (write.revision < session.revision) continue;
    if (write.index === null) delete answers[write.itemId];
    else answers[write.itemId] = write.index;
  }
  const item = copy.items[itemIndex];
  const reveal = reveals[item.id];
  const solution = reveal?.state === "ready" ? reveal.answer : null;
  const open = !session.submitted && !error;
  const usePanes = copy.category === "RC";
  const stemFirst = copy.category === "LR" && copy.format === "LEET";
  const source = <div lang={copy.language}>
    {copy.passages.map(passage => <section key={passage.label}
      aria-label={passage.label ? `${t("leetReading")} ${passage.label}` : t("leetReading")} className="leet-passage">
      {passage.label && <h2 className="app-section-title">{passage.label}</h2>}
      {passage.blocks.map(block => <Display key={block.id} block={block} />)}
    </section>)}
  </div>;

  async function send(operation: LeetWrite) {
    try {
      const result = await enqueueLeetWrite(id, operation);
      setSession(previous => {
        if (!previous || previous.revision > result.revision) return previous;
        const answers = { ...previous.answers };
        if (operation.index === null) delete answers[operation.itemId];
        else answers[operation.itemId] = operation.index;
        return { ...previous, revision: result.revision, answers };
      });
    } catch (err) { setError(errorMessage(err)); }
  }
  function edit(index: number | null) {
    if (!session || !open) return;
    const tail = pendingLeetWrites(id).at(-1);
    const revision = Math.max(session.revision, tail ? tail.revision + 1 : 0);
    void send({ itemId: item.id, index, revision, operationId: crypto.randomUUID() });
  }
  async function showAnswer() {
    const itemId = item.id;
    setReveals(previous => ({ ...previous, [itemId]: { state: "loading" } }));
    try {
      const answer = await getLeetExplanation(id, itemId);
      setReveals(previous => ({ ...previous, [itemId]: { state: "ready", answer } }));
      setFocusRequest({ kind: "explanation", itemId });
    } catch (err) {
      setReveals(previous => ({ ...previous, [itemId]: { state: "error", message: errorMessage(err) } }));
    }
  }
  function selectPane(next: "reading" | "question") {
    if (pane === "reading" && next === "question") remember();
    setPane(next);
  }
  function showQuestion() {
    selectPane("question");
    setFocusRequest({ kind: "choice", itemId: item.id });
  }
  function go(index: number) {
    setCitation(null);
    setSelectedItem(copy.items[index].id);
    selectPane("question");
    setFocusRequest({ kind: "question", itemId: copy.items[index].id });
  }
  function evidence(ref: string, link: HTMLElement) {
    const target = document.getElementById(linkId(ref));
    if (target && reader.current?.contains(target)) selectPane("reading");
    explanationLink.current = link;
    setCitation(ref);
    setJump(ref);
  }
  function returnToExplanation() {
    setCitation(null);
    selectPane("question");
    setFocusRequest({ kind: "return", itemId: item.id });
  }
  const answeredCount = copy.items.filter(question => answers[question.id] !== undefined).length;
  const counts = t("leetAnswerCounts").replace("{answered}", String(answeredCount))
    .replace("{unanswered}", String(copy.items.length - answeredCount));
  const position = `${itemIndex + 1} / ${copy.items.length}`;

  return <main className="app-page leet-practice py-5">
    <StudyHeader title={t(sectionKey(copy.category))} back={back} controls={<StudyHeaderControls />} />
    <p className="app-meta">{copy.format} · {t("leetUnofficial")}{copy.adapted && ` · ${t("leetAdapted")}`} · <span lang={copy.language}>{copy.language === "ko" ? "한국어" : "English"}</span></p>
    <p className="app-meta"><GenerationCost estimate={session.cost} /></p>
    <p lang={copy.language} className="leet-prose mt-3">{copy.directions}</p>
    {error && <p role="alert" className="leet-card mt-3">{t(error)}
      <button className="app-button app-button-secondary ml-3" disabled={!!writes.length} onClick={() => setRefresh(n => n + 1)}>{t("leetReload")}</button>
    </p>}
    <div className="leet-save-line action-row">
      <p role="status" className="app-meta">{writes.length > 0 ? t("leetSaving") : counts}</p>
      {writes.length > 0 && <button className="app-button app-button-secondary" onClick={outbox.flush}>{t("leetRetry")}</button>}
    </div>
    {copy.items.length > 1 && <nav className="leet-question-controls" aria-label={t("leetQuestions")}>
      {copy.items.map((question, i) => <button key={question.id} aria-current={itemIndex === i ? "step" : undefined}
        aria-label={`${t("leetQuestion")} ${question.number} · ${t(answers[question.id] ? "leetAnswered" : "leetUnanswered")}`}
        onClick={() => go(i)} className="app-button app-button-secondary">{question.number}{answers[question.id] ? " ✓" : ""}</button>)}
    </nav>}
    {usePanes && <div className="leet-pane-switch" role="group" aria-label={t("leetPanes")}>
      <button onClick={() => selectPane("reading")} aria-pressed={pane === "reading"} className="app-button app-button-secondary">{t("leetReading")}</button>
      <button onClick={showQuestion} aria-pressed={pane === "question"} className="app-button app-button-secondary">{t("leetQuestion")} {item.number} · {position}</button>
    </div>}
    {citation && <button type="button" className="app-button leet-reference" onClick={returnToExplanation}>{t("leetReturnToExplanation")}</button>}
    <div className={`leet-layout ${usePanes ? "leet-split" : ""} mt-3`}>
      {usePanes && <section ref={reader} className="leet-card leet-reading" data-leet-reading onFocusCapture={() => setPane("reading")} onScroll={remember} data-active={pane === "reading"} aria-label={t("leetReading")}>{source}</section>}
      <section ref={question} onFocusCapture={() => setPane("question")} className="leet-card leet-question" data-active={!usePanes || pane === "question"} aria-labelledby="leet-question-title">
        <h2 className="app-section-title" id="leet-question-title" tabIndex={-1} ref={questionTitle}>{t("leetQuestion")} {item.number}</h2>
        {copy.items.length > 1 && <p className="app-meta leet-wide-position">{position}</p>}
        <div lang={copy.language}>
          {!usePanes && !stemFirst && source}
          <fieldset disabled={!open} className="leet-choices" key={item.id}>
            <legend>{item.stem}</legend>
            {stemFirst && source}
            {item.display.map(block => <Display key={block.id} block={block} />)}
            {!!item.statements.length && <ul className="leet-statements">{item.statements.map(statement =>
              <li key={statement.label}><b>{statement.label}</b> {statement.text}</li>)}</ul>}
            {item.choices.map(choice => <label key={choice.index} className="leet-choice" data-key={solution?.index === choice.index}>
              <input type="radio" name={item.id} value={choice.index}
                onFocus={() => { lastChoice.current = { itemId: item.id, index: choice.index }; }} checked={answers[item.id] === choice.index} onChange={() => edit(choice.index)} />
              <span><b className="mr-2">{choice.label}</b>{choice.text}</span>
            </label>)}
          </fieldset>
        </div>
        <div className="action-row mt-3">
          {!solution && <button className="app-button app-button-primary" disabled={reveal?.state === "loading"}
            onClick={() => void showAnswer()}>{t(reveal?.state === "loading" ? "leetLoading" : "showAnswer")}</button>}
          {open && answers[item.id] !== undefined && <button className="app-button app-button-secondary"
            onClick={() => edit(null)}>{t("leetClear")}</button>}
        </div>
        {reveal?.state === "error" && <p role="alert" className="mt-2">{t(reveal.message)}</p>}
        {solution && <section className="leet-key mt-4" aria-label={t("leetKey")}>
          <h3 id={answerId(item.id)} tabIndex={-1} className="app-section-title">{t("leetKey")} · {item.choices[solution.index - 1].label}</h3>
          <div lang={copy.language}>
            <p className="leet-prose">{solution.reason}</p>
            <ul>{solution.evidence.map(({ ref, quote }, i) => <li key={`${ref}-${i}`}>
              <a href={`#${linkId(ref)}`} onClick={event => { event.preventDefault(); evidence(ref, event.currentTarget); }}>{quote}</a>
            </li>)}</ul>
            {!!solution.judgments.length && <ul>{solution.judgments.map(j => <li key={j.label}><b>{j.label} {j.matches ? "✓" : "✗"}</b> {j.reason}</li>)}</ul>}
            <ul>{solution.choices.filter(choice => !solution.judgments.length || choice.index !== solution.index ||
              choice.reason !== solution.reason).map(choice =>
              <li key={choice.index}><b>{item.choices[choice.index - 1].label}</b> {choice.reason}</li>)}</ul>
          </div>
        </section>}
      </section>
    </div>
  </main>;
}
