import { choicePolicy } from "./assets.js";
import { canonical, hash, type Assignment, type Recent } from "./catalog.js";
import { checkFinite, roleSchemas, studentSchema, type Block, type Key, type Result, type Role, type Student } from "./contracts.js";
import { printedProblem, render } from "./render.js";

export const itemId = (position: number) => `q${position}`;
export type Model = (role: Role, input: unknown) => Promise<unknown>;
type Repair = { kind: "source" | "item"; code: string; detail: string };
type Stage = "architect" | "author" | "engineer" | "review" | "polisher" | "final" | "editor" | "approved" | "withheld";
export interface Workflow {
  stage: Stage;
  revision: number;
  sourceRewrites: number;
  itemRewrites: number;
  cursor: number;
  defect: Repair | null;
  plan: Result<"architect"> | null;
  source: Result<"author"> | null;
  draft: Student | null;
  polished: Student | null;
  keys: Key[] | null;
}
export const initialWorkflow = (): Workflow => ({
  stage: "architect", revision: 0, sourceRewrites: 0, itemRewrites: 0, cursor: 0,
  defect: null, plan: null, source: null, draft: null, polished: null, keys: null,
});
export class RoleContractError extends Error {}
type Evaluation = { itemId: string; hash: string; solver: Result<"solver">; adversary: Result<"adversary">; transfer: Result<"solver">[]; keycheck: Result<"keycheck"> | null; advisories: string[] };
export interface Step {
  state: Workflow;
  evaluation?: Evaluation;
  editorial?: Result<"editor">;
  rejection?: Repair;
  rejectedWorkflow?: Workflow;
}
const issue = (kind: Repair["kind"], code: string, detail = code): Repair => ({ kind, code, detail });

function repair(state: Workflow, defect: Repair): Step {
  const { kind } = defect;
  const exhausted = kind === "source" ? state.sourceRewrites >= 1 : state.itemRewrites >= 2;
  if (exhausted) return { state: { ...state, stage: "withheld", defect }, rejection: defect, rejectedWorkflow: state };
  return { state: { ...state, stage: kind === "source" ? "author" : "engineer", cursor: 0,
    revision: state.revision + 1, defect, draft: null, polished: null, keys: null,
    source: kind === "source" ? null : state.source,
    sourceRewrites: state.sourceRewrites + Number(kind === "source"),
    itemRewrites: state.itemRewrites + Number(kind === "item") }, rejection: defect, rejectedWorkflow: state };
}

function references(blocks: Block[]) {
  const map = new Map<string, string>();
  function add(id: string, text: string) {
    if (map.has(id)) throw new Error("Repeated reference");
    map.set(id, text);
  }
  for (const block of blocks) {
    switch (block.kind) {
      case "text": add(block.id, block.text); break;
      case "table":
        add(block.id, block.label);
        if (new Set(block.columns).size !== block.columns.length) throw new Error("Duplicate column");
        for (const row of block.rows) {
          add(row.id, row.cells.map(c => c.text).join(" | "));
          if (row.cells.length !== block.columns.length) throw new Error("Mismatched columns");
          row.cells.forEach(cell => add(cell.id, cell.text));
        }
        break;
      case "diagram": {
        add(block.id, block.equivalent);
        const ids = new Set(block.nodes.map(node => node.id));
        if (block.edges.some(edge => !ids.has(edge.from) || !ids.has(edge.to))) throw new Error("Missing diagram node");
        block.nodes.forEach(node => add(node.id, node.text));
        block.edges.forEach(edge => add(edge.id, edge.text));
        break;
      }
    }
  }
  return map;
}
const sharedBlocks = (draft: Pick<Student, "passages">) => draft.passages.flatMap(p => p.blocks);
function textBlocks(blocks: Block[]): boolean {
  try { references(blocks); return true; } catch { return false; }
}
function sourceProblem(a: Assignment, source: Result<"author">): string | null {
  const labels = a.reading?.kind === "pair" ? ["A", "B"] : [""];
  if (source.passages.length !== labels.length || source.passages.some((p, i) => p.label !== labels[i])) {
    return labels.length === 2 ? "Return exactly two passages labeled A and B." :
      "Return exactly one passage with an empty label.";
  }
  const blocks = sharedBlocks(source);
  if (!textBlocks(blocks)) {
    return "Use unique reference IDs and make table rows and diagram links match their definitions.";
  }
  const refs = references(blocks);
  if (!source.anchors.every(anchor => refs.get(anchor.ref)?.includes(anchor.quote))) {
    return "Each anchor must use a visible reference ID and quote text from that reference verbatim.";
  }
  if (!source.passages.every(p => source.anchors.some(anchor => references(p.blocks).has(anchor.ref)))) {
    return "Cite at least one visible anchor in each passage.";
  }
  return null;
}
const normalize = (text: string) => text.normalize("NFKC").toLowerCase().replace(/[\p{P}\s]+/gu, "");
const sorted = (values: string[]) => [...values].sort().join();
const fullIndices = (records: { index: number }[]) => records.every((v, i) => v.index === i + 1);
const choiceLength = (text: string) => Array.from(text.replace(/\s/gu, "")).length;

