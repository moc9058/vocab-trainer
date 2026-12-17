// Original, scripted reasoning problems. The solver matches a complete printed
// set or full choice text, independently of the writer and menu implementation.
import type { Result, TripleWriter } from "../../src/leet/contracts.js";
import { hash } from "../../src/leet/asset-files.js";
import { materializeTriple } from "../../src/leet/menus.js";
import type { Exceptional } from "../../src/leet/exceptional.js";
import { correctScriptedGraph, withScriptedProof } from "./leet-lr-proof-model.js";
import type { ProofPlan } from "../../src/leet/verify-proof.js";
import type { Operation } from "../../src/leet/lr-design.js";
import type { printedProblem } from "../../src/leet/render.js";

type Example = { source: string; decisive: string; claims: [string, string, string]; reason: string; correction: string };
const examples: Record<Operation, Example> = {
  rule_application: {
    source: "Members may book a bench after induction. Visitors may book only with a host. A host waives induction for members, but every booking requires a deposit. Sal is a member with a host and no deposit.",
    decisive: "every booking requires a deposit",
    claims: ["Sal must pay a deposit to book.", "Sal must complete induction to book.", "A host alone does not let a visitor book without a deposit."],
    reason: "The host changes induction eligibility while the independent deposit requirement still applies.",
    correction: "Sal's host waives induction.",
  },
  procedure: {
    source: "The tank starts with 3 units. One machine adds 2 units and the other doubles the amount, in an unknown order. Each runs once. The final amount is 8 units.",
    decisive: "The final amount is 8 units.",
    claims: ["The doubling must have occurred first.", "The machine that adds 2 units ran first.", "If the initial amount were 4 with the same order, the final amount would be 10."],
    reason: "Doubling then adding gives 8; adding then doubling gives 10. Starting with 4 in the first order gives 10.",
    correction: "The machine that adds 2 units ran second.",
  },
  view_comparison: {
    source: "Ara considers a print original if and only if it comes from the first plate. Min considers a print original if and only if it was approved by the artist. P meets both conditions. Q was approved but comes from a replacement plate.",
    decisive: "Q was approved but comes from a replacement plate.",
    claims: ["Both consider P original.", "Both consider Q original.", "Only Min considers Q original."],
    reason: "P meets both criteria. Q meets the approval criterion alone, so only Min accepts Q.",
    correction: "Min alone considers Q original.",
  },
  argument_force: {
    source: "The council proposes copying a lighting scheme because it reduced slips on an indoor staircase. Its conclusion concerns an outdoor staircase. The council already concedes that the indoor trial was short.",
    decisive: "Its conclusion concerns an outdoor staircase.",
    claims: ["Outdoor glare reversing the effect challenges the transfer.", "Pointing out that the trial was short identifies a fact the council denies.", "The argument can be challenged while granting that indoor slips fell."],
    reason: "The inference needs the indoor effect to transfer outdoors. The short trial was conceded.",
    correction: "The council already grants the short trial.",
  },
  evidence: {
    source: "Two equal-sized plots are watered at different times. Account H predicts fewer wilts in the morning plot than the evening plot. Account J predicts equal counts. Both predict 12 wilts in total. All other conditions are controlled.",
    decisive: "Both predict 12 wilts in total.",
    claims: ["Counts of 4 in the morning plot and 8 in the evening favor H over J.", "A pooled total of 12 favors H over J.", "Counts of 6 in each plot favor J over H."],
    reason: "Both predict the pooled total. Only the controlled split discriminates between the two predictions.",
    correction: "A pooled total of 12 is compatible with both accounts.",
  },
  finite_constraints: {
    source: "Each of two lockers has exactly one color: red or blue. At least one locker is red. Both may be red.",
    decisive: "At least one locker is red.",
    claims: ["At least one locker is red in every arrangement.", "Exactly one locker is red in every arrangement.", "If the first locker is blue, the second is red."],
    reason: "The admissible pairs are red/red, red/blue and blue/red. Red/red disproves the necessity of exactly one.",
    correction: "Exactly one red locker is possible, but two are possible as well.",
  },
  quantities: {
    source: "A van system serves the lesser of demand and capacity. It can serve 40 of 50 requests today. Tomorrow, capacity rises to 60 and requests rise to 75.",
    decisive: "Tomorrow, capacity rises to 60 and requests rise to 75.",
    claims: ["The served count rises by 20.", "The served share rises.", "The unserved count rises by 5."],
    reason: "Both served shares are four fifths. Served counts move from 40 to 60 and unmet counts from 10 to 15.",
    correction: "The served share remains four fifths.",
  },
  scientific_transfer: {
    source: "In the supplied model, energy equals incident power times exposure. Energy density equals energy divided by area. Exposure stays fixed. Incident power and area both double.",
    decisive: "Incident power and area both double.",
    claims: ["Energy doubles.", "Energy density doubles.", "Halving exposure at the doubled power and area would halve the original density."],
    reason: "Doubling both numerator and denominator preserves density. Halving exposure then halves it.",
    correction: "Energy density is unchanged when power and area both double at fixed exposure.",
  },
  argument_graph: {
    source: "A says damp rooms damage unsealed maps. B says the east room is damp. Together A and B support C, that maps there must be sealed. C and D, that sealing takes a week, together support E, that the move should start early.",
    decisive: "Together A and B support C",
    claims: ["A and B jointly support C.", "B alone is presented as directly supporting E.", "C works with D to support E."],
    reason: "A and B are linked premises for C. The next linked group is C and D for E.",
    correction: "B supports C jointly with A.",
  },
};
const korean: Record<Operation, Example> = {
  rule_application: {
    source: "회원은 안전 교육을 받은 뒤 작업대를 예약할 수 있다. 방문자는 동행인이 있을 때에만 예약할 수 있다. 동행인이 있는 회원에게는 교육을 면제하지만, 모든 예약에는 보증금이 필요하다. 수아는 동행인이 있는 회원이고 보증금을 내지 않았다.",
    decisive: "모든 예약에는 보증금이 필요하다.",
    claims: ["수아가 작업대를 예약하려면 보증금을 내야 한다.", "수아가 작업대를 예약하려면 교육을 받아야 한다.", "동행인이 있는 방문자도 예약하려면 보증금을 내야 한다."],
    reason: "동행인은 회원의 교육 요건을 면제하지만 별도의 보증금 요건은 그대로 남는다.",
    correction: "수아는 동행인이 있으므로 교육을 받지 않아도 된다.",
  },
  procedure: {
    source: "수조에는 처음에 물이 3단위 들어 있다. 한 장치는 물을 2단위 더하고 다른 장치는 양을 두 배로 늘린다. 두 장치는 차례로 한 번씩 작동하였다. 마지막 물의 양은 8단위였다.",
    decisive: "마지막 물의 양은 8단위였다.",
    claims: ["양을 두 배로 늘리는 장치가 먼저 작동했다.", "2단위를 더하는 장치가 먼저 작동했다.", "같은 순서로 작동하고 초기 양이 4단위라면 마지막 양은 10단위다."],
    reason: "먼저 두 배로 늘리면 8단위, 먼저 2단위를 더하면 10단위가 된다. 전자의 순서에서 초기값을 4로 바꾸면 10이 된다.",
    correction: "2단위를 더하는 장치는 나중에 작동했다.",
  },
  view_comparison: {
  source: "아라는 첫 번째 판에서 찍은 판화만 원본으로 보며, 그 판에서 찍은 판화는 모두 원본으로 본다. 민은 작가가 승인했을 때에만 원본으로 보며, 승인을 받으면 모두 원본으로 본다. P는 두 조건을 모두 충족한다. Q는 작가가 승인했지만 교체한 판에서 찍었다.",
  decisive: "Q는 작가가 승인했지만 교체한 판에서 찍었다.",
  claims: ["아라와 민은 모두 P를 원본으로 본다.", "아라와 민은 모두 Q를 원본으로 본다.", "민만 Q를 원본으로 본다."],
  reason: "P는 두 기준을 모두 충족하나 Q는 작가의 승인 기준만 충족한다.",
  correction: "Q를 원본으로 보는 것은 민뿐이다.",
},
  argument_force: {
    source: "위원회는 실내 계단에서 미끄러짐을 줄인 조명 방식을 실외 계단에도 도입하자고 제안했다. 위원회는 실내 시험 기간이 짧았다는 점을 이미 인정하였다.",
    decisive: "실외 계단에도 도입하자고 제안했다.",
    claims: ["실외에서 눈부심 때문에 효과가 반대로 나타난다는 사실은 제안의 근거를 약화한다.", "시험 기간이 짧다는 지적은 위원회가 부정한 사실을 밝힌다.", "실내에서 미끄러짐이 줄었다는 점을 인정하면서도 제안을 뒷받침하는 추론에 반론을 제기할 수 있다."],
    reason: "추론은 실내 효과가 실외에도 적용된다는 전제를 필요로 한다. 위원회는 시험 기간이 짧았다는 점은 이미 인정했다.",
    correction: "시험이 짧았다는 점은 위원회도 인정했다.",
  },
  evidence: {
    source: "크기가 같은 두 시험 구역의 급수 시각을 달리하고 다른 조건은 같게 하였다. 가설 H는 아침 급수 구역에서 시든 개체가 더 적다고 예측하고, 가설 J는 두 구역의 개체 수가 같다고 예측한다. 두 가설 모두 시든 개체가 총 12개라고 예측한다.",
    decisive: "두 가설 모두 시든 개체가 총 12개라고 예측한다.",
    claims: ["아침 구역에서 4개, 저녁 구역에서 8개가 시들었다면 H가 J보다 지지된다.", "총 12개가 시들었다는 사실만으로 H가 J보다 지지된다.", "두 구역에서 각각 6개가 시들었다면 J가 H보다 지지된다."],
    reason: "합계는 두 가설의 예측에 모두 부합한다. 통제된 구역 간 비교가 두 예측을 가른다.",
    correction: "총 12개가 시들었다는 결과는 두 가설 모두와 양립한다.",
  },
  finite_constraints: {
    source: "두 보관함은 각각 빨강 또는 파랑 중 한 색이다. 적어도 하나는 빨강이고 둘 모두 빨강일 수도 있다.",
    decisive: "적어도 하나는 빨강이고 둘 모두 빨강일 수도 있다.",
    claims: ["모든 배치에서 적어도 하나는 빨강이다.", "모든 배치에서 정확히 하나만 빨강이다.", "첫 번째 보관함이 파랑이면 두 번째 보관함은 빨강이다."],
    reason: "가능한 배치는 빨강·빨강, 빨강·파랑, 파랑·빨강이다. 첫 배치는 정확히 하나만 빨강이라는 주장에 대한 반례다.",
    correction: "빨강이 하나인 배치와 둘인 배치가 모두 가능하다.",
  },
  quantities: {
    source: "운송 차량의 처리 건수는 신청 건수와 최대 수용 건수 중 작은 값이다. 오늘은 신청 50건 중 40건을 처리한다. 내일은 최대 수용 건수가 60건, 신청 건수가 75건이다.",
    decisive: "내일은 최대 수용 건수가 60건, 신청 건수가 75건이다.",
    claims: ["처리 건수는 20건 늘어난다.", "신청 건수 대비 처리 건수의 비율은 높아진다.", "미처리 건수는 5건 늘어난다."],
    reason: "처리 비율은 두 날 모두 5분의 4이다. 처리 건수는 40건에서 60건으로, 미처리 건수는 10건에서 15건으로 늘어난다.",
    correction: "처리 비율은 두 날 모두 5분의 4이다.",
  },
  scientific_transfer: {
    source: "이 모형에서 에너지는 입사 전력에 노출 시간을 곱한 값이다. 에너지 밀도는 에너지를 면적으로 나눈 값이다. 노출 시간을 고정한 상태에서 입사 전력과 면적을 모두 두 배로 늘린다.",
    decisive: "입사 전력과 면적을 모두 두 배로 늘린다.",
    claims: ["에너지는 두 배가 된다.", "에너지 밀도는 두 배가 된다.", "두 배가 된 전력과 면적에서 노출 시간을 절반으로 줄이면 밀도는 처음 값의 절반이 된다."],
    reason: "분자와 분모가 함께 두 배가 되면 밀도는 유지된다. 그 상태에서 노출 시간을 절반으로 줄이면 밀도도 절반이 된다.",
    correction: "노출 시간이 같으면 전력과 면적이 함께 두 배가 되어도 밀도는 일정하다.",
  },
  argument_graph: {
    source: "A는 습한 방이 밀봉하지 않은 지도를 손상시킨다는 주장이고 B는 동쪽 방이 습하다는 주장이다. A와 B는 함께 동쪽 방의 지도를 밀봉해야 한다는 C를 지지한다. C와 밀봉에 일주일이 걸린다는 D는 함께 이전 작업을 일찍 시작해야 한다는 E를 지지한다.",
    decisive: "A와 B는 함께 동쪽 방의 지도를 밀봉해야 한다는 C를 지지한다.",
    claims: ["A와 B는 함께 C를 지지한다.", "B는 홀로 E를 직접 지지하는 것으로 제시된다.", "C와 D는 함께 E를 지지한다."],
    reason: "A와 B는 함께 C를 뒷받침하며 다음 단계에서는 C와 D가 함께 E를 뒷받침한다.",
    correction: "B는 A와 함께 C를 지지한다.",
  },
};

