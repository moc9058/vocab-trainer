// Scripted provider for emulator and offline checks. No network or learner data.
import type { Model } from "../../src/leet/controller.js";
import type { Result } from "../../src/leet/contracts.js";
import { solveLR, writeLR } from "./leet-lr-model.js";
import type { printedProblem } from "../../src/leet/render.js";

export const evidence = "The courier placed the archive receipt on the desk at noon.";
const koreanEvidence = "배달원은 정오에 기록 보관소의 영수증을 책상 위에 두었다.";
export const stems = {
  en: ["When did the courier place it on the desk?", "Where did the courier leave the item?", "What item did the courier deliver?"],
  ko: ["배달원이 물건을 책상 위에 둔 시각은?", "배달원이 물건을 둔 곳은?", "배달원이 전달한 물건은?"],
};
const choices = {
  en: [
    ["At dawn", "At noon", "At dusk", "At midnight", "At sunrise"],
    ["On a shelf", "On the desk", "On a cart", "On a chair", "On the floor"],
    ["A letter", "A receipt", "A map", "A book", "A box"],
  ],
  ko: [
    ["새벽", "정오", "해 질 무렵", "자정", "해 뜰 무렵"],
    ["선반 위", "책상 위", "수레 위", "의자 위", "바닥"],
    ["편지", "영수증", "지도", "책", "상자"],
  ],
};
type Task = { itemId: string; mode: string; negative: boolean };
type WriterInput = {
  category: string; language: "en" | "ko"; tasks: Task[];
  repair: { defect: { scope: "item" | "source" }; candidate: Result<"engineer">; siblingStems: string[] } | null;
};

function write({ category, language, tasks, repair }: WriterInput): Result<"engineer"> {
  const ko = language === "ko";
  const quote = ko ? koreanEvidence : evidence;
  const directions = ko ? "가장 적절한 답을 고르시오." : "Select the best response.";
  const repairItem = repair?.defect.scope === "item";
  const backgrounds = [
    "이 기록 보관소는 열람을 신청한 방문객이 자료의 위치를 직접 찾을 수 있도록 안내 지도를 제공한다.",
    "자료를 소장한 기관이 여러 곳일 경우에는 목록에 출처와 열람 조건을 함께 적는다.",
    "보존을 위해 원본 공개가 제한된 자료는 사진으로 열람할 수 있으며 신청 기간은 자료마다 다르다.",
    "방문객은 목록에 없는 자료의 경우 별도의 문의 절차를 거쳐 소장 여부를 확인할 수 있다.",
  ];
  const background = ko && category === "RC" ? " " + backgrounds.join(" ").repeat(10) : "";
  const output: Result<"engineer"> = {
    directions: repairItem ? null : directions,
    passages: repairItem ? null : [{ label: "", blocks: [{ kind: "text", id: "s1", label: "", text: quote + background }] }],
    items: [], keys: [],
  };
  for (const [index, task] of tasks.entries()) {
    const previousStem = repairItem ? repair.candidate.items[0]?.stem : undefined;
    const target = previousStem ? subjectFromStem(previousStem, language) : index;
    const number = target < 0 ? 0 : target;
    const texts = choices[language][number];
    const combination = task.mode === "combination";
    const stem = stems[language][number] + (task.negative ? (ko ? " 일치하지 않는 것을 고르시오." : " Select the exception.") : "") +
      (task.mode === "completion" ? " [BLANK]" : "");
    const statementLabels = ["ㄱ", "ㄴ", "ㄷ"] as const;
    const reason = ko ? "지문에 명시된 내용과 일치한다." : "The source explicitly gives this detail.";
    const other = ko ? "지문에 명시된 내용과 다르다." : "This differs from the stated detail.";
    output.items.push({ id: task.itemId, stem,
      display: task.mode === "supplement" ? [{ kind: "text", id: "supplement", label: "", text: quote }] :
        task.mode === "diagram" ? [{ kind: "table", id: "log", label: ko ? "기록" : "Delivery log",
          columns: [ko ? "기록" : "Record"], rows: [{ id: "row", cells: [{ id: "entry", text: quote }] }] }] : [],
      statements: combination ? statementLabels.map((label, i) => ({ label, text: texts[i] })) : [],
      choices: combination ? [["ㄱ"], ["ㄴ"], ["ㄱ", "ㄷ"], ["ㄴ", "ㄷ"], ["ㄱ", "ㄴ", "ㄷ"]].map(subset => ({ subset, text: "" })) as Result<"engineer">["items"][number]["choices"]
        : texts.map(text => ({ text, subset: [] })),
    });
    output.keys.push({ itemId: task.itemId, index: 2, support: task.negative ? "INFERENCE" : "DIRECT", expected: texts[1],
      evidence: [{ ref: "s1", quote }], reason, closest: 1,
      verdicts: texts.map((_, i) => ({ index: i + 1, matches: task.negative ? i !== 1 : i === 1,
        reason: i === 1 ? reason : other, refs: ["s1"] })),
      judgments: combination ? statementLabels.map((label, i) => ({ label, matches: i === 1,
        reason: i === 1 ? reason : other, refs: ["s1"] })) : [],
      requiresFinite: false, finite: null,
    });
  }
  return output;
}

function subjectFromStem(stem: string, language: "en" | "ko") {
  return stems[language].indexOf(stem.replace(/ Use the passage\.$/u, "").replace(/ \[BLANK\]$/u, "").replace(/ Select the exception\.$| 일치하지 않는 것을 고르시오\.$/u, ""));
}

function solve(input: ReturnType<typeof printedProblem>): Result<"solver"> {
  const source = input.sections.flatMap(s => s.passages ?? [])[0]?.blocks[0];
  const stem = input.sections.find(s => "stem" in s)?.stem ?? "";
  const ko = /[가-힣]/u.test(input.directions);
  const language = ko ? "ko" : "en";
  const quote = ko ? koreanEvidence : evidence;
  const ref = source?.id ?? "s1";
  const supported = source?.kind === "text" && source.text.includes(quote);
  const subject = Math.max(0, subjectFromStem(stem, language));
  const option = input.statements.length ? "ㄴ" : choices[language][subject][1];
  const matches = (text: string) => input.statements.length || subject !== 0 || ko
    ? text === option : /\bnoon\b/i.test(text);
  const defensible = supported ? input.choices.filter(c => matches(c.text)).map(c => c.index) : [];
  const reason = ko ? "지문에 명시된 내용과 일치한다." : `The source explicitly states: ${quote}`;
  const other = ko ? "지문에 이 선택지를 뒷받침하는 근거가 없다." : "The given source does not support this choice.";
  return { index: defensible.length === 1 ? defensible[0] : null, negative: /Select the exception|일치하지 않는/u.test(stem), defensible, defect: supported ? "none" : "source",
    feedback: supported ? "" : "Restore the missing delivery fact.", evidence: supported ? [{ ref, quote }] : [],
    verdicts: input.choices.map(c => ({ index: c.index, defensible: defensible.includes(c.index),
      reason: defensible.includes(c.index) ? reason : other, refs: [ref] })),
    judgments: input.statements.map(s => ({ label: s.label, matches: s.label === "ㄴ",
      reason: s.label === "ㄴ" ? reason : other, refs: [ref] })),
  };
}

export const scriptedModel: Model = async (role, input) => {
  if (role === "engineer") {
    const payload = input as WriterInput;
    return "design" in payload.tasks[0] ? writeLR(input as Parameters<typeof writeLR>[0]) : write(payload);
  }
  const printed = input as ReturnType<typeof printedProblem>;
  return solveLR(printed) ?? solve(printed);
};
