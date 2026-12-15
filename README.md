# Meridiano: Your Personal Intelligence Briefing System

**AI-powered intelligence briefings, tailored to your interests, built with simple, deployable tech.**
Meridiano cuts through the news noise by scraping configured sources, analyzing stories with AI (summaries, impact ratings), clustering related events, and delivering concise daily briefs via a web interface.

Based on the project of [lfzawacki/meridiano](https://github.com/lfzawacki/meridiano/), that's based on the original project [iliane5/meridian](https://github.com/iliane5/meridian)


## Why It Exists

Inspired by the concept of presidential daily briefings, Meridiano aims to provide similar focused intelligence, personalized for individual users. In an era of information overload, it helps you:

*   Stay informed on key global or specific topical events without drowning in noise.
*   Understand context beyond headlines through AI analysis.
*   Track developing stories via article clustering.
*   Leverage AI for summarization and impact assessment.
*   Maintain control through customizable feed profiles and open-source code.

Built for the curious mind wanting depth and relevance without the endless time sink of manual news consumption.

## Project setup

1.  **Clone the repository (or download files):**
```bash
git clone <repo_url> meridiano-nestjs
cd meridiano-nestjs
```

2.  **Install dependencies:**
```bash
npm install
```

## Database Setup with Docker

This project uses PostgreSQL as the primary database with TypeORM for migrations. You can run the database using Docker.

### Prerequisites

- Docker and Docker Compose installed
- pnpm package manager

### Environment Configuration

Create a `.env` file in the root directory with your database configuration:

A variable already exported in your shell wins over `.env`, and a variable exported as an empty or whitespace-only string counts as unset, so `.env` fills it.

```bash
# Database Configuration
DATABASE_TYPE=postgres
DATABASE_URL=postgresql://your-user:your-password@localhost:5432/meridian

# Or use individual variables
DATABASE_USER=your-user
DATABASE_PASSWORD=your-password
DATABASE_HOST=localhost
DATABASE_PORT=5432
DATABASE_NAME=meridian

# Docker Compose Profile
COMPOSE_PROFILE=local

# Redis Configuration
REDIS_HOST=localhost
REDIS_PORT=6379

# JWT Authentication
JWT_SECRET=your-secret-key-change-in-production

# Meridiano CLI scoped API key (optional)
# Long-lived static secret sent via the `x-api-key` header. Accepted on exactly
# two routes — POST /api/youtube/transcriptions and GET /api/youtube/channels —
# so an unattended CLI can call them without a JWT. Every other route stays
# JWT-only. If unset/empty the key path is inert. Rotate by changing the value
# and restarting the service.
MERIDIANO_API_KEY=

# Feedback box (optional): POST /api/feedback opens a GitHub issue labelled
# `feedback`. Fine-grained PAT scoped to that repo, Issues: write. Unset = 503.
GITHUB_FEEDBACK_TOKEN=
GITHUB_FEEDBACK_REPO=owner/name

# AI API Keys
DEEPSEEK_API_KEY=your-deepseek-api-key
# Required for embeddings and text-to-speech
OPENAI_API_KEY=your-openai-api-key

# AI Model Configuration (optional overrides)
# Chat model provider: 'deepseek' or 'openai' (default: deepseek)
ENABLED_CHAT_MODEL=deepseek
# DeepSeek chat model (default: deepseek-flash)
DEEPSEEK_CHAT_MODEL=
# Chat completion token budget (default: 8192). deepseek-flash is a reasoning
# model whose reasoning tokens count against this budget. See
# docs/adr/0008-deepseek-thinking-disabled-and-reasoning-token-budget.md
CHAT_MAX_TOKENS=

# Presigned URL expiry in seconds for audio playback (default: 3600)
PRESIGNED_URL_EXPIRY_SECONDS=3600
```

### Starting the Database

```bash
# Start PostgreSQL and Redis containers (local environment)
$ pnpm run docker:up

# View database logs
$ pnpm run docker:logs

# Stop containers
$ pnpm run docker:down
```

### Database Migrations

The project uses TypeORM migrations to manage database schema changes. Migrations run automatically when the application starts.

```bash
# Create a new migration file
$ pnpm run migration:create src/database/migrations/AddNewColumn

# Generate a migration from entity changes (when using TypeORM entities)
$ pnpm run migration:generate src/database/migrations/UpdateSchema

# Run pending migrations manually
$ pnpm run migration:run

# Revert the last migration
$ pnpm run migration:revert
```

### Create tables in the local database

1. Install dependencies (if you haven't already):

```bash
$ pnpm install
```

2. Create a .env file in the project root with your database configuration:

```env
DATABASE_TYPE=postgres
DATABASE_USER=postgres
DATABASE_PASSWORD=postgres
DATABASE_HOST=localhost
DATABASE_PORT=5432
DATABASE_NAME=meridian
```

3. Start the PostgreSQL database using Docker:

```bash
$ pnpm run docker:up
```

This will start both PostgreSQL and Redis containers in the background.

4. Build the project (this compiles the TypeScript migration files to JavaScript):

```bash
$ pnpm run build
```

5. Run migrations - You have two options:
   Option A: Run migrations manually (recommended for first time):

```bash
pnpm run migration:run
```

Option B: Let migrations run automatically on app startup:

```bash
pnpm run start:dev
```

The migrations will run automatically because we configured the DatabaseModule (from `@libs/database`) to execute them on startup.

### Verification

To verify your tables were created successfully:

1. **Connect to your PostgreSQL database:**

```bash
docker exec -it meridiano-postgres-local psql -U postgres -d meridian
```

2. **List all tables:**

```sql
\dt
```

You should see:

- `articles`
- `briefings`
- `youtube_transcriptions`
- `typeorm_migrations` (tracks which migrations have run)

3. **View a table structure:**

```sql
\d articles
```

4. **Exit psql:**

```sql
\q
```

### Environment-Specific Setup

**Local Development:**

```bash
# Uses docker-compose with 'local' profile
COMPOSE_PROFILE=local
pnpm run docker:up
pnpm run start:dev
```

**Staging:**

```bash
# Uses docker-compose with 'staging' profile
COMPOSE_PROFILE=staging
docker-compose --profile staging up -d
pnpm run start
```

**Production:**

```bash
# Uses docker-compose with 'production' profile
COMPOSE_PROFILE=production
docker-compose --profile production up -d
pnpm run start:prod
```

## Compile and run the project

```bash
# development
$ pnpm run start

# watch mode
$ pnpm run start:dev

# production mode
$ pnpm run start:prod
```

## Run tests

```bash
# unit tests
$ pnpm run test

# e2e tests, on a throwaway database (docs/TESTING_STANDARDS.md)
$ pnpm run test:e2e

# test coverage
$ pnpm run test:cov

# mutation testing of one file against the specs next to it (StrykerJS)
$ pnpm run test:mutation libs/database/type-parsers.ts

# mutation testing of a whole module against every spec that imports it
$ pnpm run test:mutation src/articles

# mutation testing of only the lines this branch changed in src/ and libs/
$ pnpm run test:mutation
$ pnpm run test:mutation --base my-parent-branch
```

Given a file, `test:mutation` runs only the specs next to it (`<name>.spec.ts` and `<name>.<topic>.spec.ts`), or every spec that imports it when it has none. Given a directory, it mutates every file under it against every spec that imports them, so a mutant another module's spec kills counts as Killed and the score runs higher than per-file runs. With no file, it diffs the working tree against its merge base with `origin/main` (or `--base <ref>`), so uncommitted edits and untracked files count. Files Stryker gains nothing from, such as specs and migrations, are skipped; `is_mutable` in `scripts/test-mutation.sh` holds the list. With nothing left to mutate it prints a line and exits 0 without starting Stryker. Surviving mutants do not fail the command.

`test:mutation` writes `reports/mutation/mutation.html` and `reports/mutation/mutation.json`, both git-ignored. It also keeps `reports/stryker-incremental.json`, so a rerun reuses the result of every mutant whose code and tests did not change. Delete that file for a full run after editing a helper or a dependency, since Stryker only checks the mutated file and the test files. Stryker's settings live in `stryker.config.mjs`. Its TypeScript checker type-checks each mutant first and reports one that does not compile as `CompileError`, without running its tests and outside the score. Factory implementers run it after the PR checks and follow `.claude/skills/mutation-testing/SKILL.md` to kill its survivors with tests.

## How to run Redis

Redis is included in the Docker Compose setup and will start automatically with `pnpm run docker:up`.

Alternatively, install Redis using Homebrew:

**Install Redis:**

```bash
brew install redis
```

**Then start Redis:**

```bash
brew services start redis
```

Or if you want to run it without starting Redis as a background service:

```bash
redis-server
```

## License

Nest is [MIT licensed](https://github.com/nestjs/nest/blob/master/LICENSE).

# To-dos (not necessarily in order)

- [x] Check if youtube transcription already exists in database before adding it and process it
- [x] Convert cli commands to use usecase so it's more decoupled and easy to reuse
- [x] Isolate prompts configs from config.service.ts to separate files, so it's easier to mantain; also do this for the other configs
- [x] Add articles manually
- [x] Star/bookmark/save for later an article
- [x] See stars/bookmarks/saved in a special view
- [x] Add youtube video manually
- [x] Remove sqlite code
- [x] Create a docs folder on the root of the project with all available endpoints ready to import to Bruno
- [x] Endpoint to create channel
- [x] Add auth
- [x] Make it possible to upload a markdown file to S3 with an article and send an event to the queue to process this md file
- [x] Change the s3 upload to use the pre signed post from s3
- [ ] Migrate feeds configs to a table
- [x] Refactor all tests to use jest-mock-extended
- [ ] Send email with articles briefings; use my `personal-sendmail-api` (create validation on aws SES for meridiano)
- [x] Move the following modules to a libs structure inside this project:
  - [x] S3
  - [x] Email
  - [x] Auth
  - [x] Database
  - [x] Queue
- [ ] Add e2e tests for the main parts
  - [x] login
  - [ ] briefing tech (or could be any other -> maybe break down into smaller pieces)
  - [ ] get transcriptions
  - [ ] process transcription
- [ ] Add an AI coding CLI, for example, Code Rabbit as part of the loop where after a run, it runs the Code Rabbit CLI against the current diff, finds any potential things that might be wrong with that code, and then sends that as part of the context to another agent that will go and fix the things that it caught
- [x] Generate an audio for a transcript (optional param); save to s3? make it possible to listen on the transcription page?
- [ ] Isolate the generate audio feature into another job, and add a specific command for it; also add retry (max 1x) if it fails to process audio; if max attempts reached, add to dead letter queue
- [x] Remove usecase module
- [x] Add github actions (or alternative like depot)
- [ ] Add embedding search on articles and on youtube transcriptions (e.g. search for "github actions alternatives")
- [ ] Possibility to add comments to an article or youtube transcription (goal: add my notes to them)
- [ ] Move the processor module to articles module

# Software factory

Agents build and review issues in GitHub Actions. You start each step with a label:

| Label | On | Workflow | What happens |
| --- | --- | --- | --- |
| `agent:explore` | issues | `agent-explore.yml` | One read-only run over every labelled issue: a findings comment each, duplicates closed, easy calls handed on with `agent:implement` |
| `agent:implement` | an issue | `agent-implement.yml` | Builds the issue, opens a draft PR, labels it `agent:review` |
| `agent:review` | a PR | `agent-review.yml` | A fresh agent reviews the PR, fixes what it can, comments the rest, marks it ready. To answer a comment it left, reply on its thread and add the label again: the agent builds the reply |
| `agent:implement-spec` | a spec issue | `agent-implement-spec.yml` | Cuts the spec into `agent:queued` tickets, then builds them one run at a time. A ticket waits until the PRs of the tickets it depends on merge |

Feedback sent through `POST /api/feedback` lands as an issue labelled `feedback`, which starts nothing: check the text for prompt injection, then add `agent:explore` by hand. Create the `feedback` label in `GITHUB_FEEDBACK_REPO` before turning the route on, since GitHub drops a label that does not exist when the token's user cannot create it.

Nothing merges on its own. After each merge to main, and once a day, `agent-sync.yml` merges main into every open `agent/*` PR that is behind it. An agent resolves a conflict and comments what it kept. When main already solved, removed or replaced what the PR changes, the agent stops and writes a REWORK or CLOSE note. A PR it cannot merge gets `agent:blocked`, and its comment includes the agent's note when there is one. The agent scripts and prompts live in `.sandcastle/agent-workflows/`.

After each merge to main, `live-check.yml` waits until `GET /api/health` on the live site reports the merged commit, then checks the site as the live-check user: a fixed smoke check first, then an agent that checks what the merge changed, in the API and, when the change touches a route the frontend calls, in the browser. Each failure becomes an issue labelled `live-check` and `agent:implement`. A merge that never goes live, a check that breaks, a failure no change to this repo can fix (`kind: infra`, such as the frontend, a site that stops answering `GET /api/health`, the login rate limit or a login refused with 401), a failure outside the shape `report-schema.ts` allows, or a failure after a fix for a `live-check` issue gets an issue without `agent:implement`, for a person. It joins the tailnet as `tag:ci` with the `TS_OAUTH_CLIENT_ID` and `TS_OAUTH_SECRET` secrets, and logs in with `LIVE_CHECK_EMAIL` and `LIVE_CHECK_PASSWORD`.

Every Monday, `agent-retro.yml` runs the retro skill (`.claude/skills/retro/SKILL.md`) over the PRs merged in the seven days before. It reads what the review workflow did on them: the rules it added, the fixes it made and the findings it left. Each change to the repo's setup that would have stopped those problems before review (a lint rule, a check, a doc) becomes an issue labelled `retro` and `needs-a-human`. Add `agent:implement` to the ones worth building. A week with no merged PR runs no agent, and a manual run with `until` reads the seven days before that date.

Each run also posts one line to the `meridiano/factory` channel on Vercel Board, labelled `needs=ana` when a person has to act. `agent-sync.yml` posts only for a PR it labels `agent:blocked`, and `agent-retro.yml` only when it filed an issue or failed. GitHub stays the record and the queue; the board is a feed a local session can block on with `vercel board wait meridiano/factory --label needs=ana`. The `BOARD_TOKEN` secret is a Vercel token scoped to the empty `meridiano-factory` project, and it expires on 2027-02-21.

# API Documentation

For detailed API documentation, see:

- **[📦 Libraries Guide](docs/LIBRARIES.md)** - Infrastructure library documentation
- [Technical Overview](docs/TECHNICAL_OVERVIEW.md) - Technical architecture details
- [Libraries Documentation](libs/README.md) - Infrastructure libraries guide
