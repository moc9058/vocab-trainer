# LEET source assets

`QuestionProfiles.json` (v3.0), `ExamWriter.md`, and `DesignGuide.md` (edition 3)
are the three attachments to [Design of LSAT/LEET practice question generator](https://app.notion.com/p/43869428c86180fe81c2d54ce867586a).
Question profiles describe positions and contain no released question text or keys.
`SHA256SUMS` records the imported bytes and the application-authored prompts and policies.

Standard uses the operational guidance in `roles/engineer.md` and
`roles/solver.md`. The writer gets the selected assignment and, during repair,
the specific rejected material. The solver gets one frozen printed question.
The imported reference documents and the other role prompts are retained as
historical references. Their multi-pass instructions do not apply to Standard.

Preview and acceptance pin the workflow, catalog, active prompt hashes, response
schemas, rendering, output budgets, and release policy. A worker ends a job
whose pinned version is unavailable.

Phase 1 uses the Logical Reasoning Question Engineering guide v1.0 from the
[Logical Reasoning Notion page](https://app.notion.com/p/moc9058/Logical-Reasoning-43969428c861806eb7ebdb1000fafc71).
The operation cards adapt §5, with original abstract examples. The position
mapping records individual guide references for identified mechanisms.
Editorial entries use compatible QuestionProfiles tasks; those positions
lack verified individual operation labels in the guide. Presentation and
polarity follow the existing catalog, whose labels sometimes differ from the
guide's source-paper audit. The menus implement the ordered subsets in §4.1.
The LR-only prompt supplements keep the baseline prompt bytes and pins
available for existing work. Historical stories and keys stay out of live prompts.


Phase 2 adds LR verifier prompt supplements for the writer and blind solver.
Their hashes, the verified response schemas and the verification policy use
a separate job pin. The verifier uses original scripted cases and the guide's
§§9–10 as regression evidence. Worked stories and historical keys stay out
of live prompts.

The six-year LR audit retains the guide's §12 format and stem codes in a separate
asset. Eighty existing catalog positions crosswalk by year and question, and
160 positions await paper-level review. The overlay contains no source items or
historical answer sequence. Exceptional response supplements pin their own
writer schema and rendering policy. Timed mocks draw compatible original
recipes using a separately versioned assembly policy.
