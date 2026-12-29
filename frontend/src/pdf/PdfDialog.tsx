import { useEffect, useRef, useState, type ReactNode } from "react";
import AppDialog from "../components/AppDialog";
import { useI18n } from "../i18n/context";
import type { PdfLabels } from "./model";

export function usePdfLabels(count = 0): PdfLabels {
  const { t } = useI18n();
  return {
    word: t("pdfWord"), grammar: t("sectionGrammar"), pinyin: t("pdfPinyin"),
    meaning: t("pdfMeaning"), usage: t("pdfUsage"), vocabulary: t("sectionVocabulary"),
    answerKey: t("pdfAnswerKey"), name: t("pdfName"), date: t("pdfDate"), score: t("pdfScore"),
    count: t("pdfCount").replace("{count}", String(count)),
  };
}

export function usePdfTask() {
  const active = useRef<AbortController>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState("");
  useEffect(() => () => active.current?.abort(), []);

  function cancel() {
    active.current?.abort();
    active.current = null;
    setProgress(null);
    setError("");
  }

  async function run(task: (signal: AbortSignal, report: (value: number) => void) => Promise<void>) {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setError("");
    setProgress(0);
    try {
      await task(controller.signal, value => {
        if (!controller.signal.aborted) setProgress(value);
      });
    } catch (error) {
      if (!controller.signal.aborted) setError(error instanceof Error ? error.message : "");
    } finally {
      if (active.current === controller) {
        active.current = null;
        if (!controller.signal.aborted) setProgress(null);
      }
    }
  }
  return { progress, error, cancel, run };
}

export function PdfDialog({ title, progress, error, onClose, children }: {
  title: string;
  progress: number | null;
  error?: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const { t } = useI18n();
  return <AppDialog label={title} onClose={onClose}>
    <div data-pdf-dialog className="dialog-panel gap-4 overflow-y-auto">
      <h2 className="app-section-title">{title}</h2>
      {children}
      {progress !== null && <div role="status">
        <label>{t("pdfPreparing")} <progress className="w-full" max={1} value={progress} /></label>
      </div>}
      {error && <p role="alert" className="break-words text-sm text-red-300">{error}</p>}
      <button type="button" className="app-button app-button-secondary" onClick={onClose}>{t("cancel")}</button>
    </div>
  </AppDialog>;
}
