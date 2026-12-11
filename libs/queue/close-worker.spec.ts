import { Worker } from 'bullmq';
import { mock } from 'jest-mock-extended';
import { closeWorker } from './close-worker';

function redisClient(status: string) {
  return {
    status,
    connect: jest.fn(),
    disconnect: jest.fn(),
    duplicate: jest.fn(),
  };
}

function workerOn(connection: unknown, calls: string[]): Worker {
  const worker = mock<Worker>();
  Object.assign(worker, { opts: { connection } });
  worker.waitUntilReady.mockImplementation(() => {
    calls.push('waitUntilReady');
    return Promise.resolve(mock());
  });
  worker.close.mockImplementation(() => {
    calls.push('close');
    return Promise.resolve();
  });
  return worker;
}

describe('closeWorker', () => {
  it('waits for the worker to be ready before closing it when Redis is ready', async () => {
    const calls: string[] = [];

    await closeWorker(workerOn(redisClient('ready'), calls));

    expect(calls).toEqual(['waitUntilReady', 'close']);
  });

  it('closes without waiting when the Redis client is still connecting', async () => {
    const calls: string[] = [];

    await closeWorker(workerOn(redisClient('reconnecting'), calls));

    expect(calls).toEqual(['close']);
  });

  it('closes without waiting when the connection is options, not a client', async () => {
    const calls: string[] = [];

    await closeWorker(workerOn({ host: 'localhost', port: 6379 }, calls));

    expect(calls).toEqual(['close']);
  });
});
