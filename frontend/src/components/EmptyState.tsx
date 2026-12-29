import { SHOW_LEGACY_GROUP_QUIZZES } from "../utils/quizAvailability";
import { Fragment, useEffect, useState, type ReactNode } from "react";
import { useI18n } from "../i18n/context";
import { useSettings } from "../settings/context";
import { DEFAULT_SETTINGS, urlLanguageToIsoCode } from "../settings/defaults";
import { getCurrentSession } from "../api/quiz";
import { getCurrentGrammarSession } from "../api/grammar";
import { getCurrentCombinedSession } from "../api/combined-quiz";
import type { QuizSession, GrammarQuizSession, CombinedQuizSession } from "../types";
import { hasPendingSessionReview } from "../utils/sessionReview";

interface Props {
  language: string;
  /** Session GETs also reorder and persist the pending tail. Do not let them overtake an
   * answer still draining from the module-level outbox. */
  deferSessionLoad?: boolean;
  onResume: (session: QuizSession) => void;
  onResumeGrammar: (session: GrammarQuizSession) => void;
  onResumeCombined: (session: CombinedQuizSession) => void;
  onCombinedQuiz: () => void;
  onResumeMixed: (session: CombinedQuizSession) => void;
  onMixedQuiz: () => void;
  onStartNew: () => void;
  onBrowse: () => void;
  onGrammarQuiz: () => void;
  onBrowseGrammar: () => void;
  onImport: () => void;
  onAddWord: () => void;
  onAddGrammar: () => void;
  onStartTranslation: () => void;
  onResumeTranslation: () => void;
  hasTranslationHistory: boolean;
  onStartSpeakingWriting: () => void;
  onResumeSpeakingWriting: () => void;
  hasSWSession: boolean;
  onStartExpressionQuiz: () => void;
  onStartExpressionRecall: () => void;
  onBrowseExpressions: () => void;
  onAddExpression: () => void;
}

