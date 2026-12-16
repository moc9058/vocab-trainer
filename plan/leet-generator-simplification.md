# Simplify LEET generation to a writer and a blind solver

**Implementation plan · 2026-12-16 · Proposed**

Ship **Standard** first. One writer creates the complete practice unit. Code
checks the draft, then a fresh solver answers each question from exactly what
the learner will see. Repair only the faulty material. Publish a unit when
every question has one supported answer that agrees with the writer's key.

This revises the generation and review stages of the
[original plan](leet-practice-generator.md). Keep the current
[practice experience](../README.md#leet-practice) and
[durable job infrastructure](../docs/development-reference.md#leet-practice-generator).
The changes below apply to new jobs. Existing questions, answers and history
need no migration.

## Why change the workflow

On 2026-12-16, three of four observed logical reasoning (LR) jobs were withheld.
All three stopped **before the first independent review**. These cases guide
regression tests. Four jobs cannot establish a general failure rate.

| Observed problem | Required change |
| --- | --- |
| The writer copied shared passage blocks into the question display. | Remove exact duplicates in code. Reject conflicting content under the same ID. |
| A deduction question had malformed formal data and later returned verdicts out of order. One revision had a unique answer across all 360 feasible schedules but still tripped the length rule after sorting. | Preserve index normalization, separate formal validation from editorial advice, and test the mathematics independently. |
| A Korean stimulus failed source validation twice. The old checkpoint omitted the rejected text, so the precise cause is unknown. | Keep the latest displayable draft and record the specific violated rule before retrying. |

The one approved job used ten calls. Polishing left the student copy unchanged,
yet the solver and adversary both ran again. The architect alone accounted for
about $0.153 of the $0.252 estimated cost. Limit the instructions sent to the
writer to the selected task and its presentation rules.

| Unit with no retries or repairs | Current calls | Standard calls |
| --- | ---: | ---: |
| One LR question or one requested reading question | 10 | 2 |
| One three-question LEET reading comprehension (RC) set | 20 | 4 |

## 1. Replace the eight-role controller

Change [contracts.ts](../backend/src/leet/contracts.ts),
[controller.ts](../backend/src/leet/controller.ts) and
[render.ts](../backend/src/leet/render.ts). Keep a deterministic controller
with two stateless model roles. A local check runs in the same worker step as
the model response it checks. Persist each completed step before dispatching
the next one.

1. **Resolve the assignment.** Keep server-selected LEET patterns, Korean or
   adapted English, skill, topic, difficulty, stable item IDs and recent-history
   constraints. In [catalog.ts](../backend/src/leet/catalog.ts), offer only
   skills with eligible LEET positions. Test every advertised option against
   the resolver. Retain the empty profile list for older clients.
2. **Write the final copy once.** Give the writer the resolved assignment,
   relevant design guidance and a strict response schema. It returns directions,
   shared passages, item-specific displays, stems, five choices per item and
   private keys. Each key includes the intended answer, evidence, explanation,
   closest rival, choice verdicts and any component judgments. For RC, write the
   passage and all questions together, with distinct tasks and no answer cues
   between questions. Incorporate editing into this call.
3. **Validate and render.** Apply the rules below. Save a safe student copy as
   soon as one exists. Render with the same labels, order and combination
   mapping used by practice. Freeze the rendered text before calling the solver.
4. **Solve blind.** Call the solver once per item with only its rendered
   `printedProblem`. Exclude sibling questions, keys, writer notes, repair history
   and other reviews. Require a unique choice or abstention, all defensible
   alternatives, decisive evidence, a concise explanation, and reasons for all
   five choices. Include component judgments for combinations. Use the practice
   language for all learner-facing text.
5. **Decide in code.** Require a single defensible answer equal to the writer's
   index, consistent verdicts and judgments, valid evidence, and no unresolved
   ambiguity or missing premise. A tie, abstention or disagreement triggers
   repair. Agreement on the index alone cannot excuse an invalid explanation.
   Use the solver's explanation after checking its quotes, references and
   agreement with the answer and any formal results. Keep the writer's original
   rationale private for diagnosis. Never change a key simply to match a reviewer.
6. **Publish atomically.** When every item passes, seal the exact copy and keys
   together using the existing canonical hash. Create the session and attempt,
   mark the job ready and clear its draft in the same transaction. No separate
   architect, author, polisher, editor or second review pass runs in Standard.

## 2. Separate correctness checks from editorial advice

| Action | Rules |
| --- | --- |
| Normalize safely | Sort indexed verdicts after checking for exactly one of each index. Preserve printed choice order. Clear an ornamental single-passage label. Drop a repeated display block only if the ID and complete content match the shared block. Allow several verbatim quotes from one block. |
| Block and identify the defect | Missing or duplicate items, conflicting IDs, invalid table or diagram references, missing supplements, invalid blanks, duplicate options, broken citations, wrong polarity, inconsistent combination subsets, invalid keys, contradictory rules or unsupported answers. |
| Record an advisory | Unusually long correct choice, distinctive wording, unique hedge or different valid supporting passages. A style threshold alone never consumes a repair or prevents release. |

Keep exact quote and reference checks. When the solver cites different valid
evidence, verify its citations against the final text and use its supported
explanation. Do not require matching reference IDs as a proxy for agreement.

For bounded logic, require an enumerable model for `must`, `could` and `cannot`
tasks and any additional finite puzzle identified by the writer. Start with
the existing `checkFinite` evaluator and its 4,096-state limit. Derive predicates
or answer mappings in code where the task permits.
For required formal checks, report the actual failure, such as an undeclared
value, an empty feasible set, a state count above the limit or a specific
verdict mismatch. Ask for a smaller equivalent encoding or a simpler problem.
Never silently skip a required check. The blind solver still reads the prose,
since a consistent encoding can describe the wrong problem.

## 3. Repair the smallest affected part

Extend [store.ts](../backend/src/leet/store.ts) so a failed check keeps the
previous candidate and a structured defect with stage, scope, item ID, field,
rule and actionable feedback. For example, identify the conflicting display
block and its shared ID. A bare `invalidDisplay` code gives the writer too little
information to correct the mistake.

- **Item defect.** Send the writer the frozen passage, affected item and key,
  and specific feedback. Accept a replacement only for that item and key.
  Reject edits outside the requested scope. Recheck the unit's structural
  constraints and solve the revised item again.
- **Shared defect.** If the deciding fact is missing or contradictory, let the
  writer revise the source and dependent questions together. Invalidate all
  affected results. A change to shared directions or the passage requires a
  fresh solve of every dependent question.
- **Bound the loop.** Keep one source rewrite and two item rewrites per unit,
  persisted across restarts. Reuse a prior solve only within the same job for
  an unchanged item, printed input, key and pinned review configuration.
  Count verified items from current results. Never reset counters on retry.
- **Separate operational errors.** Retry transient worker failures under the
  existing limits. Record malformed or truncated output by role and stage.
  A broken solver response cannot authorize publication or justify rewriting a
  sound question. Preserve cancellation, lease fencing, dispatch sequencing,
  idempotency, deadlines, reservations and actual token-cost receipts.

## 4. Preserve the application and deployment contracts

- **Models and prompts.** Reuse `leet-engineer` for the writer and `leet-solver`
  for the solver, with their existing usage routes. Label the active roles in
  [llm-features.ts](../backend/src/llm-features.ts). Retain legacy settings
  during configuration saves and rollback. Require only the active mappings in
  job creation and [deployment checks](../backend/scripts/check-leet-jobs.mjs).
  Size both output budgets against a full Korean RC fixture and the worker
  deadline. Count all repairs and retries in the displayed estimate.
- **Versioning.** Preserve the imported reference documents. Write concise
  operational prompts that explicitly replace the old multi-pass instructions.
  Update the [asset manifest](../backend/src/leet/assets/README.md),
  `SHA256SUMS` and [version pins](../backend/src/leet/assets.ts) for the new
  workflow, contracts, prompts and policy. Include them in preview validation
  and job acceptance. Never resume a checkpoint under a different policy.
- **Status and drafts.** Keep the existing job statuses. Distinguish source
  validation, item validation, disputed answers, malformed output and worker
  failures with safe reason codes. Reserve `answerDisputed` for actual answer
  disputes. Show the latest displayable unverified question or stimulus for
  withheld and failed jobs. Keep keys, raw model output and private review
  details out of status, history and draft responses.
- **Clients.** Update [API types](../frontend/src/api/leet.ts),
  [generation screens](../frontend/src/leet/LeetRoutes.tsx),
  [draft display](../frontend/src/leet/Draft.tsx) and
  [translations](../frontend/src/i18n/translations.ts) in English, Japanese and
  Korean. Keep approved-only library and latest links, old LEET and LSAT
  sessions, independent answer saves, per-question reveal without scoring,
  and legacy submit and review routes. Update the README and development
  reference when the behavior ships.

## 5. Verify and roll out

Use synthetic fixtures, with no production job IDs or copied learner data.
Extend the [controller tests](../backend/src/leet-controller.test.ts),
[scripted model](../backend/scripts/fixtures/leet-model.ts),
[emulator tests](../backend/scripts/tests/emulator/leet.test.ts) and
[browser tests](../frontend/tests/browser/leet.pw.ts).

| Acceptance test | Expected result |
| --- | --- |
| Clean LR and three-item RC in both languages | Exactly two and four calls respectively. Each solver sees one student-visible question and no private fields. |
| Duplicate displays, shuffled verdicts, repeated anchors and a correct answer over the length threshold | Safe normalization preserves meaning. Style warnings allow publication. Conflicting IDs or missing evidence block it. |
| Known finite puzzle, impossible rules and invalid domain values | Independent enumeration confirms the expected answer. Invalid encodings receive precise feedback. |
| Swap two printed choices while keeping the old key, introduce a tie, or remove a premise | The solver catches the discrepancy. Unresolved cases stay out of the library. |
| Repair only RC question three, then separately exercise a shared passage change | The first case adds one writer and one solver call. The second invalidates all three solves. |
| Restart during repair, replay a task, cancel, exhaust a budget or lose a version | No duplicate publication, stale approval, leaked key or reset counter. Costs and appropriate draft access survive. |
| Resume a saved session on web and iPhone | Existing links, reveal, saved selections, cost and legacy review still work. |

Run from the repository root after implementation.

```bash
npm run build --prefix backend
npm test --prefix backend
npm run test:leet --prefix backend
docker compose up -d firestore
FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 npm run test:leet:emulator --prefix backend
(cd frontend && npx tsc --noEmit)
npm test --prefix frontend
npm run test:browser --prefix frontend -- leet.pw.ts
npm run build --prefix frontend
```

1. Disable new starts with `LEET_GENERATION_ENABLED=false`. Keep history and the
   worker available. Confirm zero active jobs before changing the pinned version.
2. Deploy with [the repository procedure](../AGENTS.md#delivery-and-deployment)
   and update the [iPhone app](../docs/ios-personal-app.md). Validate both model
   mappings, price limits and worker readiness before enabling starts. The
   current deployment check skips model validation while starts are disabled.
3. Enable starts for a separately authorized, cost-capped pilot covering both languages,
   both sections and formal reasoning. Manually check each answer and
   explanation, including cross-question hints in RC. Compare publication rate,
   rejection stage, repairs, latency and total spend per approved unit against
   equivalent baseline assignments. Report sample sizes and include failed
   attempts in costs. Do not infer quality from call counts alone.
4. Expand use only after the regression cases pass and the pilot reveals no
   unresolved wrong or ambiguous approved answers. If quality regresses,
   disable starts, drain active jobs and restore the previous revision and
   model settings. Leave saved sessions intact.

## Optional modes after Standard

Evaluate these only after measuring Standard. Keep the first release free of a
new mode selector.

- **Fast** would make one writer call and run local checks. Label the result
  self-reviewed and keep it separate from verified practice. Never fall back
  to Fast automatically when a solver fails.
- **Thorough** would add one independent adversarial check per question,
  bringing a clean LR job to three calls. Add it only if the pilot identifies
  ambiguities that the blind solver consistently misses.
