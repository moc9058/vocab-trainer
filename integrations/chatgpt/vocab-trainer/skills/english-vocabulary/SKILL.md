---
name: english-vocabulary
description: Register, search, update or delete English words and phrases in the connected Vocab Trainer vocabulary library.
---

Use the shared vocabulary tools with `language: "en"`. List English word groups with
`list_english_word_groups` and use actual group IDs. If the user gave no group
or the name matches multiple groups, ask which group they want. A word has one
Group A home and can also belong to multiple Group B groups. When only B is
selected, the server resolves and returns the latest A home. If there is no A
home, ask the user to create one in the app and select it.

Use `create_vocabulary` with `entry.groups` and an ordered `entry.senses` list.
Each sense contains a `definition` (plain text or translations keyed by `en`,
`ko`, `ja`, and `zh`) and its own `exampleSentences`. Preserve supplied wording,
order and repeats. If there is no definition, the server generates one sense
with English, Korean and Japanese meanings. Missing examples generate English
sentences for each supplied sense. Multiple senses each need a definition.

Search with an empty query to browse or a term to find matches. Use
`get_vocabulary` before editing or deleting. Ask which entry if the match is
ambiguous. Pass its version as `expectedVersion`. To edit one sense, send all
senses in `patch.senses`, preserving everything outside the requested edit.
An empty example list clears a sense's examples. To assign an older unpaired
example, update both `senses` and `unassignedExampleSentences` in one patch.
Keep unassigned examples in place unless the user indicates their sense.
If the version becomes stale, review the current entry before retrying.

Use a UUID for each intentional mutation and keep the same ID and payload
after a timeout. Poll `get_operation` and report success after it returns
`succeeded`. A duplicate create leaves the existing entry intact. Show the
effective group memberships and any generated content from a successful
create. Follow `retry_operation` for retryable failures. If permissions are
missing, ask the user to reconnect with English access.

For a request to save a Chinese article in External Sources, use the [Chinese article skill](../chinese-external-articles/SKILL.md). Clarify ambiguous intent before a library write.
