import { AUDIO_GENERATION_SUCCESS_MESSAGE, AudioJobService } from '@libs/audio';
import { S3Service } from '@libs/s3';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { mock } from 'jest-mock-extended';
import { API_KEY_ALLOWED_KEY } from '../auth/decorators';
import { ConfigService } from '../config/config.service';
import { AudioFilesService } from '../audio-files/audio-files.service';
import { NotesReadService } from '../notes/notes-read.service';
import { ChannelCategoriesService } from '../youtube-channels/channel-categories.service';
import { DismissIngestJobCommand } from './commands/dismiss-ingest-job.command';
import { EnqueueYoutubeTranscriptionsCommand } from './commands/enqueue-youtube-transcriptions.command';
import { MoveTranscriptionChannelCommand } from './commands/move-transcription-channel.command';
import { YoutubeTranscription } from './entities/youtube-transcription.entity';
import { GetYoutubeTranscriptionByIdQuery } from './queries/get-youtube-transcription-by-id.query';
import { ListAllYoutubeTranscriptionsQuery } from './queries/list-all-youtube-transcriptions.query';
import { ListFailedIngestJobsQuery } from './queries/list-failed-ingest-jobs.query';
import { ListTranscriptionsLeanQuery } from './queries/list-transcriptions-lean.query';
import { YoutubeTranscriptionsService } from './services/youtube-transcriptions.service';
import { YoutubeTranscriptionsController } from './youtube-transcriptions.controller';

