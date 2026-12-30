import { chineseArticleLanguage } from "./import/ChineseArticleReader";
import ArticlePdfButton, { type ArticlePdfRequest } from "../pdf/ArticlePdfButton";
import { prepareArticles, type ArticleSelection } from "../pdf/articleData";
import { useCaptureNavigationBlocker } from '../hooks/useCaptureNavigation';
import { useSearchParams } from 'react-router-dom';
import { isNative } from '../platform/native';
import { NativeCapture, pendingCaptureRequest, type CaptureRequest, type LocalCapture, type NativeCapturePlugin } from '../platform/capture';
import { useCaptureInbox } from '../hooks/useCaptureInbox';
import CaptureWorkspace, { type CaptureSelection } from './capture/CaptureWorkspace';
import CaptureImage from './capture/CaptureImage';
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "../i18n/context";
import {
  startImportAnalysisJob,
  getImportSession,
  resumeImportAnalysisJob,
  deleteImportSession,
  listImportSessions,
} from "../api/import";
import { getGrammarSettings } from "../api/grammar";
import ImportInputForm from './import/ImportInputForm';
import ImportAnalysisProgress from "./import/ImportAnalysisProgress";
import ImportDestinationRail from "./import/ImportDestinationRail";
import ImportReview from "./import/ImportReview";
import ImportSessionList from "./import/ImportSessionList";
import { useImportGroups } from "../hooks/useImportGroups";
import { useImportSession } from "../hooks/useImportSession";
import { useImportAnalysisJob } from "../hooks/useImportAnalysisJob";
import { ApiError } from "../api/client";
import { deriveArticleQuizPools, poolSize } from "../utils/importQuizPool";
import type { ImportQuizPool, ImportSession, ImportSessionSummary } from "../types";
import type { useWordQueue } from "../hooks/useWordQueue";
import type { useGrammarQueue } from "../hooks/useGrammarQueue";

interface Props {
  /** Optional acquisition adapter for embedded hosts and integration tests. */
  captureSource?: NativeCapturePlugin;
  /** Backend full-name language (e.g. "chinese") — the language the article is in. */
  language: string;
  onQueue: ReturnType<typeof useWordQueue>["enqueue"];
  onGrammarQueue: ReturnType<typeof useGrammarQueue>["enqueue"];
  /** Start an article quiz over every saved article. Optional so this view still renders
   *  in a host that has no quiz routes. */
  onArticleQuiz?: (category: "A" | "B", pool: ImportQuizPool) => void;
}

type Phase = "sessions" | "input" | "analyzing" | "review" | "capture";

/** Stable identity so the pool memo doesn't re-run on every render before the fetch lands. */
const EMPTY_POOL: ImportQuizPool = { wordIds: [], grammarIds: [] };

