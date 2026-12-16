import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useI18n } from "../i18n/context";
import type { TranslationKey } from "../i18n/translations";
import { useAuth } from "../auth/context";
import { useAnswerOutbox } from "../hooks/useAnswerOutbox";
import { acknowledgeLeetFailure, enqueueLeetWrite, pendingLeetWrites } from "../utils/answerOutbox";
import { getLeetReview, getLeetSession, type Block, type LeetWrite, type Review, type Session } from "../api/leet";
import GenerationCost from "./GenerationCost";
import { errorMessage, sectionKey } from "./LeetRoutes";

const linkId = (ref: string) => `leet-evidence-${ref}`;
function Display({ block }: { block: Block }) {
  if (block.kind === "text") return <p id={linkId(block.id)} tabIndex={-1} className="leet-prose">
    {block.label && <strong className="mr-2">{block.label}</strong>}{block.text}
  </p>;
  if (block.kind === "table") return <div className="leet-table" role="region" aria-label={block.label} tabIndex={0}>
    <table id={linkId(block.id)} tabIndex={-1}>
      <caption>{block.label}</caption>
      <thead><tr>{block.columns.map(col => <th key={col} scope="col">{col}</th>)}</tr></thead>
      <tbody>{block.rows.map(row => <tr key={row.id} id={linkId(row.id)} tabIndex={-1}>
        {row.cells.map(cell => <td key={cell.id} id={linkId(cell.id)} tabIndex={-1}>{cell.text}</td>)}
      </tr>)}</tbody>
    </table>
  </div>;
  const nodeName = (id: string) => block.nodes.find(node => node.id === id)?.text ?? id;
  return <figure id={linkId(block.id)} tabIndex={-1}>
    <figcaption>{block.label}</figcaption>
    <p className="leet-prose">{block.equivalent}</p>
    <ul>{block.nodes.map(node => <li key={node.id} id={linkId(node.id)} tabIndex={-1}>{node.text}</li>)}</ul>
    <ul>{block.edges.map(edge => <li key={edge.id} id={linkId(edge.id)} tabIndex={-1}>
      {nodeName(edge.from)} → {nodeName(edge.to)} · {edge.text}
    </li>)}</ul>
  </figure>;
}