const labels = ["ㄱ", "ㄴ", "ㄷ"] as const;
const options = (example: Example, negative: boolean, ko: boolean) => [
  ...example.claims,
  negative ? example.decisive : ko ? `“${example.decisive}”는 성립하지 않는다.` : `It is false that: ${example.decisive}`,
  negative ? example.correction : ko ? `오직 “${example.claims[1]}”만 추론할 수 있다.` : `The only valid inference is: ${example.claims[1]}`,
].map((text, i) => !negative && i === 2 ? ko ? `“${text}”는 추론할 수 없다.` : `It cannot be inferred that: ${text}` : text);
type WriterInput = {
  language: "en" | "ko";
  topic?: string; mockPractice?: boolean;
  tasks: { itemId: string; mode: string; negative: boolean; design: { operation: Operation; response: string; proofPlan?: ProofPlan; exceptionalResponse?: Exceptional["kind"] } }[];
  repair: { defect: { scope: string } } | null;
};

type Judgment = Result<"solver">["judgments"][number];
const judge = (example: Example): Judgment[] => labels.map((label, i) => ({
  label, matches: i !== 1, refs: ["lr_source"], reason: example.reason,
}));
function writePhase1LR({ language, tasks, repair }: WriterInput): TripleWriter | (Result<"engineer"> & { contrast: TripleWriter["contrast"] }) {
  const [task] = tasks;
  const ko = language === "ko";
  const example = (ko ? korean : examples)[task.design.operation];
  const directions = repair?.defect.scope === "item" ? null : ko ? "가장 적절한 답을 고르시오." : "Select the best response.";
  const passages = repair?.defect.scope === "item" ? null : [{ label: "", blocks: [
    { kind: "text" as const, id: "lr_source", text: example.source, label: "" },
  ] }];
  const evidence = [{ ref: "lr_source", quote: example.decisive }];
  const triple = task.design.response === "standard_three";
  const contrast = {
    readings: [example.reason, example.claims[1]], agreementCase: example.claims[0], separatingCase: example.decisive,
    changedFact: example.claims[2], affectedJudgment: example.correction, refs: ["lr_source"],
    closestMisconception: example.claims[1],
    corrections: (triple ? ["ㄴ"] as const : task.negative ? ["2"] as const : ["2", "3", "4", "5"] as const)
      .map(claim => ({ claim, correction: example.correction, refs: ["lr_source"] })),
  };
  const stem = triple ? ko ? "다음에서 옳은 것만을 있는 대로 고른 것은?" : "Which statements follow from the passage?"
    : task.negative ? ko ? "다음에서 추론할 수 없는 것은?" : "Which statement does not follow?"
    : task.mode === "completion" ? ko ? "[BLANK]에 들어갈 내용으로 적절한 것은?" : "Which statement completes the inference? [BLANK]"
    : ko ? "다음에서 추론할 수 있는 것은?" : "Which statement follows?";
  const display = task.mode === "diagram" ? [{
    kind: "table" as const, id: "roles", label: ko ? "명제의 역할" : "Proposition roles", columns: ko ? ["기호", "역할"] : ["Label", "Role"],
    rows: [{ id: "row", cells: [{ id: "letter", text: "E" }, { id: "role", text: ko ? "최종 결론" : "Final conclusion" }] }],
  }] : [];
  const item = { id: task.itemId, stem, display, statements: triple ? labels.map((label, i) => ({ label, text: example.claims[i] })) : [] };
  if (triple) return { kind: "standard_three", directions, passages, item, evidence,
    judgments: judge(example), contrast, requiresFinite: false, finite: null };
  const texts = options(example, task.negative, ko);
  const index = task.negative ? 2 : 1;
  return { directions, passages, items: [{ ...item, choices: texts.map(text => ({ text, subset: [] })) }],
    keys: [{ itemId: task.itemId, index, support: "INFERENCE", expected: texts[index - 1],
      reason: example.reason, closest: index === 1 ? 2 : 1, evidence, judgments: [],
      verdicts: texts.map((_, i) => ({ index: i + 1, matches: task.negative ? i !== 1 : i === 0, reason: example.reason, refs: ["lr_source"] })),
      requiresFinite: false, finite: null }], contrast };
}

