# Responsive design and easier-to-press controls

A learner on a phone should be able to find a word, edit it, and grade a quiz answer without zooming or carefully aiming at a glyph. On a wide screen the same workflows should keep related information side by side. Start with the library and quiz because they exercise the two hardest layouts: many actions in a dense row, and a small set of actions used repeatedly.

## Design targets

| Decision | Acceptance criterion |
| --- | --- |
| Touch targets | Give each standalone button, icon action, tab, pagination control and selectable form label a clickable area of at least 44 × 44 CSS pixels. Aim for 48 px height for repeated primary actions such as Reveal and grade. Keep inline links in reading passages in the text flow. |
| Separation | Allow at least 8 px between independent adjacent touch actions. Make a checkbox and its text one target. Let action groups wrap or stack before they crowd each other. |
| Visual hierarchy | Give each step one obvious primary action, or an equally prominent pair for grading. Use consistent type, spacing and secondary button treatments across screens. Give destructive actions a text label and space away from the frequent action. |
| Reflow | At 320 CSS px wide, all actions and their complete labels remain reachable. Confine horizontal scrolling to content that needs it, such as a wide equation. At larger widths, cap reading line length and give lists and toolbars the extra space. |
| Interaction | Give buttons visible pressed, focus-visible, disabled and pending states. Keep keyboard activation, accessible names for icon controls, logical tab order and text zoom. Status and action meaning must be legible without color. |

## Implementation sequence

1. **Measure the current interface.** Inventory the entry points in [Dashboard](../frontend/src/components/Dashboard.tsx), including language selection, English vocabulary, and the separate math routes. Capture phone and desktop baselines for search → edit → save and start → reveal → grade → review. Record the rendered clickable rectangles, overlaps, and clipped labels. Start with merge, tone, save and cancel in [WordList](../frontend/src/components/WordList.tsx), where compact padding is applied directly to buttons. Capture both expanded and collapsed rows.

2. **Establish shared styles and pilot one library row.** Define target sizes, action gaps, focus rings, type sizes and button variants in [index.css](../frontend/src/index.css) alongside the Tailwind entry point. Apply them to native buttons and labels, keeping icons visually small inside larger clickable boxes. In WordList, give the word and meaning the first line on phones and put editing tools on a wrapping row below. Keep edit actions independently focusable and verify tapping them never toggles the parent row. Compare the pilot with the baseline before migrating the pattern.

3. **Adapt navigation, libraries and forms.** In Dashboard and [BrowseView](../frontend/src/components/BrowseView.tsx), let the title and navigation wrap and keep search and the active study language visible. Apply the pilot to word, grammar, expression and English vocabulary lists, group pickers and pagination. Use the available container width to switch between adjacent and stacked fields. In registration, filters and settings dialogs, keep the title, scrollable fields and footer actions reachable in short landscape views and with the keyboard open. Return focus to the opener on dismissal.

4. **Make quiz actions predictable.** Start with the existing mobile sticky action areas in [CombinedQuizTaking](../frontend/src/components/CombinedQuizTaking.tsx). Give Correct and Wrong equal area and stable positions after reveal. Keep End session and Group B removal visually distinct. Check that the last answer line can scroll clear of the action area. Carry the pattern to word, grammar, expression, recall and English quizzes. Reuse existing answer handlers, pending states and outbox ordering. Exercise rapid taps, review, and resume against the existing quiz tests.

5. **Finish the remaining surfaces.** Apply the same control sizes to import and capture, translation, speaking/writing, metrics, login and settings. In import, stack destination controls and reading content when columns no longer fit. Keep capture overlays aligned with the scaled image. Adapt the existing mobile rules in [math.css](../frontend/src/math/math.css) while retaining the math reading layout. Check the narrow [extension panel](../frontend/src/extension/Panel.tsx) and print preview for shared-style regressions. Keep the existing native root responsible for safe-area padding. Exercise English, Japanese and Korean UI labels, and add any new action names to [translations.ts](../frontend/src/i18n/translations.ts).

## Verification and delivery

- Extend the [Playwright browser suite](../frontend/tests/browser) for the pilot library row, quiz grading, and a form dialog. At widths of 320, 390, 768 and 1280 CSS px, check target bounds, page overflow, label wrapping and action visibility. Tap near a target edge and verify only the intended edit or grade occurs. Include a long group name, a multi-line translated label and an expanded example.
- Use keyboard-only navigation and 200% browser zoom for a complete edit and quiz flow. On the iPhone check portrait, landscape, the home indicator, and saving the last field with the keyboard open. Verify that sticky controls do not cover the focused field or the final line of a question.
- For each implementation slice run the frontend type check, unit tests, affected browser specs and production build. Run the complete browser suite before release. Exercise writes against the local emulator. Compare the final screenshots and measurements to the baseline and resolve failed targets before rollout.
- Deliver the verified interface to Cloud Run and the bundled iPhone app through the repository's [deployment instructions](../README.md) and [iPhone update procedure](../docs/ios-personal-app.md). Verify the browser and installed app separately.

## Browser verification

The baseline used the library and mixed quiz at 320 and 1280 CSS px. Heights
below are measured from the rendered buttons.

| Control | Baseline at 320 / 1280 px | Implemented minimum |
| --- | ---: | ---: |
| Edit Word | 36 / 24 px | 44 px |
| Show Answer | 48 / 40 px | 48 px |
| Remove from Group B | 42 / 30 px | 44 px |
| Correct and Wrong | 48 / 48 px | 48 px |
| Merge example segments | 18 / 18 px | 44 px |
| Pinyin tone key | 20 / 20 px | 44 px |
| Save and Cancel in the example editor | 22 / 22 px | 44 px |

With the long group name in the test fixture, the expanded example editor
previously added 1041 px of page overflow at 320 px and 93 px at 1280 px. The
same fixture fits both viewport widths after the changes.

The browser tests attach collapsed and expanded library screenshots and revealed
quiz screenshots at 320, 390, 768 and 1280 CSS px. They check clipped controls,
independent edge taps, the gap between grading buttons, and access to the final
answer line. The short-viewport form test checks the final field, keyboard save,
and return focus on save and Escape. Print preview checks that the worksheet
uses two columns and hides its controls when printed.
