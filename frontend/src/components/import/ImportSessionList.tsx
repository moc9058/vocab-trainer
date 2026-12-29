import { useState } from "react";
import ArticlePdfButton, { type ArticlePdfRequest } from "../../pdf/ArticlePdfButton";
import type { ArticleSelection } from "../../pdf/articleData";
import { useI18n } from "../../i18n/context";
import type { ImportSessionSummary } from "../../types";

interface Props {
  sessions: ImportSessionSummary[];
  pdfRequest?: ArticlePdfRequest;
  loading: boolean;
  onResume: (sessionId: string) => void;
  onDelete: (sessionId: string) => void;
  onNew: () => void;
  onCapture?: () => void;
  /** How many items each article quiz would ask — the pools span EVERY listed article,
   *  not the row they sit under, which is why they live in the header. */
  quizCounts: { a: number; b: number };
  /** Absent when the host didn't wire quiz navigation; the buttons are then hidden. */
  onQuiz?: (category: "A" | "B") => void;
}

/** Landing screen when unfinished imports exist — picking one back up is the
 *  common case, so it leads and "new article" sits beside it. */
export default function ImportSessionList({
  sessions,
  pdfRequest,
  loading,
  onResume,
  onDelete,
  onNew,
  onCapture,
  quizCounts,
  onQuiz,
}: Props) {
  const { t } = useI18n();

  const [selection, setSelection] = useState<ArticleSelection[] | null>(null);
  const [reordered, setReordered] = useState(false);
  const selecting = !!pdfRequest && selection !== null;
  const byId = new Map(sessions.map(session => [session.id, session]));
  const selected = selection?.map(row => byId.get(row.id) ?? row) ?? [];
  const selectedIds = new Set(selected.map(row => row.id));

  function toggle(row: ArticleSelection) {
    setSelection(current => {
      if (!current) return current;
      if (current.some(item => item.id === row.id)) return current.filter(item => item.id !== row.id);
      if (reordered) return [...current, row];
      const ids = new Set([...current.map(item => item.id), row.id]);
      return [...sessions.filter(item => ids.has(item.id)), ...current.filter(item => !byId.has(item.id))];
    });
  }

  function move(index: number, step: -1 | 1) {
    setReordered(true);
    setSelection(current => {
      if (!current) return current;
      const next = [...current];
      [next[index], next[index + step]] = [next[index + step], next[index]];
      return next;
    });
  }

  // Same colours as the destination rail's dots — indigo is the Group A lesson group,
  // amber the Group B study set — so the buttons read as "drill THAT" without a legend.
  function QuizButton({ category, count }: { category: "A" | "B"; count: number }) {
    return (
      <button
        onClick={() => onQuiz?.(category)}
        disabled={count === 0}
        // Both class strings are spelled out because Tailwind scans source text —
        // an interpolated `border-${hue}-600` is never generated.
        className={`flex-1 rounded-lg border px-3 py-2 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
          category === "A"
            ? "border-indigo-600 text-indigo-300 hover:bg-indigo-900/30"
            : "border-amber-600 text-amber-300 hover:bg-amber-900/30"
        }`}
      >
        {category === "A" ? t("importQuizA") : t("importQuizB")}
        <span className="ml-1.5 font-mono text-[11px] opacity-70">{count}</span>
      </button>
    );
  }

  return (
    <div className="h-full overflow-y-auto overflow-x-hidden">
      <div className="mx-auto max-w-3xl px-3 py-4 sm:p-6">
        <header className="mb-5">
          <h2 className="text-base font-bold text-gray-100 sm:text-lg">{t("importTitle")}</h2>
          <p className="mt-1 text-xs text-gray-400 sm:text-sm">{t("importDescription")}</p>
          {!selecting && <button
            onClick={onNew}
            className="app-button app-button-primary mt-3 w-full sm:w-auto"
          >
            ＋ {t("importNewSession")}
          </button>}

          {!selecting && onCapture && <button type="button" onClick={onCapture} className="app-button app-button-secondary mt-3 w-full sm:ml-3 sm:w-auto">{t('captureTitle')}</button>}

          {/* Review, not intake — so it is separated from "new import" by a rule. The pool
              spans every article below, which is why one pair of buttons sits here rather
              than a pair on each row. */}
          {!selecting && onQuiz && (
            <div className="mt-4 border-t border-gray-700/70 pt-3">
              <p className="mb-2 text-[11px] text-gray-500">{t("importQuizHint")}</p>
              <div className="flex gap-2">
                <QuizButton category="A" count={quizCounts.a} />
                <QuizButton category="B" count={quizCounts.b} />
              </div>
            </div>
          )}
          {pdfRequest && (selecting ?
            <div className="mt-3 space-y-3">
              <div className="action-row">
                <span role="status" className="app-meta">{t("pdfSelectionCount").replace("{count}", String(selected.length))}</span>
                <button type="button" className="app-button app-button-secondary"
                  onClick={() => { setSelection(null); setReordered(false); }}>{t("cancel")}</button>
                <ArticlePdfButton collection selected={selected} request={{ ...pdfRequest,
                  remove: id => setSelection(current => current?.filter(row => row.id !== id) ?? null),
                }} />
              </div>
              <ol className="list-decimal space-y-1 ps-6">
                {selected.map((row, index) => <li key={row.id}>
                  <div className="flex items-center gap-2">
                    <span className="min-w-0 flex-1 break-words">{row.title}</span>
                    <button type="button" className="app-button app-button-secondary"
                      aria-label={t("pdfMoveUp").replace("{title}", row.title)}
                      disabled={index === 0} onClick={() => move(index, -1)}>↑</button>
                    <button type="button" className="app-button app-button-secondary"
                      aria-label={t("pdfMoveDown").replace("{title}", row.title)}
                      disabled={index === selected.length - 1} onClick={() => move(index, 1)}>↓</button>
                  </div>
                </li>)}
              </ol>
            </div> : <button type="button" className="app-button app-button-secondary mt-3"
              disabled={!sessions.length} onClick={() => setSelection([])}>{t("pdfSelectArticles")}</button>
          )}
        </header>

        {loading && <p className="text-sm text-gray-500">…</p>}

        {!loading && sessions.length === 0 && (
          <p className="rounded-xl border border-dashed border-gray-700 px-4 py-8 text-center text-sm text-gray-500">
            {t("importNoSessions")}
          </p>
        )}

        <ul className="space-y-2">
          {sessions.map((s) => {
            if (selecting) return <li key={s.id} className="border-b border-[var(--study-divider)]">
              <label className="flex min-h-11 cursor-pointer items-center gap-3 py-3">
                <input type="checkbox" checked={selectedIds.has(s.id)} onChange={() => toggle(s)} />
                <span className="min-w-0 break-words">{s.title}</span>
              </label>
            </li>;
            const pct = s.totalCount > 0 ? (s.registeredCount / s.totalCount) * 100 : 0;
            return (
              <li
                key={s.id}
                className="border-b border-[var(--study-divider)] py-3 sm:py-4"
              >
                {/* Title gets the full width on a phone; the meta and the two
                    actions drop to a second line rather than crushing it. */}
                <button onClick={() => onResume(s.id)} className="block w-full text-left">
                  <p className="break-words text-base font-semibold text-gray-100">{s.title}</p>
                  {s.sourceOrigin?.sourceLabel && <p className="mt-1 text-xs text-indigo-300">{s.sourceOrigin.sourceLabel}</p>}
                  <p className="mt-0.5 text-[11px] text-gray-500">
                    {new Date(s.updatedAt).toLocaleString()}
                    {s.analysisState && <span className="ml-2 text-indigo-300">{t(({ queued: "importJobQueued", running: "importJobRunning", paused: "importJobPaused", failed: "importJobFailed", completed: "importJobCompleted", cancelled: "importJobCancelled" } as const)[s.analysisState])}</span>}
                  </p>
                </button>
                <div className="mt-2 flex items-center gap-3">
                  <span className="shrink-0 font-mono text-xs text-gray-400">
                    {s.registeredCount}/{s.totalCount}
                  </span>
                  <button
                    onClick={() => onResume(s.id)}
                    className="ml-auto shrink-0 rounded-lg border border-indigo-600 px-3 py-1.5 text-xs text-indigo-300 hover:bg-indigo-900/30"
                  >
                    {t("importResume")}
                  </button>
                  <button
                    onClick={() => onDelete(s.id)}
                    className="shrink-0 rounded-lg px-2 py-1.5 text-xs text-gray-600 hover:text-red-400"
                    title={t("importDeleteSession")}
                  >
                    ✕
                  </button>
                </div>
                <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-gray-900">
                  <div
                    className="h-full rounded-full bg-indigo-500 transition-[width]"
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
