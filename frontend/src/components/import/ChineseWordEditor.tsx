import { useState } from "react";
import { editChineseArticleWords } from "../../api/import";
import { useI18n } from "../../i18n/context";
import type { ChineseArticleWord, ChineseGlosses, ImportSentence, ImportSession } from "../../types";

interface Props {
  sentence: ImportSentence;
  word: ChineseArticleWord;
  next?: ChineseArticleWord;
  gap?: boolean;
  translations: ChineseGlosses;
  prepare: () => Promise<ImportSession | null>;
  accept: (session: ImportSession) => void;
  onClose: () => void;
}

export default function ChineseWordEditor({ sentence, word, next, gap, translations, prepare, accept, onClose }: Props) {
  const { t } = useI18n();
  const keys = ["ko", "ja", "en"] as const;
  const [sentenceTranslations, setSentenceTranslations] = useState(translations);
  const [mode, setMode] = useState<"edit" | "split" | "merge">("edit");
  const [splitPoint, setSplitPoint] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const original = { lemma: word.lemma, pinyin: word.pinyin ?? "", lemmaPinyin: word.lemmaPinyin ?? "", definitions: word.definitions };
  const [draft, setDraft] = useState([original]);
  const chars = Array.from(word.surface);
  const start = word.range.start;
  const mid = start + chars.slice(0, splitPoint).join("").length;
  const spans = mode === "split" ? [{ start, end: mid }, { start: mid, end: word.range.end }] :
    [{ start, end: mode === "merge" && next ? next.range.end : word.range.end }];

  function changeMode(value: typeof mode, split = splitPoint) {
    setMode(value);
    setSplitPoint(split);
    const offset = start + chars.slice(0, split).join("").length;
    setDraft(value === "edit" ? [original] :
      (value === "split" ? [sentence.text.slice(start, offset), sentence.text.slice(offset, word.range.end)] :
        [sentence.text.slice(start, next?.range.end ?? word.range.end)]).map(lemma => ({ lemma, pinyin: "", lemmaPinyin: "", definitions: {} })));
  }

  async function save() {
    if (busy) return;
    setBusy(true); setError("");
    try {
      const saved = await prepare();
      if (!saved) return;
      const updated = await editChineseArticleWords(saved.id, { sentenceIndex: sentence.index,
        ...(gap ? { gap: word.range } : {}), wordIds: gap ? [] : mode === "merge" && next ? [word.id, next.id] : [word.id], expectedRevision: saved.contentRevision ?? 0,
        idempotencyKey: crypto.randomUUID(), translations: sentenceTranslations, words: spans.map((span, i) => {
          const surface = sentence.text.slice(span.start, span.end);
          let ordinal = 0;
          for (let at = sentence.text.indexOf(surface); at >= 0 && at < span.start; at = sentence.text.indexOf(surface, at + 1)) ordinal++;
          const part = draft[i];
          const lemma = part.lemma.trim();
          const pinyin = part.pinyin.trim();
          const definitions = Object.fromEntries(keys.flatMap(key => {
            const value = part.definitions[key]?.trim();
            return value ? [[key, value]] : [];
          }));
          const lemmaPinyin = part.lemmaPinyin.trim();
          return { surface, ordinal, lemma, pinyin, definitions, ...(lemmaPinyin ? { lemmaPinyin } : {}) };
        }) });
      accept(updated); onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("chineseRepairFailed"));
    } finally {
      setBusy(false);
    }
  }

  return <form className="mt-3 space-y-2 text-sm" onSubmit={event => { event.preventDefault(); void save(); }}>
    <fieldset disabled={busy} className="space-y-2">
      <select className="app-input w-full" aria-label={t("chineseEditWord")} value={mode}
        onChange={event => changeMode(event.target.value as typeof mode)}>
        <option value="edit">{t("chineseEditWord")}</option>
        {chars.length > 1 && <option value="split">{t("chineseSplitWord")}</option>}
        {next && <option value="merge">{t("chineseMergeWord")}</option>}
      </select>
      {mode === "split" && <select aria-label={t("chineseSplitWord")} className="app-input w-full" value={splitPoint} onChange={event => changeMode("split", +event.target.value)}>
        {chars.slice(1).map((_, i) => <option key={i} value={i + 1}>{chars.slice(0, i + 1).join("")} | {chars.slice(i + 1).join("")}</option>)}
      </select>}
      {spans.map((span, i) => <div className="space-y-1" key={span.start}>
        <p lang="zh">{sentence.text.slice(span.start, span.end)}</p>
        {(["lemma", "pinyin", "lemmaPinyin"] as const).map((key, option) => <label key={key} className="block">
          {t((["chineseLemma", "pdfPinyin", "chineseLemmaPinyin"] as const)[option])}
          <input value={draft[i][key]} required={key === "lemma"} className="app-input w-full" onChange={event => {
            const value = event.target.value;
            setDraft(parts => parts.map((part, j) => i === j ? { ...part, [key]: value,
              ...(key !== "lemmaPinyin" && value !== part[key] ? { lemmaPinyin: "" } : {}),
            } : part));
          }} />
        </label>)}
        {keys.map(key => <label key={key} className="block">
          {t("pdfMeaning")} · {key.toUpperCase()}
          <input value={draft[i].definitions[key] ?? ""} className="app-input w-full" onChange={event => {
            const value = event.target.value;
            setDraft(parts => parts.map((part, j) => j === i ? { ...part, definitions: { ...part.definitions, [key]: value } } : part));
          }} />
        </label>)}
      </div>)}
      {keys.filter(key => !translations[key]?.trim()).map(key => <label key={key} className="block">
        {t("chineseMissingTranslation")} · {key.toUpperCase()}
        <textarea value={sentenceTranslations[key] ?? ""} className="app-input w-full"
          onChange={event => setSentenceTranslations({ ...sentenceTranslations, [key]: event.target.value })} />
      </label>)}
      <button className="app-button" type="submit">{t("save")}</button>{" "}
      <button className="app-button" type="button" onClick={onClose}>{t("cancel")}</button>
    </fieldset>
    {error && <p role="alert" className="text-rose-300">{error}</p>}
  </form>;
}
