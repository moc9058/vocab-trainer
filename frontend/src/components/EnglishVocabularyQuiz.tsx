import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ApiError } from "../api/client";
import { getCurrentSession, startQuiz } from "../api/quiz";
import { useAnswerOutbox } from "../hooks/useAnswerOutbox";
import { useI18n } from "../i18n/context";
import type { QuizSession } from "../types";
import { getOutboxState } from "../utils/answerOutbox";
import QuizRecoveryState from "./QuizRecoveryState";
import QuizTaking from "./QuizTaking";

const library = "/english/vocabulary";

export default function EnglishVocabularyQuiz({ warning }: { warning: ReactNode }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const outbox = useAnswerOutbox();
  const [session, setSession] = useState<QuizSession | null>();
  const [recoveryError, setRecoveryError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<"englishQuizEmpty" | "englishRequestFailed">();
  const startInFlight = useRef(false);
  const hasPendingAnswers = outbox.pending > 0;

  useEffect(() => {
    if (session !== undefined || hasPendingAnswers) return;
    const controller = new AbortController();
    getCurrentSession("english", controller.signal).then(current => {
      if (controller.signal.aborted) return;
      const fullyReviewed = current?.status === "completed" && current.reviewState?.status !== "active"
        && (current.reviewedQuestionCount ?? current.questions.length) >= current.questions.length;
      setSession(fullyReviewed ? null : current);
    }).catch(() => {
      if (!controller.signal.aborted) setRecoveryError(true);
    });
    return () => controller.abort();
  }, [session, hasPendingAnswers, attempt]);

  async function begin() {
    if (startInFlight.current || getOutboxState().pending > 0) return;
    startInFlight.current = true;
    setStarting(true);
    setStartError(undefined);
    setSession(null);
    try {
      setSession(await startQuiz({ language: "english" }));
    } catch (error) {
      setStartError(error instanceof ApiError && error.code === "NO_WORDS" ? "englishQuizEmpty" : "englishRequestFailed");
    } finally {
      startInFlight.current = false;
      setStarting(false);
    }
  }

  return <main className="min-h-screen bg-gray-900 text-gray-100">
    <header className="mx-auto flex max-w-2xl flex-wrap items-center gap-4 p-4">
      <Link className="inline-flex min-h-11 items-center rounded-lg border border-gray-600 px-3 hover:bg-gray-700" to={library}>
        ← {t("englishVocabulary")}
      </Link>
      <h1 className="text-xl font-bold">{t("englishVocabularyQuiz")}</h1>
    </header>
    {session ? (
      <QuizTaking key={session.startedAt} session={session} onComplete={() => {}}
        onBrowse={() => navigate(library)} onStartNew={begin} />
    ) : (
      <div className="mx-auto max-w-2xl space-y-4 p-4">
        {warning}
        {session === undefined ? (
          <QuizRecoveryState error={recoveryError} onRetry={() => {
            setRecoveryError(false);
            setAttempt(value => value + 1);
          }} onHome={() => navigate(library)} />
        ) : (
          <>
            <button className="min-h-11 rounded-lg bg-blue-700 px-4 font-semibold enabled:hover:bg-blue-600 disabled:opacity-50"
              disabled={starting || hasPendingAnswers} onClick={begin}>
              {t(starting ? "englishLoading" : "startQuiz")}
            </button>
            {startError && <p role="alert" className="text-amber-200">{t(startError)}</p>}
          </>
        )}
      </div>
    )}
  </main>;
}
