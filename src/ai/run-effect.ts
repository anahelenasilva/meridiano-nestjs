import { Cause, Effect, Exit } from 'effect';

// `Effect.runPromise` rejects with a `FiberFailure` wrapper, not the failure itself
// (node_modules/effect/dist/cjs/internal/runtime.js unsafeRunPromise).
export async function runPromiseOrThrow<A, E>(
  program: Effect.Effect<A, E>,
): Promise<A> {
  const exit = await Effect.runPromiseExit(program);
  if (Exit.isSuccess(exit)) return exit.value;
  throw Cause.squash(exit.cause);
}
