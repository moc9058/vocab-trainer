import assert from "node:assert/strict";
import { test } from "node:test";
import { scriptedModel } from "../scripts/fixtures/leet-model.js";
import { pilotStarts } from "../scripts/leet-pilot-runner.js";
import { pinsFor, rolePrompt, writerContractFor } from "./leet/assets.js";
import { resolveGeneration } from "./leet/catalog.js";
import type { Result } from "./leet/contracts.js";
import { advance, initialWorkflow, RoleContractError, type Model } from "./leet/controller.js";
import type { Proof } from "./leet/proof-contract.js";
import { printedProblem } from "./leet/render.js";
import { statementAdvisories } from "./leet/lr-advisories.js";

const candidate = pilotStarts().find(start => start.arm === "candidate" && start.operation === "finite_constraints" &&
  start.assignment.lrDesign?.response === "standard_three")!.assignment;
const restart = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const leakage = /"proof"|"verification"|"diagnostics"|"replacements"|"proofPlan"|closestMisconception/;

test("a pinned finite item uses typed proof before a blind solve and keeps detailed proof private", async () => {
  const { assignment } = pilotStarts().find(start => start.arm === "candidate" && start.operation === "finite_constraints" &&
    start.assignment.lrDesign?.negative)!;
  const calls: string[] = [];
  const model: Model = async (role, input) => {
    calls.push(role);
    assert.ok(Buffer.byteLength(rolePrompt(role, writerContractFor(assignment)) + JSON.stringify(input)) < 170_000);
    if (role === "solver") {
      assert.deepEqual(Object.keys(input as object), ["directions", "sections", "display", "statements", "choices"]);
      assert.doesNotMatch(JSON.stringify(input), leakage);
    }
    return scriptedModel(role, input);
  };
  const written = await advance(initialWorkflow(), assignment, [], model);
  assert.equal(written.state.stage, "solve");
  assert.equal(written.state.verification?.method, "finite");
  assert.equal(written.state.candidate?.keys[0].requiresFinite, false);
  const saved = restart(written.state);
  const solved = await advance(saved, restart(assignment), [], model);
  assert.deepEqual(calls, ["engineer", "solver"]);
  assert.equal(solved.state.stage, "approved");
  assert.equal(solved.evaluation?.verification?.method, "finite");
  assert.doesNotMatch(JSON.stringify(solved.state.approvals), leakage);
  assert.deepEqual(solved.state.approvals[0].publishedKey.verdicts.map(v => v.matches), [true, false, true, true, true]);
});

test("strict proof mismatch repairs before a solve, then a repeated component disagreement is withheld", async () => {
  let writes = 0;
  let solves = 0;
  const model: Model = async (role, input) => {
    const output = await scriptedModel(role, input);
    if (role === "engineer") {
      writes++;
      if (writes === 1) {
        const proof = (output as { proof: Proof }).proof;
        assert.equal(proof.method, "finite");
        if (proof.method === "finite") proof.predicates[0].test = { kind: "boolean", expression: "first", quantifier: "cannot" };
      }
    } else {
      solves++;
      const solver = output as Result<"solver">;
      assert.ok(solver.index);
      solver.judgments[1].matches = true;
    }
    return output;
  };
  let state = initialWorkflow();
  for (let i = 0; i < 8; i++) {
    const step = await advance(restart(state), candidate, [], model);
    state = step.state;
    if (i === 0) {
      assert.equal(step.rejection?.rule, "invalidProof");
      assert.equal(state.verification, null);
    }
    if (state.stage === "withheld") break;
  }
  assert.equal(state.stage, "withheld");
  assert.equal(state.defect?.rule, "differentJudgments");
  assert.equal(state.itemRewrites, 2);
  assert.equal(writes, 3);
  assert.equal(solves, 2);
});

test("verified triples explain omissions and additions without publishing diagnostic data", async () => {
  const written = await advance(initialWorkflow(), candidate, [], scriptedModel);
  const completed = await advance(written.state, candidate, [], scriptedModel);
  assert.equal(completed.state.stage, "approved");
  const [key] = completed.state.approvals.map(a => a.publishedKey);
  assert.equal(key.judgments.length, 3);
  const printed = printedProblem(completed.state.printed!, 0);
  for (const choice of printed.choices.filter(c => c.index !== key.index)) {
    assert.match(key.verdicts[choice.index - 1].reason, /진술/);
    assert.ok(key.verdicts[choice.index - 1].refs.length);
  }
  assert.doesNotMatch(JSON.stringify(key), leakage);
  assert.ok(completed.evaluation?.advisories.some(reason => reason.startsWith("unrepresentedSingleError:")));
});

test("author records stay out of malformed recovery and old pins have their original contracts", async () => {
  const old = resolveGeneration({ category: "LR", skill: "dialogue" }, [], true);
  const verified = resolveGeneration({ category: "LR", skill: "dialogue" }, [], true, true);
  assert.notEqual(pinsFor(old).version, pinsFor(verified).version);
  assert.doesNotMatch(rolePrompt("engineer", writerContractFor(old)), /LR verification contract/);
  assert.match(rolePrompt("engineer", writerContractFor(verified)), /LR verification contract/);
  assert.equal(resolveGeneration({ category: "RC" }, [], true, true).lrProof, undefined);
  await assert.rejects(advance(initialWorkflow(), verified, [], async (role, input) => ({
    ...(await scriptedModel(role, input) as object), unexpected: "unexpected",
  })), error => {
    assert.ok(error instanceof RoleContractError);
    assert.equal(error.rule, "schema");
    assert.doesNotMatch(JSON.stringify(error.visible), leakage);
    return true;
  });
});

test("editorial statement cues are reported without adding a failure", async () => {
  const written = await advance(initialWorkflow(), candidate, [], scriptedModel);
  const [item] = written.state.candidate!.items;
  const [key] = written.state.candidate!.keys;
  item.statements[0].text = "The committee always accepts the preliminary filing from this household.";
  item.statements[1].text = "The committee does not always accept the preliminary filing from this household.";
  item.statements[2].text = "Accepted.";
  const messages = statementAdvisories("en", item, key, new Map());
  assert.ok(messages.includes("nearNegation"));
  assert.ok(messages.includes("statementLength"));
});
