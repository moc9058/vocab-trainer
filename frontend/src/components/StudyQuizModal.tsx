import AppDialog from "./AppDialog";
import { SHOW_LEGACY_GROUP_QUIZZES } from "../utils/quizAvailability";
import { useState } from "react";
import { useI18n } from "../i18n/context";
import QuizFilterModal, { type QuizFilters } from "./QuizFilterModal";
import GrammarFilterModal from "./GrammarFilterModal";
import CombinedQuizFilterModal, { type CombinedQuizFilters } from "./CombinedQuizFilterModal";

export type StudyQuizTab = "word" | "grammar" | "combined";

interface Props {
  language: string;
  initialTab: StudyQuizTab;
  onClose: () => void;
  onStartWord: (filters: QuizFilters) => void;
  onPrintWord?: (filters: QuizFilters, count: number | null) => void;
  onStartGrammar: (filters: { groupIds: string[]; groupWeights: Record<string, number> }) => void;
  onStartCombined: (filters: CombinedQuizFilters) => void;
}

export default function StudyQuizModal({
  language,
  initialTab,
  onClose,
  onStartWord,
  onPrintWord,
  onStartGrammar,
  onStartCombined,
}: Props) {
  const { t } = useI18n();
  const [tab, setTab] = useState<StudyQuizTab>(initialTab);

  return (
    <AppDialog label={t("startQuiz")} onClose={onClose}>
      <div className="dialog-panel max-w-3xl p-0">
        <nav className="action-row shrink-0 border-b border-gray-700 p-3">
          <button
            aria-pressed={tab === "word"}
            onClick={() => setTab("word")}
            className="app-button app-tab"
          >
            {t("sectionVocabulary")}
          </button>
          <button
            aria-pressed={tab === "grammar"}
            onClick={() => setTab("grammar")}
            className="app-button app-tab"
          >
            {t("sectionGrammar")}
          </button>
          {SHOW_LEGACY_GROUP_QUIZZES && <button
            aria-pressed={tab === "combined"}
            onClick={() => setTab("combined")}
            className="app-button app-tab"
          >
            {t("combinedQuiz")}
          </button>}
        </nav>
        {tab === "word" ? (
          <QuizFilterModal
            language={language}
            onStart={onStartWord}
            onClose={onClose}
            onPrint={onPrintWord}
            showWeights
          />
        ) : tab === "grammar" ? (
          <GrammarFilterModal
            language={language}
            onStart={onStartGrammar}
            onClose={onClose}
          />
        ) : (
          <CombinedQuizFilterModal
            embedded
            language={language}
            onStart={onStartCombined}
            onClose={onClose}
          />
        )}
      </div>
    </AppDialog>
  );
}
