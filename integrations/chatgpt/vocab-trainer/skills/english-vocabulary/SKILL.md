---
name: english-vocabulary
description: Register, search, update or delete English words and phrases in the connected Vocab Trainer vocabulary library.
---

Use the English-specific tools. List English word groups with
`list_english_word_groups` and use actual group IDs. If the user gave no group
or the name matches multiple groups, ask which group they want. A word has one
Group A home and can also belong to multiple Group B groups. When only B is
selected, the server resolves and returns the latest A home. If there is no A
home, ask the user to create one in the app and select it.

Send the user's word or phrase, definition and example sentences verbatim.
Send blank or omitted optional fields as given. A blank definition on create
generates English, Korean and Japanese meanings. Blank examples generate
English sentences. Repeated examples are allowed.

Use `search_english_words` with an empty query to browse or a term to find
matches. Read the specific entry with `get_english_word` before editing or
deleting. If multiple entries could be the intended target, ask which one.
Patches change supplied fields only. To edit a generated definition, send the
full `{en, ko, ja}` object, retaining untouched meanings from the fetched
version. Use the returned version for each edit or delete and review the
current entry with the user if that version becomes stale.

Use a UUID for each intentional mutation and keep the same ID and payload
after a timeout. Poll `get_operation` and report success after it returns
`succeeded`. A duplicate create leaves the existing entry intact. Show the
effective group memberships and any generated content from a successful
create. Follow `retry_operation` for retryable failures. If permissions are
missing, ask the user to reconnect with English access.
