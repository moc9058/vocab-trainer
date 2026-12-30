# Development Reference

Detailed implementation and operational notes, originally maintained in `CLAUDE.md`.
Read [AGENTS.md](../AGENTS.md) for the shared working instructions and
[README.md](../README.md) for setup and the API reference. Commands below run from
the repository root unless a `cd` is shown. Historical audits describe their dated
observations; current mixed-quiz behavior is specified in
[Live Group B](live-group-b-quiz.md).

## Commands

### Backend
```bash
cd backend && npm run dev               # Dev server with watch AGAINST PRODUCTION Firestore (tsx watch src/index.ts; needs ADC + FIRESTORE_PROJECT in .env)
cd backend && npm run dev:local         # Dev server against the LOCAL Firestore emulator (scripts/dev-local.ts forces FIRESTORE_EMULATOR_HOST=localhost:8080 before importing src/index.ts; preflight-pings the emulator). Start the emulator first: docker compose up -d firestore
cd backend && npm run seed:download     # Sample PRODUCTION -> backend/data/local-seed/ JSON snapshot (READ-ONLY; deletes FIRESTORE_EMULATOR_HOST at top so it always reads prod). [--language=<a,b>] [--words=N] [--grammar=N] [--expressions=N] — stride-samples per language, closes over example_sentences/word_index/progress/flags/groups, strips outbound dangling refs, excludes config/auth (keeps local auth OFF) and config/llm (secret)
cd backend && npm run seed:load         # Snapshot -> emulator: FORCES FIRESTORE_EMULATOR_HOST (can never touch prod), wipes the emulator, loads all collections, recomputes example_sentence_index, then read-back canary (fails loudly if the emulator lacked named-database support)
cd backend && npm run build             # TypeScript compile to dist/
cd backend && npm start                 # Run compiled output (node dist/index.js)
cd backend && npm run migrate           # One-time word migration from JSON files to Firestore
cd backend && npm run export            # Export Firestore data back to local JSON files
cd backend && npx tsx scripts/wipe-grammar-firestore.ts   # Destructive: wipe all grammar collections in Firestore
cd backend && npx tsx scripts/migrate-llm-config-to-firestore.ts
cd backend && npx tsx scripts/migrate-auth-config-to-firestore.ts [--client-id=<id>] [--client-secret=<secret>]   # Google OAuth config → Firestore config/auth; resolves flags → .env/env → interactive prompt (masked), then writes prompted values back to .env. Exits 1 with instructions when stdin is not a TTY rather than hanging.
cd backend && npx tsx scripts/migrate-db-config-to-firestore.ts --prompts
cd backend && npx tsx scripts/migrate-db-config-to-firestore.ts --archives
cd backend && npx tsx scripts/smoke-test-invariant.ts
cd backend && npx tsx scripts/validate-invariant-all.ts [--language=<lang>]
cd backend && npx tsx scripts/backfill-word-languages.ts [--dry-run] [--language=<code>] [--limit=<n>]
cd backend && npx tsx scripts/backfill-missing-segments.ts [--language=<lang>] [--dry-run] [--chunk=<n>]
cd backend && npx tsx scripts/backfill-segment-word-ids.ts [--language=<lang>] [--dry-run]
cd backend && npx tsx scripts/backfill-segment-transliterations.ts [--language=<lang>] [--dry-run]
cd backend && npx tsx scripts/backfill-word-appears-in.ts [--language=<lang>] [--dry-run]
cd backend && npx tsx scripts/backfill-hanja-readings.ts [--language=<name>] [--dry-run] [--limit=<n>] [--force]
cd backend && npx tsx scripts/backfill-definition-pinyins.ts [--language=<name>] [--dry-run] [--limit=<n>]
cd backend && npx tsx scripts/backfill-grammar-transliterations.ts [--language=<name>] [--category=B] [--dry-run] [--limit=<n>] [--chunk=<n>] [--force]   # LLM-fill Grammar.transliteration (statement pinyin). Self-healing selection: an absent reading, an echo of the statement, OR one that fails `readingFitsStatement` (the statement's non-romanizable pieces must all survive, in order) all count as missing — so a plain re-run repairs hand-typed legacy values and anything the pre-`splitStatementForReading` generator truncated
cd backend && npx tsx scripts/backfill-empty-example-translations.ts [--language=<lang>] [--dry-run] [--limit=<n>]   # LLM-fill example_sentences docs with empty OR partially-missing translations (needsMoreTranslations)
cd backend && npx tsx scripts/cleanup-dangling-example-refs.ts [--language=<lang>] [--dry-run]
cd backend && npx tsx scripts/find-non-word-segments.ts [--language=<lang>] [--limit=<n>] [--fix]
cd backend && npx tsx scripts/unify-chinese-levels.ts
cd backend && npx tsx scripts/migrate-example-sentences.ts [--dry-run]
cd backend && npx tsx scripts/migrate-grammar-examples.ts [--dry-run] [--language=<lang>]
cd backend && npx tsx scripts/fix-word-index-entry.ts
cd backend && npx tsx scripts/sweep-orphaned-word-index.ts [--language=<lang> | --all] [--dry-run]   # bulk delete/repair orphaned & mislinked word_index entries, plus MISKEYED ones — a healthy entry whose doc id is not what `wordIndexDocId(language, term)` computes today, so no lookup can ever reach it (rewritten at the computed id, old doc deleted, both in one batch). That class is the standing audit for `%`-bearing terms, the only ones whose key moved when the raw `${language}_${term}` interpolation was replaced by the encoder
cd backend && npx tsx scripts/dedupe-word-group-membership.ts [--language=<lang>] [--dry-run]   # enforce "one word = at most one category-A word group" over existing data: keeps the membership in the group created MOST RECENTLY (ties → `order`, then id) and strips the older ones. Category B is never touched. `modifyWordGroupMembers` now enforces the same rule on every write, so this is a one-time repair — idempotent, a re-run reports 0
cd backend && npx tsx scripts/reprioritize-word-groups-newest-first.ts [--language=<lang>] [--dry-run]   # one-time: rewrite legacy `word_groups.order` so the NEWEST group ranks first, now that `order` means PRIORITY (top A group = default add target + normalize absorb target). Only rewrites a language whose stored order is EXACTLY ascending by `createdAt` — proof it is the old append artifact rather than a deliberate arrangement; a dragged language is left alone. Ranks A then B as blocks, each newest first. Idempotent: after a run the sequence is descending, so the guard stops matching and a re-run reports 0
cd backend && npx tsx scripts/sweep-dangling-group-members.ts [--language=<lang>] [--dry-run]   # drop word_groups.wordIds / grammar_groups.grammarIds entries whose doc no longer exists (backlog from the era when deletes didn't strip group membership — both deletes now do it in the same batch as the doc delete). arrayRemove writes, both categories; also WARNs about duplicate-named category-B groups (report-only). Idempotent
cd backend && npx tsx scripts/inspect-import-sessions.ts [--language=chinese]   # read-only: per saved import session, how many live word rows sit on a sentence their term does not occur in, and which sentence each really belongs to. The survey that found both boundary bugs — a `\p{L}` neighbour test made every CJK-embedded acronym (GDP/PMI/CPI) look misattributed, and a digit neighbour did the same for 「GDP19843」
cd backend && npx tsx scripts/reanalyze-import-session.ts --session=<id> | --all [--dry-run] [--language=chinese]   # re-runs the analysis for a saved session through the CURRENT prompt/schema and replaces its paragraphs+items. For sessions analyzed before words were nested inside their sentence: the review screen's bulk fix repairs attribution deterministically but cannot improve the extraction itself. Borrows the frontend's own `buildImportItems` via dynamic import (the frontend is CJS to tsx, so named exports arrive under `default`) rather than copying its ordering/gap logic. Preserves id/title/text/destinations; DISCARDS per-item edits and the session's registration record (library writes are untouched, and the ✓ reads from real group membership). Backs the old document up to backend/data/reanalyze-backup/ first. Default target with no --session: every session that still has a misattributed row
cd backend && npx tsx scripts/audit-word-example-fit.ts [--language=<lang>] [--verbose]   # read-only: words whose stored example sentence does not contain the word. The importer writes the sentence a row is filed under as the word's example, so a misattributed row at registration time would persist the WRONG sentence into the words collection — out of reach of the review screen, which only repairs the session. Chinese + English by default (ja/ko inflect, so the fit test is noisy there). Verified clean 2026-08-04: 0 of 1966 Chinese examples
```

### Frontend
```bash
cd frontend && npm run dev     # Vite dev server (port 5173, proxies /api to :3000)
cd frontend && npm run build   # Production build
cd frontend && npx tsc --noEmit  # Type-check (npm run build is vite-only, no tsc)
```

### Local verification wrapper
```bash
./local.sh [up|dev|seed|down] [--download]   # one-command local flow (Windows: .\local.ps1 [-Download])
#   up (default): emulator + seed (auto-download on first run) + full compose stack → :5173
#   dev:          emulator in Docker; backend dev:local + frontend vite on the HOST (Ctrl-C stops both — npm PIDs are held directly so TERM cascades; a subshell wrapper would orphan the servers)
#   seed:         force seed:load (up/dev only seed when the emulator is EMPTY, checked via the emulator's REST API, so restarting dev doesn't wipe quiz sessions)
#   down:         docker compose down
```

### Docker
```bash
docker compose up --build         # Run full stack (backend :3000, frontend :5173, firestore emulator :8080) — compose pins FIRESTORE_EMULATOR_HOST on the backend, so it NEVER touches production
docker compose up -d firestore    # Emulator alone — the backing store for npm run dev:local / seed:load
```
Emulator data is in-memory: after the `firestore` container restarts, re-run `cd backend && npm run seed:load`. `.env` must never contain `FIRESTORE_EMULATOR_HOST` (the deploy config-upload scripts read `.env` and must reach production); the local entrypoints set it themselves.

### Deploy
```bash
./deploy.sh                         # Deploy to vocab-trainer-490014 / asia-northeast1
./deploy.sh --llm                   # Deploy + upload LLM config to config/llm
./deploy.sh --auth                  # Deploy + upload Google OAuth config to config/auth
./deploy.sh --prompts               # Deploy + upload prompts/schemas from backend/DB/
./deploy.sh --no-prune              # Deploy WITHOUT the post-deploy cleanup below
# Windows: .\deploy.ps1 [-Llm] [-Auth] [-Prompts] [-NoPrune] — same switches.
# Override defaults with: ./deploy.sh PROJECT_ID REGION [flags]
```
The deploy scripts carry exactly two things: **config uploads** and the
**post-deploy retention** described below. The uploads belong here only because
config is read once and memoized for the process lifetime (`routes/import.ts`) or at
boot (`auth-config.ts`) — so pushing it and rolling a revision are one operation. Data
migrations (`migrate-example-sentences.ts`, `migrate-grammar-examples.ts`,
`--archives`) and destructive maintenance (`wipe-grammar-firestore.ts`) used to be
deploy flags and are now run directly; they have no relationship to a release, and
a wipe reachable from the deploy command is one someone eventually runs by reflex.
`migrate-to-firestore.ts` (the old word import) reads `backend/DB/word/`, which is
empty — nothing is uploaded from the local repo any more. An unknown flag is
rejected rather than silently taken as `PROJECT_ID`.

`--llm` still uploads only the four `config/llm` keys (API key + the two tier
defaults + the model-unavailable fallback). **Per-feature model assignment is not a deploy concern**: it lives in
`config/llm_models`, is written by the in-app LLM Models screen, and takes effect
within 30 seconds without a new revision. That separation is also what stops
`--llm`'s full `.set()` from wiping it.

#### Post-deploy retention (`--no-prune` / `-NoPrune` opts out)

Cloud Run resource and LLM limits are documented in
[Cloud Run cost controls](cloud-run-cost-controls.md). Both deploy scripts explicitly
set service/revision min 0, max 3, 1 vCPU, 512 MiB, concurrency 80, request-based
billing (`--cpu-throttling`) and a 660s timeout. Startup CPU boost remains enabled.

Every deploy ends by deleting what the previous one superseded — local `<none>`
image, Artifact Registry versions past `KEEP_IMAGES` (5), Cloud Run revisions past
`KEEP_REVISIONS` (5), build cache past `BUILD_CACHE_LIMIT` (10GB); all four are
overridable (env vars in bash, parameters in PowerShell). It exists because nothing
here was ever collected: the repo reached **53 local images, 31GB of build cache,
54 registry versions and 888 inactive Cloud Run revisions** (of a 1000-per-service
cap) before this was added. Pruning runs **after both services are up**, since the
counts assume the newest image and revision are the ones now serving.

Two traps the prune code is written around, both of which delete production if you
get them wrong:
- **Never pass `--limit` to `gcloud artifacts docker images list`.** It is applied
  server-side *before* `--sort-by`, so you get an unsorted page and delete whatever
  landed on it.
- **Never "delete everything untagged".** With buildx provenance ON, one push writes
  **three** versions — an OCI index (which holds the tag) plus an amd64 child and an
  attestation child, *both untagged* — and **Cloud Run pins the child digest**, so an
  untagged-sweep deletes the running image. Both builds therefore pass
  **`--provenance=false`**, which collapses a push to a single tagged manifest and is
  what makes plain count-based retention correct. **Both halves are measured, on
  2026-08-04**: the three pushes before the flag was committed each wrote index + amd64
  child + attestation child, and the first push after it wrote exactly **one** tagged
  version. (The containerd image store is active here and does *not* force an index for
  a single `--platform`.) Re-check the same way if the builder ever changes — one push
  shares one `createTime`, so `gcloud artifacts docker images list … --sort-by=~createTime`
  shows the group size directly. Versions pushed BEFORE the flag are still
  index-shaped, and count-based retention can split such a group: `--delete-tags` on a
  child an index still references fails, the script swallows it as
  `skipped (still referenced)`, and the group survives whole. That is why the repos sat
  at 10 and 9 versions against `KEEP_IMAGES=5` right after the first pruning deploy —
  the leftovers are legacy three-version groups, not a bug in the retention count, and
  they clear once the newest 5 are all single-manifest pushes.

Rollback is by revision (`gcloud run services update-traffic --to-revisions=REV=100`),
which works only while the digest that revision pins still exists — that is why
`KEEP_IMAGES` and `KEEP_REVISIONS` are kept in step.

#### Automatic vulnerability scanning is OFF, deliberately
`containerscanning.googleapis.com` is **disabled** on `vocab-trainer-490014` (as of
2026-08-04). Artifact Analysis bills **$0.26 per newly-pushed digest**, and this repo
deploys often — 73 `deploy.sh` runs in the preceding 30 days, each pushing both images
— while **two of the three manifests per push were being scanned separately**
(the OCI index and the amd64 child each get their own `DISCOVERY` occurrence; the
attestation child gets none). That measured **259 scans / ~$67 in 30 days**, and 1,471
scans / ~$382 since the project began in March — for findings nothing consumes: there
is no Binary Authorization, no Security Command Center and no gate in `deploy.sh`.
Pruning does not help, since the charge lands at push time and a later delete refunds
nothing. Verified silent after the fact: the 12:16 deploy that day produced **zero**
new `DISCOVERY` occurrences. Re-enable with
`gcloud services enable containerscanning.googleapis.com`, or scan deliberately with
`gcloud artifacts docker images scan` (same price, only when asked) — note that
`--provenance=false` now makes a push ONE digest rather than three, so re-enabling
would cost about half what it used to at the same deploy cadence, not the full $67. `containeranalysis.googleapis.com` stays enabled — it is metadata storage and
bills nothing on its own. To audit the real spend, count scans rather than trusting an
estimate: each billed scan is exactly one `DISCOVERY` occurrence, listable from
`https://containeranalysis.googleapis.com/v1/projects/<id>/occurrences?filter=kind="DISCOVERY"`.

### Tests

