import { useEffect, useState } from "react";
import { getLeetDraft, type PracticeCopy } from "../api/leet";
import { useI18n } from "../i18n/context";
import Display from "./Display";

export default function Draft({ id }: { id: string }) {
  const { t } = useI18n();
  const [copy, setCopy] = useState<PracticeCopy | null>();
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    getLeetDraft(id, controller.signal).then(({ copy }) => {
      if (!controller.signal.aborted) setCopy(copy);
    }, () => {
      if (!controller.signal.aborted) setFailed(true);
    });
    return () => controller.abort();
  }, [id, retry]);

  if (failed) return <p role="alert" className="app-meta mt-4">{t("leetDraftUnavailable")}
    <button className="app-button app-button-secondary ml-3" onClick={() => {
      setFailed(false);
      setRetry(n => n + 1);
    }}>{t("leetRetry")}</button>
  </p>;
  if (copy === undefined) return <p role="status" className="app-meta mt-4">{t("leetLoading")}</p>;
  if (!copy) return <p className="app-meta mt-4">{t("leetNoDraft")}</p>;

  const passages = copy.passages.map((passage, index) => <section key={index} className="leet-passage">
    {passage.label && <h3 className="app-section-title">{passage.label}</h3>}
    {passage.blocks.map((block, i) => <Display key={i} block={block} linkable={false} />)}
  </section>);
  const stemFirst = copy.category === "LR" && copy.format === "LEET";
  const hasQuestions = copy.items.length > 0;
  return <section className="leet-card mt-4" aria-labelledby="leet-draft-title">
    <h2 className="app-section-title" id="leet-draft-title">{t(hasQuestions ? "leetUnverifiedDraft" : "leetStimulusDraft")}</h2>
    <p className="app-meta mt-1">{t(hasQuestions ? "leetDraftNotice" : "leetStimulusNotice")}</p>
    <div lang={copy.language} className="mt-4">
      <p className="leet-prose">{copy.directions}</p>
      {(!stemFirst || !hasQuestions) && passages}
      {copy.items.map((item, index) => <section className="mt-4" key={index}>
        <h3 className="app-section-title">{t("leetQuestion")} {item.number}</h3>
        <p className="leet-prose">{item.stem}</p>
        {stemFirst && index === 0 && passages}
        {item.display.map((block, i) => <Display key={i} block={block} linkable={false} />)}
        {!!item.statements.length && <ul className="leet-statements">{item.statements.map(({ label, text }, i) =>
          <li key={i}><b>{label}</b> {text}</li>)}</ul>}
        <ul>{item.choices.map(choice => <li className="leet-prose mt-2" key={choice.index}><b>{choice.label}</b> {choice.text}</li>)}</ul>
      </section>)}
    </div>
  </section>;
}
