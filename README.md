# Vocab Trainer

A vocabulary testing tool that helps users memorize vocabularies and view example sentences.

## Documentation

- [AGENTS.md](AGENTS.md): shared instructions for coding agents.
- [CLAUDE.md](CLAUDE.md): Claude Code entry point to the shared instructions.
- [Chinese registration API](docs/api/chinese-registration.md): request fields and JSON Schemas for AI/external word and grammar registration.
- [ChatGPT integration](docs/chatgpt-integration.md): MCP connection using existing Google login, Chinese CRUD, durable jobs and verification.
- [ChatGPT integration progress](docs/chatgpt-integration-progress.md): implementation history, tested behavior and account-level verification boundary.
- [Claude vocabulary integration](docs/claude-vocabulary.md): Claude chat connector and Claude Code plugin setup for English and Chinese vocabulary.
- [Development reference](docs/development-reference.md): detailed architecture and operations.
- [Mathematics category](docs/math-category.md): textbook publishing and mathematics tests.
- [Mathematics assessment proposal](docs/math-assessment-design.md): historical difficulty proposal and anchors.
- [Textbook assessment](docs/textbook-assessment.md): curriculum v2, fixed publications, objective-based planning, English prompts and textbook authoring.
- [Live Group B quiz](docs/live-group-b-quiz.md): current A+B behavior and session migration.
- [Source revisions](docs/source-revisions.md): correction proposals, grammar-to-word conversion and reading assistance.
- [Cloud Run cost controls](docs/cloud-run-cost-controls.md): deployment settings and durable import infrastructure.
- [Source implementation record](docs/external-source-implementation-audit.md): dated implementation and verification evidence.
- [Recent documentation audit](docs/recent-updates-documentation-audit.md): coverage of the October 5–19 updates and corrected discrepancies.
- [iOS and meaning-unit implementation audit](docs/ios-meaning-units-implementation-audit.md): completed plans, implementation contracts and remaining acceptance checks.
- [iPhone screen reading](docs/screen-reading-import.md): screenshot/text intake, on-device OCR, meaningful parts and A/B registration.
- [Control Center shortcut setup](docs/shortcuts/README.md): automatic screenshot intake, shared/copied text, missing-input handling and device setup.
- [Personal iOS app](docs/ios-personal-app.md): Xcode project, Google login setup, free signing and updates.
- [iOS verification](docs/ios-verification.md): checks performed and device checks still pending.

## Mathematics

All subjects use `textbook/<book>/md/` with only numbered chapter Markdown files
(`<number>. <title>.md`). Put learning objectives in the sibling `curriculum/`. Its English `README.md`
defines assumed knowledge and exercise examples for the LLM; validation freezes it
into the catalog and textbook publication makes it available to new tests.
After adding a book, ask the agent to create its curriculum; the repository skill
handles manifest registration, stable IDs and validation. `npm run textbook:prepare --prefix backend` reports new books/chapters and missing or changed catalogs without
writing files. See [the authoring guide](docs/textbook-assessment.md).

Registered textbooks include Linear Algebra (nine chapters) and Ordinary Differential
Equations (six chapters, Engineering Mathematics). The latter assumes first-year university
calculus and emphasizes physical models and substantive mathematical problems; see its
[assessment reference](textbook/Ordinary%20Differential%20Equation/curriculum/README.md).

The **Mathematics** card opens a library where you can select chapters across
multiple textbooks. Books receive equal turns; each Next question generates one
fresh problem from its frozen publication and curriculum. Reveal answer shows the
solution without requiring input or assigning a grade. Optional written answers
and AI grading, history, scope changes, pause and finish are in the test menu.
Scope changes affect the next question while preserving the current problem.
Old fixed-count tests migrate on access, retaining answered/current questions and
completed histories. Questions and feedback follow their textbook language.
Tests, saved drafts, answers and source revisions live in Firestore.

Publish local MD changes separately from deployment:

```bash
FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 npm run math:sync --prefix backend -- --target=emulator --dry-run
FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 npm run math:sync --prefix backend -- --target=emulator
npm run math:sync --prefix backend -- --target=production --dry-run
npm run math:sync --prefix backend -- --target=production
```

See the [mathematics guide](docs/math-category.md) for manifests, limits, API,
verification and retry behavior. No PDF extraction or automatic textbook publication
runs during deployment.

## LEET practice

The LEET subject offers original, unofficial reading comprehension and logical
reasoning in English or Korean. Generate one reading set or reasoning problem,
leave while it is checked, then resume from Recent practice. Use **Delete quiz**
in that list to permanently remove a saved quiz and its answers. Choose **Show answer**
on any question to see the correct choice, explanation and cited evidence. You
can reveal answers before making a selection, and choosing an option saves it
for later. **All questions** opens
the saved question library, and **Latest question** opens the newest approved
unit. Generation progress, history, and saved practice show a USD estimate based
on reported model token usage, including verification and retries. If verification fails,
the generation page shows any saved question draft or stimulus with its status.
The question library contains approved practice.

New practice uses LEET format in both languages, with English labeled as
adapted. The server selects a pattern from past LEET exams automatically.
Advanced settings offer skill, topic, and Easy, Medium, or Hard difficulty.
Medium is the default. One writer prepares the full unit, then a blind solver
checks each question against the same copy shown in practice. Checking a clean
reasoning problem takes two model calls and a clean three-question reading set
takes four. When a check pinpoints a problem, the writer revises the affected
material. The Logical Reasoning design pilot adds a reasoning operation,
structural difficulty, and a server-derived answer menu for affirmative triples.
A separately gated verifier checks finite models and structured evidence before
the blind solve and gives learners clearer reasons for each judgment. Previously saved LSAT
practice remains in the library.
For emulator verification and gated Cloud Run setup, see the
[development reference](docs/development-reference.md#leet-practice-generator).

A separately gated Korean timed mock offers 40 LR questions in 125 minutes.
It saves answers and flags as you work, and releases the score and explanations
after submission or expiry. The timed mock is unofficial practice.

## Adding a word from examples

When adding a word, enter any example sentences in one list. The app uses the
sentences to infer distinct meanings, then shows each original example with its
meaning. It also adds other common meanings and writes an example for each
meaning the supplied sentences do not illustrate. Definitions are optional.
Examples with unclear usage are kept without a meaning assignment. English
vocabulary also offers manual entry by definition.

## Simplified word records

Words in every language use `definitions: { text: Record<string, string>, pinyins?: string[] }[]`.
Grammatical categories and review flags have been removed from word forms, lists,
quizzes, worksheets and storage. Legacy category/flag request fields are ignored.
Group A/B membership, grammar descriptions, linguistic sentence analysis and normal
quiz session reviews remain available. Old `/:language/flagged` links redirect to Browse.

See [word data cleanup](docs/word-data-cleanup.md) for the separate backed-up maintenance
command used to remove existing retired fields and flag records.

## Group A and Group B

Group A is the main word/grammar library, including items registered in Group B.
Group B adds contextual membership for material such as news, magazines and programs.
It does not duplicate the stored word/grammar item or determine whether it is mastered.

The **Group A+B quiz** includes every current Group B subgroup, with equal subgroup
weights. Group B selection and individual subgroup weights are not exposed; the
A:B ratio and each category's word:grammar ratio remain adjustable. The standalone
Group B quiz has been removed. The two article quizzes are separate and remain available.

On resume, an unfinished A+B session reconciles its pending questions with the latest
Group B membership, preserving answered history and retries. Its selected A pool stays
fixed; explicitly removing a B item retains it as A for this session even if its A
home was not selected. Removal + Wrong waits until the next sitting before
re-entering the weighted draw; removal + Correct ends its pending attempts. Progress shows remaining/total unique items with B included
in A. Existing cloud sessions migrate automatically on their first resume after deployment;
completed sessions stay historical. See [Live Group B](docs/live-group-b-quiz.md) for
removals, zero weights and migration details.

## Quiz sessions and review

A session (sitting) is the set of questions answered continuously until **End session**.
A Wrong answer never repeats in that sitting, including after a refresh or weight change.
Weight changes and resume reads wait for locally queued answers, and session-wide server
updates are transactional so a stale reorder cannot restore an answered item.
Ending early opens a review of the answers since the previous boundary. After reviewing,
**Return to Quiz** continues the same test in a new sitting; wrong items become eligible
once again alongside the unanswered questions. Answers and scores are retained.

If all questions are answered before End session, the test ends even if some answers
were Wrong. The completion screen offers **Review Session**; after that review, only
**Start New** is offered as the quiz action. Completed tests are never reopened by review.
This flow applies to word, grammar, combined/article and expression recall quizzes.
The expression writing quiz also stops repeating Wrong within its test.

Session reviews save their fixed answer range and current position in Firestore.
Each newly started review shuffles its questions and saves that order too; resuming
an unfinished review keeps its order and position. Older active reviews keep their existing order.
Each **Next** advances immediately, including while offline, and queues progress for
background saving in order. Reconnection retries automatically. Opening the test again,
including on another device, resumes at the last server-confirmed card. Review cards
continue to show their answers. Only finishing the review advances the sitting boundary
and releases retries. The completion screen remains usable offline; **Return to Quiz**
and **Start New** wait for the final save so retry admission and mixed ordering stay
consistent. A completed test remains completed. Conflicting updates from another
tab require reloading the saved review rather than overwriting it. Pending review writes
use the same queue and close-tab warning as answers; a hard reload can lose unsent writes,
so recovery uses the last server-confirmed position. Older sessions gain this state lazily;
their previously unsaved review position cannot be recovered.

## Chinese PDF downloads

Open a Chinese vocabulary, grammar, Group A+B or article quiz and choose
**Download quiz PDF**. **Full test** copies the current slot order, including any
retries already in the test. **Remaining only** is available partway through.
You can include a separate answer key in the print definition language or
download the questions alone. Paper answers are for self-checking.

Open **External sources** from the Chinese study home. Use **Download article PDF**
in an open article, or check articles in the source list to arrange several into
one PDF. Choose **Delete selected** and confirm to remove the checked articles.
Registered words and grammar stay in the library.
Each article includes pinyin above its Chinese words and a glossary in
first-appearance order, including words you have yet to register. Tap a word
or its pinyin in the PDF to jump to that occurrence’s glossary definition. A grammar
section follows with the saved patterns, meanings, and analyzed fixed elements
and variable slots. If preparation
identifies a missing reading, incomplete analysis, or changed article, review
the indicated article or refresh the list and retry.

A connection may be needed to prepare the file. After downloading on the web or
choosing **Save to Files** from the iPhone share sheet, you can open the PDF
offline with its fonts and any included answers.

## Local Development & Verification

Verify changes on your local PC before deploying. Local runs use the **Firestore
emulator** (a `firestore` service in docker-compose) seeded with a sample of
production data — nothing you run locally reads or writes production Firestore.
The only command that touches production is `seed:download`, and it is read-only.

### Quick start — `local.sh` / `local.ps1`

The wrapper script bundles the whole flow (deps install, `.env` creation, emulator
start, seeding, servers). On first run it downloads a sample from production
automatically; after that it reuses the local snapshot.

```bash
./local.sh              # full stack in Docker (same images deploy.sh builds) → http://localhost:5173
./local.sh dev          # hot-reload dev: backend + frontend run on the host, emulator in Docker; Ctrl-C stops
./local.sh seed         # force-reload the snapshot into the emulator (wipes it first)
./local.sh down         # stop all containers
./local.sh up --download    # any command + --download refreshes the sample from production first
```

Windows: `.\local.ps1 [up|dev|seed|down] [-Download]` — same commands; `dev` opens
the two servers in separate windows (close them to stop).

The sections below describe what the wrapper does, for running steps individually.

### Prerequisites

- **Node.js ≥ 22** (Docker images use Node 24)
- **Docker** and **Docker Compose** (provides the emulator — no local Java needed)
- **`gcloud` CLI** with Application Default Credentials — only needed for `seed:download`

### One-time setup

```bash
gcloud auth application-default login   # ADC — used only by seed:download
cp .env.example .env                    # then fill in the OPENAI_* keys
cd backend && npm install
cd ../frontend && npm install
```

Never put `FIRESTORE_EMULATOR_HOST` in `.env` — see the warning in `.env.example`.

### Get sample data (repeat whenever you want fresh data)

```bash
docker compose up -d firestore   # start the emulator
cd backend
npm run seed:download            # production -> backend/data/local-seed/  (READ-ONLY)
npm run seed:load                # snapshot -> emulator (wipes the emulator first)
```

`seed:download` samples ~30 words / 10 grammar items / 20 expressions per language
(evenly spread, with all referenced example sentences, progress and groups). Legacy snapshots may still contain retired flag records; current code ignores them.
Tune it:

```bash
npm run seed:download -- --language=chinese --words=50 --grammar=15 --expressions=20
```

### Daily dev loop (hot reload)

```bash
# Terminal A — backend against the emulator
docker compose up -d firestore && cd backend && npm run dev:local

# Terminal B — frontend (Vite proxies /api to :3000)
cd frontend && npm run dev
```

Open http://localhost:5173. Auth is **off** locally (the emulator has no
`config/auth` doc), so no Google sign-in is needed. LLM features make real OpenAI
calls using the keys in `.env`; leave them unset to run without LLM features.

