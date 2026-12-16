import type { Assignment } from "./catalog.js";
import type { Student } from "./contracts.js";

const labels = { LSAT: [..."ABCDE"], LEET: [..."①②③④⑤"] };
export function render(assignment: Assignment, draft: Student) {
  const { language, format, category, adapted } = assignment;
  return {
    language, format, category, adapted, directions: draft.directions, passages: draft.passages,
    items: draft.items.map((item, i) => ({
      id: item.id, number: i + 1, stem: item.stem, display: item.display, statements: item.statements,
      choices: item.choices.map((option, index) => ({ index: index + 1, label: labels[format][index],
        text: item.statements.length ? option.subset.join(", ") || (language === "ko" ? "없음" : "None") : option.text })),
    })),
  };
}
export type PrintedUnit = ReturnType<typeof render>;

export function printedProblem(unit: PrintedUnit, index: number, onlyPassage?: number) {
  const item = unit.items[index];
  const stem = { stem: item.stem };
  const source = { passages: onlyPassage === undefined ? unit.passages : [unit.passages[onlyPassage]] };
  return {
    directions: unit.directions,
    sections: unit.category === "LR" && unit.format === "LEET" ? [stem, source] : [source, stem],
    display: item.display, statements: item.statements, choices: item.choices,
  };
}
