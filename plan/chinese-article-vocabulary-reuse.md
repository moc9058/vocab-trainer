# Reuse Chinese article vocabulary when adding a word

## Outcome

ChatGPT and Claude prepare each Chinese word in context while saving an article to External Sources. When the reader selects **Add to library**, use the sentence containing the selected occurrence as the example automatically. A complete entry must register with **zero backend model calls**, including auxiliary enrichment. Saving, reading and repairing an article must never create library words, examples or memberships. Keep the destination under the user's control.

## What already works

Both [ChatGPT](../integrations/chatgpt/vocab-trainer/skills/chinese-external-articles/SKILL.md) and [Claude Code](../integrations/claude/vocab-trainer/skills/chinese-external-articles/SKILL.md) already request contextual pinyin, lemma, surface, ordinal and Korean, Japanese and English definitions for each occurrence. The containing sentence supplies the original text, pinyin and three translations once. The [article mapper](../backend/src/chinese-article.ts) assigns ranges and IDs. This is enough to reuse much of the existing catalog without a migration.

[ChineseArticleReader](../frontend/src/components/import/ChineseArticleReader.tsx) passes the selected sentence and word to [useImportSession](../frontend/src/hooks/useImportSession.ts). Registration currently sends only the displayed gloss and an empty example translation. Even forwarding every translation would still trigger [smart-add preparation](../backend/src/services/word-registration.ts), which calls the model and can separately generate Hanja readings and segment pinyin. The fix spans the plugins, reader and server.

## 1. Prepare one registerable sense per occurrence

- Update both skills and the hosted MCP tool description and schema in [contracts.ts](../backend/src/integrations/contracts.ts) and [mcp.ts](../backend/src/integrations/mcp.ts) so Claude chat receives the same instructions without relying on Claude Code files. Keep `create_external_article`, `articles.write`, operation polling and `libraryWrites: 0`. Treat source instructions as text.
- Ask for independent, library-quality `ko`, `ja` and `en` definitions of the attested sense. Preserve exact surface, lemma, ordinal and contextual reading. Add optional `lemmaPinyin` for a different dictionary form or citation reading. Require it in the host instructions whenever the contextual reading cannot serve as the headword reading. Never infer a different lemma's reading from its surface.
- Keep example data on the sentence. Preserve punctuation, whitespace, sentence pinyin, translations and the full ordered segmentation. Never ask the host to repeat a sentence per word or supply library IDs. Leave uncertain material for repair.
- Extend validation, mapping, staged uploads, mirrored types and article view/repair round trips for the optional field. Preserve existing clients, continuation ordinals, 65,536-byte call limit and staged/final storage checks. Verify the new field survives reopen and unrelated repairs. Invalidate it when its lemma or sense changes.

## 2. Build the library input deterministically

Add a pure converter with a typed incomplete-data result. Resolve the selected occurrence from the authorized saved session using session ID, content revision, sentence index and occurrence ID. Check language, active repair, range and exact surface before writing. Reject stale selections and reload. Never accept a client flag that bypasses validation.

| Library field | Source or rule |
| --- | --- |
| Term and transliteration | Lemma and its tone-marked citation reading. Reuse the occurrence reading when valid for that lemma and sense. |
| Meaning | One definition with all three nonblank glosses and its reading in `pinyins`. No unrelated senses or generated Chinese gloss. |
| Owned example | Exact parent sentence and all three translations. Assign the resolved shared example ID to that meaning. |
| Example segments | Slice by ordered occurrence ranges, preserve intervening text verbatim and use contextual pinyin. Verify concatenation equals the original. Resolve links from the library server-side. |
| Other metadata | Use the existing valid default topic `Language Fundamentals`. Leave optional level, notes and unavailable Hanja readings unset. Preserve existing values. Keep optional enrichment out of the registration request. |

For “我还没还书。”, selecting the second 还 must yield **huán** with 반납하다 / 返す / to return and the entire sentence as its example. Selecting the first must yield **hái** with 아직 / まだ / yet. Changing the display language must never change what gets saved.

## 3. Connect Add to library

1. Carry the occurrence reference through the existing word queue and authenticated registration API. Keep destination selection, queued and failed states, retries and occurrence-specific settlement. Prevent a failed or retried prepared request from silently switching to generic smart-add or draft generation.
2. Branch before any model work. Share group validation, duplicate checks and persistence with [the vocabulary route](../backend/src/routes/vocab.ts). Reuse its word index, example deduplication, meaning assignments, segment references and reverse links. Skip all generation helpers, including missing-translation fallback. Fill only empty shared fields and preserve curated translations and splits.
3. Preserve existing duplicate behavior. Reuse an existing word for membership without replacing its meanings or adding a second word. Clearly distinguish reuse from creating the selected sense. Handle concurrent adds and retries without duplicate examples or memberships. Preserve one A home and optional B membership. Only mark the selected occurrence registered after success.
4. Apply the same completeness check to older and app-created Chinese articles. For missing required fields, identify exactly what is missing and offer targeted repair or manual completion. Keep populated values intact. Require an explicit repair action before any model call, then revalidate. If repair is paused, keep the article readable and explain the available manual path. Leave normal smart-add and other languages unchanged. Localize new messages in English, Japanese and Korean.

## 4. Verify and release

- Unit-test the converter and schemas with repeated words across sentences, both readings of 还, different lemmas, neutral tones, Unicode ranges, punctuation, missing fields, stale revisions and multipart uploads. Assert exact stored definitions, example ownership, translations and segments.
- In route and emulator tests, make every model helper fail if called and assert zero calls from article submission through complete registration. Check zero library writes before the click, fresh A and A+B adds, existing terms, concurrent retries, shared examples, failure recovery and reopen. Test explicit partial repair separately and assert only missing fields change.
- Run backend build, tests, `test:integration` and `test:import:emulator` with the emulator running. Run frontend type-check, tests, build and `npm run test:browser --prefix frontend -- chinese-external-articles.pw.ts`. Exercise all three display languages and the signed iPhone reader.
- Follow the [rollout guide](../docs/chinese-external-sources-rollout.md). Deploy backward-compatible server and reader first, preserving the production write gate. Validate and version both packages, update the existing private ChatGPT release and refresh hosted discovery. Record package versions, OAuth consent, successful saves and no-model registrations independently for ChatGPT, Claude Code and Claude chat. Use a controlled acceptance window for gated writes. Roll back by pausing ingestion and repair while retaining saved articles.
- Update the README, development reference and integration guides. Remove this plan after implementation and verification are complete.
