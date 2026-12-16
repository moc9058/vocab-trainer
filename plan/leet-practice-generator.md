# LEET practice generator implementation plan

**Proposed on 2026-12-16** · [Notion brief and three attachments](https://app.notion.com/p/43869428c86180fe81c2d54ce867586a)

Add **LEET** beside Mathematics on the subject picker. A learner selects a
language and a section, then generates original, unofficial LSAT or LEET
practice. Withhold any unit that lacks a unique, well-supported answer to
each question.

**First release recommendation** — Generate one complete reading set or one
reasoning problem at a time. Let the learner leave during generation, resume,
submit and review the evidence. This exercises the entire verification process
before paying for a timed section. Build longer forms from the same verified
units later. The brief requests a plan only. The routes, files and data structures
below are proposed changes.

## What the learner sees

1. **Choose practice.** Add a subject card to [LanguageSelectPage](../frontend/src/components/LanguageSelectPage.tsx)
   and a lazy `/leet/*` route beside `/math/*` in [App.tsx](../frontend/src/App.tsx).
   Keep this subject available independently of the vocabulary languages, their
   order and their availability. Under `frontend/src/leet/`, provide setup and
   recent sessions at `/leet`, generation progress at `/leet/jobs/:id` and practice
   or completed review at `/leet/sessions/:id`.
2. **Choose two settings.** Show **English / 한국어** and **Reading Comprehension / 언어이해**
   (RC) or **Logical Reasoning / 추리논증** (LR). Show the resolved format and
   unit size next to Generate. Default English to LSAT and Korean to LEET. Offer
   format, profile, set, skill, topic and difficulty in advanced settings.
   Mark a Korean LSAT or English LEET exercise as adapted. Changing language
   preserves an explicitly selected
   format and profile. Translate the controls, status and errors in
   [translations.ts](../frontend/src/i18n/translations.ts) for English, Japanese
   and Korean. Keep passages, choices and explanations in the practice language,
   even when the interface is Japanese.
3. **Generate once.** Show queued, writing, checking and ready states from the
   server. Offer Cancel and Back separately. Returning to a pending job resumes
   status checks. A withheld unit shows the shortfall and a clear reason, with
   an explicit option to start a new request. Never show a draft as a preview.
4. **Read and answer.** Keep the shared reading available while moving between
   its questions. Use adjacent reading and question panes when space allows.
   On phones, preserve reading position when switching panes. Render accessible
   tables, labeled passages, statement lists and five radio choices. Save by
   stable item ID, permit changes before submission, show unanswered items and
   confirm omissions. Keep focus, keyboard selection, touch targets and native
   safe areas consistent with [the shared study UI styles](../frontend/src/index.css).
5. **Submit the whole unit.** The server locks the attempt and compares indices
   against the frozen key. Show raw correct, incorrect and omitted counts. Only
   then offer the separate key with links back to the relevant text. This keeps
   an early explanation from helping with a later question. For `student_only`,
   complete all checks privately and return the student copy alone, without
   grades, explanations or a review endpoint that discloses the key.

## Turn the brief into a reproducible assignment

Use **ExamWriter.md** for writer instructions, **DesignGuide.md** edition 3
§§1–6 for task design, role boundaries and release criteria, and
**QuestionProfiles.json** v3.0 for position data. The worked examples in §7 are
editorial references. Do not reuse their content, copy released items, invent
citations or download exam papers at runtime. The optional Python controller is
outside the three attachments. Implement the workflow in the existing TypeScript
backend.

During implementation, put the exact profile data and separately versioned role
prompts under `backend/src/leet/assets/`. Record provenance and content hashes.
Extend the [backend build](../backend/package.json) to copy non-TS assets into
`dist` and test loading them from the [runtime image](../backend/Dockerfile).
Follow the [math prompt loader](../backend/src/math-prompt-loader.ts) pattern.
Pin the catalog, prompt, schema, rendering, policy and model versions on each job.
Keep earlier versions available to in-flight jobs or stop safely on a missing pin.

### Profile inventory and import tests

These counts come from the attached JSON. Treat each `(profile.id, q)` as a
template position. It contains no question text or answer. Validate unique IDs,
contiguous numbering, skill membership, set references, reading kinds and counts
at build time. Preserve the original order, optional length hints and minutes.

| Category | Profile | Questions | Structure to preserve |
| --- | --- | ---: | --- |
| RC | `LSAT_2022_04_RC` | 27 | 5 / 7 / 7 / 8, pair in set 3 |
| RC | `LSAT_2023_01_RC` | 27 | 5 / 8 / 8 / 6, pair in set 2 |
| RC | `LSAT_2025_04_RC` | 27 | 6 / 8 / 7 / 6, pair in set 2 |
| RC | `LEET_2026_U` | 30 | 10 triples, 8 supplements, 1 combination |
| RC | `LEET_2027_U` | 30 | 10 triples, 10 supplements, 3 combinations |
| LR | `LSAT_2025_04_LR1`, `LSAT_2025_04_LR2` | 25 each | Standalone arguments, dialogues and inferences |
| LR | `LEET_2025_T` | 40 | 37 combinations, 2 ordinary, 1 diagram |
| LR | `LEET_2026_T` | 40 | 30 combinations, 6 ordinary, 1 diagram, 3 completions |

Assert **141 RC + 130 LR = 271 positions**. Across both categories there are
177 direct, 18 supplement, 71 combination, 2 diagram and 3 completion positions.
The 36 negative flags cut across presentation types. Keep request `mode`, item
`mode`, `negative`, the task `cannot`, and evidence labels `DIRECT` or
`INFERENCE` separate. A direct presentation can require inference.

### Resolver in `backend/src/leet/`

- Accept a strict JSON request with `category` (RC or LR), `format` (LSAT or
  LEET), `language` (`en` or `ko`), `mode`, `profile`, `set`, `skill`, `topic`,
  `difficulty` (easy, medium, hard or mixed) and `output`. Map bilingual
  and legacy section names to RC/LR. Start with the form. Route later
  natural-language requests through the same resolver and show the interpreted
  settings before generation. Build bounded recent skill/topic history on
  the server. Do not trust a client-supplied plan.
- Resolve the profile first. Explicit category and format win over profile
  defaults. Select a compatible replacement on conflict and show the change
  before generation. Reject unknown IDs and impossible set/skill combinations
  before spending tokens. Language alone never invalidates a profile. With
  only a format, use English for LSAT and Korean for LEET. Default an empty
  assignment to English LSAT LR, mixed difficulty, `one_item` and
  `student_and_key`. Default RC to `one_set`.
- Take ordered tasks, polarity, presentation and single/pair requirements from
  the selected profile. A skill filter selects a matching RC set intact or one
  LR position. Without a profile use the guide §2 practice mix and rotate topics,
  skills and structures. Save the resolved positions and random seed. Specialize
  broad task tags before drafting. Label custom mixes as practice.
- Render LSAT choices A–E and LEET choices ①–⑤ from one-based indices. For LR,
  put the stimulus first in LSAT and the stem first in LEET. Keep printed labels
  out of stored choice text. Use language-specific length guidance, such as
  45–85 English words for a typical LSAT LR stimulus or 1,800–2,200 Korean
  characters including spaces for ordinary LEET RC prose. Pilot adapted timing
  separately. Never convert lengths mechanically between languages.

## Generate and verify one unit

Use a deterministic controller with typed state and fresh, stateless model calls.
Construct each payload from an allowlist. Treat topic text, quoted instructions
and all generated material as data. Never pass the entire job to a model.
Keep the writer prompt, reference guide, keys, anchors, previous reviews, logs,
other questions and shared conversation out of both blind review contexts.

| Stage | Input boundary and required result |
| --- | --- |
| Architect | Normalized assignment, ordered tasks and recent pairs only. Plan the skill, proof standard, competing propositions and the fact that distinguishes them. |
| Author | Plan structure, constraints, language, format and latest source defect. Write the source and a separate map of evidence locations. Exclude options, keys and discarded drafts. |
| Item engineer | Plan, source, anchors, format and latest item defect. Draft the expected answer first, then the complete item block, five parallel choices per item and private editorial records. |
| Code checks | Validate the rendered unit and editorial records locally before any paid review. Block invalid drafts and record advisory flags separately. |
| Blind solver | One printed problem including its visible source, displays, stem and options. Return a one-based choice or abstention, confidence, decisive citation and short justification. |
| Adversary | The same printed problem in a separate call. Assess all five options, identify every defensible best answer, report missing assumptions or ambiguity and classify defects as source or item. |
| Router | Only the controller compares both results with the intended key. The solver must choose the key and the adversary must find only that choice defensible. Reject any unresolved defect. |
| Polisher | Entire student copy only. Improve idiom and parallelism while preserving facts, scope, speakers, negations, numbers, labels, order and evidence references. |
| Final review and editor | Repeat code checks and both blind calls on every polished problem. Give the editor only the before/after student copies to check logic, rendering, order and clues between items. |
| Release | Reconcile final evidence, option verdicts and explanations. Atomically publish only the exact validated revision. Any subsequent edit invalidates approval. |

Run the solver and adversary concurrently per item with bounded concurrency
across the set. Neither sees the other's result. A confidence score or majority
vote cannot settle a disagreement. Use fixed instructions and strict schemas
per role. Keep public reasons concise and never request private reasoning.

### Evidence and local checks

- **Source sufficiency.** Assume general knowledge common across bachelor's
  degrees. Supply all deciding measurements, specialized mechanisms, fictional
  rules, priorities, exceptions and conventions. Label hypothetical findings
  and place them in the source. Include a complete text or table equivalent
  for diagrams. A `<보기>` case can supply evidence. Candidate judgments and
  other questions cannot supply missing facts.
- **RC.** Map each paragraph's role, speaker, stance and limits. Use distinct
  operations or evidence across the set, normally including both support types.
  For pairs distinguish mention, endorsement, rejection and silence. Require
  at least one comparison that needs both passages. Check genuine transfer
  by removing each source in turn. Test independent solvability and inspect
  the assembled set for hints, including after a single option changes.
- **LR.** Identify the conclusion, premises and intended gap, or define the
  possible states. Match the proof to the stem. Negate necessary assumptions,
  test consistency and entailment for sufficient ones, and compare the effect
  of competing observations for evaluation. For bounded finite problems use
  a validated declarative rule model, check it against the prose, enumerate
  feasible states and reject an empty set. “Must” requires all states, “could”
  at least one and “cannot” zero. A single counterexample defeats necessity.
  Withhold if a required formal check cannot run. Never execute generated code.
- **Editorial key.** Record item ID, one-based index, support type, precise
  sentence/rule/cell references and their content, decisive reason, closest
  rival and a concrete defect for each wrong choice. DIRECT preserves the
  stated claim and all qualifiers. INFERENCE identifies premises and the
  connecting relationship. For EXCEPT or omission use INFERENCE, establish
  four positive matches and identify the exception. Silence alone cannot
  prove contradiction. For combinations evaluate ㄱ, ㄴ, ㄷ and any ㄹ
  independently, store each verdict and reason, and derive the unique matching
  subset among five distinct subsets. Check the printed mapping again.
- **Contract and rendering.** Reject unknown fields, missing content, invalid
  references, wrong counts, repeated normalized options, out-of-range keys and
  mismatched labels. Check tables, units, diagram edges and blanks. If shuffling
  ordinary options after initial review, remap all dependent records before
  polishing and final review. Preserve natural numeric and combination order.
- **Choice cues.** Count non-space characters. Default to an item rewrite when
  both `keyLength / meanRivalLength > 1.25` and
  `keyLength - meanRivalLength >= 12` hold. Exempt very short,
  numeric, diagram and combination choices. Prefer improving rivals to removing
  necessary qualifications. Flag unusual English word or Korean character overlap
  and uniquely hedged answers for inspection. Account for names, detail tasks
  and deliberate scope differences. Make thresholds configurable and measure
  false positives by language and presentation. Keep flags out of blind calls.

### Repair and publication rules

| Finding | Controller action |
| --- | --- |
| Missing evidence, conflicting facts or ambiguous shared definition | Allow **one source rewrite**. Send only the latest source defect. Replace all dependent items and keys, clear every approval and start checks again. |
| Wrong key, ambiguous stem, tie, bad option, defective rationale or item cue | Allow **two item rewrites** for the unit in total. Rebuild the item block against the unchanged source. Repeat all checks. Solver disagreement alone does not diagnose a source defect. |
| Post-polish change in meaning, order, citations or hints | Route to the responsible stage using the same counters. Require fresh review even if polishing returned identical text. |
| Exhausted relevant counter | Discard and record the cause. Maximum four draft cycles including the original. No automatic replacement for a single-unit job. |
| Broken role contract, lost isolation, unavailable verification or exhausted infrastructure budget | End the run without publication. Keep a retryable transport failure distinct from a disputed answer. |

Persist both counters through polish, restarts and retries. If both source and
item defects occur, fix the source first and re-evaluate the rebuilt block. At
release, verify references against the final printed version. Compare each
explanation with the independently cited evidence and option assessments.
Have the engineer recheck the key against the final copy without review history
if semantic alignment is uncertain. Treat any required correction as a repair.
Hold unresolved flags for editorial inspection. Never change approved prose
on the way to the client.

## Backend and persistence

An eight-question pair requires **32 independent review calls** before any
repairs (eight questions × two roles × two passes). The ordinary
[LLM request budget](../backend/src/llm-budget.ts) is 180 seconds and ends
on disconnect. Run generation as a durable job so a closed browser or a
backgrounded iPhone does not lose work.

### API contract

Register `backend/src/routes/leet.ts` at `/api/leet` in
[Fastify](../backend/src/index.ts) with ESM `.js` imports. Use the existing web
cookie, mobile bearer, allowlist and extension-scope checks. Preserve the app's
[shared dataset](../docs/development-reference.md#authentication-google-oauth).
Keep internal worker authorization separate. Use [the typed client](../frontend/src/api/client.ts)
from a new `frontend/src/api/leet.ts`. Validate request and response shapes on
the server and test them against frontend fixtures.

| Proposed endpoint under `/api/leet` | Contract |
| --- | --- |
| `GET /options` and `POST /resolve` | Available formats, profiles and skills, then a cost-free normalized preview with warnings and unit size. Revalidate on creation. |
| `POST /jobs` | Accept assignment, preview version and operation ID. Return 202 with job ID and status URL. Replay identical operations and reject changed payloads under the same ID with 409. |
| `GET /jobs/:id` and `POST /jobs/:id/cancel` | Return safe stage, completed count, terminal reason or ready session ID. Reject late results after cancellation. |
| `GET /sessions` and `GET /sessions/:id` | Paginate recent activity including pending jobs. Return approved student material, saved selections and revision for a session. |
| `PUT /sessions/:id/answers/:itemId` | Accept an index 1–5 or clear, operation ID and expected revision. Validate item membership and open state. Return the saved revision without correctness. |
| `POST /sessions/:id/submit` and `GET /sessions/:id/review` | Commit once against the saved revision. Compute results on the server. Permit review only after submission and only for `student_and_key`. |

Use positive response allowlists, including on errors and status reads. Student
material contains directions, timing where applicable, visible sources, item
numbers, stems, displays and choices. Exclude private anchors, task/skill tags,
difficulty, source mappings, scoring flags, answer records and review history.
Render model text as inert data. Keep private fields off the wire and out of
the browser and native bundles.

### Durable execution and records

1. **Accept and dispatch.** In one Firestore transaction create a bounded
   `leet_jobs/{jobId}` record, operation receipt and dispatch intent. Use a
   dedicated Cloud Tasks queue and Scheduler recovery following
   [import dispatch](../backend/src/import-task-dispatch.ts) and
   [integration leases](../backend/src/integrations/tasks.ts). Add exact POST
   paths `/internal/leet/run` and `/internal/leet/reconcile` with OIDC issuer,
   audience and verified service-account checks. Never expose a general auth
   bypass. Run the emulator worker directly with a scripted model adapter.
2. **Advance one bounded stage or review batch per task.** Claim a lease and
   checkpoint by job, revision, stage, item and role. Call models outside
   transactions. Reject stale lease holders, late reviews and canceled results
   before committing the checkpoint and next intent. Reconcile expired leases
   and lost acknowledgments. Duplicate dispatches must not publish twice.
3. **Control spend.** Register `leet/<role>` mappings in
   [llm-features.ts](../backend/src/llm-features.ts). Use [callLLM](../backend/src/llm.ts)
   with pinned worker models, strict JSON schemas and per-attempt usage receipts.
   Select reasoning models for planning and review and strong native writers
   for prose. Set per-call byte and token limits, bounded transport retries,
   job-wide time and cost ceilings and a concurrency limit before enabling
   generation. Reserve budget transactionally before each call. Track uncertain
   usage after a crash. Extend the worker budget and deployment preflight in
   both deploy scripts, keeping stage deadlines within the
   [Cloud Run limits](../docs/cloud-run-cost-controls.md).
4. **Separate records.** Store plans, drafts including rejections and counters
   under `leet_generation`, independent results and defect codes under
   `leet_evaluations`, and private keys under `leet_keys`. Link by run ID,
   unit ID, revision and content hash. Keep long records in bounded child
   documents. Define retention for rejected drafts and restrict access to
   internal records. Exclude credentials, private reasoning and full prompts
   from operational logs.
5. **Publish and resume.** Atomically link an immutable approved copy and
   matching private key to `leet_sessions/{id}` and mark the job ready. Keep
   attempts, receipts and answers separate from generation. Validate the
   version on every write and preserve completed history through profile or
   prompt updates. No word, grammar, A/B, mixed-quiz or textbook migration.
6. **Handle interrupted answers.** Add a dedicated domain to the serial
   [answer outbox](../frontend/src/utils/answerOutbox.ts). Apply edits in order,
   advancing the expected revision on acknowledgment. Submit only after pending
   edits succeed. Reuse operation IDs on transport retries, preserve the unsynced
   warning and refetch after [authenticated resume](../frontend/src/auth/context.tsx).
   Keep 401 reauthentication, 404 missing session, 409 conflict and retryable
   outages distinct. Never overwrite a conflicting attempt silently. Keep only
   display preferences in localStorage.

## Delivery sequence and acceptance tests

Build each stage against fixtures before enabling paid generation. The first
four stages deliver the proposed single-unit release.

| Stage | Work and exit test |
| --- | --- |
| 1. Catalog and rendering | Implement catalog validation, request resolution, strict contracts and a canonical printed representation. Resolve all nine profiles in both languages. Check all five presentation types, invalid set IDs, negative polarity and disclosed profile substitutions. Verify that the UI and blind calls receive equivalent visible text and label mappings. |
| 2. Controller | Script each role in offline tests. Check every role's allowlist and fail if either blind call sees another item. Inject duplicate choices, missing anchors, solver disagreement, abstention, a tie, a broken combination, an impossible model, changed negation, a stale citation and a cross-item hint. Assert that blocked drafts never reach reviewers and disputed units never reach learners. Exhaust repairs across polishing and restart. |
| 3. Jobs and sessions | Use Fastify injection and the Firestore emulator. Simulate duplicate starts, worker death, lease expiry, conflicting writes, lost responses, cancellation and exhausted budgets. Assert one release, replayable submit and no key leakage through status, history, errors, early review or student-only output. Test invalid OIDC tokens and disabled infrastructure. |
| 4. Learner flow | Add Playwright coverage for all four language/section choices and both adapted examples below. Exercise back navigation, reload, slow or failed saves, correction, omission, submit and review. Check 320, 390, 768 and 1280 px, keyboard access, long Korean text, a paired source and a table. Test foregrounding and VoiceOver on iPhone. Keep existing subjects and quiz flows working. |
| 5. Pilot and expand | Sample approved and rejected units with English and Korean readers. Resolve ambiguous keys and measure cost, latency, discard and post-polish failure rates by language, format, category and skill. Expand to timed forms only after confirming quality and resource limits. |

### Two fixtures from DesignGuide §2

| Assignment | Required outcome |
| --- | --- |
| Korean RC, LSAT, `one_set`, `LSAT_2025_04_RC`, set 2, mixed difficulty, museum labels and visitors | Preserve the A/B pair and all eight tasks in Q7–14 order. Use Korean prose, A–E and an adapted label. A change to either reading invalidates all eight approvals. |
| English LR, LEET, `one_item`, `LEET_2026_T`, skill `rules`, medium difficulty, archive access | Pin the test selection to Q1 (`classify`, combination). Use English, stem first, ①–⑤ and an adapted label. Derive the answer from individual judgments and explain the mapping. |

Also test ordinary English LSAT LR and Korean LEET RC without advanced settings.
For a bilingual adaptation of the same problem, verify each copy independently
and compare the supported one-based indices. Never translate an approval.

### Verification and rollout

- Put pure controller tests in `backend/src/leet-*.test.ts` so the current
  top-level test glob runs them. Add dedicated route and emulator scripts in
  [backend/package.json](../backend/package.json) for the new suites. Run them
  with scripted providers. Exercise a local end-to-end job using the
  [emulator workflow](../README.md#local-development--verification) and a
  local LEET worker. Keep any live model pilot separate and cost-bounded.
- Run the [repository verification commands](../AGENTS.md#verification),
  including frontend type checking and mixed-quiz regressions after changing
  the outbox. Add `npm run test:browser --prefix frontend`, a runtime asset
  check and `git diff --check`. Document the new API, worker setup, model
  settings, recovery and retention in the README and development reference.
- Gate new generation server-side. Provision and verify the queue, worker
  identity, scheduler, indexes and model settings before enabling it. Deploy
  backend support before exposing the card, then verify the web and
  [signed iPhone flow](../docs/ios-personal-app.md). On rollback stop new
  jobs, drain or cancel pending work and keep approved history readable.

## Longer practice and calibration

Keep `section` and `full_exam` behind a separate release switch. Assemble whole
RC sets and independent LR units with a finite replacement reserve. Check
duplicates, cross-unit clues, counts, labels and timing before starting the
clock. Report any shortfall and withhold incomplete simulations. For a focused
RC `one_item` drill, retain the full source and applicable supplement. Keep
unscored flags server-side and report practice results only.

| Simulation policy | Assembly |
| --- | --- |
| LEET objective practice | Use the guide's 30 RC questions in 70 minutes and 40 LR questions in 125 minutes. The U and T profiles span different academic years. Disclose a mixed-year simulation. |
| LSAT through June 2027 | Use four 35-minute sections in varied order. Score one RC and two LR sections and generate a fresh unscored RC or LR section. |
| [LSAT from August 2027](https://www.lsac.org/lsat-will-look-little-different-starting-august-2027) | Start with 40 RC questions in 52 minutes, including 13 unscored questions across two readings. Follow with two 32-question LR sections of 45 minutes each, seven unscored per section. Allow a 10-minute break between sections. |

Version timing by the selected simulation date independently of the profile.
Leave optional writing to a separate rubric-based workflow outside the two
objective sections. Keep difficulty provisional. In a human pilot, track
proportion correct, median time, omissions, choice frequencies and individual
judgment errors. Review unused distractors and correlations with the remaining
test when the sample permits. Recheck revisions with new readers. Model
agreement cannot establish official score equivalence or calibrated difficulty.