Use the verification commands in [AGENTS.md](../AGENTS.md#verification).
Backend unit tests run through `node:test`/`tsx`; frontend utility tests use Vitest.
`npm run test:mixed` in `backend` runs Fastify route tests with an in-memory,
module-mocked store, including legacy session migration. It requires Node's
`--experimental-test-module-mocks` support; Node 24 is the project's container runtime.
There is no configured lint command or browser/component test suite.

## Architecture

Full-stack vocabulary quiz app supporting four study languages (`en`/`ja`/`ko`/`zh`; HSK levels apply only to Chinese): **Fastify 5 backend** + **React 19 / Vite 6 frontend**.

### Authentication (Google OAuth)
Single-user access gating, NOT multi-tenancy — there is no `users` collection and no `userId`/`ownerId` on any document, so every signed-in user shares one dataset. Access is an email allowlist.

- **`auth-config.ts`** — resolves config once, **eagerly at boot** (unlike `llm.ts:loadLLMConfig`, which is lazy) because the request hook must know the posture before serving anything. Env vars win, else Firestore `config/auth`. Three outcomes, and the distinction is the whole security posture: env complete → auth on; **`config/auth` missing → auth OFF** with a loud warning (this is what lets the code deploy before the OAuth client exists); **Firestore read threw → `process.exit(1)`**. Never guess "off" from an error — that would reopen the public API on a transient blip. Also owns the stateless session token (`signSession`/`verifySession`) and the PKCE/state envelope (`signTransaction`/`verifyTransaction`), both HMAC-SHA256 over a base64url JSON body. Web Cookie sessions are **stateless**: Cloud Run scales past the one warm instance and an in-memory store would drop them.
- **`routes/auth.ts`** (`/api/auth`) — `GET /login` (302 to Google, `state` + PKCE in a 10-min cookie), `GET /callback` (state check → token exchange → ID-token claim validation → allowlist → session cookie → 302 to the SPA; failures redirect to `/?auth_error=<reason>`, `forbidden` being the not-on-allowlist case), `GET /me` (**public**; returns `{authEnabled, authenticated, user}` — 200 with `authenticated:false` when logged out, never 401, since this is how the SPA discovers its own state), `POST /logout`. **No `google-auth-library`**: the ID token arrives over TLS straight from Google's token endpoint, which is the documented case for skipping JWKS verification, so claims (`aud`/`iss`/`exp`/`email_verified`) are checked directly.
- **`index.ts`** — the codebase's **first and only `onRequest` hook** (there were zero `addHook`/`preHandler`/`decorate` calls before). No-ops when auth is disabled, lets `/api/auth/*` through, else verifies Cookie or mobile Bearer and returns 401 on rejection. The allowlist is re-checked **per request**, not just at sign-in, so removing an address revokes live sessions. CORS includes exact `capacitor://localhost` and GET/HEAD/POST/PUT/DELETE/OPTIONS with Content-Type/Authorization; it is no longer a bare `register(cors)` — it is an origin allowlist with `credentials: true`; `ALLOWED_ORIGINS` overrides the built-in list.
- **Cookies**: `vt_session` (30d) and `vt_oauth_tx` (10min), both `HttpOnly; SameSite=Lax; Path=/`. **Lax, not Strict** — Strict would drop the cookie on the top-level redirect back from Google. `Secure` is derived from `OAUTH_REDIRECT_URI` being `https://` so local dev over http still works.
- **The redirect URI points at the FRONTEND origin** (`https://<frontend>/api/auth/callback`), not the backend: nginx reverse-proxies `/api/` so the callback still runs in Fastify while the browser stays on the SPA origin, which keeps the session cookie first-party.
- **`OAUTH_REDIRECT_URI` is a COMMA-SEPARATED LIST, one entry per hostname the app answers on** — Cloud Run serves this service at both `…-olncevthqa-an.a.run.app` and `…-839843597381.asia-northeast1.run.app`, and `vt_oauth_tx` is origin-scoped, so starting the flow on one host and being returned to the other loses the cookie and fails the state check with `auth_error=state_mismatch`. `routes/auth.ts:resolveRedirectUri` picks the entry matching the incoming host (unknown host → `[0]`, the canonical one), and the chosen URI is carried **inside the signed transaction** because the token exchange must replay it byte-identically. Every entry must also be registered on the OAuth client in the Console.
- **`nginx.conf.template` must set `X-Forwarded-Host $host`** — it also sets `Host $proxy_host`, which rewrites Host to the backend hostname, so that header is the only surviving record of the public host. Removing it silently breaks multi-host sign-in. The backend never infers the URI from `Host`.
- **Config changes need a restart**, since it is read at boot: `./deploy.sh … --auth` migrates *and* rolls a new revision, which is why they are one flag.
- Both Cloud Run services stay `--allow-unauthenticated`; the app-level hook is the only thing protecting the directly-reachable backend URL.

### Quiz sitting boundaries

The persisted quiz document spans multiple sittings. **End session** ends the current
continuous set of answers and opens its review. `reviewedQuestionCount` is the durable
answered-attempt boundary. `quiz-sitting.ts` and its frontend mirror `quizSitting.ts`
remove legacy pending copies of items answered after that boundary on read; no bulk
migration is needed. History, progress and answered scores remain intact.

Wrong never inserts an immediate retry. On review completion, `finishQuizSitting`
advances the boundary and, if unanswered questions remain, releases one copy of each
wrong item for the next sitting. The mixed quiz uses the ordinary weighted draw and
retains explicit Group B removals in A; out-of-scope items are excluded. The existing
serial answer outbox sends review completion before any next-sitting answer.

Session-wide writes that can reorder or replace the pending tail (resume, review completion
and weight changes) run through Firestore transactions for word, grammar, expression-recall
and combined sessions. This is load-bearing with local-first grading: a transaction retries
when an answer lands after its read, instead of writing an older pending copy back over that
answer. The word and grammar weight controls are disabled while the answer outbox has pending
or unacknowledged failed writes, grading is disabled while a weight request is in flight, and
Dashboard defers resume/session-list reads until pending answers have drained.

The review completion screen offers **Return to Quiz** for an unfinished test. Natural
exhaustion (including a final Wrong) displays **Quiz Complete** and **Review Session**;
its review completion offers **Start New**. Finishing review cannot reopen a completed
test. The same flow covers word, grammar, combined/article and expression recall.

`reviewState` on those session documents stores a review ID, a fixed answered-attempt
range (`fromAnsweredCount` / `toAnsweredCount`), the next card's `cursor`, a `revision`
and the last operation ID. Answered attempts retain their relative order through pending
tail reorders and live B reconciliation, so repeated attempts for one item remain distinct.
Each new review also saves `questionOrder`, a shuffled permutation of offsets into that
fixed range. The cursor indexes this saved order; resume and operation retries never
reshuffle it or alter the underlying answer history. Older reviews without the field
continue in their original order, preserving their saved cursor without a migration.
`PUT …/session/language/:language/review` accepts `start` / `next` operations with
`startedAt`, `reviewId`, `operationId`, `revision` and `fromAnsweredCount`, plus an optional
`questionOrder` permutation on start. The server validates that it covers the fixed range
exactly; older clients still receive a server shuffle. The shared
`quiz-review.ts` transition runs in the session's Firestore transaction; final progress
also calls `finishQuizSitting` in that transaction. Main-test answers are rejected while
a review is active. Replaying the last operation is idempotent, stale revisions return
409, and a replaced test cannot be changed by old review writes. The old `/reviewed`
endpoint cannot skip an active review or advance a subsequent sitting after a new-protocol
review. Existing sessions without `reviewState` keep the legacy boundary fallback;
no production rewrite is needed.

The four Taking components share `useSessionReview`, which puts review writes behind
answers/removals on `answerOutbox` and advances review cards immediately using local
review state. Offline starts choose their shuffle once and send it with the queued start;
all retries retain operation IDs and order. Intermediate responses never replace the
local session or rewind its cursor. Completion is also shown immediately, but Return to
Quiz / Start New wait for the final confirmed session, which releases retries and applies
the mixed weighted draw. Permanent review failures cancel queued dependent moves before
showing the reload state. A nonblocking status explains pending background saves.
It restores active reviews before the main test, including completed tests awaiting review,
and shows retry/reload states for save trouble or conflicts. Deleted items can be skipped,
while hydration transport failures remain retryable. Review answers are always visible,
so no additional reveal state is needed. Review session state no longer uses localStorage;
the current quiz's obsolete v2 snapshot is removed on mount. As with answers, unsent queue
entries do not survive closing the page; the existing unload warning remains in place.
Expression recall's resume read waits for pending writes only during initial recovery,
so grading or review progress does not remount its active screen.

Local persistence smoke test (dedicated demo project; refuses production access):

```bash
docker compose -p vocab-sitting-smoke up -d firestore
(cd backend && FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 FIRESTORE_PROJECT=demo-quiz-sitting FIRESTORE_DATABASE_ID=vocab-database node --import tsx scripts/tests/sitting-emulator-smoke.ts)
docker compose -p vocab-sitting-smoke down
```

### Backend (`backend/src/`)
- **Routes** (each is a `FastifyPluginAsync` registered under `/api`):
  - `routes/auth.ts` — see the Authentication section above.
  - `routes/vocab.ts` — smart-add always asks LLM for all four codes (`en`/`ja`/`ko`/`zh`) — `ALL_DEFINITION_LANGUAGES` is hardcoded (lives in `exampleTranslations.ts` with `LANGUAGE_TO_ISO`); request body languages are anchors only. **Before storing, the word's OWN language code is deleted from both `definitions[].text` and every example `translation`** (a same-language gloss is redundant), so a Chinese word persists `en`/`ja`/`ko` only — four are requested, three are saved. Words added before `b7e81ac` (2026-04-08) predate that strip and still carry the source-language definition, so the corpus is mixed. Empty example translations (chip adds send `""`) are normalized to `null` before the LLM call, and any example doc still empty after the merge is LLM-filled via `exampleTranslations.ts:generateMissingExampleTranslations` — shared by vocab POST/PUT and grammar's `resolveExamplesToIds`. Blank smart-add definition rows are removed before prompting. New Chinese definitions require nonblank English, Korean and Japanese meanings before the route writes any examples or word data. Chinese levels are normalized at storage time by `CHINESE_LEVEL_NORMALIZE`. Word-group ordering is persisted through `PUT /api/vocab/:language/groups/order`, whose `groupIds` body must contain every group for that language exactly once — and that order is the **priority** (see `word_groups` below). `POST /api/vocab/:language/groups/normalize` re-files a whole language by that priority (`{dryRun?, expectedGroupIds?}`; `dryRun` previews, `expectedGroupIds` is a precondition that 409s if another tab reordered since the preview — it is NOT a second reorder path). **Word drafts**: `word_drafts` Firestore collection + CRUD under `/api/vocab/:language/drafts` (bulk POST assigns `id`/`createdAt` server-side; NO LLM at upload) — mirrors `grammar_drafts`. `WordList`'s "Upload JSON" button ingests `word-drafts` files (format: `docs/draft-json-format.md`). Draft examples may carry `segments: string[]` (chip segmentation — plain segment texts, NOT the `Example.segments` object shape); the review prefill re-inserts spaces at those boundaries (`spaceSentenceBySplits`) so the Chinese chip workflow picks them up and `buildPayload` re-emits them as smart-add `userSplits`. Review flow (mirrors grammar): drafts panel in `WordList` → `SmartAddWordModal` opens with `initialItem`/`initialGroups`/`draftId` prefill and TWO actions — "Save Draft" (form submit / Enter; `onDraftSave` → `PUT /drafts/:draftId`, writes edits back WITHOUT promoting) and an explicit "Register" button that ENQUEUES into the shared word queue (`enqueue` opts `{groupNames, draftId}`: worker creates missing draft groups under the module-level group lock and deletes the draft only after full success — a failed registration keeps the draft) and closes the modal immediately. In-flight drafts show a "Registering…" badge (via `pendingDraftIds`, threaded Dashboard → BrowseView → WordList) with Review/Discard hidden. **Drafts carry NO group data** (removed from the JSON format and both draft types): the drafts panel header has a group `<select>` — defaulting to the highest-PRIORITY group (`types.ts:defaultWordGroup`, i.e. `categoryGroups(groups,"A")[0]`; a user pick sticks until the language changes) — that supplies the target for both the per-row one-click "Register" button (`handleRegisterDraft` builds the smart-add payload straight from the draft, Chinese `segments` → `userSplits`, and enqueues with `{draftId}` so the queue deletes the draft only on full success) and the review modal's preselected group chip (`initialGroups`). A legacy `groups` field in an uploaded file or a direct POST is dropped. Fallback without `onQueue`: direct smart-add await where `onSave` (success-only) is the delete-draft signal.
  - `routes/quiz.ts` — `POST /start` accepts `groupWeights?: Record<string,number>` (legacy `flaggedOnly` is accepted but ignored). When `groupIds` are provided, questions are ordered by `weightedInterleave` (proportional to per-group weights, default 1) instead of `randomSample`; `randomSample` is still used for ungrouped sessions. Resume re-applies weights via `reweightUnanswered` (not a plain shuffle). `PUT /session/language/:language/weights` changes `groupWeights` MID-SESSION: it reorders the unanswered tail with the new weights and returns the full session (questions are SLIM — `slimQuestions` is all Firestore holds) — `QuizTaking`'s "⚖ Adjust Weights" panel re-syncs its local order from the response and jumps to the first unanswered question; the payloads come from its own cache, so a reorder costs no network. **Hydration is BY ID, not by session position** (`POST /hydrate/:language`, body `{wordIds}` → `{questions}`): a session's order changes constantly (retry re-queues, resume reweighting, weight edits) while existing IDs remain stable (the mixed pool can gain or lose IDs on resume), so an id-keyed client cache makes every reorder free. The endpoint needs no session, so the word, Group A, mixed and article quizzes all share it — there is no per-quiz `/questions/:language` any more, and no `BATCH_SIZE` paging. `POST /start` still returns lightweight `{wordId, term}`. Wrong answers are recorded without inserting a retry in the current sitting. The client mirrors this locally and does not wait for the response.
  - **Recent A/B word additions** — every real `modifyWordGroupMembers` add writes the server UTC time to `words.addedToGroupAAt` or `addedToGroupBAt` in the same chunked transaction as membership. Moving between A groups and joining another B group reset their respective category clocks; an idempotent same-group add does not. Normalize-to-top-group admissions also set A time. `POST /api/quiz/hydrate/:language` joins those timestamps with CURRENT group membership and emits optional `QuizQuestion.groupAddedAt`; legacy memberships without timestamps stay unmarked. `RecentWordGroupBadges` independently expires `A NEW` / `B NEW` after rolling 24-hour windows on live and review word cards across every quiz variant.
  - `routes/grammar.ts` — `Grammar` has `statement` + `descriptions: Meaning[]` (mirrors `Word.definitions`). Examples are normalized into the shared `example_sentences` collection via `exampleIds[]` (mirrors `Word.exampleIds`); inline `Grammar.examples` is a transitional fallback for unmigrated docs. POST/smart-add/PUT resolve incoming `examples` to existing or new `example_sentences` docs via the sha256 dedup index (so a sentence shared with a vocab word gets one doc) and `addGrammar`/`updateGrammar` keep `ExampleSentence.appearsInGrammarIds` in lockstep using a Firestore batch. PUT delete-cascades dropped examples through `isExampleReferencedByAny` (cross-domain check covering both `Word.appearsInIds` and other `Grammar.exampleIds`). User-curated `grammar_groups` collection mirrors `word_groups` — per-language, owns membership via `grammarIds[]`. CRUD lives under `/api/grammar/:language/groups`. `POST /:language/smart-add` LLM-enriches `descriptions[].text` to all four ISO codes (mirrors vocab smart-add); `GrammarFormModal` create path uses smart-add, edit (PUT) stays manual. **`Grammar.transliteration` (statement pinyin) is generated for Chinese at EVERY write path** — the local `resolveTransliteration` helper is called from `POST /items`, `POST /smart-add` and `PUT /items/:id` alike (in parallel with `resolveExamplesToIds` on the two creates), so "a stored Chinese grammar item has a reading" holds no matter which route the caller used. It exists because only `GrammarFormModal` ever had an INPUT for the field, so every queue-driven create (article import above all, which is what feeds Group B) stored Chinese grammar with no reading and the quiz reveal had nothing to show. The helper NEVER overwrites: a supplied or already-stored value is returned untouched, which is what makes it safe on PUT — an edit fills a missing reading but cannot clobber a hand-tuned one (`undefined` is dropped by `ignoreUndefinedProperties`, leaving the stored value alone). A failure logs and stores without it rather than sinking the write.

`llm.ts:fillGrammarTransliteration` does the work, and its alignment guarantee is **structural, not prompted**. A statement is pattern notation, so `splitStatementForReading` (exported, pure) cuts it in code into maximal CJK / non-CJK runs; only PURE-HAN runs are sent to the model (a run holding any kana is Japanese annotation — 「状態を表す述語」 — and is kept verbatim), and the result is reassembled here. Placeholders, connectors and spacing therefore never reach the model and cannot be dropped: the earlier whole-string prompt silently ate the leading `s+` of 「s+使役動詞+人/もの+v」 and truncated 「s+被/让/叫+行為者+v+結果補語」 to just "bèi/ràng/jiào". The model's only per-run decision is "Chinese → pinyin" or "Japanese grammatical term (程度副詞/可能補語/使役動詞) → empty", judged with the full statement as context. A statement where nothing came back Chinese yields NO reading rather than an echo of itself (an echo prints the quiz prompt twice). Tone marks are mandatory — `llm.ts:toneMarkNumberedPinyin` deterministically rewrites any numbered pinyin that slips through (`hao3` → `hǎo`, `de5` → `de`, `lv4` → `lǜ`), mirroring `PinyinInput.tsx`'s typing rule. `GET/PUT /api/grammar/settings` persist `GrammarSettings { defaultDefinitionLanguage }` in Firestore doc `config/grammar_settings` — seeds the first description row in `GrammarFormModal` (module-level `cachedDefaultDescLang` avoids the fetch race on repeat opens). Grammar example translations pass through as-is (`string | Record<string,string>`): `hydrateGrammarItems` no longer coerces multi-lang objects to a single string; the UI renders them via `displayGrammarDefEntries`. Config in Firestore `config/grammar` (local source `backend/DB/grammer/config/`, pushed by `migrate-db-config-to-firestore.ts --prompts`). **Grammar drafts**: `grammar_drafts` Firestore collection + CRUD under `/api/grammar/:language/drafts` (bulk POST assigns `id`/`createdAt` server-side; NO LLM at upload). Drafts hold raw inline `examples` — never normalized to `example_sentences` until promoted. Sources: the local OCR tool (`~/workspace/textbook_content_extractor/server/`, separate repo, NOT deployed) posts directly, and `GrammarList`'s "Upload JSON" button ingests `grammar-drafts` files (format spec: `docs/draft-json-format.md`, which also pre-defines the future `word-drafts` format). Review flow: drafts panel in `GrammarList` → `GrammarFormModal` opens in create mode via its `initialItem` prop (prefill-only; `isEdit` stays keyed to `editItem`) with TWO actions: "Save Draft" (the form submit / Enter; `onDraftSave` prop → `PUT /drafts/:draftId`, writes edits back WITHOUT promoting — Chinese sentences keep user-typed spaces so chip splits survive the round-trip) and an explicit "Register" button that ENQUEUES into the shared grammar queue and closes the modal immediately so the next draft can be reviewed. `useGrammarQueue.enqueue` takes optional `{groupNames, draftId}`: the QUEUE worker attaches group names (created if missing, serialized via a module-level lock so parallel workers don't duplicate a new group) and deletes the draft only after full success — a failed registration keeps the draft. When a create has no `groupNames` (or `initialGroups`, on the non-queue fallback path), it defaults to the most recently created group for that language (`types.ts:latestGrammarGroup`, by `createdAt`) instead of staying ungrouped; a language with zero groups yet stays ungrouped. In-flight drafts show a "Registering…" badge (via `grammarPendingDraftIds` + legacy `grammarPendingTerms`, threaded Dashboard → BrowseView → GrammarList) with Review/Discard disabled. **Drafts carry NO group data** (mirrors words): the drafts panel header's group `<select>` (default = `latestGrammarGroup`, a user pick sticks until the language changes) feeds both the per-row one-click "Register" button (`handleRegisterDraft` → `onGrammarQueue(..., {groupNames, draftId})`, Chinese space-splits → `userSplits`) and the review modal's `initialGroups`. A legacy `groups` field in an uploaded file or a direct POST is dropped. Fallback without `onGrammarQueue`: direct smart-add await where `onSave` (success-only) is the delete-draft signal.
  - `routes/grammar-quiz.ts` — `/start` accepts `groupIds` to scope the pool (no chapters/subchapters/displayLanguage/quizMode). Without an explicit `questionCount` the session covers the **ENTIRE** matching pool (`count = pool.length`, mirroring `routes/quiz.ts`; it used to cap at 10, which silently sampled down a selected group) — so `groupWeights`/`correctWeight` only decide the ORDER of the questions, never which items make the cut. A zero-weight bucket is excluded at quiz creation; later reweighting preserves already-pending zero-weight questions in the tail. Questions are flashcard-style: `GrammarQuizQuestion` carries only `{grammarId, statement}` — the statement IS the prompt; the client bulk-fetches the full items (`POST /api/grammar/:language/items/batch`, hydrated examples included) and reveals descriptions + registered examples on answer. No LLM at question time. Resume (`GET /session/language/:language`) re-draws the unanswered tail via `reweightUnansweredGrammar` — it used to be a bare passthrough, the only one of the three quizzes that did not regenerate on resume. Wrong answers do not append or splice immediate retries. Finishing a mid-test review admits one retry per wrong item for the next sitting; `utils/quizLocal.ts` mirrors the server transition. Also exposes `check-missing-words` and `add-missing-words` (currently unused by the UI after the quiz simplification).
  - **Import duplicate cleanup:** `import-dedup.ts` / `utils/importDedup.ts` apply
    equivalent-term consolidation and occurrence-range containment per sentence, without
    another LLM call. Distinct explicit readings/senses, independent short-word
    occurrences and uncertain inflections remain. `deduplicateImportItems` also cleans
    saved sessions, preserving manual/edited/merge/split rows and registration IDs/states.
    Already-registered contained fragments become skipped tombstones; their library
    entities and registration records are not deleted.
    One surviving row covers every occurrence, so coverage-gap materialization does not
    recreate removed duplicates. Identical grammar sentence/pattern/descriptions collapse;
    grammar is never removed merely for overlapping word spans.
  - `routes/import.ts` — session CRUD and ordinary sentence explanations, plus legacy `POST /api/import/:language/analyze-stream` compatibility for sources up to 600 characters. The current client uses durable initial-analysis jobs (see Durable initial analysis jobs below), not this synchronous stream. In the legacy path, one FULL-model streaming call splits an article into paragraphs/sentences and extracts words + grammar points; `paragraphs` is the schema's first key so the client can live-render sentences from the partial stream (`api/import.ts:extractStreamingSentences`). **Words and grammar are NESTED inside their sentence in the schema, and every index is positional** — `analyze_schema.json` has ONE top-level key (`paragraphs`), each sentence object holds `text`/`translation`/`words`/`grammar` in that order, and no item carries a `sentenceIndex` of its own. It used to: `words[]`/`grammar[]` were flat arrays whose items each declared a model-emitted `sentenceIndex`, i.e. the word→sentence link was a foreign key the model counted out itself, hundreds of times, against a sentence list it had generated earlier in the same response — and it miscounted, filing whole runs of words under neighbouring sentences (「行政区划」 under a sentence about a GDP gap). Nesting makes the association structural, the same mechanism that already made `ImportSentence.index` trustworthy; the prompts' old "the server assigns the indices, you only need to keep the order correct" clause (which contradicted the schema's own `required: [… "sentenceIndex"]`) is gone. Property order matters: `text` before `words` keeps `extractStreamingSentences` working unchanged, since no word or grammar field is named `text`. Analysis and repair live in **`backend/src/import-analysis.ts`** (pure, no firestore/fastify import, so it is unit-testable): `normalizeAnalysis(raw, language)` flattens the nested response back into the flat `ImportAnalysisResult` the client has always consumed — stamping each sentence's index onto its own words — and returns `{analysis, repair}`, the summary being logged by the route. It still accepts the **pre-nesting flat shape** as a fallback, because `config/import` is pushed separately from the code and an emulator can hold an older snapshot. `repairWordAttribution` is the backstop: a word whose `term` is not a verbatim substring of its sentence is moved to the nearest sentence that does contain it (ties → lower index, deterministic because the client runs the identical search over saved sessions), dropped if that sentence already lists the term, and — for **`VERBATIM_LANGUAGES` (chinese/english) only** — dropped outright when it occurs nowhere, since `materializeGaps` re-surfaces those characters as rows client-side so nothing is lost. Japanese and Korean are never dropped: their prompts split inflections, so verbatim absence is normal there, and a ≥2-character prefix in the row's OWN sentence keeps it put. Pass 1 also drops any row whose term holds **no `\p{L}` character at all** (counted as `nonLexical` in the repair summary): the prompts already place bare numbers and punctuation outside the extraction scope, and this is the code that holds them to it — the predicate deliberately mirrors the client's `needsCoverage`, so a dropped row leaves no visible coverage gap. A term that merely *contains* digits or symbols beside letters (「09988.HK/NYSE」, "24/7") is legitimate and kept. Grammar gets the same treatment keyed on a new required **`excerpt`** field (the verbatim span instantiating the pattern — a `statement` is notation and matches nothing), except an unfindable excerpt clears the field rather than dropping the row. Decisions run in two passes so a correctly-filed row is never displaced by a misfiled one that happened to come first in the array. Existing grammar `statement`s are injected as style examples. **The analysis is EXHAUSTIVE, not selective**: `backend/DB/import/system_prompt_analyze_*.md` ask for complete per-sentence segmentation — every letter/ideograph of a sentence must belong to exactly one `words` entry (function words, particles and measure words included; only punctuation, spaces and digits are left out), listed in sentence order, once per sentence per distinct term but AGAIN for every sentence the term appears in, since each sentence has to be covered on its own. `term` is the SURFACE form (a verbatim substring of the sentence) so the client can match it back positionally — this is why the prompts no longer ask for the dictionary form. **That substring requirement is a hard contract with `utils/importSession.ts:termOccurrences`, and each prompt spells out its own language's way of breaking it**: a `term` that is not found verbatim is either repaired server-side (zh/en, above) or — in Japanese and Korean — falls to the longest-prefix fallback, which sets `SentenceCoverage.approximate` and so makes `materializeGaps` refuse to turn that sentence's gaps into rows. Hence English forbids a multi-word entry whose words the sentence separates ("gave it up" → three entries, never "give up") and requires contractions/possessives to stay whole ("don't", "company's" — a bare "n't"/"'s" can never satisfy `boundedAt`'s word-boundary test), while Chinese requires 离合词 to follow the surface (「见了面」 → 见/了/面, never 见面). The Latin-only rules in `termOccurrences` (word boundaries, case-insensitivity) apply to SINGLE words only, which is why the English prompt also pins capitalization for multi-word entries. Chinese additionally pins pinyin to CITATION tones (一 "yī", 不 "bù", 「你好」 "nǐ hǎo") because `transliteration` becomes a library-wide dictionary reading, not a per-sentence one. **`transliteration`/`meaning` are written ONCE per term, on its first occurrence in the article; every later occurrence returns `""` for both** and `import-analysis.ts:backfillRepeatedWords` (exported, unit-tested) fills them in — it runs AFTER the attribution repair, so a dropped bogus row can never be the occurrence everything else inherits from — FIRST wins, not last, and the two fields inherit independently, since the model routinely blanks one and not the other. The prompts carve out an explicit exception for a genuinely different reading or sense (多音字 还 hái/huán, 了 le/liǎo; Japanese 行った itta/okonatta; English "lead"/"read"), which must still be spelled out — without it polyphony would collapse onto the first reading. Consequence: output volume scales with article length, so `normalizeAnalysis` reports a truncated response as an over-long-article error instead of a bare JSON parse failure, and `ImportView` warns past `LONG_TEXT_WARNING` (1500 chars) — `MAX_TEXT_LENGTH` stays 8000 but is no longer realistically reachable in one call. The server only analyzes + existence-checks; **registration is entirely client-side** through the existing word/grammar queues, so there is no new write path. The `analysis-result` event carries TWO existence maps: `existing` (term → word ID, via `lookupWordsByTerms`) and `existingGrammar` (normalized statement → grammar ID), the latter built from the `getAllGrammarItems` call the style examples already need, so it costs no extra read. Grammar smart-add still has no server-side duplicate check (`reply.conflict` exists only in `routes/vocab.ts`, so a grammar 409 is unreachable) — de-duplication is the client's job via `existingGrammar` plus sibling propagation. UI: `ImportView.tsx`, reached as the third tab of `BrowseView` (see below). **Import sessions**: the same file also serves CRUD for `import_sessions` under `/:language/sessions` (nested under `:language` to match the drafts convention and stay clear of `/:language/analyze-stream`) — `GET` (returns `{sessions: ImportSessionSummary[], pool}` — projected summaries, never the full items array), `POST` (201, server assigns `id`/`createdAt`/`updatedAt`), `GET/PUT/DELETE /:sessionId`. **The `pool` on that GET is the article quizzes' question set**: the deduped union, across every saved session of the language, of `existingWordId`/`existingGrammarId` on non-`skipped` items. It rides along with the list rather than living on its own endpoint because this handler ALREADY reads every session document in full, so a sibling route would re-read the same heavy docs on one screen load (the same consolidation `useImportGroups` makes on the client). **Which item went to Group A vs Group B is deliberately NOT decided here** — the session records a *destination* (`wordGroupId`/`grammarGroupId`/`groupBNames`, all freely mutable mid-review) and never per-item membership, and `ImportItem.target` is last-write-wins (a B press on a new entity writes the A group too), so A/B is reconstructed client-side by intersecting these ids against the group documents `ImportView` already holds. `utils/importQuizPool.ts:deriveArticleQuizPools` is that split, and it is **asymmetric on purpose**: Group A is the pool UNCHANGED (every id came from an item with an entity id, so it is in the library, and `utils/importSession.ts:registeredTerms` already states that "in the library" and "in Group A" are the same thing for import material — intersecting would silently drop a word in no group, and empty the A quiz entirely for a language with no category-A groups yet), while Group B IS intersected, because there the membership is the meaning and "nothing marked B" is a correct empty answer. B is therefore a subset of A, not a peer. PUT is the autosave target and re-stamps `updatedAt`; `items` replaces wholesale so deleted/merged rows actually disappear. Collection schemas are loose (`items: {type:"array"}`) because a deep JSON schema fights the `ImportItem` discriminated union.
  - `routes/combined-quiz.ts` — shared word/grammar quiz routes, registered four times:

    | Prefix | Variant | Session key |
    | --- | --- | --- |
    | `/api/combined-quiz` | Group A (`combined`) | `language` |
    | `/api/mixed-quiz` | Group A+B (`mixed`) | `${language}__mixed` |
    | `/api/import-quiz-a` | Article Group A (`importA`) | `${language}__importA` |
    | `/api/import-quiz-b` | Article Group B (`importB`) | `${language}__importB` |

    The standalone Group B quiz and `/api/group-b-quiz` registration were removed.
    Old frontend `/group-b-quiz` bookmarks redirect to `/mixed-quiz`; old `__groupB`
    documents are not deleted or converted into mixed sessions.

    Questions use `kind: "word" | "grammar"`. Answer submission updates the relevant
    progress and defers incorrect answers until the next sitting. Words hydrate by ID through
    `POST /api/quiz/hydrate/:language`, grammar through
    `POST /api/grammar/:language/items/batch`. Shared ordering helpers live in
    `quiz-utils.ts`; `reorderUnansweredTail` preserves answered attempts.

    **Live A+B scope:** `makeCombinedQuizRoutes({ sessionKey, liveGroupB: true })`
    calls `refreshMixedScope` on start, in-progress resume, and weight changes.
    `mixed-quiz-scope.ts` captures the chosen A membership in `mixedScope.version = 1`
    (`wordA`, `grammarA`) and combines it with **every current B group**, with B
    priority for overlap. The server checks live item documents, adds eligible
    unseen items, and removes pending items outside the resulting pool. External B removals
    remain as A questions only if they belong to the selected A snapshot. Explicit
    mixed-quiz removals also retain a session-only A continuation, including unselected
    A homes; removal + Wrong defers one retry to the next sitting, removal + Correct keeps none. Answered
    history, pending retries and review boundaries are retained; totals are recalculated.
    Completed sessions are not reopened by new B items.

    **Weights:** `mixWeights` is authoritative on the server, not opaque UI state.
    It stores category A:B, word:grammar within each category, and original group
    weights. B subgroup inputs are always reset to 1. The server rebuilds effective
    `domainWeights` / group weights as the B pool changes. The frontend's
    `foldMixWeights` also includes all B groups and normalizes their raw weights to 1.
    A weight of 0 excludes newly admitted questions in that bucket; already pending
    questions retain the existing tail-append behavior.

    Existing in-progress cloud sessions migrate lazily on resume. Preserve both
    `mixWeights` and `mixedScope` in `firestore.ts:getCombinedQuizSession`, which uses
    an explicit field whitelist. No bulk migration is required. See
    [Live Group B](live-group-b-quiz.md) for reconstruction rules and regression checks.

    **Article quizzes remain separate:** explicit `wordIds` / `grammarIds` replace
    their query pool, and `randomOrder` shuffles the enabled union. Their saved pool
    does not acquire live B reconciliation. Weight updates reject random-order sessions.
    `CombinedQuizVariant` has four members and `VARIANT_BASE` is a total route map.

    **Mixed quiz removal control:** key "3" marks/unmarks removal from all B groups.
    The shared bottom action bar remains visible on mobile, before and after reveal.
    Grading sends `startedAt`, `operationId`, and `removeFromGroupB` with the answer;
    ending a sitting uses `/api/mixed-quiz/remove-from-b` without a grade. Both go
    through the serial outbox. `commitMixedQuizOperation` atomically writes group
    removals, the session, progress and a receipt under the session's `operations`
    subcollection. Replay is idempotent; replaced sessions and conflicting operation
    IDs return 409. `mixed-operations.ts` / `mixedOperations.ts` mirror local/server
    transitions and weighted redraws. Optional `mixedScope.retainedWordA` /
    `retainedGrammarA` survive resume without changing the fixed A selection;
    `wordB` / `grammarB` support inclusive progress (A includes B). A removed item's
    next card has no removal receipt/button. Weight edits wait for outbox completion.
    All quiz variants omit review flags and use the same sitting boundaries.

    **Mixed setup and weight editing:** category → domain controls, with subgroup
    selection/weights only for A. B shows a compact all-items notice. `mixedScope`
    lets the weight editor identify B groups even when they appeared after the initial
    group-name fetch. The home-page mixed entry is currently Chinese-only; this is
    a UI gate in `EmptyState.tsx`, not a restriction in the backend route.

    **Example-pinyin toggle:** shared by Group A, mixed and article quizzes through
    `CombinedQuizTaking`. `ExamplesHeader` controls readings in all four example blocks
    (word/grammar × live/review), persisted as display preference `quizShowExamplePinyin`.
    It does not hide definition or grammar-statement readings.
  - `routes/expressions.ts` — CRUD + group management for `Expression` items at `/api/expressions/:language`. No LLM; fully user-curated. Mirrors grammar pattern (`expression_items`/`expression_groups` collections).
  - **There are TWO expression quizzes.** `routes/expression-quiz.ts` is the **writing** one: you compose a sentence and an LLM corrects it. `routes/expression-recall-quiz.ts` is the **recall** one (flashcard, no LLM at all).
  - `routes/expression-quiz.ts` — the writing quiz, **embedded as a subsession** inside `SpeakingWritingSession` (`SpeakingWritingSession.expressionQuiz?: ExpressionQuizSubsession`). Uses the same S&W correction LLM config; appends phrase/context to the base system prompt. Routes: `POST /start`, `POST /answer`, `POST /grade`, `GET /session/language/:language`. Note the LLM only produces a `CorrectionResult` — it never decides correctness; grading is the user's own. Two known fragilities the recall quiz deliberately does NOT copy: the subsession shares one document with S&W `corrections[]` (both written by full `.set()` overwrites, so either side can clobber the other, and `DELETE /api/speaking-writing/session/:language` destroys an in-progress quiz as collateral), and it has **no URL of its own** — it rides `/:language/speaking-writing` plus `location.state.subMode`, so a refresh drops the user into `SpeakingWritingView`.
  - `routes/expression-recall-quiz.ts` (`/api/expression-recall-quiz`) — the **recall** quiz: show one face of the card, self-grade the other. No LLM. Its own `expression_recall_sessions` collection (doc id = language), a real sub-path `/:language/expression-recall`, and the same shape as `routes/grammar-quiz.ts`: without an explicit `questionCount` the session covers the **entire** matching pool (weights decide ORDER, never who makes the cut), ordering is `weightedInterleave` when `groupIds` are given and `shuffle` otherwise, resume re-draws the unanswered tail, and **retries are appended, not spliced** (matching grammar; `utils/quizLocal.ts` mirrors whichever applies). `direction` (`"phrase-to-context"` default, or `"context-to-phrase"`) picks which face is the prompt and is stored on the SESSION; the prompt text is **denormalized onto each question** so a card renders before hydration lands — which also means a mixed-direction mode isn't representable, and editing an expression mid-session leaves the stored prompt stale (`GrammarQuizQuestion.statement` has the identical property). `purposeFilter` keeps the writing quiz's rule that an expression with no `purpose` matches every filter. **No `expression_progress` / SRS / "already-correct" bucket** — expressions carry no progress data at all.
  - `routes/translation.ts` / `routes/speaking-writing.ts` — SSE streaming via POST endpoint. **The SSE preamble is shared**: `sse.ts:openSSE(request, reply)` returns `{sendEvent, close}` and owns the headers, socket-timeout disable, 15s keep-alive comments and the destroyed-guarded teardown — used by these two routes and `routes/import.ts` (which used to hand-roll the same ~30 lines each). After `openSSE` the response is hijacked from Fastify: validation that should 4xx must run BEFORE it, failures after it are `sendEvent("error", …)`, and `close()` belongs in the `finally`.
  - `routes/translation.ts` — `language` prop = **target** language (active study language); user selects source. Two-step: decompose (MINI, source-lang prompt) → translate (FULL, target-lang prompt). Output uses `passages[].{ sentenceIds[], translation }` — LLM may group consecutive sentences. `buildTranslateSystemPrompt` appends source/target + approach guidance + optional user `context` (situation/register hint, persisted on `TranslationEntry.context`) to the Firestore prompt without needing a migration — context must stay LAST so the static prefix keeps hitting OpenAI prompt caching. The decompose schema omits sentence/chunk/component IDs; `ensureDecompositionIds` assigns them positionally server-side (tolerates old ID-carrying outputs). `/translate-stream` accepts an optional `decomposition` body field — the client (`TranslationView`) replays the previous `decompose-result` on regenerate for unchanged text+source so step 1 is skipped. `TranslationView`'s loading phase live-renders passages from the partial stream via `extractStreamingPassages` (passages are the first key in the translate response).
- **Database**: `firestore.ts` — `updateWord` per-sentence-merges old example `segments` onto incoming `examples` when sentence text is unchanged, so `WordFormModal` (which doesn't carry segments through form state) doesn't wipe LLM-generated pinyin on save. `getCanonicalSegmentPinyin(word)` returns `undefined` for polyphonic words so callers keep the LLM-generated contextual value. `getNextWordId` and `getNextExampleId` use Firestore transactions (not get-then-increment) to prevent duplicate IDs under the `CONCURRENCY=4` parallel smart-add queue — duplicate IDs cause one word to clobber another's doc and leave a ghost `word_index` entry. `checkTerms` validates `word_index` entries via `wordEntryIsLive` to filter out orphaned/mislinked entries before reporting a word as "existing". **`lookupWordsByTerms` (the BULK lookup) drops terms holding neither a letter nor a digit** (`isLookupableTerm`) before reading: callers hand it whatever the segmenter produced — LLM segment texts, import rows, chip splits — and `/`, `：`, `。`, `……` can never be words, so one guard at the choke point covers smart-add segment linking, the word PUT, check-terms, grammar, and the import analysis alike (a skipped term yields no match, which is the shape every caller already handles). Digits count, because `wordIndexDocId` makes terms like `24/7` storable and a letters-only rule would leave such a word permanently unfindable. The single-term `lookupWordByTerm` is deliberately NOT filtered — a false "not found" there backs the smart-add duplicate check and would wave a duplicate word through.
- **LLM**: `llm.ts` — **`callLLM(opts)` is the SINGLE entry point for every model call in the app** (it replaced seven hand-expanded `callLLM*`/`callLLMFull*`/`streamLLM*` variants that differed only in these axes — do not reintroduce per-combination functions; a new knob is a new optional field on `LLMCallOptions`). Options: `system`/`user` (the two messages), `route` (REQUIRED — see below), `tier?` (`"mini"` default | `"full"`; only the FALLBACK when `config/llm_models` has no assignment), `schema?` (present → `response_format: json_schema`, absent → `json_object`), `onChunk?` (present → streaming with a 30s idle abort; the accumulated full text is returned either way). The API key, the two tier defaults and optional `OPENAI_MODEL_FALLBACK` come from `.env` (local) or Firestore `config/llm` (deployed), resolved once and memoized forever by `ensureInit`. A 403/404 or `model_not_found` retries once with that fallback only before stream content reaches the client; rate limits, timeouts, auth failures and partial streams keep their original failure. Every call records per-feature token usage against the model that actually completed the request, and `llm-features.ts` reuses each `route` label as a model-configuration key. `LLM_FEATURES` groups the route labels into 12 user-facing features (a stream and non-stream variant of one job share a row); a route that isn't listed — the `scripts/*` ones — falls through to the tier default.
  - **Adding a new LLM feature is a two-step recipe**: ① call `callLLM({..., route: "<area>/<action>"})` at the new call site; ② register that route in `llm-features.ts:LLM_FEATURES` (new entry, or append to an existing feature's `routes`) so it becomes assignable from the LLM Models screen and readable in Metrics. That is ALL — never hardcode a model name anywhere in the repo (the catalog lives in Firestore `config/llm_models`, written by the in-app LLM Models screen; updating which models exist requires NO code change).
  - **Resolution order**: `config/llm_models.features[featureKey]` → `config/llm_models.defaults[tier]` → the env / `config/llm` value. This **inverts** `loadLLMConfig`'s "env always wins" rule, and only for model *names*: per-feature assignment has no env equivalent, and a settings screen whose saved value silently does nothing is broken. It can only ever affect a local dev — `deploy.sh` sets exactly one env var on Cloud Run (`FIRESTORE_DATABASE_ID`), so in production there is no competing env value at all. The order is implemented in exactly TWO functions, both in `llm.ts` side by side so they cannot drift: `resolveModel(tier, route)` (one call) and `resolveEffectiveModels(config, fallbacks)` (all features at once, consumed by `routes/llm-config.ts` for the settings screen's `effective` display — that route no longer carries its own mirror of the rule).
  - **`config/llm_models` is read through a 30s TTL cache, NOT memoized like `initPromise`.** The settings screen writes it at runtime and Cloud Run runs several instances, so invalidating only the instance that served the PUT would leave the others on the old model until the next deploy. `invalidateModelConfigCache()` (called by `PUT /api/llm-config`) makes the writing instance instantly consistent; everyone else catches up within 30s. `readModelConfig` **never throws** — seven code paths now depend on a Firestore read that previously wasn't in the picture, so a blip degrades to the last known value, then to env. A single in-flight promise is shared so the `CONCURRENCY=4` smart-add queue doesn't fire four reads the moment the TTL lapses.
  - `ensureInit` now nulls `initPromise` on rejection. It used to cache the failure for the process lifetime, so a first call made before the config was reachable kept rethrowing the same stale error even after the config was fixed.
- **`routes/llm-config.ts`** (`/api/llm-config`) — `GET /` (assignments + `effective` model and `source` per feature + the env `tierFallbacks`; **structurally cannot leak `OPENAI_API_KEY`**, which lives in a different document), `PUT /` (rejects unknown feature keys rather than storing config the UI could never display or clear), `POST /test` (two probes — `models.retrieve` answers "does this name exist" on its own, since a failed completion alone can't distinguish a bad name from rejected parameters; the provider's error text is returned verbatim, and a successful test calls `ensureModelInCostConfig` so the model shows up on the Costs tab immediately), `GET /available` (`models.list()`, unfiltered and newest-first — filtering by name prefix would reintroduce hardcoded model knowledge, which this repo has none of). `/test` deliberately bypasses `recordUsage`: a settings probe is not study activity.
- **Types**: `types.ts` — `Word` carries optional `hanjaReadings?: HanjaReading[]` (`{ simplifiedChar, traditionalChar, hunEum[] }` per character)
- **Type mirroring**: `backend/src/types.ts` and `frontend/src/types.ts` share translation interfaces (`TranslationResult`, `TranslationPassage`, `TranslationEntry`), grammar/example shapes (`Grammar`, `GrammarExample`, `ExampleSentence`, `GrammarSettings`), expression shapes (`Expression`, `ExpressionGroup`, `ExpressionQuizSubsession`, `ExpressionQuizDirection`, `ExpressionRecallQuestion`, `ExpressionRecallSession`), AND combined-quiz shapes (`CombinedQuizQuestion`, `CombinedQuizSession`, `CombinedDomainWeights`) and import shapes (`ImportExtractedWord`, `ImportExtractedGrammar` — note its `excerpt`) — update both files together. The same convention covers small pure helpers: `termOccurrences` and the inflected/verbatim language split exist in BOTH `backend/src/import-analysis.ts` and `frontend/src/utils/importSession.ts`, deliberately copied rather than shared, and must be kept in step — the server repairs a fresh analysis with those rules and the client repairs a saved session with them, so a divergence means the two disagree about which rows are misfiled.
- **`userSplits` contract**: Chinese examples in both `WordFormModal` and `GrammarFormModal` strip `[\s　]+` from the sentence on save and attach `userSplits: string[]` (the segment texts). Backend routes (`vocab.ts`, `grammar.ts:resolveExamplesToIds`) feed `userSplits` to `fillSegmentPinyin` + `lookupWordsByTerms` to produce `example_sentences.segments` with word IDs. `GrammarExample.userSplits` is input-only — never persisted. It is declared in the smart-add body schema; it used to survive only because that examples item schema has no `additionalProperties: false`, so tightening the schema would have silently killed the chip flow. **In the word PUT, all three segment→word lookups go through `vocab.ts:linkSegmentTerms`, which degrades to "no links" on failure rather than throwing.** Linking is enrichment, and those calls sit INSIDE the example loop — example docs, indexes and `appearsInIds` are already committed by then while the word doc is not — so a throw would strand example sentences the word never gets to reference. Same reasoning and same shape as the `segmentBatch`/`fillSegmentPinyin` catches beside them, and a missing link is exactly what `POST /:language/sync-segment-links` and `scripts/backfill-segment-word-ids.ts` repair. Lookups that fail cleanly BEFORE any write (smart-add, `grammar.ts:resolveExamplesToIds`, `updateSegmentWordLinks`) stay unguarded on purpose.

### Data Storage
- **Firestore** (database ID: `vocab-database`). Key composite keys: `progress` uses `{language}_{wordId}`; `example_sentence_index` uses `{language}_{sha256(sentence).slice(0,16)}`; **`word_index` is keyed by the TERM, not the id** — `{language}_{term}`, with the numeric word id stored as the `id` FIELD. Because a term is arbitrary user/LLM text, that component goes through **`wordIndexDocId()` (`backend/src/word-index-id.ts`, pure)** at every one of the seven call sites in `firestore.ts` (`addWord`, the `updateWord` collision check + rename delete/set, `deleteWord`, `lookupWordByTerm`, `lookupWordsByTerms`) and in the six scripts that build the same key. It is the **identity** for ordinary terms, percent-encodes `%` and `/` (`%` FIRST — escaping the escape character last would corrupt it), and falls back to `{language}_%23{sha256(term).slice(0,32)}` past 1500 bytes or for the reserved `__…__` shape; the three output classes are disjoint, so it is injective. Identity-for-legal-terms is what makes it a **zero-migration** change: a `/`-bearing term could never be stored (every write path threw at `.doc()` first), so only `%`-bearing terms move — audited and repaired by the MISKEYED pass of `sweep-orphaned-word-index.ts`. Without the encoder, `/` (Firestore's path separator) turns the ID into a multi-component path: an odd count 500s the request, and an **even** count silently reads/writes a doc in a nested subcollection invisible to every `where("language","==",…)` sweep. That is not theoretical — the smart-add LLM segmented an article's ticker annotation as one segment (`09988.HK/NYSE : BABA`) and the segment→word lookup crashed on it.
- `example_sentences` — normalized; words store `exampleIds` and `appearsInIds` arrays referencing this collection. **Grammar items also reference this collection** via `grammar_items.exampleIds[]`; the reverse link is `ExampleSentence.appearsInGrammarIds[]`. A sentence shared by a word and a grammar item resolves to ONE doc via the sha256 dedup index. Orphan deletion (in `deleteWord`, `deleteGrammarItem`, and the vocab/grammar PUT routes) MUST use `isExampleReferencedByAny` so vocab deletes don't clobber grammar-owned examples (and vice versa). `validate-invariant-all.ts` enforces the bidirectional invariant `ES.appearsInGrammarIds == { gId | grammar(gId).exampleIds ∋ ES.id }`.
- `config` subcollections: `config/llm`, `config/llm_models`, `config/auth`, `config/token_costs`, `config/speaking_writing`, `config/translation`, `config/vocabulary`, `config/grammar`, `config/grammar_settings`, `config/import`
  - `config/llm_models` fields: `catalog` (registered model names), `defaults` (`{mini?, full?}`), `features` (featureKey → model name), `updatedAt`. **UI-owned, and deliberately NOT part of `config/llm`** for two reasons: `migrate-llm-config-to-firestore.ts:52` does a full `.set()` on `config/llm`, so anything stored beside the API key would be wiped by the next `./deploy.sh --llm`; and keeping the key in a separate document means `GET /api/llm-config` structurally cannot leak it. Created by the first save from the UI — there is no migration script and `deploy.sh` is untouched.
  - `config/auth` fields: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `OAUTH_REDIRECT_URI`, `SESSION_SECRET`, `ALLOWED_EMAILS` — see the Authentication section. **The doc's absence is meaningful**: it is the signal that auth is off.
  - `config/import` fields: `analyzeSchema`, `analyzePrompts` (keyed by backend language NAME) — local source in `backend/DB/import/`; push with `migrate-db-config-to-firestore.ts --prompts`. `routes/import.ts` loads it LAZILY so a missing doc can't stop the server from booting — and **memoizes it for the process lifetime**, so a prompt/schema change needs a push AND a restart (locally: restart `npm run dev:local`; deployed: `./deploy.sh … --prompts`, which is why the push and the revision roll are one flag).
  - `config/translation` fields: `decomposeSchema`, `decomposePrompts`, `translateSchema`, `translatePrompts` — local source in `backend/DB/translation/`; push with `migrate-db-config-to-firestore.ts --prompts`
- `import_sessions` — one paused, resumable article review each (auto-ID docs with a `language` field, listed by an in-memory `updatedAt` sort to avoid a composite index — the `translation_history` pattern, NOT the singleton-per-language quiz/speaking pattern, since several articles can be in progress at once). Holds `paragraphs` + the flattened `items` working copy + destination groups; see the `ImportView.tsx` entry below for the item model.
- `expression_items`, `expression_groups` — per-language, mirror the grammar collection structure. Note expressions are keyed by **ISO code** (`"en"`), whereas words and grammar use the full-name URL segment (`"english"`) — the expression components are passed `isoCode`, and passing `language` instead yields an empty pool with no error. `ExpressionQuizSubsession` (the writing quiz) is NOT a separate collection; it is stored as `SpeakingWritingSession.expressionQuiz?` in `speaking_writing_sessions`.
- `expression_recall_sessions` — the **recall** quiz's own collection (doc id = language code). Separate from `speaking_writing_sessions` on purpose: see the co-tenancy note under `routes/expression-quiz.ts`.
- **Meta-groups (`category`)**: `word_groups`/`grammar_groups` docs carry an optional `category?: "A" | "B"`. **Absent = "A"** and only `"B"` is ever written, so every pre-existing group is Group A with zero migration. "A" is the universe of all items (every existing flow — drafts, chips, browse filters, word/grammar/combined quiz setup — filters to A via `types.ts:categoryGroups`); "B" is the contextual subset tied to articles, news or programs, included in the mixed A+B quiz; membership is independent of mastery progress. `defaultWordGroup`/`latestGrammarGroup` both consider category A only, so a B group is never an implicit default. **They are deliberately asymmetric**: words take the highest-PRIORITY A group (`categoryGroups(groups,"A")[0]`, order-dependent — never re-sort the array locally, which is what made `ExampleSentenceEditor`'s old `createdAt` sort a silent bug), while grammar still takes the most recently CREATED one, because `GrammarGroup` has no `order`, grammar groups are not reorderable, and grammar is exempt from one-item-one-A-group — so there is no grammar priority to read. Group B membership is added on top of A by the shared `GroupBSelect.tsx` chips (every add flow assigns an A group, which is what upholds "a B item is always also in A" on the ADD side — that half is client convention only; the importer's Group B button keeps it by writing the A destination too whenever it has to create the item). **The REMOVE side of that invariant IS enforced server-side**: `firestore.ts:removeOrphanedWordsFromCategoryBGroups` / `removeOrphanedGrammarFromCategoryBGroups` strip an item from every B group once it belongs to NO category-A group — called best-effort (outside the transaction, mirroring `removeWordsFromOtherCategoryAGroups`) from the `remove` branch of both `modify*GroupMembers` and from `deleteWordGroup`/`deleteGrammarGroup`, since deleting an A group orphans its members the same way. The remaining-A-membership re-check (rather than an unconditional strip) is what keeps a MOVE between A groups inside its B sets, tolerates legacy duplicate A memberships, and makes the same rule correct for grammar's legal multi-A membership. ⚠ Its race direction is worse than the add side's: losing to a concurrent A-add wrongly strips B and nothing re-adds it, which is why the four client "move" call sites (`WordList.handleUpdateWord`, the `useWordQueue`/`useGrammarQueue` update items, `GrammarFormModal`'s edit diff) sequence their adds strictly BEFORE their removes instead of one `Promise.all`. B memberships stranded before this enforcement existed are not retro-cleaned; `POST /groups/normalize` re-files such words into the top A group (the gentler repair). **A Group B group spans both domains**: unlike Group A, where a word group and a grammar group are unrelated sets, one Group B study set holds words AND grammar. It is still stored as two docs (one `word_groups`, one `grammar_groups`, both `category: "B"`) joined by NAME — `frontend/src/utils/groupB.ts` (`UnifiedGroupB`, `loadGroupBGroups`, `createGroupBGroup`, `resolveGroupBTargets`) is the merge/create/resolve layer, and `GroupBUnifiedSelect.tsx` is the name-keyed picker built on it (with inline "new group" creation, which creates both sides at once). `resolveGroupBTargets` only materializes the side a registration actually needs, so importing an article with no grammar never leaves an empty grammar group behind. The per-domain `GroupBSelect.tsx` stays in use by the single-domain add forms. Category is fixed at creation (no PUT). `firestore.ts:removeWordFromCategoryBGroups` / `removeGrammarFromCategoryBGroups` back `DELETE /:language/group-b/members/:id` on both vocab and grammar. **Reorder invariant**: `PUT /vocab/:language/groups/order` still requires EVERY group of the language exactly once, so `GroupPickerModal` appends the hidden category's IDs after the visible reordered ones.
- `word_groups` — per-language groups own membership through `wordIds[]` and may carry numeric `order`. **`order` is a PRIORITY, not just a display order** (`firestore.ts:compareWordGroups`, the single definition, shared by `getWordGroups` and the normalize routine): index 0 is the highest, and the top category-A group is simultaneously the default target of every "add a word" flow (`frontend/src/types.ts:defaultWordGroup`) and the group `POST /groups/normalize` files ungrouped words into. An explicit `order` wins; without one the fallback is **newest-created first**, so the group you just made is the one being filled. A group with no `order` still sorts after every group that has one — a stated priority beats an implied one. The first reorder backfills a complete zero-based order for all groups; **new groups are inserted at `min-1`, i.e. the TOP** (not appended — `max+1` would hand the default add target to the oldest group). Negative values are transient: the next drag renumbers 0..n-1. Legacy data whose `order` is literally the creation sequence is repaired once by `scripts/reprioritize-word-groups-newest-first.ts`.
- **Category A is EXCLUSIVE for words**: a word belongs to at most ONE category-A word group, so adding it to one is a **MOVE** — `firestore.ts:modifyWordGroupMembers` calls `removeWordsFromOtherCategoryAGroups` after the add. The A groups are the lesson structure, a partition of the library rather than overlapping tags, so a word that reappears in a later lesson belongs to that lesson only. **Grammar is NOT subject to this** (a grammar item may still sit in several A groups), and category B never is — a B group is a contextual subset drawn on top of A and several may hold the same word. The removal runs OUTSIDE the caller's transaction (mirroring `removeWordFromCategoryBGroups`): Firestore wants all of a transaction's reads before its first write, while "which other A groups hold this word" is only knowable after the target doc has been read; losing the race leaves a word in two groups, which the next add repairs and `scripts/dedupe-word-group-membership.ts` sweeps. **`POST /api/vocab/:language/groups/normalize` is the third enforcement point and the only user-facing one**: it re-files a whole language by group PRIORITY — a word in several A groups keeps only its highest-priority membership, a word in none (including one that sits only in a Group B set — legacy data from before the remove-side B-strip closed that hole) joins the top group, and B is untouched. Note it and the dedupe script pick DIFFERENT survivors: the script keeps the most recently created group, the endpoint keeps the highest-priority one. The script stays useful as an independent duplicate *detector*; prefer the endpoint for repair. Every add path in the app funnels through this one function, which is why no caller has to cooperate — but the pickers were made honest anyway: the Group A chips in `WordFormModal`/`SmartAddWordModal` are **single-select**, and `GroupPickerModal.handleAddToGroup` re-reads the collection after an add (patching one group locally would leave the source group's count stale).
- **Local files**: `backend/DB/` (grammer, speaking&writing, translation, vocabulary, backup, old, original). Word JSON is no longer mirrored locally — Firestore is the source of truth; `old/` and `original/` hold pre-migration HSK archives.
- **Docs**: `docs/draft-json-format.md` (draft upload format) · `docs/word-grammar-crud.md` (Word/Grammar storage model, Group A/B semantics, the full CRUD route table, and the 2026-07-29 live verification report) · `docs/group-ab-crud-audit.md` (the 2026-08-01 Group A/B CRUD + interruption-consistency audit and fixes: deletes now cascade into group membership/flags/progress in one batch — closing word-grammar-crud's F1 — word/example doc+index writes are batched, category-B group creation is idempotent by name, and the queues no longer rescue an already-created word as a draft).

### Language Code Convention
All language codes use ISO 639-1: `ja`, `en`, `ko`, `zh`. The export script normalizes legacy keys (e.g., `"Japanese"` → `"ja"`, `"kr"` → `"ko"`) on export.

### Chinese PDF downloads

The quiz export snapshots the open component's ordered `currentSession.questions`
at confirmation. Slot counts include retries and repeated IDs. An answer key waits
for ID-based hydration in each domain. Failed hydration can be retried and missing
or changed entries offer a questions-only copy. Exporting leaves the local answer
outbox, session order and review boundary alone.

`ImportView` reads selected saved records with at most two requests in flight and
outputs them in the selected ID order. Direct export drains the existing autosave
and checks the retrieved revision against the saved stamps. Preparation checks
analysis completion, source alignment, verified ranges, pinyin and contextual
glosses on private copies. Use the named article's review/editor to fix unresolved
rows, refresh stale summaries, or remove an article from a collection explicitly.
Each article ends with its saved grammar constructions and any verified fixed
elements and variable slots. The export uses the current saved analysis and edits
without generating additional analysis. Registration state is independent of
article PDF readiness.

The renderer under `frontend/src/pdf/` runs in a lazy-loaded worker. It loads
packaged SIL OFL font faces as needed and subsets the drawn glyphs into the file.
Article word and pinyin links use the article-local glossary order. The renderer
writes internal PDF destinations at the first printed line of each glossary entry
after pagination.
Web delivery uses a PDF Blob. The iOS bridge accepts bounded chunks in a temporary
file, presents the share sheet, and clears the temporary file after dismissal.
Saved PDFs are self-contained offline. Preparing them can require data reads.
The export adds no Firestore fields or generation endpoints.

### Frontend (`frontend/src/`)
- **iOS local signing**: `npm run ios:install --prefix frontend -- --device UDID` rebuilds with automatic signing, validates the signed bundle/profile/certificate/device before installation, then checks launch separately; see the [recovery guide](ios-personal-app.md#署名エラーの復旧と検査付き更新). `frontend/ios/debug.xcconfig` and `release.xcconfig` optionally include the ignored `Personal.xcconfig`; both App and AppUITests inherit its `DEVELOPMENT_TEAM`. Keep personal Team IDs out of `project.pbxproj`. Native Intent strings in `Localizable.xcstrings` are explicitly maintained (`extractionState: manual`), including titles/parameters that Xcode can otherwise mark stale. Completed iOS/meaning-unit plans and remaining acceptance work are recorded in [the implementation audit](ios-meaning-units-implementation-audit.md).
- **English study-language availability**: both selectors read
  `GET /api/english/vocabulary/availability`. `StudyLanguageRoute.tsx`
  canonicalizes English aliases and browse bookmarks. The English library links
  to `/english/quiz`, which uses the standalone word quiz, ID-based hydration,
  Firestore session recovery and the serial answer outbox. English library
  reads and quiz hydration project ordered senses with their own examples.
  Writes keep the word-level ownership index in sync with the per-sense IDs.
  See [English vocabulary and cutover](english-vocabulary.md) for data and API
  details.
- **Settings**: `settings/context.tsx` — persisted to `localStorage("appSettings")`.
  - `defaultAddWordLanguage` — backend full-name format (`"english"`, `"chinese"`) — **different from** `defaultDefinitionLanguage` (ISO code)
  - `showKoreanHanja` — only shown in Settings when active language is Chinese
  - `displayGrammarDefinitionLanguages` — filters grammar description/example-translation languages via the `displayGrammarDefEntries` helper (grammar's own default definition language is server-side: `config/grammar_settings`, not localStorage)
- **API layer**: `api/transport.ts` owns every application fetch. Web uses relative `/api` with Cookie credentials; iOS uses the fixed Cloud Run HTTPS origin with a Keychain Bearer and no cookies. Redirects and arbitrary non-API paths are refused. Native HTTP patching stays disabled to preserve streams. `api/client.ts` retains typed errors and the shared 401 event. Import-job EventSource stays on Web; iOS uses the fetch SSE reader with Authorization, while the existing hook owns reconnect and saved-state recovery.
- **Auth**: `auth/context.tsx` distinguishes loading, authenticated, anonymous and unavailable. `/me` returning 200 does not imply `authenticated: true`; transport failures show Retry. Web retains Cookie login. iOS uses the local Swift ASWebAuthenticationSession/Keychain plugin and a separate public iOS OAuth client; see [iOS guide](ios-personal-app.md). Foreground checks auth, drains the serial outbox, then remounts quiz routes to refetch saved sessions. Non-quiz editors stay mounted. A 401 pauses the queue without dropping its head; confirmed authentication resumes it. No client-side learning-data persistence was added. Native sync warnings remain visible beyond the quiz screen. The iOS auth token is the only new native-persisted state.
- **i18n in sub-components**: Module-level React components (outside `TranslationView`) must explicitly call `const { t } = useI18n()` — they don't inherit it from parent scope.
- **Key components**:
  - `SmartAddWordModal.tsx` — **two independent language fields**: outer "word language" (backend full-name) vs. per-row "definition language" (ISO code). Queue mode (`onQueue` prop): Submit enqueues immediately and resets form.
  - `WordFormModal.tsx` — does not carry `segments` through form state (preserved server-side by `firestore.ts:updateWord`). **Edit mode shows the word's OWN Group B memberships** as a second chip row (amber, multi-select — several B sets may hold one word, unlike the single-select A row above it), preselected from the same `getGroups` fetch that seeds the A chips; the save paths carry `groupBIds` beside `groupIds`, and `WordList.handleUpdateWord` / `handleQueueEditWord` diff them against the `groupsB` slice with the A and B adds batched strictly before the removes (one combined add wave, then one remove wave — same orphan-check reasoning as before; the queue path merges both diffs into the existing `groupsToAdd`/`groupsToRemove` arrays). Unticking every B chip takes the word out of Group B entirely on save (the `groupsB` slice is patched from the returned group docs, so the browse list's amber "B" chip disappears without a refetch). This row is ALSO the Group B target for words created from segment chips (`extraGroupIds`) — the separate Chinese-only "Group B (words from chips)" `GroupBSelect` was removed from this modal.
  - `WordList.tsx` / `GrammarList.tsx` — the browse lists: mobile cards below `md`, desktop table from `md` (WordList's `WordCard`/`WordRow` bodies are deliberately DUPLICATED — edit both; GrammarList shares one `GrammarDetail`). Both keep a **`groupsB` slice** beside the A-only `groups` state, set from the SAME groups fetches (every `categoryGroups(gs,"A")` site also sets B), feeding a compact amber "B" chip on the collapsed row/card and, in the expanded detail, the B group names + a "remove from Group B" button — the quiz's `DELETE …/group-b/members/:id` endpoint, awaited success-only, patching local `groupsB` from the returned `removedFromGroupIds` (no refetch). **Mobile fixes**: both headers `flex-wrap` (four buttons beside the title overflowed a 375px viewport, scrolling the whole screen sideways); `WordCard`'s action row (flag/group/edit/delete) sits at the TOP of the expanded panel with phone-sized targets (`px-3 py-2 text-sm`) because the panel runs several screens tall and delete was effectively unreachable at the bottom — `WordRow` keeps the original bottom `text-xs` row; GrammarList extracts `GrammarActionButtons`, rendered TWICE in the shared `GrammarDetail` (phone-sized on top under `md:hidden`, the original bottom row under `hidden md:flex`), and its hardcoded "Remove from group" literal became `t("removeFromGroup")`.
  - `GroupPickerModal.tsx` — shared word/grammar group picker and manager. In word-group management mode (`itemIds.length === 0`), rows use `@dnd-kit` drag handles and persist reordering immediately through `reorderGroups`; grammar groups are not reorderable. `onDone` synchronizes parent group state but does not imply closing the modal—add flows call `onClose` themselves. **Under `isWordGroupAManage` (`kind === "word" && isManageMode && category === "A"`) the drag list is presented as the PRIORITY list**: rows carry rank badges `1..N` and #1 a "default" chip — the only place the priority↔default-add-target relationship is visible — and `GroupNormalizePanel.tsx` sits below it. That panel is press-once-to-preview, press-again-to-apply (the armed button turns red, mirroring the two-click delete above it). **It deliberately does NOT preview on mount**: a dry run reads every word document of the language, while the browse list beside it is paginated to 50, and this modal is also how you rename or delete a group. Any reorder discards the preview, and `expectedGroupIds` turns a reorder in another tab into a 409 rather than a surprising apply. Errors reuse the existing `actionError` line; the backdrop and Cancel lock while the write is in flight.
  - `ExampleSentenceEditor.tsx` — shared example-sentence editor used by `WordFormModal` AND `GrammarFormModal`. Owns the Chinese segment-chip "+" workflow — direct mode calls `smartAddWord`; queue mode (`onQueue`) enqueues into the shared word queue. The chip rendering + space-splitting + `userSplits` payload are all gated by literal `language === "chinese"` (backend full-name, NOT ISO `"zh"`). Pass the active language string straight through — any sentinel (e.g. `"open"`) silently disables the workflow. **Chip status invariant** (shared with `SmartAddWordModal.tsx`): 3 states — green ✓ = `existingTerms ∪ succeededTerms ∪ addedTerms`, amber ⋯ = `pendingTerms`/`busySegments`/`checkingTerms`, blue + otherwise. Green MUST come from the queue's `succeededTerms` (passed down beside `pendingTerms`), NOT the wholesale-replaced `checkTerms` poll — that poll only detects pre-existing words and is too racy under `CONCURRENCY=4` to signal completion.
  - `GrammarDescriptionsPanel.tsx` — the grammar answer-reveal block, shared by `GrammarQuizTaking` and `CombinedQuizTaking` (each uses it twice: the live reveal and the end-of-session review). It is the ONLY place the quiz screens render grammar pinyin: `Grammar.transliteration` (statement pinyin) as the panel's first line and each `descriptions[].pinyins` beside its part-of-speech chip — the same two fields `GrammarList` shows in browse. Both arrive already populated on `GET /api/grammar/:language/items/:id` (no response schema strips them); the quiz simply never rendered them. Note the two fields have DIFFERENT conventions: `transliteration` is the whole statement's reading and is now generated + backfilled, whereas `descriptions[].pinyins` is a per-sense reading of just the element that sense is about (「adj / v + 得 + 程度補語」 → `["de"]`) and stays user-entered — it is populated on ~3 of 187 Chinese items and is NOT filled from `transliteration` (unlike `Word.definitions[].pinyins`, which `backfill-definition-pinyins.ts` does mirror from the word's own reading), since duplicating it would print the same string twice in this panel. Pinyin is reveal-only, matching `QuizTaking`, so the prompt (`statement`) doesn't leak the reading. Descriptions are filtered by `displayDefEntries` (word display languages), which is what the inlined blocks did before the extraction.
  - `PinyinInput.tsx` — the ONLY way tone marks get typed in this app (a normal keyboard has no ā): a trailing digit converts the syllable before the caret (`hao3` → `hǎo`, `5` = neutral, `v` → `ü`) and a palette of all 24 marked vowels backs it up. Used by every pinyin field — `WordFormModal`, `GrammarFormModal`, `SmartAddWordModal` (Chinese only) and the importer's per-word reading field. `wrapperClassName` sizes the element the parent actually lays out (the input is wrapped), and `floatingPanel` overlays the palette instead of pushing content down — needed in the importer's dense word rows.
  - `constants/levels.ts` — `LEVEL_OPTIONS` (HSK/JLPT buckets). Used by `SmartAddWordModal` and `GrammarFormModal`. Backend keeps its own copy in `routes/vocab.ts` (LLM-output normalization concern).
  - **Queue `onSettled`**: both `useWordQueue` and `useGrammarQueue` create-options accept an optional `onSettled(result)` giving the outcome of ONE enqueued item (`{ok:true}` or `{ok:false, error, duplicate, rescuedAsDraft}`). Added for the article importer, which must report per-item fate; it is held in queue state only and never serialized, so every other caller is unaffected.
  - `hooks/useWordQueue.ts` — runs `CONCURRENCY=4` items in parallel (NOT one-at-a-time). Supports two item types: `create` (via `enqueue(term, language, payload, opts?)` — opts `{groupNames?, draftId?}` mirror `useGrammarQueue`: group names are created if missing under a module-level lock, the source draft is deleted only after full success) and `update` (via `enqueueUpdate(term, language, wordId, updates, groupsToAdd, groupsToRemove)`). Exposes `pendingTerms` (queued+processing), `succeededTerms` (cumulative, monotonic set of finished adds) — the authoritative signals segment chips use for status — and `pendingDraftIds` (drives the drafts panel's "Registering…" badge). Also bumps `refreshSignal`. **Failure rescue** (both this hook and `useGrammarQueue`): a failed `create` with no `draftId` is saved as a word/grammar draft so the input isn't lost (segment-chip adds have no other record) — skipped for 409 duplicates; chip splits survive as draft `segments` (word) / re-inserted spaces (grammar), but the group target does NOT (drafts hold no groups; it is re-picked at registration). Draft-originated failures need no rescue: their draft still exists.
  - `EmptyState.tsx` gives Chinese study its own External sources section. It defaults to the position immediately before Speaking & Writing. Saved orders from the earlier layout move the appended section to that position. Japanese and Korean link to External sources from the Word & Grammar section.
  - `BrowseView.tsx` renders the word and grammar libraries at `/browse` and `/grammar`. `Dashboard` renders Chinese `ImportView` directly at `/chinese/import`. Japanese and Korean render their import view in a browse tab. See the [study interface guide](study-interface.md) for the responsive header, filter and reader behavior.
  - `ImportSessionList.tsx` shows selection checkboxes beside each Chinese source. The selection supplies the ordered PDF export and the confirmed batch delete. Delete reuses the single-session endpoint for each selected ID, refreshes the article quiz pools, and keeps failed articles selected for retry. Registered words and grammar stay in the library.
  - **Chinese External Sources** uses `chineseArticle.version: 1` on new
    `ImportSession` documents. Canonical data lives in each sentence's `chinese`
    block with an absolute UTF-16 source start, pinyin, translations and
    occurrence records. Each word row references an occurrence for registration
    only. Existing unversioned sessions project validated ranges and their stored
    gloss languages at read time. When the selected gloss language is missing,
    the word popup displays the available contextual definitions with their language labels.
    The generic review workflow below applies to other study languages, with
    earlier Chinese article PDFs and frozen jobs retaining their original paths.
  - **Chinese analysis and transport.** `chinese_article_v1` is frozen into each
    new app analysis job. The article mapper checks verbatim source alignment
    and rebases occurrence IDs and ranges on chunk commit. The direct MCP
    `create_external_article` requires `articles.write`, validates assistant
    analysis and stages private connection-bound parts in
    `integration_article_uploads`. Final creation and the durable core receipt
    commit together. Completed operation inputs are redacted immediately.
    Intermediate staging expires after 24 hours. Ingestion and repair use
    850,000-byte worker and 900,000-byte saved article limits. Split at sentence
    boundaries when a complete article exceeds the saved document limit.
  - **Chinese repairs and registration.** Revision workers accept only the
    expected content revision and operation key from the app, derive affected
    spans on the server and atomically apply validated additions or missing
    fields. Source checks and leases fence deletion and stale workers. The
    article reader avoids automatic analysis and library writes. Explicit word
    addition resolves the exact term through the existing word queue and
    commits the link after a successful add. Keep Chinese paragraph data
    server-owned and require `chineseReaderVersion: 1` for generic saves.
  - **Chinese vocabulary reuse.** New Chinese jobs freeze the detection
    schema. Detection identifies exact ranges, readings and contextual senses.
    Batch lookup hydrates the exact lemma's candidates from the word index.
    Matching considers the sentence and sense, including same-reading homonyms.
    Completion requests only missing languages per sense. Completed sense keys
    travel with the saved occurrences, and durable step checkpoints make batch
    retries resumable. Sentence translations use a separate completion step.
    Verified translations from an identical shared example can fill missing
    languages. Frozen pre-existing jobs still use their original schema.
  - **Chinese article registration.** The queue calls
    `POST /api/vocab/chinese/article-word` with the saved session revision,
    sentence index, occurrence ID and destination. The transaction reads the
    current article, word index, destination groups and shared example.
    A fresh entry owns the verbatim sentence on its single meaning. It uses
    saved glosses, translations and source-aligned segments. A compatible
    existing entry keeps its content, and another sense requires membership
    confirmation. Incomplete selections return their missing fields for explicit
    repair or completion via the reader. No generation helpers run on this route.
  - **Chat reuse.** `get_article_vocabulary` requires `vocab.read` and accepts
    up to 50 exact lemmas. References bind the connection, lemma, reading,
    sense, word version and expiry. At part commit, the worker checks current
    consent and the exact version, fills only missing languages from inline
    input, and saves the merged snapshot. An expired or mismatched reference
    fails the current part while leaving earlier staged parts available.
  - **Chinese rollout.** Set `CHINESE_ARTICLE_WRITES_DISABLED=true` on the
    backend to stage compatible code or pause new chat ingestion and repair.
    App imports use the legacy analysis schema while staged. Saved articles
    and existing receipts remain readable. The deploy scripts
    accept that environment variable and preserve the current service setting
    when it is omitted. After reader and API verification, set it to `false`.
  - `ImportView.tsx` — a thin phase router (`sessions` → `input` → `analyzing` → `review`); everything else lives under `components/import/` plus `hooks/useImportSession.ts` and `utils/importSession.ts`. Destination is picked before analysis and stays editable through review (`ImportDestinationRail`: two **Group A** selects defaulting to `defaultWordGroup`/`latestGrammarGroup`, plus a **Group B** `GroupBUnifiedSelect`); it applies to items added *from then on*, not retroactively.
    - **Item model** (`utils/importSession.ts`, all pure): the analysis's positional `words[]`/`grammar[]` are flattened once into `ImportItem[]` with stable client ids — the raw arrays are NOT persisted, so there is one working copy and no drift. **A word row's `order` is the term's CHARACTER OFFSET in its sentence**, not its index in the analysis array: array order is only as good as the model's willingness to emit words in sentence order, and offsets are what let a materialized gap row slot into reading order. The nth listing of a term takes its nth occurrence (counted per term — a shared cursor would mis-place every word emitted out of order, which is the case this repairs); a term that is not a substring at all (routine for Japanese/Korean, where the prompts split inflections) gets `previousOrder + 0.001`, a step small enough never to collide with a gap run's integer offset. `order` is still **fractional** so a split inserts its parts between neighbours without renumbering — safe against offsets because `splitWordItem` keeps all parts strictly inside `(o, o+1)` while a term of length L pushes its neighbour to `o+L`. Order is computed at BUILD time only; `undoDerivation` restores the original values. Merge/split/delete **tombstone** their sources (`status:"skipped"` + `supersededByIds`) rather than removing them, which is what makes `undoDerivation` possible and keeps the session a complete record. `mergeWordItems` derives the new term from the sentence SPAN the sources cover (`sentenceSpanForTerms`), not naive concatenation, falling back to concatenation when a term isn't a literal substring; it always drops `meaning` (a compound's gloss is not the sum of its parts). **Readings are merged and split automatically**: `mergeTransliteration` joins the sources' readings whenever the merged term is exactly those sources concatenated (right by construction — no syllable arithmetic can improve on it), and `splitTransliteration` binds one syllable per character. Both go through `readingSyllables`, which prefers whitespace boundaries and falls back to `tokenizePinyin` — a longest-match-with-backtracking cut over a table of every toneless Mandarin syllable, plus the rule that a candidate carrying two tone marks is two syllables (which is what tells 「xīān」 from 「xiān」). Non-pinyin readings (kana, hangul) fail to tokenize and come back `undefined` rather than mis-cut. A reading is dropped only when a source had none, or when the merge spans MORE than its parts (「食べ」+「みる」 over 「食べてみる」) so the joined reading would sit off its characters. Merge has two affordances: the per-row "↓と結合" button (merge with the row below — the common case) and the multi-select checkboxes.
    - **Sentence-mode UI**: an accordion — the focused sentence expands into `ImportSentenceCard` (inline term/reading/statement/description editing, merge checkboxes, split-by-typing-a-space, delete, and add-a-word from a text selection inside the sentence), everything else collapses to one line plus status chips. Prev/next and click-to-jump move focus.
    - **Coverage** (`utils/importSession.ts`: `sentenceCoverage` / `coverageRuns`, pure): the counterpart to exhaustive extraction — which characters of a sentence the live word rows account for. A character is in scope when it matches `\p{L}`; punctuation, spaces, digits and symbols never are, so 「。」 can't hold a sentence back. A term covers EVERY occurrence of itself in the sentence (the prompt lists a repeated word once), found through `termOccurrences`: **a Latin-script term matches only at word boundaries and case-insensitively**, without which the English article 「a」 marks the `a` inside 「analysis」 and coverage is so over-claimed that no English sentence ever reports a gap. CJK terms keep plain case-sensitive substring matching. **`sentenceCoverage`/`materializeGaps`/`buildImportItems` all take the `language`**, because what a non-matching term means depends on it. If a term isn't a substring at all, the longest prefix that is covers its FIRST occurrence only and sets **`SentenceCoverage.approximate`** (that search starts at index 0 rather than where the word belongs, so the covered flags — and the gap runs derived from them — may sit on the wrong characters) — but **only in Japanese and Korean, and only for a prefix of ≥2 characters** (`MIN_PREFIX`). In Chinese and English a term that isn't there accounts for NOTHING and is reported as a misattribution instead. That gate is a bug fix, not a tidy-up: a misfiled Chinese word whose single-character prefix happened to occur (「一」 in 「一年间」) used to mark some unrelated word as covered AND flag the whole sentence approximate, which makes `materializeGaps` refuse to run and hides the manual button behind a passive hint — so one misfiled word silently voided the "every character has a row" guarantee for the entire sentence. **Grammar statements/excerpts do not claim coverage as a whole**. Only validated `fixedElements` ranges from live, unedited grammar candidates contribute; slot content words remain separate candidates. Contextual word rows cover their own verified ranges rather than every occurrence of their spelling.
    - **Mismatch detection is DERIVED, never persisted** (`wordMismatch` / `mismatchedWords` / `findWordHome` / `reattachMismatchedWords`, all pure and all mirroring `backend/src/import-analysis.ts` rule-for-rule). `ImportItemBase` gained no flag: a persisted one goes stale the instant the user edits a term, and re-running `termOccurrences` per row per render is free. This is the repair path for sessions saved BEFORE nesting — no amount of schema or prompt work reaches data already on disk. `ImportSentenceCard` renders a mismatched row as a **fourth visual state** (rose border + badge, ranked ABOVE the green "already in the library" tone, since a row on the wrong sentence is wrong either way) with a "move to sentence N" button, and **refuses both A/B registrations where `requiresVerbatimTerms(language)`** — registering writes `sentenceText(sentenceIndex)` as the word's example, so the wrong sentence would be persisted into the words collection permanently. `ImportReview` shows a session-level banner with a bulk fix. It is an **explicit press, not a repair on load**: autosave would persist a silent bulk rewrite with no undo. `reattachMismatchedWords` tombstones (`status: "skipped"`) rather than moving when the destination already lists the term, leaves an unmatchable row in place still flagged, skips rows already registered (their example is written; moving now would make the session claim it was registered from a sentence it never saw), and re-runs `materializeGaps` **only for the sentences rows moved OUT of** — a sentence that gained a row cannot have gained a gap, and a blanket re-run would resurrect gap rows the user deliberately deleted.
      **Gaps become real rows, not just a highlight** (`materializeGaps`): `buildImportItems` runs it over every sentence, so "every word of every sentence is on screen" holds from the moment the review opens rather than depending on the user noticing an amber run. One run = one row (`origin: "gap"`, amber left border, no reading/meaning, a "type a space to split it" hint) — guessing internal boundaries would invent a segmentation nobody asked for, and `splitWordItem` is one keystroke away. It **refuses to act on an `approximate` sentence**, where the runs are a guess; those keep the highlight plus a manual "add the uncovered text as rows" button, which is also how a gap reopened by a later edit is closed. `origin: "gap"` is load-bearing beyond styling: `useImportLibraryStatus` skips `origin === "llm"` rows for `check-terms`, so a gap row — never part of the server's `existing` map — must not claim to be one. `ImportReview` memoizes a `sentenceIndex → missing` map so each collapsed row leads with its gap count; a rescan per render would be O(sentences × items).
    - **Mobile layout (`ImportReview` + `ImportSentenceCard`)**: the review screen is mobile-first and must NOT scroll horizontally — it used to overflow its scrollport by ~257px at 360px wide. Four rules hold that: (1) the review's root carries `overflow-x-clip` as a hard stop (see the scrolling note below — **not** `overflow-x-hidden`), and `StatusChip` is `max-w-full truncate` because a long grammar `statement` is otherwise an unbreakable flex item; (2) **every text input/select/textarea in the importer is `text-base` (16px) below `sm`** — anything smaller makes iOS zoom the viewport on focus, which reads to the user as horizontal scrolling (same `text-base … sm:text-xs` pattern as `GroupBUnifiedSelect`); (3) `WordRow`/`GrammarRow` stack term-over-reading with the actions on a second line below `sm` and collapse back to the original single row from `sm`, and the paragraph-number gutter moves above the paragraph below `sm` (~50px of text width recovered); (4) collapsed sentences are `line-clamp-2 sm:line-clamp-1` — one ellipsized line is too little to pick the next sentence from. `ImportDestinationRail` takes `collapsible`: below `lg` it renders as a disclosure (one-line summary of the chosen groups) placed via `lg:col-start-2 lg:row-start-1` FIRST in DOM so it leads on a phone and is still the sticky right sidebar from `lg`; prev/next is a `sticky bottom-0 … lg:hidden` bar (the inline nav is `hidden lg:flex`), with `scroll-mb-24` on the focused card so `scrollIntoView` clears it. That `scrollIntoView` uses **`block: "start"`, not `"nearest"`**: tapping a collapsed one-liner replaces it with a card many times taller, and `"nearest"` scrolls only far enough to reveal that card's BOTTOM — so the page lurches down and the sentence the user just pressed ends up above the fold. `"start"` anchors the card's top (offset by `scroll-mt-4`) and is stable if the card grows afterwards. The first run of the effect is `behavior: "auto"` so resuming a session opens AT the focused sentence instead of smooth-scrolling to it from the top. **The sentence itself is then PINNED** (`sticky top-0 z-20` on a wrapper around the sentence text and the selection→add-word button, inside `ImportSentenceCard`): extraction is exhaustive, so one sentence routinely opens into 10–20 rows and editing a reading near the bottom used to mean fixing a word with no sight of the context that defines it. The sticky is bounded by the CARD's box, so it releases by itself once the card scrolls past and collapsed sentences are untouched; negative margins cancel the card's `p-3 sm:p-4` so the bar spans full width, the background must be opaque (`bg-gray-800/95 backdrop-blur` — the card is `bg-gray-800/60` and rows would show through, the same treatment as the mobile prev/next bar), and `z-20` sits below `PinyinInput`'s `z-30` palette so readings still open over it. **Only the sentence is pinned**: the translation and the coverage line stay OUTSIDE and scroll away — the translation is a reading aid consulted once and the coverage line an occasional action, and on a phone every pinned line is working area that the rows below never get back. `max-h-[40vh]` caps a very long sentence.

      **The review screen must NOT be a scroll container, and every sticky here depends on that.** `Dashboard`'s shell is `min-h-screen` with a `flex-1` main, and a flex item's default `min-height: auto` lets it grow to its content — so **the document is what scrolls** (`QuizTaking` carries the same note, and its stickies work). `ImportReview`'s root used to be `h-full overflow-y-auto overflow-x-hidden`, where `h-full` resolved under that shell to "exactly as tall as its content": an overflow container that never scrolled. Since `position: sticky` anchors to its nearest SCROLLPORT ancestor, that silently made **every sticky in the importer inert** — the pinned sentence, the mobile prev/next bar and the `lg:sticky` destination rail all just scrolled away with the page (the prev/next bar sits at the end of the content, so nobody noticed it had never pinned). It is now `min-h-full overflow-x-clip`: `overflow-x: hidden` promotes the other axis's `visible` to `auto` per the CSS overflow spec and so creates a scrollport all by itself, whereas `clip` is the one value that coexists with `visible` — it stops sideways overflow without establishing a scroll container. The other `ImportView` phases keep the old wrapper; they hold no sticky.

      **Pressing the focused sentence again folds its rows away** (the ▲ in the pinned bar does the same). The open/shut flag is LOCAL state in `ImportReview`, deliberately not `focusedSentenceIndex`: that field is session data and required on the wire, so "which sentence" and "open or shut" stay separate rather than smuggling a `-1` into the saved document — prev/next still steps from the folded sentence, which keeps a ring to show it is current. `focusRef` is a callback ref carried by whichever shape the focused sentence has (open card wrapper or collapsed row) and `collapsed` is a dependency of the scroll effect, because folding removes hundreds of pixels from ABOVE the scroll position. Tapping the sentence text is the same gesture as selecting a term from it, so the handler refuses to fold while a selection is live and spends a bare tap on dismissing a pending "add as a word" offer first.
    - **Whole-source reader (default)**: `ImportReview` starts in `fullText` for every opened article. `ImportFullTextReader` renders verified occurrence ranges with contextual readings/glosses; sentence background/↗ opens the syntax explanation and a word opens that occurrence's details. A default-on boundary display uses separate indigo solid underlines for words and emerald dotted underlines for verified fixed grammar elements; variable content slots remain words. The legend explains overlap, sentence-end Grammar counts open the construction panel, and detail headers identify the selected kind. Compact imports use validated fixed-element ranges from current grammar rows; broad excerpts never classify every word as grammar. Selecting an occurrence automatically highlights its first linked construction, including separated fixed elements; related-pattern buttons switch one construction at a time while preserving the selected word. Verified construction elements distinguish fixed grammar (green dotted borders) from variable slots (separate colors, solid borders and labels such as A/B/v). In the sentence preview, contiguous words in each element share a label below the source text; labels sit centered underneath and wrap at a bounded width and separated runs repeat their label. The expanded element mapping places source words above labels, roles and explanations without a duplicate decomposition strip. Placeholder labels are used only when the plus-separated pattern aligns with the verified elements; otherwise element roles label the slots. Compact/legacy results do not guess slot boundaries and show a prompt to generate/update sentence explanations. The detail panel repeats the sentence with the same highlights and an underline on the selected occurrence so the relationship remains visible in the mobile sheet. Compact candidates link by exact validated fixed-element ranges; legacy broad excerpts do not infer word links. The boundary toggle is a local display preference (`importShowTextBoundaries`); hiding it keeps all interactions. Mode, detail selection and scroll positions stay local; the existing `importShowFullTextPinyin` preference is retained. The destination rail is available in both modes. Selecting a normal word shows its reading, contextual meaning and usage explanation before related constructions, slot mappings and sentence context. Fixed grammar elements lead with the selected pattern and its meaning; Chinese fixed-element pinyin is always visible in the summary, and the annotated sentence uses ruby readings for fixed and variable-slot words even when article pinyin is off. Expanded details retain per-element readings and explicitly flag missing legacy data. Annotated source context remains visible, while the full role/element mapping is collapsed under Structure and roles. Only the selected construction’s meaning and optional details are shown. Word and grammar detail panels expose the same per-destination A/B registration controls as Sentence mode, using the existing queue and membership receipts. An unselected B destination leaves a visible disabled B button with a destination hint. Fixed grammar occurrences open construction details and controls, without a duplicate word registration card. Desktop details occupy a side panel, mobile uses an accessible bottom sheet; drag selection does not open it.
    - **Contextual analysis**: `backend/src/import-reading-analysis.ts` resolves exact surfaces plus case-sensitive occurrence ordinals to UTF-16 ranges, assigns sentence-local IDs and validates grammar-element links. `ImportSentence.readingAnalysis` keeps version/sourceText/explanationLanguage, occurrences, overview, constructions/elements and ambiguity notes. `ImportItem[]` remains the only editable/registrable working copy. New contextual words bypass legacy first-occurrence backfill and spelling-only dedup. Fixed grammar elements stay readable even if their separate candidate is omitted; `materializeGaps` respects their validated coverage. Never mark a whole excerpt (including content-word slots) as covered.
    - **Editing and old articles**: `utils/importReadingAnalysis.ts` derives nonoverlapping visible occurrences from the current rows plus verified analysis; explicit edits take precedence and split/merge/deleted rows do not inherit stale whole-word explanations. Sentence-mode split/merge operations are reflected in Full text immediately and after autosave/reload; new derived rows retain exact source ranges so repeated words elsewhere are untouched. Old sessions fall back to saved row meanings/readings/grammar without an automatic LLM call. `POST /api/import/:language/sessions/:sessionId/sentences/:sentenceIndex/explanation` reads the stored sentence and adjacent context, validates the result and returns explanation data only. The client cancels/discards obsolete requests and patches the latest matching sentence through the existing serialized autosave; `paragraphs` are included in save payloads. Generation retains existing candidate IDs, edits and registration receipts; `reconcileReadingSession` links matching grammar candidates, adds newly explained patterns and marks unedited fixed-word occurrences with `suppressedByGrammar`. Those retained rows are excluded from live candidate lists and article word pools; removing the grammar clears the suppression. No library entity or group membership is deleted.
    - **Budgets and rollout**: initial imports use `compactImportSchema` to omit long explanations while retaining grammar element links, fixed flags, short roles and full variable-slot boundaries; minimal reading analyses are saved when constructions have elements. Successful Chinese analyses require nonempty pinyin on every Han-containing grammar-linked occurrence, including variable-slot words, and on fixed-element records; incomplete model output is rejected before a stream result or durable checkpoint is accepted. Their per-occurrence contextual readings/glosses remain and detailed explanations can be requested per sentence. `scripts/repair-import-reading.ts --session=<id> --missing --apply [--concurrency=1..3]` fills missing sentence analyses transactionally, backing up the original session and generated results under ignored `backend/data/reading-repair/`; omit `--apply` for generation without writes, or use `--sentence=<index>` for a partial repair. It checks current sentence text, existing reading analysis, inactive jobs and the storage limit before each write, and preserves current edits and receipts. Source text is capped at 8,000 characters; analysis JSON at 850,000 bytes, saved session JSON at 900,000 bytes and one generated explanation at 150,000 bytes. Dense texts can still require splitting. Prompts remain in `config/import`; vocabulary contextual definition completion uses `config/vocabulary`. Deploy both with `--prompts`; code accepts legacy config/session shapes without a bulk migration.
    - **Durable initial analysis jobs (2026-10-16)**: the current client creates with `analyzeAsJob: true`, then uses `POST/GET /api/import/:language/sessions/:sessionId/analysis-job` plus `/resume` and `/pause`. Acceptance returns 202. `import-jobs.ts` keeps complete sentences, grouped to a current 600-character target (a longer single sentence remains whole). `analysisProgress` version 1 remains reader/checkpoint data; `analysisJobRef` version 2 and `analysisRevision` control execution/edit protection. Old partial articles keep their saved and pending spans and migrate lazily. Production `analyze-next` asks cached clients to reload once jobs are configured; emulator compatibility remains. A migrated article is refused before LLM work and before a stale checkpoint commit.
    - **Durable state and recovery**: `import_analysis_jobs/{sessionId}` stores the current frozen prompt/schema/model, chunks, sequence, state and fenced lease. This single current record is also the transactional dispatch intent. `results/{batchIndex}`, `attempts/{attemptId}` and `operations/{hash}` store reusable validated results, usage/unknown usage and action idempotency receipts. Result reflection and session updates are atomic. Queue names are stable for one dispatch; Scheduler scans bounded `nextWakeAt` queries once a minute, recovering unsent/stranded tasks or expired leases. Cloud Tasks concurrency is 1; paid LLM attempts are limited to 3 with SDK retries disabled only for the worker. Worker LLM deadline is 540s, task 600s, Cloud Run 660s. Initial import workers stream model output into an in-memory accumulator while publishing only stage, attempt, start/receive timestamps and received character counts. First output and stage changes publish immediately; subsequent deltas coalesce about every 3s. Writes are serialized, drained before settling the attempt and fenced by the active lease; advisory write failures do not fail analysis. Progress writes do not increment session/content revisions. Streaming preserves SDK retry disablement, output finish validation and the durable attempt usage receipt. Worker streams use the full 540s budget instead of the interactive 30s idle limit. Saved UTF-16 character counts derive from committed chunks; `retryAt` is separate from the dispatch recovery wake time. Completed job payloads and cancelled jobs are cleaned after seven days. A lost external response before persistence can still cost a retry.
    - **Auth, configuration and local workflow**: exact internal POST paths `/internal/import-analysis/run` and `/reconcile` bypass Cookie auth only to require verified Google OIDC, matching audience and the configured task service account. Spoofed queue headers and missing config never grant access. `setup-import-jobs.ts` is the explicit one-time infrastructure operation. Normal Bash/PowerShell deploys run `check-import-jobs.mjs` and use update-env-vars to preserve worker configuration. Existing old requests get a 210-second deployment drain window before v1 migration; new sources can start immediately. Compose and local dev include a separate emulator worker process. Never use process-local fire-and-forget work after returning 202.
    - **UI and edit protection**: authenticated `GET /api/import/:language/sessions/:sessionId/analysis-job/events` sends SSE from a Firestore document subscription, with 15s heartbeats and a 55s connection lifetime (renewing authentication on reconnect). Short status requests retain 15s transport deadlines; the browser polls every 10s alongside SSE, falling back to 3s with error backoff/visibility handling and bounded authenticated transport diagnostics. Progress-only snapshots do not refetch the article. Generation/revision ordering and progress timestamps reject stale deliveries. Disconnect changes the display to reconnecting, not the job to failed; screen exit stops browser monitoring only. Active jobs expose pause and list navigation, then reveal review/edit/registration after pause or completion. Resuming drains edits and pending registrations through `prepareAnalysis`. Job-session PUTs require current `analysisRevision`, checkpoint and inactive phase; server-owned job fields are stripped. Unsaved local edits are never replaced by polling. Sentence explanations still use existing generation/autosave after the job is inactive; A/B registration queues are unchanged.
    - **Contextual definitions**: imports send optional `sourceContext` only on new-word smart-add. `inputDefinitionIndex` aligns generated translations with supplied meanings even when the model reorders them; extra senses need `distinctSenseReason` and `contrastExample`, with exact shared-language duplicates removed. Rationale fields are not stored on Word definitions. Missing translations fail visibly. Source language labels are preserved (`ja` for current analysis), and explicit gloss edits take the selected explanation language. Existing-word membership paths, creation serialization, per-destination retries and article quiz pools remain unchanged.
    - **Registration is per item AND per destination.** `registerItem(id, target)` writes ONE destination: `"A"` the Group A lesson group, `"B"` the Group B study set — two buttons on every row (`RegisterControls`/`DestinationButton` in `ImportSentenceCard.tsx`), coloured like the destination rail's dots (**A indigo, B amber**) and labelled with the chosen group's NAME plus an A/B badge. One button could not express "already in A, still needs B", the ordinary state of an article that repeats vocabulary the user already owns. A **B press also writes the A destination when the entity does not exist yet** — a Group B group is a contextual SUBSET of A, so an item created into B alone would be missing from the browse lists and every Group A quiz — but an item already in the library is left where it is, so pressing B never moves a word out of its lesson. `groupBIdsFor` is therefore resolved only for a B press: it CREATES the missing half of a B set, and an A press has no business materializing one. **The ✓ is read from actual membership** (`GroupMembership.aIds` — group IDs, since the A destination is chosen by ID — plus `b` by NAME, which is how a B set is joined across domains), never from `status`: status is the outcome of the last write this review made, while the question on screen is where the item sits now. `status` only drives the transient states. **Those transient states are PER DESTINATION** — `ImportItemBase.registrations: Partial<Record<"A"|"B", ImportRegistrationState>>` is the real record, and `status`/`target`/`error` are a derived summary of it (`utils/importSession.ts:summarizeRegistrations`, always written through `withRegistration` so the two cannot drift). A single status could only describe one write, so pressing Group A left the Group B button dead until A settled, and "A failed but B succeeded" had no representation at all. Summary precedence is **queued > failed > duplicate > registered**: a row with anything in flight stays `queued` (hence `isLocked`, so its text can't be edited mid-write), and once everything settles a failure outweighs a success because that is the row the user still has to deal with. Everything downstream — `isLocked`, `sessionCounts`, the load-time reconciliation, the backend's `registeredCount` — still reads the summary and needed no change. Consequences: the entry guard refuses only `skipped` rows and a destination **already queued for itself**, and `DestinationButton`'s `disabled`/`busy`/`failed`/`error` all come from that destination's own slot (`disabled={stateA?.status === "queued"}`, not the row's). The piggyback guard likewise matches per destination. **Creates are serialized per term** by `createChain` (a `useRef` map of `kind term` → the in-flight create): two presses on a row whose entity does not exist yet would each call smart-add for the same term, and the server's duplicate check can pass both and store the word twice — so the second press awaits the first, re-reads the row, and finds the learned id, which turns it into the cheap group-add path. Group adds are set-based and idempotent, so they are never chained. The claim is released from `settle`, and the enqueue calls are wrapped in `try/catch → fail` because a throw there would leave the chain claimed and every later press for that term waiting forever. A row loaded still `queued` has its pending destinations settled by `load`'s `check-terms` reconciliation, or its button would spin (and stay disabled) for good.
    - **Registration records the real outcome.** `useImportSession.registerItem` enqueues ONE item and records it. Status is never inferred from `succeededTerms` — that set is term-keyed (so two rows sharing a term are indistinguishable), success-only, and in-memory. Instead both queue hooks gained an optional `onSettled` in their create options (`WordCreateOptions`/`GrammarCreateOptions`), invoked from the existing `.then`/`.catch`; the catch settles only after the draft-rescue resolves so `rescuedAsDraft` is accurate. **`onSettled`'s success payload carries the created entity's ID** (`wordId`/`grammarId`) — `processItem` already held it and used to throw it away, forcing the ID to be rediscovered through a debounced `check-terms`. On load, EVERY library claim is reconciled, not just `queued` rows (`utils/importSession.ts:reconcileLibraryClaims`, pure and vitest-covered): word rows claiming presence (`existingWordId`, or status queued/registered/duplicate — tombstone ids included, since `registeredTerms` counts them) are re-verified by term via `checkTerms`, grammar rows by id via `POST /items/batch` (missing ids are omitted from its response). A claim the DB disproves — the word was deleted from the browse tab since the last visit — is reset to `pending` through the registrations record (success and dead-tab `queued` slots pruned, `failed` slots kept; tombstones only lose the id) so the row stops rendering "already in your library" and becomes registrable again; a confirmed claim keeps/refreshes its id (delete-then-recreate included) and a still-`queued` row settles as before. The two probes are independent and best-effort (`Promise.allSettled` — a failed probe leaves that domain untouched), and a changed reconciliation is flushed immediately, so the session doc — and the `registeredCount`/article-quiz pool derived from it — self-heals on open rather than on the next edit. Grammar rows with no id stay visibly unverified (no term-level check exists).
    - **Sibling propagation, and what is NOT propagated** (`useImportSession.applySettle`): an article repeats its vocabulary, so the entity ID a registration learns is knowledge about the TERM, not about that row. One `setItems` writes the outcome to the row and `existingWordId`/`existingGrammarId` to every live row sharing the trimmed term (word) or statement (grammar) — two `immediate` patches would each flush and cost a second PUT. Those siblings then render "already in your library" and their button takes the group-membership-only path. **Status is deliberately NOT propagated**: marking untouched rows `registered` would inflate the progress counter and `isLocked` them out of "Add to groups" after the destination changes. The lone exception is a row left `queued` by the **piggyback guard** — `registerItem` refuses to enqueue a second write for a term already in flight (the queue runs 4 at a time, so it would race, and at best return 409 with its group work skipped), and such a row has no write of its own to wait on, so it must inherit the leader's terminal status (including failure) or it spins forever.
    - **409/lost-response recovery.** Import creates opt into `reuseExisting` in the
      shared word queue. It checks term existence before creating and after a conflict
      or uncertain create response, then finishes group attachment before reporting
      success. Follow-up failures carry the recovered/created ID; registration states
      retain exact group IDs for Retry B. No rescue draft is minted for an import row,
      which already persists the user's input. A successful recovery leaves no stale
      duplicate error in queue results. Manual creates retain their explicit conflict
      behavior. The per-term create lock is acquired before asynchronous B-group
      resolution and released only after the learned ID is propagated.
    - **Group membership is one read, shared** (`hooks/useImportGroups.ts`): the review screen used to fetch `getGroups` three times — the destination rail, the membership hook, and `GroupBUnifiedSelect` via `loadGroupBGroups` — for identical documents, and `WordGroup` already carries `wordIds`, so the membership data was on screen twice and discarded once. `useImportGroups` holds both collections with a debounced `reload()` (`getWordGroups` is O(library size) and registrations arrive in bursts), passed to `ImportDestinationRail` as props and to `useImportLibraryStatus`. The rail seeds `autoSelectLatest` **once per language** via a ref, so a post-registration reload cannot silently move the user's chosen destination.
    - **`useImportLibraryStatus` inverts BOTH categories** into `entityId → {a: string[], b: string[]}` of group names, for words and grammar alike. Real group names distinguish "in the library" from "in the group this review is filling" — but `inLibrary` stays the fallback signal, because a term can be in the library and in no Group A group at all, and a word proven to exist by a 409 whose recovery failed has no ID to look names up by. `useImportSession.membershipOverlay` (`entityId → groupIds`, transient, cleared on session change) is **unioned** over the read to cover the gap between a write returning and the reload landing — it is not persisted on the items, since the server is the record and the reload answers the same question.
    - **Autosave**: debounced ~1.2s for free-text, flushed immediately for every status/destination change, on unmount and on `close()`. One PUT in flight at a time (`savingRef`/`pendingRef`), and only server-owned `updatedAt` and `contentRevision` are taken from the response — local edits stay authoritative so edits made mid-request are not reverted. `resolveGroupBTargets` CREATES missing groups, so its result is memoized per domain per `groupBNames` rather than called per add.
    - Words already in the DB are never re-created; their add button only extends group membership via `modifyGroupMembers`.
  - **Offline-tolerant quizzes** — word, grammar and combined variants (Group A, mixed A+B and article A/B) prefetch their question payloads and defer answer writes. Downloaded cards remain usable during a connection loss; a card whose payload has not arrived still waits for hydration. The expression **recall** quiz shares the WRITING half in full (`answerOutbox` + `quizLocal`) but deliberately skips `useQuizPrefetch`: that hook is hardwired to the word+grammar pair and chunks its requests because a word payload carries definitions, examples and hanja readings, whereas an `Expression` is four short strings — so `ExpressionRecallTaking` hydrates with one `items/batch` call and hand-rolls the `{loading, loaded, total, error, retry}` object `QuizSyncBadge` needs (its prop is structural). It still keeps the hook's two load-bearing properties: the id list is frozen at mount, and a `missing` id counts as *resolved*. Two independent halves:
    - **Reading** — `hooks/useQuizPrefetch.ts` caches payloads by item ID (`Map<wordId, QuizQuestion>` and `Map<grammarId, Grammar>`). Reordering the same IDs never invalidates their payloads. Taking components snapshot their hydration IDs at mount; a fresh mixed-session resume fetches the latest session, including newly admitted live B IDs, before mounting. The ID set can therefore change across resumes even though the selected A pool remains fixed. The hook itself detects ID-set changes, fetches uncached IDs and retains cached payloads. Requests follow the encounter order, with a small first chunk (24), then word chunks of 150 and grammar chunks of 100. Retrying continues from cached results. Render merges `{...cache.get(id), ...slimQuestion}` so the current answer state wins over cached data.
      **Each card is gated on its OWN payload**, not merely on `ready` (which only means the first chunk landed): otherwise card 25 of a 300-card session could reveal with zero definitions while both grade buttons stayed live, recording an answer for a blank card. The hook therefore also exposes **`missing`** — ids the server returned no document for (deleted mid-session) — which counts as *resolved*, or that card would block forever. Failures auto-resume on the `online` event and on a widening 5s→60s timer, not only via the badge's manual retry.
    - **Writing** — `utils/answerOutbox.ts` is a **module-level** (not component-state) serial FIFO queue, so navigating home mid-flush doesn't drop answers; `hooks/useAnswerOutbox.ts` is the React view plus the `beforeunload` guard. `handleGrade` is now synchronous: it applies the server's own session mutation locally through `utils/quizLocal.ts` (pure; mirrors grading, the score bump and the `correctMembership` drop) and advances immediately. It used to `await POST /answer`, and since the `try` had no `catch`, a network failure left the quiz **frozen on the current card**. Order in the queue is load-bearing — the server fills "the first question with this id and no answer yet", so an answer and its retry copy must arrive in sequence. Retries back off 1s→30s and flush on the `online` event; a non-retryable 4xx drops that one answer rather than wedging everything behind it. Mixed answers now carry `startedAt`/`operationId` and optional B removal so
      grading and membership changes commit together. `combinedRemoval` represents
      end-sitting removal without grading. The old `combinedMembership` kind remains
      a compatibility type but is no longer emitted by the quiz UI. **Exactly one component owns the retry timer**: `scheduleRetry` clears before arming, and `enqueueAnswer` only kicks a drain when no backoff is pending — otherwise every card graded while offline fires its own doomed request and arms another timer, orphaning the previous handle. Client and server question order therefore diverge while offline, which is harmless because every resume path re-draws the tail anyway.
    - **Learning data is not persisted client-side.** Per the repo convention (`SettingsModal.tsx:122`), localStorage holds display prefs only. A refresh regenerates the quiz (the resume endpoints reweight the unanswered tail) and, deliberately, discards unsynced answers — hence the `beforeunload` warning.
    - `api/client.ts` exports `ApiError` (carries `status`) and `isRetryableError`. `getCurrentSession`/`getCurrentCombinedSession`/`getCurrentGrammarSession` return `null` **only on 404** and rethrow everything else; they used to swallow every error, so an offline refresh was indistinguishable from "no session" and `Dashboard` bounced the user home. `QuizRecoveryState.tsx` is the retry screen that replaced that redirect, and `EmptyState` uses `Promise.allSettled` so one unreachable domain doesn't hide the other three resume buttons.
    - `nginx.conf.template` enables gzip for `/api/` — these hydration payloads are large repetitive JSON and there is no compression plugin on the Fastify side.
  - `Dashboard.tsx` — owns navigation, quiz setup and resume. Active combined routes
    are `/combined-quiz`, `/mixed-quiz`, `/import-quiz-a` and `/import-quiz-b`; the
    retired `/group-b-quiz` redirects to `/mixed-quiz`. Keep `CombinedQuizTaking`
    keyed by variant, since React must not reuse state across independent sessions.
    Mixed resume fetches again on entry instead of reusing a home-page session snapshot;
    the recovery effect also depends on `activeMixedQuiz` so returning from the setup
    prompt on the same route refetches correctly. Article quizzes derive their variant
    from the URL, share a category-keyed state record, and enter through the import
    screen without a filter modal. Home sections are driven by `settings/defaults.ts`.
  - `LanguageSelectPage.tsx` — the app's only **language-agnostic admin surface**: a System card that swaps the whole page for one of two views via `systemView: null | "metrics" | "models"`. Everything under `/:language` is scoped to one study language, which is why global config belongs here and not in `SettingsModal` (that one is per-user display prefs in `localStorage`).
  - `LLMModelsView.tsx` — the LLM model catalog and per-feature assignment screen, sibling to `MetricsView`. Two tabs: **Model Catalog** (free-text add, per-model Test showing OpenAI's verbatim error, and an on-demand "Load from OpenAI" list) and **Feature Assignments** (tier defaults plus one `<select>` per `LLM_FEATURES` row, each showing its resolved model and a `source` chip). **English-only on purpose**, matching `MetricsView` — these are technical feature names rendered beside raw `route` strings, and translating one admin screen while its sibling stays English would be the inconsistent choice. Only the System-card button label is translated (`viewLLMModels`). A standing banner explains the one coupling to `MetricsView`: a newly used model is auto-registered in `config/token_costs` at **zero** rates (`firestore.ts:ensureModelInCostConfig`), so its spend reads $0 until real rates are entered.
  - `ExpressionRecallQuizView.tsx` / `ExpressionRecallFilterModal.tsx` / `ExpressionRecallTaking.tsx` — the recall quiz. The View owns the resume (it refetches on mount), which is what makes the real sub-path worth having: a refresh on `/:language/expression-recall` lands back in the session. It distinguishes 404 (→ setup) from a transport failure (→ `QuizRecoveryState`) because `api/expression-recall-quiz.ts:getCurrentExpressionRecallSession` returns `null` **only on 404** — unlike the older `getCurrentExpressionSession`, which swallows every error and so cannot tell "no quiz" from "offline". Both entry buttons live inside `EmptyState.tsx`'s existing `isoCode !== "zh"` block (Expressions are already shown for en/ja/ko and hidden only for Chinese — the `showGrammar = isoCode !== "en"` gate that used to hide Group A/B was a different thing, and is gone). The existing writing quiz was relabelled by i18n **value** only (`startExpressionQuiz` → "Expression Writing Quiz"), identifier unchanged, the same trick used for "Group A".
  - `StudyQuizModal.tsx` — word, grammar and combined (Group A) tabs. Group A setup
    retains group selection and group/domain weights. Mixed setup opens separately
    with `groupCategory="AB"`. It retains A subgroup
    checklists, category A:B weights and each category's word:grammar controls, but
    shows B only as a compact all-current-items notice. The mid-session editor follows
    the same rule. There is no standalone Group B setup or home-page button. Legacy
    topics/levels fields remain in request types but setup emits empty arrays; legacy word categories are ignored.


## Source analysis revisions (2026-10-18)

See [source revisions](source-revisions.md) for the UI, API, storage and verification
contract. `import-revisions.ts` owns pure proposal/conversion/apply/undo rules;
`import-revision-store.ts` persists per-article history and handles independently
identified revision jobs through the existing OIDC worker and reconciler. Detailed
reading analyses can carry structured comprehension with verified source evidence.
Compact initial analysis omits that field.

Import session PUT now validates `contentRevision` and increments it on every save;
initial analysis appends increment it too. This version is separate from
`analysisRevision`. Old sessions start at version zero, without bulk migration.
The client waits for queued registration state to be saved before starting library
writes. Revision generation locks article edits; proposals and history live in
subcollections, with split payload documents rather than embedded session history.
Nonvisible revision candidates retain entity IDs and registration receipts for the
article quiz pool. Explicit word conversions override fixed-grammar suppression.
Managed reading analyses never create or rewrite registration candidates implicitly.
Chinese conversion fields use the shared tone input. Optional converted-word assistance
uses the mini-tier `import/word-assist` feature; converted words can be enriched again
from either reading mode. Replacement conversions synchronize the selected occurrence
and turn its fixed construction element into an ordinary-word slot (`x`), including
legacy display repair. Related changed patterns receive fresh unregistered candidates
while historical IDs/receipts remain intact; conversion undo also restores sentence reading data.

Deploy import prompt/schema changes with `./deploy.sh --prompts`. No additional
queue or scheduler setup is required. The import emulator suite also runs isolated
revision transaction/worker tests under `demo-import-revisions`.


## Personal iOS app (2026-10-22)

`frontend/ios/App/App.xcodeproj` / App scheme packages the shared React frontend with Capacitor 8.5.3 and SPM. Use `npm run ios:sync --prefix frontend` to build `dist-ios` and sync assets before opening Xcode. Web build still writes `dist`. Xcode Release rejects local-mode assets; ATS exceptions are Debug only. Native App and Keyboard plugins handle lifecycle and viewport resize. Signing/installation and Cloud Run deployment are distinct operations.

`backend/src/mobile-auth.ts` adds `/api/auth/mobile/start`, `/exchange`, `/logout`. It uses a public **iOS** OAuth client from `MOBILE_GOOGLE_CLIENT_ID`, independent of the existing Web client/secret/callback. Native PKCE/state and a ten-minute Firestore transaction bind the Google code exchange. Token signature and iOS audience are verified with google-auth-library; allowed emails still come from existing auth config. Random 30-day sessions are stored only by hash in `mobile_auth_sessions`; transaction IDs are hashed in `mobile_auth_transactions`. Invalid Authorization never falls back to a valid Cookie. A distributed per-minute limiter uses `mobile_auth_limits`; TTL cleanup and exact setup are in the [iOS guide](ios-personal-app.md).

`MOBILE_GOOGLE_CLIENT_ID=... ./deploy.sh` (or the PowerShell environment equivalent) updates only that public setting along with the normal deploy environment. Omission preserves the deployed setting. No `--auth` upload or learning-data migration is required. Mobile sign-in returns 503 until configured; existing Web authentication continues.

`ios:smoke` under backend is an explicit Node 24 / emulator-only fixture server with LLM mocks and synthetic data in `demo-vocab-ios-smoke`. AppUITests require matching local assets and refuse production assets before starting requests. See [verification record](ios-verification.md) for evidence and remaining owner operations.


## Screen reading and meaningful parts (2026-10-24)

See [screen reading](screen-reading-import.md) for the user workflow and device
verification boundary. `CaptureIntents.swift`, `CaptureInbox.swift` and
`NativeCapture.swift` receive images/text in the main app, protect a temporary inbox
and run Vision OCR locally. `CaptureWorkspace` lets the user select OCR passages and explicitly submit the
confirmed text to the existing import pipeline. No extension, shared credential container or
cloud image store is required.

`sourceOrigin` is optional, validated creation metadata on import sessions and their
summaries. It is retained across old-client saves and cannot be overwritten through
PUT. Capture creates send a UUID `ingestionId`; a transaction creates the source and
an `import_ingestion_receipts` document together. Same ID and request return the
same source (200 replay / 201 new); changed inputs return 409 and a deleted source
returns 410. The existing reconciler deletes up to 100 seven-day-expired receipts
per pass. No TTL configuration or bulk data migration is needed. The native inbox
refuses automatic retries after 24 hours; receipt deduplication is not permanent.

`import-explanation-config.ts` defines the runtime detailed schema for normal
sentence explanations and newly frozen revision jobs. Meaning units reconstruct
source text exactly, use server-calculated UTF-16 ranges, respect grapheme boundaries
and have 24-unit / 80KB limits. Legacy explanations and frozen schemas remain valid.
Initial compact analysis excludes comprehension. Detailed generation stays within
the existing 150KB sentence and 900KB session limits. Adding units to a detailed
explanation protects existing candidates and receipts; initial syntax enrichment
of compact readings retains its existing reconciliation behavior.

The React unit-to-word/construction projection uses verified occurrence ranges,
not spelling or stored unit-to-candidate IDs. Registration uses existing queues and
membership recovery. Deploy with `./deploy.sh`; runtime schema changes need no
prompt upload. Native changes require `ios:sync` and a separate Xcode install.


## Control Center reading intake (2026-10-25)

See [shortcut setup](shortcuts/README.md) for the two user-configured workflows.
Screen capture happens in the system shortcut before `ReadScreenImageIntent` opens
the app; the intent does not capture another app itself. Existing Image/Text
parameters remain required and retain their defaults. Optional AppEnum parameters
identify screenshot/shared images and shared/copied text using existing
`sourceOrigin.method` values. `OpenReadingInputIntent` opens a paste/help screen
without manufacturing an empty source. Link-only text is routed to the same screen;
URLs are never fetched for article text.

`CaptureInbox` persists separate `launch.json` requests and optional capture drafts
under the same protected, backup-excluded inbox. Both count toward the ten-input
limit and expire after 24 hours. Draft writes are serialized in the React workspace,
with a 300ms debounce and an unmount flush; a newly pasted passage creates one local
text capture. Frozen operation requests remain immutable and are restored before
retries. URL-only/empty/over-limit input cannot start analysis. Chinese OCR support
is checked before recognition, preserving traditional and simplified source text.

Text intake uses `ImportInputForm`, shared with ordinary external-source input,
including its editable passage, character count and destination rail. Capture-only
setup instructions and source settings are omitted for text; existing source metadata
is retained in the local draft and frozen request. Text results use the normal
`ImportReview` source rendering without `sourceView` or `openSentence` overrides.
Image intake retains its selection workspace and image-specific result rendering.

The confirmation workspace includes the shared destination rail and starts the
existing durable import directly. Navigation notices wait for pending answers,
registration queues, modal edits and source saves; other active screens require an
explicit leave confirmation. New inputs never replace the active passage. Native
changes still require a separate Xcode install, followed by shortcut configuration.
No backend schema/config upload or production migration is needed.


## Mathematics continuous study (2026-11-01)

Tests select chapters across multiple books. Server selection balances successful
presentations per book, then chapters/objectives within that book. Question IDs
remain session-global; objective/chapter counters include book identity to avoid
collisions. Each generation uses only its owning book's frozen publication.
Scope revisions and first-selection publication pins are immutable subcollections.
Changing scope preserves the current question and draft and clears obsolete pending
plans; grading resolves the question's original scope. Revealing solutions records
practice without a submitted answer, verdict or skipped count. The UI has one primary
Reveal answer/Next question action and a menu for optional grading and other controls.

Fixed creation and batch generation are removed. Access lazily migrates fixed tests
to child question documents, archives the old parent, retains answered/current
questions and discards unstarted future questions. Completed histories stay complete.
No bulk migration or textbook publication is part of deployment. See [current guide](math-category.md)
and [verification](math-continuous-verification-2026-11-01.md). The October descriptions
below record the earlier implementation and are superseded where noted here.

## Mathematics (2026-10-29)

The `/math/*` category provides a textbook library, chapter-scope tests, written
answers with LLM grading, pause/resume and historical review. New tests continue
one question at a time without a planned count; feedback remains visible until
Next question. A question can be skipped without grading; its draft is retained
as unsubmitted history and excluded from grading totals. Continuous questions/answers live in per-test subcollections with
paginated history and bounded parent documents; old fixed tests remain compatible.
Textbook Markdown
is published by a separate explicit-target sync command; deployment does not
publish textbooks. Firestore stores immutable chapter revisions and versioned
sessions with operation receipts. Three math LLM features share the existing
model settings, usage accounting and request budgets. UI is translated into
English/Japanese/Korean; problems and feedback follow textbook language.
See [the mathematics guide](math-category.md) for commands, APIs, size limits,
concurrency and failure behavior. The old runtime was removed on 2026-10-28;
earlier mathematics verification reports remain historical.


### Mathematics assessment proposal (2026-10-29)

[Textbook assessment](textbook-assessment.md) documents the implemented v2 contract.
`math:sync` publishes chapter text and curriculum as an immutable complete publication.
New tests freeze publication, catalog, prompt and difficulty versions plus model
selections. Server plans use shared objective evidence; G/V1/V2 verification precedes
presentation and rubric-item grading computes verdicts on the server. Legacy fixed
and continuous v1 sessions remain readable without invented objective mappings.
The repository textbook-curriculum skill and local prepare/validate commands support
source changes. Publishing and deployment remain separate operations.


## Safari selection intake (2026-10-29)

`extensions/safari` is an independent npm package; `frontend/vite.extension.config.ts`
bundles a separate extension entry that reuses ImportReview, import registration queues,
meaning-unit projection and session autosave. `api/transport.ts` supports an explicit
adapter; the extension uses background RPC and polling without replacing global fetch.
The Apple project has separate macOS/iOS hosts and a shared native Keychain handler;
the existing Capacitor app is unchanged. See [Safari extension](safari-extension.md)
for setup, exact validation results and the outstanding Safari runtime/device gates.

`extension-auth.ts` and `routes/extension-auth.ts` implement cookie-approved S256
connections, transactional one-time exchange, hashed 30-day extension sessions and
owner revocation. `ext_` Bearer credentials remain distinct from mobile tokens.
`extension-routes.json` is the shared method/path capability table; background also
validates message payloads and binds embedded panels to a source tab/frame through
a separately delivered secret. No wildcard CORS or cookie policy changes were made.
`sourceOrigin.method = safari-selection` reuses the existing immutable creation
metadata and ingestion receipts. New connection creation performs bounded expired
metadata cleanup; read-time expiry remains authoritative. No config upload or data
migration is required. Signing/installation and Safari runtime verification remain
separate from Web/backend deployment.

## Automatic image reading (2026-10-29)

All image entrances (screenshot shortcut, shared image, picker) combine every OCR
block in native reading order and start the existing durable analysis without
confirmation. New inputs default to Japanese explanations, unknown source and no
destination groups. Saved draft settings remain intact. Empty, link-only and
8,000 UTF-16-unit-exceeding OCR stops for manual selection/correction; no silent
truncation or main-article inference is performed. Text entrances remain manual.

The protected native draft includes optional `automaticAnalysisStarted`, saved
before submission to prevent repeated automatic attempts on reload. Existing
operation requests and ingestion receipts still own retry identity. A saved
session can reopen through the existing resume path; failed or interrupted
creation requires an explicit retry using the same frozen request. The optional
`sourceOrigin.analysisMode: 'automatic-ocr'` requires `textConfirmed: false` and
an image method. Old `textConfirmed: true` metadata without that mode remains
valid. Backend accepts this extension before the new iPhone app is installed;
no bulk migration or config upload is required. Active-work navigation protection
is unchanged. Cloud deployment does not install the native app or configure the
system shortcut; Control Center timing requires separate physical-device checks.

## Image passage selection (2026-10-30)

Image OCR now stops at a passage selector. New images have no selected blocks;
image buttons toggle multiple IDs and synchronize with list checkboxes. Per-line
rectangles share the image zoom transform and highlight selected passages. A fixed
safe-area-aware action bar shows selection count and explicit submission. Only
selected, optionally corrected text is sent with `textConfirmed: true`. Destination
and source settings are collapsed. Selection changes require confirmation before
replacing edited text. Saved drafts/frozen operations remain readable, but image
loads never auto-submit or auto-resume. Legacy automatic-ocr metadata and the native
optional automaticAnalysisStarted field remain compatible; no backend migration is
needed. Existing shortcut capture/Hide Control Center configuration is unchanged.


## Common textbook source layout (2026-11-01)

All subjects use lowercase `textbook/<book>/md/` containing only positively numbered
chapter Markdown files, with unique numbers and no nested directories. `.DS_Store`
is ignored. `curriculum/` is a sibling directory. Shared layout inspection in
`backend/src/textbook-layout.ts` powers both read-only `textbook:prepare` discovery
and strict validation before publication. New local textbooks with an `md/` are
reported even before manifest registration; original-only folders are ignored.
Unregistered books/chapters, missing files and non-chapter contents block publication.
See [the assessment guide](textbook-assessment.md) for the agent authoring workflow.


## LLM curriculum reference (2026-11-01)

`curriculum/README.md` is now an authored English assessment reference containing
assumed knowledge and scoped exercise examples. `textbook:validate --write` freezes
its exact text into optional catalog `guidance`; this field changes the catalog hash
and is published as immutable curriculum metadata. All v2 LLM stages receive the
frozen reference, including grading. Legacy catalogs without guidance remain valid.
Linear Algebra permits standard first/second-year university Calculus and Differential
Equations as background. See [the assessment guide](textbook-assessment.md).

Ordinary Differential Equations is registered separately under Engineering Mathematics
with six English chapters and 31 objectives. Its frozen guidance assumes first-year university
calculus and favors physical models and substantive mathematical tasks within each objective.
Source-specific boundaries prevent omitted physics, PDE theory or advanced analysis from
becoming implicit prerequisites. Publication uses `math:sync`, separately from deployment.

## Word simplification (2026-11-02)

All languages use `WordMeaning` (`text`, optional `pinyins`) for word definitions.
`Meaning` retains `partOfSpeech` for grammar descriptions. Sentence/translation
linguistic analysis retains its own part-of-speech fields. `word-format.ts` strips
retired word fields on reads and writes, including drafts and legacy session payloads.
Word category filters and all review-flag controls, counts, answer side effects and
`/api/flagged` routes are removed. Legacy category/flag request fields are ignored.
Word search preview retains the shared `pos` wire field as an empty array; grammar
previews retain their categories. Quiz sitting reviews and Group A/B are unchanged.

Publish only changed vocabulary configuration using
`cd backend && npx tsx scripts/migrate-db-config-to-firestore.ts --vocabulary-only`,
then roll services with `./deploy.sh` from the repository root. See
[word data cleanup](word-data-cleanup.md) for separate dry-run/apply commands, backup
encoding, the collection allowlist and concurrency protection.

## Chinese registration request contract

[Chinese registration API](api/chinese-registration.md) defines the current external-client
request profiles for word and grammar smart-add, with versioned JSON Schemas under
`docs/api/`. It documents the Japanese/Korean grammar description completion, separate
group membership calls, existing extension-token capabilities and duplicate/retry
behavior. These are documentation artifacts; they do not install runtime validation
or a new endpoint. Update the document and schemas together when these APIs change.

## Korean grammar descriptions (2026-11-02)

Grammar smart-add accepts Korean-only or Japanese-only anchors, preserves all
nonempty user-authored language entries verbatim and fills missing `ja`/`ko` from
the same-index generated description. `grammar-descriptions.ts` enforces both
required languages before storage; incomplete model output returns 502 without
creating an item or resolving its examples. Description order, part of speech and
pinyin metadata are preserved. Manual create/edit and drafts retain language maps
as supplied. Existing records are not bulk translated; grammar display-language
preferences continue to control which stored descriptions appear.

The prompt/schema live in `backend/DB/grammer/config/`. Upload only that configuration
from `backend` with `npx tsx scripts/migrate-db-config-to-firestore.ts --grammar-only`,
then deploy services with `./deploy.sh` from the root. The external request schemas
and examples under `docs/api/` now accept either `ko` or `ja` as an anchor.

Emulator regression: from `backend`, run
`FIRESTORE_EMULATOR_HOST=127.0.0.1:8188 node --experimental-test-module-mocks --import tsx --test scripts/tests/emulator/grammar-descriptions.test.ts`
against an isolated emulator. It covers Korean/Japanese anchors, byte-for-byte
preservation, stored/read language maps, manual edits, draft promotion and rejection
of incomplete generation before writes. Browser coverage is in
`frontend/tests/browser/grammar-korean.pw.ts` for grammar and mixed quizzes.

## Word registration from example sentences

Smart add uses supplied examples to infer contextual senses and readings, even
when no definitions are supplied. It asks the LLM for the input sentence index
and generated definition index for each example. The server checks the original
sentences and assignments before writing, then stores shared example document
IDs on the corresponding definitions (`definitions[].exampleIds`). An example
whose usage is unclear stays in the word's examples without a sense link.
Automatic registration with supplied sentences also generates other common
senses and an example for each sense the input does not illustrate. The server
requires at least one assigned sentence for each saved sense in this flow.
Existing records can omit these links. The server augments the configured
response schema at runtime, so deploying the application activates the flow.

The English vocabulary creator submits a flat `exampleSentences` array by
default. Without a supplied definition, the server derives English, Korean and
Japanese meanings from those sentences. It validates that each input sentence
belongs to exactly one sense or the unassigned list. For every sense with no
input sentence, it requires a generated example. It stores the original
wording and generated examples in the existing paired-sense format. Clients
that send explicit `senses` retain manual pairing.

The English form uses `useEnglishCreateQueue` to run up to four creates in
parallel. The queue survives route changes, refreshes the library list after a
successful create, and retains failed payloads for correction or retry. An
unchanged retry reuses the original operation ID.

## Word registration A/B targets (2026-11-02)

`POST /api/vocab/:language/smart-add` accepts optional `groupIds` and `groupBIds`
(each at most 100 IDs). `groupIds` permits one explicit A group plus B groups for
compatibility with existing clients; `groupBIds` permits B word groups only.
`word-registration-groups.ts` resolves missing A to the most recently created A
group (`createdAt` descending, then ID descending), regardless of priority/display
order. Empty lists and B-only requests also use that A default. No A group,
multiple A targets, missing/cross-language IDs or A IDs in `groupBIds` return 400.
No default group is silently created. Existing words are not moved by create/409.

The route validates targets before generation and `addWord` re-resolves them in
a Firestore transaction before saving the word, its index, selected group arrays
and A/B addition timestamps. A target deleted during generation fails without
a partial word/index/group commit. Concurrent duplicate creates serialize on
the term index; one succeeds and the other returns 409. Shared example resolution
remains the existing separate process. Non-registration storage callers retain
their previous behavior. Existing records are not bulk reassigned.

The frontend forwards group targets instead of stripping them. Its queue keeps
idempotent membership adds for recovery of existing words and older servers;
these do not reset same-group addition clocks. Safari's request policy also
allows and validates the two group fields. Explicit UI A selection is respected;
the UI's priority-based preselection remains distinct from the API's omitted-A
default. Grammar registration still assigns groups in a separate call.

Emulator regression: from `backend`, run
`FIRESTORE_EMULATOR_HOST=127.0.0.1:8188 node --experimental-test-module-mocks --import tsx --test scripts/tests/emulator/word-registration-groups.test.ts`.
See [the external contract](api/chinese-registration.md) for request examples.

## Claude vocabulary MCP integration

Claude chat and Claude Code use the same OAuth issuer, MCP endpoint and durable
operations as ChatGPT. The issuer identifies the client by its validated redirect
URI. Claude connections exclude Chinese grammar scopes and tools. See the
[setup and verification guide](claude-vocabulary.md) for the approved callbacks,
refresh behavior and client acceptance procedure.

Both clients discover five shared vocabulary tools with explicit `en` or
`zh` selection. The adapter resolves each invocation to the existing validated
action before checking the selected scopes and dispatching. Operation hashes,
persisted names and cursor contexts use that canonical action. See the
[shared contract and catalog](chatgpt-integration.md#shared-vocabulary-tools).

## ChatGPT MCP integration (2026-11-02)

Bulk-request fix (2026-11-03): membership-only transactions bypass content/example
rewrites and example-count limits. As of 2026-11-06, MCP transport and authenticated
tool calls have no per-minute request limits or active-mutation cap. The durable
worker queue still controls processing concurrency; OAuth and connection-management
request limits remain enabled. Existing counters require no migration. Error codes
are included in text as well as structured MCP results. Dispatch failure after durable
acceptance returns the saved operation receipt; the outbox remains recoverable.

MCP `create_word` reuses an exact existing Chinese term and moves its A home to
the requested group, defaulting to the newest A group. It adds requested B
memberships while preserving existing B memberships, content, examples and
progress. Existing terms skip enrichment; commit resolves the term again through
the shared index with a query fallback and repairs a stale/missing index.
Concurrent registrations converge on one item. The operation receipt exposes
`reusedExisting` and `groupAIds`; REST duplicate handling is unchanged.

[ChatGPT integration](chatgpt-integration.md) documents the Streamable HTTP endpoint,
built-in OAuth issuer approved with existing Google login, exact Chinese CRUD
scopes and durable integration operations. Core writes and receipts share a
Firestore transaction. A dedicated Cloud Tasks queue, OIDC worker and recovery
scheduler execute accepted operations. External mutations preserve shared examples
and retain detached examples with an explicit warning. Word and grammar LLM
preparation are shared with the existing routes; word rename/index updates now
commit in one transaction. Existing extension/mobile capabilities are unchanged.
The infrastructure setup and account-level ChatGPT verification are separate from
code deployment. No textbook publication or bulk learning-data migration is needed.

The original imported Vocab Trainer private package is Desktop Only; a remote
HTTPS URL does not make that registration web/mobile compatible. The integration
guide distinguishes imported packages from remote app registration and records
pending native-mobile acceptance. On 2026-11-03 the web Add custom MCP server menu became available; the personal
connection now takes priority over portal registration. OAuth consent pages use
Referrer-Policy same-origin for Safari form provenance; exact Origin, cookie and
CSRF validation remain enforced. No separate proxy or public publication is needed.


## Chinese import reading repair (2026-11-02)

Initial occurrence normalization rejects overlapping spans while preserving valid
partial analysis. The model is instructed to count substring ordinals inside
compounds too. Gap rows carry exact source ranges; legacy gap `order` values are
resolved as offsets rather than broadcasting the row across all matching words.
Chinese review diagnostics flag missing pinyin and overlapping positions in both
reader modes. Existing word-assist revisions and candidate-conversions also support
ordinary word/gap repairs, preserving IDs, registrations and library data while
synchronizing the matching reading occurrence. Generation remains explicit and
suggestions require confirmation before save. See [source revisions](source-revisions.md#chinese-word-reading-repair-2026-11-02).


## Quiz buttons and required Korean meanings (2026-11-13)

The Chinese study home labels the mixed quiz **Quiz · Groups A+B** and shows
in-progress vocabulary and grammar drills alongside it. The standalone Group A
home controls are gated by `frontend/src/utils/quizAvailability.ts`. Imports
offers both article quiz entry points, with counts for the article library pool
and its Group B subset. The standalone Group B quiz route remains retired.

Every new registered word sense requires nonempty `text.ko`, including Korean
vocabulary. Smart-add preserves supplied Korean text, generates missing Korean
meanings, and rejects incomplete generation before example/item writes. The
legacy grammar-quiz batch word registration validates the full generated batch
before writes. Manual grammar creation now completes missing Korean descriptions;
smart-add and ChatGPT MCP share the same completion services. Display-language
preferences do not control generation. Existing records are not bulk translated;
MCP exact-term reuse still preserves existing content and only adjusts membership.
No prompt/config upload or data migration is required.

## LEET practice generator

The `/leet` study subject selects LEET patterns from QuestionProfiles v3.0
automatically. The full source catalog and both renderings still support saved
practice. Operational prompts derive from ExamWriter and DesignGuide edition 3. The
[asset manifest](../backend/src/leet/assets/README.md) records provenance and
hashes. Only a single RC set or LR item is enabled. An explicit API request can
also resolve one RC item with its full source. Timed forms and human calibration
are outside the initial rollout. New requests use LEET format and accept Easy,
Medium or Hard difficulty, with Medium as the default.

| API under `/api/leet` | Purpose |
| --- | --- |
| `GET /options` and `POST /resolve` | Options and a cost-free preview with a version, format, adaptation, difficulty and unit size |
| `POST /jobs` | Idempotent acceptance with `assignment`, preview `version` and UUID `operationId` |
| `GET /jobs/:id` and `POST /jobs/:id/cancel` | Poll or cancel the durable job |
| `GET /jobs/:id/draft` | Read the latest saved question draft or stimulus for a failed or withheld job |
| `GET /sessions?limit=&cursor=` and `GET /sessions/:id` | List generation history and its latest approved question, or resume an approved attempt |
| `DELETE /sessions/:id` | Remove a saved quiz and its answers from practice history and the question library |
| `GET /library?limit=&cursor=` | List each approved unit with links to its individual questions |
| `PUT /sessions/:id/answers/:itemId` | Save choice `index` 1–5 or null with `revision` and a UUID `operationId` |
| `GET /sessions/:id/explanations/:itemId` | Reveal one approved question's answer and explanation without changing the saved attempt |
| `POST /sessions/:id/submit` and `GET /sessions/:id/review` | Whole-attempt submission and review for older bundled clients |

Web Cookie, native Bearer, Google email allowlist, and extension scope follow
the app's shared dataset rules. The internal worker accepts only the exact OIDC
POST routes `/internal/leet/run` and `/internal/leet/reconcile`. A single-unit job
freezes the source profile positions, seed, model IDs, and catalog, prompt,
contract, rendering and policy versions. The practice screen reveals a single
verified answer on demand and can open explanations for older student-copy
sessions. It saves answer selections independently of revealing explanations.
Checkpoint commits are fenced by a lease
and dispatch sequence. A Scheduler tick redrives due work with a fresh task
name. A missing version safely ends the job.

Standard writes one complete unit and validates its structure, references,
choice and component mappings, and required finite models before freezing the
printed copy. The solver receives one printed question per call. Publication
requires one defensible answer per item and agreement with the writer's key.
The sealed keys use the solver's verified citations and explanations. The
student copy, sealed keys, initial attempt, and ready status commit together.

Each checkpoint makes at most one model call. The worker persists one shared
rewrite and two item rewrites per unit. An item repair can replace only its
assigned item and key. Its siblings keep approval only while their printed
input, writer key, and review configuration stay identical. Shared repairs
invalidate all approvals. Style advisories are recorded without consuming
a repair. Malformed and truncated responses record the role and stage and
stop with a format failure. Transient worker failures use the existing retry
limit. Published sessions keep their existing format and review routes.

Drafts and rejections live in `leet_generation`, progress in `leet_workflows`,
reviews in `leet_evaluations`, spend reservations in `leet_usage`, and sealed
answer keys in `leet_keys`. Only the approved study copy appears in
`leet_sessions`. `leet_attempts` and `leet_operations` store answer revisions and
idempotency receipts. The infrastructure script configures a seven-day TTL on
the four internal audit collections. Published history, current job summaries,
attempts, keys, and receipts have no TTL. Access to internal audit records
follows the backend Firestore IAM boundary. The application does not expose a
private-record route. The durable `leet_drafts` record holds displayable
generated material for the job page. Failed and withheld jobs show the latest
saved question draft or, if writing stopped earlier, the saved stimulus.
Verified explanations are available through approved sessions.
Earlier jobs can recover draft material from surviving checkpoints.

### Logical Reasoning design pilot

`LEET_LR_DESIGN_ENABLED=true` selects the Phase 1 workflow for new LEET LR
jobs when ordinary starts are enabled. Leave it unset for baseline generation.
The worker supports both pinned versions, so switching the flag invalidates
stale LR previews and existing accepted jobs can finish. RC, saved LSAT
practice, and older clients use the same routes and public payloads.

Each of the 80 current LR positions has a private, versioned mapping keyed by
template ID and source question number. The guide identifies selected mechanisms.
Other mappings are editorial choices based on the catalog task. The application
retains the catalog's supported presentations. Automatic selection respects
the skill filter and rotates compatible operations within the 12-job history.
Jobs freeze one operation card, its contrast, proof obligation and difficulty
target. Easy, Medium and Hard target foundation, standard and advanced.
They describe reasoning structure. Learner difficulty has yet to be measured.

For affirmative triples, the writer supplies statements and component judgments.
TypeScript derives the exact-set choices and key from an ordered compatible menu.
The blind solver receives the same printed problem as the learner. A malformed or
unresolved candidate follows the existing failure or bounded repair path. A private
contrast record stays in the expiring workflow audit. Direct positives and
negatives, completions, and diagrams use their existing answer layouts.
The rollout uses an independently pinned writer result schema for triple and
non-triple jobs and keeps both output ceilings and the 170,000-byte input cap.

The [baseline manifest](../backend/scripts/fixtures/leet/phase-1-baseline.json)
freezes the 60 Korean pairs, baseline Git commit, active pins, test results,
scripted model IDs, and production model configuration keys. It can be
reproduced from that commit in a separate checkout. For an offline candidate
smoke test add `LEET_LR_DESIGN_ENABLED=true` to the scripted local backend
command below. No live comparison or human review has been performed.

### Logical Reasoning verification and matched pilot

Enable `LEET_LR_VERIFIER_ENABLED=true` alongside `LEET_LR_DESIGN_ENABLED=true`
in a scripted local environment to exercise Phase 2. Phase 2 has a separate
preview and job pin. Baseline and Phase 1 jobs keep their original prompts,
schemas and worker support. Keep both candidate flags off in production until
the paid comparison and independent review are complete.

Logical, truth and numerical constraint assignments require a formal proof.
Quantity, scientific-model and procedure operations also require finite
verification with live arithmetic or cited events. The verifier enumerates
bounded permutations and discrete worlds, keeps the original rules across
hypotheticals, and replaces only named facts. Each claim specifies its own
quantifier, antecedent and evidence. Nonempty base and branch sets are
required. Arithmetic uses exact rational values, unit conversion and explicit
rounding, with budgets for worlds, branch work, evaluation time and expression
depth. Use a finite domain for numerical claims that would otherwise require an
interval proof. A disagreement triggers a bounded rewrite. Viewpoint and
evidence records check the stated commitments and predictions. Rule and
argument records document the decisive facts for the prose review. Graph
verification checks grouped dependencies within the existing response layout.

The solver sees only the printed copy and still needs to agree on the unique
answer and each component or positive verdict. Explanations use its visible
evidence and decisive reasons. Exact-set choices explain omitted and added
labels, while component explanations appear once. Proof methods, live model
counts, witnesses and author diagnostics stay in the expiring private audit.

Run the matched harness separately from learner jobs and Firestore:

```bash
npm run leet:pilot --prefix backend
npm run leet:pilot --prefix backend -- --dry-run --input-rate INPUT_USD_PER_MILLION --output-rate OUTPUT_USD_PER_MILLION
```

The default uses scripted providers and an isolated temporary directory. Each
arm runs all 60 frozen Korean starts in a deterministic randomized order.
A separate adapted English start verifies the language path. The dry run
estimates a conservative ceiling at the supplied input and output rates,
including all allowed repairs and transport retries. A clean run needs 240
Korean calls plus two for the English smoke test.

A separately authorized paid comparison requires `--live --cap-usd AMOUNT`,
the two rate flags, `--engineer-model ID --solver-model ID`,
`--out-dir /path/outside/the/checkout`, and an `OPENAI_API_KEY` in the
environment. The same model IDs and checkpoint budgets apply to both arms.
Reserve spend before each request and stop at the cap. Missing usage
receipts retain their reservation and mark cost estimates incomplete. Use
the same options and output directory to resume. Starts already recorded as
interrupted stay in the denominator. After an abrupt hard kill, remove a
stale `run.lock` only after confirming its recorded process has exited.

Share only `blind-review.json` with two Korean-proficient reviewers in the first
round. Have them record a key, any alternative reading, the decisive fact
and an attractive error independently. Use `review-key.json` only in the
second round to reveal the intended operation and score each item. Keep the
two individual records and adjudication in one file with `independent`
(two objects with `reviewer` and `ratings`) and `adjudicated` (rating rows).
Each row has `id`, `key` (1–5 or null), `alternative` (empty if none),
`decisiveFact`, `attractiveError`, and integer scores 0–2 for `alignment`,
`distractors`, `korean` and `evidence`. Import with
`npm run leet:pilot --prefix backend -- --out-dir /path/to/run --review-file /path/to/ratings.json`.
The summary reports the two yields, paired wins, ties and losses, repair
and approval rates, costs, and confidence intervals. A passing scripted
mechanics run supplies no human quality or difficulty evidence.

### Six-year LR audit and exceptional responses

Run `npm run leet:audit --prefix backend` for the audit crosswalk, year-by-year
eligibility, and a 4,096-case seeded distribution check. The pinned overlay
comes from the supplied guide's §12. It covers all 240 positions and matches
the presentations of the 80 existing 2025–2026 positions, counting completion
under direct for the audit. The 160 remaining positions are audit-only until
their source papers support complete reviewed annotations. Keep observed stem
and format codes separate from operational assignments. Original practice
recipes carry their own provenance.

`LEET_LR_EXCEPTIONAL_ENABLED=true` permits original four-statement, ranking,
paired-completion and grouped graph exercises for compatible single-item skills
when both LR design and verifier flags are on. It also enables occasional
four-statement, ranking and paired-completion substitutions in new timed
mocks. Leave it off until the affected exercises have passed independent
review. Grouped options and paired substitutions render as complete text
through the existing numbered-choice contract. Ordinary completion still
uses one `[BLANK]`. Paired completion uses one `[BLANK_A]` and one
`[BLANK_B]`. Four-statement questions rewrite an empty qualifying set.
Ranking derives distinct orders from exact quantities. Graph checking keeps
premise groups intact and pauses on invalid or equivalent alternatives.

### Timed Korean LR mock

`LEET_MOCK_ENABLED=true` gates new mock generation separately from ordinary
practice. Production starts also require the existing LEET worker settings and
an explicit `LEET_MOCK_USD_LIMIT` up to 250 USD. Leave the gate off pending
paid throughput, independent editorial review and learner evidence. Timed
English starts are unsupported. Public mock routes are under `/api/leet/mocks`.

The preview binds an ordered 40-slot plan, policy, writer and solver versions,
and cost limits. The coordinator uses the authenticated LEET worker and allows
one active mock globally with one child checkpoint in flight. A clean form
requires at least 80 calls. The separate mock budget limits an in-progress
form to 240 calls, four hours and five reserve substitutions. The preview
requires enough budget for the estimated clean workload. Each actual call
reserves cost before dispatch, including calls whose usage receipt may be lost.
A sealed key and printed copy must agree with the accepted slot revision and
hashes before one transaction publishes the form. A detected cross-item clue
or highly similar case triggers a reserve. Unresolved conflicts withhold the
form for editorial review.

The authenticated owner is the hash of the normalized account email. Mock
roots and the per-owner listing index live separately from ordinary practice.
The root points to immutable slot copies and sealed keys in separate
subcollections. Active work, receipts and checkpoint diagnostics use the
existing seven-day collection-group TTL policy. Scheduled recovery also
discards unused copies and keys for abandoned forms after seven days.
Published copies and keys persist until deletion. Deletion revokes access
transactionally, then recursively removes private records and receipts.
A minimal owner-bound tombstone fences late workers and stale operation IDs.

Starting creates one server deadline 125 minutes later. Writes have a
revision and an operation ID. The answer outbox sends edits and flags in
order. Submission, expiry reads and scheduled recovery lock the attempt and
score its last acknowledged answers exactly once. Review is available only
after locking. Release gates can be turned off while existing forms and
accepted work remain accessible.

For an emulator run, set `LEET_MOCK_ENABLED=true` and
`LEET_SCRIPTED_EMULATOR=true` on the local API. Start the scripted worker as
described below, or run `test:leet:emulator` for a complete 40-slot run and
tests for expiry, deletion, lease fencing and budget exhaustion.

### Learner calibration

Use a separate opt-in study with fresh Korean readers, a predetermined sample
size and counterbalanced forms. Share the consent and retention terms before
enrollment. Add `?pilot=1` to an assigned mock link to offer in-tab tracking.
Participants can export pseudonymous timings after locking. The export
contains first and final choices, omissions, elapsed timestamps, visible time,
interruptions, edits, position and language. Keep the tab open during the study
so timing survives navigation inside the mock. Reloads lose the in-memory
timing record. Collect component diagnostics in a separate untimed exercise.

Keep the individual exports in private storage outside the checkout. Limit
access to the study team, delete individual exports after 30 days or sooner
on withdrawal, and retain only aggregate results thereafter. Combine the
consented exports and run `npm run leet:calibration --prefix backend -- /private/path/data.json`.
The report groups by language, item version and position and gives sample size,
proportion correct, visible times, omissions, choice frequencies and diagnostic
errors. It reports item–rest correlation only for at least 30 comparable
complete forms. Analyze timing separately for adapted English. Labels remain
provisional until independent learner results meet agreed reliability criteria.
No learner collection or calibration has been performed.

### Generation cost and question library

Each generation saves its estimated USD cost from reported model usage. It
counts uncached input, cached input and output at the model's per-token rates,
including the generator, checks, and any retries. Reasoning tokens are already
included in output totals. Rates are captured at acceptance from the configured
LLM Metrics rates when available. GPT-6.3 Astra and GPT-6.2 Sol fall back to the
[standard OpenAI API rates](https://developers.openai.com/api/docs/pricing).
The estimate covers the entire generation unit. An RC set shares source and
verification work across its questions.

Usage acknowledgments update receipts and the durable job total in one
transaction. Unknown usage or missing rates produce a partial or unavailable
estimate. The spending reservation remains a separate ceiling. Older jobs are
priced from any surviving receipts, using the full input rate when those receipts
lack cache information. The application retains the estimate once recorded even
after the detailed audit records expire.

The question library pages through immutable copies from `leet_sessions`. It
lists each approved question by stable item ID and opens it inside the original
attempt, with the shared reading and saved answers. The latest shortcut opens
the first question of the newest approved unit.

### Emulator

```bash
docker compose up -d firestore
FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 npm run test:leet:emulator --prefix backend
npm run test:leet --prefix backend
npm run test:browser --prefix frontend -- leet.pw.ts
```

For a manual scripted run, start the normal local API with
`LEET_SCRIPTED_EMULATOR=true npm run dev:local --prefix backend` and start
`FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 npm run dev:leet-worker --prefix backend`
in another terminal. Select English, Logical Reasoning, and Dialogue in the
setup form to exercise the scripted fixture.
The worker refuses to connect without an emulator host. No paid calls are made.

### Cloud Run rollout and recovery

Deploy the backend and web bundle with the existing `./deploy.sh` workflow.
Both deploy scripts validate configured LEET worker prerequisites. Provision the
queue, dedicated OIDC identity, Scheduler and Firestore TTL policies after the
backend is deployed.

```bash
node backend/scripts/check-leet-jobs.mjs vocab-trainer-490014 asia-northeast1 --provision
node backend/scripts/check-leet-jobs.mjs vocab-trainer-490014 asia-northeast1
```

The worker needs one concurrent Cloud Tasks dispatch, a 150-second task deadline,
a 140-second worker request budget and at most 110 seconds per model call.
The active job limit is four. Each job has up to 90 minutes and 200 reserved
calls. A task may retry a failed checkpoint twice. Model reservations are
charged against the job cap before a paid call, including uncertain usage
after a crash. The input reservation uses UTF-8 bytes plus schema and message
overhead and the output reservation uses the role's token ceiling.

Set explicit API model IDs for `leet-engineer` (writer) and `leet-solver`
(blind solver) in LLM Models. The earlier feature mappings remain available
for rollback and historical usage. Choose models that support strict schema
output. Each job freezes the configured model IDs. Call reservations include
output ceilings of 12,288 completion tokens for the writer and 4,096 for the
solver, within the existing 110-second model timeout. Configure
`LEET_INPUT_USD_PER_MILLION` and `LEET_OUTPUT_USD_PER_MILLION` at or above the
highest cost of the chosen models, and `LEET_JOB_USD_LIMIT` (up to 25 USD).
Disable new starts and drain active jobs before changing the pinned workflow.
Use `check-leet-jobs.mjs PROJECT REGION --validate-disabled` to check worker
readiness, pricing and model mappings while starts are disabled. Run a
bounded, separately authorized pilot
before making paid generation generally available. `LEET_GENERATION_ENABLED=true`
opens paid starts, while `LEET_VISIBLE=true` shows the subject card. The separate
flags let the backend ship first and preserve access to saved history on rollback.
Disable starts when reverting the feature and cancel pending jobs if they should
stop. Turning off new starts leaves the worker available to drain previously accepted
jobs within their original deadlines and budget.
