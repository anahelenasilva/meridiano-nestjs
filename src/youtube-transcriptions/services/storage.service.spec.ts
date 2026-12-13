import { QueueService } from '@libs/queue';
import { Logger } from '@nestjs/common';
import { mock } from 'jest-mock-extended';
import * as fs from 'fs/promises';
import * as path from 'path';
import { ConfigService } from '../../config/config.service';
import { VideoWithTranscript } from '../../shared/types/video';
import { StorageService } from './storage.service';

jest.mock('fs/promises');

describe('StorageService', () => {
  let service: StorageService;
  const mockConfigService = mock<ConfigService>();
  const mockQueueService = mock<QueueService>();
  const mockedFs = fs as jest.Mocked<typeof fs>;

  const channelId = 'UC123';
  const videoData = {
    videoId: 'vid-1',
    title: 'Test Video',
  } as VideoWithTranscript;

  const savedPath = path.join('./transcripts', 'UC123_20260102_030405.json');

  beforeEach(() => {
    jest.useFakeTimers({ now: new Date(2026, 0, 2, 3, 4, 5) });
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    mockedFs.access.mockResolvedValue(undefined);
    mockedFs.writeFile.mockResolvedValue(undefined);
    service = new StorageService(mockConfigService, mockQueueService);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  describe('saveTranscript', () => {
    it('enqueues a backup job with filePath and channelId when the bucket is configured', async () => {
      mockConfigService.getTranscriptsBackupBucketName.mockReturnValue(
        'meridiano-yt-transcripts-bkp',
      );

      await service.saveTranscript(channelId, videoData);

      expect(mockQueueService.addTranscriptBackupJob).toHaveBeenCalledTimes(1);
      expect(mockQueueService.addTranscriptBackupJob).toHaveBeenCalledWith({
        filePath: savedPath,
        channelId,
      });
    });

    it('does not enqueue and warns when the backup bucket is unset', async () => {
      mockConfigService.getTranscriptsBackupBucketName.mockReturnValue(
        undefined,
      );
      const warnSpy = jest.spyOn(Logger.prototype, 'warn');

      await service.saveTranscript(channelId, videoData);

      expect(mockQueueService.addTranscriptBackupJob).not.toHaveBeenCalled();
      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining('TRANSCRIPTS_BACKUP_BUCKET_NAME is not set'),
      );
    });

    it('does not throw into the processing flow when enqueue fails', async () => {
      mockConfigService.getTranscriptsBackupBucketName.mockReturnValue(
        'meridiano-yt-transcripts-bkp',
      );
      mockQueueService.addTranscriptBackupJob.mockRejectedValue(
        new Error('redis down'),
      );

      await expect(
        service.saveTranscript(channelId, videoData),
      ).resolves.toBeUndefined();
      expect(mockedFs.writeFile).toHaveBeenCalledTimes(1);
    });

    it('logs the enqueue failure with the file path and error message', async () => {
      mockConfigService.getTranscriptsBackupBucketName.mockReturnValue(
        'meridiano-yt-transcripts-bkp',
      );
      mockQueueService.addTranscriptBackupJob.mockRejectedValue(
        new Error('redis down'),
      );
      const errorSpy = jest
        .spyOn(Logger.prototype, 'error')
        .mockImplementation(() => undefined);

      await service.saveTranscript(channelId, videoData);

      expect(errorSpy).toHaveBeenCalledWith(
        `Failed to enqueue transcript backup for file ${savedPath}:`,
        'redis down',
      );
    });

    it('writes the video as JSON to <channelId>_<YYYYMMDD_HHMMSS>.json in ./transcripts', async () => {
      await service.saveTranscript(channelId, videoData);

      expect(mockedFs.writeFile).toHaveBeenCalledWith(
        savedPath,
        JSON.stringify(videoData, null, 2),
        'utf-8',
      );
      expect(console.log).toHaveBeenCalledWith(
        `Saved transcript to: ${savedPath}`,
      );
    });

    it('checks ./transcripts exists and does not create it again', async () => {
      await service.saveTranscript(channelId, videoData);

      expect(mockedFs.access).toHaveBeenCalledWith('./transcripts');
      expect(mockedFs.mkdir).not.toHaveBeenCalled();
    });

    it('creates ./transcripts recursively when it is missing', async () => {
      mockedFs.access.mockRejectedValue(new Error('ENOENT'));

      await service.saveTranscript(channelId, videoData);

      expect(mockedFs.mkdir).toHaveBeenCalledWith('./transcripts', {
        recursive: true,
      });
      expect(console.log).toHaveBeenCalledWith(
        'Creating output directory: ./transcripts',
      );
    });

    it('logs and rethrows a write failure without enqueueing a backup', async () => {
      const writeError = new Error('disk full');
      mockedFs.writeFile.mockRejectedValue(writeError);

      await expect(service.saveTranscript(channelId, videoData)).rejects.toBe(
        writeError,
      );
      expect(console.error).toHaveBeenCalledWith(
        'Error saving transcript for video Test Video (vid-1):',
        writeError,
      );
      expect(mockQueueService.addTranscriptBackupJob).not.toHaveBeenCalled();
    });
  });
});