`npm run dev` (without `:local`) still exists for deliberate debugging **against
production** — it requires ADC and `FIRESTORE_PROJECT` in `.env`.

### Pre-deploy verification

```bash
npm run build --prefix backend
npm test --prefix backend
npm run test:mixed --prefix backend               # mock-store route regression, no cloud
(cd frontend && npx tsc --noEmit)
npm test --prefix frontend
npm run build --prefix frontend

docker compose up --build                          # full stack with the SAME Dockerfiles deploy.sh builds
```

The compose stack (frontend nginx :5173 → backend :3000 → emulator :8080) is the
closest local approximation of the deployed system. Emulator data is **in-memory**:
after the `firestore` container (re)starts the emulator is empty, so re-run
`cd backend && npm run seed:load`. Until the seed lands, the backend exits at boot
(it requires `config/vocabulary`) and `restart: on-failure` keeps retrying — it
comes up by itself a moment after seeding. Smoke-test at http://localhost:5173,
then deploy:

```bash
./deploy.sh [--llm|--auth|--prompts]
```

### Troubleshooting

| Symptom | Fix |
| --- | --- |
| "Firestore emulator is not running" | `docker compose up -d firestore` |
| App is empty after `seed:load` | Emulator restarted since the last load → `npm run seed:load` again |
| `backend` container keeps restarting / nginx returns 502 | Normal on an empty emulator — run `cd backend && npm run seed:load`; the backend recovers on its next retry |
| `seed:load` read-back check fails | Named-database mismatch: set `FIRESTORE_DATABASE_ID="(default)"` for `seed:load`, `dev:local` **and** docker compose |
| `seed:download` fails with auth/`5 NOT_FOUND` | `gcloud auth application-default login`; check `FIRESTORE_PROJECT` in `.env` |

## Cloud Run Deployment

Deploy both services to Google Cloud Run using the included script.

### Prerequisites

- `gcloud` CLI installed and authenticated (`gcloud auth login`)
- Cloud Run API enabled (`gcloud services enable run.googleapis.com`)
- Artifact Registry repositories created: `vocab-test-backend` and `vocab-test-frontend`
- Docker running locally

### Platform Notes

| Platform | Notes |
|---|---|
| **Mac (Apple Silicon)** | Docker Desktop must be running. The deploy script builds `linux/amd64` images automatically via `--platform` flag. |
| **Mac (Intel)** | Works out of the box. Docker Desktop must be running. |
| **Windows** | Run the deploy script via **PowerShell** (`& "C:\Program Files\Git\bin\bash.exe" -c "./deploy.sh"`), **WSL**, or **Git Bash**. Docker Desktop must be running. |

### Deploy

https://vocab-trainer-frontend-839843597381.asia-northeast1.run.app

```bash
./deploy.sh
```

Project and region default to `vocab-trainer-490014` and `asia-northeast1`.
Override them only when needed:

```bash
./deploy.sh MY_PROJECT_ID MY_REGION
```

The deploy script takes **three optional flags, and they all do the same kind of
thing**: push local config into Firestore just before the new revision rolls.

```bash
./deploy.sh --llm       # OpenAI key + model names from .env  -> config/llm
./deploy.sh --auth      # Google OAuth client from .env       -> config/auth
./deploy.sh --prompts   # prompts + schemas from backend/DB/  -> config/{speaking_writing,translation,vocabulary,grammar,import}
./deploy.sh --llm --auth --prompts   # combined
```

Windows: `.\deploy.ps1 -Llm -Auth -Prompts`
(same three, as switches).

**Why these belong in the deploy script and nothing else does.** Every config
document is read once and then memoized for the life of the process
(`routes/import.ts`), or read straight at boot (`auth-config.ts`). Editing a prompt
therefore has no effect on a running instance until one is replaced — so uploading
the config and rolling a new revision are a single operation. Data migrations have
no such relationship to a release.

An unrecognised flag is now rejected instead of being taken as the project ID: with
the old parser, `./deploy.sh --promts` silently tried to deploy to a project called
`--promts`.

### Data migrations and maintenance (run directly, not via deploy)

These are one-off or destructive, so they are deliberately kept out of the release
path — a wipe behind a deploy flag is a wipe someone eventually runs by reflex.

```bash
cd backend && npx tsx scripts/migrate-example-sentences.ts [--dry-run]           # one-off: embedded examples -> example_sentences
cd backend && npx tsx scripts/migrate-grammar-examples.ts [--dry-run]            # one-off: inline Grammar.examples -> example_sentences
cd backend && npx tsx scripts/migrate-db-config-to-firestore.ts --archives       # backup/ + original/ -> archive_* collections
cd backend && npx tsx scripts/wipe-grammar-firestore.ts                          # DESTRUCTIVE
```

`scripts/migrate-to-firestore.ts` (the original word import, also reachable through
`./migrate.sh`) reads `backend/DB/word/`, which is **empty** — Firestore is the
source of truth for words and grammar, and nothing is uploaded from the local
repository any more.

The `archive_backups` / `archive_originals` collections are written by `--archives`
but are **not read by any code** in `backend/src` or `frontend/src`; they are a
cold archive of the pre-migration HSK data (~79 MB).

### Upload LLM Config Locally

```bash
cd backend && FIRESTORE_PROJECT=vocab-trainer-490014 npx tsx scripts/migrate-llm-config-to-firestore.ts
```

Reads OpenAI API and model settings from `.env` and writes them to Firestore `config/llm`. The backend will automatically fetch LLM config from Firestore when `.env` is not available (e.g., in deployed environments).

The sample environment uses GPT-6 Luna for the mini tier, GPT-6.2 Sol for
the full tier, and GPT-6.1 Sol as the availability fallback.

Note this uploads only the API key, the two **tier defaults**, and the optional
model-unavailable fallback. Per-feature model
assignment lives in a separate document, `config/llm_models`, which is edited from the
in-app **LLM Models** screen (language-select page → System) and takes effect within
30 seconds without a redeploy. Keeping them apart is deliberate: this script does a full
`.set()` on `config/llm`, which would otherwise wipe the assignments on every `--llm` deploy.

### Upload Speaking/Writing + Translation Config

```bash
cd backend && npx tsx scripts/migrate-db-config-to-firestore.ts --prompts
```

Reads system prompts, output schemas, and use-case instructions from `backend/DB/speaking&writing/`, `backend/DB/translation/`, and `backend/DB/vocabulary/`, and writes them to Firestore `config/speaking_writing`, `config/translation`, and `config/vocabulary`. Required before the backend can start — these configs are loaded from Firestore at startup.

### Upload Backup + Original Archives

```bash
cd backend && npx tsx scripts/migrate-db-config-to-firestore.ts --archives
```

Uploads `backend/DB/backup/` and `backend/DB/original/` archive data to Firestore collections `archive_backups` and `archive_originals`. Large files (>1MB) are automatically chunked into 500-item subcollection documents.

### Backfill Missing Segments and Translations

```bash
cd backend && npx tsx scripts/backfill-missing-segments.ts [--language=<lang>] [--dry-run] [--chunk=<n>]
```

Generates pinyin segments and multi-language translations for example sentences that are missing them. Default chunk size is 50 (segments) / 20 (translations). Use `--dry-run` to preview without writing.

```bash
cd backend && npx tsx scripts/backfill-empty-example-translations.ts [--language=<lang>] [--dry-run] [--limit=<n>]
```

LLM-generates translations for `example_sentences` docs whose `translation` is empty or missing one or more target definition languages (e.g. a hand-typed single-language string). Use `--dry-run` to list candidates without calling the LLM or writing.

`deploy.sh` / `deploy.ps1` will:
1. Build and push backend image to `asia-northeast1-docker.pkg.dev/vocab-trainer-490014/vocab-test-backend/backend`
2. Upload config to Firestore — only with `--llm`, `--auth` and/or `--prompts`, and
   **before** the next step, so the new instance already sees it at boot
3. Deploy backend to Cloud Run
4. Build and push frontend image to `asia-northeast1-docker.pkg.dev/vocab-trainer-490014/vocab-test-frontend/frontend`
5. Deploy frontend to Cloud Run with `BACKEND_URL` pointing to the backend service

The script prints both service URLs on completion.

Both services deploy with request-based billing, minimum 0 and maximum 3 instances
at the service and revision levels, 1 vCPU, 512 MiB, concurrency 80 and a 660-second
request timeout. LLM work shares a 3-minute deadline per request (10 minutes for
article analysis), including retries; disconnected clients cancel LLM work.
See [Cloud Run cost controls](docs/cloud-run-cost-controls.md) for usage measurement,
Python setup with uv, stream compatibility and verification commands.

## Vocabulary Database Format

Vocabulary files are stored as JSON under `backend/DB/`, with one file per language (e.g. `arabic.json`, `chinese.json`, `english.json`).

### JSON Structure

```json
{
  "words": [
    {
      "id": "zh-000001",
      "term": "你好",
      "transliteration": "nǐ hǎo",
      "definitions": [
        {
          "text": {
            "ja": "こんにちは",
            "en": "hello",
            "ko": "안녕하세요"
          }
        }
      ],
      "examples": [
        {
          "sentence": "你好，你怎么样？",
          "translation": {
            "en": "Hello, how are you?",
            "ja": "こんにちは、お元気ですか？",
            "ko": "안녕, 어떻게 지내?",
            "zh": "你好，你怎么样？"
          },
          "segments": [
            { "text": "你好", "transliteration": "nǐ hǎo", "id": "zh-000001" },
            { "text": "，" },
            { "text": "你", "transliteration": "nǐ" },
            { "text": "怎么样", "transliteration": "zěn me yàng" },
            { "text": "？" }
          ]
        }
      ],
      "topics": ["Greetings & Introductions"],
      "level": "HSK1-4",
      "notes": ""
    }
  ]
}
```

### Field Definitions