export default function EmptyState({ language, deferSessionLoad = false, onResume, onResumeGrammar, onResumeCombined, onCombinedQuiz, onResumeMixed, onMixedQuiz, onStartNew, onBrowse,  onGrammarQuiz, onBrowseGrammar, onImport, onAddWord, onAddGrammar, onStartTranslation, onResumeTranslation, hasTranslationHistory, onStartSpeakingWriting, onResumeSpeakingWriting, hasSWSession, onStartExpressionQuiz, onStartExpressionRecall, onBrowseExpressions, onAddExpression }: Props) {
  const { t } = useI18n();
  const { settings } = useSettings();
  const isoCode = urlLanguageToIsoCode(language) ?? language;
  // Grammar used to be hidden for English on the assumption that an English source
  // yields none. The source importer extracts English patterns (tenses, participle
  // clauses, it-clefts) like any other language and registers them into the same
  // `grammar_items`, so the gate only meant the data could be created and browsed but
  // never drilled. Every language now gets the full grammar section; a language with
  // no items yet simply gets a 400 from `/start`, exactly as a fresh language always did.
  // The mixed Group A+B quiz is Chinese-only for now.
  const showMixed = isoCode === "zh";
  const sectionOrder = settings.sectionOrder ?? DEFAULT_SETTINGS.sectionOrder;
  const [vocabSession, setVocabSession] = useState<QuizSession | null>(null);
  const [grammarSession, setGrammarSession] = useState<GrammarQuizSession | null>(null);
  const [combinedSession, setCombinedSession] = useState<CombinedQuizSession | null>(null);
  const [mixedSession, setMixedSession] = useState<CombinedQuizSession | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [wordGrammarTab, setWordGrammarTab] = useState<"word" | "grammar">("word");

  useEffect(() => {
    if (!language) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadFailed(false);
    if (deferSessionLoad) {
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        // `allSettled`, not `all`: these getters now reject on a transport failure instead of
        // swallowing everything into `null`, and one domain being unreachable must not hide
        // the other resume buttons.
        const results = await Promise.allSettled([
          getCurrentSession(language),
          getCurrentGrammarSession(language),
          SHOW_LEGACY_GROUP_QUIZZES ? getCurrentCombinedSession(language) : Promise.resolve(null),
          // The mixed quiz is Chinese-only, so don't spend a request looking for a session
          // that can never exist elsewhere.
          showMixed ? getCurrentCombinedSession(language, "mixed") : Promise.resolve(null),
        ] as const);
        if (!cancelled) {
          const resumable = <T extends QuizSession | GrammarQuizSession | CombinedQuizSession>(
            session: T | null
          ): T | null =>
            session && (
              session.status === "in-progress" ||
              hasPendingSessionReview(session)
            )
              ? session
              : null;
          const [vocab, grammar, combined, mixed] = results;
          if (vocab.status === "fulfilled") setVocabSession(resumable(vocab.value));
          if (grammar.status === "fulfilled") setGrammarSession(resumable(grammar.value));
          if (combined.status === "fulfilled") setCombinedSession(resumable(combined.value));
          if (mixed.status === "fulfilled") setMixedSession(resumable(mixed.value));
          setLoadFailed(results.some(result => result.status === "rejected"));
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [language, showMixed, deferSessionLoad, loadAttempt]);

  const sections = {
    "word-grammar": (
      <section className="study-section study-library">
        <h2 className="app-section-title">{t("sectionWordGrammar")}</h2>
        {loading && <p role="status" className="app-meta">{t("studySessionsLoading")}</p>}
        {loadFailed && <div className="action-row">
          <p role="alert" className="app-meta">{t("studySessionLoadFailed")}</p>
          <button className={secondary} onClick={() => setLoadAttempt(n => n + 1)}>{t("retry")}</button>
        </div>}
        {!loading && (vocabSession || grammarSession || combinedSession || mixedSession) && (
          <div className="study-task-list">
            {mixedSession && <StudyTask title={t("studyMixedQuiz")} onStart={onMixedQuiz}
              resume={() => onResumeMixed(mixedSession)} progress={<SessionProgress session={mixedSession} />} />}
            {combinedSession && <StudyTask title={t("combinedQuiz")} onStart={onCombinedQuiz}
              resume={() => onResumeCombined(combinedSession)} progress={<SessionProgress session={combinedSession} />} />}
            {vocabSession && <StudyTask title={t("startWordQuiz")} onStart={onStartNew}
              resume={() => onResume(vocabSession)} progress={<SessionProgress session={vocabSession} />} />}
            {grammarSession && <StudyTask title={t("grammarQuiz")} onStart={onGrammarQuiz}
              resume={() => onResumeGrammar(grammarSession)} progress={<SessionProgress session={grammarSession} />} />}
          </div>
        )}
        <div className="action-row" role="group" aria-label={t("sectionWordGrammar")}>
          <button onClick={() => setWordGrammarTab("word")} aria-pressed={wordGrammarTab === "word"}
            className="app-button app-tab flex-1">{t("sectionVocabulary")}</button>
          <button onClick={() => setWordGrammarTab("grammar")} aria-pressed={wordGrammarTab === "grammar"}
            className="app-button app-tab flex-1">{t("sectionGrammar")}</button>
        </div>
        <div className="study-task-list">
          {wordGrammarTab === "word" && (loading || !vocabSession) && (
            <StudyTask title={t("startWordQuiz")} onStart={onStartNew} />
          )}
          {wordGrammarTab === "grammar" && (loading || !grammarSession) && (
            <StudyTask title={t("grammarQuiz")} onStart={onGrammarQuiz} />
          )}
          {showMixed && (loading || !mixedSession) && <StudyTask title={t("studyMixedQuiz")} onStart={onMixedQuiz} />}
          {SHOW_LEGACY_GROUP_QUIZZES && (loading || !combinedSession) && (
            <StudyTask title={t("combinedQuiz")} onStart={onCombinedQuiz} />
          )}
        </div>
        <div className="action-row">
          {wordGrammarTab === "word" ? <>
            <button onClick={onBrowse} className={secondary}>{t("browseWords")}</button>
            <button onClick={onAddWord} className={secondary}>{t("smartAddWord")}</button>
          </> : <>
            <button onClick={onBrowseGrammar} className={secondary}>{t("browseGrammar")}</button>
            <button onClick={onAddGrammar} className={secondary}>{t("addGrammar")}</button>
          </>}
          {isoCode !== "zh" && <button onClick={onImport} className={secondary}>{t("importFromSource")}</button>}
        </div>
      </section>
    ),
    "speaking-writing": (
      <section className="study-section">
        <h2 className="app-section-title">{t("sectionSpeakingWriting")}</h2>
        <div className="action-row">
          {hasSWSession && <button className="app-button app-button-primary" onClick={onResumeSpeakingWriting}>{t("resumeSpeakingWriting")}</button>}
          <button className={hasSWSession ? secondary : "app-button app-button-primary"} onClick={onStartSpeakingWriting}>{t("startSpeakingWriting")}</button>
        </div>
        {isoCode !== "zh" && (
          <div className="action-row">
            <button onClick={onStartExpressionRecall} className={secondary}>{t("startExpressionRecallQuiz")}</button>
            <button onClick={onStartExpressionQuiz} className={secondary}>{t("startExpressionQuiz")}</button>
            <button onClick={onBrowseExpressions} className={secondary}>{t("browseExpressions")}</button>
            <button onClick={onAddExpression} className={secondary}>{t("addExpression")}</button>
          </div>
        )}
      </section>
    ),
    translation: (
      <section className="study-section">
        <h2 className="app-section-title">{t("sectionTranslation")}</h2>
        <div className="action-row">
          {hasTranslationHistory && <button className="app-button app-button-primary" onClick={onResumeTranslation}>{t("resumeTranslation")}</button>}
          <button className={hasTranslationHistory ? secondary : "app-button app-button-primary"} onClick={onStartTranslation}>{t("startTranslation")}</button>
        </div>
      </section>
    ),
    "external-sources": isoCode === "zh" && (
      <section className="study-section">
        <h2 className="app-section-title">{t("importTitle")}</h2>
        <div className="action-row">
          <button onClick={onImport} className="app-button app-button-primary">{t("importBrowseSources")}</button>
        </div>
      </section>
    ),
  };

  return (
    <div className="app-page py-6 sm:py-8">
      <h2 className="app-section-title mb-4">{t("studyHomeHeading")}</h2>
      <div className="study-sections">
        {sectionOrder.map(section => Object.hasOwn(sections, section) && (
          <Fragment key={section}>{sections[section as keyof typeof sections]}</Fragment>
        ))}
      </div>
    </div>
  );
}

const secondary = "app-button app-button-secondary";

function StudyTask({ title, onStart, resume, progress }: {
  title: string;
  onStart: () => void;
  resume?: () => void;
  progress?: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <div className="study-task">
      <div>
        <h3 className="font-semibold">{title}</h3>
        {resume && progress}
      </div>
      <div className="action-row">
        <button className="app-button app-button-primary" onClick={resume ?? onStart}
          aria-label={`${t(resume ? "studyResume" : "studyStart")} · ${title}`}>
          {t(resume ? "studyResume" : "studyStart")}
        </button>
        {resume && (
          <button className={secondary} onClick={onStart} aria-label={`${t("startNewQuiz")} · ${title}`}>
            {t("startNewQuiz")}
          </button>
        )}
      </div>
    </div>
  );
}

function SessionProgress({ session }: { session: QuizSession | GrammarQuizSession | CombinedQuizSession }) {
  const { t } = useI18n();
  const review = session.reviewState;
  if (review?.status === "active") {
    return <p className="app-meta">{t("resumeSessionReview")} · {review.cursor + 1} / {review.toAnsweredCount - review.fromAnsweredCount}</p>;
  }
  const total = ("initialTotal" in session ? session.initialTotal : "wordIds" in session ? session.wordIds?.length : undefined)
    ?? session.questions.length;
  return <p className="app-meta">{t("iWasCorrect")} · {session.score.correct} / {total}</p>;
}
