import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useI18n } from "../i18n/context";
import { useSettings } from "../settings/context";
import { useAuth } from "../auth/context";
import { getLeetOptions } from "../api/leet";
import { fetchJson } from "../api/client";
import StudyHeader, { StudyHeaderControls } from "./StudyHeader";
import MetricsView from "./MetricsView";
import LLMModelsView from "./LLMModelsView";
import { isEnglishStudyLanguage, useEnglishVocabularyAvailability } from "../utils/studyLanguageAvailability";

interface LanguageInfo {
  filename: string;
  language: string;
  wordCount: number;
}

export default function LanguageSelectPage() {
  const { t } = useI18n();
  const englishReady = useEnglishVocabularyAvailability();
  const isStudyLanguageUnavailable = (language: string) => isEnglishStudyLanguage(language) && !englishReady;
  const { sortByLanguageOrder } = useSettings();
  const { user, authEnabled, logout } = useAuth();
  const navigate = useNavigate();
  const [languages, setLanguages] = useState<LanguageInfo[]>([]);
  const [leetVisible, setLeetVisible] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    getLeetOptions(controller.signal).then(result => setLeetVisible(result.enabled)).catch(() => {});
    return () => controller.abort();
  }, []);
  const [loading, setLoading] = useState(true);
  const [languageError, setLanguageError] = useState(false);
  const [languageAttempt, setLanguageAttempt] = useState(0);
  // Language-agnostic admin screens. This page is the only place they belong —
  // everything under /:language is scoped to one study language.
  const [systemView, setSystemView] = useState<null | "metrics" | "models">(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setLanguageError(false);
    fetchJson<LanguageInfo[]>("/api/languages/", controller.signal)
      .then(setLanguages)
      .catch(() => { if (!controller.signal.aborted) setLanguageError(true); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [languageAttempt]);

  function handleSelect(filename: string) {
    if (isStudyLanguageUnavailable(filename)) return;
    const key = filename.replace(/\.json$/, "");
    navigate(`/${key}`);
  }

  if (systemView) {
    return (
      <div className="flex min-h-screen flex-col bg-gray-900">
        <div className="app-page">
          <StudyHeader title={t("sectionSystem")} back={{ label: t("appTitle"), onClick: () => setSystemView(null) }}
            controls={<StudyHeaderControls />} />
        </div>
        {systemView === "metrics" ? <MetricsView /> : <LLMModelsView />}
      </div>
    );
  }

  return (
    <main className="app-page py-6 sm:py-8">
      <StudyHeader title={t("appTitle")} controls={<StudyHeaderControls />} />
      <section className="subject-section" aria-label={t("languages")}>
        <h2 className="app-section-title">{t("languages")}</h2>
        {loading && <p role="status" className="app-meta">{t("studySubjectsLoading")}</p>}
        {languageError && <div className="action-row">
          <p role="alert" className="app-meta">{t("studyLanguageLoadFailed")}</p>
          <button className="app-button app-button-secondary" onClick={() => setLanguageAttempt(n => n + 1)}>{t("retry")}</button>
        </div>}
        {!loading && !languageError && languages.length === 0 && <p className="app-meta">{t("studyNoLanguages")}</p>}
        <ul className="subject-grid">
          {sortByLanguageOrder(languages, lang => lang.filename.replace(/\.json$/, "")).map(lang => {
            const paused = isStudyLanguageUnavailable(lang.filename);
            return (
              <li key={lang.filename}>
                <button disabled={paused} onClick={() => handleSelect(lang.filename)} className="subject-choice">
                  <span className="subject-label">
                    <span className="app-section-title">{lang.language}</span>
                    <span className="app-meta">{lang.wordCount.toLocaleString()} {t("words")}</span>
                    {paused && <span className={englishReady === undefined ? "app-meta" : "text-sm text-amber-200"}>
                      {t(englishReady === undefined ? "englishLoading" : "studyLanguagePaused")}
                    </span>}
                  </span>
                  {!paused && <span aria-hidden="true" className="subject-arrow">→</span>}
                </button>
              </li>
            );
          })}
        </ul>
      </section>
      <section className="subject-section" aria-label={t("studyPracticeSubjects")}>
        <h2 className="app-section-title">{t("studyPracticeSubjects")}</h2>
        <ul className="subject-grid">
          <li>
            <button onClick={() => navigate("/math")} className="subject-choice">
              <span className="subject-label">
                <span className="app-section-title">{t("mathTitle")}</span>
                <span className="app-meta">{t("mathCardHint")}</span>
              </span>
              <span aria-hidden="true" className="subject-arrow">→</span>
            </button>
          </li>
          {leetVisible && <li>
            <button onClick={() => navigate("/leet")} className="subject-choice">
              <span className="subject-label">
                <span className="app-section-title">LEET</span>
                <span className="app-meta">{t("leetCard")}</span>
              </span>
              <span aria-hidden="true" className="subject-arrow">→</span>
            </button>
          </li>}
        </ul>
      </section>
      <section className="mt-8 border-t border-[var(--study-divider)] pt-4">
        <h2 className="app-section-title mb-3">{t("sectionSystem")}</h2>
        <div className="action-row">
          <button onClick={() => setSystemView("metrics")} className="app-button app-button-secondary">{t("viewMetrics")}</button>
          <button onClick={() => setSystemView("models")} className="app-button app-button-secondary">{t("viewLLMModels")}</button>
          <button onClick={() => navigate("/extension/connections")} className="app-button app-button-secondary">{t("safariConnections")}</button>
        </div>
        {authEnabled && (
          <div className="action-row mt-4">
            <p className="app-meta [overflow-wrap:anywhere]">{t("signedInAs")} {user?.email}</p>
            <button onClick={logout} className="app-button app-button-secondary">{t("signOut")}</button>
          </div>
        )}
      </section>
    </main>
  );
}