function cueAdvisories(a: Assignment, draft: Student, index: number, key: Key): string[] {
  const item = draft.items[index];
  if (item.statements.length || a.items[index].mode === "diagram") return [];
  const token = (value: string) => a.language === "ko" ?
    Array.from(normalize(value)).filter(ch => /[가-힣]/u.test(ch)) :
    (value.toLowerCase().match(/[a-z]{4,}/g) ?? []);
  const source = new Set(token([...references([...sharedBlocks(draft), ...item.display]).values()].join(" ")));
  const ratios = item.choices.map(option => {
    const words = [...new Set(token(option.text))];
    return words.length >= 3 ? words.filter(word => source.has(word)).length / words.length : 0;
  });
  const own = ratios[key.index - 1];
  const overlap = own > (a.language === "ko" ? choicePolicy.koreanOverlap : choicePolicy.englishOverlap) &&
    own - Math.max(...ratios.filter((_, i) => i !== key.index - 1)) > choicePolicy.overlapLead;
  const hedged = item.choices.map(c => /\b(?:sometimes|might|possibly|can|may|some)\b|수 있다|가능성이|때때로|일부/iu.test(c.text));
  return [
    ...(overlap ? ["uniqueSourceOverlap"] : []),
    ...(hedged[key.index - 1] && hedged.filter(Boolean).length === 1 ? ["uniqueHedge"] : []),
  ];
}

export function checkDraft(a: Assignment, plan: Result<"architect">, draft: Student, keys: Key[]): Repair | null {
  if (!studentSchema.safeParse(draft).success || draft.items.length !== a.items.length || keys.length !== draft.items.length ||
      JSON.stringify(draft).length > 65_000) return issue("item", "invalidDraft");
  const source = sharedBlocks(draft);
  if (!textBlocks(source) || draft.passages.map(p => p.label).join() !== (a.reading?.kind === "pair" ? "A,B" : "")) {
    return issue("source", "invalidSource");
  }
  for (const [index, item] of draft.items.entries()) {
    const position = a.items[index];
    const task = plan.tasks[index];
    const key = keys[index];
    if (item.id !== itemId(position.q) || key.itemId !== item.id || key.closest === key.index || !fullIndices(key.verdicts)) {
      return issue("item", "invalidKey");
    }
    if (!textBlocks([...source, ...item.display])) {
      return issue("item", "invalidDisplay", "Put only new item-specific evidence in display. Use unique reference IDs across the shared source and item display. Leave display empty when there is no supplement or display needed.");
    }
    const refs = references([...source, ...item.display]);
    const allExist = (values: string[]) => values.every(ref => refs.has(ref));
    if (!key.evidence.every(anchor => refs.get(anchor.ref)?.includes(anchor.quote)) ||
        !key.verdicts.every(v => allExist(v.refs)) || !key.judgments.every(v => allExist(v.refs))) return issue("item", "missingEvidence");
    const pair = task.needsBoth && draft.passages.length === 2;
    if (pair && !draft.passages.every(p => key.evidence.some(e => references(p.blocks).has(e.ref)))) return issue("item", "pairEvidence");
    if (key.verdicts.some(v => v.matches !== (position.negative ? v.index !== key.index : v.index === key.index)) ||
        (position.negative && key.support !== "INFERENCE")) return issue("item", "wrongPolarity");
    const combination = position.mode === "combination";
    if (combination) {
      const labels = item.statements.map(s => s.label);
      if (labels.length < 3 || labels.join() !== ["ㄱ", "ㄴ", "ㄷ", "ㄹ"].slice(0, labels.length).join() ||
          key.judgments.map(j => j.label).join() !== labels.join() ||
          new Set(item.choices.map(o => sorted(o.subset))).size !== 5 ||
          item.choices.some(o => o.text || o.subset.some(v => !labels.includes(v)) || o.subset.join() !== labels.filter(v => o.subset.includes(v)).join()) ||
          item.choices[key.index - 1].subset.join() !== key.judgments.filter(j => j.matches).map(j => j.label).join()) {
        return issue("item", "invalidCombination");
      }
    } else {
      if (item.statements.length || key.judgments.length || item.choices.some(o => o.subset.length || !normalize(o.text) ||
          /^\s*(?:[A-E][.)\]:：]|[①②③④⑤])/.test(o.text)) ||
          new Set(item.choices.map(o => normalize(o.text))).size !== 5) return issue("item", "invalidChoices");
      const lengths = item.choices.map(o => choiceLength(o.text));
      const keyLength = lengths[key.index - 1];
      const mean = (lengths.reduce((n, v) => n + v, 0) - keyLength) / 4;
      const numeric = item.choices.every(o => /^\s*[+-]?\d[\d.,%/ +−-]*\s*$/.test(o.text));
      if (!numeric && position.mode !== "diagram" && mean >= choicePolicy.minMeanLength && keyLength / mean > choicePolicy.lengthRatio && keyLength - mean >= choicePolicy.lengthDifference) {
        return issue("item", "choiceLength");
      }
    }
    if (position.mode === "supplement" && !item.display.length) return issue("item", "missingSupplement");
    if (position.mode === "diagram" && ![...source, ...item.display].some(b => b.kind === "diagram" || b.kind === "table")) {
      return issue("item", "missingDiagram");
    }
    if (position.mode === "completion" && ([
      item.stem, ...references([...source, ...item.display]).values(),
    ].join("\n").match(/\[BLANK\]/g) ?? []).length !== 1) return issue("item", "missingBlank");
    if ((task.finite || ["must", "could", "cannot"].includes(position.task)) && !key.finite) return issue("item", "missingFiniteModel");
    if (key.finite) {
      const result = checkFinite(key.finite);
      if (!result) return issue("item", "invalidFiniteModel",
        "The finite model could not be evaluated. Use declared variables and domain values in every clause, stay within 4,096 candidate states, and make sure at least one state satisfies all rules.");
      const expected = combination ? key.judgments.map(j => j.matches) : key.verdicts.map(v => v.matches);
      if (!allExist(key.finite.ruleRefs) ||
          (["must", "could", "cannot"].includes(position.task) && key.finite.quantifier !== position.task) ||
          result.join() !== expected.join()) return issue("item", "invalidFiniteModel",
        "Match the stem's quantifier, cite visible rules and align each predicate in printed option or component order with the verified verdict.");
    }
  }
  return null;
}

