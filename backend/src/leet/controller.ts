import { choicePolicy, pinsFor } from "./assets.js";
import { canonical, hash, type Assignment, type Recent } from "./catalog.js";
import { checkFinite, designedWriterSchema, roleSchemas, stimulusSchema, studentSchema, tripleWriterSchema, verifiedTripleSchema, verifiedDesignedSchema, exceptionalWriterSchema,
  type Block, type Contrast, type Key, type Result, type Role, type Student, type TripleWriter } from "./contracts.js";
import { cards } from "./lr-design.js";
import { materializeResponse, type Exceptional } from "./exceptional.js";
import { exactSetReasons, statementAdvisories } from "./lr-advisories.js";
import type { Diagnostic, Proof } from "./proof-contract.js";
import { validDiagnostics, verifyProof, type Verification } from "./verify-proof.js";
import { matchesPrintedMenu, materializeTriple } from "./menus.js";
import { printedProblem, render, type PrintedUnit } from "./render.js";

export const itemId = (position: number) => `q${position}`;
export type Model = (role: Role, input: unknown) => Promise<unknown>;
type Candidate = Result<"engineer">;
type Stage = "write" | "solve" | "approved" | "withheld";
type Defect = {
  stage: "sourceValidation" | "itemValidation" | "answerDisputed";
  scope: "source" | "item";
  itemId: string | null;
  field: string;
  rule: string;
  feedback: string;
};
type Approval = { itemId: string; digest: string; publishedKey: Key };
export interface Workflow {
  stage: Stage;
  revision: number;
  sourceRewrites: number;
  itemRewrites: number;
  defect: Defect | null;
  candidate: Candidate | null;
  printed: PrintedUnit | null;
  approvals: Approval[];
  contrast?: Contrast;
  rejectedTriple?: TripleWriter | null;
  proof?: Proof;
  diagnostics?: Diagnostic[];
  verification?: Verification | null;
}

export const initialWorkflow = (): Workflow => ({
  stage: "write", revision: 0, sourceRewrites: 0, itemRewrites: 0,
  defect: null, candidate: null, printed: null, approvals: [],
});

export class RoleContractError extends Error {
  constructor(readonly role: Role, readonly rule: "schema" | "json" | "truncated" | "inputLimit",
    readonly visible?: { draft: unknown; source: unknown }) {
    super(`${role}: ${rule}`);
  }
}

export interface Step {
  state: Workflow;
  evaluation?: { itemId: string; digest: string; solver: Result<"solver">; advisories: string[]; verification?: Verification };
  rejection?: Defect;
}

function repair(state: Workflow, defect: Defect): Step {
  const shared = defect.scope === "source";
  const exhausted = shared ? state.sourceRewrites >= 1 : state.itemRewrites >= 2;
  return {
    state: { ...state, defect, stage: exhausted ? "withheld" : "write",
      approvals: shared ? [] : state.approvals.filter(a => a.itemId !== defect.itemId),
      revision: state.revision + Number(!exhausted),
      sourceRewrites: state.sourceRewrites + Number(shared && !exhausted),
      itemRewrites: state.itemRewrites + Number(!shared && !exhausted) },
    rejection: defect,
  };
}

const sourceIssue = (field: string, rule: string, feedback: string): Defect =>
  ({ stage: "sourceValidation", scope: "source", itemId: null, field, rule, feedback });
const itemIssue = (id: string, field: string, rule: string, feedback: string): Defect =>
  ({ stage: "itemValidation", scope: "item", itemId: id, field, rule, feedback });

