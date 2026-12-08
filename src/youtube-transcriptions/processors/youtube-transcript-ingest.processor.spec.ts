import { createWorker } from '@libs/queue/create-worker';
import { Logger } from '@nestjs/common';
import { Job, Queue } from 'bullmq';
import { mock, mockReset } from 'jest-mock-extended';
import { IngestTranscriptJobData } from '@libs/queue';
import { YoutubeTranscriptionsExtractionService } from '../services/youtube-transcriptions-extraction.service';
import { YoutubeTranscriptIngestProcessor } from './youtube-transcript-ingest.processor';

jest.mock('@libs/queue/create-worker');

describe('YoutubeTranscriptIngestProcessor', () => {
  const mockQueue = mock<Queue>();
  const mockService = mock<YoutubeTranscriptionsExtractionService>();
  let processor: YoutubeTranscriptIngestProcessor;

  beforeEach(() => {
    mockReset(mockService);
    processor = new YoutubeTranscriptIngestProcessor(mockQueue, mockService);
  });

  function fakeJob(
    data: IngestTranscriptJobData,
  ): Job<IngestTranscriptJobData> {
    return { id: 'channel-1:abc123', data } as Job<IngestTranscriptJobData>;
  }

  it('delegates to processSingleVideoUrl with the job payload', async () => {
    mockService.processSingleVideoUrl.mockResolvedValue('transcription-1');

    const result = await processor.ingestTranscript(
      fakeJob({
        videoUrl: 'https://www.youtube.com/watch?v=abc123',
        channelDbId: 'channel-1',
        customPrompt: 'Focus on architecture',
        generateAudio: true,
      }),
    );

    expect(mockService.processSingleVideoUrl).toHaveBeenCalledWith(
      'https://www.youtube.com/watch?v=abc123',
      'channel-1',
      undefined,
      'Focus on architecture',
      true,
    );
    expect(result).toEqual({
      success: true,
      transcriptionId: 'transcription-1',
    });
  });

  it('reports a duplicate as success with no transcription id', async () => {
    mockService.processSingleVideoUrl.mockResolvedValue(null);

    const result = await processor.ingestTranscript(
      fakeJob({
        videoUrl: 'https://www.youtube.com/watch?v=abc123',
        channelDbId: 'channel-1',
      }),
    );

    expect(result).toEqual({ success: true, transcriptionId: null });
  });

  it('rethrows so BullMQ retries the job', async () => {
    mockService.processSingleVideoUrl.mockRejectedValue(
      new Error('No transcript available'),
    );

    await expect(
      processor.ingestTranscript(
        fakeJob({
          videoUrl: 'https://www.youtube.com/watch?v=abc123',
          channelDbId: 'channel-1',
        }),
      ),
    ).rejects.toThrow(new Error('No transcript available'));
  });

  describe('onModuleInit', () => {
    it('starts a worker on the transcript ingest queue', () => {
      processor.onModuleInit();

      expect(createWorker).toHaveBeenCalledWith(
        mockQueue,
        expect.any(Function),
        {
          logger: expect.any(Logger),
        },
      );
    });
  });
});