- **`id`** — Unique identifier per word, useful for tracking quiz progress. Pattern: `{lang}-{number}`, where `{lang}` is an [ISO 639-1](https://en.wikipedia.org/wiki/List_of_ISO_639-1_codes) language code:
  | Language | Code | Example ID |
  |----------|------|------------|
  | Chinese  | `zh` | `zh-000001` |
  | English  | `en` | `en-000001` |
  | Arabic   | `ar` | `ar-000001` |
- **`term`** — The vocabulary word in the target language.
- **`transliteration`** — Optional. Romanized pronunciation, critical for non-Latin scripts (Arabic, Chinese).
- **`definitions`** — Array of meaning objects. A word may have multiple meanings when there are clear semantic distinctions (e.g., "打" as "to hit" vs. "to play"). Each meaning contains:
  - **`text`** — An object keyed by ISO 639-1 language code (`ja`, `en`, `ko`, etc.), providing the definition in multiple languages.
- **`examples`** — Array of example sentences with translations.
  - **`sentence`** — The example sentence in the target language.
  - **`translation`** — Either a plain string (legacy single-language) or a `Record<string, string>` keyed by ISO 639-1 code for multi-language translations (e.g., `{ "en": "Hello", "ja": "こんにちは" }`). Smart-add always writes the multi-language form covering all four supported codes.
  - **`segments`** — Optional, Chinese-specific. An array of word-level tokens with `{ text, transliteration?, id? }` where `transliteration` holds tone-marked pinyin and `id` links the segment to an existing vocab word in `word_index` when one exists. For linked segments (where `id` is set), `transliteration` is sourced from the linked word's canonical pinyin when the word is monophonic (all definitions share one pronunciation); polyphonic words (e.g. 得: de/děi/dé) keep the LLM-generated contextual pinyin so the reading matches the sentence. Punctuation tokens are emitted as bare `{ text }` with no transliteration. Generated by smart-add and preserved across `PUT /api/vocab/:language/:wordId` updates whenever the sentence text is unchanged.
- **`topics`** — Topic tags for categorizing and filtering words. Possible values:
  - **Everyday Life:** `Greetings & Introductions`, `Food & Dining`, `Shopping & Money`, `Travel & Transportation`, `Weather & Seasons`, `Family & Relationships`, `Health & Body`, `Home & Housing`
  - **Academic / Professional:** `Economics & Finance`, `Politics & Government`, `Science & Technology`, `Law & Justice`, `Medicine`, `Education`, `Business & Commerce`, `Work & Career`
  - **Culture & Society:** `Nature & Environment`, `Arts & Entertainment`, `Sports & Fitness`, `Religion & Philosophy`, `History`, `Media & News`
  - **Language Fundamentals:** `Language Fundamentals`
- **`level`** — Optional. Proficiency level tag for the word. Chinese uses five **merged HSK buckets** rather than the granular HSK 1–9 syllabus:
  - `"HSK1-4"` — words at HSK1, HSK2, HSK3, or HSK4 (and any `*-extended` variants)
  - `"HSK5"` — words at HSK5 (and `HSK5-extended`)
  - `"HSK6"` — words at HSK6 (and `HSK6-extended`)
  - `"HSK7-9"` — words at HSK7, HSK8, or HSK9 (and `HSK7-9-extended`)
  - `"Advanced"` — words beyond the HSK syllabus

  The smart-add LLM is instructed to emit only these five labels, and any granular `HSK1`/`HSK2`/.../`HSK9` value that slips through is normalized at write time by `CHINESE_LEVEL_NORMALIZE` in `backend/src/routes/vocab.ts`. Run `npx tsx scripts/unify-chinese-levels.ts` to backfill any pre-existing granular labels in `words` and `word_index`. Other languages (e.g. Japanese JLPT) use their own level strings.
- **`notes`** — Optional. Free-form field for irregularities, mnemonics, etc.
- **`hanjaReadings`** — Optional. Chinese-specific. Array of per-character Korean hanja data, generated by `backfill-hanja-readings.ts`. Each entry: `{ simplifiedChar: string, traditionalChar: string, hunEum: string[] }` where `simplifiedChar` is the original simplified Chinese character, `traditionalChar` is the traditional (번체) Korean hanja form, and `hunEum` lists all valid Korean 훈음 readings (e.g. `["사랑 애"]` or `["다닐 행", "항렬 항", "줄 행"]` for multi-reading characters). Characters with no established Korean hanja reading are omitted. An empty array `[]` means the word was processed but no characters have Korean hanja equivalents.

## Project Structure

```
vocab-trainer/
├── AGENTS.md                    # Shared repository working instructions
├── CLAUDE.md                    # Claude entry point referencing AGENTS.md
├── deploy.sh                    # Full Cloud Run deployment script
├── migrate.sh                   # Standalone Firestore data migration
├── export.sh                    # Export data from Firestore
├── docker-compose.yml           # Docker orchestration
├── docs/
│   ├── development-reference.md # Detailed architecture and operational notes
│   ├── live-group-b-quiz.md     # Live B scope, weights and legacy session migration
│   ├── draft-json-format.md     # Upload format for word-drafts / grammar-drafts JSON
│   ├── word-grammar-crud.md     # Word/Grammar storage model, Group A/B semantics, CRUD route table + verification report
│   └── group-ab-crud-audit.md   # Group A/B CRUD + interruption-consistency audit (2026-08-01) and its fixes
├── backend/
│   ├── package.json
│   ├── package-lock.json
│   ├── tsconfig.json
│   ├── Dockerfile
│   ├── scripts/
│   │   ├── migrate-to-firestore.ts        # Historical: JSON → Firestore word migration; DB/word/ is now empty
│   │   ├── migrate-llm-config-to-firestore.ts # Upload LLM config (.env) → Firestore
│   │   ├── migrate-db-config-to-firestore.ts  # Upload speaking/writing, translation config & archives → Firestore
│   │   ├── unify-chinese-levels.ts        # One-off: rewrite granular HSK1/2/.../9 labels to merged buckets
│   │   ├── migrate-example-sentences.ts   # One-off: extract embedded examples into example_sentences collection
│   │   ├── backfill-segment-word-ids.ts   # One-off: assign segment.id from word_index; update appearsInIds
│   │   ├── backfill-word-appears-in.ts    # One-off: recompute appearsInIds (exampleIds ∪ segment refs)
│   │   ├── cleanup-dangling-example-refs.ts # One-off: remove stale exampleIds/appearsInIds entries
│   │   ├── smoke-test-invariant.ts        # Smoke test for word↔example invariant helpers (concurrency included)
│   │   ├── validate-invariant-all.ts      # Read-only deep validator: invariant + dangling refs + orphans
│   │   ├── backfill-hanja-readings.ts     # One-off: generate Korean hanja (simplifiedChar/traditionalChar/hunEum) via LLM MINI
│   │   ├── backfill-empty-example-translations.ts # One-off: LLM-fill example sentences with empty/partial translations
│   │   ├── dedupe-word-group-membership.ts # Enforce one word = at most one category-A group (keeps the newest group)
│   │   ├── sweep-dangling-group-members.ts # Drop group member ids whose word/grammar doc no longer exists
│   │   ├── sweep-orphaned-word-index.ts   # Repair orphaned/mislinked word_index entries
│   │   ├── reprioritize-word-groups-newest-first.ts # One-off: rewrite legacy `order` (creation sequence) as priority
│   │   └── export-from-firestore.ts       # Export words, grammar & progress from Firestore to JSON
│   ├── src/
│   │   ├── index.ts             # Fastify server entry point
│   │   ├── types.ts             # Shared TypeScript interfaces
│   │   ├── firestore.ts         # Google Cloud Firestore persistence layer
│   │   ├── llm.ts               # OpenAI LLM integration
│   │   ├── exampleTranslations.ts # Shared missing-translation LLM fallback (vocab/grammar routes + backfill script)
│   │   ├── quiz-utils.ts        # Shared quiz ordering helpers (shuffle, weightedInterleave, weightedMerge, insertRetryQuestion)
│   │   └── routes/
│   │       ├── auth.ts          # /api/auth (Google OAuth, session cookie)
│   │       ├── languages.ts     # /api/languages
│   │       ├── vocab.ts         # /api/vocab
│   │       ├── progress.ts      # /api/progress
│   │       ├── quiz.ts          # /api/quiz
│   │       ├── grammar.ts       # /api/grammar
│   │       ├── grammar-quiz.ts  # /api/grammar-quiz
│   │       ├── grammar-progress.ts # /api/grammar-progress
│   │       ├── combined-quiz.ts # /api/combined-quiz, /api/mixed-quiz, /api/import-quiz-a, /api/import-quiz-b
│   │       ├── import.ts        # /api/import (article analysis + import sessions)
│   │       ├── expressions.ts   # /api/expressions
│   │       ├── expression-quiz.ts # /api/expression-quiz (writing)
│   │       ├── expression-recall-quiz.ts # /api/expression-recall-quiz (flashcard)
│   │       ├── llm-config.ts    # /api/llm-config (model catalog + per-feature assignment)
│   │       ├── metrics.ts       # /api/metrics (token usage & costs)
│   │       ├── translation.ts  # /api/translation
│   │       └── speaking-writing.ts # /api/speaking-writing
│   └── DB/                      # Vocabulary and grammar JSON files
├── frontend/
│   ├── package.json
│   ├── package-lock.json
│   ├── tsconfig.json
│   ├── Dockerfile
│   ├── vite.config.ts
│   ├── nginx.conf.template      # Nginx config for production serving
│   └── src/
│       ├── main.tsx
│       ├── App.tsx
│       ├── types.ts
│       ├── api/
│       │   ├── client.ts        # Generic fetch/post/put/delete utilities
│       │   ├── quiz.ts          # Quiz API wrappers
│       │   ├── vocab.ts         # Vocabulary API wrappers
│       │   ├── grammar.ts       # Grammar, grammar settings & grammar quiz API wrappers
│       │   ├── combined-quiz.ts # Combined word+grammar quiz API wrappers
│       │   ├── translation.ts   # Translation API wrappers
│       │   └── speaking-writing.ts # Speaking & writing correction API wrappers
│       ├── hooks/
│       │   └── useWordQueue.ts  # Sequential word-addition queue (enqueue, pendingTerms, queueLength, processingTerm, refreshSignal)
│       ├── components/
│       │   ├── Dashboard.tsx     # Main layout with quiz/browse orchestration + queue status pill & toasts
│       │   ├── SettingsModal.tsx  # Settings: language order, UI langs, definition/example langs
│       │   ├── QuizTaking.tsx    # Active quiz interface
│       │   ├── WordList.tsx      # Paginated word browsing with filters (refreshSignal + onQueue props)
│       │   ├── RubyText.tsx      # Ruby text component for pinyin annotations
│       │   ├── LanguageSelectModal.tsx
│       │   ├── LevelSelectModal.tsx
│       │   ├── QuizFilterModal.tsx
│       │   ├── WordFormModal.tsx
│       │   ├── SmartAddWordModal.tsx  # Smart add word with LLM; queue mode via onQueue prop
│       │   ├── GrammarList.tsx        # Browse grammar items with groups & search
│       │   ├── GrammarFilterModal.tsx # Grammar quiz filters
│       │   ├── GrammarQuizTaking.tsx  # Grammar quiz flashcard UI
│       │   ├── GrammarFormModal.tsx   # Add/edit grammar item
│       │   ├── StudyQuizModal.tsx     # Unified quiz setup (word / grammar / combined tabs)
│       │   ├── CombinedQuizFilterModal.tsx # Combined quiz setup (domain + group weights)
│       │   ├── CombinedQuizTaking.tsx # Combined quiz UI (renders per-question by kind)
│       │   ├── TranslationView.tsx  # Translation/analysis UI with history
│       │   ├── SpeakingWritingView.tsx # Speaking & writing correction UI
│       │   └── EmptyState.tsx
│       ├── settings/            # App settings (language order, defaults)
│       │   ├── types.ts         # AppSettings interface
│       │   ├── defaults.ts      # ALL_KNOWN_LANGUAGES, LANG_LABEL_MAP, DEFAULT_SETTINGS
│       │   └── context.tsx      # SettingsProvider + useSettings() hook (localStorage)
│       └── i18n/                # Internationalization (ja, en, ko)
```

## Tech Stack

| Layer    | Technology                                            |
| -------- | ----------------------------------------------------- |
| Backend  | Fastify 5, TypeScript, Google Cloud Firestore, @fastify/cors, @fastify/sensible |
| Frontend | React 19, Vite 6, Tailwind CSS 4, @dnd-kit (drag-and-drop) |
| Deploy   | Docker (Node 24 Alpine), Nginx Alpine for static frontend |

## Backend API Reference

### Languages

#### `GET /api/languages/` — List available languages

**Response:**
```json
[
  {
    "filename": "chinese.json",
    "language": "Chinese",
    "topics": ["Greetings & Introductions"],
    "wordCount": 4
  }
]
```

---

### Vocabulary

#### `GET /api/vocab/:language` — List words (with filtering and pagination)

| Query Param | Type   | Default | Description                                    |
| ----------- | ------ | ------- | ---------------------------------------------- |
| `search`    | string | —       | Matches term, transliteration, or definitions  |
| `topic`     | string | —       | Filter by topic                                |
| `level`     | string | —       | Filter by level                                |
| `page`      | number | 1       | Page number (min 1)                            |
| `limit`     | number | 50      | Items per page (max 100)                       |

**Response:** `PaginatedResult<Word>`
```json
{
  "items": [ /* Word objects */ ],
  "total": 4,
  "page": 1,
  "limit": 50,
  "totalPages": 1
}
```

#### `GET /api/vocab/:language/filters` — Get available filter options

**Response:**
```json
{
  "topics": ["Greetings & Introductions"],
  "levels": ["HSK1-4", "HSK5"]
}
```

#### `GET /api/vocab/:language/:wordId` — Get single word by ID

**Response:** `Word` object (see [Vocabulary Database Format](#vocabulary-database-format)), or `404` if not found. The returned `examples` array is hydrated from `example_sentences` and includes both examples the word owns (`exampleIds`) and examples it appears in as a segment (`appearsInIds`).

#### `PUT /api/vocab/:language/:wordId` — Update word

**Body:** Partial word fields to update.

**Response:** Updated `Word`.

For Chinese examples, `examples[].segments` are preserved from the previously stored version of the word whenever the example sentence text is unchanged. Clients (such as `WordFormModal`, which doesn't carry segments through its form state) therefore do not need to round-trip segments — only sentences whose text actually changed will lose their pinyin segments and need to be re-segmented separately. When the request explicitly includes segments (e.g. from the segment editor), any segment missing an `id` is automatically looked up in `word_index` and linked to the matching word if one exists.

Example sentences (brand-new or existing/dedup-matched) that have no stored translation and receive no user-provided translation trigger an LLM call (MINI model) to generate multi-language translations before the word document is updated. Existing example sentences that are dedup-matched also have their translations upgraded: if the incoming multi-language translation contains language keys absent from the stored translation, the two objects are merged (existing non-empty values take priority).

The request body is a **whitelist**: `term`, `transliteration`, `definitions`, `examples`,
`topics`, `level`, `notes`. Anything else (`language`, `appearsInIds`, `exampleIds`, `id`) is
stripped rather than written to the document. Renaming `term` onto a term another live word
already holds is refused with `409` and nothing is written — the rename would otherwise have
silently repointed that word's `word_index` entry.

#### `DELETE /api/vocab/:language/:wordId` — Delete word

**Response:** `204 No Content`

The delete cascades in one batch: the word document, its `word_index` entry, its
`progress` documents, and its membership in **every** group that holds it
(`word_groups.wordIds`). Example sentences are orphan-deleted first, and only when no other
word *and* no grammar item still references them. `deleteGrammarItem` mirrors the group half
for `grammar_groups.grammarIds`.

#### `POST /api/vocab/:language/:wordId/unlink-segment` — Unlink a word from an example sentence

Transactionally removes the bidirectional link between a word and one example sentence. Clears the `segment.id` for the word in that sentence and removes the sentence from the word's `appearsInIds`. If the word no longer owns any examples (empty `exampleIds`) it is deleted entirely.

**Body:**
```json
{ "sentence": "今天天气很好。" }
```

**Response:** `200` with `{ deleted: boolean }` — `true` if the word was removed, `false` if only the segment link was cleared.

#### `POST /api/vocab/:language/sync-segment-links` — Sync segment word-ID links

For each example sentence ID in the request body, looks up all segment texts in `word_index`, writes any missing `seg.id` fields, sets `seg.transliteration` to the word's canonical pinyin for monophonic newly-linked segments (polyphonic words like 得 are skipped so the LLM-generated contextual pinyin is preserved), and updates `appearsInIds` back-references. Called automatically by `WordList` when expanding a word reveals segments that exist in the DB but have no `id` set.

**Body:**
```json
{ "exampleIds": ["ex_001", "ex_002"] }
```

**Response:** `200` with `{ ok: true }`

#### `GET /api/vocab/:language/groups` — List word groups

Returns all word groups for the language (**both** categories), sorted by `order` —
which for category A **is the priority**, highest first — with creation time (newest
first) as the fallback for a language that has never been reordered. The top A group is
the default target of every "add a word" flow and the absorb target of `…/groups/normalize`
below.

#### `POST /api/vocab/:language/groups` — Create word group

**Body:** `{ "name": "My Group", "category": "A" | "B" }` (`category` optional, default A)  
**Response:** `201` with the new `WordGroup`.

A blank or whitespace-only name is rejected with `400`. **Creating a category-B group is
idempotent by (language, trimmed name)**: if one already exists the response is `200` with
that group instead of a second document. A Group B set is joined across `word_groups` and
`grammar_groups` **by name**, so a duplicate name there is lossy — the client's name-keyed
merge would hide one of them and its members would vanish from the study set. Category A is
deliberately create-always: its identity is the id, and two same-named lessons may be intentional.

#### `PUT /api/vocab/:language/groups/:groupId` — Rename word group

**Body:** `{ "name": "New Name" }`  
**Response:** updated `WordGroup`. `404` if the group does not exist **or belongs to another
language** (group ids are globally unique, so the `:language` segment is checked against the
stored `language`).

#### `PUT /api/vocab/:language/groups/order` — Set the category-A priority

**Body:** `{ "groupIds": ["id1", "id2", …] }` — must list **every** group of the language
exactly once, including the hidden category-B ones (`GroupPickerModal` appends them for this
reason); anything else is `400`. Writes `order` as `0..n-1`, so the first id becomes the
highest-priority A group.

#### `POST /api/vocab/:language/groups/normalize` — Re-file the language by priority

Enforces "one word belongs to at most one category-A group" across the whole language in one
call: a word held by several A groups keeps only its **highest-priority** membership, and a
word in no A group at all (including one sitting only in a Group B set) is absorbed into the
top group.

**Body:** `{ "dryRun": false, "expectedGroupIds": ["id1", …] }` — both optional.
`expectedGroupIds` is the category-A priority the caller previewed; if the real order has
changed since, the call is rejected with `409` rather than acting on a stale plan.  
**Response:** `GroupNormalizeResult` — `{ language, applied, groupCount, topGroup, totalWords,
movedWords, addedWords, unchangedGroups, changes[] }`. `applied` is `false` for a dry run and
for a language with no category-A group (`topGroup: null`).

#### `DELETE /api/vocab/:language/groups/:groupId` — Delete word group

**Response:** `204 No Content`. `404` if the group does not exist or belongs to another
language. Deleting a group does not touch the words themselves.

#### `POST /api/vocab/:language/groups/:groupId/words` — Add or remove group members

**Body:** `{ "wordIds": ["1", "2"], "action": "add" | "remove" }`  
**Response:** updated `WordGroup`.

Adding to a **category-A** group is a **move**: a word belongs to at most one Group A
group (they are the lesson structure, not overlapping tags), so the server strips the
words from every other category-A group of the language. Category B is untouched — a
Group B set is a contextual subset drawn on top of A, and several may hold the
same word. A real addition records the category's latest addition time on the word;
moving between A groups or joining another B group resets that category's 24-hour
`NEW` window, while an idempotent add to the same group does not. Grammar groups
have no such rule.

#### `POST /api/vocab/:language/file` — Create new language file

**Response:** `201` with the new `VocabFile` (empty `words` array).

#### `DELETE /api/vocab/:language/file` — Delete language file

**Response:** `204 No Content`

#### `GET /api/vocab/:language/lookup?term=X` — Look up word by term

Looks up a word by its term using the word_index for fast retrieval.

**Response:** `Word` object, or `404` if not found.

#### `POST /api/vocab/:language/smart-add` — Smart add word with LLM

Adds a word using the LLM to fill in missing fields. Registration requires one Group A
word group: optional `groupIds` selects at most one A group (and may include B IDs),
and optional `groupBIds` selects additional B word groups. If A is omitted, the
server chooses the A group with the latest `createdAt`, independent of display
priority. Invalid targets or no A group return 400. The word, index and A/B
memberships commit together; a successful create needs no separate membership call.

For Chinese, the LLM also generates word-level pinyin segments for each example sentence (linked to existing vocab entries via `segments[].id` when the segment text matches a known word).

**Body:**
```json
{
  "term": "努力",
  "transliteration": "",
  "definitions": [
    { "text": { "en": "to work hard" } }
  ],
  "topics": [],
  "examples": [],
  "level": "",
  "notes": ""
}
```

Only `term` is required. The LLM fills or supplements omitted and empty fields.
Nonblank `definitions[].text` entries are preserved verbatim and used to identify
the intended senses. A new Chinese entry requires an English, Korean and Japanese
definition for each sense. The server discards blank definition rows before
generation and rejects incomplete Chinese definitions before saving the word.
Client-side display filtering uses `displayDefinitionLanguages` and
`displayExampleTranslationLanguages`. For Chinese, `level` is one of `HSK1-4`,
`HSK5`, `HSK6`, `HSK7-9` or `Advanced`.

**Response:** `201` with the created `Word`.

#### `POST /api/vocab/:language/check-terms` — Check which terms exist

Looks up multiple terms at once against `word_index`. Used by the grammar quiz / pinyin segment flows to discover which segment texts already correspond to vocabulary entries before offering to add the missing ones.

**Body:**
```json
{ "terms": ["你好", "怎么样", "今天"] }
```

**Response:**
```json
{ "existing": { "你好": "zh-000001" } }
```

(Missing terms simply do not appear in the `existing` map.)

---

### Progress

#### `GET /api/progress/:language` — Get progress for all words in a language

**Response:**
```json
{
  "language": "chinese",
  "words": {
    "zh-greet-001": {
      "timesSeen": 5,
      "timesCorrect": 4,
      "correctRate": 0.8,
      "lastReviewed": "2026-03-08T12:00:00.000Z",
      "streak": 3
    }
  }
}
```

#### `GET /api/progress/:language/:wordId` — Get progress for a single word

**Response:** `WordProgress` object (defaults to zeroes if no progress exists).

#### `DELETE /api/progress/:language` — Reset all progress for a language

**Response:** `204 No Content` (deletes the progress file).

---

### Quiz

One quiz session is stored per language. Starting a new quiz overwrites the previous session. Wrong answers do not repeat within a sitting. Completing a mid-test End session review makes them eligible in the next sitting; answering every pending question completes the test even with Wrong answers.

#### `POST /api/quiz/start` — Start a new quiz session

Overwrites any existing session for the given language.

**Body:**
```json
{
  "language": "chinese",
  "questionCount": 10,
  "topics": ["Greetings & Introductions"],
  "levels": ["HSK1-4"],
  "groupIds": ["chinese_1234abcd"],
  "questionType": "definition"
}
```

All fields except `language` are optional (`questionCount` defaults to all matching words).

Selected groups use weighted interleaving via `groupWeights`; ungrouped pools use
a uniform shuffle. `correctWeight`, when provided, controls the mastered-item bucket.

The response returns a lightweight session — questions contain only `wordId` and `term`. Full question details (definitions, transliteration, examples) are fetched separately via the batch endpoint below.

**Response:** `201` with `QuizSession` (lightweight questions).

#### `POST /api/quiz/hydrate/:language` — Hydrate questions by ID

**Body:** `{ "wordIds": ["zh-000001", "zh-000002"] }`.

Returns `{ "questions": [...] }` with definitions, transliteration, examples and optional
`groupAddedAt: { A?: ISO timestamp, B?: ISO timestamp }` for existing requested words.
The timestamps are returned only while the word currently belongs to that category; quiz
cards display independent `A NEW` / `B NEW` badges for the rolling 24 hours after each
addition. IDs whose documents were deleted are omitted. No session is required. The word,
combined, mixed and article quizzes share this endpoint; there is no positional `offset` /
`limit` hydration API.

#### `POST /api/quiz/answer` — Submit an answer

**Body:**
```json
{
  "sessionId": "chinese",
  "wordId": "zh-000001",
  "correct": true
}
```

If `correct` is `false`, the answer is recorded without adding an immediate retry.
Finishing a mid-test **End session** review admits one retry for the next sitting,
alongside unanswered questions using the session's configured ordering. Answering
every pending question completes the test even if the last answer was Wrong.
Answers return `409` while a session review is active.

**Response:** `{ session, wordProgress }` — updated session state and word progress.

When all questions are answered the session status changes to `"completed"`.

#### `GET /api/quiz/session/language/:language` — Get current session for a language

Returns the in-progress or completed quiz session for the given language, or `404` if none exists.

**Response:** `QuizSession` object.

#### `PUT /api/quiz/session/language/:language/review` — Start or advance a saved session review

**Body:** `{ "action": "start", "startedAt": "<session.startedAt>", "reviewId": "<UUID>", "operationId": "<UUID>", "revision": 0, "fromAnsweredCount": 0 }`.

`start` fixes the unreviewed answered-attempt range and saves a shuffled review order.
Use the session's `reviewedQuestionCount` for `fromAnsweredCount`; a legacy session
without that boundary treats existing answers as already reviewed. `next` uses the
saved review ID, current revision and range start, with a new operation ID for each
card. The response is `{ session }`, including `reviewState` with the range, saved
`questionOrder`, next-card `cursor` and revision. Replaying the last operation is
idempotent; a stale revision or replaced session returns `409`. The final card
advances the sitting boundary and releases retries only for an unfinished test.

The same relative route is available under `/api/grammar-quiz`, `/api/combined-quiz`,
`/api/mixed-quiz`, `/api/import-quiz-a`, `/api/import-quiz-b` and
`/api/expression-recall-quiz`. The legacy `PUT …/reviewed` route cannot skip an
active review or advance later sittings after the saved-review protocol is used.
See [Quiz sessions and review](#quiz-sessions-and-review) for resume and unsent-write behavior.

---


### Grammar

#### `GET /api/grammar/settings` — Get grammar-wide settings

**Response:** `GrammarSettings` — `{ defaultDefinitionLanguage: string }` (defaults to `{ "defaultDefinitionLanguage": "en" }` when unset). Stored in Firestore doc `config/grammar_settings`; used to seed the description language of new grammar items.

#### `PUT /api/grammar/settings` — Update grammar-wide settings

**Body:** `{ "defaultDefinitionLanguage": "ko" }`

**Response:** The saved `GrammarSettings`.

#### `GET /api/grammar/:language/items` — List grammar items (with filtering and pagination)

| Query Param  | Type   | Default | Description                                    |
| ------------ | ------ | ------- | ---------------------------------------------- |
| `level`      | string | —       | Filter by level                                |
| `search`     | string | —       | Search statement, descriptions, or words       |
| `groupId`    | string | —       | Filter by grammar group membership             |
| `page`       | number | 1       | Page number (min 1)                            |
| `limit`      | number | 50      | Items per page (max 100)                       |

**Response:** `PaginatedResult<Grammar>` — examples are hydrated from the shared `example_sentences` collection via `exampleIds`; translations may be a plain string or a multi-language `Record<string, string>`.

#### `GET /api/grammar/:language/items/:grammarId` — Get single grammar item

**Response:** `Grammar` object, or `404` if not found.

#### `POST /api/grammar/:language/items` — Add grammar item

**Body:** `id`, `statement`, `descriptions` required; `examples`, `words`, `level`, `tags` optional. Incoming `examples` are resolved to `example_sentences` docs (deduplicated with vocab examples by sentence hash).

**Response:** `201` with the created `Grammar` (including `exampleIds`).

#### `POST /api/grammar/:language/smart-add` — Add grammar item with LLM enrichment

Grammar descriptions accept a Korean (`ko`) or Japanese (`ja`) anchor. Smart-add
preserves authored language entries and fills missing Japanese/Korean descriptions;
incomplete generation returns 502 before creating the item. Grammar display-language
settings control which stored descriptions are shown. See the
[external request contract](docs/api/chinese-registration.md).

Same body as `POST /items`; the LLM fills missing `ja`/`ko` descriptions, keeping user-provided text in every supplied language.

**Response:** `201` with the created `Grammar`.

#### `PUT /api/grammar/:language/items/:grammarId` — Update grammar item

**Body:** Partial grammar item fields to update. If `examples` is sent, they are re-resolved to `example_sentences` docs; dropped examples are orphan-deleted only when no other word or grammar item references them.

**Response:** Updated `Grammar`.

#### `DELETE /api/grammar/:language/items/:grammarId` — Delete grammar item

**Response:** `{ deleted: true }`, or `404` if not found.

#### Grammar groups

- `GET /api/grammar/:language/groups` — list groups
- `POST /api/grammar/:language/groups` — create group (`{ name, category?: "A" | "B" }`); names are
  trimmed and a blank one is `400`. Creating a **category-B** group is idempotent by
  (language, name) exactly as on the vocab side — a B set is name-joined across the two
  collections, so a stray duplicate (or an untrimmed trailing space) would split it into two
  half-sets
- `PUT /api/grammar/:language/groups/:groupId` — rename group (`{ name }`)
- `DELETE /api/grammar/:language/groups/:groupId` — delete group
- `POST /api/grammar/:language/groups/:groupId/grammar` — add/remove members (`{ grammarIds, action: "add" | "remove" }`)

The three `:groupId` routes return `404` when the group does not exist or belongs to another
language. Grammar groups have **no** `order` and no reorder/normalize endpoint: priority and
A-exclusivity are word-side concepts (a grammar item may sit in several A groups).

---

### Grammar Quiz

One grammar quiz session is stored per language. Each question shows an example-sentence translation; the user recalls the grammar pattern and self-grades. Questions prefer the item's own `example_sentences` docs (via `exampleIds`), falling back to inline examples for unmigrated items, and to LLM generation only when neither exists.

#### `POST /api/grammar-quiz/start` — Start a grammar quiz session

**Body:**
```json
{
  "language": "chinese",
  "questionCount": 10,
  "groupIds": ["group-abc"]
}
```

All fields except `language` are optional (`questionCount` defaults to all matching grammar items). `groupIds` scopes the question pool to the given grammar groups.

Every item of the selected groups is asked — `groupWeights` (and `correctWeight`) only decide the ORDER of the questions, never which items make the cut. A group weighted `0` is the one exception: it is excluded entirely.

**Response:** `201` with `GrammarQuizSession`. Question `exampleTranslation` may be a plain string or a multi-language `Record<string, string>`.

#### `POST /api/grammar-quiz/answer` — Submit a self-graded answer

**Body:**
```json
{
  "language": "chinese",
  "grammarId": "grammar-001",
  "correct": true
}
```

**Response:** `{ session }` — updated session state.

#### `GET /api/grammar-quiz/session/language/:language` — Get current grammar quiz session

Returns the in-progress or completed grammar quiz session, or `404` if none exists.

**Response:** `GrammarQuizSession` object.

---

### Combined Quiz

Merged word + grammar quiz. Each domain is ordered internally by its group weights, then the two streams are merged by `domainWeights` (proportional draw; a weight of 0 excludes that domain).

The shared factory registers four independent session variants:

| Prefix | UI name | `combined_quiz_sessions` doc key | Pool |
|---|---|---|---|
| `/api/combined-quiz` | Group A Quiz | `language` | Selected category-A groups |
| `/api/mixed-quiz` | Group A+B quiz (Chinese home-page entry) | `${language}__mixed` | Fixed selected A pool plus every live B group |
| `/api/import-quiz-a` | Article Group A quiz | `${language}__importA` | Explicit article item IDs |
| `/api/import-quiz-b` | Article Group B quiz | `${language}__importB` | Explicit article IDs intersected with B membership |

The standalone `/api/group-b-quiz` API is removed; old frontend `/group-b-quiz`
bookmarks redirect to `/mixed-quiz`. Old `__groupB` documents are not deleted.
The handlers share endpoint shapes, but mixed sessions enable `liveGroupB` and
resolve group categories **server-side**. Explicit IDs, subgroup selection and
flags cannot narrow their B pool. Overlap is assigned to B before A.

#### `POST /api/combined-quiz/start` — Start a combined quiz session

**Body:**
```json
{
  "language": "chinese",
  "domainWeights": { "word": 3, "grammar": 1 },
  "word": { "groupIds": ["g1"], "groupWeights": { "g1": 2 } },
  "grammar": { "groupIds": ["gg1"], "groupWeights": { "gg1": 1 } }
}
```

All fields except `language` are optional. The `word` filter additionally accepts `topics` and `levels` (same semantics as `POST /api/quiz/start`).

The mixed quiz also sends `mixWeights` — the A:B ratio, each category's own word:grammar
ratio, and the original per-group inputs:

```json
"mixWeights": {
  "category": { "A": 2, "B": 1 },
  "domain": { "A": { "word": 3, "grammar": 1 }, "B": { "word": 1, "grammar": 2 } },
  "groups": { "word": { "wg1": 0.5, "wg2": 4.5 }, "grammar": { "gg1": 2 } }
}
```

For mixed sessions, the server uses `mixWeights` to rebuild effective domain and
group weights whenever the B pool changes. The client also folds these inputs for
its form, but the server is authoritative: every B subgroup's raw weight becomes 1.
The optional `groups` maps retain original A subgroup inputs.
`PUT /session/language/:language/weights` accepts `mixWeights` and replaces it wholesale.

The mixed session additionally stores `mixedScope: { version: 1, wordA, grammarA }`.
Those maps capture the chosen A membership, including overlap with B. On start,
in-progress resume and weight changes, the server reads current B groups and live
item documents, reconciles pending questions and recalculates totals. Existing
in-progress sessions reconstruct this scope on first resume; no bulk migration is
required. See [Live Group B](docs/live-group-b-quiz.md) for the full rules.

**Response:** `201` with `CombinedQuizSession`. Questions are a `kind`-discriminated union: word questions are lightweight `{ kind: "word", wordId, term }`; grammar questions are stored inline.

**Hydration has no endpoint of its own here.** Word payloads are identical to the word quiz's, so all four variants hydrate through the shared `POST /api/quiz/hydrate/:language` (body `{wordIds}`), and grammar items through `POST /api/grammar/:language/items/batch`. Hydration is **by id, not by session position**: a session's order changes constantly (retry re-queues, resume reweighting, mid-session weight edits) and mixed-session membership can also change on resume. An ID-keyed cache can reuse existing payloads while fetching newly admitted IDs.

#### `POST /api/combined-quiz/answer` — Submit an answer

**Body:** `{ "language": "...", "kind": "word" | "grammar", "refId": "<wordId | grammarId>", "correct": true }` — dispatches to word vs grammar progress; wrong answers wait until the next sitting; they are not repeated before End session.

**Response:** `{ session }` — updated session state.

For `/api/mixed-quiz/answer`, the client also sends `startedAt`, a UUID `operationId`,
and optional `removeFromGroupB`. Grading, B removal and progress commit atomically;
a repeated operation does not grade twice. Removal + Wrong retains the item as A
for this session, including unselected A homes. Removal + Correct leaves no pending
copy. Wrong uses the regular weighted draw in the next sitting, after a mid-quiz review completes.

`POST /api/mixed-quiz/remove-from-b` accepts
`{ language, kind, refId, startedAt, operationId }` to commit a marked removal when
ending a sitting without grading. It preserves the pending item as A and does not
increment progress. These operations do not permanently exclude an item from later
new A quizzes. See [mixed quiz behavior](docs/live-group-b-quiz.md).

#### `GET /api/combined-quiz/session/language/:language` — Get current combined quiz session

Returns the in-progress or completed session (unanswered tail reweighted per-domain and re-merged), or `404` if none exists. For `/api/mixed-quiz`, an in-progress session first reconciles
its live B scope; answered history stays intact. Completed sessions are not expanded.

#### `PUT /api/combined-quiz/session/language/:language/weights` — Adjust weights

Accepts `domainWeights`, `wordGroupWeights`, `grammarGroupWeights`, `mixWeights`
and `correctWeight`, and returns the updated session. Random-order article sessions
reject weight changes. Mixed sessions reconcile B membership and normalize B subgroup
weights before reordering the pending tail. A zero-weight bucket excludes new questions;
already pending questions remain in the tail.

---

### Grammar Progress

#### `GET /api/grammar-progress/:language` — Get grammar progress for all components

**Response:**
```json
{
  "language": "chinese",
  "components": {
    "grammar-001": {
      "timesSeen": 3,
      "timesCorrect": 2,
      "correctRate": 0.67,
      "lastReviewed": "2026-03-08T12:00:00.000Z",
      "streak": 1
    }
  }
}
```

#### `DELETE /api/grammar-progress/:language` — Reset grammar progress for a language

**Response:** `204 No Content`

---

### Translation

#### `POST /api/translation/translate` — Translate and analyze text

Runs the two-step pipeline: a structural decomposition (MINI model, source-language-specific prompt) followed by parallel translation per target language (FULL model). Results are saved to Firestore.

**Body:**
```json
{
  "sourceLanguage": "zh",
  "sourceText": "今天天气很好",
  "targetLanguages": ["en", "ja", "ko"],
  "context": "casual chat between close friends"
}
```

`sourceLanguage` and entries in `targetLanguages` accept ISO 639-1 codes: `en`, `ja`, `ko`, `zh`. `context` (optional, max 2000 chars) describes the situation/register of the text — it biases word-sense, tone, politeness/honorific level, and pronoun choices in the translation step, and is saved on the resulting `TranslationEntry.context`.

**Response:** `TranslationEntry` — each result contains a schema-based sentence analysis with per-component breakdown (surface form, reading, base form, part of speech, meaning, explanation). Reading values (furigana/pinyin) are only populated when the source text contains CJK characters.
```json
{
  "id": "abc123",
  "sourceText": "今天天气很好",
  "targetLanguages": ["en", "ja"],
  "results": [
    {
      "language": "en",
      "analysis": {
        "inputText": "今天天气很好",
        "sentences": [
          {
            "sentenceId": "s1",
            "text": "今天天气很好",
            "components": [
              {
                "componentId": "c1",
                "surface": "今天",
                "baseForm": "今天",
                "reading": "jīntiān",
                "partOfSpeech": "noun",
                "meaning": "today",
                "explanation": "Time noun indicating the current day"
              }
            ]
          }
        ]
      }
    }
  ],
  "createdAt": "2026-03-28T12:00:00.000Z"
}
```

#### `POST /api/translation/translate-stream` — SSE streaming translate

Same body as `/translate`, plus an optional `decomposition` field: the decomposition JSON string from a previous `decompose-result` event. When it is present and valid for the same text, step 1 is skipped entirely — no `decompose-start`/`decompose-chunk` events are emitted and `decompose-result` echoes the provided value immediately (used by the frontend to make regeneration fast). Returns an SSE stream so the frontend can render the decomposition and per-language translations as they arrive. Events:

- `decompose-start` — `{}`
- `decompose-chunk` — `{ chunk: string }` — raw JSON token from the decomposition LLM call
- `decompose-result` — `{ decomposition: string }` — full parsed decomposition payload
- `start` — `{ language: string }` — emitted once per target language before its translate call begins
- `chunk` — `{ language: string, chunk: string }` — raw JSON token from a per-language translate call
- `result` — `{ language: string, result: TranslationResult }` — final merged result for one language (also emitted on per-language failure with `result.error`)
- `done` — `TranslationEntry` — full saved entry (id may be a `pending-*` placeholder; the entry is persisted in the background)
- `error` — `{ message: string }` — fatal pipeline error

The stream sends `:keep-alive` comments every 15 seconds to defeat proxy idle timeouts.

#### `GET /api/translation/history` — Get translation history

| Query Param | Type   | Default | Description                          |
| ----------- | ------ | ------- | ------------------------------------ |
| `page`      | number | 1       | Page number                          |
| `limit`     | number | 20      | Items per page                       |
| `language`  | string | —       | Filter by target language (optional) |

**Response:** `{ entries: TranslationEntry[], total: number }`

#### `DELETE /api/translation/history` — Clear translation history (optional `?language=` filter)

**Response:** `{ ok: true }`

#### `DELETE /api/translation/history/:id` — Delete single translation entry

**Response:** `{ ok: true }`, or `404` if not found.

---

### Speaking & Writing

LLM-powered text correction for speaking and writing practice. One session per language, with a history of corrections within each session. Uses language-specific system prompts and use-case instructions from Firestore `config/speaking_writing` (migrated from `backend/DB/speaking&writing/`) and the FULL OpenAI model.

#### `POST /api/speaking-writing/correct` — Submit text for correction

**Body:**
```json
{
  "language": "en",
  "mode": "speaking",
  "useCase": "professional",
  "inputText": "I goed to the store yesterday and buyed some foods."
}
```

`language` accepts ISO 639-1 codes: `en`, `ja`, `ko`, `zh`. `mode` is `"speaking"` or `"writing"`. `useCase` depends on mode:
- Speaking: `professional`, `casual`, `presentation`, `interview`
- Writing: `academic`, `social`, `email`, `creative`

The system prompt is assembled from a base prompt (per language) + a use-case context block (per mode/useCase/language) appended at the end.

**Response:** `SpeakingWritingSession` — the session with the new correction appended. Corrections are structured per-sentence:
```json
{
  "sessionId": "en",
  "language": "en",
  "mode": "speaking",
  "useCase": "professional",
  "startedAt": "2026-03-29T12:00:00.000Z",
  "status": "in-progress",
  "corrections": [
    {
      "inputText": "I goed to the store yesterday and buyed some foods.",
      "result": {
        "sentences": [
          {
            "original": "I goed to the store yesterday and buyed some foods.",
            "corrected": "I went to the store yesterday and bought some food.",
            "corrections": [
              {
                "original": "goed",
                "corrected": "went",
                "explanation": "\"Go\" is an irregular verb. The past tense is \"went\", not \"goed\".",
                "severity": "error"
              }
            ]
          }
        ],
        "overallFeedback": "Good sentence structure. Focus on irregular verb forms."
      },
      "createdAt": "2026-03-29T12:00:00.000Z"
    }
  ],
  "currentIndex": 0
}
```

#### `POST /api/speaking-writing/correct-stream` — SSE streaming correction

Same body as `/correct`. Returns an SSE stream with events:
- `start` — `{}` — emitted once before streaming begins
- `chunk` — `{ chunk: string }` — raw JSON token from LLM
- `done` — `SpeakingWritingSession` — final session with parsed result appended
- `error` — `{ message: string }` — emitted on pipeline failure

#### `GET /api/speaking-writing/session/:language` — Get current session

Returns the speaking/writing session for the given language, or `null` (200) if none exists.

**Response:** `SpeakingWritingSession` object or `null`.

#### `DELETE /api/speaking-writing/session/:language` — Delete session

**Response:** `{ ok: true }`, or `404` if not found.

---

## Frontend

Study controls use 44 px minimum targets, with 48 px Reveal and grade buttons.
Library cards and action rows wrap at narrow widths. Forms keep their actions below
scrollable fields, and quiz actions stay within reach while you read a long answer.

React 19 single-page application for taking vocabulary and grammar quizzes. Built with Vite 6 and styled with Tailwind CSS 4. Supports Japanese, English, and Korean UI (default English) via a custom i18n context (no external library). App-wide settings — language display order, active UI languages, displayed definition/example translation languages, smart-add defaults (`defaultAddWordLanguage`, `defaultDefinitionLanguage`), speaking/writing defaults (`defaultCorrectionMode`, `defaultSpeakingUseCase`, `defaultWritingUseCase`), translation defaults (`defaultTranslationSourceLanguage`, `defaultTranslationTargetLanguages`), and `showKoreanHanja` (Chinese-only toggle for the 🀄 Korean hanja section) — are managed via a SettingsContext persisted to localStorage.

The English study card opens the vocabulary library at `/english/vocabulary`.
`/en` and existing English browse bookmarks resolve to the same library.
Choose **Vocabulary quiz** to practice saved words and phrases at `/english/quiz`.
The library supports browse/search, add, edit and delete. Each word can have
multiple definitions with their own examples. The app, ChatGPT and Claude
use the same English entry contract. See
[English vocabulary and cutover](docs/english-vocabulary.md).

### Screens / Views

| View                    | Description                                                                                                        |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------ |
| **Dashboard**           | Main layout at `/:language/*`. Each view has its own URL sub-path (`/browse`, `/quiz`, `/grammar`, `/grammar-quiz`, `/translation`, `/speaking-writing`) so page refresh stays on the current view. Header shows "Back" button on sub-paths (returns to `/:language`) and "← Languages" on the language home. Quiz and grammar-quiz sub-paths auto-recover the active session on mount and redirect home if none exists. Includes settings gear, dynamic UI language toggle. |
| **SettingsModal**       | Settings modal with sections for (1) drag-and-drop language display order reordering via @dnd-kit, (2) active UI language checkboxes, (3) displayed definition / example translation language checkboxes (display-only — generation always covers all four), (4) smart-add defaults (`defaultAddWordLanguage`, `defaultDefinitionLanguage`), (5) speaking/writing defaults (`defaultCorrectionMode`, `defaultSpeakingUseCase`, `defaultWritingUseCase`), (6) translation defaults (`defaultTranslationSourceLanguage`, `defaultTranslationTargetLanguages`), and (7) a `showKoreanHanja` checkbox — visible only when the active language is Chinese — that toggles the 🀄 Korean hanja section in word cards and quiz answers. Persisted to localStorage. |
| **QuizTaking**          | Active quiz interface — displays the current term, and after revealing the answer shows all definitions, transliteration, and example sentences with RubyText annotations. When `showKoreanHanja` is enabled and the word has `hanjaReadings`, a 🀄 Korean Hanja section is shown above the definitions. Wrong answers are deferred until the next sitting after End session and review. Question payloads are prefetched by ID: 24 words in the first request, then background chunks of 150. Each card waits for its own payload. Supports resuming from where the user left off. |
| **WordList**            | Paginated word browsing with search, topic/level/group filters, progress badges, and expandable word details with pinyin displayed via RubyText. Accepts `refreshSignal` (silently re-fetches on change — also re-runs `refreshExistingTerms` on the expanded word so queued segment chips flip to ✓), `onQueue` (enables queue mode in its embedded SmartAddWordModal; segment chip "+" clicks also route through this queue, serializing them instead of firing concurrent HTTP requests), and `pendingTerms` (Set from `useWordQueue`; chips whose term is in-flight show amber "⋯" and are disabled). Expanded details show the first 3 definitions and first 3 examples by default; a "show more / show less" toggle appears when there are additional entries. Segment buttons show amber "⋯" while the activation check is in-flight or the term is queued, green "✓" when already in the DB, and blue "+" when addable; on expand, any segments found in `word_index` without a `seg.id` are patched locally and persisted via `sync-segment-links`. When clicking a segment "+" button fails (e.g. LLM error), a red error toast appears bottom-right for 3 seconds with the actual backend error message. When `onJumpToWord` fires from an embedded `SmartAddWordModal`, the list filters/expands to the target word and opens it in `WordFormModal` edit mode (passing `onQueue`/`pendingTerms`/`refreshSignal` through). |
| **SmartAddWordModal**   | Modal to add a word with LLM auto-filling missing fields. Only `term` is required; the LLM generates transliteration, definitions, examples (with translations), and — for Chinese — pinyin segments per example. The LLM **always** generates definitions and example translations in all four supported languages regardless of settings; the settings only control which subset is **displayed** (`displayDefinitionLanguages`, `displayExampleTranslationLanguages`) and which language each form field is **pre-filled** with (`defaultAddWordLanguage` for the outer Language radio, `defaultDefinitionLanguage` for the first definition row). Note that the modal exposes two independent language fields — the outer "word language" (sent as the `:language` route parameter, backend full-name format) and per-row "definition language" (ISO code, used as the key in `definitions[].text`) — easy to confuse. Duplicate detection: shows "⚠ Already in DB" if the term is already in Firestore; shows "⏳ Already queued" (amber) and disables the submit button if the term is in `pendingTerms` (queued but not yet written). For Chinese, uses inline debounced `checkTerms` + `smartAddWord` to show WorldList-style `rounded-full` pill buttons for each addable segment on space-split example sentences; when `onQueue` is provided, segment chip additions route through the queue (amber "⋯" queued state, `checkTerms` re-runs on `refreshSignal`). When the `onQueue` prop is provided the modal enters **queue mode**: clicking Save enqueues the word instantly (no blocking LLM wait), flashes "✓ Queued", then resets the form so the user can add the next term immediately. Also accepts optional `pendingTerms?: Set<string>` and `refreshSignal?: number` to enable the queued-duplicate detection and chip re-checks. |
| **LanguageSelectModal** | Modal to pick the target language when starting a new quiz. Lists languages fetched from the API.                  |
| **LevelSelectModal**    | Modal to select proficiency levels (e.g., HSK1-4–HSK7-9) for filtering. (No longer used in the quiz start flow — levels are now inside QuizFilterModal.) |
| **QuizFilterModal** | Word quiz setup with Group A selection, subgroup weights and an optional already-correct weight; also supports worksheet generation. |
| **GroupPickerModal**    | Modal for managing word group membership. Lets users create, rename, and delete groups, and toggle which groups a set of words belongs to. Used from WordList's "Manage Groups" button and per-word "Add to Group" action. |
| **WordFormModal**       | Modal for adding or editing a word manually with all fields. For Chinese, uses inline debounced `checkTerms` + `smartAddWord` to show WorldList-style `rounded-full` pill buttons for each addable segment on space-split example sentences. Accepts optional `onQueue?`, `pendingTerms?`, and `refreshSignal?` props — when `onQueue` is provided, segment chip additions route through the queue (amber "⋯" queued state driven by `pendingTerms`) instead of calling `smartAddWord` directly; `checkTerms` re-runs on `refreshSignal` so chips flip to ✓ after the word commits. |
| **GrammarList**         | Browse grammar items with search, level/group filters, and inline edit/delete. Example translations render per-language (filtered by the grammar definition-language display setting) when stored as multi-language objects. |
| **GrammarFilterModal**  | Modal to select grammar groups and question count before starting a grammar quiz. |
| **GrammarQuizTaking**   | Grammar quiz flashcard UI — displays an example-sentence translation (multi-language translations filtered by the grammar definition-language display setting), reveals the answer, and allows self-grading (correct/incorrect). |
| **GrammarFormModal**    | Modal for adding or editing grammar items with statement (required), descriptions, related words, and examples. New description rows default to the server-persisted grammar default definition language (`GET /api/grammar/settings`, cached across mounts). |
| **StudyQuizModal**      | Unified quiz setup modal with word / grammar / combined tabs. The combined tab (`CombinedQuizFilterModal`) has word-vs-grammar domain-weight inputs plus per-group weights on both sides; a domain weight of 0 excludes that domain. |
| **CombinedQuizTaking**  | Combined quiz UI — renders each question by `kind`, using shared ID-based prefetch caches for words and grammar. Saved session reviews retain their shuffled order and confirmed position. |
| **TranslationView**    | Translation/analysis UI. Input text plus an optional context/situation field (register, politeness, word-sense hints), select the source language (target = active study language), get schema-based sentence decomposition with per-component analysis. Passage translations render live while the response streams; regenerating unchanged text replays the cached decomposition so step 1 is skipped. Reading column (furigana/pinyin) shown only when source text contains CJK characters. Per-language regenerate buttons during streaming for stuck translations. History persisted to Firestore (including the context used) with previous/next navigation. |
| **SpeakingWritingView** | Text correction UI. Select correction language (EN/JA/KO/ZH), choose speaking or writing mode with use-case context (professional/casual/presentation/interview or academic/social/email/creative), submit text for SSE streaming LLM correction. Displays per-sentence corrections with severity badges (error/improvement/style), and overall feedback. Previous/next navigation between corrections within a session. Sessions persisted to Firestore for resume. |
| **Home Page (EmptyState)** | Home sections follow `sectionOrder` in `settings/defaults.ts`. Group A setup is available for every study language; the mixed A+B home entry is currently Chinese-only. Resume buttons recover unfinished tests and active saved reviews. Expression quizzes are available for non-Chinese study languages. |

### API Integration

- **`api/client.ts`** — Generic `fetchJson<T>()`, `postJson<T>()`, `putJson<T>()`, and `deleteRequest()` utilities wrapping the Fetch API. On non-ok responses, the response body is read and included in the thrown error so callers receive the backend's actual message (e.g. "Failed to generate word data") rather than a generic HTTP status string.
- **`api/quiz.ts`** — `getCurrentSession(language)`, `startQuiz(opts)`, `hydrateQuizQuestions(language, wordIds)`, and `answerQuestion(opts)`.
- **`api/vocab.ts`** — `getWords(language, filters?, page?, limit?)`, `getFilters(language)`, `updateWord(language, wordId, updates)`, `deleteWord(language, wordId)`, `checkTerms(language, terms[])`, `smartAddWord(language, data)` (the LLM always generates definitions and example translations in all four supported codes — the client passes only `term`, optional anchor `definitions`, optional `transliteration`/`topics`/`examples`/`level`).
- **`api/grammar.ts`** — `getGrammarItems(language, filters, page, limit)`, `createGrammarItem(language, item)`, `smartAddGrammarItem(language, item)`, `updateGrammarItem(language, grammarId, updates)`, `deleteGrammarItem(language, grammarId)`, `getGrammarSettings()` / `updateGrammarSettings(defaultDefinitionLanguage)`, group CRUD (`getGrammarGroups`, `createGrammarGroup`, `renameGrammarGroup`, `deleteGrammarGroup`, `modifyGrammarGroupMembers`), `startGrammarQuiz(opts)`, `answerGrammarQuestion(opts)`, `getCurrentGrammarSession(language)`, `getGrammarProgress(language)`, `resetGrammarProgress(language)`.
- **`api/combined-quiz.ts`** — `startCombinedQuiz(opts, variant?)`, `answerCombinedQuestion(opts, variant?)`, `getCurrentCombinedSession(language, variant?)`, `updateCombinedQuizWeights(language, weights, variant?)`. Every function takes a trailing `variant?: "combined" | "mixed" | "importA" | "importB"` that selects the route prefix; there is deliberately no hydration helper here (words go through `hydrateQuizQuestions` in `api/quiz.ts`, grammar through `getGrammarItemsByIds` in `api/grammar.ts`).
- **`api/translation.ts`** — `translate(sourceLanguage, sourceText, targetLanguages, context?)`, `translateStream(sourceLanguage, sourceText, targetLanguages, callbacks, signal?, options?)` (options: `context` situation hint, `decomposition` replay to skip step 1), `getTranslationHistory(page, limit)`, `deleteTranslationHistory()`, `deleteTranslationEntryById(id)`.
- **`api/speaking-writing.ts`** — `submitCorrection(language, mode, useCase, inputText)`, `submitCorrectionStream(language, mode, useCase, inputText, callbacks, signal?)`, `getSpeakingWritingSession(language)`, `deleteSpeakingWritingSession(language)`.
- **Dev proxy:** Vite proxies `/api/*` to `http://localhost:3000` so the frontend dev server can reach the backend.

### Internationalization

- Context-based (`i18n/context.tsx`): `I18nProvider` + `useI18n()` hook.
- Translation keys defined in `i18n/translations.ts` for Japanese, English, and Korean. Default UI language is English.
- Type-safe keys via the `TranslationKey` type. Supported UI languages exported as `uiLanguages` array (`en`, `ja`, `ko`). Which languages appear in the header is controlled by `settings.activeUiLanguages`.

### State Management

React hooks (`useState`, `useEffect`) + Context API (`I18nProvider` for UI language, `SettingsProvider` for app settings). No external state library. Settings are persisted to `localStorage("appSettings")`.

### Styling

Tailwind CSS 4 utilities share the [study theme and responsive controls](frontend/src/index.css).
[Mathematics](frontend/src/math/math.css) and [LEET](frontend/src/leet/leet.css) use the same theme.
The [study interface guide](docs/study-interface.md) describes the web and
iPhone layouts and links to the checked Browse and LEET reading fixtures.

---

## Data Storage

Production data is stored in **Google Cloud Firestore** (database: `vocab-database`).

| Firestore Collection | Contents                                              |
| -------------------- | ----------------------------------------------------- |
| `languages`          | Language metadata (word count, topics)                 |
| `words`              | Vocabulary words (one document per word), including optional `addedToGroupAAt` / `addedToGroupBAt` membership-activity timestamps |
| `example_sentences`  | Normalized example sentences shared across words (id, sentence, translation, segments, language, ownerWordId); words reference these via `exampleIds` and `appearsInIds` arrays |
| `example_sentence_index` | Dedup lookup by sentence text (composite key: `{language}_{sha256(sentence).slice(0,16)}` → exampleId) |
| `id_maps`            | Term → word ID mappings and next ID counter            |
| `progress`           | Per-word progress (times seen, correct rate)            |
| `word_index`         | Fast term → {id, level, transliteration} lookup (composite key: `{language}_{term}`) |
| `word_groups`        | User-defined word groups per language (id, language, name, wordIds[], createdAt, `order?`, `category?: "B"`); used to scope quiz and word list. `order` is the category-A priority (highest first); absent `category` means A |
| `quiz_sessions`      | One word quiz session per language (keyed by language name)  |
| `grammar_chapters`   | Grammar chapter metadata (per language)               |
| `grammar_items`      | Grammar items (statement + multi-language descriptions, `exampleIds` into `example_sentences`) |
| `grammar_progress`   | Per-component grammar progress                        |
| `grammar_quiz_sessions` | One grammar quiz session per language              |
| `combined_quiz_sessions` | Word+grammar quiz sessions, keyed `language` (Group A), `${language}__mixed`, `${language}__importA` and `${language}__importB` — four active variants per language. Mixed sessions store `mixedScope` and authoritative `mixWeights`; old `__groupB` documents are unused. Word questions stored slim; re-hydrated by id via `POST /api/quiz/hydrate/:language` |
| `translation_history`  | Translation/analysis entries with structured LLM results (including the optional user context) |
| `speaking_writing_sessions` | One speaking/writing correction session per language |
| `expression_recall_sessions` | One expression **recall** (flashcard) quiz session per language. The LLM-graded expression *writing* quiz is not here — it is a subfield of `speaking_writing_sessions`. |
| `config`               | App configuration (`config/llm` for the OpenAI API key and tier-default models, `config/llm_models` for the model catalog and per-feature assignments, `config/speaking_writing` for prompts/schemas/use-cases, `config/translation` for prompts/schemas, `config/vocabulary` for smart-add and segmentation prompts/schemas, `config/grammar` for grammar smart-add prompts/schemas, `config/grammar_settings` for the grammar default definition language) |
| `token_usage`          | Individual LLM call logs with token counts                |
| `token_usage_daily`    | Daily aggregates by model                                 |
| `archive_backups`      | Cold archive of pre-migration backup word/grammar data — **never read by the app** (chunked subcollections for large files) |
| `archive_originals`    | Cold archive of the original HSK files by date folder — **never read by the app** (chunked subcollections for large files) |

**Firestore is the source of truth for words and grammar**; nothing is uploaded
from the local repository any more, and `backend/DB/word/` is empty. What remains
under `backend/DB/` is config the app does read — prompts and schemas
(`speaking&writing/`, `translation/`, `vocabulary/`, `grammer/`, `import/`), pushed
with `./deploy.sh … --prompts` — plus the `backup/` and `original/` archives, which
only the standalone `migrate-db-config-to-firestore.ts --archives` touches.

## Configuration

| Variable              | Default          | Description                        |
| --------------------- | ---------------- | ---------------------------------- |
| `PORT`                | `3000`           | Server listening port              |
| `HOST`                | `0.0.0.0`       | Server listening address           |
| `FIRESTORE_DATABASE_ID` | `vocab-database` | Firestore database ID            |
| `OPENAI_API_KEY`       | —                | OpenAI API key (falls back to Firestore `config/llm`) |
| `OPENAI_MODEL_MINI`    | —                | Default model for fast tasks such as smart-add and segmentation (falls back to Firestore `config/llm`; overridden by `config/llm_models` if set there) |
| `OPENAI_MODEL_FULL`    | —                | Default model for translation/analysis and speaking/writing (falls back to Firestore `config/llm`; overridden by `config/llm_models` if set there) |
| `OPENAI_MODEL_FALLBACK` | —               | Optional one-time fallback used only when the selected model is unavailable or inaccessible |
| `FIRESTORE_PROJECT`    | —                | Google Cloud project ID (required for Firestore in deployed environments) |
| `FIRESTORE_EMULATOR_HOST` | —             | Unset = real Firestore. Set automatically by the local entrypoints (`dev:local`, `seed:load`, docker compose) to route all Firestore clients to the emulator. Never put it in `.env` — the deploy config-upload scripts read that file and must reach production |
| `GOOGLE_CLIENT_ID`     | —                | OAuth 2.0 client ID (falls back to Firestore `config/auth`) |
| `GOOGLE_CLIENT_SECRET` | —                | OAuth 2.0 client secret (falls back to Firestore `config/auth`) |
| `OAUTH_REDIRECT_URI`   | —                | Must match a registered redirect URI exactly; cannot be inferred from the request |
| `SESSION_SECRET`       | —                | HMAC key for the session cookie; must be identical across instances |
| `ALLOWED_EMAILS`       | —                | Comma-separated sign-in allowlist |
| `ALLOWED_ORIGINS`      | (see `index.ts`) | Comma-separated CORS origin allowlist |

## Authentication (Google OAuth)

The app is gated behind Google sign-in, restricted to an email allowlist. There is no
per-user data — everyone who is allowed in shares one dataset — so the allowlist is the
whole access-control model.

**Auth is off until `config/auth` exists in Firestore.** A missing document means "never
configured" and the app serves as it always did; a *failed read* is treated as unknown and
the backend refuses to start rather than silently exposing the API.

### One-time setup

1. Create an OAuth 2.0 Client ID (**Web application**) in the
   [Credentials console](https://console.cloud.google.com/apis/credentials?project=vocab-trainer-490014)
   for project `vocab-trainer-490014`, with these **Authorized redirect URIs**:

   ```
   https://vocab-trainer-frontend-olncevthqa-an.a.run.app/api/auth/callback
   https://vocab-trainer-frontend-839843597381.asia-northeast1.run.app/api/auth/callback
   http://localhost:5173/api/auth/callback
   ```

   Leave **Authorized JavaScript origins** empty — this is the server-side authorization-code
   flow. The URIs point at the *frontend* service because nginx reverse-proxies `/api/`, which
   keeps the session cookie first-party to the SPA origin.

2. Supply the client ID and secret. The migration script resolves them in this order —
   **flags → `.env`/environment → interactive prompt**, so no hand-editing is required:

   ```bash
   # Prompts for both, then saves them to .env so it never asks again
   cd backend && npx tsx scripts/migrate-auth-config-to-firestore.ts

   # Or pass them non-interactively
   cd backend && npx tsx scripts/migrate-auth-config-to-firestore.ts \
     --client-id=...apps.googleusercontent.com --client-secret=GOCSPX-...
   ```

   With no terminal attached (CI, piped stdin) it exits 1 with instructions rather than hanging.
   `OAUTH_REDIRECT_URI`, `SESSION_SECRET` and `ALLOWED_EMAILS` are optional — the script defaults
   them and generates a session secret on first run, preserving it afterwards.

3. Deploy with the `--auth` flag, which uploads the config **and** rolls a new revision
   (config is read at boot, so a Firestore write alone does not activate it):

   ```bash
   ./deploy.sh --auth
   ```

   Run from an interactive terminal, this prompts for the credentials the first time.

To add or remove a user, change `ALLOWED_EMAILS` and re-run the same command. The allowlist is
re-checked on every request, so removing an address revokes that person's live session.

## Docker

Both app Dockerfiles use **Node 24 Alpine** with multi-stage builds to keep images small.

| Service     | Port | Description                                          |
| ----------- | ---- | ---------------------------------------------------- |
| `firestore` | 8080 | Firestore **emulator** (`google-cloud-cli:emulators` image) — the backing store for every local run; data is in-memory |
| `backend`   | 3000 | Multi-stage build → `node dist/index.js` (production deps only); compose points it at the emulator |
| `frontend`  | 5173 | Multi-stage build → Nginx Alpine serves static assets, proxies `/api/` to backend |

`docker compose up --build` runs the full stack against the emulator and never
touches production. See [Local Development & Verification](#local-development--verification) for the workflow.

### Source reader and contextual explanations

The iPhone app can receive screenshots or selected text through Shortcuts. In
Chinese → External sources → Read from a screen, images open a passage selector after on-device OCR. Tap passages to select or
deselect them, check the editable text, then press **Analyze selected text**. Only
that passage is sent. Shared or pasted text opens the ordinary external-source input form,
with the received text ready to edit and destination groups available before analysis.
Its results use the ordinary full-text review, without a capture-specific source panel
or an automatically opened sentence explanation. Text buttons appear on the
captured still image inside Vocab Trainer. See the [screen reading guide](docs/screen-reading-import.md)
for Control Center setup, supported OS versions and device checks still required.

Sentence explanations now include meaningful clauses/phrases before word and grammar
details. Tapping a unit's word or pattern opens its existing detail and registration
controls. Older explanations remain readable; explicitly update them to add meaningful
parts. Original text, library registrations and group membership are retained.

New and resumed source reviews open in **Full text** mode. Tap a word for its
contextual reading and meaning; tap the sentence background or its ↗ button for
sentence structure, constructions and their elements. Both reading modes expose
Group A/B registration controls; **Sentence mode** also provides inline editing.
An unselected B destination leaves its button disabled with a destination hint.
Chinese article pinyin visibility remains a display preference; construction details
always show available Chinese readings and flag missing legacy readings.

The default-on boundary display distinguishes word underlines from dotted fixed
grammar underlines. Selecting a word highlights linked construction elements;
related-pattern buttons switch the construction. Variable slots use separate colors
and labels below their source phrases. Word details show meaning and usage before
related grammar, with the full structure and roles available in an expandable section.

New analysis distinguishes each occurrence, including different uses of the same
spelling in one sentence. Verified fixed function elements may be omitted from
separate registration rows when their grammar explanation covers them; content
words inside construction slots remain candidates. Existing articles remain readable.
**Explain this sentence / Update explanation** returns only the selected sentence's
details; the browser incorporates them and saves through the existing autosave flow.
For unmanaged analyses, that incorporation can add construction candidates, refresh
fixed-element links and hide separate unedited word candidates covered by fixed grammar.
Analyses marked `candidatesManaged` by revision/conversion operations skip that candidate
reconciliation. Dictionary entities and group assignments are not rewritten.

Initial analysis uses compact contextual readings/glosses in a durable server job.
Short sources are sent together; longer sources are grouped at complete sentence
boundaries (currently a 600 UTF-16-character target, not a hard cut). A long sentence
stays intact. Detailed syntax is generated when a sentence is first selected, then
saved for reuse. Older articles retain their explicit **Explain this sentence** button.

Acceptance returns HTTP 202 without waiting for the LLM. The browser receives
SSE progress snapshots, with short status polling as a fallback after network failures.
The progress bar measures **saved original characters**, not generated output length.
The current part shows response waiting, generation, validation and saving stages,
attempt count, elapsed time, time since the last model output and generated output
character count. Automatic retries show a countdown. Unvalidated output never counts
as saved work. Worker streaming progress is coalesced about every three seconds;
no model text is written to telemetry. SSE reconnects from the latest durable snapshot
and closing a connection never stops the worker. Returning to the list or
closing the page leaves the job running. **Pause after the current part** saves the
current result before pausing; **Continue analysis** resumes unfinished work.
Active jobs cannot be edited or registered until paused. Existing edits, registrations
and Group A/B destinations are retained. Concurrent resume requests attach to the same
job rather than issuing another LLM call. Old partial sources migrate on resume without
rewriting their saved fragments. Their original pending chunks remain compatible.

Cloud Tasks invokes an OIDC-authenticated worker, with a 540-second LLM deadline,
a 600-second task deadline and at most three automatic LLM attempts per part.
Firestore leases prevent concurrent generation, saved results avoid generation after
an apply-only failure, and a minute-based Cloud Scheduler reconciles stranded work.
There is no exactly-once billing guarantee if a process dies before saving an external
model response. Completed/cancelled job payloads are cleaned after seven days.

Source input is limited to 8,000 characters, and the saved session has a conservative
900,000-byte budget below Firestore's document limit. Dense articles can still
exceed that budget; saved parts remain available and the remaining source should be
imported separately. Partial or rewritten analysis is rejected before committing.
The legacy streaming endpoint asks cached clients to reload for sources over 600
characters. Its terminal errors are preserved even if the connection fails afterward.

New-word registration supplies the original sentence and contextual meaning to
smart-add. Supplied senses retain their multilingual alignment; additional senses
need an explicit stable distinction and contrasting example. Paraphrases alone do
not create extra senses. Registering an existing word only adds the selected group
membership; its dictionary definitions are not rewritten.

Import prompts/schema and vocabulary smart-add prompts/schema ship with
`./deploy.sh --prompts` when those files change. The resumable analysis flow uses
the existing prompt configuration with a compact runtime schema and needs only
a code deployment after one-time queue setup. No session or dictionary bulk migration is required.

One-time durable import infrastructure setup (explicitly creates/updates the queue,
service account, scheduler and backend environment):

```bash
npx --prefix backend tsx backend/scripts/setup-import-jobs.ts vocab-trainer-490014 asia-northeast1
```

Normal deploys validate these prerequisites and preserve their environment settings.
Local Compose includes a separate emulator-only `import-worker`; `./local.sh dev`
and `./local.ps1 dev` start that worker too. Internal HTTP worker routes reject local
network calls; the local process invokes the same job functions directly.
See [the source implementation and verification record](docs/external-source-implementation-audit.md).

Explicit emulator regression suite (mock LLM; requires a running emulator):

```bash
npm run test:import:emulator --prefix backend
```

The suite uses an isolated `demo-import-jobs` project and never rewrites local seed data.

With the local Docker stack running, a small real-LLM smoke test also verifies
streamed generation and completion through nginx. It deletes its dedicated source
and does not register library items:

```bash
npx --prefix backend tsx backend/scripts/smoke-import-jobs.ts http://localhost:5173 --progress
```

### Chinese External Sources

Paste Chinese text, confirm screen or Safari capture, or ask ChatGPT or Claude to
“Save this article in Chinese External Sources.” Chat clients supply their analysis
through `create_external_article` after fresh OAuth consent for `articles.write`.
App imports use the resumable analysis worker.

Open the article and choose 한국어, 日本語 or English. Tap an underlined word for
its pinyin and a dedicated definition panel. If the selected language is missing,
the panel shows the saved definitions with language labels. Every sentence appears
below the article with pinyin and a natural translation. **Fill missing vocabulary**
repairs gaps across the article. **Complete missing article fields** fills missing
readings, definitions and sentence translations, including in older articles.
Use **Edit word** to correct or resegment an unregistered occurrence.
**Add to library** shows the Group A/B choices before
writing the selected word. Article saving, reading and repair leave the library
and article quiz pool unchanged.

Web analysis detects occurrences before looking up exact Chinese lemmas and
fills missing glosses for each compatible sense. ChatGPT and Claude can use
the read-only `get_article_vocabulary` tool with `vocab.read` before saving
an article. Article-only access supports full inline definitions.

**Add to library** uses the selected occurrence and its full source sentence.
A complete occurrence creates one meaning and an owned example in the chosen
destination without a backend model call. Existing entries can be reused for
membership, with confirmation when the selected sense differs. If fields are
missing, the reader lists them and offers sentence repair or manual completion.

See the [ChatGPT guide](docs/chatgpt-integration.md#save-a-chinese-article),
[Claude guide](docs/claude-vocabulary.md#save-a-chinese-article),
and [Chinese article repairs](docs/source-revisions.md#中国語の記事を補完する).

### Revising source analysis

The legacy review workflow used by other study languages supports sentence-range regeneration with correction instructions,
comparison and selective application, whole-sentence meaning/context/nuance explanations,
and manual grammar-to-word candidate conversion with optional LLM assistance.
Registered library entities and Group A/B membership are retained. Revision history,
undo and saved-version comparison use Firestore with optimistic concurrency checks.
See [source revision behavior and API](docs/source-revisions.md).

### Import extraction and retry guarantees

App extraction uses one compact LLM call per planned batch, with bounded retries.
For the legacy non-Chinese review, sentence explanations are separate calls: selecting a compact-analysis sentence can
request its missing details automatically; older articles use the explicit explanation
button, and updates can be requested manually. Legacy deterministic cleanup consolidates equivalent
word rows within each sentence and removes short fragments occurring only inside
longer extracted words (e.g. 翼 inside 左翼). Independent occurrences, distinct readings
or senses, and uncertain inflections remain. The client applies the same cleanup on
saved analyses while preserving explicit edits and registration knowledge. Grammar
cleanup retains distinct constructions; only validated fixed function elements
contribute additional coverage or allow separate word candidates to be omitted.

Import word registration can recover an existing entity after HTTP 409 or a lost
create response, then finish the selected group writes. A failed follow-up retains
the entity ID and exact destination group IDs; Retry B does not create the word again.
The shared queue reports the final recovered outcome, and simultaneous A/B presses
serialize creation before resolving group names. These checks do not call an LLM.

Import API regression tests (mock store and LLM, Node 24, no cloud):

```bash
npm run test:import --prefix backend
```

Browser regression tests (mock APIs, no cloud):

```bash
cd frontend
npx playwright install chromium
npm run test:browser
```

On Linux, install Chromium's required OS libraries if they are not already available.
Browser test pages are development-only and are not part of the production build.

## Safari selection analysis

Safariの選択テキストから中国語を取り込み、共通の読解・A/B登録画面へ進む拡張を追加しました。[ビルド・接続・制限・検証記録](docs/safari-extension.md)を参照してください。macOS/iOSのbuildは確認済みですが、署名・インストール・Safari実機受入は未完了です。Cloud Run配備は拡張の端末インストールを行いません。


Chinese external-source review flags missing word readings and uncertain word
positions, including substring ordinal errors inside compounds. Repair each word
from Sentence or Full text mode using the optional reading/meaning assistant,
review the suggestion, then save. Existing registrations are preserved. See
[Chinese word reading repair](docs/source-revisions.md#chinese-word-reading-repair-2026-11-02).
Every completed update also includes the [iPhone build and installation procedure](docs/ios-personal-app.md#署名エラーの復旧と検査付き更新);
Cloud Run deployment alone does not replace the app's bundled UI.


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