function references(blocks: Block[]) {
  const map = new Map<string, string>();
  function add(id: string, text: string) {
    if (map.has(id)) throw new Error(`Reference "${id}" occurs more than once. Give distinct content distinct IDs.`);
    map.set(id, text);
  }

  for (const block of blocks) {
    switch (block.kind) {
      case "text":
        add(block.id, block.text);
        break;
      case "table":
        add(block.id, block.label);
        if (new Set(block.columns).size !== block.columns.length) throw new Error(`Table "${block.id}" has duplicate columns.`);
        for (const row of block.rows) {
          if (row.cells.length !== block.columns.length) throw new Error(`Row "${row.id}" in "${block.id}" must have ${block.columns.length} cells.`);
          add(row.id, row.cells.map(c => c.text).join(" | "));
          row.cells.forEach(cell => add(cell.id, cell.text));
        }
        break;
      case "diagram": {
        add(block.id, block.equivalent);
        const ids = new Set(block.nodes.map(node => node.id));
        block.nodes.forEach(node => add(node.id, node.text));
        for (const edge of block.edges) {
          if (!ids.has(edge.from) || !ids.has(edge.to)) throw new Error(`Edge "${edge.id}" must connect declared nodes of diagram "${block.id}".`);
          add(edge.id, edge.text);
        }
        break;
      }
    }
  }
  return map;
}

const sharedBlocks = (passages: Student["passages"]) => passages.flatMap(p => p.blocks);
const normalize = (text: string) => text.normalize("NFKC").toLowerCase().replace(/[\p{P}\s]+/gu, "");
const fullIndices = (records: { index: number }[]) => records.length === 5 &&
  new Set(records.map(v => v.index)).size === 5;
const choiceLength = (text: string) => Array.from(text.replace(/\s/gu, "")).length;
const message = (error: unknown) => error instanceof Error ? error.message : String(error);

function evidenceProblem(refs: Map<string, string>, anchors: Key["evidence"]) {
  const broken = anchors.find(anchor => !refs.get(anchor.ref)?.includes(anchor.quote));
  return broken ? `Quote exact visible text from "${broken.ref}" or replace the citation with a valid reference and quote.` : null;
}

function badReference(refs: Map<string, string>, records: { refs: string[] }[]) {
  return records.flatMap(record => record.refs).find(ref => !refs.has(ref));
}

function cueAdvisories(a: Assignment, index: number, item: Student["items"][number], key: Key, refs: Map<string, string>) {
  if (item.statements.length) return a.lrProof ? statementAdvisories(a.language, item, key, refs) : [];
  if (!a.lrProof && a.items[index].mode === "diagram") return [];
  const lengths = item.choices.map(o => choiceLength(o.text));
  const ownLength = lengths[key.index - 1];
  const mean = (lengths.reduce((n, v) => n + v, 0) - ownLength) / 4;
  const numeric = item.choices.every(o => /^\s*[+-]?\d[\d.,%/ +−-]*\s*$/.test(o.text));
  const long = !numeric && mean >= choicePolicy.minMeanLength &&
    ownLength / mean > choicePolicy.lengthRatio && ownLength - mean >= choicePolicy.lengthDifference;

  const token = (value: string) => a.language === "ko" ?
    Array.from(normalize(value)).filter(ch => /[가-힣]/u.test(ch)) :
    (value.toLowerCase().match(/[a-z]{4,}/g) ?? []);
  const source = new Set(token([...refs.values()].join(" ")));
  const ratios = item.choices.map(option => {
    const words = [...new Set(token(option.text))];
    return words.length >= 3 ? words.filter(word => source.has(word)).length / words.length : 0;
  });
  const own = ratios[key.index - 1];
  const overlap = own > (a.language === "ko" ? choicePolicy.koreanOverlap : choicePolicy.englishOverlap) &&
    own - Math.max(...ratios.filter((_, i) => i !== key.index - 1)) > choicePolicy.overlapLead;
  const hedged = item.choices.map(c => /\b(?:sometimes|might|possibly|can|may|some)\b|수 있다|가능성이|때때로|일부/iu.test(c.text));
  return [
    ...(long ? ["choiceLength"] : []),
    ...(overlap ? ["uniqueSourceOverlap"] : []),
    ...(hedged[key.index - 1] && hedged.filter(Boolean).length === 1 ? ["uniqueHedge"] : []),
  ];
}

