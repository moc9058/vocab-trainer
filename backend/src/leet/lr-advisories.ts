import type { Key, Student } from "./contracts.js";

const negation = /\b(?:not|never|no|cannot)\b|않(?:다|는다|는다며)|아니다|없다|못한다/gu;
const normalize = (text: string) => text.normalize("NFKC").toLowerCase().replace(/[\p{P}\s]+/gu, "");
function tokens(text: string, language: "en" | "ko") {
  if (language === "en") return new Set(text.toLowerCase().match(/[a-z]{3,}/g) ?? []);
  const chars = Array.from(normalize(text));
  return new Set(chars.slice(1).map((char, i) => chars[i] + char));
}
function similarity(a: Set<string>, b: Set<string>) {
  return [...a].filter(value => b.has(value)).length / (new Set([...a, ...b]).size || 1);
}

export function statementAdvisories(language: "en" | "ko", item: Student["items"][number], key: Key,
  refs: ReadonlyMap<string, string>) {
  const warnings = new Set<string>();
  const statements = item.statements;
  const lengths = statements.map(statement => Array.from(normalize(statement.text)).length);
  if (Math.max(...lengths) >= 2 * Math.min(...lengths) && Math.max(...lengths) - Math.min(...lengths) >= 24) {
    warnings.add("statementLength");
  }
  const source = tokens([...refs.values()].join(" "), language);
  const overlaps = statements.map(statement => {
    const words = tokens(statement.text, language);
    return [...words].filter(word => source.has(word)).length / (words.size || 1);
  });
  if (Math.max(...overlaps) - Math.min(...overlaps) >= 0.65) warnings.add("statementLexicalCue");

  for (const [index, statement] of statements.entries()) {
    for (const other of statements.slice(index + 1)) {
      const a = statement.text.toLowerCase(), b = other.text.toLowerCase();
      if (similarity(tokens(a, language), tokens(b, language)) >= 0.85) warnings.add("redundantStatements");
      const plainA = a.replace(negation, ""), plainB = b.replace(negation, "");
      const normalized = (value: string) => language === "ko" ? tokens(value, language) :
        new Set([...tokens(value, language)].filter(word => !["does", "did", "has", "have"].includes(word))
          .map(word => word.length > 4 && !word.endsWith("ss") ? word.replace(/s$/, "") : word));
      if ((a !== plainA) !== (b !== plainB) && similarity(normalized(plainA), normalized(plainB)) >= 0.75) {
        warnings.add("nearNegation");
      }
    }
  }

  const errors = item.choices.filter((_, i) => i + 1 !== key.index).map(choice =>
    key.judgments.filter(judgment => choice.subset.includes(judgment.label) !== judgment.matches).map(judgment => judgment.label));
  for (const { label } of statements) {
    if (errors.filter(row => row.includes(label)).length <= 1) warnings.add(`limitedElimination:${label}`);
    if (!errors.some(row => row.length === 1 && row[0] === label)) warnings.add(`unrepresentedSingleError:${label}`);
  }
  return [...warnings];
}

export function exactSetReasons(language: "en" | "ko", item: Student["items"][number], key: Key, chosenReason: string) {
  const qualifying = key.judgments.filter(judgment => judgment.matches).map(judgment => judgment.label);
  return item.choices.map(({ subset }, i) => {
    if (i + 1 === key.index) return chosenReason;
    const omitted = qualifying.filter(label => !subset.includes(label));
    const added = subset.filter(label => !qualifying.includes(label));
    const parts = language === "ko"
      ? [omitted.length && `옳은 진술 ${omitted.join(", ")}을(를) 빠뜨렸다.`, added.length && `옳지 않은 진술 ${added.join(", ")}을(를) 포함한다.`]
      : [omitted.length && `Omits qualifying statements ${omitted.join(", ")}.`,
        added.length && `Includes nonqualifying statements ${added.join(", ")}.`];
    return parts.filter(Boolean).join(" ");
  });
}
