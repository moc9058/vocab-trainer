import { useEffect, useState } from "react";
import { useI18n } from "../i18n/context";
import WordList from "./WordList";
import GrammarList from "./GrammarList";
import ImportView from "./ImportView";
import type { useWordQueue } from "../hooks/useWordQueue";
import type { useGrammarQueue } from "../hooks/useGrammarQueue";
import type { ImportQuizPool } from "../types";

type WordEnqueue = ReturnType<typeof useWordQueue>["enqueue"];
type WordEnqueueUpdate = ReturnType<typeof useWordQueue>["enqueueUpdate"];
type GrammarEnqueue = ReturnType<typeof useGrammarQueue>["enqueue"];
type GrammarEnqueueUpdate = ReturnType<typeof useGrammarQueue>["enqueueUpdate"];

export type BrowseTab = "word" | "grammar" | "import";

interface Props {
  language: string;
  initialTab: BrowseTab;
  onTabChange: (tab: BrowseTab) => void;
  initialExpandId?: string;
  initialSearch?: string;
  refreshSignal: number;
  grammarRefreshSignal: number;
  onQueue: WordEnqueue;
  onQueueEdit: WordEnqueueUpdate;
  onGrammarQueue: GrammarEnqueue;
  onGrammarUpdateQueue: GrammarEnqueueUpdate;
  pendingTerms: Set<string>;
  succeededTerms: Set<string>;
  pendingDraftIds: Set<string>;
  grammarPendingTerms: Set<string>;
  grammarPendingDraftIds: Set<string>;
  /** Pass-through for the import tab's article-quiz buttons; the session lives in
   *  Dashboard like every other quiz. */
  onArticleQuiz?: (category: "A" | "B", pool: ImportQuizPool) => void;
}

export default function BrowseView({
  language,
  initialTab,
  onTabChange,
  initialExpandId,
  initialSearch,
  refreshSignal,
  grammarRefreshSignal,
  onQueue,
  onQueueEdit,
  onGrammarQueue,
  onGrammarUpdateQueue,
  pendingTerms,
  succeededTerms,
  pendingDraftIds,
  grammarPendingTerms,
  grammarPendingDraftIds,
  onArticleQuiz,
}: Props) {
  const { t } = useI18n();
  const [tab, setTab] = useState<BrowseTab>(initialTab);
  useEffect(() => setTab(initialTab), [initialTab]);

  function selectTab(next: BrowseTab) {
    if (next === tab) return;
    setTab(next);
    onTabChange(next);
  }

  return (
    <div className="app-page flex h-full flex-col">
      <div className="action-row border-b border-[var(--study-divider)] py-3">
        <button
          onClick={() => selectTab("word")}
          aria-pressed={tab === "word"}
          className="app-button app-tab"
        >
          {t("sectionVocabulary")}
        </button>
        <button
          onClick={() => selectTab("grammar")}
          aria-pressed={tab === "grammar"}
          className="app-button app-tab"
        >
          {t("sectionGrammar")}
        </button>
        {language !== "chinese" && <button
          onClick={() => selectTab("import")}
          aria-pressed={tab === "import"}
          className="app-button app-tab"
        >
          {t("importFromSource")}
        </button>}
      </div>
      <div className="min-h-0 flex-1">
        {tab === "import" ? (
          <ImportView
            key={language}
            language={language}
            onQueue={onQueue}
            onGrammarQueue={onGrammarQueue}
            onArticleQuiz={onArticleQuiz}
          />
        ) : tab === "word" ? (
          <WordList
            language={language}
            initialExpandId={initialExpandId}
            initialSearch={initialSearch}
            refreshSignal={refreshSignal}
            onQueue={onQueue}
            onQueueEdit={onQueueEdit}
            pendingTerms={pendingTerms}
            succeededTerms={succeededTerms}
            pendingDraftIds={pendingDraftIds}
          />
        ) : (
          <GrammarList
            language={language}
            onQueue={onQueue}
            onGrammarQueue={onGrammarQueue}
            onGrammarUpdateQueue={onGrammarUpdateQueue}
            pendingTerms={pendingTerms}
            succeededTerms={succeededTerms}
            grammarPendingTerms={grammarPendingTerms}
            grammarPendingDraftIds={grammarPendingDraftIds}
            refreshSignal={refreshSignal + grammarRefreshSignal}
          />
        )}
      </div>
    </div>
  );
}
