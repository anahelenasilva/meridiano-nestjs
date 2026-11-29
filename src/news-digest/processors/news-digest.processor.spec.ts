import { NEWS_DIGEST_JOB } from '@libs/queue';
import { createWorker } from '@libs/queue/create-worker';
import { Logger } from '@nestjs/common';
import { Queue, Worker } from 'bullmq';
import { mock } from 'jest-mock-extended';
import { NewsDigestService } from '../news-digest.service';
import { NewsDigestProcessor } from './news-digest.processor';

jest.mock('@libs/queue/create-worker');

describe('NewsDigestProcessor', () => {
  let processor: NewsDigestProcessor;
  let mockQueue: ReturnType<typeof mock<Queue>>;
  let mockNewsDigestService: ReturnType<typeof mock<NewsDigestService>>;
  let mockWorker: ReturnType<typeof mock<Worker>>;

  beforeEach(() => {
    mockQueue = mock<Queue>();
    mockNewsDigestService = mock<NewsDigestService>();
    mockWorker = mock<Worker>();

    jest.mocked(createWorker).mockReturnValue(mockWorker);

    processor = new NewsDigestProcessor(mockQueue, mockNewsDigestService);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.clearAllMocks();
  });

  describe('onModuleInit', () => {
    it('starts a worker on the news digest queue that runs the digest', async () => {
      const loggerLogSpy = jest
        .spyOn(Logger.prototype, 'log')
        .mockImplementation();
      mockNewsDigestService.runDigest.mockResolvedValue();

      processor.onModuleInit();

      expect(createWorker).toHaveBeenCalledWith(
        mockQueue,
        expect.any(Function),
        expect.objectContaining({ logger: expect.any(Logger) }),
      );
      const handler = jest.mocked(createWorker).mock
        .calls[0][1] as () => Promise<void>;
      await handler();
      expect(mockNewsDigestService.runDigest).toHaveBeenCalled();
      expect(loggerLogSpy).toHaveBeenCalledWith(
        'News digest worker initialized',
      );
    });

    it('rejects from the worker handler when the digest fails, so BullMQ retries the job', async () => {
      const error = new Error('saveDigest failed');
      mockNewsDigestService.runDigest.mockRejectedValue(error);

      processor.onModuleInit();

      const handler = jest.mocked(createWorker).mock
        .calls[0][1] as () => Promise<void>;
      await expect(handler()).rejects.toBe(error);
    });

    it('seeds a daily repeatable job at 10:00 UTC without retry options on add', async () => {
      const loggerLogSpy = jest
        .spyOn(Logger.prototype, 'log')
        .mockImplementation();

      processor.onModuleInit();

      await Promise.resolve();

      expect(mockQueue.add).toHaveBeenCalledWith(
        NEWS_DIGEST_JOB,
        {},
        {
          repeat: { pattern: '0 10 * * *' },
        },
      );
      expect(loggerLogSpy).toHaveBeenCalledWith(
        'News digest repeatable job seeded at 10:00 UTC daily',
      );
    });

    it('logs error when seed fails', async () => {
      const loggerErrorSpy = jest
        .spyOn(Logger.prototype, 'error')
        .mockImplementation();
      const error = new Error('Redis unavailable');
      mockQueue.add.mockRejectedValueOnce(error);

      processor.onModuleInit();
      await Promise.resolve();
      await Promise.resolve();

      expect(loggerErrorSpy).toHaveBeenCalledWith(
        'Failed to seed news digest repeatable job',
        error.stack,
      );
    });
  });

  describe('onModuleDestroy', () => {
    it('closes the worker on destroy', async () => {
      processor.onModuleInit();
      await processor.onModuleDestroy();

      expect(mockWorker.close).toHaveBeenCalled();
    });

    it('does nothing when the worker never started', async () => {
      await expect(processor.onModuleDestroy()).resolves.toBeUndefined();

      expect(mockWorker.close).not.toHaveBeenCalled();
    });
  });
});
