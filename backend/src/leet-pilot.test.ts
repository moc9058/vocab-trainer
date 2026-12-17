import assert from "node:assert/strict";
import { test } from "node:test";
import { anonymize, pilotStarts, pilotSummary, runPilot, upperBound, type Config, type PilotJournal, type Provider } from "../scripts/leet-pilot-runner.js";
import { scriptedModel } from "../scripts/fixtures/leet-model.js";

const scripted: Config = { mode: "scripted", models: { engineer: "scripted", solver: "scripted" }, capUsd: 0,
  rates: { input: 0, output: 0 } };
const model: Provider = async input => ({ value: await scriptedModel(input.role, JSON.parse(input.user)), usage: { input: 0, output: 0 } });

test("pilot plans 60 frozen matched assignments per arm and an adapted English smoke", () => {
  const starts = pilotStarts();
  assert.equal(starts.length, 121);
  assert.equal(starts.at(-1)?.assignment.language, "en");
  assert.equal(starts.at(-1)?.assignment.adapted, true);
  for (const candidate of starts.filter(start => start.arm === "candidate" && !start.smoke)) {
    const baseline = starts.find(start => start.pair === candidate.pair && start.arm === "baseline")!;
    assert.equal(baseline.assignment.lrProof, undefined);
    assert.ok(candidate.assignment.lrProof);
    assert.equal(baseline.assignment.topic, candidate.assignment.topic);
    assert.equal(baseline.assignment.difficulty, candidate.assignment.difficulty);
    assert.deepEqual(baseline.assignment.items.map(i => [i.mode, i.negative, i.skill]),
      candidate.assignment.items.map(i => [i.mode, i.negative, i.skill]));
  }
  assert.ok(upperBound({ ...scripted, rates: { input: 1, output: 1 } }, starts) > 242);
});

test("pilot drafts each arm with its own prompt and preserves a failed start, missing receipt and resumed start", async () => {
  const starts = pilotStarts().slice(0, 4);
  let saved: PilotJournal | undefined;
  let interrupted = false;
  let failureInjected = false;
  const provider: Provider = async input => {
    if (input.role === "engineer" && saved?.rows.length === 1 && !failureInjected) {
      failureInjected = true;
      throw new Error("offline transport failure");
    }
    if (input.role === "engineer" && saved?.rows.length === 2) return { value: null, usage: null, error: "truncated" };
    const edited = await model(input);
    return saved?.rows.length === 1 ? { ...edited, usage: null } : edited;
  };
  const partial = await runPilot(scripted, starts, provider, journal => {
    if (!interrupted && journal.rows.length === 3 && journal.rows[2].calls.length === 1) {
      saved = structuredClone(journal);
      interrupted = true;
    } else if (!interrupted) saved = structuredClone(journal);
  });
  const pending = saved!;
  assert.equal(pending.rows[0].retries, 1);
  assert.equal(pending.rows[1].status, "failed");
  assert.equal(pending.rows[2].status, "running");
  assert.equal(partial.rows.length, 4);

  const resumed = await runPilot(scripted, starts, model, () => {}, pending);
  assert.equal(resumed.rows.length, 4);
  assert.equal(resumed.rows[2].status, "interrupted");
  assert.equal(resumed.rows[2].calls.length, 1);
  assert.equal(resumed.rows[3].status, "approved");
  assert.equal(resumed.rows[1].status, "failed");
  assert.equal(pilotSummary(resumed).arms[resumed.rows[0].arm].costIncomplete, true);
  assert.equal(pilotSummary(resumed).reviewComplete, false);
  assert.ok(anonymize(resumed).every(entry => /^\w{20}$/.test(entry.id)));
  await assert.rejects(runPilot({ ...scripted, models: { ...scripted.models, engineer: "different" } }, starts, model, () => {}, pending),
    /different assignments, pins, models or budget/);
});

test("live cap is checked before dispatch and prevents additional starts on resume", async () => {
  const starts = pilotStarts().slice(0, 3);
  const config = { ...scripted, mode: "live" as const, capUsd: 0.000001, rates: { input: 1, output: 1 } };
  const never: Provider = async () => assert.fail("Provider called after budget stop");
  const journal = await runPilot(config, starts, never, () => {});
  assert.equal(journal.rows.length, 1);
  assert.equal(journal.rows[0].status, "budget");
  assert.deepEqual(journal.rows[0].calls, []);
  assert.equal((await runPilot(config, starts, never, () => {}, journal)).rows.length, 1);
});
