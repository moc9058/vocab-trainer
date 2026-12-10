import EnglishVocabulary from "./EnglishVocabulary";
import EnglishVocabularyQuiz from "./EnglishVocabularyQuiz";
import { Link, Navigate, useLocation, useParams } from "react-router-dom";
import Dashboard from "./Dashboard";
import { useI18n } from "../i18n/context";
import { useAnswerOutbox } from "../hooks/useAnswerOutbox";
import { isEnglishStudyLanguage, useEnglishVocabularyAvailability } from "../utils/studyLanguageAvailability";
import { isNative } from "../platform/native";

function EnglishSyncWarning() {
  const { t } = useI18n();
  const outbox = useAnswerOutbox();
  if (isNative() || (outbox.pending === 0 && outbox.failed === 0)) return null;
  return (
    <div role="status" className="rounded-lg bg-amber-950 p-4 text-sm text-amber-100">
      {outbox.pending > 0 && <>
        <button onClick={outbox.flush} className="min-h-11 underline" title={t("unsyncedAnswersHint")}>
          {t("unsyncedAnswers").replace("{n}", String(outbox.pending))}
        </button>
        <p>{t(outbox.authBlocked ? "syncNeedsLogin" : "unsyncedAnswersHint")}</p>
      </>}
      {outbox.failed > 0 && <button onClick={outbox.acknowledgeFailed} className="block min-h-11 underline">
        {t("unsyncableAnswers").replace("{n}", String(outbox.failed))}
      </button>}
    </div>
  );
}

function PausedLanguagePage() {
  const { t } = useI18n();
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-6 bg-gray-900 p-6 text-center text-gray-100">
      <h1 className="text-2xl font-bold">{t("englishVersionPaused")}</h1>
      <p className="max-w-lg text-gray-400">{t("englishVersionPausedHint")}</p>
      <EnglishSyncWarning />
      <Link to="/" className="rounded-lg border border-gray-600 px-4 py-3 hover:bg-gray-800">← {t("languages")}</Link>
    </main>
  );
}

function EnglishStudyRoute() {
  const ready = useEnglishVocabularyAvailability();
  const { t } = useI18n();
  const { pathname, search } = useLocation();
  const suffix = pathname.split("/").slice(2).join("/").replace(/\/+$/, "");
  const canonical = !suffix || suffix === "browse" ? "/english/vocabulary" : `/english/${suffix}`;
  if (ready === undefined) return <p role="status" className="p-6 text-gray-200">{t("englishLoading")}</p>;
  if (!ready) return <PausedLanguagePage />;
  const quiz = canonical === "/english/quiz";
  if (!quiz && !/^\/english\/vocabulary(?:\/new|\/[A-Za-z0-9_-]+(?:\/edit)?)?$/.test(canonical)) return <PausedLanguagePage />;
  if (pathname !== canonical) return <Navigate replace to={canonical + search} />;
  if (quiz) return <EnglishVocabularyQuiz warning={<EnglishSyncWarning />} />;
  return <EnglishVocabulary warning={<EnglishSyncWarning />} />;
}

export default function StudyLanguageRoute() {
  const { language = "" } = useParams<{ language: string }>();
  return isEnglishStudyLanguage(language) ? <EnglishStudyRoute /> : <Dashboard />;
}