export function writeLR(input: WriterInput) {
  const draft = writePhase1LR(input);
  const [task] = input.tasks;
  if (input.mockPractice && draft.passages) {
    // Distinct synthetic material for storage and timed-flow tests only.
    const seed = hash(input.topic ?? task.itemId);
    const context = Array.from({ length: 260 }, (_, i) => String.fromCodePoint(0xac00 + parseInt(hash(seed + i).slice(0, 4), 16) % 11172)).join("");
    draft.passages[0].blocks.push({ kind: "text", id: "synthetic_context", label: "시험 데이터", text: context });
  }
  if (!task.design.proofPlan) return draft;
  const verified = withScriptedProof(draft, task.design.operation, task.design.proofPlan, task.negative);
  const exceptional = task.design.exceptionalResponse;
  if (!exceptional) return verified;
  const { proof, diagnostics } = verified;
  if (exceptional === "four" && "kind" in draft) {
    const { item, key } = materializeTriple(draft, "fixture", input.language)!;
    item.statements.push({ label: "ㄹ", text: input.language === "ko" ? "아무 조건도 적용되지 않는다." : "No condition applies." });
    key.judgments.push({ label: "ㄹ", matches: false, reason: (input.language === "ko" ? korean : examples)[task.design.operation].reason, refs: ["lr_source"] });
    if (proof.method === "finite" || proof.method === "graph") throw new Error("Four-statement fixture uses qualitative evidence.");
    proof.cases.forEach((row, i) => { row.claim = String(i + 1) as "1" | "2" | "3"; });
    const fourth = structuredClone(proof.cases[1]);
    fourth.claim = "4";
    (proof.cases as typeof fourth[]).push(fourth);
    const correction = draft.contrast.corrections[0];
    return { directions: draft.directions, passages: draft.passages, items: [item], keys: [key], proof,
      contrast: { ...draft.contrast, corrections: [{ ...correction, claim: "2" }, { ...correction, claim: "4" }] },
      diagnostics: [{ ...diagnostics[0], claim: "2" }, { ...diagnostics[0], claim: "4" }],
      response: { kind: "four" } };
  }
  if ("kind" in draft) throw new Error("Expected direct fixture");
  let response: Exceptional;
  if (exceptional === "graph") {
    response = { kind: "graph", labels: [..."ABCDE"].map(id => ({ id, label: id })) };
  } else if (exceptional === "paired") {
    draft.items[0].stem = draft.items[0].stem.replace("[BLANK]", "[BLANK_A] / [BLANK_B]");
    response = { kind: "paired", alternatives: draft.items[0].choices.map((choice, i) => ({
      a: choice.text, b: String(i + 1), jointCheck: `Independent scripted joint test ${i + 1}`,
    })) };
  } else {
    const orders = [[3, 2, 1], [3, 1, 2], [2, 3, 1], [2, 1, 3], [1, 3, 2]];
    const amounts = (order: number[]) => (["ㄱ", "ㄴ", "ㄷ"] as const).map((label, i) => ({
      label, base: String(order[i]), factor: "1", adjustment: "0",
    }));
    response = { kind: "ranking", unit: "count", ties: "rewrite", direction: "descending",
      correct: amounts(orders[0]), alternatives: orders.map((order, i) => ({ amounts: amounts(order), error: `Case ${i}` })) };
  }
  return { ...draft, proof, diagnostics, response };
}

