import { useState } from "react";
import { useI18n } from "../i18n/context";
import type { TranslationKey } from "../i18n/translations";
import type { ArticleIssue, ArticleIssueKind, ArticleSelection } from "./articleData";
import type { ArticleSheet } from "./model";
import { PdfDialog, usePdfLabels, usePdfTask } from "./PdfDialog";

const issueLabels: Record<ArticleIssueKind, TranslationKey> = {
  incomplete: "pdfArticleIncomplete", source: "pdfArticleSource", range: "pdfArticleRange",
  coverage: "pdfArticleCoverage", reading: "pdfArticleReading", meaning: "pdfArticleMeaning",
  changed: "pdfArticleChanged", unavailable: "pdfArticleUnavailable", network: "pdfArticleNetwork", save: "pdfArticleSave",
};

export interface ArticlePdfRequest {
  prepare: (selected: ArticleSelection[], signal: AbortSignal, report: (value: number) => void) =>
    Promise<{ articles: ArticleSheet["articles"]; issues: ArticleIssue[] }>;
  review?: (issue: ArticleIssue) => void;
  canReview?: (issue: ArticleIssue) => boolean;
  refresh?: () => void;
  remove?: (id: string) => void;
}

export default function ArticlePdfButton({ request, selected, collection = false, disabled = false }: {
  request: ArticlePdfRequest;
  selected: ArticleSelection[];
  collection?: boolean;
  disabled?: boolean;
}) {
  const { t } = useI18n();
  const labels = usePdfLabels();
  const task = usePdfTask();
  const [open, setOpen] = useState(false);
  const [issues, setIssues] = useState<ArticleIssue[]>([]);
  const label = collection ? `${t("pdfDownload")} (${selected.length})` : t("pdfArticle");

  function close() {
    task.cancel();
    setOpen(false);
  }
  function start() {
    const snapshot = structuredClone(selected);
    if (!snapshot.length) return;
    setIssues([]);
    void task.run(async (signal, report) => {
      const result = await request.prepare(snapshot, signal, value => report(value * 0.4));
      signal.throwIfAborted();
      if (result.issues.length) { setIssues(result.issues); return; }
      try {
        const { downloadPdf } = await import("./download");
        const saved = await downloadPdf({ kind: "articles", labels: { ...labels, sentence: t("pdfSentence"), fixed: t("importFixedPartShort"), slot: t("importVariablePart") },
          articles: result.articles }, signal, value => report(0.4 + value * 0.6));
        if (saved && !signal.aborted) close();
      } catch (error) {
        throw new Error(error instanceof Error && error.name === "PdfPrintError"
          ? t("pdfLayoutError").replace("{text}", error.message) : t("pdfFailed"));
      }
    });
  }

  return <>
    <button type="button" className="app-button app-button-secondary" disabled={disabled || !selected.length}
      onClick={() => { setOpen(true); start(); }}>{label}</button>
    {open && <PdfDialog title={label} progress={task.progress} error={task.error} onClose={close}>
      {issues.length > 0 && <ul className="space-y-3" aria-live="polite">
        {issues.map(issue => <li key={issue.id} className="break-words">
          <p className="font-semibold">{issue.title}</p>
          <p className="text-sm text-amber-200">{t(issueLabels[issue.kind])}
            {issue.sentence !== undefined && ` ${t("pdfSentence").replace("{number}", String(issue.sentence))}`}
            {issue.excerpt && ` · ${issue.excerpt}`}
          </p>
          <div className="action-row mt-1">
            {request.review && issue.kind !== "unavailable" && (request.canReview?.(issue) ?? true) && <button type="button" className="app-button app-button-secondary"
              onClick={() => { close(); request.review?.(issue); }}>{t("importReview")}</button>}
            {request.remove && <button type="button" className="app-button app-button-secondary"
              onClick={() => { request.remove?.(issue.id); setIssues(current => current.filter(row => row.id !== issue.id)); }}>{t("pdfRemoveArticle")}</button>}
          </div>
        </li>)}
      </ul>}
      {task.progress === null && <button type="button" className="app-button app-button-primary"
        disabled={!selected.length}
        onClick={() => {
          if (issues.some(issue => issue.kind === "changed") && request.refresh) {
            close();
            request.refresh();
          } else start();
        }}>{t(issues.some(issue => issue.kind === "changed") && request.refresh ? "pdfRefresh" : "retry")}</button>}
    </PdfDialog>}
  </>;
}
