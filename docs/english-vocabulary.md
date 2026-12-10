# English vocabulary

The app and MCP use the same English entry. An entry has four fields.

| Field | Create | Edit |
| --- | --- | --- |
| `word` | Required English word or phrase. Case, punctuation and surrounding whitespace are preserved. | Supply a nonblank replacement or omit the field. |
| `definition` | Supply plain text in any language, or leave blank to generate meanings in English (`en`), Korean (`ko`) and Japanese (`ja`). | Supply plain text, including an empty string, or a complete nonblank `{en, ko, ja}` object. |
| `exampleSentences` | Supply ordered English sentences or leave blank for generation. Blank rows are dropped. Repeats and all other supplied text are preserved. | Supply the replacement list, including an empty list, or omit the field. |
| `groups` | Select at least one existing English word group. One A home is required. A B-only selection receives the latest A home plus each selected B group. | Supply the whole desired selection or omit the field. |

When the first A group is missing, create one in the app and select it. Creation
generates only the missing content. It uses supplied context to choose the sense
and stores no entry if generation fails. Editing never triggers generation.
Duplicate creation returns the existing ID without modifying its entry.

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

Firestore records keep `language: "english"`, `term`, and the authoritative
`englishDefinition`. The trimmed lookup key lives in `word_index`. Owned example
IDs retain order and may repeat. The library joins example text from
`example_sentences` and group membership from `word_groups.wordIds`.
Item changes, index updates, example ownership, memberships, word counts and
mutation receipts commit together. MCP receipt and worker semantics are described
in [the integration guide](chatgpt-integration.md#english-vocabulary).

## Vocabulary quiz

Open **English → Vocabulary quiz** to practice the saved English words and
phrases. Reveal each answer to see its definitions and examples, then mark it
Correct or Wrong. The quiz uses the shared word-quiz session and review flow.
Reopening `/english/quiz` resumes an unfinished quiz or review.

The app and quiz use `config/english_vocabulary.ready` as their availability
gate. English activation can preserve the existing collection. The library
displays legacy translations as plain text, and the quiz reads the original
multilingual definitions. Saving an unrelated field preserves those definitions
until the definition is explicitly edited.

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