// Only exact shared blocks can disappear from an item. Preserve conflicting
// blocks in the private candidate for the repair call and audit.
function normalizeCandidate(a: Assignment, candidate: Candidate) {
  if (a.reading?.kind !== "pair" && candidate.passages?.length === 1) candidate.passages[0].label = "";
  const shared = new Map(sharedBlocks(candidate.passages ?? []).map(block => [block.id, canonical(block)]));
  for (const item of candidate.items) {
    item.display = item.display.filter(block => shared.get(block.id) !== canonical(block));
  }
  for (const key of candidate.keys) {
    if (fullIndices(key.verdicts)) key.verdicts.sort((a, b) => a.index - b.index);
  }
}

function checkDraft(a: Assignment, draft: Candidate, contrast?: Contrast): Defect | null {
  const { directions, passages, items, keys } = draft;
  const labels = a.reading?.kind === "pair" ? ["A", "B"] : [""];
  if (!directions || passages?.length !== labels.length || passages.some((p, i) => p.label !== labels[i])) {
    return sourceIssue("directions/passages", "sourceLayout",
      `Provide directions and ${labels.length === 2 ? "two passages labeled A and B" : "one passage with an empty label"}.`);
  }
  const source = sharedBlocks(passages);
  let sharedRefs: Map<string, string>;
  try { sharedRefs = references(source); }
  catch (error) { return sourceIssue("passages.blocks", "sourceReferences", message(error)); }

  const expectedIds = a.items.map(position => itemId(position.q));
  const extra = [...items.map(item => item.id), ...keys.map(key => key.itemId)].find(id => !expectedIds.includes(id));
  if (extra) return sourceIssue("items/keys", "unexpectedItem", `Remove unexpected item or key "${extra}". Use assigned IDs in order: ${expectedIds.join(", ")}.`);
  for (const id of expectedIds) {
    if (items.filter(item => item.id === id).length !== 1 || keys.filter(key => key.itemId === id).length !== 1) {
      return itemIssue(id, "item/key", "itemMultiplicity", `Return one item and one key for "${id}".`);
    }
  }
  if (items.some((item, i) => item.id !== expectedIds[i]) || keys.some((key, i) => key.itemId !== expectedIds[i])) {
    return sourceIssue("items/keys", "itemOrder", `Use assigned question order in both arrays: ${expectedIds.join(", ")}.`);
  }
  if (JSON.stringify({ directions, passages, items }).length > 65_000) {
    return sourceIssue("passages/items", "copySize", "Shorten the complete student copy to fit within 65,000 characters.");
  }

  const stems = new Set<string>();
  for (const [index, item] of items.entries()) {
    const position = a.items[index];
    const requiredQuantifier = ["must", "could", "cannot"].includes(position.task) ? position.task : null;
    const key = keys[index];
    const issue = (field: string, rule: string, feedback: string) => itemIssue(item.id, field, rule, feedback);
    if (stems.has(normalize(item.stem))) return issue("stem", "repeatedTask", "Ask a distinct question without giving away another answer.");
    stems.add(normalize(item.stem));
    if (key.closest === key.index || !fullIndices(key.verdicts)) {
      return issue("key", "invalidKey", "Name a different closest rival and supply exactly one verdict for each choice index 1–5.");
    }
    const conflict = item.display.find(block => sharedRefs.has(block.id));
    if (conflict) return issue("display", "conflictingDisplay",
      `Display block "${conflict.id}" conflicts with shared reference "${conflict.id}". Omit the repeated block or assign new content a unique ID.`);
    let refs: Map<string, string>;
    try { refs = references([...source, ...item.display]); }
    catch (error) { return issue("display", "displayReferences", message(error)); }
    const badQuote = evidenceProblem(refs, key.evidence);
    const badRef = badReference(refs, [...key.verdicts, ...key.judgments]);
    if (badQuote) return issue("key.evidence", "invalidQuote", badQuote);
    if (badRef) return issue("key.verdicts/judgments", "missingReference", `Replace unknown reference "${badRef}" with a visible reference ID.`);

    if (contrast) {
      const rejected = item.statements.length ? key.judgments.flatMap((j, i) => j.matches ? [] : [a.lrResponse === "four" ? String(i + 1) : j.label]) :
        key.verdicts.filter(v => !v.matches).map(v => String(v.index));
      const corrected = contrast.corrections.map(correction => correction.claim);
      if (new Set(contrast.readings).size !== 2 || contrast.agreementCase === contrast.separatingCase ||
          corrected.length !== rejected.length || new Set(corrected).size !== corrected.length ||
          corrected.some(claim => !rejected.includes(claim)) || badReference(refs, [contrast, ...contrast.corrections])) {
        return issue("contrast", "invalidContrast",
          "Record distinct readings and cases, with visible references and one correction per claim that fails the positive test.");
      }
    }
    const combination = position.mode === "combination";
    const expected = (choice: number) => position.negative ? choice !== key.index : choice === key.index;
    if (key.verdicts.some(v => v.matches !== expected(v.index))) {
      return issue("key.verdicts", "wrongPolarity", "Match the stem's polarity: verdicts describe whether each choice satisfies the underlying positive criterion.");
    }
    if (combination) {
      const labels = item.statements.map(s => s.label);
      if (labels.length < 3 || labels.join() !== ["ㄱ", "ㄴ", "ㄷ", "ㄹ"].slice(0, labels.length).join() ||
          key.judgments.map(j => j.label).join() !== labels.join() ||
          new Set(item.choices.map(o => o.subset.join())).size !== 5 ||
          item.choices.some(o => o.text || o.subset.join() !== labels.filter(v => o.subset.includes(v)).join())) {
        return issue("statements/choices", "invalidCombination", "Use ordered component labels and five distinct, ordered subsets. Give one judgment per component.");
      }
      if (a.lrDesign?.response === "standard_three" && !a.lrResponse &&
          !matchesPrintedMenu(item.choices, key.judgments, a.seed)) {
        return issue("choices", "standardMenu", "Resolve all three component judgments and derive the ordered exact-set menu.");
      }
      const supported = key.judgments.filter(j => j.matches).map(j => j.label).join();
      if (item.choices.some((choice, i) => (choice.subset.join() === supported) !== expected(i + 1))) {
        return issue("key.judgments", "combinationMismatch", "Make the component judgments, printed subsets, choice verdicts and key agree.");
      }
    } else if (item.statements.length || key.judgments.length || item.choices.some(o => o.subset.length || !normalize(o.text) ||
        (a.lrResponse !== "paired" && /^\s*(?:[A-E][.)\]:：]|[①②③④⑤])/.test(o.text))) ||
        new Set(item.choices.map(o => normalize(o.text))).size !== 5) {
      return issue("choices", "invalidChoices", "Supply five distinct plain-text choices without labels or component subsets.");
    }
    if (position.mode === "supplement" && !item.display.length) return issue("display", "missingSupplement", "Add the item-specific supplement needed to solve this question.");
    if (position.mode === "diagram" && ![...source, ...item.display].some(b => b.kind === "diagram" || b.kind === "table")) {
      return issue("display", "missingDiagram", "Provide a referenced table or diagram.");
    }
    const text = [item.stem, ...refs.values()].join("\n");
    const blanks = (text.match(/\[BLANK\]/g) ?? []).length;
    const paired = text.match(/\[BLANK_[A-Z]\]/g) ?? [];
    if (a.lrResponse === "paired" ? blanks !== 0 || paired.slice().sort().join() !== "[BLANK_A],[BLANK_B]" : paired.length > 0) {
      return issue("stimulus", "pairedBlanks", "Use each assigned paired blank once and keep ordinary blank markers separate.");
    }
    if (blanks !== Number(position.mode === "completion" && a.lrResponse !== "paired")) {
      const feedback = position.mode === "completion" ? "Include exactly one [BLANK] in the stimulus or stem." : "Remove the unexpected [BLANK].";
      // An item-only rewrite cannot change a marker in the shared passage.
      const sourceBlanks = [...sharedRefs.values()].join("\n").match(/\[BLANK\]/g)?.length ?? 0;
      if (sourceBlanks > Number(position.mode === "completion")) return sourceIssue("passages", "invalidBlank", feedback);
      return issue("stem/display", "invalidBlank", feedback);
    }
    if (!a.lrProof && (requiredQuantifier || key.requiresFinite) && !key.finite) {
      return issue("key.finite", "missingFiniteModel",
        `Encode this ${requiredQuantifier ?? "bounded"} task in an enumerable finite model.`);
    }
    if (!a.lrProof && key.finite) {
      const result = checkFinite(key.finite);
      if ("feedback" in result) return issue(`key.finite.${result.field}`, "invalidFiniteModel", result.feedback);
      if (requiredQuantifier && key.finite.quantifier !== requiredQuantifier) {
        return issue("key.finite.quantifier", "wrongQuantifier", `Use the assigned "${requiredQuantifier}" quantifier.`);
      }
      const missing = key.finite.ruleRefs.find(ref => !refs.has(ref));
      if (missing) return issue("key.finite.ruleRefs", "missingReference", `The rule cites unknown reference "${missing}".`);
      const expected = combination ? key.judgments : key.verdicts;
      if (expected.length !== result.verified.length) return issue("key.finite.predicates", "missingPredicate",
        `Supply ${expected.length} predicates in printed ${combination ? "component" : "choice"} order.`);
      const mismatch = expected.findIndex((verdict, i) => verdict.matches !== result.verified[i]);
      if (mismatch >= 0) return issue(`key.finite.predicates[${mismatch}]`, "finiteVerdict",
        `Predicate ${mismatch + 1} evaluates to ${result.verified[mismatch]} across ${result.feasible} feasible states. Reconcile the encoding, prose and verdict.`);
    }
  }
  return null;
}

