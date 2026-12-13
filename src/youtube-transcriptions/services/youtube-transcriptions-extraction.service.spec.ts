import { Test, TestingModule } from '@nestjs/testing';
import { mock, mockReset } from 'jest-mock-extended';

import { DatabaseService, PG_UNIQUE_VIOLATION } from '@libs/database';
import { QueueService } from '@libs/queue/queue.service';
import { INestApplication } from '@nestjs/common';
import { VideoWithTranscript } from '../../shared/types/video';
import { YoutubeChannelsService } from '../../youtube-channels/youtube-channels.service';
import { StorageService } from './storage.service';
import { TranscriptFetcherService } from './transcript-fetcher.service';
import { YoutubeTranscriptionsExtractionService } from './youtube-transcriptions-extraction.service';
import { YouTubeService } from './youtube.service';

describe('YoutubeTranscriptionsExtractionService', () => {
  let service: YoutubeTranscriptionsExtractionService;
  let app: INestApplication;

  const mockYouTubeService = mock<YouTubeService>();
  const mockTranscriptFetcher = mock<TranscriptFetcherService>();
  const mockStorageService = mock<StorageService>();
  const mockDatabaseService = mock<DatabaseService>();
  const mockQueueService = mock<QueueService>();
  const mockYoutubeChannelsService = mock<YoutubeChannelsService>();

  beforeAll(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        YoutubeTranscriptionsExtractionService,
        {
          provide: YouTubeService,
          useValue: mockYouTubeService,
        },
        {
          provide: TranscriptFetcherService,
          useValue: mockTranscriptFetcher,
        },
        {
          provide: StorageService,
          useValue: mockStorageService,
        },
        {
          provide: DatabaseService,
          useValue: mockDatabaseService,
        },
        {
          provide: QueueService,
          useValue: mockQueueService,
        },
        {
          provide: YoutubeChannelsService,
          useValue: mockYoutubeChannelsService,
        },
      ],
    }).compile();

    app = module.createNestApplication();
    await app.init();

    service = module.get<YoutubeTranscriptionsExtractionService>(
      YoutubeTranscriptionsExtractionService,
    );
  });

  beforeEach(() => {
    mockReset(mockYouTubeService);
    mockReset(mockTranscriptFetcher);
    mockReset(mockStorageService);
    mockReset(mockDatabaseService);
    mockReset(mockQueueService);
    mockReset(mockYoutubeChannelsService);
  });

  afterAll(async () => {
    await app.close();
  });

  describe('processSingleVideoUrl', () => {
    it('resolves the channel by its database uuid, not the youtube channelId', async () => {
      const channelDbId = 'c23fe6f0-ae5c-409d-910a-2581c7232359';
      mockYoutubeChannelsService.getChannelById.mockResolvedValue(null);

      await expect(
        service.processSingleVideoUrl('https://youtu.be/abc', channelDbId),
      ).rejects.toThrow(
        new Error(
          'Channel c23fe6f0-ae5c-409d-910a-2581c7232359 not found in configuration',
        ),
      );

      expect(mockYoutubeChannelsService.getChannelById).toHaveBeenCalledWith(
        channelDbId,
      );
    });

    it('fetches the transcript through the proxy and enqueues its summary', async () => {
      const channelDbId = 'c23fe6f0-ae5c-409d-910a-2581c7232359';
      mockYoutubeChannelsService.getChannelById.mockResolvedValue({
        id: channelDbId,
        channelId: 'UC123',
        name: 'Test Channel',
        description: 'Test Description',
        maxVideos: 1,
        enabled: true,
        createdAt: new Date(),
        updatedAt: new Date(),
        url: 'https://youtube.com/channel/UC123',
      });
      mockYouTubeService.getVideoMetadata.mockResolvedValue({
        channel: {
          id: 'UC123',
          databaseId: channelDbId,
          name: 'Test Channel',
          description: 'Test Description',
        },
        videoId: 'dQw4w9WgXcQ',
        title: 'Video 1',
        url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
        publishedAt: '2025-01-01',
      });
      mockTranscriptFetcher.fetch.mockResolvedValue({
        method: 'innertube',
        transcript: [{ text: 'Hello', duration: 1000, offset: 0 }],
        transcriptText: 'Hello',
      });
      jest.spyOn(service, 'addTranscription').mockResolvedValue('t-1');

      const id = await service.processSingleVideoUrl(
        'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
        channelDbId,
        'http://proxy:8080',
      );

      expect(id).toBe('t-1');
      expect(mockTranscriptFetcher.fetch).toHaveBeenCalledWith('dQw4w9WgXcQ', {
        proxyUrl: 'http://proxy:8080',
      });
      expect(mockQueueService.addTranscriptionSummaryJob).toHaveBeenCalledWith(
        't-1',
        'Hello',
        'Video 1',
        undefined,
        channelDbId,
      );
    });
  });

  describe('processSingleVideoUrl paths', () => {
    const channelDbId = 'c23fe6f0-ae5c-409d-910a-2581c7232359';
    const videoUrl = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
    const enabledChannel = {
      id: channelDbId,
      channelId: 'UC123',
      name: 'Test Channel',
      description: null,
      maxVideos: 1,
      enabled: true,
      createdAt: new Date(),
      updatedAt: new Date(),
      url: 'https://youtube.com/channel/UC123',
    };
    const metadata = {
      channel: {
        id: 'UC123',
        databaseId: channelDbId,
        name: 'Test Channel',
        description: '',
      },
      videoId: 'dQw4w9WgXcQ',
      title: 'Video 1',
      url: videoUrl,
      publishedAt: '2025-01-01',
    };
    const transcript = [{ text: 'Hello', duration: 1000, offset: 0 }];

    let errorSpy: jest.SpyInstance;

    beforeEach(() => {
      jest.restoreAllMocks();
      errorSpy = jest
        .spyOn(service['logger'], 'error')
        .mockImplementation(() => undefined);
      jest.spyOn(service['logger'], 'log').mockImplementation(() => undefined);
      mockYoutubeChannelsService.getChannelById.mockResolvedValue(
        enabledChannel,
      );
      mockYouTubeService.getVideoMetadata.mockResolvedValue(metadata);
      mockTranscriptFetcher.fetch.mockResolvedValue({
        method: 'alternative',
        transcript,
        transcriptText: 'Hello',
      });
    });

    it('rejects a disabled channel before fetching anything', async () => {
      mockYoutubeChannelsService.getChannelById.mockResolvedValue({
        ...enabledChannel,
        enabled: false,
      });

      await expect(
        service.processSingleVideoUrl(videoUrl, channelDbId),
      ).rejects.toThrow(
        new Error('Channel c23fe6f0-ae5c-409d-910a-2581c7232359 is disabled'),
      );
      expect(mockYouTubeService.getVideoMetadata).not.toHaveBeenCalled();
    });

    it('rejects a URL it cannot read a video id from', async () => {
      await expect(
        service.processSingleVideoUrl(
          'https://www.youtube.com/@channel',
          channelDbId,
        ),
      ).rejects.toThrow(
        new Error('Invalid YouTube URL or unable to extract video ID'),
      );
      expect(mockYouTubeService.getVideoMetadata).not.toHaveBeenCalled();
    });

    it('asks for metadata with the channel fields and an empty description for a null one', async () => {
      jest.spyOn(service, 'addTranscription').mockResolvedValue('t-1');

      await service.processSingleVideoUrl(videoUrl, channelDbId);

      expect(mockYouTubeService.getVideoMetadata).toHaveBeenCalledWith(
        'dQw4w9WgXcQ',
        'UC123',
        'Test Channel',
        '',
        channelDbId,
      );
    });

    it('saves the transcript to storage under the channel database id', async () => {
      jest.spyOn(service, 'addTranscription').mockResolvedValue('t-1');

      await service.processSingleVideoUrl(videoUrl, channelDbId);

      expect(mockStorageService.saveTranscript).toHaveBeenCalledWith(
        channelDbId,
        { ...metadata, transcript, transcriptText: 'Hello' },
      );
    });

    it('passes customPrompt to addTranscription and generateAudio to the summary job', async () => {
      const add = jest
        .spyOn(service, 'addTranscription')
        .mockResolvedValue('t-1');

      await service.processSingleVideoUrl(
        videoUrl,
        channelDbId,
        undefined,
        'Be brief',
        true,
      );

      expect(add).toHaveBeenCalledWith(
        { ...metadata, transcript, transcriptText: 'Hello' },
        undefined,
        'Be brief',
      );
      expect(mockQueueService.addTranscriptionSummaryJob).toHaveBeenCalledWith(
        't-1',
        'Hello',
        'Video 1',
        true,
        channelDbId,
      );
    });

    it('resolves null and enqueues nothing when the video is already stored', async () => {
      jest.spyOn(service, 'addTranscription').mockResolvedValue(null);

      await expect(
        service.processSingleVideoUrl(videoUrl, channelDbId),
      ).resolves.toBeNull();
      expect(
        mockQueueService.addTranscriptionSummaryJob,
      ).not.toHaveBeenCalled();
    });

    it('logs the URL and channel and rethrows when the transcript fetch fails', async () => {
      const failure = new Error('Transcript not available');
      mockTranscriptFetcher.fetch.mockRejectedValue(failure);

      await expect(
        service.processSingleVideoUrl(videoUrl, channelDbId),
      ).rejects.toBe(failure);
      expect(errorSpy).toHaveBeenCalledWith(
        `Error processing video URL ${videoUrl} [channelId=${channelDbId}]: Transcript not available`,
        failure.stack,
      );
      expect(mockStorageService.saveTranscript).not.toHaveBeenCalled();
    });

    it('logs a non-Error rejection as a string with no stack', async () => {
      mockTranscriptFetcher.fetch.mockRejectedValue('rate limited');

      await expect(
        service.processSingleVideoUrl(videoUrl, channelDbId),
      ).rejects.toBe('rate limited');
      expect(errorSpy).toHaveBeenCalledWith(
        `Error processing video URL ${videoUrl} [channelId=${channelDbId}]: rate limited`,
        undefined,
      );
    });
  });

  describe('addTranscription', () => {
    type RowCallback = (err: Error | null, row?: unknown) => void;

    const video: VideoWithTranscript = {
      channel: {
        id: 'UC123',
        databaseId: 'ch-db-1',
        name: 'Channel',
        description: '',
      },
      videoId: 'vid-1',
      title: 'A video',
      url: 'https://www.youtube.com/watch?v=vid-1',
      publishedAt: '2025-01-01',
      thumbnailUrl: 'https://img/vid-1.jpg',
      transcript: [],
      transcriptText: 'Hello',
    };

    const insertAnswers = (err: Error | null, row?: unknown) => {
      const db = {
        get: jest.fn((_sql: string, _params: unknown[], cb: RowCallback) =>
          cb(err, row),
        ),
      };
      mockDatabaseService.getDbConnection.mockReturnValue(db as never);
      return db;
    };

    const uniqueError = (message: string, code?: string) =>
      Object.assign(new Error(message), { code });

    beforeEach(() => {
      jest.restoreAllMocks();
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    it('inserts the row and resolves the id it returns', async () => {
      jest.useFakeTimers({ now: new Date('2026-12-06T10:00:00.000Z') });
      const db = insertAnswers(null, { id: 't-1' });

      await expect(
        service.addTranscription(video, 'A summary', 'Be brief'),
      ).resolves.toBe('t-1');

      const [sql, params] = db.get.mock.calls[0];
      expect(sql).toContain('INSERT INTO youtube_transcriptions');
      expect(sql).toContain('RETURNING id');
      expect(params).toEqual([
        'ch-db-1',
        'A video',
        '2025-01-01',
        'https://www.youtube.com/watch?v=vid-1',
        '2026-12-06T10:00:00.000Z',
        'Hello',
        'A summary',
        'https://img/vid-1.jpg',
        'Be brief',
      ]);
    });

    it('binds an unknown publish date and missing optionals as null', async () => {
      const db = insertAnswers(null, { id: 't-1' });

      await service.addTranscription({
        ...video,
        publishedAt: 'Unknown',
        thumbnailUrl: undefined,
      });

      const params = db.get.mock.calls[0][1];
      expect(params[2]).toBeNull();
      expect(params[6]).toBeNull();
      expect(params[7]).toBeNull();
      expect(params[8]).toBeNull();
    });

    it('resolves null when the insert returns no row', async () => {
      insertAnswers(null, undefined);

      await expect(service.addTranscription(video)).resolves.toBeNull();
    });

    it('resolves null and logs on the Postgres unique violation code', async () => {
      insertAnswers(uniqueError('conflict', PG_UNIQUE_VIOLATION));
      const logSpy = jest
        .spyOn(service['logger'], 'log')
        .mockImplementation(() => undefined);

      await expect(service.addTranscription(video)).resolves.toBeNull();
      expect(logSpy).toHaveBeenCalledWith(
        'Transcription already exists for video: A video [videoId=vid-1, channelId=UC123]',
      );
      logSpy.mockRestore();
    });

    it.each([
      ['a duplicate key message', uniqueError('duplicate key value violates')],
      ['a UNIQUE constraint message', uniqueError('UNIQUE constraint failed')],
      ['any other database error', uniqueError('connection lost', '08006')],
    ])('rejects with %s', async (_label, error) => {
      insertAnswers(error);

      await expect(service.addTranscription(video)).rejects.toBe(error);
    });
  });
});
