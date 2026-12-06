import { AUDIO_GENERATION_QUEUE, GENERATE_AUDIO_JOB } from '@libs/queue';
import { RedisService } from '@libs/redis';
import { Test, TestingModule } from '@nestjs/testing';
import { Job, JobState, Queue } from 'bullmq';
import { mock, mockReset } from 'jest-mock-extended';
import { GenerateAudioJobData } from '../interfaces/audio-job.interface';
import { AudioJobService } from './audio-job.service';

// Builds a minimal fake job: data and getState, plus whichever of the fields
// AudioJobService reads (id, failedReason, progress, returnvalue) a test needs.
function fakeJob(
  data: GenerateAudioJobData,
  state: JobState,
  fields: Partial<
    Pick<Job, 'id' | 'failedReason' | 'progress' | 'returnvalue'>
  > = {},
): Job {
  return {
    data,
    ...fields,
    getState: jest.fn().mockResolvedValue(state),
  } as unknown as Job;
}

describe('AudioJobService', () => {
  let service: AudioJobService;
  const mockAudioQueue = mock<Queue>();
  const mockRedisService = mock<RedisService>();

  beforeEach(async () => {
    mockReset(mockAudioQueue);
    mockReset(mockRedisService);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AudioJobService,
        { provide: AUDIO_GENERATION_QUEUE, useValue: mockAudioQueue },
        { provide: RedisService, useValue: mockRedisService },
      ],
    }).compile();

    service = module.get(AudioJobService);
  });

  describe('hasPendingAudioJob', () => {
    const job = (sourceType: 'article' | 'transcription', sourceId: string) =>
      fakeJob({ sourceType, sourceId, text: 't', date: new Date() }, 'waiting');

    it('scans only the not-yet-finished states', async () => {
      mockAudioQueue.getJobs.mockResolvedValue([]);

      await service.hasPendingAudioJob('article', 'art-1');

      expect(mockAudioQueue.getJobs).toHaveBeenCalledWith([
        'waiting',
        'active',
        'delayed',
        'paused',
      ]);
    });

    it('is true when a job matches both source type and source id', async () => {
      mockAudioQueue.getJobs.mockResolvedValue([job('article', 'art-1')]);

      await expect(
        service.hasPendingAudioJob('article', 'art-1'),
      ).resolves.toBe(true);
    });

    it('is false when jobs match only the source type or only the source id', async () => {
      mockAudioQueue.getJobs.mockResolvedValue([
        job('article', 'art-2'),
        job('transcription', 'art-1'),
      ]);

      await expect(
        service.hasPendingAudioJob('article', 'art-1'),
      ).resolves.toBe(false);
    });

    it('is false without throwing when the queue scan rejects', async () => {
      mockAudioQueue.getJobs.mockRejectedValue(new Error('redis unavailable'));

      await expect(
        service.hasPendingAudioJob('article', 'art-1'),
      ).resolves.toBe(false);
    });
  });

  describe('listActiveAndFailedJobs', () => {
    it('scans the queue once, excluding completed', async () => {
      mockAudioQueue.getJobs.mockResolvedValue([]);

      await service.listActiveAndFailedJobs();

      expect(mockAudioQueue.getJobs).toHaveBeenCalledTimes(1);
      expect(mockAudioQueue.getJobs).toHaveBeenCalledWith([
        'waiting',
        'active',
        'delayed',
        'paused',
        'failed',
      ]);
    });

    // BullMQ's JobState has no 'paused' value: a job sitting in a paused
    // queue still reports 'waiting' via getState() (queue.getJobs(['paused'])
    // is a listing filter, not a state getState() ever returns). 'prioritized'
    // and 'waiting-children' are the other not-yet-started states.
    it('maps waiting, delayed, prioritized and waiting-children to queued', async () => {
      const jobs = [
        fakeJob(
          {
            sourceType: 'article',
            sourceId: 'art-1',
            text: 't',
            date: new Date(),
          },
          'waiting',
        ),
        fakeJob(
          {
            sourceType: 'article',
            sourceId: 'art-2',
            text: 't',
            date: new Date(),
          },
          'delayed',
        ),
        fakeJob(
          {
            sourceType: 'transcription',
            sourceId: 'tr-1',
            text: 't',
            date: new Date(),
          },
          'prioritized',
        ),
        fakeJob(
          {
            sourceType: 'transcription',
            sourceId: 'tr-6',
            text: 't',
            date: new Date(),
          },
          'waiting-children',
        ),
      ];
      mockAudioQueue.getJobs.mockResolvedValue(jobs);

      const result = await service.listActiveAndFailedJobs();

      expect(result).toEqual([
        {
          source_type: 'article',
          source_id: 'art-1',
          state: 'queued',
          error: null,
        },
        {
          source_type: 'article',
          source_id: 'art-2',
          state: 'queued',
          error: null,
        },
        {
          source_type: 'transcription',
          source_id: 'tr-1',
          state: 'queued',
          error: null,
        },
        {
          source_type: 'transcription',
          source_id: 'tr-6',
          state: 'queued',
          error: null,
        },
      ]);
    });

    it('maps active to generating', async () => {
      mockAudioQueue.getJobs.mockResolvedValue([
        fakeJob(
          {
            sourceType: 'transcription',
            sourceId: 'tr-2',
            text: 't',
            date: new Date(),
          },
          'active',
        ),
      ]);

      const result = await service.listActiveAndFailedJobs();

      expect(result).toEqual([
        {
          source_type: 'transcription',
          source_id: 'tr-2',
          state: 'generating',
          error: null,
        },
      ]);
    });

    it('maps failed to failed, carrying the failedReason as error', async () => {
      mockAudioQueue.getJobs.mockResolvedValue([
        fakeJob(
          {
            sourceType: 'article',
            sourceId: 'art-3',
            text: 't',
            date: new Date(),
          },
          'failed',
          { failedReason: 'TTS provider timed out' },
        ),
      ]);

      const result = await service.listActiveAndFailedJobs();

      expect(result).toEqual([
        {
          source_type: 'article',
          source_id: 'art-3',
          state: 'failed',
          error: 'TTS provider timed out',
        },
      ]);
    });

    it('sets error to null for non-failed states even when data allows it', async () => {
      mockAudioQueue.getJobs.mockResolvedValue([
        fakeJob(
          {
            sourceType: 'article',
            sourceId: 'art-4',
            text: 't',
            date: new Date(),
          },
          'active',
          { failedReason: 'stale reason from an earlier attempt' },
        ),
      ]);

      const [descriptor] = await service.listActiveAndFailedJobs();

      expect(descriptor.error).toBeNull();
    });

    it('omits a job that reports completed despite the scan excluding it', async () => {
      mockAudioQueue.getJobs.mockResolvedValue([
        fakeJob(
          {
            sourceType: 'article',
            sourceId: 'art-5',
            text: 't',
            date: new Date(),
          },
          'completed',
        ),
      ]);

      const result = await service.listActiveAndFailedJobs();

      expect(result).toEqual([]);
    });

    it('returns an empty array without throwing when the queue scan rejects', async () => {
      mockAudioQueue.getJobs.mockRejectedValue(new Error('redis unavailable'));

      const result = await service.listActiveAndFailedJobs();

      expect(result).toEqual([]);
    });
  });

  describe('enqueueAudioJob', () => {
    const data: GenerateAudioJobData = {
      sourceType: 'article',
      sourceId: 'article-1',
      text: 'summary',
      date: '2026-12-06',
    };

    it('adds the job with the given priority and delay and returns its JobInfo', async () => {
      mockAudioQueue.add.mockResolvedValue({ id: 42 } as unknown as Job);

      const result = await service.enqueueAudioJob(data, {
        priority: 3,
        delay: 1000,
      });

      expect(mockAudioQueue.add).toHaveBeenCalledWith(
        GENERATE_AUDIO_JOB,
        data,
        { priority: 3, delay: 1000 },
      );
      expect(result).toStrictEqual({ jobId: '42', status: 'queued' });
    });

    it('returns as soon as the job is added, without reading it back from the queue', async () => {
      mockAudioQueue.add.mockResolvedValue({ id: '7' } as unknown as Job);

      const result = await service.enqueueAudioJob(data);

      expect(mockAudioQueue.add).toHaveBeenCalledTimes(1);
      expect(mockAudioQueue.add.mock.calls[0]).toStrictEqual([
        GENERATE_AUDIO_JOB,
        data,
        { priority: undefined, delay: undefined },
      ]);
      expect(mockAudioQueue.getJob).not.toHaveBeenCalled();
      expect(result).toStrictEqual({ jobId: '7', status: 'queued' });
    });

    it('rethrows when the queue rejects the job', async () => {
      const failure = new Error('queue down');
      mockAudioQueue.add.mockRejectedValue(failure);

      await expect(service.enqueueAudioJob(data)).rejects.toBe(failure);
    });
  });

  describe('enqueueAudioJobIfNotDuplicate', () => {
    const data: GenerateAudioJobData = {
      sourceType: 'transcription',
      sourceId: 'tr-1',
      text: 'summary',
      date: '2026-12-06',
    };
    const lockKey = 'audio:enqueue-lock:transcription:tr-1';
    const redisClient = { set: jest.fn(), del: jest.fn() };

    beforeEach(() => {
      redisClient.set.mockReset();
      redisClient.del.mockReset().mockResolvedValue(1);
      mockRedisService.getClient.mockReturnValue(
        redisClient as unknown as ReturnType<RedisService['getClient']>,
      );
    });

    it('returns null without touching the queue when the lock is held', async () => {
      redisClient.set.mockResolvedValue(null);

      const result = await service.enqueueAudioJobIfNotDuplicate(data);

      expect(redisClient.set).toHaveBeenCalledWith(
        lockKey,
        '1',
        'EX',
        60,
        'NX',
      );
      expect(result).toBeNull();
      expect(mockAudioQueue.getJobs).not.toHaveBeenCalled();
      expect(mockAudioQueue.add).not.toHaveBeenCalled();
      expect(redisClient.del).not.toHaveBeenCalled();
    });

    it('returns null and releases the lock when a job for the source is pending', async () => {
      redisClient.set.mockResolvedValue('OK');
      mockAudioQueue.getJobs.mockResolvedValue([fakeJob(data, 'waiting')]);

      const result = await service.enqueueAudioJobIfNotDuplicate(data);

      expect(result).toBeNull();
      expect(mockAudioQueue.add).not.toHaveBeenCalled();
      expect(redisClient.del).toHaveBeenCalledWith(lockKey);
    });

    it('enqueues, returns the JobInfo and releases the lock when no job is pending', async () => {
      redisClient.set.mockResolvedValue('OK');
      mockAudioQueue.getJobs.mockResolvedValue([
        fakeJob({ ...data, sourceId: 'other' }, 'waiting'),
      ]);
      mockAudioQueue.add.mockResolvedValue({ id: '9' } as unknown as Job);

      const result = await service.enqueueAudioJobIfNotDuplicate(data, {
        priority: 1,
      });

      expect(mockAudioQueue.add).toHaveBeenCalledTimes(1);
      expect(mockAudioQueue.add.mock.calls[0]).toStrictEqual([
        GENERATE_AUDIO_JOB,
        data,
        { priority: 1, delay: undefined },
      ]);
      expect(result).toStrictEqual({ jobId: '9', status: 'queued' });
      expect(redisClient.del).toHaveBeenCalledWith(lockKey);
    });

    it('releases the lock when enqueueing throws', async () => {
      redisClient.set.mockResolvedValue('OK');
      mockAudioQueue.getJobs.mockResolvedValue([]);
      const failure = new Error('queue down');
      mockAudioQueue.add.mockRejectedValue(failure);

      await expect(service.enqueueAudioJobIfNotDuplicate(data)).rejects.toBe(
        failure,
      );
      expect(redisClient.del).toHaveBeenCalledWith(lockKey);
    });
  });

  describe('getJobStatus', () => {
    const data: GenerateAudioJobData = {
      sourceType: 'article',
      sourceId: 'art-1',
      text: 't',
      date: '2026-12-06',
    };
    const statusJob = (
      state: JobState,
      fields: Parameters<typeof fakeJob>[2],
    ) => fakeJob(data, state, { id: '5', ...fields });

    it('maps a completed job, carrying its progress and result', async () => {
      mockAudioQueue.getJob.mockResolvedValue(
        statusJob('completed', {
          progress: 100,
          returnvalue: { audioKey: 'a.mp3', duration: 12 },
        }),
      );

      const result = await service.getJobStatus('5');

      expect(mockAudioQueue.getJob).toHaveBeenCalledWith('5');
      expect(result).toStrictEqual({
        jobId: '5',
        state: 'completed',
        progress: 100,
        result: { audioKey: 'a.mp3', duration: 12 },
        error: undefined,
        data,
      });
    });

    it('maps a failed job to failed with its failedReason', async () => {
      mockAudioQueue.getJob.mockResolvedValue(
        statusJob('failed', { failedReason: 'tts error' }),
      );

      const result = await service.getJobStatus('5');

      expect(result).toEqual(
        expect.objectContaining({ state: 'failed', error: 'tts error' }),
      );
    });

    it('maps a failed job to failed even without a failedReason', async () => {
      mockAudioQueue.getJob.mockResolvedValue(statusJob('failed', {}));

      const result = await service.getJobStatus('5');

      expect(result).toEqual(expect.objectContaining({ state: 'failed' }));
    });

    it('maps a job in any other state to failed when it carries a failedReason', async () => {
      mockAudioQueue.getJob.mockResolvedValue(
        statusJob('waiting', { failedReason: 'earlier attempt failed' }),
      );

      const result = await service.getJobStatus('5');

      expect(result).toEqual(expect.objectContaining({ state: 'failed' }));
    });

    it('maps a job in any other state without a failedReason to unknown with progress 0', async () => {
      mockAudioQueue.getJob.mockResolvedValue(statusJob('active', {}));

      const result = await service.getJobStatus('5');

      expect(result).toEqual(
        expect.objectContaining({ state: 'unknown', progress: 0 }),
      );
    });

    it('returns null when the job does not exist', async () => {
      mockAudioQueue.getJob.mockResolvedValue(undefined);

      await expect(service.getJobStatus('5')).resolves.toBeNull();
    });

    it('returns null without throwing when the queue lookup rejects', async () => {
      mockAudioQueue.getJob.mockRejectedValue(new Error('redis unavailable'));

      await expect(service.getJobStatus('5')).resolves.toBeNull();
    });
  });

  describe('getJobsBySource', () => {
    const job = (
      sourceType: 'article' | 'transcription',
      sourceId: string,
      id: string,
    ) =>
      fakeJob(
        { sourceType, sourceId, text: 't', date: '2026-12-06' },
        'failed',
        {
          id,
        },
      );

    it('scans every state, completed included', async () => {
      mockAudioQueue.getJobs.mockResolvedValue([]);

      await service.getJobsBySource('article', 'art-1');

      expect(mockAudioQueue.getJobs).toHaveBeenCalledWith([
        'waiting',
        'active',
        'completed',
        'failed',
        'delayed',
        'paused',
      ]);
    });

    it('returns the status of only the jobs matching both source type and source id', async () => {
      mockAudioQueue.getJobs.mockResolvedValue([
        job('article', 'art-1', '1'),
        job('article', 'art-2', '2'),
        job('transcription', 'art-1', '3'),
      ]);

      const result = await service.getJobsBySource('article', 'art-1');

      expect(result).toEqual([
        expect.objectContaining({ jobId: '1', state: 'failed' }),
      ]);
    });

    it('returns an empty list without throwing when the queue scan rejects', async () => {
      mockAudioQueue.getJobs.mockRejectedValue(new Error('redis unavailable'));

      await expect(
        service.getJobsBySource('article', 'art-1'),
      ).resolves.toStrictEqual([]);
    });
  });

  describe('cancelJob', () => {
    const cancellableJob = (state: JobState) => {
      const job = fakeJob(
        {
          sourceType: 'article',
          sourceId: 'art-1',
          text: 't',
          date: '2026-12-06',
        },
        state,
      );
      job.remove = jest.fn().mockResolvedValue(undefined);
      return job;
    };

    it.each<JobState>(['waiting', 'delayed'])(
      'removes a %s job and returns true',
      async (state) => {
        const job = cancellableJob(state);
        mockAudioQueue.getJob.mockResolvedValue(job);

        await expect(service.cancelJob('5')).resolves.toBe(true);
        expect(mockAudioQueue.getJob).toHaveBeenCalledWith('5');
        expect(job.remove).toHaveBeenCalledTimes(1);
      },
    );

    it.each<JobState>(['active', 'completed', 'failed'])(
      'leaves a %s job in place and returns false',
      async (state) => {
        const job = cancellableJob(state);
        mockAudioQueue.getJob.mockResolvedValue(job);

        await expect(service.cancelJob('5')).resolves.toBe(false);
        expect(job.remove).not.toHaveBeenCalled();
      },
    );

    it('returns false when the job does not exist', async () => {
      mockAudioQueue.getJob.mockResolvedValue(undefined);

      await expect(service.cancelJob('5')).resolves.toBe(false);
    });

    it('returns false without throwing when removing the job rejects', async () => {
      const job = cancellableJob('waiting');
      job.remove = jest.fn().mockRejectedValue(new Error('locked'));
      mockAudioQueue.getJob.mockResolvedValue(job);

      await expect(service.cancelJob('5')).resolves.toBe(false);
    });
  });
});
