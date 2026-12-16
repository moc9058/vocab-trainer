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