export function solveLR(input: ReturnType<typeof printedProblem>): Result<"solver"> | null {
  const block = input.sections.flatMap(section => section.passages ?? []).flatMap(p => p.blocks)[0];
  if (block?.kind !== "text" || block.id !== "lr_source") return null;
  const example = [...Object.values(examples), ...Object.values(korean)].find(candidate => candidate.source === block.text);
  const negative = input.sections.some(section => section.stem === "Which statement does not follow?" || section.stem === "다음에서 추론할 수 없는 것은?");
  const judgments = example && input.statements.length ? input.statements.map(({ label, text }) => ({
    label, matches: text === example.claims[0] || text === example.claims[2], reason: example.reason, refs: [block.id],
  })) : [];
  const correct = judgments.filter(j => j.matches).map(j => j.label).join(", ");
  const graph = input.choices.every(choice => choice.text.includes("→"));
  const paired = input.choices.every(choice => choice.text.startsWith("A: "));
  const ranked = input.choices.every(choice => /^ㄱ|^[ㄴㄷ]–/u.test(choice.text) && choice.text.includes("–"));
  const rightText = graph ? correctScriptedGraph : paired ? `A: ${example?.claims[0]} / B: 1` :
    ranked ? "ㄱ–ㄴ–ㄷ" : input.statements.length ? correct : example?.claims[negative ? 1 : 0];
  const defensible = example ? input.choices.filter(choice => choice.text.replaceAll(" · ", "; ") === rightText).map(choice => choice.index) : [];
  return { index: defensible.length === 1 ? defensible[0] : null, negative, defensible, defect: example ? "none" : "source",
    feedback: example ? "" : "Restore the decisive comparison.", evidence: example ? [{ ref: block.id, quote: example.decisive }] : [],
    verdicts: input.choices.map(choice => ({ index: choice.index, defensible: defensible.includes(choice.index),
      reason: example?.reason ?? "The supplied facts do not settle the comparison.", refs: [block.id] })), judgments };
}