/** Phase router for the article importer; all session state lives in `useImportSession`. */
export default function ImportView({ language, onQueue, onGrammarQueue, onArticleQuiz, captureSource }: Props) {
  const source = captureSource ?? NativeCapture;
  const captureEnabled = isNative() || !!captureSource;
  const { t, language: uiLanguage } = useI18n();
  const [searchParams, setSearchParams] = useSearchParams();
  const captureId = searchParams.get('capture') ?? undefined;
  const launchId = searchParams.get('readingInput') ?? undefined;
  const { captures, launches, loaded: inboxLoaded, error: inboxError, refresh: refreshCaptures } = useCaptureInbox(source, captureEnabled);
  const [captureImage, setCaptureImage] = useState<LocalCapture | null>(null);
  const [openSentence, setOpenSentence] = useState<{ index: number; sequence: number }>();
  const launchRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    const key = captureId ?? launchId;
    if (captureEnabled && key && launchRef.current !== key) { launchRef.current = key; setPhase('capture'); }
  }, [captureId, launchId, captureEnabled]);
  const [phase, setPhase] = useState<Phase>("sessions");
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [descriptionLanguage, setDescriptionLanguage] = useState("ja");

  const [sessions, setSessions] = useState<ImportSessionSummary[]>([]);
  const [listLoading, setListLoading] = useState(true);
  const [listLoadFailed, setListLoadFailed] = useState(false);
  const [deleting, setDeleting] = useState(false);
  // Rides along with the session list — see `api/import.ts:listImportSessions`.
  const [quizPool, setQuizPool] = useState<ImportQuizPool>(EMPTY_POOL);

  // Destination for a session that does not exist yet; carried into `create`.
  const [draftDestination, setDraftDestination] = useState<{
    wordGroupId?: string;
    grammarGroupId?: string;
    groupBNames: string[];
  }>({ groupBNames: [] });

  const abortRef = useRef<AbortController | null>(null);
  const captureResuming = useRef(false);

  // One read of the group collections for the whole screen — the destination
  // selects and the membership chips are two views of the same documents.
  const groups = useImportGroups(language);

  const {
    session,
    compareSaved, resolveSaved,
    prepareAnalysis,
    snapshotSaved,
    acceptAnalysisSession,
    saveStatus,
    saveError,
    membershipOverlay,
    create,
    load,
    close,
    patch,
    setItems,
    patchItem,
    registerItem,
    retrySave,
  } = useImportSession({
    language,
    onQueue,
    onGrammarQueue,
    descriptionLanguage,
    onMembershipChanged: groups.reload,
  });

  useCaptureNavigationBlocker(deleting || phase === 'analyzing' || (phase === 'input' && !!text) || saveStatus === 'saving' || saveStatus === 'error' || !!session?.items.some(item => item.status === 'queued'));
  const monitor = useImportAnalysisJob(language, acceptAnalysisSession, job => {
    setError(job.state === "failed" ? t(job.error?.code === "IMPORT_STORAGE_LIMIT" ? "importAnalysisTooLarge"
      : job.error?.code === "IMPORT_CONFIG_ERROR" ? "importJobConfigError"
      : (job.error?.code === "IMPORT_OUTPUT_LIMIT" && !job.error.retryable) || job.error?.code === "IMPORT_INVALID_OUTPUT" ? "importJobOutputError" : "importAnalysisRetryHint") : null);
    setPhase("review");
    setOpenSentence({ index: 0, sequence: Date.now() });
  });

  const refreshSessions = useCallback(async () => {
    setListLoading(true);
    setListLoadFailed(false);
    try {
      const { sessions: rows, pool } = await listImportSessions(language);
      setSessions(rows);
      setQuizPool(pool);
    } catch {
      setListLoadFailed(true);
      setQuizPool(EMPTY_POOL);
    } finally {
      setListLoading(false);
    }
  }, [language]);

  // The group documents are already loaded for the destination rail, so splitting the
  // article union into its Group A and Group B halves costs no extra request.
  const articlePools = useMemo(
    () => deriveArticleQuizPools(quizPool, groups.wordGroups, groups.grammarGroups),
    [quizPool, groups.wordGroups, groups.grammarGroups]
  );

  useEffect(() => {
    refreshSessions();
  }, [refreshSessions]);

  useEffect(() => {
    getGrammarSettings()
      .then((s) => { if (s?.defaultDefinitionLanguage) setDescriptionLanguage(s.defaultDefinitionLanguage); })
      .catch(() => {});
  }, []);

  // Cancel an in-flight analysis if the view unmounts.
  useEffect(() => () => abortRef.current?.abort(), []);

  async function handleAnalyze(existing?: ImportSession, selection?: CaptureSelection) {
    const inputText = selection?.text ?? text;
    if (abortRef.current || (!existing && !inputText.trim())) return;
    if (selection) {
      setDescriptionLanguage(selection.draft.descriptionLanguage);
      launchRef.current = selection.capture.id;
      setSearchParams({ capture: selection.capture.id }, { replace: true });
    }
    const controller = new AbortController(); abortRef.current = controller;
    monitor.stop(); setError(null); setPhase("analyzing");
    let current = existing;
    const key = crypto.randomUUID();
    try {
      if (existing) current = await prepareAnalysis() ?? existing;
      else if (selection) {
        const capture = await source.load({ id: selection.capture.id });
        const prior = capture.operations[selection.blockId];
        const input: CaptureRequest = prior ? pendingCaptureRequest(prior) : {
          title: inputText.slice(0, 40), text: inputText, paragraphs: [], items: [], analyzeAsJob: true,
          ingestionId: crypto.randomUUID(), sourceOrigin: selection.origin,
          wordGroupId: selection.draft.wordGroupId, grammarGroupId: selection.draft.grammarGroupId, groupBNames: selection.draft.groupBNames, focusedSentenceIndex: 0, status: 'in-progress',
        };
        const request = JSON.stringify(input);
        if (!prior) await source.recordOperation({ id: capture.id, blockId: selection.blockId, request });
        current = await create(input, controller.signal);
        await source.recordOperation({ id: capture.id, blockId: selection.blockId, request, sessionId: current.id });
        setCaptureImage(capture.inputKind === 'image' ? { ...capture, blocks: capture.blocks?.filter(b => selection.blockIds.includes(b.id)) } : null);
      } else current = await create({
        title: text.trim().slice(0, 40), text: language === "chinese" ? text : text.trim(), paragraphs: [], items: [], analyzeAsJob: true,
        ...draftDestination, focusedSentenceIndex: 0, status: "in-progress",
      }, controller.signal);
      if (controller.signal.aborted) return;
      if (current.analysisJobRef) await resumeImportAnalysisJob(language, current.id, key, controller.signal);
      else await startImportAnalysisJob(language, current.id, key, current.analysisRevision ?? 0, controller.signal);
      if (!controller.signal.aborted) monitor.watch(current.id, { key, revision: current.analysisRevision ?? 0 });
    } catch (err) {
      if (controller.signal.aborted) return;
      if (current && !(err instanceof ApiError)) {
        // Lost acceptance response: query the SAME durable job; never create a replacement.
        monitor.watch(current.id, { key, revision: current.analysisRevision ?? 0 });
      } else {
        setError(selection ? t(err instanceof ApiError && err.status === 409 ? 'captureConflict' : err instanceof ApiError && err.status === 410 ? 'captureSourceDeleted' : 'captureAnalysisError') : err instanceof Error ? err.message : String(err));
        setPhase(current ? "review" : selection ? "capture" : "input");
      }
    } finally { if (abortRef.current === controller) abortRef.current = null; }
  }

  async function handleResume(sessionId: string) {
    monitor.stop(); setError(null);
    try {
      const loaded = await load(sessionId);
      if (loaded.analysisJobRef) {
        setPhase("analyzing"); monitor.watch(sessionId);
      } else setPhase("review");
    } catch (err) { setError(err instanceof Error ? err.message : String(err)); }
  }

  const initialSession = useRef(false);
  useEffect(() => {
    const id = searchParams.get('session');
    if (!initialSession.current && id) { initialSession.current = true; void handleResume(id); }
  }, [searchParams]);

  async function handleDelete(sessionIds: string[]) {
    setDeleting(true);
    setError(null);
    const removed = new Set<string>();
    for (const id of sessionIds) {
      try {
        await deleteImportSession(language, id);
        removed.add(id);
      } catch (err) {
        if (err instanceof ApiError && err.status === 404) removed.add(id);
      }
    }
    setSessions(rows => rows.filter(row => !removed.has(row.id)));
    if (removed.size < sessionIds.length) setError(t("importDeleteFailed"));
    await refreshSessions();
    setDeleting(false);
  }

  function exitToList() {
    monitor.stop(); close();
    setText("");
    launchRef.current = undefined; setCaptureImage(null); setSearchParams({}, { replace: true });
    setPhase("sessions");
    refreshSessions();
  }

  async function resumeCapture(capture: LocalCapture, blockId: string) {
    if (captureResuming.current) return;
    captureResuming.current = true;
    setError(null);
    try {
      const operation = capture.operations[blockId];
      if (!operation) return;
      const input = pendingCaptureRequest(operation);
      const saved = operation.sessionId ? await getImportSession(language, operation.sessionId) : await create(input);
      if (!operation.sessionId) await source.recordOperation({ id: capture.id, blockId, request: operation.request, sessionId: saved.id });
      const selected = capture.draft?.blockId === blockId ? capture.draft.selected : blockId.split(':')[0].split('_');
      setCaptureImage(capture.inputKind === 'image' ? { ...capture, blocks: capture.blocks?.filter(b => selected.includes(b.id)) } : null);
      await handleResume(saved.id);
      setOpenSentence({ index: saved.paragraphs[0]?.sentences[0]?.index ?? 0, sequence: Date.now() });
      // Creation may have succeeded immediately before the app was terminated.
      if (!saved.analysisJobRef && saved.analysisProgress && saved.analysisProgress.nextChunk < saved.analysisProgress.chunks.length) {
        await startImportAnalysisJob(language, saved.id, crypto.randomUUID(), saved.analysisRevision ?? 0);
        monitor.watch(saved.id); setPhase('analyzing');
      }
    } catch (err) { setError(t(err instanceof ApiError && err.status === 410 || err instanceof ApiError && err.status === 404 ? 'captureSourceDeleted' : err instanceof ApiError && err.status === 409 ? 'captureConflict' : 'captureAnalysisError')); }
    finally { captureResuming.current = false; }
  }

  if (phase === 'capture' && captureEnabled) return <>
    {error && <p role="alert" className="p-3 text-red-300">{error}</p>}
    {!captureId && <div className="mx-auto max-w-4xl space-y-2 px-3 pt-4">{inboxError && <p role="alert">{t('captureLoadError')}</p>}{captures.map(c => <button type="button" key={c.id} onClick={() => setSearchParams({ capture: c.id }, { replace: true })} className="mr-2 min-h-11 rounded-lg border border-gray-700 px-3 text-sm text-indigo-200">{new Date(c.receivedAt).toLocaleString()}</button>)}</div>}
    {launchId && !launches.some(l => l.id === launchId) ? <div className="space-y-3 p-3"><p role="status">{t(inboxError || inboxLoaded ? 'captureLoadError' : 'captureWorking')}</p><button type="button" className="min-h-11 rounded border border-gray-600 px-3" onClick={() => { setSearchParams({}, { replace: true }); launchRef.current = undefined; }}>{t('cancel')}</button><button type="button" className="ml-3 min-h-11 underline" onClick={() => void refreshCaptures()}>{t('retry')}</button></div> : <CaptureWorkspace source={source} captureId={captureId} launchId={launchId} sourceUrl={launches.find(l => l.id === launchId)?.sourceUrl}
      onConfirm={selection => handleAnalyze(undefined, selection)} onResume={resumeCapture}
      onClose={() => { launchRef.current = undefined; setPhase('sessions'); setSearchParams({}, { replace: true }); void refreshCaptures(); }}
      renderTextOptions={language === "chinese" ? undefined : (draft, update) => <ImportDestinationRail language={language} allWordGroups={groups.wordGroups} allGrammarGroups={groups.grammarGroups}
        wordGroupId={draft.wordGroupId} grammarGroupId={draft.grammarGroupId} groupBNames={draft.groupBNames} onChange={update} />}
      renderOptions={language === "chinese" ? undefined : (draft, update) => <>
        <p className="text-sm text-gray-300">{t('captureExplanationLanguage')}: 日本語</p>
        <ImportDestinationRail language={language} allWordGroups={groups.wordGroups} allGrammarGroups={groups.grammarGroups}
          wordGroupId={draft.wordGroupId} grammarGroupId={draft.grammarGroupId} groupBNames={draft.groupBNames} onChange={update} />
      </>} />}

  </>;

  function articlePdfRequest(openArticle: boolean): ArticlePdfRequest | undefined {
    if (language !== "chinese") return undefined;
    return {
      async prepare(selected, signal, report) {
        let input = selected;
        if (openArticle) {
          const article = selected[0];
          try {
            const saved = await snapshotSaved(article.id);
            signal.throwIfAborted();
            if (!saved) return { articles: [], issues: [{ ...article, kind: "changed" }] };
            input = [{ ...article, ...saved }];
          } catch {
            signal.throwIfAborted();
            return { articles: [], issues: [{ ...article, kind: "save" }] };
          }
        }
        return prepareArticles(input, id => getImportSession(language, id, signal), signal, report,
          error => error instanceof ApiError && [401, 403, 404, 410].includes(error.status) ? "unavailable" : "network", chineseArticleLanguage(uiLanguage));
      },
      ...(!openArticle && {
        refresh: refreshSessions,
        review: ({ id }) => { setCaptureImage(null); void handleResume(id); },
      }),
    };
  }

  // ===== REVIEW =====
  if (phase === "review" && session) {
    const request = articlePdfRequest(true);
    const selection: ArticleSelection = { id: session.id, title: session.title, updatedAt: session.updatedAt };
    return (
      <ImportReview
        session={session}
        renderPdfAction={request && (editSentence => <ArticlePdfButton key={session.id} selected={[selection]} request={{
          ...request,
          canReview: issue => issue.sentence !== undefined,
          review: issue => { if (issue.sentence !== undefined) editSentence(issue.sentence - 1); },
        }} />)}
        openSentence={captureImage ? openSentence : undefined}
        sourceView={captureImage ? <div className="space-y-3"><CaptureImage capture={captureImage} onChoose={id => {
          if (captureImage.operations[id]?.sessionId === session.id || !captureImage.operations[id]) setOpenSentence({ index: session.paragraphs[0]?.sentences[0]?.index ?? 0, sequence: Date.now() });
          else void resumeCapture(captureImage, id);
        }} /><button type="button" className="min-h-11 rounded-lg border border-indigo-700 px-4 text-indigo-200" onClick={() => { setPhase('capture'); void refreshCaptures(); }}>{t('captureOtherText')}</button>{language !== "chinese" && <ol className="space-y-2">{session.paragraphs.flatMap(p => p.sentences).map(sentence => <li key={sentence.index}><button type="button" onClick={() => setOpenSentence({ index: sentence.index, sequence: Date.now() })} className="min-h-11 w-full whitespace-pre-wrap break-words rounded-lg border border-gray-700 p-3 text-left text-gray-200">{sentence.index + 1}. {sentence.text} ↗</button></li>)}</ol>}</div> : undefined}
        allWordGroups={groups.wordGroups}
        allGrammarGroups={groups.grammarGroups}
        membershipOverlay={membershipOverlay}
        saveStatus={saveStatus}
        saveError={saveError}
        onRetrySave={retrySave}
        onCompareSaved={compareSaved} onResolveSaved={resolveSaved}
        onPrepareRevision={prepareAnalysis}
        onAcceptRevision={acceptAnalysisSession}
        onPatch={patch}
        onSetItems={setItems}
        onPatchItem={patchItem}
        onRegister={registerItem}
        onExit={exitToList}
        analysisError={error}
        onContinueAnalysis={(error === t("importAnalysisTooLarge") || monitor.job?.error?.retryable === false) ? undefined : () => void handleAnalyze(session)}
      />
    );
  }

  // ===== ANALYZING =====
  if (phase === "analyzing") {
    const progress = session?.analysisProgress;
    const job = monitor.job;
    const completed = session?.paragraphs.flatMap(p => p.sentences) ?? [];
    return (
      <div className="h-full overflow-y-auto overflow-x-hidden">
        <div className="mx-auto max-w-3xl px-3 py-4 sm:p-6">
          <div className="action-row mb-4 justify-between">
            <h2 className="app-section-title">{t("importAnalyzing")}</h2>
            <button
              onClick={() => { abortRef.current?.abort(); abortRef.current = null; monitor.stop(); close(); setPhase("sessions"); refreshSessions(); }}
              className="app-button app-button-secondary"
            >
              {t("importBackToSessions")}
            </button>
          </div>
          <p className="mb-4 text-sm text-gray-400">{t("importJobBackgroundHint")}</p>
          {monitor.error && <p role="alert" className="mb-3 text-sm text-red-300">{monitor.error}</p>}
          <ImportAnalysisProgress job={job} session={session} reconnecting={monitor.reconnecting}>
            {job && <button type="button" disabled={job.pauseRequested} onClick={() => void monitor.pause()}
              className="app-button app-button-secondary">{job.pauseRequested ? t("importJobPausing") : t("importJobPause")}</button>}
          </ImportAnalysisProgress>
          {progress && <p className="mb-4 line-clamp-3 whitespace-pre-wrap text-sm text-gray-500">{progress.chunks[job?.nextBatch ?? progress.nextChunk]}</p>}
          <ol className="space-y-2">
            {completed.map((s, i) => (
              <li key={i} className="flex gap-2 text-sm leading-relaxed text-gray-300 sm:gap-3">
                <span className="mt-0.5 w-5 shrink-0 text-right font-mono text-xs text-gray-400 sm:w-6">
                  {i + 1}
                </span>
                <span className="min-w-0 break-words">{s.text}</span>
              </li>
            ))}
          </ol>
        </div>
      </div>
    );
  }

  // ===== INPUT =====
  if (phase === "input") {
    return (
      <ImportInputForm chinese={language === "chinese"} text={text} onTextChange={setText} onCancel={() => setPhase('sessions')}
        onSubmit={() => void handleAnalyze()} error={error}
        options={language !== "chinese" && <ImportDestinationRail language={language} allWordGroups={groups.wordGroups} allGrammarGroups={groups.grammarGroups}
          wordGroupId={draftDestination.wordGroupId} grammarGroupId={draftDestination.grammarGroupId} groupBNames={draftDestination.groupBNames}
          onChange={p => setDraftDestination(prev => ({ ...prev, ...p }))} autoSelectLatest />} />
    );
  }

  // ===== SESSION LIST =====
  return (
    <>
      {error && (
        <p role="alert" className="mx-auto mt-4 max-w-3xl rounded-lg border border-red-700 bg-red-950/40 px-3 py-2 text-sm text-red-300">
          {error}
        </p>
      )}
      <ImportSessionList
        sessions={sessions}
        pdfRequest={articlePdfRequest(false)}
        selectable={language === "chinese"}
        loading={listLoading}
        deleting={deleting}
        onLoadRetry={listLoadFailed ? refreshSessions : undefined}
        onResume={id => { setCaptureImage(null); void handleResume(id); }}
        onDelete={ids => void handleDelete(ids)}
        onNew={() => { launchRef.current = undefined; setCaptureImage(null); setText(''); setError(null); setPhase("input"); }}
        onCapture={captureEnabled && language === 'chinese' ? () => { setError(null); setPhase('capture'); void refreshCaptures(); } : undefined}
        quizCounts={{ a: poolSize(articlePools.a), b: poolSize(articlePools.b) }}
        onQuiz={
          onArticleQuiz &&
          ((category) => onArticleQuiz(category, category === "A" ? articlePools.a : articlePools.b))
        }
      />
    </>
  );
}
