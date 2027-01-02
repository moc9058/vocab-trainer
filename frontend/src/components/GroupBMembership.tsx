import { useI18n } from "../i18n/context";

export default function GroupBMembership({ checked, onChange, disabled, forExampleWords }: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  forExampleWords?: boolean;
}) {
  const { t } = useI18n();
  return (
    <label className="inline-flex items-center gap-2 text-sm text-amber-200">
      <input type="checkbox" className="accent-amber-500" checked={checked} disabled={disabled}
        onChange={event => onChange(event.target.checked)} />
      {t(forExampleWords ? "exampleWordsInGroupB" : "inGroupB")}
    </label>
  );
}
