import { isRedisInstance, Worker } from 'bullmq';

// A worker's blocking connection checks the Redis version after it connects.
// close() during that check drops the connection's listeners, and the check's
// "Connection is closed" rejection is then emitted with no listener, which
// throws (bullmq@5.66.0 dist/cjs/classes/redis-connection.js:67 and :241).
// Waiting for ready ends only when Redis answers, so it is skipped when the
// shared client is not ready.
export async function closeWorker(worker: Worker): Promise<void> {
  const { connection } = worker.opts;
  if (isRedisInstance(connection) && connection.status === 'ready') {
    await worker.waitUntilReady();
  }
  await worker.close();
}
