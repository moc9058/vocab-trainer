# Chinese External Sources rollout

## Status on December 30, 2026

| Surface | Verified state |
| --- | --- |
| ChatGPT | The existing private **vocab-trainer** plugin is on version **1.4.0**. The published package contains the Chinese External Articles skill and requests the `articles.write` OAuth scope. [Private plugin](https://chatgpt.com/plugins/plugins_6ae824b0a8448191b566627d8906ee1b) |
| Claude Code | The repository package is on version **1.3.0**. Claude CLI validated the manifest, discovered both skills, and reported the package's MCP server as connected when loaded with `--plugin-dir`. |
| Claude chat | The custom connector uses Vocab Trainer's hosted MCP tool catalog and discovers the article permission through OAuth metadata. A fresh consent and an article save from Claude chat still need live verification. |
| Production | The compatible reader and API are deployed. `CHINESE_ARTICLE_WRITES_DISABLED=true` keeps new chat submissions and automatic repair paused. Existing articles remain readable, and app imports use the previous analysis schema while staged. |
| iPhone | Production assets synced. Signed build, signature and provisioning checks, installation, and launch remain pending. |

Commit `eeffdda` added the article reader, MCP ingestion, and repair. Backend
and frontend tests, Chromium and WebKit checks, and the local Firestore
workflow passed for that implementation. A real-model repair in the local
workflow filled the missing particle 了. A second request did not call the model.
Production article saves from ChatGPT and Claude remain pending.

## Vocabulary reuse update

The repository packages for this update are ChatGPT **1.5.0** and Claude Code
**1.4.0**. The hosted catalog adds `get_article_vocabulary` under
`vocab.read`. Full inline article analysis remains available under
`articles.write`. Verify that freshly authorized connections discover these
scopes and tools before scheduling live article saves.

The emulator verifies selective gloss completion in web jobs and part analysis,
staged references with scope and version checks, and concurrent model-free
reader registration. Browser checks cover Korean, Japanese and English gloss
selection. Claude Code's manifest validates and the CLI discovers a connected
MCP server. Keep host package version, authenticated discovery, live saves and
article registrations separate in the acceptance record.

## Package sources and verification

- Edit the ChatGPT manifest, MCP configuration, and skills in
  [the ChatGPT package](../integrations/chatgpt/vocab-trainer/). Publish package
  changes to the existing private plugin and verify the release in the account.
  Follow the [ChatGPT integration guide](chatgpt-integration.md).
- Edit the manifest, MCP configuration, and skills in
  [the Claude Code package](../integrations/claude/vocab-trainer/). Validate it
  and load that directory from the repository root. For Claude chat, verify
  discovery against the existing custom connector and its authenticated
  session. Follow the [Claude integration guide](claude-vocabulary.md).

```bash
claude plugin validate ./integrations/claude/vocab-trainer
claude --plugin-dir ./integrations/claude/vocab-trainer mcp list
npm run test:integration --prefix backend
npm run test:import:emulator --prefix backend
npm run test:browser --prefix frontend -- chinese-external-articles.pw.ts
```

Start the local Firestore emulator before running `test:import:emulator`.

## Acceptance and production controls

1. Verify the compatible reader and API, then refresh each host's tool catalog.
   Reconnect with consent for `articles.write` and confirm that each host
   discovers `create_external_article` and `get_article_vocabulary`. Grant
   `vocab.read` when verifying reuse. Successful package validation,
   discovery, and consent are separate from a successful article save.
2. When opening the production acceptance window, deploy with
   `CHINESE_ARTICLE_WRITES_DISABLED=false ./deploy.sh`. The deploy script
   preserves the current setting when the variable is omitted.
3. From ChatGPT and Claude chat, independently save a short Chinese sample
   such as “我还没还书。” and wait for final success. Match the returned
   article ID to the item in External Sources and confirm the exact source,
   contextual readings, sentence translations, and `libraryWrites: 0`.
   Look up a known sense, submit its reference, and verify that registration
   from the reader creates the selected meaning and owned source example with
   zero backend model calls. Check that article saving and gap repair leave the vocabulary library
   untouched. Verify the reader on MOON_iPhone using the
   [signed iPhone update procedure](ios-personal-app.md#署名エラーの復旧と検査付き更新).
4. If release checks fail, deploy with
   `CHINESE_ARTICLE_WRITES_DISABLED=true ./deploy.sh` to pause new chat saves
   and automatic repair. Preserve saved articles, uploaded parts, and receipts
   under their normal retention rules.

Record the verified results here. Follow the repository's
[plan cleanup rule](../AGENTS.md#plan-file-cleanup) after completing the checks in
[the implementation plan](../plan/chinese-external-source-articles.md), and
remove the plan link when the plan file is deleted.
