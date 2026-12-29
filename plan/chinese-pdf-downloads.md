# Chinese quiz and External Sources PDF downloads

**Status** Implemented. Physical iPhone release checks remain pending. Both downloads belong to Chinese study mode on the web and in the iPhone app.

| Where | Action | What the learner gets |
| --- | --- | --- |
| An open quiz | Download quiz PDF | The current test in order, with space to write and a detachable answer key |
| An open article | Download article PDF | The entered text with pinyin above each word, followed by its vocabulary |
| External Sources list | Select articles → Download PDF (3) | One file containing each selected article and its own glossary, in the chosen order |

The saved file must work in airplane mode, including all fonts and answers. Preparing it may require a connection to load missing data. Paper answers are for self-checking and never change online progress.

## 1. Taking the same quiz on paper

Put **Download quiz PDF** beside the quiz options before the first answer, during the test and on the completion screen. Keep it away from the grading buttons. Cover **Quiz · Groups A+B**, vocabulary and grammar drills, and the existing article A/B quizzes. Reuse the combined component for any already accessible combined session. Keep the separate expression writing and recall activities outside this proposal. Leave all quiz entry points and visibility rules unchanged.

### Recommended sheet

Use A4 portrait, 16 mm margins, black text, light rules and one column. Show the quiz name, question count, name/date blanks and a blank score box. Use 16 pt Chinese prompts and 10–11 pt labels. Allow roughly eight word prompts per page, fewer when grammar needs more space. Keep every prompt with its writing area.

| No. | Printed prompt | Space to write |
| --- | --- | --- |
| 01 · Word | 银行 | Pinyin ______________  Meaning __________________________ |
| 02 · Grammar | 虽然……但是…… | Two ruled lines for meaning and use |

Start **Answer key** on a fresh page after all questions. Repeat the numbers and prompts. For example, 01 reads “银行 · yínháng · bank”. Include all saved senses with their readings, or the grammar statement's reading and descriptions. Default to the existing `printDefinitionLanguage` setting. If a sense lacks that language, show a labelled available translation. Omit examples, hints, previous grades, group badges and revealed content from the question pages.

Offer **Full test** by default and **Remaining only** when some cards are answered and others remain. Show the count for each choice. Let the learner turn off **Include answer key** to save paper. When off, omit the answers from the file entirely. Number each export and its key together from 1.

### What “same” means

Freeze the open test when the learner confirms. A later resume, membership change or reweighting can change the live test. The file stays fixed. For a copy of the initial draw, download before answering.

- Read `currentSession.questions` from [CombinedQuizTaking](../frontend/src/components/CombinedQuizTaking.tsx), [QuizTaking](../frontend/src/components/QuizTaking.tsx) or [GrammarQuizTaking](../frontend/src/components/GrammarQuizTaking.tsx). Copy the ordered slots, kind, ID, displayed term or statement and answered flag. **Full test** includes answered and pending slots, including retries already present. **Remaining only** filters by `userCorrect === undefined`, including the current ungraded card even after reveal. Never invent future retries, deduplicate slots, sort by group or use the shuffled review order.
- For example, if the test holds a previously missed 银行, an answered grammar card, a pending 银行 retry and a pending 学校, the full sheet has four questions. The remaining sheet has 银行 and 学校, in that order. Use the actual slot count even when the progress display counts unique IDs.
- Reuse [useQuizPrefetch](../frontend/src/hooks/useQuizPrefetch.ts) and its ID-based hydration helpers. Deduplicate only data requests, keyed by kind and ID. Keep the session prompt authoritative. First-card readiness does not guarantee a complete key. Wait for needed payloads, retry failed batches and distinguish a confirmed deleted item from a network error. If an answer is missing or the live term has changed, identify the affected numbers and offer a questions-only copy. Never substitute a different question or silently drop one.
- Disable confirmation during a reorder or session transition. Capture a private copy before asynchronous work and discard stale results on navigation or session replacement. Preserve pending local answers, the outbox warning, marked B removals and review state. Export must never start, resume, grade, reweight or end a session. The [existing worksheet](../frontend/src/components/PrintWorksheet.tsx) samples new words and remains a separate action. A [resume request](../backend/src/routes/combined-quiz.ts) can reorder the tail.

## 2. Reading one or more articles

In [ImportSessionList](../frontend/src/components/import/ImportSessionList.tsx), **Select articles** enters a selection mode with labelled checkboxes, a selected count, **Cancel** and **Download PDF (n)**. Disable download at zero. Keep navigation and deletion separate from selection. Start in list order and show numbered titles with accessible Move up/down buttons before download. Track unique session IDs so duplicate titles and list refreshes cannot change the chosen order. Retain the selection after a failed attempt.

Add **Download article PDF** to [ImportReview](../frontend/src/components/import/ImportReview.tsx) for the current article. Both paths use the same preparation and layout code in [ImportView](../frontend/src/components/ImportView.tsx). One selected article should look identical to a direct download of that saved version.

### Recommended reading layout

Start each article on a new page with its number and title. Use a single column, 15–16 pt Chinese and 9–10 pt tone-marked pinyin centered directly above each word. Always include pinyin, even when hidden in the app. Preserve the original paragraphs, punctuation, numbers and Latin text. Keep the body free of translation lines and vocabulary markers.

For example, the sentence 我去银行。 would be laid out as follows. The columns illustrate alignment only. The PDF has no grid around the sentence.

| wǒ | qù | yínháng |   |
| :---: | :---: | :---: | :---: |
| 我 | 去 | 银行 | 。 |

**Vocabulary** begins directly below the final paragraph when space permits.

| Word | Pinyin | Meaning in this article |
| --- | --- | --- |
| 我 | wǒ | I |
| 去 | qù | go to |
| 银行 | yínháng | bank |

