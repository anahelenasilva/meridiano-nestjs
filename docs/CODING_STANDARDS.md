# Coding Standards

The judgement rules no tool can check. The mechanical rules run in PR checks: `pnpm lint`, `pnpm lint:boundaries`, `pnpm lint:layout` and `pnpm lint:migrations`.

## Error Handling
- Never silently ignore a null or error return. Either:
  - throw a descriptive error with context (IDs, operation name),
  - store partial results for retry, if that applies,
  - or log the failure with structured data.
- A best-effort step, like deleting a cache key that expires anyway, logs its failure and lets the job succeed. Only the job's real work fails the job.

## Log Messages
- A log message names its subject by type, then its readable name, then its id in parentheses: `Error fetching videos from channel ${channelName} (${channelId}):`, like `${title} (${url})` in `src/scraper/scraper.service.ts`. A subject with no readable name keeps the type and id: `transcription ${id}`.
- A spec that asserts a log message's text pins it. Read the message as a sentence first, and fix it in the same change if it is wrong.

## Effect
- Running an Effect twice gives the same result. Mutable state it uses (a counter, an array it pushes to) is created inside `Effect.gen` or `Effect.suspend`, not when the Effect value is built.
- An Effect method declares its error type in its return type (`Effect.Effect<A, E>`) when a caller's type annotation depends on it, so a change inside the method cannot widen the caller's errors without a type error.

## API Limits
- Before sending data to an AI or external API, check its size limits. If input can exceed them, truncate or chunk before the call.

## OpenAPI
- The swagger plugin copies `@ArrayMaxSize` and `@ArrayMinSize` into `openapi.json` only when the argument is a number literal written on the DTO property. A named constant, or the decorator wrapped in `applyDecorators`, is dropped without a warning, and the CI diff check regenerates the file with the same gap. Write the literal or add `@ApiProperty({ maxItems })`, then check the limit appears in `openapi.json`.

## Parameter Propagation
- A parameter a function accepts (e.g. `customPrompt`) reaches every code path (single-pass, chunked, fallback) and every subprocess that could use it, and each path has a test that passes it.

## Tests
- Tests cover public methods, error and edge cases, and fallback paths, not only the happy path.
- A wrapper function gets a test that calls the wrapper itself, not only the functions it delegates to. If real I/O makes that look unsafe, use a fixture (tmp dir, mock) instead of excluding the wrapper from coverage.
- An assertion on a mock call or a result names only the fields the test is about. Use `expect.objectContaining` unless the test checks the exact set of keys. Each field it names is asserted at its exact value when the code produces a known one: not `expect.stringContaining`, and not a bare exception class in `toThrow`. Use `toStrictEqual` when a field can be `undefined`, since `toEqual` treats a missing key and an `undefined` one as equal.
- Spec files for one unit share their fakes and fixtures through a `test-helpers.ts` next to them, like `src/articles/test-helpers.ts`. A split that `scripts/check-staged-file-size.sh` forces moves the shared setup there, and the helper counts as a spec file for any "spec files only" ticket item.

## Comments
Keep a comment only when it describes something we cannot change: how a library, vendor API, protocol or tool behaves. A rule or warning about our own code goes in a test named for the behaviour it pins (`lets the request through when Redis fails`), and its reason goes in the commit message or the issue. Prefer a better name over a comment.

A comment that says how a tool or library behaves links the source that shows it: the docs page, or the file under `node_modules`.

Bad:
```typescript
/** Error types for audio generation jobs */
type ErrorType = 'retryable' | 'fatal';

// Validate input data
if (!text || text.trim().length === 0) { ... }
```

## Documentation
- A change to a pattern or the architecture updates the doc that describes it.
- A change to a lib updates [docs/LIBRARIES.md](./LIBRARIES.md).

## Removing Code
- Removing a code path also removes the types, union members and fields only that path produced. Example: PR #465 removed the polling mode from `AudioJobService.enqueueAudioJob`, and its first draft left `'completed' | 'failed'` in `JobInfo.status`.
- Deleting a test for removed code keeps each assertion it made about code that stays: move it into a test of the kept code. Example: PR #512 deleted the `getChannelVideos` test that alone pinned the `lang` and `location` `YouTubeService.getClient` passes to Innertube.

## Single Source of Truth
- A config, script or doc that needs a list another file owns (ignore patterns, tsconfig paths, script names, folder sets) reads it from that file at run time or links to it.

## Module Layout
- Modules are domain contexts (Articles, Audio, Users), never a central aggregator like `UsecasesModule`. What goes in `libs/` instead of `src/` is in [libs/README.md](../libs/README.md#what-belongs-in-libs-vs-src).
- Add a command, query or usecase only when it owns logic (dedupe, sequencing, orchestration across services). If it would forward one call to a service unchanged, the controller calls the service directly.
- A module starts flat, with its files in `src/<domain>/`, and gets `commands/`, `queries/` or `usecases/` only when it has a file that passes the rule above. A flat module is finished, not legacy: `bookmarks`, `scraper` and `users` keep their logic in their services.
- Entities, helpers and extra services sit flat or in a folder named for the kind (`entities/`, `helpers/`, `services/`). Match the module you are editing, and start flat in a new one.

## Migrations
- Don't delete or rename an entity's ID column without a migration plan.
