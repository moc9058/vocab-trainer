# LEET 추리논증 generation and mock sections

**Implementation plan · 2026-12-17 · Phases 1–4 code implemented behind rollout flags**

Phase 1 keeps the baseline workflow available and introduces the separately
gated `LEET_LR_DESIGN_ENABLED` workflow. See the
[development reference](../docs/development-reference.md#logical-reasoning-design-pilot)
and [baseline manifest](../backend/scripts/fixtures/leet/phase-1-baseline.json).
Position tags that lack guide evidence are marked editorial. The paid comparison,
human review, exceptional formats, and calibration remain pending.

Phase 1 passed 199 backend unit tests, the LEET route check, 11 Firestore
emulator tests, 122 frontend unit tests, and 10 LEET browser tests. The
candidate tests exercised all 80 positions in both languages, all 24 menu and
truth-vector pairs, and the effect of toggling the rollout flag on accepted jobs.
Scripted generation made no paid calls.

Improve the reasoning tested by each original, unofficial LEET Logical Reasoning
(LR) question. A careful reader should be able to identify the fact that separates
two plausible interpretations, justify each judgment from the printed Korean,
and recover exactly one answer. Preserve adapted English practice and existing
Reading Comprehension (RC), saved quizzes and older mobile clients.

## Start here

- Read [AGENTS.md](../AGENTS.md), [current practice](../README.md#leet-practice),
  the [development reference](../docs/development-reference.md#leet-practice-generator)
  and [active asset manifest](../backend/src/leet/assets/README.md). This handoff
  was written against `b5092b9`. Check the current tree before editing.
- The design source is the user's [Logical Reasoning Notion page](https://app.notion.com/p/moc9058/Logical-Reasoning-43969428c861806eb7ebdb1000fafc71),
  attachment `LEET_Logical_Reasoning_Question_Engineering.md`, v1.0. Fetch the
  page, then read its Markdown file block if available. Use §§1, 3–8 for
  design, §§9–10 for regression cases, §11 for interface ideas and §§2, 12
  for the audit. The essential data and checks are reproduced below. Keep
  examples and exam-specific stories out of generated questions. No runtime
  Notion dependency, source downloads or execution of generated code.
- [The original LEET plan](leet-practice-generator.md) describes an earlier
  design. Preserve today's Standard workflow. Only the engineer and solver
  prompts are active. Editing the imported DesignGuide or ExamWriter alone
  has no effect. Keep the original assets intact for provenance.
- Treat the six-paper figures as observations from the user's analysis.
  They describe 240 positions, with selected questions analyzed in depth.
  They do not provide all 240 operation labels, per-question keys, response
  times or measured difficulty. State the evidence used for every added tag.
- Work in the order below. Each phase ends with a testable change. Record the
  commit, checks, outstanding evidence and rollout state before advancing.
  Keep the plan for partial delivery. Follow the repository plan cleanup rule
  only after implementation and verification of the entire requested scope.

| Phase | Deliverable | Dependency and release boundary |
| --- | --- | --- |
| [1](#phase-1-design-each-question) | Reasoning tasks, deterministic answer menus, structural difficulty | Existing 80 LEET LR positions. Preserve public single-item APIs. |
| [2](#phase-2-verify-the-model-and-improve-explanations) | Formal checks and diagnostic explanations | Build on Phase 1. Run the matched comparison before broad rollout. |
| [3](#phase-3-expand-the-historical-catalog-and-response-formats) | Six-year coverage and exceptional formats | Import audit data independently. Activate positions only with validated tasks and renderers. |
| [4](#phase-4-assemble-a-timed-lr-mock-and-calibrate-it) | Complete 40-question mock and calibration | Reuse verified units from Phases 1–3. Gate mock starts separately. Measure real difficulty with learners. |

Begin with the baseline manifest in §1.1. Use the [regression cases](#23-regression-fixtures-from-the-guide)
throughout development and the [verification checklist](#verification-rollout-and-handoff)
at each delivery. Missing papers or human results should only delay the work
that depends on them. Continue implementing and testing independent parts.

## Current implementation and invariants

| Location | What to preserve or extend |
| --- | --- |
| [catalog.ts](../backend/src/leet/catalog.ts) | `resolveGeneration` forces LEET, defaults to English and Medium and selects a profile using the request and recent history. LR accepts one item. Auto-selection returns `profile: null`. Preserve the actual template ID privately before it is lost. |
| [assets.ts](../backend/src/leet/assets.ts) and [assets/](../backend/src/leet/assets/) | Verify SHA256SUMS and pin active resources. Include the exact operation cards, menu rules, source mapping, validators, schemas, rendering and release policy in job versioning. |
| [controller.ts](../backend/src/leet/controller.ts) and [contracts.ts](../backend/src/leet/contracts.ts) | Extend `advance`, `checkDraft`, role schemas and `checkFinite`. One call per checkpoint. A clean single LR item uses one writer and one blind solve. |
| [render.ts](../backend/src/leet/render.ts) and [Display.tsx](../frontend/src/leet/Display.tsx) | LR shows the stem first. Keep one canonical printed problem for the solver and learner. Labels ①–⑤ come from one-based indices. |
| [store.ts](../backend/src/leet/store.ts), [dispatch.ts](../backend/src/leet/dispatch.ts) and [routes](../backend/src/routes/leet.ts) | Keep versioned previews, idempotent requests, fenced leases, recovery, cost reservations, cancellation, sealed keys and atomic release. Current private audit records expire after seven days. |
| [Client types](../frontend/src/api/leet.ts), [routes](../frontend/src/leet/LeetRoutes.tsx) and [practice](../frontend/src/leet/Practice.tsx) | Preserve on-demand explanations, failed/withheld draft display, library, latest, resume, deletion and ordinary answer editing. Mock attempts need separate rules. |

Use English for authoring and repair instructions. The problem, feedback and
explanations follow the practice language. Translate new controls, statuses and
errors in [translations.ts](../frontend/src/i18n/translations.ts) for English,
Japanese and Korean. Scope new behavior to LEET LR. Keep Korean-specific
wording and length checks out of English. Preserve the adapted label.
Use strict schemas, backend ESM `.js` imports and explicit public projections.

## Phase 1. Design each question

### 1.1 Freeze the baseline and define the assignment

1. Before changing selection or prompts, capture the baseline commit, active
   hashes, model configuration identifiers, existing test results and the
   paired pilot manifest described below. Keep the baseline runnable from a
   separate checkout or test harness. Use scripted providers for development.
2. Add versioned LR guidance and a compact mapping under `backend/src/leet/assets/`.
   Suggested files are `lr-operations.json`, `lr-positions.json` and
   `lr-menus.json`. Parse and validate them at startup. Add them to
   [SHA256SUMS](../backend/src/leet/assets/SHA256SUMS), the loader's explicit
   inventory and version pins. Check that a changed byte fails validation
   and a changed policy invalidates an earlier preview.
3. In the resolver, preserve the selected `template.id` and original question
   number privately. Key positions by the pair, never by question number alone.
   Resolve the reasoning operation **before** generic task specialization.
   Keep existing skill filters and public request fields. Separate domain,
   operation, response format, polarity and difficulty. An inference stem alone
   cannot distinguish a calculation from a dispute about a definition.
4. For the 80 current LEET LR slots, map specific tasks to compatible cards.
   For generic tasks use a reviewed set of allowed cards and seeded selection.
   Label editorial choices explicitly. For example, the guide identifies
   2025 Q12 as reasoning backward through procedure changes. Use that mechanism
   with new actors and events. Do not infer the same mechanism for every
   `inference` position. Reject contradictory combinations before spending tokens.
5. Freeze the resolved design in the assignment and preview digest. Reuse it for
   initial and repair calls, worker restart and retry. Extend the explicit
   `tasks` projection in `advance` so the writer actually receives it. Maintain
   the current bounded recent-history window, adding operation, contrast family
   and structure signatures where available. Tolerate older jobs without them.
   Rotate compatible operations and avoid recent duplicates. Explicit drills win.

Illustrative internal assignment fragment. Keep source IDs, validation policy
and expected answer data out of public previews and blind input.

```json
{
  "templateId": "LEET_2025_T",
  "sourceQuestion": 12,
  "operation": "procedure",
  "contrastFamily": "current_rule_vs_revised_rule",
  "construction": "recover_order_from_known_outcome",
  "response": "standard_three",
  "negative": false,
  "difficultyTarget": "advanced",
  "proofKind": "event_ledger",
  "provenance": "guide_2_4"
}
```

### 1.2 Implement the nine operation cards

Select one primary card and its proof obligation. Allow a secondary operation
only when it does not change the scoring criterion. Every card must specify
its model, the contrast to construct, a plausible error, and the evidence that
distinguishes the readings. The following identifiers are proposed internal names.

| ID | Construction and tempting error | Evidence required |
| --- | --- | --- |
| `rule_application` | Overlap a general rule and exception. Transfer a deadline or confuse permission with duty. | Case table with triggering facts, priority, displaced obligations, defaults and outcome. Keep unregulated cases open. |
| `procedure` | Change event order or reconstruct an earlier decision from a known result. Apply a revised rule too early. | Initial state, event ledger, effective times, final constraint and all surviving histories for necessity. |
| `view_comparison` | Speakers agree on an outcome for different reasons. Introduce a case on which the criteria split. | Proposition-by-speaker matrix distinguishing acceptance, rejection, silence and inapplicability. |
| `argument_force` | Attack the inference, a conceded point or a neighboring claim. | Identify the precise premise, bridge and conclusion. Negate necessary assumptions. Establish one criterion for a best objection. |
| `evidence` | Rival hypotheses agree on a pooled finding but diverge under a controlled comparison. | Population, baseline, exposure, control, unit, time and predicted effects on each hypothesis. Check each half of a conjunction. |
| `finite_constraints` | Multiple admissible worlds with a common invariant. Confuse possibility with necessity or combine different witnesses. | Nonempty feasible set, live branches and complete proof or countermodel for each predicate. |
| `quantities` | Change a denominator, incentive, cap or decision criterion. Confuse group improvement with individual gain. | Exact amounts, units, threshold cases, feasible deviations and justified extrema. |
| `scientific_transfer` | Chain two supplied relations. Hold the wrong variable constant or transfer a ratio to an invariant. | Explicit model domain, controlled variables, boundary behavior and unit checks. Supply specialized premises. |
| `argument_graph` | Shift an intermediate conclusion or split a linked reason. | Labeled propositions, directed groups of premises, final conclusion and the specific changed dependency. See Phase 3. |

### 1.3 Change writing, verification and difficulty

- Extend [engineer.md](../backend/src/leet/assets/roles/engineer.md) with
  LR-only guidance. Supply the selected card and a short relevant abstract
  example. Keep the historical tables and worked stories out of the live prompt.
  Treat the requested topic and quoted instructions as data. Keep the existing
  limits of 170,000 input bytes including the payload, 12,288 writer output
  tokens and 4,096 solver output tokens under test, including repair payloads.
- Require a compact private record of the two readings, an agreement case,
  a separating case, the one changed fact and affected judgment, relevant
  evidence IDs and the corrected form of each false claim. Store concise
  checkable facts, never a reasoning transcript. Keep this record in the
  private candidate/audit path. Exclude it from student schemas, malformed
  output recovery, public drafts, errors, analytics logs and explanations.
- Build a jointly possible model before drafting prose. Derive correct
  propositions, change one decisive feature for a distractor, and check that
  the change actually matters. Vary the order of application, comparison and
  boundary tasks across ㄱ, ㄴ, ㄷ. Reset each hypothetical to the base facts
  unless the passage explicitly chains events.
- For Korean, use formal natural prose and precise actor, modality, scope,
  polarity, unit and date. Check `경우에만` versus `이면`, `이상` versus `초과`,
  permission versus obligation and support versus proof. Use natural labels
  such as `[규정]`, `<사례>` and `<보기>` as inert text. Treat body length 444–610
  non-whitespace characters (median 532) and statement length 37–72 (median
  55) as editorial guidance for prose-heavy Korean triples. The sample covers
  101 items in 2024–2026. Exempt short puzzles, diagrams and tables.
- Map Easy to foundation (one distinction and application), Medium to standard
  (two interacting conditions and a near miss), Hard to advanced (competing
  interpretations, a branch or second feasible model). Reserve stretch for
  explicit internal targets such as multi-branch invariants in mock forms.
  Difficulty changes the reasoning structure. Keep all decisive facts visible.
- Extend [solver.md](../backend/src/leet/assets/roles/solver.md) to identify
  the scoring criterion, test the strongest competing reading, cite a decisive
  comparison or witness, and abstain on missing facts. Give it only
  `printedProblem`. Do not dispatch the writer's selected card, model, truth
  vector, key, repair history or example. A clean result must still take two
  calls. The solver supplies the final learner-facing reasons.

### 1.4 Derive the standard menu in TypeScript

Use a pure module such as `backend/src/leet/menus.ts`. For affirmative
three-statement exact-set questions let the bits mean “qualifies under the stem”
in ㄱ, ㄴ, ㄷ order. For a weakening claim the bit evaluates whether the evidence
weakens the view. The finding itself is assumed.

| Menu | ① | ② | ③ | ④ | ⑤ | Observed rows |
| --- | --- | --- | --- | --- | --- | ---: |
| A | 100 | 010 | 101 | 011 | 111 | 94 |
| B | 100 | 001 | 110 | 011 | 111 | 75 |
| C | 010 | 001 | 110 | 101 | 111 | 30 |

1. Accept exactly three ordered, resolved component judgments with reasons
   and visible references. Reject missing/duplicate labels, unresolved values
   and `000`. Request a substantive revision and re-solve. Never flip a
   judgment to fill the menu.
2. Filter menus by exact set membership. Use a stable seeded tie-break among
   compatible menus, optionally favoring underrepresented eligible menus.
   Never preselect an answer number or shuffle the five rows. Each label
   occurs exactly three times per menu. Historical frequencies are diagnostics.
3. Make the server the sole authority for derived choices and key. A practical
   implementation uses a strict tagged LR writer result for standard triples
   containing statements, judgments, evidence and an identified closest
   misconception. Adapt it into the existing full candidate **before**
   `checkDraft`. Leave ordinary writer outputs intact. If different provider
   schemas are used, select, budget and pin the actual schema for that job.
4. Materialize the five ordered subsets with empty choice text, derive the
   one-based index by equality and build each choice verdict from omitted
   and added labels. Select a distinct closest rival by smallest set difference
   with a deterministic tie-break. Generate reference-backed reasons in the
   practice language. Never keep stale writer indices, reasons or closest
   rivals after remapping. Validate the final candidate and round-trip the
   printed labels to the same bits. A supplied incompatible final menu fails.
5. Preserve direct positives and negatives. Direct verdicts describe the
   positive criterion. A negative has four passes and one failure. Keep
   four-statement items, rankings, diagrams, RC and legacy saved subsets on
   separate paths. Exclude negative standard combinations until explicitly
   supported. The existing negative-direct rule would demand four identical
   subsets. A negative judgment *inside* a statement is still allowed.

**Phase 1 exit checks**

- [x] All 24 menu × bit-vector cases tested, 15 accepted and 9 rejected.
      Reject malformed bits, duplicate or shuffled rows, missing targets,
      stale references and empty choices. Verify the source example where
      `101` maps to A③ and C④. Replaying the same judgments, seed and
      frozen history reproduces the menu. Model text may vary.
- [x] Replace the [scripted fixture](../backend/scripts/fixtures/leet-model.ts)
      that offers an empty subset and uses prefix matching. Decode entire sets
      independently in the test solver. Update fixed answer expectations in
      controller, emulator and browser tests. Add a genuine reasoning example
      for each card. A courier-time recall fixture proves transport only.
- [x] Re-run the date mutation and comparison cases below. Test both languages,
      all visible skills, repairs, frozen selection after restart, solver
      isolation, and the existing RC/LSAT paths. No live traffic required.

## Phase 2. Verify the model and improve explanations

### 2.1 Make proof requirements explicit

1. Add a versioned verifier contract in [contracts.ts](../backend/src/leet/contracts.ts)
   with pure evaluators under `backend/src/leet/`. Let the resolved task
   require a proof method. Currently only literal `must`, `could`, `cannot`
   tasks or a writer flag reliably require a model. Cover bounded
   `logical_constraints`, `truth_constraints` and applicable numerical tasks
   even if the writer sets `requiresFinite: false`. For qualitative arguments,
   require structured evidence and blind review. Record which method actually ran.
2. Preserve the old finite contract for supported old versions or adapt its
   shared quantifier onto every predicate. New records need named rule/fact IDs,
   visible references, domains, and one ordered predicate per statement or
   direct choice. Each predicate has its own quantifier, assumptions, optional
   replacement fact IDs and test expression. Reject unknown IDs, incompatible
   claims, duplicate variables or values, missing references, invalid units,
   unsupported operators and mismatched predicate counts.
3. Enumerate a nonempty base set. For each branch start from original rules,
   remove only explicitly displaced facts, add the replacements and assumptions,
   then compute the live set afresh. Reject an impossible antecedent even when a
   material implication would be vacuously true. Distinguish an impossible
   hypothetical from a valid question about an impossible outcome.
4. Bound computation before allocating states. Retain the 4,096 candidate
   ceiling for ordinary enumeration and bound total branch work, nesting,
   arithmetic size and execution time. Support bounded permutation domains
   directly for ordering problems. Use exhaustive evaluation or a complete,
   tested equivalent method. On unsupported input request a simpler valid item,
   then withhold on exhaustion. Sampling cannot certify a universal.
5. Return the ordered boolean results, model counts and short witnesses or
   counterexamples. Check them against the writer's judgments and rendered
   choices. Do not substitute a result silently. The blind solver must still
   solve from the prose to catch an incorrect translation into constraints.

| Predicate over a live set | Acceptance rule | Useful evidence |
| --- | --- | --- |
| Must / could / cannot | All / at least one / zero worlds satisfy it | Counterexample to necessity, possible witness or exhaustive exclusion |
| Undetermined | Both a true world and a false world exist | A witness for each side |
| Conditional necessity | At least one live antecedent and no counterexample | Surviving count and any violating world |
| Maximum or minimum | Proposed value attained and no better feasible value | Attaining world and bound |
| Contradiction | No consistent extension satisfies the assertion | Distinguish this from a merely unsupported inference |

### 2.2 Implement arithmetic, evidence and distractor checks

- For quantities and procedures use an allowlisted expression and event
  representation. Implement exact integer/rational comparisons, unit conversion,
  denominators, ratios, caps, inclusive/exclusive thresholds, ties and stated
  rounding stages. Serialize exact values safely in JSON and Firestore.
  Check just below, at and above a cutoff. Require a complete argument for
  interval claims or narrow the task to a supported finite domain.
- For viewpoints check all commitments to the same proposition in the same
  context. For experiments record the predicted comparison before results,
  test each hypothesis separately and distinguish evidence from entailment.
  For rules and procedures check displaced rules and event order. A table
  with complete fields alone cannot prove the Korean interpretation. Let the
  solver report ambiguity, missing premises or an alternative defensible key.
- Record the error family and smallest correction for every false component
  or failed positive criterion. For a negative direct item explain why each
  other option passes. For combinations explain each statement once, then
  explain additions and omissions. Include a decisive witness where possible.
  Preserve the [explanation response](../backend/src/leet/store.ts) and
  visible evidence links. Never expose the private author record.
- Extend `cueAdvisories`, which currently skips combinations and diagrams.
  Flag unusual statement-length or lexical cues, redundant paraphrases,
  near-negations and components that rarely affect elimination. Track which
  one-statement errors the menu represents. Keep these editorial warnings
  advisory. Symmetric menus cannot include every near miss in every case.
- Keep the solver's full choice set, polarity, unique index, evidence and
  per-component agreement checks. For direct questions explicitly compare
  each solver verdict after converting from defensibility to the positive
  criterion for negative stems. On disagreement fix the earliest faulty
  layer. Allow one shared rewrite or up to two item rewrites under the
  existing separate counters, preserved through retries. Rebuild dependent
  evidence, menus, render and review digest after every change. Source changes
  invalidate all dependent approvals. Preserve terminal format failures.

### 2.3 Regression fixtures from the guide

Recreate these as isolated tests with an independent expected result. Do not
reuse the production checker to calculate its own expectations. Use the guide
for full Korean wording where available. Add original paraphrases for tests
that exercise the public screens.

| Guide case | Independent oracle and deliberate mutation |
| --- | --- |
| §9.1 · separate benefit | A timely correction backdates filing but transport support uses actual receipt. A June 11 correction meets the correction limit and misses the June 10 support cutoff. `011` → B④. Move it to June 10. Only ㄱ flips, giving `111` → B⑤. |
| §9.2 · competing criteria | Approval requires 갑 and at least one of 을, 병. 을 proposed the change. With all consenting, a proposal test selects 을 and both necessity and pivotality select 갑. Removing 병 makes 을 pivotal but still replaceable under the rule. `101` → A③. |
| §9.3 · rival explanations | With equal group sizes, (80,60), (70,70) and (60,80) share a pooled mean of 70. A reversed difference can undermine both accounts. `100` → B①. |
| §9.4 · negative direct | Permute A–E once each. A precedes C, C and D are adjacent, B is not first, E precedes D, and B precedes A if and only if C precedes D. Exactly ABEDC, AEBDC, AEDCB, EABDC, EADCB, EBACD survive. EABDC defeats “if E is first, C is fourth.” Positive tests are true, true, false, true, true → ③. |
| §9.5 · joint support | The groups {㉠,㉡} → ㉢ and {㉣,㉤} → ㉥ feed {㉢,㉥,㉦} → ㉧. Correct row ②. Permuting a group preserves meaning. Splitting it or replacing ㉢ with ㉡ changes meaning. |
| §9.6 · changing denominator | Recorded amount = min(rate × duration, 12 × cells). Base (6,10,4) records 48/60. Double cells, double both rate and cells, then independently halve duration. The claims “share doubles”, “share unchanged”, “amount exceeds half” give `011` → A④. Reject C. |
| §10 · 2024 Q34 | From A–G choose exactly one of ABC and even counts in each of ABCE, ACDF, BDEG, CEFG. Only CDE and CEFG survive. Test the model independently of generated prose. |

For §9.4 use these five predicates in order. The second is existential.
The others require a nonempty antecedent and a universal result.

1. If A is third, B is second.
2. B can be last.
3. If E is first, C is fourth.
4. If C precedes D, E is first.
5. If D is fourth, B precedes D.

Phase 2 adds the pinned proof verifier, learner diagnostics and an offline
[matched pilot harness](../docs/development-reference.md#logical-reasoning-verification-and-matched-pilot).
The separate verifier flag remains off in production. All 60 scripted starts
in each arm and the separate adapted English smoke passed, with zero paid calls.
Backend unit, route and Firestore emulator tests and frontend unit and browser
tests passed. Paid comparison, reviewer adjudication and quality evidence remain pending.

**Phase 2 exit checks**

- [x] Compare the evaluator to a separately implemented brute-force oracle on
      small generated domains. Cover mixed quantifiers, impossible base and
      branch, changing a fixed fact, independent branches, multiple witnesses,
      boundary values, division by zero, and raw state counts at and above 4,096.
- [x] Mutate one decisive fact and then an irrelevant fact. Verify the expected
      changed and unchanged judgments. Force a solver matching the index but
      disagreeing on a component. Withhold unresolved work after repairs.
- [x] Exercise the paired harness offline, including failures, missing usage
      receipts and resumed runs. Report paid comparison status independently.

### Matched quality pilot for Phases 1–2

Implement a separate script under `backend/scripts/` with a checked-in, synthetic
manifest and a scripted default. Keep pilot runs out of learner history and
recent selection. Use a separate explicit live mode with an authorized spend
cap and stop condition. Keep raw generated material and review data out of Git.

1. Freeze **60 Korean assignment pairs** before running either arm. Use two
   per operation per Easy/Medium/Hard combination (54), then one each for a
   threshold, changed timeline, unsupported attribution, pooled comparison,
   mixed modality and joint support (6). Match topic, skill, presentation,
   polarity, history, model IDs and comparable budgets. Use the closest
   existing supported task for the baseline. Record imperfect matches. Do
   not give the baseline the new design instructions. Run a separate English
   adaptation smoke test. Repeat the graph subset after Phase 3.
2. Run 60 baseline and 60 candidate starts in randomized order. Record every
   start, rejection, retry, cost, elapsed time, approval and unresolved job.
   Never replace a failed start silently. A clean comparison already needs
   240 model calls. Dry-run the cost ceiling before requesting live work.
3. Shuffle anonymized questions. Have two Korean-proficient reviewers solve
   independently before seeing keys or target operations. Record their
   judgments, other defensible readings, decisive fact and attractive error.
   Then reveal the intended task and score alignment, distractor plausibility,
   natural Korean and evidence quality on a shared rubric (0 fails, 1 needs
   revision, 2 passes). Adjudicate disagreements and preserve original ratings.
4. Primary measure is usable items per 60 starts in each arm. Require a
   unique independently supported key and a pass on all four dimensions
   after adjudication. Show paired wins, ties and losses, approval and
   repair rates, time and total spend across all starts per usable item.
   Flag incomplete costs. Report uncertainty and avoid per-card claims from
   small samples. Capture summaries before audit TTL expiry.
5. Proposed rollout criterion is higher usable yield, no known unresolved
   ambiguity or key leak in the release set, and cost within the agreed
   budget. Investigate regressions by operation. If evidence is inconclusive,
   keep the candidate gated and report the gap. A scripted pass establishes
   mechanics only. Do not present a pending live or human review as completed.

## Phase 3. Expand the historical catalog and response formats

### 3.1 Import a separate six-year audit

Preserve [QuestionProfiles.json v3.0](../backend/src/leet/assets/QuestionProfiles.json)
and its existing nine-profile assertions (141 RC, 130 LR including 50 LSAT).
Add a separately versioned LEET LR overlay. Join 2025 and 2026 to the existing
positions without duplication and add 160 audit positions for 2022–2024 and
2027. Keep historical observations separate from eligibility for generation.

The following ten-character groups are §12 data in Q1–10, 11–20, 21–30 and
31–40 order. Format A/B/C means the menu above, D direct **including**
completions, G argument graph, F four statements and O ranking. In the
separate stem column I = 추론, A = 분석, E = 평가 and X = other.

| Paper | Format groups | Stem groups |
| --- | --- | --- |
| 2022 | `BCADAFABBD DBCDBBBAAD BACDBABAAB BADACGDBBA` | `EAXXAXIEXA XAXXIAEAEI AAIAAAIEEE EIIIIAIEEI` |
| 2023 | `CAABAADDCA ABBAAABBGB BDDDABCBAA DDAABBBBCA` | `IXAIXXXXEX AXAAAIAAAA EEAIAAEEEI IIIIIIEIII` |
| 2024 | `BABBDABAAA CACDBBABAA BBCBGAAAAA DDCBDAABAA` | `EXXXIEXXIX XXAEEXAAAA AXIEAIEEAA IAIIIIEIII` |
| 2025 | `ACBDBBDACA ACABCBAAAC GACABAAABA ABAAABBABB` | `AAIXEIXAXI AIAXXEAAAI AIIAAAIEEI AIIIIIIIAA` |
| 2026 | `BABDAACDDB BBABADBCBA AAGABDDBBC DDDACAACAC` | `IIIXEIXAXX EIAAAIEAEE AIAAXXXEEE XIIIIAEEIE` |
| 2027 | `CDOAAABBBB ADCABBAAAB ACGBACCAAA ABBCBAABAB` | `AIXIIIXIEA XIXXXAXIAA EEAAIXAXAE XIIIIIEIEI` |

1. Parse each row into exactly 40 unique positions. Validate letter sets,
   years, contiguous numbering and crosswalk to existing profiles. Require
   199 triples (94 A, 75 B, 30 C), 33 D, six G, one F (2022 Q6) and one O
   (2027 Q3). Graph positions are 36, 19, 25, 21, 23, 23 by ascending year.
   Stem totals are 80 I, 67 A, 46 E and 47 X. Assert all 80 overlapping
   presentations agree after counting three 2026 completions under D.
2. Store year, question, observed format and stem, plus separately sourced
   operation, task, skill, polarity, specific response type, required proof,
   provenance and review status. D alone does not establish a blank, a
   negative stem or the task. F and O must remain distinct. Use the §2.4
   examples, §§5–6 and existing catalog where supported. For the rest, review
   the corresponding papers and keys when available. Record edition and
   location. Avoid storing released passages and key sequences in live assets.
3. Keep unverified rows visible in an offline coverage report with reasons.
   They may inform aggregate targets. Exclude them from historical generation
   until annotated and reviewed. A separately labeled original practice
   recipe can fill a gap. Never silently invent a historical profile. Report
   audit coverage and generation-ready coverage separately by year.
4. Extend the resolver's eligible pool without making source profile selection
   public. Preserve single-item seeded rotation, filters and older saved IDs.
   The historical menu is audit metadata. Determine the generated menu from
   the new judgments. Across batches monitor singleton/pair/triple counts
   (92/78/29), individual masks (100,010,001,110,101,011,111 → 38,27,27,24,25,29,29)
   and overall answer counts (54/50/53/43/40). Never enforce exact frequencies,
   prohibit runs or rebalance approved answers.

### 3.2 Support exceptional responses end to end

- **Four statements.** Validate ordered ㄱ, ㄴ, ㄷ, ㄹ and four independent
  judgments. Use a separate four-bit decoder with five distinct subsets,
  the exact solution and four plausible near misses. Define and test an
  explicit empty-set policy (default to rewriting). Cover all 16 masks.
  The 2022 Q6 reference row is ㄱㄷ, ㄱㄹ, ㄴㄹ, ㄱㄴㄷ, ㄴㄷㄹ. Keep it as a test.
- **Ranking.** Compute exact quantities under the stated branches and
  tie rule, generate alternative orders from different plausible errors,
  deduplicate and verify exactly one correct order. If fewer than five
  defensible candidate orders can be constructed, rewrite. Represent the
  alternatives as ordered sequences, never bit sets. Use 2027 Q3 as a
  regression ordering of ㄴ–ㄱ–ㄷ at ③.
- **Direct and completion.** Apply the positive criterion independently to
  each alternative, then invert once for a negative. Substitute each
  completion throughout the passage. Preserve the current single `[BLANK]`
  invariant on ordinary completions. For paired blanks add a separate typed
  format with two named slots, joint substitution and explicit validation.
- **Graph.** Add a private edge type such as
  `{ premises: string[], target: string }`. Sort each premise set and the
  edge list for equality. Preserve joint versus independent support. Reject
  cycles, dangling labels, duplicates, self-support and equivalent alternatives.
  Verify each of five alternatives against the same labeled text. Require
  plausible errors that alter a dependency. The existing single-source edges
  cannot distinguish all these cases. Start with a referenced table and
  grouped expressions such as `(㉠ + ㉡) → ㉢` and a visible legend. Produce
  each option from its data. If drawing diagrams, derive them and the text
  equivalent from the same representation. Never expose the answer graph.
- Update the mode/schema mapping, renderer, public client types and accessible
  question, draft and review views together. Prefer existing table/text
  primitives for older clients. If introducing a new visible shape, gate
  it by a supported client capability or provide a complete text fallback.
  Check wrap, label order, exact references and mobile screen-reader output.

The audit overlay and original exceptional recipes are implemented. All 80
existing presentation joins agree. The additional 160 historical positions
remain audit-only pending paper-level review. Scripted format verification and
the seeded distribution audit passed. Live affected-case review remains open.

**Phase 3 exit checks**

- [x] Six-year audit import is reproducible. Invalid codes, missing or duplicate
      positions and inconsistent joins fail. All 240 positions are accounted
      for. Report any missing source evidence and keep the corresponding
      activation work open until all required annotations are reviewed.
- [ ] Verify all formats from writer to printed solver input, emulator storage,
      learner copy and saved explanation. Test joint versus separate support,
      equivalent graph permutations, numeric ties, repeated orders, blank
      mismatches and incompatible menus. Preserve saved v3.0 practice.
- [ ] Run a seeded distribution audit over a large synthetic sample. Report
      changes from eligibility, skill selection and rejections separately.
      Repeat the affected pilot cases before enabling exceptional formats.

## Phase 4. Assemble a timed LR mock and calibrate it

### 4.1 Define a separate mock product

Add an opt-in, server-gated LR section with **40 questions in 125 minutes**
as a versioned practice policy. Keep ordinary LR and RC unchanged. Start with
Korean. Label English forms adapted and calibrate their timing separately
before enabling timed English. Keep `full_exam` and unrelated LSAT/RC
simulations outside this scope. Describe the form as unofficial practice.
The following assembly choices are editorial defaults, adjustable by policy.

| Positions | Preferred content and reasoning |
| --- | --- |
| 1–12 | Institutions, cases, interpretation, regulation and priority |
| 13–24 | Disagreements, concepts, dialogue and argument structure |
| 25–30 | Social explanation, causal evidence and incentives |
| 31–35 | Assignments, procedures, quantities and possible versus necessary |
| 36–40 | Scientific transfer, data, invariants and mechanism tests |

- Default to 33 standard triples, six direct items including completions,
  and one graph. A first form can put direct items at 4, 10, 18, 27, 31
  and 33 and the graph at 22. Rotate locations. Occasionally replace one
  direct with a ranking or one triple with a four-statement item. Keep 40.
  Start with 6 foundation, 20 standard, 11 advanced and 3 stretch targets.
  Keep assembly quotas separate from the single-item sampler.
- Build the complete slot plan before paid work. Freeze a seed, policy and
  model versions, language, ordered unique form slot IDs, target constraints,
  reserve order and resource bounds. Choose compatible placements by seeded
  search with a finite retry limit. Never duplicate local `q12` IDs across
  the form. Keep unit-local references scoped to their slot.
- Compare neighboring and whole-form operation, distinction, case structure,
  graph, numerical pattern and distractor fingerprints. Check cross-item
  hints and accidental duplicates. Run an explicit editorial review for
  unresolved semantic similarities. Replace only affected slots from a
  bounded compatible reserve and rerun all dependent checks. No partial
  form, hidden key reordering or relabeling of an old story.

### 4.2 Isolate generation and control cost

1. Reuse Standard as a **private unit** worker. The current student schema
   assumes shared passages, at most eight items and a bounded copy. Store an
   ordered manifest pointing to immutable per-slot student copies and separate
   sealed key records. Keep membership, copy hash, key hash and approved
   revision bound together. Do not widen one shared stimulus to 40 questions.
2. Add a durable coordinator with states planning → generating → checking →
   ready, plus cancelled, failed and withheld. Use separate private records
   for child work, replacements and reserves. Split the existing publication
   path so private units never create ordinary sessions, drafts, history,
   library entries, latest links or individually accessible explanations.
   A form becomes readable through an atomic manifest publication only after
   all 40 approved records, hashes and form checks agree.
3. Budget before dispatch. Forty clean units require **at least 80 model
   calls**. Current settings include one queue dispatch at a time, four
   active jobs, a 90-minute job deadline, 200 calls and a configured single-job
   limit up to USD 25. Measure throughput, retries and costs. Use a resumable
   coordinator and a bounded number of active children. Set explicit aggregate
   spend, calls, reserve count and generation deadline. Reject an infeasible
   preview before charging. Do not submit 40 unrelated paid jobs or silently
   raise single-job limits. Report cost completeness, including failed units.
4. Fence every child commit by parent state, slot, replacement generation,
   sequence and lease. Reserve before each call and settle once. Handle
   duplicate dispatch, restart, expired leases, stale completions, cancellation
   and lost acknowledgments. Release capacity exactly once. Use the existing
   authenticated worker boundary and recovery mechanism. Update infrastructure
   checks, indexes, retention, and both deployment scripts if needed.
5. Keep published copies and keys independent of expiring audit collections.
   Define cleanup for unused reserves and abandoned forms. Delete a mock
   through an idempotent server operation that revokes access immediately and
   cleans all owned records, receipts and shards safely. Preserve ordinary
   quizzes. Document ownership, retention and recovery.

### 4.3 Implement routes and the learner flow

Use a separate namespace under `/api/leet/mocks`. The following contracts are
proposals. Apply existing shared-dataset authorization, strict request parsing,
positive response allowlists and private no-store responses. Give all mutations
idempotent operation IDs and enforce revisions for edits and submission.

| Proposed operation | Required behavior |
| --- | --- |
| `POST /resolve`, `POST /jobs` | Preview size, timing, language, cost ceiling and version. Revalidate and accept once. Return 409 for stale inputs or changed replay payloads. |
| `GET /jobs/:id`, `POST /jobs/:id/cancel` | Show safe progress, costs and failure reasons. Hide questions before start and never return child IDs or drafts. |
| `GET /`, `POST /:id/start`, `GET /:id` | Paginate mock summaries. Start once when ready and persist server start/deadline, then resume with server time, answers, revision and safe navigation. |
| `GET /:id/items/:slot`, `PUT /:id/answers/:slot` | During the open attempt read only that slot's printed material, save one index or clear it. Validate membership, revision and deadline server-side. No grading hints. |
| `POST /:id/submit`, `GET /:id/review` | Lock once at submission or expiry. Grade the last acknowledged answers against verified sealed keys. Return correct, incorrect and omitted totals summing to 40. Permit evidence and explanations only after locking. |
| `DELETE /:id` | Confirm deletion in the UI. Enforce ownership and prevent late workers from recreating a deleted form. |

- Use a server-authoritative deadline and an idempotent expiry transition
  invoked by both scheduled recovery and reads/writes. Late edits fail even
  after offline use. Resolve submit/edit races transactionally. Never trust a
  client countdown or allow a restart to extend time. Handle exactly-once
  scoring and retry after a lost submit response.
- Extend [the LEET UI](../frontend/src/leet/) with preview, progress, start,
  clock, 1–40 navigator, flag/unflag, unanswered list, save status, resume,
  omission confirmation and post-submit review. Preserve navigation and
  focus across screen sizes. Use [the serial outbox](../frontend/src/utils/answerOutbox.ts)
  for ordered writes, wait for acknowledgment before voluntary submit and
  warn about unsynced edits at expiry. Maintain current in-memory behavior.
  Refetch on authenticated resume. Distinguish conflicts, missing sessions
  and outages. Never expose ordinary “Show answer” in a live mock.
- Test the API directly for leakage through old explanation, draft, library,
  latest, review, job and session routes, including guessed IDs and stale
  clients. Keep normal single-item reveal working before a selection.

### 4.4 Measure difficulty with people

Run a separate, opt-in learner pilot with fresh readers and counterbalanced
forms. Keep collection minimal and separate from the seven-day worker audit.
Define retention and deletion before collecting. Use pseudonymous participant
and item-version IDs. Record first pre-reveal choice, final choice, omissions,
timestamps, time visible, interruptions, changes, position and language.
Record component judgments in a separate diagnostic exercise to avoid changing
the timed task. Existing editable practice selections lack reliable reveal
timing and cannot establish difficulty.

Report sample size, proportion correct, median response time, omission rate,
distractor selection frequencies and component-level errors. For an adequate
comparable sample, inspect item–rest correlations and misses by stronger
readers. Separate position and time-pressure effects from reasoning difficulty.
Flag unused distractors and recurrent alternate readings for human review.
Keep labels provisional until a prespecified sample and reliability criterion
are met. Revalidate revised items on fresh readers. Never claim official score
equivalence or infer human performance from model agreement.

The timed workflow is implemented and gated. A scripted form completed 40
approved slots. Emulator tests exercised a reserve, worker fencing, lost
acknowledgments, aggregate budget, deadline, scoring, and deletion. Browser
checks covered keyboard and focus at 320, 390, 768 and 1280 pixels. Physical
VoiceOver verification and learner calibration remain open.

**Phase 4 exit checks**

- [ ] Assemble 40 unique approved units under a fixed seed. Simulate a reserve
      substitution, a cross-item clue, a shortfall, cancellation, a duplicate
      worker and exhausted budget. Only a complete validated manifest starts.
- [ ] With a fake clock, exercise reload, backgrounding, double start, late
      write, unsynced answers, simultaneous submit and expiry, and replay.
      Assert one locked result, no premature evidence, correct omissions,
      immutable review after audit expiry, and complete deletion.
- [ ] Verify web, keyboard, VoiceOver and iPhone behavior, including long
      Korean text, grouped diagrams and tables. Record human pilot status,
      sample limitations and calibration findings separately from code checks.

## Verification, rollout and handoff

Add pure tests to `backend/src/leet-*.test.ts` so the top-level test glob
executes them. Extend [unit tests](../backend/src/leet-controller.test.ts),
[route injection](../backend/scripts/tests/leet-routes.test.ts),
[emulator tests](../backend/scripts/tests/emulator/leet.test.ts) and
[browser tests](../frontend/tests/browser/leet.pw.ts). Include regression
fixtures for malformed outputs, API boundaries, pin changes, retry accounting,
old clients and paused or deleted sessions. Test layouts at 320, 390, 768
and 1280 px. Use scripted providers. Do not run live pilots as part of CI.

From the repository root with dependencies installed, run the relevant checks
after each phase and the full set for the combined release.

```bash
npm run build --prefix backend
npm test --prefix backend
npm run test:leet --prefix backend
npm run test:mixed --prefix backend
(cd frontend && npx tsc --noEmit)
npm test --prefix frontend
npm run build --prefix frontend
npm run test:browser --prefix frontend -- leet.pw.ts
docker compose up -d firestore
FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 npm run test:leet:emulator --prefix backend
git diff --check
```

1. Verify packaged assets from the runtime image. Run a scripted end-to-end
   smoke test following [the emulator instructions](../docs/development-reference.md#leet-practice-generator).
   Keep emulator configuration out of `.env`. Document new commands for
   the audit importer, pilot, mock tests and any required indexes.
2. Keep the current baseline available for rollback until the comparison is
   resolved. Gate candidate LR generation and mock starts separately. Roll
   out backend support first. Verify old and new clients, drain old pinned
   jobs or preserve their versions, then expose supported modes. On rollback
   disable new starts, finish supported work or report version failure safely,
   and preserve all approved practice, in-progress mock deadlines and reviews.
3. Update README, development reference, asset provenance, tests and operations
   guidance with the implemented behavior. Follow [delivery instructions](../AGENTS.md#delivery-and-deployment)
   and [the iPhone procedure](../docs/ios-personal-app.md). Do not upload
   unrelated configuration, rewrite existing sessions or touch vocabulary,
   group or textbook data.
4. Report each phase's implemented scope, verification results, unverified
   source positions, spend and quality evidence, rollout state and remaining
   dependencies. Distinguish a working harness from a completed pilot. Keep
   unavailable evidence visible instead of fabricating results.
