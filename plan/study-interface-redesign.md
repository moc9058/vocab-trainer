# Vocab Trainer redesign for web and iPhone

**Implementation proposal · 16 December 2026**

The implemented layout and current LEET behavior are documented in the
[study interface guide](../docs/study-interface.md). Physical iPhone
verification is pending a valid Xcode signing account and provisioning
profile. The original LEET proposal below predates the saved question library,
per-question explanations, verification drafts, and gated timed mocks.
Use the current [LEET development reference](../docs/development-reference.md#leet-practice-generator)
for product behavior and rollout.

Make the first useful thing on each screen easy to find. On Study, that is the
session the learner wants to resume. In Browse, it is the first matching term.
In a reading exercise, it is the passage and the question that goes with it.
Keep the dark study theme. Give the material more space by simplifying the
header, grouping related actions and removing repeated boxes around lists.

Start with **Study and Browse**. They can ship independently while LEET is being
built. Use **LEET reading practice** to test the same design with long, bilingual
content. The [LEET implementation plan](leet-practice-generator.md) owns the
generation, scoring and release contracts. This plan covers how learners reach
and use those features. Its first release covers one reading set or one reasoning
problem. Timed sections, full exams and calibrated scores stay out of scope.

## What needs to change

The baseline is the web app at revision `7857d31` with local sample data.
The existing [phone](visual-redesign/study-home-phone.png) and
[desktop](visual-redesign/study-home-desktop.png) images show the starting
design. The measurements below come from the in-app browser with the interface
in English and text at its default size. Verify the native layout separately.

| Step | What the learner sees today | Proposed change and acceptance check |
| --- | --- | --- |
| 1. Choose a subject | Language counts and a Mathematics description share one grid. System tools take another block of outlined controls. | Keep language entries in the configured order. Place Mathematics and LEET together in a separate practice row, stacked on phones. Give each a short purpose line. Put account and System tools in a quieter section below. Both practice subjects must work when the language list is empty or English vocabulary is paused. |
| 2. Resume study | With three Chinese quizzes in progress, the Vocabulary / Grammar switch divides the Resume rows. At 390 px the header uses two rows and only the mixed quiz actions wrap. | Group resumable quizzes and active reviews together within Word & Grammar. Put the switch above the library and new-quiz actions it controls. Keep each Resume one tap away, labelled by scope, even when the other tab is selected. |
| 3. Find a word | On a 390 px screen, controls occupy most of the first view. At 1280 px, Topic and Level stretch to 96 px tall beside a 44 px group selector. | Lead with search, its scope and Add. On phones put Topic, Level and group selection in **Filters** with an active count and Clear. Put JSON upload and group management under **Library tools**. At wide sizes align the fields at the top, with 44–48 px single-line heights. |
| 4. Expand an example | At 390 px the destination selector for 情况 is 26 px tall. Delete and Remove from Group B precede the example. | Place the reading, definition and example together. Keep Edit and Add to group close to the entry. Separate destructive actions below the content. Make both card and table destination selectors at least 44 px tall and give each a translated name containing the segment. |

### Browse acceptance fixture

Extend [the library test](../frontend/tests/browser/responsive-library.pw.ts)
with one collapsed 了解 entry, one example, A and B memberships named
“Daily vocabulary” and “Reading group”, default filters and no banners.
In an 844 px tall viewport measure the visible term button's top
edge from the viewport top after loading. Keep long-label and zoom cases separate
so a position target never forces clipping.

| Viewport width | Measured top edge | Proposed maximum |
| ---: | ---: | ---: |
| 320 px | 687 px | 440 px |
| 390 px | 583 px | 380 px |
| 768 px | 444 px | 380 px |
| 1280 px | 392 px | 340 px |

## Visual direction

Use the [existing theme and control styles](../frontend/src/index.css) as the
starting point. Preserve the [responsive work already verified](responsive-app-design.md#browser-verification).

- **Navigation.** Use the subject as the page title, with a short back label
  that names its destination. On compact screens show the current interface
  language in one labelled control that opens the enabled languages. Keep the
  full switch on wide screens. Settings stays reachable. Keep the subject,
  interface language and LEET practice language visibly distinct.
- **Hierarchy.** Keep the ink canvas `#101722`, warm white text `#F3F4EF` and
  pale blue action `#A9C9FF`. Use slate `#1B2736` for grouped lists and
  dialogs. Separate rows with fine rules. Give Resume
  and Generate a solid fill. In each session row, align the name and progress
  on the left, Resume and a quieter Start New on the right. With no session,
  show Start alone. Replace decorative emoji headings with plain text.
- **Selection and evidence.** Add two semantic roles to the theme. Try a blue
  tint (`#1C3148`) with a checked radio for selections. In graded review only,
  mark cited text with a warm tint (`#392F22`) and an underlined reference
  (`#F1D196`). These reference colors give 8.9:1 contrast before overlays.
  Preserve the existing A/B labels and colors in the library. Keep focus,
  selected, saved and correct visually distinct.
- **Type and spacing.** Use the existing system and CJK font stack. Set fluid
  24–32 px headings, 18–20 px section titles, 16–18 px body text and 14 px
  metadata with tabular numerals. Start plain passages at 18 px with 1.75 line
  height. Keep the existing 2.3 line height for annotated passages with ruby.
  Use 8 px between actions, 12–16 px within a group and 24–32 px between groups.
  Keep the 8 px control and 16 px dialog radii. Use short transitions for
  disclosures and respect reduced motion. Keep prompts stationary during saves.
- **States.** Define examples for rest, hover, pressed, focus, selected,
  disabled and busy. Pair loading, empty, paused, offline, conflict and error
  messages with the relevant action. Reserve space for progress text so an
  update cannot move a button under a finger. Announce changes once, without
  reading every poll or streamed token aloud.

### Layout by available space

| Space | Navigation and lists | Reading and answering |
| --- | --- | --- |
| 320 and 390 px | One column, 16 px gutters. Stack the action line consistently when labels need room. Keep search visible with filters closed. | One pane at a time for a reading set. A labelled Passage / Question switch keeps the current question number visible. Give the last line enough scroll space above the actions. |
| 768 px | Use 24 px gutters and two subject columns when labels fit. Keep form fields full width when a second column would crowd the text. | Keep one reading pane at this width. Use the compact layout at larger sizes too when zoom or a narrow container requires it. |
| 1280 px and wider | Cap the workspace at 72 rem. Give the main task more width than tools or recent activity. Keep keyboard and visible order aligned. | Split reading and questions when the content area fits 32 rem of passage, a 1.5 rem gap and 24 rem of question. Cap prose near 65ch. Keep a single reasoning problem in one column. |

Keep one scroll owner per visible pane. Track a passage block and offset, current
item ID and focused control in memory. On rotation or a layout change, restore
the same text and selection. Hide inactive panes from keyboard and assistive
technology. Keep tables and equations locally scrollable. Reuse the native root
for safe areas and [AppDialog](../frontend/src/components/AppDialog.tsx) for
keyboard-aware sizing, dismissal and focus return. In short landscape layouts,
allow a sticky footer to rejoin the document flow before it obscures content.

## Implementation order

After the pilot, subject entry and the reader can proceed together. The LEET
learner flow uses the header from step 2, subject entry from step 3 and panes
from step 5. It can ship before the remaining vocabulary and tools work.

| Order | Work and code boundary | Exit check |
| --- | --- | --- |
| 1. Choose the visual reference | Use Product Design to compare three treatments of the same populated Study screen. Test a divided list, a prominent ongoing session with other sessions below, and a split layout with tools beside sessions. Use the same three sessions and translated labels. Carry the preferred treatment into a 390 px Browse example and a 1280 px paired LEET reading fixture. | Save the selected phone and desktop references with the decision. Check that every session is identifiable, the first result meets its target and the reader can find the question without losing the passage. |
| 2. Pilot the shared controls | Extend the existing CSS roles. Extract a small page header, session row and status message from [Dashboard](../frontend/src/components/Dashboard.tsx) and [Study home](../frontend/src/components/EmptyState.tsx). Pilot the filter disclosure in [BrowseView](../frontend/src/components/BrowseView.tsx) and [WordList](../frontend/src/components/WordList.tsx). Keep data loading, session ordering and callbacks in their current owners. | Compare the same states side by side with the chosen references. Test zero, one and three resumable sessions, a failed load, search, filter, clear, expand, edit, save and focus return. Preserve section order and outstanding-write warnings. |
| 3. Align subject entry and setup | Apply the header and status styles to sign-in, [subject selection](../frontend/src/components/LanguageSelectPage.tsx), [English vocabulary](../frontend/src/components/StudyLanguageRoute.tsx) and [Mathematics](../frontend/src/math/math.css). Reuse Math's wide setup and narrow summary layout for LEET setup. Keep chapter scope, optional grading, history and KaTeX specific to Math. | Existing bookmarks, English aliases, auth recovery, system tools and capture entry still work. A failed language request offers Retry without blocking independent subjects. No premature LEET link. |
| 4. Migrate study tasks | Apply the row and form patterns to grammar, expressions, English senses, registration and settings. Extend [QuizActions](../frontend/src/components/QuizActions.tsx) styling through word, grammar, mixed, article, recall and English practice. Keep the centered prompt, equal Wrong / Correct targets, separate End session and distinct B removal. | Exercise start, reveal, one grade per tap, review and resume with a queued write. Preserve [mixed quiz behavior](../docs/live-group-b-quiz.md), ID-based hydration, variant keys, retry timing and both article quizzes. Keep standalone Group B absent. |
| 5. Reuse the reading layout | Pilot the responsive panes in [the source reader](../frontend/src/components/import/ImportFullTextReader.tsx) and LEET fixtures. Share layout and focus handling only. Keep annotations, A/B registration, saved import progress and [image hit regions](../frontend/src/components/capture/CaptureWorkspace.tsx) specific to their flows. | Open a gloss, register, return to the same sentence and resume an interrupted import. Switching LEET questions keeps the same reading position. Image targets stay aligned at different scales. |
| 6. Finish supporting screens | Apply the same input, output and status treatments to translation, speaking and writing, metrics, models and extension connections. Retain streaming content and history. Check the narrow [Safari panel](../frontend/src/extension/Panel.tsx) and [print worksheet](../frontend/src/components/PrintWorksheet.tsx) separately. | Long streamed text remains selectable, extension actions fit and the printed two-column worksheet excludes app controls. |

## LEET integration and release gates

Keep LEET screens under `frontend/src/leet/`. Use the LEET implementation's
`frontend/src/api/leet.ts` client, routes and outbox operations. Style those
screens in place as they land. Share navigation, typography, layout and status
components. LEET owns its choices, saving and whole-unit submission. Keep
vocabulary grading and Math's Reveal answer out of this flow.

| [LEET stage](leet-practice-generator.md#delivery-sequence-and-acceptance-tests) | Required UI work and release gate |
| --- | --- |
| 1. Catalog and rendering | Build setup and printed examples against fixtures. Resolve all nine profiles in both languages. Compare visible text, order and labels with the canonical render, including direct, supplement, combination, diagram and completion items. |
| 2. Controller | Simulate queued, writing, checking, ready, cancelled, failed and withheld jobs. Show only public progress and reasons. Confirm that rejected material and private keys never reach the browser through drafts, history, status or errors. |
| 3. Jobs and sessions | Connect the [proposed API](leet-practice-generator.md#api-contract) in the emulator. Test duplicate starts, cancellation, lost acknowledgments, a conflicting revision and replayed submit. Keep production generation gated on the server. |
| 4. Learner flow | Keep lazy `/leet/*` beside `/math/*` in [App](../frontend/src/App.tsx), independent of `/:language/*`. Verify direct links and authenticated foreground recovery. Expose the subject after backend support and the checks below pass. When only generation is disabled, keep recent sessions accessible. |
| 5. Pilot | Have English and Korean readers compare the passage, choices and cited evidence on web and iPhone. Record wrong turns, lost position and ambiguous labels alongside the LEET quality, latency and cost checks. Require a separate decision for timed practice. |

### Learner flow

1. **Set up practice at `/leet`.** Lead with English / 한국어 and Reading
   Comprehension / 언어이해 or Logical Reasoning / 추리논증. Default to English
   LSAT reasoning with mixed difficulty. Use Korean LEET when Korean is chosen
   without an explicit format. Default reading to `one_set` and reasoning to
   `one_item`. Keep explicit format and profile choices on a language change.
   Put format, profile, set, skill, topic and difficulty in Advanced. Show the
   resolved format and unit size from the free preview beside Generate. Show
   substitutions before starting. Mark English LEET and Korean LSAT as adapted.
   Label practice unofficial. Place recent jobs and sessions beside setup on
   wide screens and immediately below it on phones.
2. **Wait or leave at `/leet/jobs/:id`.** Back leaves the job running. Cancel
   requests cancellation. Resume polling by job ID without creating another job.
   Show completed counts only when supplied. A ready job links to its session.
   For a withheld unit, show the shortfall, reason and a way to start a new
   request. Never preview a draft.
3. **Answer at `/leet/sessions/:id`.** Render approved text as inert content in
   the practice language. Retain passage labels, paired sources, statement lists,
   table headers and diagram equivalents. Group five full-row native radio
   choices under the question. Allow changing or clearing the one-based value.
   Use A–E for LSAT and ①–⑤ for LEET. In reasoning problems, LSAT puts the
   stimulus first and LEET puts the stem first. A selection shows no correctness
   hint.
4. **Save and recover.** Use the dedicated LEET operations in the serial
   [answer outbox](../frontend/src/utils/answerOutbox.ts). Save by stable item
   ID, reuse the operation ID on retry and advance the revision on acknowledgment.
   Keep unsynced warnings visible. After [authenticated resume](../frontend/src/auth/context.tsx),
   drain pending writes before refetching. Distinguish sign-in required (401),
   missing session (404), conflict (409) and retryable outage. Never silently
   overwrite a conflict. Keep only display preferences in localStorage.
5. **Submit and review.** Wait for successful saves, list unanswered questions
   and confirm omissions. Submit the whole saved revision once. For
   `student_and_key`, show server counts for correct, incorrect and omitted
   answers after lock. Open the key separately with evidence links and a return
   path to the question. For `student_only`, provide the student copy alone.
   No scores, key, explanations or review access. Test the response bodies as
   well as the visible controls.

**Reading position example.** In the adapted Korean LSAT set, the learner
is on question 9 of the original Q7–14 sequence. Show “Question 9 · 3 of 8”
and the unanswered count above the choices. On a phone, opening Passage
returns to the last visible paragraph of passage B. Returning to Question
restores the selected radio. At desktop width, advancing to Q10 updates
only the question pane. During review, an evidence link focuses the cited
paragraph and a return link restores the explanation. Keep the original
question number, position in the unit and number answered separate.

## Verification and rollout

- **Visual checks.** Compare the same fixtures at 320, 390, 768 and 1280 CSS px
  in English, Japanese and Korean. Put new labels and accessible names in
  [translations.ts](../frontend/src/i18n/translations.ts). Set the content
  language separately. Test keyboard-only use, 200% zoom, visible focus, reduced
  motion and VoiceOver. Require 44 × 44 px standalone targets, 48 px primary
  actions and 8 px gaps. Check 4.5:1 contrast for ordinary text and 3:1 for
  large text, essential controls and focus. No page-wide horizontal scroll.
- **Behavior checks.** Extend the [browser suite](../frontend/tests/browser).
  Run all four practice language and section combinations, plus the
  [two adapted fixtures](leet-practice-generator.md#two-fixtures-from-designguide-2).
  Verify Korean LSAT RC set 2 keeps both readings and Q7–14 in order. Verify
  English LEET LR Q1 keeps its combination labels. Include Japanese controls,
  a long Korean passage, a table, edit then clear, reload, a slow save, omission,
  a withheld unit and blocked early review.
- **Engineering checks.** Per change run the frontend type check, unit tests,
  affected browser tests and production build. Before rollout run the
  [full repository checks](../AGENTS.md#verification), including mixed tests for
  outbox changes, `npm run test:browser --prefix frontend`,
  `npm run build:extension --prefix frontend` and `git diff --check`. Exercise
  writes with the local emulator and scripted LEET worker before a paid pilot.
- **Release and recovery.** Release the shared changes in reversible commits.
  Follow the [LEET rollout](leet-practice-generator.md#verification-and-rollout)
  for worker readiness and backend-first deployment. Check the web build and
  [signed iPhone bundle](../docs/ios-personal-app.md) separately, including
  foregrounding, landscape and the open keyboard. If a screen regresses, revert
  that presentation change. If generation fails, stop new starts, drain or
  cancel pending jobs and keep approved history readable.