function checkProof(a: Assignment, candidate: Candidate, proof: Proof, diagnostics: Diagnostic[]) {
  const [item] = candidate.items;
  const [key] = candidate.keys;
  const visible = references([...sharedBlocks(candidate.passages!), ...item.display]);
  const expected = item.statements.length
    ? key.judgments.map((judgment, i) => ({ claim: a.lrResponse === "four" ? String(i + 1) : judgment.label, matches: judgment.matches }))
    : key.verdicts.map(verdict => ({ claim: String(verdict.index), matches: verdict.matches }));
  if (key.finite || key.requiresFinite) throw new Error("Use the versioned proof and leave the legacy finite fields empty.");
  if (!validDiagnostics(diagnostics, expected.filter(row => !row.matches).map(row => row.claim), visible)) {
    throw new Error("Give each failed positive claim one error family, minimal correction and visible evidence.");
  }
  if (proof.method === "finite") {
    const task = a.items[0].task;
    if (["must", "could", "cannot"].includes(task) && proof.predicates.some(p => p.test.quantifier !== task)) {
      throw new Error("Use the assigned modal criterion for each predicate.");
    }
  }
  const verified = verifyProof(proof, a.lrProof!, visible, expected.map(row => row.claim));
  const mismatch = verified.predicates.find((row, index) => row.matches !== expected[index].matches);
  if (mismatch) throw new Error(`Proof disagrees with claim ${mismatch.claim}. Reconcile the proof, printed wording and judgment.`);
  return verified;
}

