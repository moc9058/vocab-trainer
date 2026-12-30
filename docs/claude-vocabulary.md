# Vocab Trainer in Claude

Claude chat and Claude Code can find, read, add, edit and delete English words
and phrases or Chinese words through the same five vocabulary tools. Each call
selects its study language. Both surfaces use the same library, Google sign-in
and operations as the Vocab Trainer web app. The Claude connection grants
vocabulary and group permissions. Live English CRUD requires the production
readiness gate described in the [English cutover guide](english-vocabulary.md#optional-legacy-data-reset-and-rollback).

## Save a Chinese article

Before generating vocabulary definitions, the article workflow can call
`get_article_vocabulary` with `vocab.read`. It looks up exact Chinese lemmas and
returns candidate readings, glosses and temporary references. The host submits
a confirmed contextual match as `senseRef` plus missing glosses only. If read
consent is unavailable, reconnect to enable reuse or submit full inline analysis
with `articles.write`. A stale reference can be refreshed on the failed part
without restarting the upload. The reader registers saved occurrences only
after you choose **Add to library** and select a destination.


Check the [Chinese External Sources rollout](chinese-external-sources-rollout.md)
for the current release status and acceptance checks.

Ask Claude to “Save this article in Chinese External Sources.” Refresh the tool
catalog and reconnect an existing connection to grant `articles.write`. The
assistant analyzes the supplied text and calls `create_external_article`. The
article appears on the same External Sources list as app imports after the final
operation succeeds. Its receipt includes the article ID, title, sentence count,
word occurrence count, gap count and `libraryWrites: 0`.

Use **Fill missing vocabulary** in the reader for any remaining gaps. Use the
existing vocabulary workflow when you want a particular word added to the library.

Claude discovers `articles.write` from OAuth metadata. Granting it does not
change the existing Claude restrictions on grammar tools. See the
[packaged article skill](../integrations/claude/vocab-trainer/skills/chinese-external-articles/SKILL.md).

## Claude chat

Open **Plugins → Connectors → Add → Add custom connector** in Claude Desktop,
or open the Connectors page in Claude chat. Name it **vocab-trainer** and paste
this endpoint:

```text
https://vocab-trainer-frontend-olncevthqa-an.a.run.app/api/integrations/mcp
```

Choose automatic OAuth client registration if prompted. Leave client credentials
blank. Connect, sign in to Vocab Trainer with the existing Google account, and
approve the displayed scopes. Enable the connector in the conversation.
The connector label is set in Claude chat independently of the Claude Code
package name. Claude documents that editing a custom connector requires removal
and re-adding and that it can reject a second registration for the same URL.
Keep the working connector if a parallel registration cannot be validated.
The connector uses the tool descriptions served by Vocab Trainer.
[Claude custom connector setup](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp)

## Claude Code

From the repository root:

```bash
claude plugin validate ./integrations/claude/vocab-trainer
claude --plugin-dir ./integrations/claude/vocab-trainer
```

Run `/mcp`, choose the `vocab-trainer` server provided by the plugin, and
authenticate in the browser. Sign in to Vocab Trainer, return to the approval
page and review the grant. Claude Code stores its OAuth credentials and loads
the plugin's vocabulary skill. [Claude Code MCP authentication](https://code.claude.com/docs/en/mcp#authenticate-with-remote-mcp-servers)

## Example requests

- “Look up the English phrase ‘rule of thumb’. If it’s missing, show me the English groups so I can pick one before you add it.”
- “Find the Chinese word 顺便, show me its meanings and groups, and ask me to choose if there are multiple matches.”

Writes run as durable operations. Claude should use the returned operation ID
to check completion. Use that same ID and payload if a response is lost.
For updates and deletes, Claude reads the entry's current version first.
Both surfaces discover 24 tools, including `create_external_article`, `search_vocabulary`,
`get_vocabulary`, `create_vocabulary`, `update_vocabulary` and
`delete_vocabulary`. Each shared call selects English with `language: "en"`
or Chinese with `language: "zh"`. English creates can send `entry.senses`
with examples under each definition. English edits that change senses send
the complete revised `patch.senses` list with the current version.
Vocabulary, group and operation tools from
the previous release remain available. See the
[shared contract and examples](chatgpt-integration.md#shared-vocabulary-tools).

## OAuth and release checks

The OAuth issuer accepts `https://claude.ai/api/mcp/auth_callback` for Claude chat
and `http://localhost:<port>/callback` for the tested Claude Code client. Each
authorization code is tied to the full registered URI and the canonical MCP
resource. Google still returns to Vocab Trainer. Consent grants only the
requested permissions from `vocab.read`, `vocab.write`, `vocab.delete`,
`english.read`, `english.write`, `english.delete`, `groups.read`,
`groups.write`, `articles.write` and `offline_access`. The shared discovery catalog also
advertises the grammar scopes used by ChatGPT. The issuer removes those scopes
from Claude grants. Access tokens last one hour and refresh tokens rotate.
The hosted connector can omit the resource parameter because the issuer binds
its grant to the single canonical resource.

| Surface | Verification before the shared tool release on 2026-12-10 |
| --- | --- |
| Claude chat in Claude Desktop 18.57950.2 | Automatic registration used the hosted callback. Authorization requested every advertised scope, including `offline_access`, plus the canonical `resource`. The live grant contained the nine scopes shown above. Claude discovered 18 tools and completed Chinese create, search, read, update and delete. The former group and global search no longer contained the fixture. A read-only call succeeded after forced access-token expiry, and Firestore showed refresh rotation. The test connection was revoked. |
| Claude Code 2.1.221 | A disposable local OAuth connection requested the complete advertised scope list, including `offline_access`. The initial exchange and refresh each supplied `resource` and omitted `scope`. The exchange supplied the registered localhost URI and PKCE verifier. |
| Claude Code 2.1.341 | A fresh session loaded the plugin and skill, requested the full advertised scope list and signed in with a dynamic localhost port. The live grant contained the nine scopes shown above. Chinese create, search, read, update and deletion succeeded using the plugin's MCP tools, with tool approvals. Firestore confirmed the update, removal from the former group and refresh-token rotation after forced access-token expiry. The test connection was revoked. |

The [integration emulator suite](chatgpt-integration.md#verification) exercises
the server-side consent, token exchange, expiry, refresh and revocation on both
callback types. English CRUD passed in the emulator. Hosted English calls
returned `ENGLISH_UNAVAILABLE` because the production English vocabulary cutover
had not run. Follow the [English vocabulary cutover procedure](english-vocabulary.md#optional-legacy-data-reset-and-rollback)
before running the live English acceptance test.

In each real client, create a disposable entry in an explicitly chosen group,
poll to completion, search and read it back by ID, edit one field, and delete it. After each write,
compare its content and memberships with the Vocab Trainer app. After deletion,
check search and group views. Verify that closing consent or withholding delete
permission leaves fixtures intact. Record the observed client version, granted
scopes and refresh result for each surface.

To disconnect, revoke the Vocab Trainer connection using the
[existing connection endpoints](chatgpt-integration.md#authorization-and-revocation)
and remove the Claude chat connector or clear authentication in Claude Code
using `/mcp`. Stop loading the plugin to remove its tools and skill.
