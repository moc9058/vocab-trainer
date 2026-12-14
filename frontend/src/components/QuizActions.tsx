import { useLayoutEffect, useRef, type MouseEvent, type ReactNode } from "react";
import { useI18n } from "../i18n/context";

interface Props {
  revealed: boolean;
  grammar?: boolean;
  busy?: boolean;
  onReveal?: () => void;
  onGrade: (correct: boolean) => void;
  secondary?: ReactNode;
}

export default function QuizActions({ revealed, grammar, busy, onReveal, onGrade, secondary }: Props) {
  const { t } = useI18n();
  const nextAction = useRef<HTMLButtonElement>(null);
  const moveFocus = useRef(false);

  useLayoutEffect(() => {
    if (moveFocus.current) {
      nextAction.current?.focus({ preventScroll: true });
      moveFocus.current = false;
    }
  }, [revealed]);

  function activate(event: MouseEvent<HTMLButtonElement>, action: () => void) {
    moveFocus.current = event.detail === 0;
    action();
  }

  return (
    <div className="quiz-actions" aria-busy={busy || undefined} data-testid="quiz-actions">
      {secondary}
      {revealed ? (
        <div className="quiz-grade">
          <button ref={nextAction} type="button" className="app-button quiz-grade-wrong" disabled={busy} onClick={event => activate(event, () => onGrade(false))}>
            {t("iWasWrong")}
          </button>
          <button type="button" className="app-button quiz-grade-correct" disabled={busy} onClick={event => activate(event, () => onGrade(true))}>
            {t("iWasCorrect")}
          </button>
        </div>
      ) : (
        <button ref={nextAction} type="button" className="app-button app-button-primary w-full" disabled={busy} onClick={event => onReveal && activate(event, onReveal)}>
          {t(grammar ? "showGrammarAnswer" : "showAnswer")}
        </button>
      )}
    </div>
  );
}