export async function advance(state: Workflow, a: Assignment, recent: Recent, model: Model, reviewConfig = pinsFor(a).version): Promise<Step> {
  async function ask<R extends Role>(role: R, payload: unknown): Promise<Result<R>> {
    const raw = await model(role, payload);
    const parsed = roleSchemas[role].safeParse(raw);
    if (!parsed.success) {
      if (role === "engineer" && state.defect?.scope !== "item" && raw && typeof raw === "object") {
        const { directions, passages, items } = raw as Partial<Candidate>;
        throw new RoleContractError(role, "schema", { source: { directions, passages }, draft: { directions, passages, items } });
      }
      throw new RoleContractError(role, "schema");
    }
    return parsed.data as Result<R>;
  }

  if (state.stage === "approved" || state.stage === "withheld") return { state };
  if (state.stage === "write") {
    const { category, language, difficulty, topic, length, reading } = a;
    const design = a.lrDesign;
    const tasks = a.items.map(({ q, skill, task, mode, negative }) => ({ itemId: itemId(q), skill, task, mode, negative,
      ...(design ? { design: {
        operation: design.operation, response: design.response, difficultyTarget: design.difficultyTarget,
        ...cards[design.operation],
        ...(a.lrProof ? { proofPlan: a.lrProof } : {}),
        ...(a.lrResponse ? { exceptionalResponse: a.lrResponse } : {}),
        ...(a.mockTarget ? { difficultyTarget: a.mockTarget.difficulty } : {}),
      } } : {}),
    }));
    const previous = state.candidate;
    const request = state.defect;
    const target = request?.scope === "item" ? request.itemId : null;
    const payload = {
      category, language, difficulty, topic, length, ...(a.mockTarget ? { mockPractice: true } : {}), passageKind: reading?.kind ?? "single",
      tasks: target ? tasks.filter(t => t.itemId === target) : tasks,
      recent: previous ? [] : recent,
      repair: request && previous ? {
        defect: request,
        candidate: target ? { ...previous, items: previous.items.filter(i => i.id === target),
          keys: previous.keys.filter(k => k.itemId === target) } : previous,
        siblingStems: target ? previous.items.filter(i => i.id !== target).map(i => i.stem) : [],
        ...(design ? { contrast: state.contrast ?? null, rejected: state.rejectedTriple ?? null } : {}),
        ...(a.lrProof ? { proof: state.proof ?? null, diagnostics: state.diagnostics ?? [] } : {}),
      } : null,
    };
    let output: Candidate;
    let contrast: Contrast | undefined;
    let response: Exceptional | undefined;
    let privateProof: { proof: Proof; diagnostics: Diagnostic[] } | undefined;
    if (!design) {
      output = await ask("engineer", payload);
    } else {
      const raw = await model("engineer", payload);
      const malformed = (): never => {
        if (!target && raw && typeof raw === "object") {
          const { directions, passages } = raw as Partial<Candidate>;
          throw new RoleContractError("engineer", "schema", { source: { directions, passages }, draft: null });
        }
        throw new RoleContractError("engineer", "schema");
      };
      if (a.lrResponse) {
        const parsed = exceptionalWriterSchema.safeParse(raw);
        if (!parsed.success) return malformed();
        const { proof, diagnostics, contrast: record, response: spec, ...candidate } = parsed.data;
        response = spec;
        contrast = record;
        privateProof = { proof, diagnostics };
        output = candidate;
      } else if (design.response === "standard_three") {
        let triple: TripleWriter;
        if (a.lrProof) {
          const parsed = verifiedTripleSchema.safeParse(raw);
          if (!parsed.success) return malformed();
          const { proof, diagnostics, ...draft } = parsed.data;
          privateProof = { proof, diagnostics };
          triple = draft;
        } else {
          const parsed = tripleWriterSchema.safeParse(raw);
          if (!parsed.success) return malformed();
          triple = parsed.data;
        }
        const expectedId = tasks[0].itemId;
        if (triple.item.id !== expectedId || (target && (triple.directions !== null || triple.passages !== null))) {
          const feedback = "Use the assigned item ID and leave directions and passages null for an item-only repair.";
          const defect = target ? itemIssue(expectedId, "repair", "scopeViolation", feedback) :
            sourceIssue("item.id", "scopeViolation", feedback);
          const candidate = target ? previous :
            { directions: triple.directions, passages: triple.passages, items: [], keys: [] };
          return repair({ ...state, candidate, rejectedTriple: triple, ...privateProof, verification: null }, defect);
        }
        const materialized = materializeTriple(triple, a.seed, language);
        if (!materialized) {
          const frozenSource = target && previous ? previous :
            { directions: triple.directions, passages: triple.passages, items: [], keys: [] };
          const feedback = "Resolve exactly one judgment per ordered component. If none qualifies, revise the question substantively and resolve all three again.";
          const defect = stimulusSchema.safeParse({ directions: frozenSource.directions, passages: frozenSource.passages }).success
            ? itemIssue(expectedId, "judgments", "unusableJudgments", feedback)
            : sourceIssue("directions/passages/judgments", "unusableJudgments", feedback);
          return repair({ ...state, candidate: frozenSource, printed: null, rejectedTriple: triple, ...privateProof, verification: null }, defect);
        }
        contrast = triple.contrast;
        output = { directions: triple.directions, passages: triple.passages, items: [materialized.item], keys: [materialized.key] };
      } else {
        if (a.lrProof) {
          const parsed = verifiedDesignedSchema.safeParse(raw);
          if (!parsed.success) return malformed();
          const { contrast: record, proof, diagnostics, ...candidate } = parsed.data;
          privateProof = { proof, diagnostics };
          contrast = record;
          output = candidate;
        } else {
          const parsed = designedWriterSchema.safeParse(raw);
          if (!parsed.success) return malformed();
          const { contrast: record, ...candidate } = parsed.data;
          contrast = record;
          output = candidate;
        }
      }
    }
    let candidate = output;
    if (target && previous) {
      if (output.directions !== null || output.passages !== null ||
          output.items.length !== 1 || output.items[0].id !== target ||
          output.keys.length !== 1 || output.keys[0].itemId !== target) {
        return repair(state, itemIssue(target, "repair", "scopeViolation",
          `Return only one replacement item and key for "${target}". Set directions and passages to null.`));
      }
      const order = tasks.map(task => task.itemId);
      candidate = { ...previous, items: [...previous.items.filter(i => i.id !== target), output.items[0]]
        .sort((x, y) => order.indexOf(x.id) - order.indexOf(y.id)),
      keys: [...previous.keys.filter(k => k.itemId !== target), output.keys[0]]
        .sort((x, y) => order.indexOf(x.itemId) - order.indexOf(y.itemId)) };
    }
    if (response) {
      try {
        if (response.kind !== a.lrResponse || candidate.items.length !== 1 || candidate.keys.length !== 1) {
          throw new Error("Return one item using the assigned response.");
        }
        materializeResponse(response, candidate.items[0], candidate.keys[0], privateProof!.proof, a.seed, a.language === "ko");
      } catch (error) {
        return repair({ ...state, candidate, printed: null, contrast, ...privateProof, verification: null },
          itemIssue(tasks[0].itemId, "response", "invalidResponse", message(error)));
      }
    }
    normalizeCandidate(a, candidate);
    const next = { ...state, candidate, printed: null, ...(contrast ? { contrast, rejectedTriple: null } : {}),
      ...(privateProof ? { ...privateProof, verification: null as Verification | null } : {}) };
    const defect = checkDraft(a, candidate, contrast);
    if (defect) return repair(next, defect);
    if (privateProof) {
      try { next.verification = checkProof(a, candidate, privateProof.proof, privateProof.diagnostics); }
      catch (error) { return repair(next, itemIssue(candidate.items[0].id, "proof", "invalidProof", message(error))); }
    }

    const printed = render(a, studentSchema.parse({
      directions: candidate.directions, passages: candidate.passages, items: candidate.items,
    }));
    const approvals = state.approvals.filter(approval => {
      const index = printed.items.findIndex(i => i.id === approval.itemId);
      return index >= 0 && approval.digest === reviewDigest(printed, index, candidate.keys[index], reviewConfig, next.proof);
    });
    return { state: { ...next, printed, approvals, defect: null, stage: "solve" } };
  }

  const printed = state.printed!;
  const candidate = state.candidate!;
  const index = printed.items.findIndex(item => !state.approvals.some(approval => approval.itemId === item.id));
  const key = candidate.keys[index];
  const solver = await ask("solver", printedProblem(printed, index));
  if (!fullIndices(solver.verdicts)) throw new RoleContractError("solver", "schema");
  solver.verdicts.sort((a, b) => a.index - b.index);
  solver.defensible.sort((a, b) => a - b);
  const defensible = solver.verdicts.filter(v => v.defensible).map(v => v.index);
  if (solver.defensible.join() !== defensible.join() || solver.index !== (defensible.length === 1 ? defensible[0] : null)) {
    throw new RoleContractError("solver", "schema");
  }

  const refs = references([...sharedBlocks(printed.passages), ...printed.items[index].display]);
  const badQuote = evidenceProblem(refs, solver.evidence);
  const badRef = badReference(refs, [...solver.verdicts, ...solver.judgments]);
  const labels = printed.items[index].statements.map(s => s.label);
  if (badQuote || badRef || (solver.defect !== "none" && !solver.feedback.trim()) ||
      ((solver.index !== null || solver.judgments.length > 0) && labels.join() !== solver.judgments.map(j => j.label).join())) {
    throw new RoleContractError("solver", "schema");
  }
  const digest = reviewDigest(printed, index, key, reviewConfig, state.proof);
  const advisories = cueAdvisories(a, index, candidate.items[index], key, refs);
  const evaluation = { itemId: key.itemId, digest, solver, advisories,
    ...(state.verification ? { verification: state.verification } : {}) };
  const dispute = (field: string, rule: string, feedback: string, scope: Defect["scope"] = "item") =>
    ({ ...repair(state, { stage: "answerDisputed", scope, itemId: key.itemId, field, rule, feedback }), evaluation });

  if (solver.defect !== "none") return dispute("printedProblem", "unresolvedPremise", solver.feedback, solver.defect);
  if (solver.negative !== a.items[index].negative) return dispute("stem", "stemPolarity",
    "Make the printed stem unambiguously match the assigned polarity and check which choice answers that wording.");
  if (solver.index !== key.index) return dispute("key.index", "differentAnswer",
    `The blind solver found ${defensible.length ? defensible.join(", ") : "no defensible answer"}. Reconcile the question and evidence. ${solver.verdicts[key.index - 1].reason}`);
  if (a.lrProof && !labels.length && solver.verdicts.some((verdict, i) =>
    (solver.negative ? !verdict.defensible : verdict.defensible) !== key.verdicts[i].matches)) {
    return dispute("key.verdicts", "differentPositiveVerdicts", "Reconcile the positive criterion against each printed option.");
  }
  if (!solver.evidence.length || solver.verdicts.some(v => !v.refs.length) ||
      !solver.verdicts[key.index - 1].refs.some(ref => solver.evidence.some(e => e.ref === ref))) {
    throw new RoleContractError("solver", "schema");
  }
  if (solver.judgments.some((j, i) => j.matches !== key.judgments[i].matches)) {
    return dispute("key.judgments", "differentJudgments", "Reconcile the component judgments with the visible evidence and printed subsets.");
  }
  if (solver.evidence.map(e => e.ref).sort().join() !== key.evidence.map(e => e.ref).sort().join()) advisories.push("differentEvidence");
  const chosenReason = solver.verdicts[key.index - 1].reason;
  const reasons = a.lrProof && labels.length ? exactSetReasons(a.language, candidate.items[index], key, chosenReason) :
    solver.verdicts.map(verdict => verdict.reason);
  const publishedKey: Key = { ...key, evidence: solver.evidence, reason: chosenReason,
    verdicts: key.verdicts.map((v, i) => ({ ...v, reason: reasons[i], refs: solver.verdicts[i].refs })),
    judgments: solver.judgments };
  const approvals = [...state.approvals, { itemId: key.itemId, digest, publishedKey }];
  return { state: { ...state, approvals, stage: approvals.length === printed.items.length ? "approved" : "solve" }, evaluation };
}

function reviewDigest(printed: PrintedUnit, index: number, key: Key, config: string, proof?: Proof) {
  return hash(canonical([printed.items[index], printedProblem(printed, index), key, config, ...(proof ? [proof] : [])]));
}
