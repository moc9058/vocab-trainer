# Shared vocabulary tools for ChatGPT and Claude

## Delivery target

Let both clients discover and call the same five English and Chinese vocabulary tools at the existing `/api/integrations/mcp` endpoint. Display the exact lowercase name `vocab-trainer` in each client. Ship the shared tools alongside every current tool. Removing legacy names would be a separate release decision.

## 1. Define the public contract

In [contracts.ts](../backend/src/integrations/contracts.ts), distinguish public MCP names from canonical backend actions. Require an explicit study-language discriminator, `language: "en" | "zh"`, for all five new tools. Keep translation languages inside definitions independent of this selector. Normalize the following calls to the existing action and validated payload.

| Shared tool | Shared input after language | English action | Chinese action |
| --- | --- | --- | --- |
| `search_vocabulary` | Optional query, limit and cursor. Chinese also accepts match, searchIn and groupId. | `search_english_words` | `search_words` |
| `get_vocabulary` | itemId. Chinese also accepts an example cursor. | `get_english_word` | `get_word` |
| `create_vocabulary` | operationId and entry. English entry uses englishCreate. Chinese entry uses wordData and accepts optional sibling targets. | `create_english_word` | `create_word` |
| `update_vocabulary` | operationId, itemId, expectedVersion and a language-specific patch | `update_english_word` | `update_word` |
| `delete_vocabulary` | operationId, itemId and expectedVersion | `delete_english_word` | `delete_word` |

Reuse the existing validators, defaults, size limits and opaque version formats. Reject unsupported fields, including Chinese search filters on English calls. Publish an object-root input schema compatible with both clients and test its actual MCP serialization. Validate the selected branch strictly on the server. For Chinese creates map entry to word before invoking the canonical action.

For shared reads, return language plus a common item identifier and version wherever the existing action supplies them. Retain language-specific entry data, membership, example ownership and pagination. Shared searches return items, hasMore and nextCursor. Treat cursors as opaque and preserve their canonical search context. Writes return the existing operation receipt and polling hints. Document response examples from fixtures for both languages, including a queued create and a version conflict. Preserve the existing tools' wire formats.

## 2. Route once and preserve authorization and retries

- Register the five tools in [mcp.ts](../backend/src/integrations/mcp.ts) with accurate read and destructive annotations. Resolve the validated language and verb to a canonical action before permission checks, execution and hashing. Use the same [service dispatcher](../backend/src/integrations/service.ts) for shared and legacy calls. Keep group lookup and membership, Chinese grammar and operation tracking on their current tools.
- Replace name-based scope inference for shared calls with the selected action's existing scope calculation. Include input-dependent group permissions for English updates. Describe alternative language grants in discovery metadata and verify how each host handles a single-language grant. Enforce live authorization in the service for every call, including operation reads and retries. Preserve Claude's vocabulary-only restriction.
- Submit the canonical action and canonical validated input to the [operation store](../backend/src/integrations/operations.ts). The current hash includes the action name. An equivalent legacy/shared retry on the same connection must find the same receipt and cause one mutation. A reused UUID with different effective input or language must retain conflict handling. Keep stored action names, worker dispatch, ownership checks and historical records readable across deployment and rollback.
- Preserve group and duplicate semantics. English requires explicit group IDs and preserves an existing duplicate. Chinese creation can move an existing word's A home and add B memberships. Use the appropriate group lookup before create and confirm a duplicate's intended destination. Retain partial translation edits, owned versus referenced examples and the distinction between deletion and B removal.

## 3. Update the client packages and visible names

| Surface | Implementation and acceptance |
| --- | --- |
| ChatGPT package | Set extensions.com.openai.interface.displayName in [plugin.json](../integrations/chatgpt/vocab-trainer/plugin.json) to `vocab-trainer`. Keep its existing package identity and server key. Update both packaged skills to prefer shared calls for vocabulary and the existing grammar/group tools for their respective tasks. Bump the package version and update the existing private installation. |
| ChatGPT cloud connection | Inspect the existing registration documented as **Vocab Trainer Cloud**. Change its visible label in place where supported and refresh tool discovery. Check the label and a real invocation on web and native mobile. |
| Claude Code | The [plugin manifest](../integrations/claude/vocab-trainer/.claude-plugin/plugin.json) and server key already use `vocab-trainer`. Verify the rendered name, set the supported display field explicitly if needed, update the vocabulary skill and bump the package version. Validate and reload the package. |
| Claude chat | Update the setup label in the [connector guide](../docs/claude-vocabulary.md) and inspect the installed connector's name separately. Verify `vocab-trainer` and shared tool discovery in chat. |

Keep existing endpoint, OAuth resource, callbacks, scopes and registration identities. If a host cannot rename an installed connector in place, record the limitation and validate a separately named connection before retiring the working one. Update the [ChatGPT integration guide](../docs/chatgpt-integration.md), Claude guide and tool inventories to distinguish package names from installed connector labels.

## 4. Verify compatibility before switching clients

1. Extend the contract and MCP tests. Discover both catalogs and assert all previous names and schemas still work, plus the five shared names. Cover both language branches, omitted/invalid language, mismatched fields, signed cursors, missing permissions, revoked grants and Claude grammar restrictions. Run `npm run build --prefix backend` and `npm run test:integration --prefix backend`.
2. Run `npm run test:integration:emulator --prefix backend` against the local emulator per the ChatGPT guide. Exercise each language through create, poll, search, get, update and delete. Compare legacy/shared results, group membership and post-delete search. Cover stale versions, duplicate creation, same-ID cross-name retries in both orders, concurrent submissions, mismatched payloads, and polling/retrying a pre-upgrade operation. Verify a denied call makes no write.
3. Deploy the additive server first. With the existing clients still installed, invoke a legacy tool and discover the new catalog. Verify the production English availability gate using the [English cutover guide](../docs/english-vocabulary.md). If English returns ENGLISH_UNAVAILABLE, record the blocked acceptance case and handle cutover as a separate data operation.
4. Update the skills and registrations. On ChatGPT desktop, its web/mobile cloud connection, Claude Code and Claude chat, verify the visible label and tool discovery. Exercise both language CRUD flows with disposable entries and explicitly chosen groups. Check results in Vocab Trainer, including cleanup, and record client, language, tool, operation outcome and any unverified surface. Repeat a legacy call after the client switch.
5. If a client update fails, restore the previous package or connector configuration while keeping the additive server available. If a server rollback is needed, switch clients back to legacy tools first, verify queued canonical operations still complete, and check an existing connection after rollback. Keep the legacy tools available when this plan is complete.
