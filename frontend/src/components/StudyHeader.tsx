import { useState, type ReactNode } from "react";
import SettingsModal from "./SettingsModal";
import { Link } from "react-router-dom";
import { useI18n } from "../i18n/context";
import { uiLanguages, type UILanguage } from "../i18n/translations";
import { useSettings } from "../settings/context";

export function InterfaceLanguageControl() {
  const { t, language, setLanguage } = useI18n();
  const { settings } = useSettings();
  const enabled = settings.languageOrder.filter((code): code is UILanguage =>
    (uiLanguages as readonly string[]).includes(code) && settings.activeUiLanguages.includes(code)
  );
  return <>
    <select className="app-field interface-language-compact" aria-label={t("interfaceLanguage")}
      value={language} onChange={event => setLanguage(event.target.value as UILanguage)}>
      {enabled.map(code => <option key={code} value={code} lang={code}>{code.toUpperCase()}</option>)}
    </select>
    <div className="action-row interface-language-wide" role="group" aria-label={t("interfaceLanguage")}>
      {enabled.map(code => <button key={code} onClick={() => setLanguage(code)}
        aria-pressed={language === code} lang={code} className="app-button app-tab">
        {code.toUpperCase()}
      </button>)}
    </div>
  </>;
}

export function StudyHeaderControls({ subjectCode }: { subjectCode?: string }) {
  const { t } = useI18n();
  const [showSettings, setShowSettings] = useState(false);
  return <>
    <InterfaceLanguageControl />
    <button className="app-button app-button-secondary" aria-label={t("settings")} title={t("settings")}
      onClick={() => setShowSettings(true)}><span aria-hidden="true">&#9881;</span></button>
    {showSettings && <SettingsModal onClose={() => setShowSettings(false)} currentLanguageCode={subjectCode} />}
  </>;
}

export default function StudyHeader({ title, titleLanguage, back, controls }: {
  title: string;
  titleLanguage?: string;
  back?: { label: string; to: string } | { label: string; onClick: () => void };
  controls?: ReactNode;
}) {
  return <header className="study-header">
    {back && ("to" in back
      ? <Link className="app-button study-back" to={back.to}>← {back.label}</Link>
      : <button className="app-button study-back" onClick={back.onClick}>← {back.label}</button>)}
    <h1 className="app-heading" lang={titleLanguage}>{title}</h1>
    {controls && <div className="action-row study-header-controls">{controls}</div>}
  </header>;
}