export default function Practice({ id, initialItemId }: { id: string; initialItemId?: string }) {
  const { t } = useI18n();
  const { resumeEpoch } = useAuth();
  const outbox = useAnswerOutbox();
  const writes = pendingLeetWrites(id);
  const [session, setSession] = useState<Session | null>(null);
  const [selectedItem, setSelectedItem] = useState(initialItemId);
  const [pane, setPane] = useState<"reading" | "question">(initialItemId ? "question" : "reading");
  const [error, setError] = useState<TranslationKey | null>(null);
  const [reviewError, setReviewError] = useState<TranslationKey | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [review, setReview] = useState<Review | null>(null);
  const [loadingReview, setLoadingReview] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [jump, setJump] = useState<string | null>(null);
  const reader = useRef<HTMLElement>(null);
  const readingTop = useRef(0);
  useLayoutEffect(() => {
    if (pane === "reading" && reader.current) reader.current.scrollTop = readingTop.current;
  }, [pane]);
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
    target?.focus();
    target?.scrollIntoView({ block: "nearest" });
    setJump(null);
  }, [jump, pane, selectedItem]);

  if (!session) return <main className="app-page py-6">
    <Link to={initialItemId ? "/leet/library" : "/leet"} className="app-button app-button-secondary">← {t("back")}</Link>
    {error ? <p role="alert" className="mt-4">{t(error)} <button className="app-button app-button-secondary" onClick={() => setRefresh(n => n + 1)}>{t("leetRetry")}</button></p> :
      <p role="status" className="mt-4">{t(deferredLoad ? "leetSaving" : "leetLoading")}</p>}
  </main>;

  const { copy } = session;
  const answers = { ...session.answers };
  for (const write of writes) {
    if (write.kind !== "answer" || write.revision < session.revision) continue;
    if (write.index === null) delete answers[write.itemId];
    else answers[write.itemId] = write.index;
  }
  const omitted = copy.items.filter(item => answers[item.id] === undefined).length;
  const itemIndex = Math.max(0, copy.items.findIndex(question => question.id === selectedItem));
  const item = copy.items[itemIndex];
  const solution = review?.items.find(key => key.itemId === item.id);
  const submitting = writes.some(write => write.kind === "submit");
  const open = !session.submitted && !submitting && !error;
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
        if (result.submitted !== undefined) return { ...previous, ...result };
        if (operation.kind !== "answer") return previous;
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
    void send({ kind: "answer", itemId: item.id, index, revision, operationId: crypto.randomUUID() });
  }
  function submit() {
    if (!session || !open || pendingLeetWrites(id).length) return;
    setConfirm(false);
    void send({ kind: "submit", revision: session.revision, operationId: crypto.randomUUID() });
  }
  async function showReview() {
    setLoadingReview(true);
    setReviewError(null);
    try { setReview(await getLeetReview(id)); }
    catch (err) { setReviewError(errorMessage(err)); }
    finally { setLoadingReview(false); }
  }
  function selectPane(next: "reading" | "question") {
    if (pane === "reading" && next === "question" && reader.current) readingTop.current = reader.current.scrollTop;
    setPane(next);
  }
  function go(index: number) {
    setSelectedItem(copy.items[index].id);
    selectPane("question");
    requestAnimationFrame(() => questionTitle.current?.focus());
  }
  function evidence(ref: string) {
    const sourceRef = document.querySelector(`[data-leet-reading] [id="${linkId(ref)}"]`);
    if (sourceRef) setPane("reading");
    setJump(ref);
  }

  return <main className="app-page leet-practice py-5">
    <Link to={initialItemId ? "/leet/library" : "/leet"} className="app-button app-button-secondary">← {t("back")}</Link>
    <h1 className="app-heading mt-4">{t(sectionKey(copy.category))}</h1>
    <p className="app-meta">{copy.format} · {t("leetUnofficial")}{copy.adapted && ` · ${t("leetAdapted")}`}</p>
    <p className="app-meta"><GenerationCost estimate={session.cost} /></p>
    <p lang={copy.language} className="leet-prose mt-3">{copy.directions}</p>
    {error && <p role="alert" className="leet-card mt-3">{t(error)}
      <button className="app-button app-button-secondary ml-3" disabled={!!writes.length} onClick={() => setRefresh(n => n + 1)}>{t("leetReload")}</button>
    </p>}
    {writes.length > 0 && <p role="status" className="app-meta mt-2">{t("leetSaving")}
      <button className="app-button app-button-secondary ml-3" onClick={outbox.flush}>{t("leetRetry")}</button>
    </p>}
    {session.submitted && <section className="leet-card mt-4" aria-label={t("leetSubmitted")}>
      <h2 className="app-section-title">{t("leetSubmitted")}</h2>
      {session.counts && <p className="app-meta">{t("leetResult").replace("{correct}", String(session.counts.correct))
        .replace("{incorrect}", String(session.counts.incorrect)).replace("{omitted}", String(session.counts.omitted))}</p>}
      {session.reviewAvailable && !review && <button disabled={loadingReview} onClick={() => void showReview()}
        className="app-button app-button-primary mt-3">{t("leetShowKey")}</button>}
      {reviewError && <p role="alert">{t(reviewError)}</p>}
    </section>}
    <nav className="leet-question-controls mt-4" aria-label={t("leetQuestions")}>
      {copy.items.map((question, i) => <button key={question.id} aria-current={itemIndex === i ? "step" : undefined}
        aria-label={`${t("leetQuestion")} ${question.number} · ${t(answers[question.id] ? "leetAnswered" : "leetUnanswered")}`}
        onClick={() => go(i)} className="app-button app-button-secondary">{question.number}{answers[question.id] ? " ✓" : ""}</button>)}
    </nav>
    {usePanes && <div className="leet-pane-switch" role="group" aria-label={t("leetPanes")}>
      <button onClick={() => selectPane("reading")} aria-pressed={pane === "reading"} className="app-button app-button-secondary">{t("leetReading")}</button>
      <button onClick={() => selectPane("question")} aria-pressed={pane === "question"} className="app-button app-button-secondary">{t("leetQuestion")}</button>
    </div>}
    <div className={`leet-layout ${usePanes ? "leet-split" : ""} mt-3`}>
      {usePanes && <section ref={reader} className="leet-card leet-reading" data-leet-reading data-active={pane === "reading"} aria-label={t("leetReading")}>{source}</section>}
      <section className="leet-card leet-question" data-active={!usePanes || pane === "question"} aria-labelledby="leet-question-title">
        <h2 className="app-section-title" id="leet-question-title" tabIndex={-1} ref={questionTitle}>{t("leetQuestion")} {item.number}</h2>
        <div lang={copy.language}>
          {!usePanes && !stemFirst && source}
          <fieldset disabled={!open} className="leet-choices" key={item.id}>
            <legend>{item.stem}</legend>
            {stemFirst && source}
            {item.display.map(block => <Display key={block.id} block={block} />)}
            {!!item.statements.length && <ul className="leet-statements">{item.statements.map(statement =>
              <li key={statement.label}><b>{statement.label}</b> {statement.text}</li>)}</ul>}
            {item.choices.map(choice => <label key={choice.index} className="leet-choice" data-key={solution?.index === choice.index}>
              <input type="radio" name={item.id} checked={answers[item.id] === choice.index} onChange={() => edit(choice.index)} />
              <span><b className="mr-2">{choice.label}</b>{choice.text}</span>
            </label>)}
          </fieldset>
        </div>
        {open && answers[item.id] !== undefined && <button className="app-button app-button-secondary mt-3" onClick={() => edit(null)}>{t("leetClear")}</button>}
        {solution && <section className="leet-key mt-4" aria-label={t("leetKey")}>
          <h3 className="app-section-title">{t("leetKey")} · {item.choices[solution.index - 1].label}</h3>
          <div lang={copy.language}>
            <p className="leet-prose">{solution.reason}</p>
            <ul>{solution.evidence.map(({ ref, quote }, i) => <li key={`${ref}-${i}`}>
              <a href={`#${linkId(ref)}`} onClick={event => { event.preventDefault(); evidence(ref); }}>{quote}</a>
            </li>)}</ul>
            <ul>{solution.choices.map(choice => <li key={choice.index}><b>{item.choices[choice.index - 1].label}</b> {choice.reason}</li>)}</ul>
            {!!solution.judgments.length && <ul>{solution.judgments.map(j => <li key={j.label}><b>{j.label} {j.matches ? "✓" : "✗"}</b> {j.reason}</li>)}</ul>}
          </div>
        </section>}
      </section>
    </div>
    {!session.submitted && <section className="leet-card mt-4">
      <p className="app-meta">{t("leetOmitted").replace("{count}", String(omitted))}</p>
      {!confirm ? <button className="app-button app-button-primary mt-2" disabled={!open || !!writes.length}
        onClick={() => omitted ? setConfirm(true) : submit()}>{t("leetSubmit")}</button> :
        <div role="group" aria-label={t("leetConfirmOmissions")} className="mt-2">
          <p>{t("leetConfirmOmissions")}</p>
          <div className="action-row mt-2">
            <button className="app-button app-button-primary" disabled={!open || !!writes.length} onClick={submit}>{t("leetSubmitAnyway")}</button>
            <button className="app-button app-button-secondary" onClick={() => setConfirm(false)}>{t("leetKeepWorking")}</button>
          </div>
        </div>}
    </section>}
  </main>;
}
