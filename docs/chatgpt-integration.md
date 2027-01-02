# ChatGPT ↔ Vocab Trainer

The backend exposes authenticated English vocabulary and Chinese vocabulary and grammar CRUD through
Streamable HTTP MCP. It uses the existing Google login to approve a connection;
no Auth0 account, Google client secret pasted into ChatGPT, or shared API key is
needed. The library remains the existing shared library for allowed accounts.

The `vocab-trainer` package uses the same five tools to find, read, add, edit
and delete vocabulary in either language. Select `en` for English words and
phrases or `zh` for Chinese words. Chinese grammar uses dedicated tools.
English calls require an English grant and the production readiness gate
described in the [English cutover guide](english-vocabulary.md#cutover-and-rollback).
The separate web/mobile registration must refresh its catalog before those
clients can select the shared tools.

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

Ask ChatGPT to “Save this article in Chinese External Sources.” Refresh the tool
catalog and reconnect an existing connection to grant `articles.write`. The
assistant analyzes the supplied text and calls `create_external_article`. The
article appears on the same External Sources list as app imports after the final
operation succeeds. Its receipt includes the article ID, title, sentence count,
word occurrence count, gap count and `libraryWrites: 0`.

Use **Fill missing vocabulary** in the reader for any remaining gaps. Use the
existing vocabulary workflow when you want a particular word added to the library.

Long submissions use consecutive parts below 64 KiB, with the original text and
title only in part zero. An intermediate receipt returns an upload ID and next
part number. Reuse the original operation ID after a lost response and check
the final status before reporting an article as saved. See the
[packaged article skill](../integrations/chatgpt/vocab-trainer/skills/chinese-external-articles/SKILL.md).

## Web and native mobile registration status

The original private package is **Desktop Only**. Its HTTPS server URL does not
make that imported package web-compatible. OpenAI documents that imported MCP
packages can receive this classification, and adding `.app.json` alone does not
remove it. See [Desktop-only plugins](https://learn.chatgpt.com/docs/enterprise/plugin-management).
Do not present the original installation link as a web/mobile connection.

The selected approach preserves the existing Cloud Run backend, Firestore and
Google-approved OAuth connection. No Sites bridge or separate proxy is authorized.
Web OAuth, discovery of all 17 tools and actual profile/word lookup succeeded on
2026-11-03. Native mobile profile invocation also succeeded; full CRUD acceptance remains pending;
server deployment alone does not establish those outcomes.
On 2026-11-03, Safari's ChatGPT Plugins → Add menu exposed **Add custom MCP
server**. The direct OAuth connection was started as **Vocab Trainer Cloud**,
using the existing canonical endpoint. Prefer this personal connection path;
portal submission is not required for private use. OAuth completed and actual web read tools ran successfully. The native iPhone
installed list includes this cloud plugin, and its profile call returned the
same connection ID as web. See the dated
[verification record](chatgpt-integration-progress.md#personal-cloud-connection-2026-11-03).

The first Safari consent POST returned 403. The authorization page used
`Referrer-Policy: no-referrer`, which can suppress the form POST's Origin in
Safari. It now uses `same-origin` so same-origin approval retains provenance
without disclosing OAuth query parameters across origins. Exact Origin, signed
cookie, one-use CSRF and consent checks remain required; null origins are rejected.
Safari also applies CSP form-action to the approval POST's 302 redirect. The
policy permits self and the validated callback origin for the current consent.
The issuer retains support for both `https://chatgpt.com` and
`https://chat.openai.com`.

### Register the existing remote server

The desktop package uses the manifest display name `vocab-trainer`. The
web/mobile registration has its own visible label. For new personal connections,
open ChatGPT Plugins → Add → Add custom MCP server, enter `vocab-trainer` and
the canonical URL below, and select OAuth. Leave client credentials empty for
dynamic registration, then complete consent. For the existing **Vocab Trainer
Cloud** registration, use an in-place label edit and tool refresh if available.
Preserve the working registration until a separately named connection has
passed acceptance if the host requires a replacement.
Preserve the original Desktop Only package while verifying the new connection.
See the [official quickstart](https://developers.openai.com/plugins/quickstart).

If that menu is unavailable, inspect the portal as a fallback. Follow the portal's [remote MCP registration procedure](https://developers.openai.com/plugins/deploy/submission):

1. Inspect existing Vocab Trainer apps/drafts in the selected organization before
   creating anything. Preserve the existing private package until a replacement
   has passed acceptance.
2. Use the remote **With MCP / Connect MCP server** route. The source package is
   `integrations/chatgpt/vocab-trainer/`; its root manifest, MCP declaration and
   skill must remain together if the portal requires a ZIP. A ZIP upload by itself
   is not evidence of a web-capable registered app.
3. Use this exact canonical server URL:
   `https://vocab-trainer-frontend-olncevthqa-an.a.run.app/api/integrations/mcp`.
4. Select OAuth with dynamic client registration (DCR). Do not supply a client
   secret. Discovery advertises authorization, token and registration endpoints.
5. If domain verification is required, record the portal's exact challenge host
   and token before changing the server. The expected route is
   `/.well-known/openai-apps-challenge`, with only the token as a plain-text body.
   The frontend already proxies `/.well-known/` to the backend; it does not serve
   a challenge token yet. Do not substitute a placeholder or another app's token.
6. Complete Google login and consent as described below, then inspect the tool
   scan. Expect 29 tools, including the five shared vocabulary tools, all previous
   vocabulary and grammar tools, groups, profile and durable operation
   status/list/retry. Resolve actual reported errors before
   altering the OAuth redirect-origin allowlist or tool schemas.
7. Use an owner-private installation/test path if the portal offers one. Record
   the returned app ID, plugin ID and installation link exactly. Do not invent an
   app ID or add an `.app.json` binding before the app exists.
8. If the available path requires public publication, review submission, or does
   not permit native mobile access, record the exact limitation and stop that
   transition. Public submission and a new hosting service are not authorized.
   Do not claim that a draft/scan alone resolves Desktop Only.

The available Plugin Creator tools can inspect and update packages; they do not
expose remote app registration or domain verification. Browser access to the
signed-in developer portal is required for those steps.

### Google consent and use

1. Sign in to Vocab Trainer with the usual Google account. If the approval page
   asks for sign-in, follow its Google login link, then return and reload it.
2. Review requested scopes and press Allow. Closing the page cancels approval.
3. Select the registered plugin in a new conversation and ask, for example:
   “Register 后悔 with the Korean meaning 후회하다” or “Show the grammar 把+O+V”.

Account/workspace permissions determine which registration and installation
features are available. The custom MCP plus-menu instructions apply only where
that menu is actually available. Never equate the imported private package, a
custom developer connection and a portal-registered remote app without checking
the actual account and platform behavior.

### Required platform acceptance

Run on ChatGPT web and the native ChatGPT mobile app, with the desktop app fully
quit. Use clearly marked test fixtures and delete only those fixtures afterward.
Record dates, client versions, registered IDs, operation IDs and outcomes; never
record credentials or tokens.

- Install/activate without Desktop Only; complete Google consent and discover tools.
- Confirm the visible label `vocab-trainer` and all five shared vocabulary tools.
  Create, read, update and delete one English entry and one Chinese word on each
  platform using explicitly selected groups. Exercise the legacy word catalog
  and Chinese grammar too. Poll each mutation to terminal success and verify the saved values.
- Read an item created on web from mobile using the same ID, then update it on
  mobile and confirm the change on web and in the existing library UI.
- Verify A/B membership changes preserve the main item and the established A-home
  invariants. Confirm a repeated operation ID does not duplicate a mutation.
- Verify insufficient scopes and a revoked connection are rejected; reconnect
  successfully and verify the intended Google account is used.

Do not mark platform support complete when only metadata, emulator tests, portal
registration, a tool scan or Cloud Run deployment has succeeded.

## English vocabulary

Reconnect the existing cloud connection and approve English
access when the release is open. The existing Chinese grants keep their
permissions. English uses `english.read`, `english.write`, and
`english.delete`, with the applicable group scopes for memberships.

Use `list_english_word_groups` to resolve the user's chosen English group and
use `language: "en"` on the [shared vocabulary tools](#shared-vocabulary-tools).
An empty English query browses the library.

For example, ask to add “table” to a named group with the definition “To postpone
consideration of a proposal.” Leave the examples blank, wait for the operation
to succeed, and read the saved examples under the sense. To add another sense, send the full
revised `patch.senses` list with the current version. A word with an explicit group and no supplied definition
generates meanings in English, Korean and Japanese. See
[English vocabulary and cutover](english-vocabulary.md) for the full schema.

## Shared vocabulary tools

Each call needs the study language `en` or `zh`. Translation keys inside
entries and patches are independent of that selector.

| Tool | Arguments in addition to `language` | Result |
| --- | --- | --- |
| `search_vocabulary` | Optional `query`, `limit`, `cursor`. Chinese also accepts `match`, `searchIn` and `groupId`. | `language`, `items`, `hasMore`, `nextCursor` and English `total` |
| `get_vocabulary` | `itemId`. Chinese also accepts an example `cursor`. | `language`, `itemId`, `version` and the original language-specific fields |
| `create_vocabulary` | `operationId` and `entry`. English uses explicit `entry.groups`. Chinese accepts sibling `targets`. | Durable operation receipt |
| `update_vocabulary` | `operationId`, `itemId`, `expectedVersion`, and the language-specific `patch` | Durable operation receipt |
| `delete_vocabulary` | `operationId`, `itemId` and `expectedVersion` | Durable operation receipt |

Search items contain `itemId`, `language` and the original `id` and entry
fields. English search results include a version. Read the entry immediately
before writing to get its current version. Pass cursors back unchanged, with
the original language and filters. Legacy vocabulary names still accept and
return their original payloads.

The MCP tool descriptors list the grants for each language. OAuth is required
for either language. The selected action checks its existing scopes against
both the token and live grant. English group patches also require
`groups.read` and `groups.write`. A connection with only one language's
scopes can invoke that language when the tool is available in its client.

For English, `get_vocabulary` with `{"language":"en","itemId":"fixture-en"}`
can return the following fixture shape. IDs and versions are illustrative.

```json
{
  "language": "en",
  "itemId": "fixture-en",
  "id": "fixture-en",
  "version": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  "entry": {
    "word": "table",
    "definition": "Defer consideration.",
    "exampleSentences": ["They tabled it."],
    "senses": [
      {
        "definition": "Defer consideration.",
        "exampleSentences": ["They tabled it."]
      }
    ],
    "unassignedExampleSentences": [],
    "groups": ["english-home"]
  }
}
```

Use `entry.senses` for paired English definitions on create. To edit one
sense, read the current entry and send the complete revised `patch.senses`
list with `expectedVersion`. Omit untouched top-level fields.

A Chinese exact search for `测试词条` returns the same identifier fields and
Chinese summary fields. A Chinese get also returns `data`, `groups`, and
`examples` with ownership where recorded.

```json
{
  "language": "zh",
  "items": [{
    "language": "zh",
    "itemId": "fixture-zh",
    "id": "fixture-zh",
    "term": "测试词条",
    "meanings": [{"ko": "테스트 단어", "ja": "後悔する", "en": "regret"}],
    "transliteration": "hòuhuǐ"
  }],
  "hasMore": false,
  "nextCursor": null
}
```

A Chinese create using a fresh UUID can return this queued receipt. The
`kind` is the canonical action. Poll with `get_operation` using the same ID.

```json
{
  "operationId": "f6c2e6bc-3189-42e1-93e9-93aefda6c915",
  "kind": "create_word",
  "status": "queued",
  "stage": "validating",
  "result": null,
  "error": null,
  "expiresAt": 1799539200000,
  "pollAfterMs": 3000
}
```

When an edit or delete uses a stale version, its terminal receipt has
`"status": "failed"` and `"error": {"code":"VERSION_CONFLICT","retryable":false}`.
Read the current item and reconcile the intended change before submitting a
new mutation. If a tool response is lost, check the original operation first.
An equivalent legacy or shared retry with the same UUID and connection finds
the same receipt. A changed effective payload or language with that UUID yields
`IDEMPOTENCY_CONFLICT`.

## Chinese library behavior

- Tools cover word/grammar create, search, get, partial update and delete; group
  listing/creation and membership changes; and operation status/retry.
- Definitions use ISO language keys. Chinese study language is fixed by the server.
- Create may use the server LLM even when supplied fields are complete. Word
  definitions must finish in Korean/Japanese/English; grammar preserves supplied
  explanations and fills Japanese/Korean.
- Registration assigns a real A home, defaulting to the newest A group, plus
  requested B memberships. Words have one A home; grammar may have several.
  No A group is silently created. Word and grammar group IDs are distinct.
- `create_word` with an exact existing Chinese term reuses its ID and moves it
  to the requested A group (or newest A group when omitted). Existing content,
  examples, progress and other B memberships are preserved; requested B groups
  are added. No LLM enrichment is needed for an already existing word. The
  receipt reports `reusedExisting: true` and the resulting `groupAIds`.
  Concurrent creates resolve the term again inside the commit transaction so
  they cannot create a second word. This behavior is specific to MCP
  `create_word`; the shared REST registration API still returns 409 on duplicates.
- Mutations return queued operations. Poll `get_operation` until succeeded or
  failed; never claim that queued means registered. `list_operations` can find
  unfinished work if a conversation is interrupted.
- Authenticated MCP calls have no per-minute request limit or active-mutation cap.
  Accepted mutations wait in the durable worker queue, whose processing concurrency
  remains controlled. Prefer one `list_operations` call for multiple jobs and
  respect `pollAfterMs` (3 seconds). OAuth and connection-management routes retain
  their 60-request/IP/minute ceiling and OAuth registration protections.
  Accepted jobs retain their queued receipt if immediate dispatch fails; the
  durable outbox retries dispatch. Existing request counters do not block MCP calls.
- Reuse the same UUID operationId for the same request. Changing its payload
  yields an idempotency conflict. Retry a retryable failed operation with
  `retry_operation`; GET never starts it again.
- Read an item before editing or deleting it. Send its exact version token.
  Concurrent changes cause VERSION_CONFLICT. Read again and rebuild the patch.
- Definition/description language patches preserve other languages. Array
  replacement is explicit. In Chinese, use `targets.inGroupB` for registration and
  `change_item_groups` with `inGroupB` for an existing word or grammar item.
  Read the effective membership from `inGroupB` on the item response.
- Owned and referenced examples are distinguished. Dropping an owned example does
  not remove another item's reference. Conflicting translations of an existing
  sentence are stored as separate example variants, preserving other consumers.
  Detached example documents are retained for safe garbage collection rather than
  physically deleted during these external mutations. Operation warnings disclose
  this retention. No production cleanup or bulk migration is performed.
- Content mutations on an item with more than 150 owned examples, 200 referenced examples, or operations
  spanning more than 350 writes is rejected without a partial core commit.
  At most 250 groups per domain are handled by a mutation. These are explicit
  implementation limits, not ChatGPT limits.
- Membership-only changes preserve content, indexes and example references and
  do not apply example-count limits. The group and write limits still apply.
- No arbitrary Firestore access, settings changes, quiz grading, progress reset,
  whole-library deletion, or textbook publication is exposed.

## Authorization and revocation

OAuth authorization code + S256 PKCE uses a one-use two-minute code and ten-minute
approval request. Access tokens last one hour. Refresh tokens rotate, last 30 days,
and revoke the connection on reuse. Clients and connections expire after 90 days;
reconnect when necessary. Only token hashes are stored. Tokens are bound to the
canonical MCP resource and registered exact ChatGPT redirect URI.

Every call and uncommitted worker transaction checks the live connection,
allowlist and scopes. Removing an allowed email or disabling a connection blocks
future access. Already committed work can finish derived metadata reconciliation.
Existing Safari extension and mobile bearer tokens do not authorize this endpoint.

To inspect connections while signed in, GET `/api/integrations/connections`.
To revoke one, POST `/api/integrations/connections/revoke` with `{ "id": "..." }`
from the canonical Vocab Trainer origin, using the existing login cookie.
OAuth clients may also use the advertised standard revocation endpoint.
There is currently no frontend connection-management panel.

Operations retain full inputs for 30 days, then the reconciler removes input and
checkpoints. Hash receipts remain until the 90-day TTL. Reads of expired operations
are denied even before TTL executes. Do not automatically replay an expired request
under a new ID. Logs include safe operation identifiers and error codes, not tokens.

## Hosting and setup

All integration routes are disabled unless `INTEGRATIONS_ENABLED=true` and existing
Google auth is configured. The public origin is the origin of the first existing
Google redirect URI. Use the canonical frontend hostname for consent and MCP.

After code deployment, provision the dedicated queue, invoker identity, recovery
scheduler, TTL fields and nonsecret Cloud Run settings:

```bash
cd backend
npx tsx scripts/setup-integration-jobs.ts vocab-trainer-490014 asia-northeast1
```

The script preserves the import queue and existing Cloud Run environment values.
No `--auth`, `--llm`, `--prompts`, seed load or textbook sync is required. New
settings are INTEGRATIONS_ENABLED, INTEGRATION_TASK_PROJECT,
INTEGRATION_TASK_REGION, INTEGRATION_TASK_QUEUE, INTEGRATION_WORKER_URL and
INTEGRATION_TASK_ACCOUNT. No signing key or external OAuth provider is needed for
the built-in issuer. The earlier optional JWT verifier module is not a live route.

Normal Bash/PowerShell deploys validate the integration queue and scheduler when
enabled. Disable acceptance by setting INTEGRATIONS_ENABLED=false. Before rolling
back to code that lacks workers, pause the dedicated queue/scheduler and inspect
running/core-committed operations. A code rollback does not undo saved data.

Local compose includes a separate integration worker. In host development it can
also be run with an explicitly selected emulator:

```bash
FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 npm run dev:integration-worker --prefix backend
```

The local worker refuses a production fallback. HTTP OIDC worker routes never have
an emulator authentication bypass. Cloud Tasks and Cloud Scheduler use a dedicated
Google service account and exact OIDC audience; generic queue headers do not grant
access. Each mutation's core item/index/groups/examples and receipt commit in one
transaction. A durable outbox covers enqueue failures; leases fence stale workers.

## Verification

```bash
npm run build --prefix backend
npm test --prefix backend
npm run test:mixed --prefix backend
FIRESTORE_EMULATOR_HOST=127.0.0.1:8189 npm run test:integration:emulator --prefix backend
(cd frontend && npx tsc --noEmit)
npm test --prefix frontend
npm run build --prefix frontend
```

The integration emulator tests use isolated projects and fake LLM responses. They
exercise Google-cookie boundary helpers, OAuth PKCE/code replay/refresh reuse,
word and grammar CRUD, language preservation, groups, shared examples, version
conflicts, worker restarts and legacy index rename races. HTTP tests initialize
MCP and list tools through the actual SDK transport and reject unauthenticated
worker calls. Real Google OAuth and actual ChatGPT conversation acceptance remain
separate account-level checks.

## Sources

The implementation follows [OpenAI MCP connection guidance](https://developers.openai.com/api/docs/guides/custom-mcp-server),
[MCP authentication guidance](https://developers.openai.com/plugins/build/auth),
and [MCP server guidance](https://developers.openai.com/plugins/build/mcp-server).

### Required Korean meanings (2026-11-13)

New `create_word` and `create_grammar` records always include Korean (`ko`) for
every meaning/description through the shared server preparation services.
Supplied Korean is preserved and missing Korean is generated; incomplete
responses fail before registration. This is independent of display preferences.
Exact existing-word reuse remains a membership operation and preserves content.
