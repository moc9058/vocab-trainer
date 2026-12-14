# Vocab Trainer visual redesign

A learner opening Vocab Trainer should be able to pick a subject, find the right study session, and start reading or answering with little scanning. Give the app a consistent dark study environment across web and iPhone. Let the material being studied carry the most visual weight. On a quiz that means the prompt, in Browse it means the term and meaning, and in an article it means the passage.

## Where the redesign starts

| Current surface | Design decision |
| --- | --- |
| The study-category page uses fixed-width language tiles, a separate Mathematics tile, and a prominent system panel. [LanguageSelectPage](../frontend/src/components/LanguageSelectPage.tsx) | Put available subjects in one fluid list or grid. Lead each entry with the subject name and retain its count, hint or paused state. Put account and system tools in a quieter, labelled area below. |
| The language home uses different filled colors for vocabulary, grammar, mixed quizzes, speaking and translation. It already knows which sessions can resume and respects section order. [EmptyState](../frontend/src/components/EmptyState.tsx) | Give Resume the strongest emphasis within a study section when a session exists. Otherwise emphasize Start. Keep the type and scope of each session visible, including when several sessions can resume. Give Browse, Add and Import consistent secondary treatments. |
| The saved import-progress captures at 375 and 1280 px show saved characters, generation activity, attempt count, timing and output length in one outlined panel. [Browser fixture](../frontend/tests/browser/import.pw.ts) | Lead with the current activity and saved-source progress. Group attempt and timing data in expandable details. Keep Pause, return to Imports, reconnecting and actionable errors visible. Calculate the progress bar from committed source text. |
| The shared stylesheet already defines focus, touch targets, dialog sizing and sticky quiz actions. Math has its own panel, border and type rules. [Shared CSS](../frontend/src/index.css) · [Math CSS](../frontend/src/math/math.css) | Extend the shared styles and map Math roles onto them. Keep the measured control sizes and reflow fixtures as regression tests. The [earlier responsive plan](responsive-app-design.md) records those results. |

## Proposed visual language

Use the following as the starting brief for Product Design. Settle the exact palette and typography on a populated screen before applying them across the app.

| Element | Implementation direction |
| --- | --- |
| Surfaces and emphasis | Start with an ink canvas (`#101722`), a raised slate surface (`#1B2736`), warm-white text (`#F3F4EF`) and a pale blue primary action (`#A9C9FF`) with dark text. Use dividers between repeated rows and reserve elevation for open dialogs and sheets. Check every final foreground/background pair. |
| Typography | Start with the system sans stack and platform CJK fallbacks to keep the iPhone bundle self-contained. Use a 24–32 px page heading, 18–20 px section titles, 16–18 px study text and 14 px metadata. Give a quiz term its own larger size. Use generous line height for ruby and tone marks, and tabular numerals for progress counts. |
| Rhythm | Use 4, 8, 12, 16, 24 and 32 px spacing steps. Group a word, reading and definition closely, then leave a larger gap before examples or editing actions. Use one radius for fields and controls and a larger one for dialogs. |
| Actions and meaning | Use one filled primary action per task, with an equal-weight Wrong/Correct pair after reveal. Keep textual A/B labels and destination names alongside their established indigo/amber cues. Reserve error and success treatments for outcomes. Define rest, hover, pressed, focus-visible, busy and disabled examples for each control. |
| Motion | Limit transitions to short state changes such as opening details. Honor reduced motion. Keep focus, the question and the grading buttons in predictable positions through reveal, errors and retries. |

## Layout at each size

- **Phone, starting at 320 CSS px.** Use one column with 16 px outer gutters where space permits. Show the current subject and page first. Let search span the available width and put filters on a wrapping row. Expand examples below their term. Keep the grading bar reachable with the last answer line visible above it. Use the existing native root for safe-area insets and the existing dialog viewport handling for the keyboard.
- **Tablet, test at 768 px.** Allow subject cards and study sections to sit in two columns when their translated labels fit. Keep reading and quiz content in one comfortable column. Switch the article details from a sheet to a side panel only when both the passage and the details remain readable.
- **Desktop, test at 1280 px.** Cap the main workspace near 72 rem and prose near 65 characters per line. Spend additional width on the import destination rail, related details or chapter selection. Center the quiz prompt and actions on the same axis. Keep navigation and keyboard focus in the same order as on the phone.

## Implementation sequence

