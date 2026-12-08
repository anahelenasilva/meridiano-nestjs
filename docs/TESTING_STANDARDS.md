# E2E tests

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