const lockedTokens = (s: string) => s.match(/\d+(?:[.,]\d+)*|\b(?:no|not|never|none|unless|except|only|always|must|could|cannot|all|some|may|least|most)\b|않|없|제외|오직|모두|반드시/giu)?.map(t => t.toLowerCase()).join() ?? "";
function preservation(before: Student, after: Student): Repair | null {
  function structure(value: unknown): unknown {
    if (typeof value === "string") return lockedTokens(value);
    if (Array.isArray(value)) return value.map(entry => typeof entry === "object" ? structure(entry) : entry);
    if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, v]) =>
      [key, ["text", "stem", "directions", "equivalent", "columns"].includes(key) ? structure(v) :
        typeof v === "object" ? structure(v) : v]));
    return value;
  }
  if (canonical(structure(before.passages)) !== canonical(structure(after.passages))) return issue("source", "polishSource");
  if (canonical(structure(before.items)) !== canonical(structure(after.items)) ||
      lockedTokens(before.directions) !== lockedTokens(after.directions)) return issue("item", "polishItem");
  return null;
}

async function settle<T extends unknown[]>(calls: { [K in keyof T]: Promise<T[K]> }): Promise<T> {
  const results = await Promise.allSettled(calls);
  return results.map(result => {
    if (result.status === "rejected") throw result.reason;
    return result.value;
  }) as T;
}

