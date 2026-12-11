# English vocabulary

The app and MCP use the same English entry. Each word or phrase has one Group A
home, optional Group B memberships and an ordered list of senses.

| Field | Behavior |
| --- | --- |
| `word` | Required on create. Case, punctuation and surrounding whitespace are preserved. |
| `senses` | Up to 10 senses. Each `definition` is plain text or a translation object with one or more nonblank `en`, `ko`, `ja` or `zh` values. Each `exampleSentences` list holds up to 10 ordered English sentences. Blank rows are dropped and repetitions are kept. |
| `unassignedExampleSentences` | Examples from old entries whose senses are unknown. To assign an example, move it into a sense and replace both lists in one patch. |
| `groups` | Select at least one existing English group on create. A B-only selection receives the latest A home plus the selected B groups. Supply the whole selection when editing memberships. |

On create, a blank definition is generated in English, Korean and Japanese.
The server uses the sense's examples and the entry's other senses as context.
Creating without any senses supplied generates one sense. The server fills
empty example lists and preserves supplied sentences. A generation failure saves no entry. Duplicate
creation returns the existing ID and preserves its content and groups.

In the app, **Add word** becomes available after you enter a nonblank term and
select at least one group. After submission, the form clears the term,
definitions and examples and keeps the selected groups so you can enter the
next word. Up to four additions save at once, with any additional entries
waiting for a slot. Each result appears below the form and in the library.
Retry uses the original input and operation ID. Use **Edit submission** to
correct a failed entry. Pending and failed submissions stay in memory while
you navigate within the app, so keep the app open until you finish them.

Editing replaces the `senses` or unassigned list when supplied and preserves
omitted fields. An empty example list clears that sense's examples. Editing
never triggers generation.

## API

The authenticated collection is `/api/english/vocabulary`. Browse or search
with `GET ?query=...&limit=20` and pass the returned `after` value for the next
page. The result includes `items`, `total` for the library, and `after`.
`GET /:id` returns `{id, version, entry}`. `POST` takes
`{operationId, entry}` and returns 201 with that same shape. `PATCH /:id`
takes `{operationId, expectedVersion, patch}` and returns the updated record.
`DELETE /:id` takes `{operationId, expectedVersion}` and returns 204. Use a UUID
and replay the same payload after an ambiguous network failure. Retain the
version from the record and refetch on a version conflict. Invalid input returns
400, a missing or foreign ID 404, a duplicate or stale version 409, and failed
generation 503 with `ENGLISH_GENERATION_FAILED`.

English groups use `GET /api/vocab/english/groups` and the existing scoped group
creation route. Changes to English word membership use the entry patch. Legacy
English word and grammar mutation routes return `ENGLISH_CLIENT_UPGRADE` where
their payload cannot represent the new operation.

Search and get return `senses` and `unassignedExampleSentences` alongside
the flat compatibility fields `definition` and `exampleSentences`.
Older clients can continue to create and edit single-sense entries with flat
fields. A flat content patch to an entry with multiple senses, or a sense
and unassigned examples, returns `409 ENGLISH_CLIENT_UPGRADE`. Send either
paired or flat content fields in a write. The version and operation ID have
the same meaning for both shapes.

Firestore stores `englishSenses` with ordered example IDs per sense and
`englishUnassignedExampleIds` for unpaired examples. The word-level
`exampleIds` holds every owned example ID for cleanup and reference checks.
Word, index, examples, group memberships, counts and mutation receipts are
updated transactionally. Existing single-definition entries read as one
sense. When a legacy entry has several definitions, its existing examples
stay unassigned. This projection needs no bulk rewrite. See the
[integration guide](chatgpt-integration.md#english-vocabulary) for MCP examples.

## Vocabulary quiz

Open **English → Vocabulary quiz** to practice the saved English words and
phrases. Reveal each answer to see its definitions with their paired examples, then mark it
Correct or Wrong. The quiz uses the shared word-quiz session and review flow.
Reopening `/english/quiz` resumes an unfinished quiz or review.

The app and quiz use `config/english_vocabulary.ready` as their availability
gate. English activation can preserve the existing collection. The library and quiz preserve existing translations and display unassigned
examples separately. Each translation has its own language label in the library
and quiz, including Chinese translations from legacy entries. Saving an unrelated
field preserves the sense data.

## Optional legacy-data reset and rollback

Deploy the compatible backend and worker, then check that old revisions no
longer serve traffic or process queued work. The English screen and new word
writes default to closed until `config/english_vocabulary.ready` becomes true.
The procedure below applies when explicitly clearing legacy English data.
The ordinary deploy script does not run it.

Use Node 24 and set a private snapshot path outside the repository. The script
defaults to a read-only inventory. Production requires the exact target below
and rejects `FIRESTORE_EMULATOR_HOST`. Emulator commands require that variable
and an isolated `demo-*` project.

```bash
npm run english:reset --prefix backend -- --target=production --project=vocab-trainer-490014 --database=vocab-database
```

1. Add `--freeze --manifest /private/path/english-reset.json` to fence English
   writes and capture the final snapshot. Review totals and ambiguous legacy
   ownership before applying. The snapshot stores affected entries and shared
   records with typed Firestore values and preconditions. Keep it private.
2. Rehearse restoring the exact snapshot into an empty emulator project.

   ```bash
   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 npm run english:reset --prefix backend -- \
     --target=emulator --project=demo-english-restore --database='(default)' \
     --restore-rehearsal --manifest /private/path/english-reset.json
   ```

3. Run the production command with `--apply --manifest /private/path/english-reset.json`.
   Resume interruptions with the same manifest. The Firestore checkpoint commits
   with each batch. The command reports missing and conflicting documents and
   stops until they are resolved. Use `--batch-limit=1` to rehearse interruption.
4. Run `--verify` with the same manifest. The verifier checks zero primary
   and cached counts, expected membership/index/relationship changes, and sampled
   non-English and ISO-`en` controls. Review the remaining ambiguous records.
5. Run `--reopen` with the same manifest after verification. The app and
   newly consented ChatGPT clients can now create English entries. Reapplying
   the manifest after reopening returns the completed checkpoint without
   touching new entries.

If a partial or complete reset needs reversal before reopening, run
`--rollback` against the same target and manifest. The command restores only
applied records, checks current values before restoring, then validates the
restored inventory. English stays paused after rollback. A new cutover uses a
new snapshot. Cloud Run revision rollback cannot restore Firestore records.