describe('YoutubeTranscriptionsController', () => {
  let controller: YoutubeTranscriptionsController;
  let mockGetYoutubeTranscriptionByIdQuery: GetYoutubeTranscriptionByIdQuery;
  const mockYoutubeTranscriptionsService = mock<YoutubeTranscriptionsService>();
  const mockAudioJobService = mock<AudioJobService>();
  const mockAudioFilesService = mock<AudioFilesService>();
  const mockS3Service = mock<S3Service>();
  const mockConfigService = mock<ConfigService>();
  const mockNotesReadService = mock<NotesReadService>();
  const mockChannelCategoriesService = mock<ChannelCategoriesService>();
  const mockEnqueueCommand = mock<EnqueueYoutubeTranscriptionsCommand>();
  const mockListFailedIngestJobsQuery = mock<ListFailedIngestJobsQuery>();
  const mockDismissIngestJobCommand = mock<DismissIngestJobCommand>();
  const mockListTranscriptionsLeanQuery = mock<ListTranscriptionsLeanQuery>();
  const mockMoveChannelCommand = mock<MoveTranscriptionChannelCommand>();

  const userId = 'user-1';
  const mockUser = { id: userId };
  const transcriptionId = '11111111-1111-1111-1111-111111111111';
  const mockTranscription: YoutubeTranscription = {
    id: transcriptionId,
    channelId: 'channel-1',
    channelName: 'Test Channel',
    channelExternalId: 'UC-test-channel-external',
    videoTitle: 'Test Video',
    videoUrl: 'https://youtube.com/watch?v=abc',
    processedAt: new Date('2024-01-01'),
    transcriptionText: 'Full transcription text for TTS',
    transcriptionSummary: 'Summary for TTS',
    postedAt: new Date('2024-01-01'),
  };

  beforeEach(() => {
    mockNotesReadService.getActiveNote.mockResolvedValue(null);
    mockNotesReadService.getActiveNotesBySourceIds.mockResolvedValue(new Map());
    mockChannelCategoriesService.getCategoriesForChannels.mockResolvedValue(
      new Map(),
    );
    const mockListAllYoutubeTranscriptionsQuery =
      new ListAllYoutubeTranscriptionsQuery(
        mockYoutubeTranscriptionsService,
        mockNotesReadService,
        mockChannelCategoriesService,
      );
    mockConfigService.getPresignedUrlExpirySeconds.mockReturnValue(3600);
    mockGetYoutubeTranscriptionByIdQuery = new GetYoutubeTranscriptionByIdQuery(
      mockYoutubeTranscriptionsService,
      mockAudioFilesService,
      mockS3Service,
      mockConfigService,
      mockNotesReadService,
    );
    controller = new YoutubeTranscriptionsController(
      mockListAllYoutubeTranscriptionsQuery,
      mockGetYoutubeTranscriptionByIdQuery,
      mockYoutubeTranscriptionsService,
      mockEnqueueCommand,
      mockListFailedIngestJobsQuery,
      mockDismissIngestJobCommand,
      mockAudioJobService,
      mockAudioFilesService,
      mockListTranscriptionsLeanQuery,
      mockMoveChannelCommand,
    );
  });

  describe('moveToChannel', () => {
    const channelId = '44444444-4444-4444-4444-444444444444';

    it('runs the move with the transcription id and channelId, then reports success', async () => {
      mockMoveChannelCommand.execute.mockResolvedValue();

      const result = await controller.moveToChannel(transcriptionId, {
        channelId,
      });

      expect(mockMoveChannelCommand.execute).toHaveBeenCalledWith(
        transcriptionId,
        channelId,
      );
      expect(result).toEqual({ success: true });
    });

    it('is not open to the static api key', () => {
      expect(
        Reflect.getMetadata(
          API_KEY_ALLOWED_KEY,
          YoutubeTranscriptionsController.prototype.moveToChannel,
        ),
      ).toBeUndefined();
    });
  });

  describe('listTranscriptionsLean', () => {
    it('accepts the static api key', () => {
      expect(
        Reflect.getMetadata(
          API_KEY_ALLOWED_KEY,
          YoutubeTranscriptionsController.prototype.listTranscriptionsLean,
        ),
      ).toBe(true);
    });

    it('forwards an undefined user id on the api-key path', async () => {
      const input = { page: 2, perPage: 10, channelId: 'UC-x' };

      await controller.listTranscriptionsLean(undefined, input);

      expect(mockListTranscriptionsLeanQuery.execute).toHaveBeenCalledWith(
        undefined,
        input,
      );
    });

    it('forwards the authenticated user id', async () => {
      await controller.listTranscriptionsLean({ id: 'user-1' }, {});

      expect(mockListTranscriptionsLeanQuery.execute).toHaveBeenCalledWith(
        'user-1',
        {},
      );
    });
  });

  describe('createTranscription', () => {
    it('passes the batch and its options through to the enqueue command', async () => {
      mockEnqueueCommand.execute.mockResolvedValue({
        accepted: ['https://www.youtube.com/watch?v=abc123'],
        skipped: [],
        rejected: [],
      });

      const result = await controller.createTranscription({
        urls: ['https://www.youtube.com/watch?v=abc123'],
        channelId: 'channel-1',
        customPrompt: 'Focus on backend architecture',
        generateAudio: true,
      });

      expect(mockEnqueueCommand.execute).toHaveBeenCalledWith({
        urls: ['https://www.youtube.com/watch?v=abc123'],
        channelDbId: 'channel-1',
        customPrompt: 'Focus on backend architecture',
        generateAudio: true,
      });
      expect(result).toEqual({
        accepted: ['https://www.youtube.com/watch?v=abc123'],
        skipped: [],
        rejected: [],
      });
    });
  });

  describe('getTranscription', () => {
    it('should return transcription without audio when includeAudio is falsy', async () => {
      mockYoutubeTranscriptionsService.getTranscriptionById.mockResolvedValue(
        mockTranscription,
      );

      const result = await controller.getTranscription(
        mockUser,
        transcriptionId,
      );

      expect(result).toEqual({
        transcription: { ...mockTranscription, note: null },
      });
      expect(
        mockYoutubeTranscriptionsService.getTranscriptionById,
      ).toHaveBeenCalledWith(transcriptionId);
    });

    it('returns the transcription with a null note on the api-key path, which has no user', async () => {
      mockYoutubeTranscriptionsService.getTranscriptionById.mockResolvedValue(
        mockTranscription,
      );

      const result = await controller.getTranscription(
        undefined,
        transcriptionId,
      );

      expect(result).toEqual({
        transcription: { ...mockTranscription, note: null },
      });
      expect(mockNotesReadService.getActiveNote).not.toHaveBeenCalled();
    });

    it('should return transcription with audio when includeAudio=true and audio exists', async () => {
      const mockAudio = {
        id: 'audio-1',
        s3_key: 'audio/key.mp3',
        file_size_bytes: 1000,
        duration_seconds: 120,
        presigned_url: 'https://s3.example.com/presigned',
      };
      mockYoutubeTranscriptionsService.getTranscriptionById.mockResolvedValue(
        mockTranscription,
      );
      mockAudioFilesService.getAudioFileBySource.mockResolvedValue({
        id: 'audio-1',
        source_type: 'transcription',
        source_id: transcriptionId,
        s3_bucket: 'bucket',
        s3_key: 'audio/key.mp3',
        file_size_bytes: 1000,
        duration_seconds: 120,
        created_at: new Date(),
      });
      mockS3Service.generatePresignedGetUrl.mockResolvedValue(
        'https://s3.example.com/presigned',
      );

      const result = await controller.getTranscription(
        mockUser,
        transcriptionId,
        'true',
      );

      expect(result).toEqual({
        transcription: { ...mockTranscription, note: null },
        audio: mockAudio,
      });
      expect(mockAudioFilesService.getAudioFileBySource).toHaveBeenCalledWith(
        'transcription',
        transcriptionId,
      );
    });

    it('should return transcription with audio when includeAudio=1', async () => {
      mockYoutubeTranscriptionsService.getTranscriptionById.mockResolvedValue(
        mockTranscription,
      );
      mockAudioFilesService.getAudioFileBySource.mockResolvedValue({
        id: 'audio-1',
        source_type: 'transcription',
        source_id: transcriptionId,
        s3_bucket: 'bucket',
        s3_key: 'audio/key.mp3',
        file_size_bytes: 1000,
        duration_seconds: 120,
        created_at: new Date(),
      });
      mockS3Service.generatePresignedGetUrl.mockResolvedValue(
        'https://s3.example.com/presigned',
      );

      const result = await controller.getTranscription(
        mockUser,
        transcriptionId,
        '1',
      );

      expect(result.audio).toBeDefined();
      expect(result.audio?.presigned_url).toBe(
        'https://s3.example.com/presigned',
      );
    });

    it('should return transcription with audio when includeAudio=yes', async () => {
      mockYoutubeTranscriptionsService.getTranscriptionById.mockResolvedValue(
        mockTranscription,
      );
      mockAudioFilesService.getAudioFileBySource.mockResolvedValue({
        id: 'audio-1',
        source_type: 'transcription',
        source_id: transcriptionId,
        s3_bucket: 'bucket',
        s3_key: 'audio/key.mp3',
        file_size_bytes: 1000,
        duration_seconds: 120,
        created_at: new Date(),
      });
      mockS3Service.generatePresignedGetUrl.mockResolvedValue(
        'https://s3.example.com/presigned',
      );

      const result = await controller.getTranscription(
        mockUser,
        transcriptionId,
        'yes',
      );

      expect(result.audio).toBeDefined();
    });

    it('should throw NotFoundException when transcription does not exist', async () => {
      mockYoutubeTranscriptionsService.getTranscriptionById.mockResolvedValue(
        null,
      );

      await expect(
        controller.getTranscription(
          mockUser,
          '00000000-0000-0000-0000-000000000000',
        ),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('generateAudio', () => {
    it('should return 202 with jobId and message when transcription exists with no audio (initial or re-request after failure)', async () => {
      mockYoutubeTranscriptionsService.getTranscriptionById.mockResolvedValue(
        mockTranscription,
      );
      mockAudioFilesService.getAudioFileBySource.mockResolvedValue(null);
      mockAudioJobService.enqueueAudioJobIfNotDuplicate.mockResolvedValue({
        jobId: 'job-123',
        status: 'queued',
      });

      const result = await controller.generateAudio(mockUser, transcriptionId);

      expect(result).toEqual({
        jobId: 'job-123',
        message: AUDIO_GENERATION_SUCCESS_MESSAGE,
      });
      expect(
        mockAudioJobService.enqueueAudioJobIfNotDuplicate,
      ).toHaveBeenCalledWith({
        sourceType: 'transcription',
        sourceId: transcriptionId,
        text: mockTranscription.transcriptionSummary,
        date: mockTranscription.postedAt,
      });
      expect(mockNotesReadService.getActiveNote).not.toHaveBeenCalled();
    });

    it('should use transcriptionText when transcriptionSummary is empty', async () => {
      const transcriptionWithoutSummary = {
        ...mockTranscription,
        transcriptionSummary: undefined,
      };
      mockYoutubeTranscriptionsService.getTranscriptionById.mockResolvedValue(
        transcriptionWithoutSummary,
      );
      mockAudioFilesService.getAudioFileBySource.mockResolvedValue(null);
      mockAudioJobService.enqueueAudioJobIfNotDuplicate.mockResolvedValue({
        jobId: 'job-456',
        status: 'queued',
      });

      await controller.generateAudio(mockUser, transcriptionId);

      expect(
        mockAudioJobService.enqueueAudioJobIfNotDuplicate,
      ).toHaveBeenCalledWith({
        sourceType: 'transcription',
        sourceId: transcriptionId,
        text: mockTranscription.transcriptionText,
        date: mockTranscription.postedAt,
      });
    });

    it('should throw NotFoundException when transcription does not exist', async () => {
      mockYoutubeTranscriptionsService.getTranscriptionById.mockResolvedValue(
        null,
      );

      await expect(
        controller.generateAudio(
          mockUser,
          '00000000-0000-0000-0000-000000000000',
        ),
      ).rejects.toThrow(NotFoundException);

      expect(
        mockAudioJobService.enqueueAudioJobIfNotDuplicate,
      ).not.toHaveBeenCalled();
    });

    it('should throw ConflictException when audio already exists', async () => {
      mockYoutubeTranscriptionsService.getTranscriptionById.mockResolvedValue(
        mockTranscription,
      );
      mockAudioFilesService.getAudioFileBySource.mockResolvedValue({
        id: 'audio-1',
        source_type: 'transcription',
        source_id: transcriptionId,
        s3_bucket: 'bucket',
        s3_key: 'key',
        file_size_bytes: 1000,
        created_at: new Date(),
      });

      const result = controller.generateAudio(mockUser, transcriptionId);

      await expect(result).rejects.toThrow(ConflictException);
      await expect(result).rejects.toMatchObject({
        message:
          'Audio already exists for this resource. Use the detail endpoint with includeAudio=true to fetch the audio.',
      });

      expect(
        mockAudioJobService.enqueueAudioJobIfNotDuplicate,
      ).not.toHaveBeenCalled();
    });

    it('should throw BadRequestException when transcription has no content', async () => {
      const emptyTranscription = {
        ...mockTranscription,
        transcriptionText: '',
        transcriptionSummary: '',
      };
      mockYoutubeTranscriptionsService.getTranscriptionById.mockResolvedValue(
        emptyTranscription,
      );
      mockAudioFilesService.getAudioFileBySource.mockResolvedValue(null);

      await expect(
        controller.generateAudio(mockUser, transcriptionId),
      ).rejects.toThrow(BadRequestException);

      expect(
        mockAudioJobService.enqueueAudioJobIfNotDuplicate,
      ).not.toHaveBeenCalled();
    });

    it('should throw ConflictException when generation is already in progress', async () => {
      mockYoutubeTranscriptionsService.getTranscriptionById.mockResolvedValue(
        mockTranscription,
      );
      mockAudioFilesService.getAudioFileBySource.mockResolvedValue(null);
      mockAudioJobService.enqueueAudioJobIfNotDuplicate.mockResolvedValue(null);

      const result = controller.generateAudio(mockUser, transcriptionId);

      await expect(result).rejects.toThrow(ConflictException);
      await expect(result).rejects.toMatchObject({
        message: 'Audio generation is already in progress for this resource.',
      });
    });
  });
});