export async function advance(state: Workflow, a: Assignment, recent: Recent, model: Model): Promise<Step> {
  async function ask<R extends Role>(role: R, payload: unknown): Promise<Result<R>> {
    const parsed = roleSchemas[role].safeParse(await model(role, payload));
    if (!parsed.success) throw new RoleContractError(role);
    return parsed.data as Result<R>;
  }
  switch (state.stage) {
    case "architect": {
      const { category, format, language, difficulty, topic, length, items, reading } = a;
      const plan = await ask("architect", { category, format, language, difficulty, topic, length, reading,
        tasks: items.map(item => ({ ...item, itemId: itemId(item.q) })), recent });
      if (plan.tasks.map(t => t.itemId).join() !== items.map(t => itemId(t.q)).join() ||
          (reading?.kind === "pair" && items.length > 1 && !plan.tasks.some(t => t.needsBoth))) throw new RoleContractError("architect");
      return { state: { ...state, stage: "author", plan } };
    }
    case "author": {
      const source = await ask("author", { structure: state.plan!.structure, constraints: state.plan!.constraints,
        language: a.language, format: a.format, reading: a.reading, length: a.length, topic: a.topic,
        passageLabels: a.reading?.kind === "pair" ? ["A", "B"] : [""],
        defect: state.defect?.kind === "source" ? state.defect : null });
      // A lone passage has no A/B counterpart. An ornamental label does not
      // affect its content or its evidence references.
      if (a.reading?.kind !== "pair" && source.passages.length === 1) source.passages[0].label = "";
      const problem = sourceProblem(a, source);
      if (problem) return repair({ ...state, source }, issue("source", "invalidSource", problem));
      return { state: { ...state, stage: "engineer", source, defect: null } };
    }
    case "engineer": {
      const { directions, passages, anchors } = state.source!;
      const { items, keys } = await ask("engineer", { plan: state.plan, passages, anchors, format: a.format, language: a.language,
        tasks: a.items.map(item => ({ ...item, itemId: itemId(item.q) })), defect: state.defect?.kind === "item" ? state.defect : null });
      // Verdicts are keyed by choice index. Normalize editorial record order
      // without changing the order or text of any printed choice.
      for (const key of keys) key.verdicts.sort((a, b) => a.index - b.index);
      const draft = { directions, passages, items };
      const defect = checkDraft(a, state.plan!, draft, keys);
      if (defect) return repair({ ...state, draft, keys }, defect);
      return { state: { ...state, stage: "review", draft, keys, cursor: 0, defect: null } };
    }
    case "polisher": {
      const polished = await ask("polisher", state.draft!);
      const defect = preservation(state.draft!, polished) ?? checkDraft(a, state.plan!, polished, state.keys!);
      if (defect) return repair({ ...state, polished }, defect);
      return { state: { ...state, stage: "final", polished, cursor: 0 } };
    }
    case "review":
    case "final": {
      const student = state.stage === "review" ? state.draft! : state.polished!;
      const printed = render(a, student);
      const index = state.cursor;
      const problem = printedProblem(printed, index);
      const transferChecks = state.plan!.tasks[index].needsBoth && printed.passages.length === 2
        ? [ask("solver", printedProblem(printed, index, 0)), ask("solver", printedProblem(printed, index, 1))]
        : [];
      const key = state.keys![index];
      const [solver, adversary, keycheck, ...transfer] = await settle([
        ask("solver", problem), ask("adversary", problem),
        state.stage === "final" ? ask("keycheck", { problem, key }) : Promise.resolve(null),
        ...transferChecks,
      ]);
      adversary.best.sort((a, b) => a - b);
      adversary.verdicts.sort((a, b) => a.index - b.index);
      const refs = references([...sharedBlocks(student), ...student.items[index].display]);
      const expectedRefs = new Set([...key.evidence.map(e => e.ref), ...key.verdicts[key.index - 1].refs]);
      const validRefs = (ids: string[]) => ids.every(id => refs.has(id));
      if (!fullIndices(adversary.verdicts) || !validRefs(solver.refs) ||
          !adversary.verdicts.every(v => validRefs(v.refs)) ||
          adversary.best.join() !== adversary.verdicts.filter(v => v.defensible).map(v => v.index).join()) {
        throw new RoleContractError("review");
      }
      const evaluation: Evaluation = { itemId: key.itemId, hash: hash(JSON.stringify(problem)), solver, adversary, transfer, keycheck,
        advisories: cueAdvisories(a, student, index, key) };
      let defect: Repair | null = null;
      if (keycheck?.defect === "source") defect = issue("source", "keyDefect", keycheck.reason);
      else if (adversary.defect !== "none") defect = issue(adversary.defect, "reviewDefect", adversary.reason);
      else if (keycheck?.defect === "item") defect = issue("item", "keyDefect", keycheck.reason);
      else if (solver.index !== key.index || adversary.best.join() !== String(key.index)) defect = issue("item", "disputedAnswer");
      else if (!solver.refs.some(ref => expectedRefs.has(ref)) ||
        !adversary.verdicts[key.index - 1].refs.some(ref => expectedRefs.has(ref))) defect = issue("item", "evidenceDisagreement");
      if (!defect && transfer.some(review => review.index !== null)) defect = issue("item", "insufficientTransfer");
      if (defect) return { ...repair(state, defect), evaluation };
      const cursor = index + 1;
      const stage = cursor === printed.items.length ? (state.stage === "review" ? "polisher" : "editor") : state.stage;
      return { state: { ...state, stage, cursor }, evaluation };
    }
    case "editor": {
      const editorial = await ask("editor", { before: render(a, state.draft!), after: render(a, state.polished!) });
      if (editorial.defect !== "none") return { ...repair(state, issue(editorial.defect, "editorDefect", editorial.reason)), editorial };
      return { state: { ...state, stage: "approved" }, editorial };
    }
    default: return { state };
  }
}
