# E2E tests

`pnpm test:e2e` never touches the database your `.env` points at. Its globalSetup
(`test/e2e-global-setup.ts`) creates a fresh `meridian_e2e_<random>` database on the same
server, through the `postgres` maintenance database, runs the migrations from
`src/database/migrations/` on it and points `DATABASE_URL` at it; globalTeardown drops it.
A spec can seed and wipe any table without cleaning up after itself for the dev database's
sake. The user needs the `CREATEDB` privilege, which the docker-compose `postgres` user has.
A run killed before teardown leaves its `meridian_e2e_*` database behind; drop it by hand.

`test/jest-e2e.json` sets `forceExit`. A spec whose `createTestingModule().compile()`
throws never gets an app to close, so the ioredis socket `RedisService` opens in its
constructor stays open and Jest waits on it forever (issue #329). `forceExit` makes the
suite report its result and exit. If you need to find a new leak, drop it for the run and
add `--detectOpenHandles`.

# Mock resets

The unit config in `package.json` sets `resetMocks` and `restoreMocks`: before each
test Jest resets every mock's calls and implementation and restores every `jest.spyOn`
spy, so a spec does not call `jest.clearAllMocks()`, `resetAllMocks()` or
`restoreAllMocks()` for that. Set a mock's return value in `beforeEach` or the test,
not in `beforeAll` or at module scope, where the reset wipes it before the first test.
A spec still calls `jest.restoreAllMocks()` itself when the order matters, e.g. before
`jest.useRealTimers()` when a spy sits on a faked timer.

`test/jest-e2e.json` sets only `restoreMocks`. An e2e spec builds its app once in
`beforeAll` with mocks configured there, and `resetMocks` would wipe them, so an e2e
spec clears call history itself with `jest.clearAllMocks()` in `beforeEach`.