| Slice | Work | Ready to move on when |
| --- | --- | --- |
| 1. Choose a reference | Capture the current language home, populated Browse row, revealed mixed quiz and import reader on phone and desktop using local fixtures. Use Product Design to explore three treatments of the same home and quiz content. Compare how easily a learner can spot Resume, read a CJK prompt and identify the next action. Record the selected direction and paired phone/desktop references for implementation. | The preferred treatment is selected, and its component examples include a long label, ruby text, a pending state and a keyboard focus state. |
| 2. Build the foundation and pilot Browse | Define semantic CSS variables for surfaces, text, borders, actions and feedback in the shared stylesheet. Apply them first to the existing button and dialog styles, then to search, a library row and its expanded editor. Use the term as the row heading, meaning as body text and group memberships as labelled metadata. Keep edit controls independently focusable. [BrowseView](../frontend/src/components/BrowseView.tsx) · [WordList](../frontend/src/components/WordList.tsx) · [AppDialog](../frontend/src/components/AppDialog.tsx) | Search → expand → edit → save works at all four test widths. Compared side by side with the selected reference, the hierarchy, text wrapping and focus treatment match. Dismissing the editor restores focus. |
| 3. Redesign entry and navigation | Apply the subject grid and study-section hierarchy to login, subject selection and language home. Group interface language, settings and account controls consistently. Keep system tools at the subject selector and retain user-configured section order, study-language availability, back navigation and existing deep links. [Dashboard](../frontend/src/components/Dashboard.tsx) · [StudyLanguageRoute](../frontend/src/components/StudyLanguageRoute.tsx) | A learner can open an available subject, resume a specific session, reach Browse and switch subjects on both phone and desktop. Loading, signed-out and paused-English states have distinct labels. |
| 4. Carry the system through study sessions | Pilot the prompt, reading, answer, progress and action layout on the mixed quiz. Then apply it to word, grammar, expression, recall, English and article quizzes, filters and session review. Keep End session and Group B removal separated from grading. Preserve variant keys, action handlers, queued-write order, unique-item progress, retry timing and sync warnings. [QuizActions](../frontend/src/components/QuizActions.tsx) · [Mixed quiz behavior](../docs/live-group-b-quiz.md) | Start → reveal → grade → end sitting → review → resume works with keyboard and touch, including a queued answer. One activation produces one grade. Both article quizzes retain their entry points. |
| 5. Migrate reading and authoring | Apply the pilot to grammar, expressions, English vocabulary, registration and settings. Restyle import input, progress, full text, sentence details and A/B destinations. Retain separate destination states and the existing scroll owner for the pinned sentence and controls. Preserve ruby, selectable text, grammar underlines and image-region alignment in capture. [ImportReview](../frontend/src/components/import/ImportReview.tsx) · [CaptureWorkspace](../frontend/src/components/capture/CaptureWorkspace.tsx) | A learner can open an occurrence, read its gloss, register to a destination and return to the same passage. A long example, an interrupted import, a capture region and a short-landscape edit all remain usable. |
| 6. Finish secondary surfaces and release | Reuse the same form and status treatments for translation, speaking/writing, usage metrics, model settings and extension connections. Map Math tokens while preserving KaTeX sizing and local equation overflow. Verify the narrow Safari panel and the paper worksheet separately. [Math routes](../frontend/src/math/MathRoutes.tsx) · [Safari panel](../frontend/src/extension/Panel.tsx) · [PrintWorksheet](../frontend/src/components/PrintWorksheet.tsx) | A math solution fits or scrolls inside its equation area, extension actions remain reachable, and print preview keeps its two-column worksheet with controls hidden. The release checks below pass. |

## Verification and rollout

- Compare the same fixture and interaction state before and after each slice at 320, 390, 768 and 1280 CSS px. Include English, Japanese and Korean interface labels, a long group name, expanded examples and a multiline answer. Add new copy in [translations.ts](../frontend/src/i18n/translations.ts). Check native portrait and short landscape with the keyboard open.
- Require 44 × 44 px standalone targets, 48 px primary quiz controls, 8 px between adjacent actions, legible text at 200% zoom and no page-wide horizontal overflow. Preserve inline reading annotations and image hit regions at their content dimensions. Target at least 4.5:1 contrast for normal text and 3:1 for large text, focus indicators and essential control boundaries. Verify the complete edit and grade flows by keyboard and spot-check VoiceOver labels, focus return and sync announcements on iPhone.
- Extend the existing [browser specs](../frontend/tests/browser) where a slice introduces a new regression risk. Run `(cd frontend && npx tsc --noEmit)`, `npm test --prefix frontend`, affected browser specs and `npm run build --prefix frontend` per slice. Before release run `npm run test:browser --prefix frontend`, `npm run build:extension --prefix frontend` and the relevant local emulator journeys. Include `npm run test:mixed --prefix backend` for mixed-quiz changes.
- Land the foundation and pilot together, then commit each migrated surface separately so a failing surface can be reverted independently. Compare the selected references against the pilot before expanding the rollout. After deployment, verify subject selection and a study flow on the web, then install the signed bundle and repeat the flow on MOON_iPhone. Follow the [repository delivery instructions](../AGENTS.md) and [iPhone procedure](../docs/ios-personal-app.md).

## Selected direction and implementation references

The compact study rows treatment puts the session name and progress beside Resume,
with Start New as an outlined action. On a narrow screen the controls wrap within
the row. The revealed quiz uses an enlarged prompt, a slate answer surface and two
equally weighted grading controls.

- [Phone study home, 390 px, Japanese](visual-redesign/study-home-phone.png)
- [Desktop study home, 1280 px, English](visual-redesign/study-home-desktop.png)

Both references use the populated [study-session fixture](../frontend/tests/browser/study-language-availability.pw.ts).
The [library fixture](../frontend/tests/browser/responsive-library.pw.ts) covers
long A and B destination labels, independent editor actions and focus return.
The [quiz fixture](../frontend/tests/browser/quiz.pw.ts) covers multiline answers,
keyboard grading and queued operations. The [import fixture](../frontend/tests/browser/import.pw.ts)
covers inline annotations, reader details and live progress while analysis is pending.

The standalone Group A home controls remain gated by the legacy quiz flag.
The two article quiz buttons are available in Imports and use the existing article
pools and routes.
