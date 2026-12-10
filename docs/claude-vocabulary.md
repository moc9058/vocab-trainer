# Vocab Trainer in Claude

Claude can search, create, update and delete English words and phrases and
Chinese words in your Vocab Trainer library. Both surfaces use the same library,
Google sign-in and operations as the web app. The Claude connection grants
vocabulary and group permissions.

## Claude chat

Open **Customize → Connectors**, add a custom connector named **Vocab Trainer**,
and paste this endpoint:

```text
https://vocab-trainer-frontend-olncevthqa-an.a.run.app/api/integrations/mcp
```

Choose automatic OAuth client registration if prompted. Leave client credentials
blank. Connect, sign in to Vocab Trainer with the existing Google account, and
approve the displayed scopes. Enable the connector in the conversation.
The connector uses the tool descriptions served by Vocab Trainer.
[Claude custom connector setup](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp)

## Claude Code

From the repository root:

```bash
claude plugin validate ./integrations/claude/vocab-trainer
claude --plugin-dir ./integrations/claude/vocab-trainer
```

Run `/mcp`, choose the Vocab Trainer server provided by the plugin, and
authenticate in the browser. Sign in to Vocab Trainer, return to the approval
page and review the grant. Claude Code stores its OAuth credentials and loads
the plugin's vocabulary skill. [Claude Code MCP authentication](https://code.claude.com/docs/en/mcp#authenticate-with-remote-mcp-servers)

## Example requests

- “Look up the English phrase ‘rule of thumb’. If it’s missing, show me the English groups so I can pick one before you add it.”
- “Find the Chinese word 顺便, show me its meanings and groups, and ask me to choose if there are multiple matches.”

Writes run as durable operations. Claude should use the returned operation ID
to check completion. Use that same ID and payload if a response is lost.
For updates and deletes, Claude reads the entry's current version first.

## OAuth and release checks

The OAuth issuer accepts `https://claude.ai/api/mcp/auth_callback` for Claude chat
and `http://localhost:<port>/callback` for the tested Claude Code client. Each
authorization code is tied to the full registered URI and the canonical MCP
resource. Google still returns to Vocab Trainer. Consent grants only the
requested permissions from `vocab.read`, `vocab.write`, `vocab.delete`,
`english.read`, `english.write`, `english.delete`, `groups.read`,
`groups.write` and `offline_access`. The shared discovery catalog also
advertises the grammar scopes used by ChatGPT. The issuer removes those scopes
from Claude grants. Access tokens last one hour and refresh tokens rotate.
The hosted connector can omit the resource parameter because the issuer binds
its grant to the single canonical resource.

| Surface | Verification |
| --- | --- |
| Claude Code 2.1.221 | A disposable local OAuth connection requested the complete advertised scope list, including `offline_access`. The initial exchange and refresh each supplied `resource` and omitted `scope`. The exchange supplied the registered localhost URI and PKCE verifier. |
| Claude chat | Hosted OAuth parameters, actual granted scopes and a vocabulary CRUD round trip are pending account-level verification. |

The [integration emulator suite](chatgpt-integration.md#verification) exercises
the server-side consent, token exchange, expiry, refresh and revocation on both
callback types. In each real client, create a disposable English and Chinese
entry in explicitly chosen groups, poll to completion, search and read back
their IDs, edit one field per entry, and delete each entry. After each write,
compare its content and memberships with the Vocab Trainer app. After deletion,
check search and group views. Verify that closing consent or withholding delete
permission leaves fixtures intact. Record the observed client version, granted
scopes and refresh result for each surface.

To disconnect, revoke the Vocab Trainer connection using the
[existing connection endpoints](chatgpt-integration.md#authorization-and-revocation)
and remove the Claude chat connector or clear authentication in Claude Code
using `/mcp`. Stop loading the plugin to remove its tools and skill.
