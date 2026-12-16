import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useI18n } from "../i18n/context";
import { useSettings } from "../settings/context";
import { useAuth } from "../auth/context";
import { getLeetOptions } from "../api/leet";
import { fetchJson } from "../api/client";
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
  // Language-agnostic admin screens. This page is the only place they belong —
  // everything under /:language is scoped to one study language.
  const [systemView, setSystemView] = useState<null | "metrics" | "models">(null);

  useEffect(() => {
    fetchJson<LanguageInfo[]>("/api/languages/")
      .then((langs) => setLanguages(sortByLanguageOrder(langs, (l) => l.filename.replace(/\.json$/, ""))))
      .catch(() => setLanguages([]))
      .finally(() => setLoading(false));
  }, []);

  function handleSelect(filename: string) {
    if (isStudyLanguageUnavailable(filename)) return;
    const key = filename.replace(/\.json$/, "");
    navigate(`/${key}`);
  }

  if (systemView) {
    return (
      <div className="flex min-h-screen flex-col bg-gray-900">
        <div className="flex items-center gap-3 border-b border-gray-700 px-4 py-3">
          <button
            onClick={() => setSystemView(null)}
            className="app-button app-button-secondary"
          >
            ← {t("back") ?? "Back"}
          </button>
          <span className="text-sm font-medium text-gray-400">{t("sectionSystem") ?? "System"}</span>
        </div>
        {systemView === "metrics" ? <MetricsView /> : <LLMModelsView />}
      </div>
    );
  }

  return (
    <main className="app-page py-6 sm:py-8">
      <header className="mb-6">
        <h1 className="app-heading">{t("appTitle")}</h1>
        <p className="app-meta mt-2">{t("selectStudyCategory")}</p>
      </header>
      {loading && <p role="status" className="app-meta mb-4">{t("studySubjectsLoading")}</p>}
      {!loading && languages.length === 0 && <p className="app-meta mb-4">{t("studyNoLanguages")}</p>}
      <ul className="subject-grid">
        {languages.map(lang => {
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
