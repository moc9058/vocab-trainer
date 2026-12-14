import { useEffect, useState, type ReactNode } from 'react';
import { useI18n } from '../../i18n/context';
import type { ImportAnalysisJobSummary, ImportSession } from '../../types';

const stageKeys = {
  waiting: 'importProgressWaiting',
  generating: 'importProgressGenerating',
  validating: 'importProgressValidating',
  saving: 'importProgressSaving',
} as const;

export default function ImportAnalysisProgress({ job, session, reconnecting, children }: {
  job: ImportAnalysisJobSummary | null;
  session: ImportSession | null;
  reconnecting?: boolean;
  children?: ReactNode;
}) {
  const { t } = useI18n();
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [now, setNow] = useState(Date.now);
  const progress = job?.state === 'running' ? job.progress : undefined;
  const hasDetails = !!(progress || job?.retryAt);
  useEffect(() => {
    if (!detailsOpen || !hasDetails) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [detailsOpen, hasDetails]);

  const chunks = session?.analysisProgress?.chunks ?? [];
  const total = job?.totalCharacters ?? chunks.join('').length;
  const completed = job?.completedCharacters ?? chunks.slice(0, session?.analysisProgress?.nextChunk ?? 0).join('').length;
  const percent = total ? Math.min(100, Math.floor(completed / total * 100)) : 0;
  const seconds = (at: string) => Math.max(0, Math.floor((now - Date.parse(at)) / 1000));
  const stage = job?.pauseRequested ? t('importJobPausing')
    : progress ? t(stageKeys[progress.stage])
    : job?.retryAt ? t('importProgressRetry')
    : t(job?.state === 'running' ? 'importProgressWaiting' : 'importProgressQueued');

  return (
    <section className="app-status-card mb-4" aria-label={t('importProgressTitle')}>
      <div className="action-row justify-between">
        <p className="app-section-title" role="status">
          {reconnecting ? t('importJobReconnecting') : stage}
          {job ? ` · ${Math.min(job.nextBatch + 1, job.totalBatches)} / ${job.totalBatches}` : ''}
        </p>
        {children}
      </div>
      <div className="app-meta mb-2 mt-4 flex flex-wrap justify-between gap-2">
        <span>{t('importProgressSaved')}: {completed.toLocaleString()} / {total.toLocaleString()} {t('importProgressCharacters')}</span>
        <span>{percent}%</span>
      </div>
      <div role="progressbar" aria-label={t('importProgressSaved')} aria-valuemin={0} aria-valuemax={100}
        aria-valuenow={percent} className="h-2 overflow-hidden rounded-full bg-gray-700">
        <div className="h-full bg-[var(--study-accent)] transition-[width] duration-150" style={{ width: `${percent}%` }} />
      </div>
      <p className="app-meta mt-2">{t('importProgressSentences')}: {job?.completedSentences ?? 0}</p>
      {hasDetails && (
        <details className="mt-3 border-t border-[var(--study-divider)]" onToggle={event => setDetailsOpen(event.currentTarget.open)}>
          <summary className="cursor-pointer py-3 text-sm font-semibold">{t('importProgressDetails')}</summary>
          <div className="app-meta flex flex-wrap gap-x-4 gap-y-1">
            <span>{t('importProgressAttempt')}: {progress?.attempt ?? job?.attempt ?? 0} / 3</span>
            {progress && <span>{t('importProgressElapsed')}: {seconds(progress.startedAt)}s</span>}
            {progress?.lastReceivedAt && <span>{t('importProgressLastReceived')}: {seconds(progress.lastReceivedAt)}s</span>}
            {progress && progress.receivedCharacters > 0 && <span>{t('importProgressReceived')}: {progress.receivedCharacters.toLocaleString()} {t('importProgressCharacters')}</span>}
            {job?.retryAt && <span>{t('importProgressRetryIn')}: {Math.max(0, Math.ceil((Date.parse(job.retryAt) - now) / 1000))}s</span>}
          </div>
          <p className="app-meta mt-2">{t('importProgressHint')}</p>
        </details>
      )}
    </section>
  );
}
