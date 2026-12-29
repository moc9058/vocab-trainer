import { useEffect, useRef, useState } from "react";
import type { GrammarQuizQuestion, QuizQuestion } from "../types";
import type { QuizPrefetchResult } from "../hooks/useQuizPrefetch";
import { useI18n } from "../i18n/context";
import { useSettings } from "../settings/context";
import { PdfDialog, usePdfLabels, usePdfTask } from "./PdfDialog";
import { buildQuizQuestions, freezeQuiz, type QuizSlot } from "./quizData";

interface Props {
  language: string;
  title: string;
  questions: readonly (QuizQuestion | GrammarQuizQuestion)[];
  prefetch: QuizPrefetchResult;
  disabled: boolean;
}

export default function QuizPdfButton(props: Props) {
  if (props.language !== "chinese") return null;
  return <ChineseQuizPdfButton {...props} />;
}

function ChineseQuizPdfButton({ language, questions, title, prefetch, disabled }: Props) {
  const { t } = useI18n();
  const { settings } = useSettings();
  const [open, setOpen] = useState(false);
  const [remaining, setRemaining] = useState(false);
  const [includeKey, setIncludeKey] = useState(true);
  const [fallback, setFallback] = useState<{ slots: QuizSlot[]; numbers: number[] }>();
  const task = usePdfTask();
  const pending = questions.filter(q => q.userCorrect === undefined).length;
  const canChooseRemaining = pending > 0 && pending < questions.length;
  const remainingOnly = canChooseRemaining && remaining;
  const labels = usePdfLabels();
  const waiting = useRef<(() => void) | null>(null);
  const latest = useRef(prefetch);
  useEffect(() => {
    latest.current = prefetch;
    waiting.current?.();
  }, [prefetch]);

  function close() {
    task.cancel();
    setOpen(false);
  }

  function waitForAnswers(slots: QuizSlot[], signal: AbortSignal) {
    return new Promise<QuizPrefetchResult>((resolve, reject) => {
      let retried = false;
      function done() {
        waiting.current = null;
        signal.removeEventListener("abort", abort);
      }
      function abort() { done(); reject(signal.reason); }
      function check() {
        const cache = latest.current;
        const complete = slots.every(slot => slot.kind === "word"
          ? cache.words.has(slot.id) || cache.missingWords.has(slot.id)
          : cache.grammar.has(slot.id) || cache.missingGrammar.has(slot.id));
        if (complete) { done(); resolve(cache); return; }
        if (!cache.error) return;
        if (!retried) { retried = true; cache.retry(); return; }
        done();
        reject(new Error(t("pdfQuizNetwork")));
      }
      waiting.current = check;
      signal.addEventListener("abort", abort, { once: true });
      check();
    });
  }

  function exportQuiz(slots: QuizSlot[], key: boolean) {
    if (disabled) return;
    void task.run(async (signal, progress) => {
      const cache = key ? await waitForAnswers(slots, signal) : latest.current;
      signal.throwIfAborted();
      const { questions: printed, unavailable } = buildQuizQuestions(slots, key, settings.printDefinitionLanguage, cache.words, cache.grammar);
      if (unavailable.length) {
        setFallback({ slots, numbers: unavailable });
        return;
      }
      try {
        const { downloadPdf } = await import("./download");
        const count = t("pdfCount").replace("{count}", String(printed.length));
        const saved = await downloadPdf({ kind: "quiz", title, questions: printed, labels: { ...labels, count } }, signal, progress);
        if (saved && !signal.aborted) close();
      } catch (error) {
        throw new Error(error instanceof Error && error.name === "PdfPrintError"
          ? t("pdfLayoutError").replace("{text}", error.message) : t("pdfFailed"));
      }
    });
  }

  return <>
    <button type="button" data-pdf-trigger className="app-button app-button-secondary" disabled={disabled || !questions.length}
      onClick={() => { task.cancel(); setRemaining(false); setIncludeKey(true); setFallback(undefined); setOpen(true); }}>{t("pdfQuiz")}</button>
    {open && <PdfDialog title={t("pdfQuiz")} progress={task.progress} error={task.error} onClose={close}>
      {fallback ? <p role="alert" className="break-words text-sm text-amber-200">
        {t("pdfQuizUnavailable").replace("{numbers}", fallback.numbers.join(", "))}
      </p> : <fieldset className="space-y-2" disabled={disabled || task.progress !== null}>
        <label className="flex min-h-11 items-center gap-3">
          <input type="radio" name="pdf-scope" checked={!remainingOnly} onChange={() => setRemaining(false)} />
          {t("pdfFull")} ({questions.length})
        </label>
        {canChooseRemaining && <label className="flex min-h-11 items-center gap-3">
          <input type="radio" name="pdf-scope" checked={remainingOnly} onChange={() => setRemaining(true)} />
          {t("pdfRemaining")} ({pending})
        </label>}
        <label className="flex min-h-11 items-center gap-3">
          <input type="checkbox" checked={includeKey} onChange={event => setIncludeKey(event.target.checked)} />
          {t("pdfIncludeKey")}
        </label>
      </fieldset>}
      <p className="app-meta">{t("pdfQuizHint")}</p>
      <button type="button" className="app-button app-button-primary" disabled={disabled || task.progress !== null}
        onClick={() => exportQuiz(fallback?.slots ?? freezeQuiz(language, questions, remainingOnly), !fallback && includeKey)}>
        {t(fallback ? "pdfQuestionsOnly" : "pdfDownload")}
      </button>
    </PdfDialog>}
  </>;
}
