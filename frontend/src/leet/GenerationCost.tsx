import type { GenerationCost as Estimate } from "../api/leet";
import { useI18n } from "../i18n/context";

export default function GenerationCost({ estimate }: { estimate?: Estimate }) {
  const { t, language } = useI18n();
  if (estimate?.usd == null) return <span>{t("leetCostUnavailable")}</span>;
  const amount = new Intl.NumberFormat(language, {
    style: "currency", currency: "USD", currencyDisplay: "code",
    minimumFractionDigits: 2, maximumFractionDigits: 6,
  }).format(estimate.usd);
  return <span>{t(estimate.complete ? "leetCostEstimate" : "leetCostPartial").replace("{amount}", amount)}</span>;
}