Repeat the glossary headings and short article title on continuation pages. Keep the heading with at least one row. Finish the entire glossary before beginning the next article. Use continuous page numbers across the file.

### Source fidelity and coverage

1. Fetch only the selected full records through [getImportSession](../frontend/src/api/import.ts), with two requests in flight at most. Assemble results by selected ID order. Summaries omit the text and analysis. Avoid the review hook's `load()`, which can write repairs. For the open article, expose the existing [autosave drain](../frontend/src/hooks/useImportSession.ts) to finish pending user edits first. Stop on save conflicts, and compare the saved revision before rendering.
2. Require complete analysis, independent of registration progress. Check `analysisState`, remaining `analysisProgress` chunks and any active revision. Accept complete legacy records without job metadata after validating content. For deleted, inaccessible, unfinished or changed articles, name the affected titles and offer retry, review or explicit removal from the selection. Never silently produce a partial collection.
3. Work on private copies. Apply the reader's pure cleanup and [readingOccurrences](../frontend/src/utils/importReadingAnalysis.ts) per sentence. Honor edits, merges, splits, fixed grammar elements and verified ranges. Validate that each surface equals its source slice and ranges never overlap. Align sentences in sequence against `ImportSession.text`, retaining intervening whitespace and punctuation. Require the concatenated base text to reproduce the entered text, allowing only line-ending normalization.
4. Build both the reading and glossary from the same occurrences. Include every vocabulary word regardless of registration, group or mastery. Use the saved contextual gloss in its recorded explanation language. Show a language label for mixed-language glosses. Within each article list entries in first-appearance order. Collapse only identical surface, reading, sense, gloss and language combinations. Preserve different readings or meanings of the same spelling, and restart the glossary for each article.
5. Check for uncovered Han text, missing or invalid readings, ambiguous ranges and empty meanings, including legacy gaps. Permit punctuation and non-Chinese spans without ruby. For unresolved words show the article, sentence and affected text with a link to the existing editor or analysis repair flow. Recheck after correction. Do not guess readings, omit words, silently reuse stale analysis or trigger paid generation on download.

## 3. Implementation sequence

1. **Prove the PDF layout first.** In a lazy-loaded `frontend/src/pdf/` module, prototype [pdf-lib font embedding](https://pdf-lib.js.org/docs/api/classes/pdfdocument#embedfont) with fontkit, [font subsetting](https://pdf-lib.js.org/docs/api/interfaces/embedfontoptions#subset) and [measured text widths](https://pdf-lib.js.org/docs/api/classes/pdffont#widthoftextatsize). Package licensed, embeddable fonts covering simplified and traditional Han, accented Latin including ǚ, Japanese and Korean. Verify actual glyphs, searchability, file size and iPhone memory on a long fixture before committing to the renderer. Keep dependencies and fonts out of the initial web load.
2. **Build shared pagination and delivery.** Measure each ruby pair as the wider of the two strings plus spacing. Center both on the same axis and wrap whole pairs together. Keep closing punctuation with its preceding word. Wrap lengthy answers and glossary cells, repeat headings and split oversized rows only at line boundaries. Detect unsupported glyphs and overwide tokens before saving. Render in a worker with progress and cancellation. Transfer finished PDF bytes once and release buffers on completion or cancellation.
3. **Connect web and iPhone.** Save an `application/pdf` Blob with a dated filename on web and revoke its URL after use. In Capacitor, add a small local file-export plugin beside [NativeCapture](../frontend/ios/App/App/NativeCapture.swift), register it in [VocabBridgeViewController](../frontend/ios/App/App/NativeAuth.swift) and present the system share sheet with Save to Files. Write bounded chunks to an app-owned temporary PDF, clean up after dismissal or interruption and treat cancellation separately from success. Keep article contents, answers and generated files out of logs and persistent app storage.
4. **Connect the two workflows.** Implement and test separate quiz and article data builders, then wire their controls to the shared renderer. Gate controls and builders on study language `chinese`, independent of interface language. Add English, Japanese and Korean labels and errors in [translations.ts](../frontend/src/i18n/translations.ts). Keep focus, keyboard access, phone touch targets and existing grading shortcuts safe while dialogs are open. Use existing authenticated data reads. No new Firestore schema, PDF storage service, migration or deployment config is planned.

## 4. Release checks

- **Quiz parity** — Compare every PDF number, kind and prompt with a frozen session. Cover new, resumed, reweighted and completed tests, mixed A/B overlap, retries, same ID across kinds, pending outbox writes and deleted records. Verify no quiz writes or resume calls. Check that questions-only files contain no answer data.
- **Article parity** — Export two articles in reverse list order with out-of-order fetch completion. Verify one PDF, both original texts and both immediately following glossaries. Test repeated words, 行 with different readings, unregistered words, fixed elements, edited ranges, missing pinyin, incomplete analysis, revision conflicts and failed downloads. Verify no registration or analysis calls.
- **Print and device** — Render representative pages to images with Poppler and inspect them alongside the actual file in iPhone Files. Check tone marks, CJK glyphs, line breaks, tall rows, page boundaries and grayscale printing. Save both files, switch to airplane mode and open them again. Exercise cancel, retry and a large selection. Verify no PDF controls in other study modes.
- **Regression** — Run `(cd frontend && npx tsc --noEmit)`, `npm test --prefix frontend`, `npm run test:browser --prefix frontend`, `npm run build --prefix frontend`, `npm run test:mixed --prefix backend` and `npm run test:import --prefix backend`. Smoke-test with the emulator and the [signed iPhone workflow](../docs/ios-personal-app.md). Update [README](../README.md) and the [development reference](../docs/development-reference.md) with scope, offline behavior and recovery steps.
