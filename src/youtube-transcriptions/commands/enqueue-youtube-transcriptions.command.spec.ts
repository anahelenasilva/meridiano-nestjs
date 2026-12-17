import { QueueService } from '@libs/queue';
import { Logger } from '@nestjs/common';
import { mock, mockReset } from 'jest-mock-extended';
import { buildChannel } from '../../youtube-channels/test-helpers';
import { YoutubeChannelsService } from '../../youtube-channels/youtube-channels.service';
import { UnregisteredUploaderNotifier } from '../services/unregistered-uploader.notifier';
import { YoutubeTranscriptionsService } from '../services/youtube-transcriptions.service';
import { VideoUploader, YouTubeService } from '../services/youtube.service';
import {
  EnqueueYoutubeTranscriptionsCommand,
  UPLOADER_LOOKUP_CONCURRENCY,
} from './enqueue-youtube-transcriptions.command';

describe('EnqueueYoutubeTranscriptionsCommand', () => {
  const mockChannels = mock<YoutubeChannelsService>();
  const mockTranscriptions = mock<YoutubeTranscriptionsService>();
  const mockYoutube = mock<YouTubeService>();
  const mockQueue = mock<QueueService>();
  const mockNotifier = mock<UnregisteredUploaderNotifier>();
  let command: EnqueueYoutubeTranscriptionsCommand;

  type Channel = ReturnType<typeof buildChannel>;

  const fireship = buildChannel({
    id: 'channel-1',
    channelId: 'UCfireship',
    name: 'Fireship',
  });

  const fireshipUpload: VideoUploader = {
    channelId: 'UCfireship',
    name: 'Fireship',
  };

  const registered = (...channels: Channel[]) =>
    mockChannels.getChannelsByExternalIds.mockResolvedValue(
      new Map(channels.map((channel) => [channel.channelId, channel])),
    );

  const uploadersByVideo = (uploaders: Record<string, VideoUploader | Error>) =>
    mockYoutube.getVideoUploader.mockImplementation((videoId) => {
      const uploader = uploaders[videoId];
      return uploader instanceof Error
        ? Promise.reject(uploader)
        : Promise.resolve(uploader);
    });

  beforeEach(() => {
    mockReset(mockChannels);
    mockReset(mockTranscriptions);
    mockReset(mockYoutube);
    mockReset(mockQueue);
    mockReset(mockNotifier);
    command = new EnqueueYoutubeTranscriptionsCommand(
      mockChannels,
      mockTranscriptions,
      mockYoutube,
      mockQueue,
      mockNotifier,
    );
    mockTranscriptions.findExistingVideoUrls.mockResolvedValue(new Set());
    mockQueue.addTranscriptIngestJob.mockResolvedValue('job-1');
    mockYoutube.getVideoUploader.mockResolvedValue(fireshipUpload);
    registered(fireship);
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });

  it('splits the batch into accepted, skipped and rejected', async () => {
    mockTranscriptions.findExistingVideoUrls.mockResolvedValue(
      new Set(['https://www.youtube.com/watch?v=bbb']),
    );

    const result = await command.execute({
      urls: [
        'https://www.youtube.com/watch?v=aaa',
        'https://youtu.be/bbb',
        'https://example.com/not-youtube',
      ],
    });

    expect(result).toEqual({
      accepted: ['https://www.youtube.com/watch?v=aaa'],
      skipped: ['https://www.youtube.com/watch?v=bbb'],
      rejected: [
        {
          url: 'https://example.com/not-youtube',
          reason: 'Not a recognizable YouTube video URL',
        },
      ],
    });
  });

  it('normalizes urls before the duplicate lookup', async () => {
    await command.execute({ urls: ['https://youtu.be/aaa'] });

    expect(mockTranscriptions.findExistingVideoUrls).toHaveBeenCalledWith([
      'https://www.youtube.com/watch?v=aaa',
    ]);
  });

  it('drops duplicates inside the payload itself', async () => {
    const result = await command.execute({
      urls: ['https://youtu.be/aaa', 'https://www.youtube.com/watch?v=aaa'],
    });

    expect(result.accepted).toEqual(['https://www.youtube.com/watch?v=aaa']);
    expect(mockQueue.addTranscriptIngestJob).toHaveBeenCalledTimes(1);
  });

  it('accepts a schemeless youtube url', async () => {
    const result = await command.execute({
      urls: ['youtube.com/watch?v=aaa'],
    });

    expect(result.accepted).toEqual(['https://www.youtube.com/watch?v=aaa']);
    expect(result.rejected).toEqual([]);
  });

  it("enqueues under the uploader's channel with the video id and the batch options", async () => {
    await command.execute({
      urls: ['https://www.youtube.com/watch?v=aaa'],
      customPrompt: 'Focus on architecture',
      generateAudio: true,
    });

    expect(mockYoutube.getVideoUploader).toHaveBeenCalledWith('aaa');
    expect(mockQueue.addTranscriptIngestJob).toHaveBeenCalledWith(
      {
        videoUrl: 'https://www.youtube.com/watch?v=aaa',
        channelDbId: 'channel-1',
        customPrompt: 'Focus on architecture',
        generateAudio: true,
      },
      'aaa',
    );
  });

  it('files each video of a batch under its own uploader', async () => {
    const theo = buildChannel({
      id: 'channel-2',
      channelId: 'UCtheo',
      name: 'Theo',
    });
    registered(fireship, theo);
    uploadersByVideo({
      aaa: fireshipUpload,
      bbb: { channelId: 'UCtheo', name: 'Theo' },
    });

    await command.execute({
      urls: ['https://youtu.be/aaa', 'https://youtu.be/bbb'],
    });

    expect(mockQueue.addTranscriptIngestJob).toHaveBeenCalledWith(
      expect.objectContaining({ channelDbId: 'channel-1' }),
      'aaa',
    );
    expect(mockQueue.addTranscriptIngestJob).toHaveBeenCalledWith(
      expect.objectContaining({ channelDbId: 'channel-2' }),
      'bbb',
    );
  });

  it('looks up each distinct uploader channel id once', async () => {
    await command.execute({
      urls: ['https://youtu.be/aaa', 'https://youtu.be/bbb'],
    });

    expect(mockChannels.getChannelsByExternalIds).toHaveBeenCalledTimes(1);
    expect(mockChannels.getChannelsByExternalIds).toHaveBeenCalledWith([
      'UCfireship',
    ]);
  });

  it('reads the uploader only of videos that are not transcribed yet', async () => {
    mockTranscriptions.findExistingVideoUrls.mockResolvedValue(
      new Set(['https://www.youtube.com/watch?v=bbb']),
    );

    await command.execute({
      urls: ['https://youtu.be/aaa', 'https://youtu.be/bbb'],
    });

    expect(mockYoutube.getVideoUploader).toHaveBeenCalledTimes(1);
    expect(mockYoutube.getVideoUploader).toHaveBeenCalledWith('aaa');
  });

  it('reads at most five uploaders at a time', async () => {
    let running = 0;
    let peak = 0;
    mockYoutube.getVideoUploader.mockImplementation(async () => {
      running++;
      peak = Math.max(peak, running);
      await new Promise((resolve) => setTimeout(resolve, 5));
      running--;
      return fireshipUpload;
    });

    await command.execute({
      urls: Array.from({ length: 12 }, (_, i) => `https://youtu.be/v${i}`),
    });

    expect(UPLOADER_LOOKUP_CONCURRENCY).toBe(5);
    expect(peak).toBe(5);
    expect(mockQueue.addTranscriptIngestJob).toHaveBeenCalledTimes(12);
  });

  it('rejects a video from an unregistered uploader, naming the uploader, and emails it', async () => {
    uploadersByVideo({ aaa: { channelId: 'UCstranger', name: 'Stranger' } });

    const result = await command.execute({ urls: ['https://youtu.be/aaa'] });

    expect(result).toEqual({
      accepted: [],
      skipped: [],
      rejected: [
        {
          url: 'https://www.youtube.com/watch?v=aaa',
          reason:
            'Uploader Stranger (UCstranger) is not a registered YouTube Channel',
        },
      ],
    });
    expect(mockQueue.addTranscriptIngestJob).not.toHaveBeenCalled();
    expect(mockNotifier.notify).toHaveBeenCalledWith([
      {
        videoUrl: 'https://www.youtube.com/watch?v=aaa',
        uploaderName: 'Stranger',
        uploaderChannelId: 'UCstranger',
      },
    ]);
  });

  it("names an unregistered uploader 'unknown' when YouTube reports no name", async () => {
    uploadersByVideo({ aaa: { channelId: 'UCstranger', name: undefined } });

    const result = await command.execute({ urls: ['https://youtu.be/aaa'] });

    expect(result.rejected).toEqual([
      {
        url: 'https://www.youtube.com/watch?v=aaa',
        reason:
          'Uploader unknown (UCstranger) is not a registered YouTube Channel',
      },
    ]);
  });

  it('sends one notification listing every unregistered uploader of the batch', async () => {
    uploadersByVideo({
      aaa: { channelId: 'UCone', name: 'One' },
      bbb: fireshipUpload,
      ccc: { channelId: 'UCtwo', name: 'Two' },
    });

    await command.execute({
      urls: [
        'https://youtu.be/aaa',
        'https://youtu.be/bbb',
        'https://youtu.be/ccc',
      ],
    });

    expect(mockNotifier.notify).toHaveBeenCalledTimes(1);
    expect(mockNotifier.notify).toHaveBeenCalledWith([
      {
        videoUrl: 'https://www.youtube.com/watch?v=aaa',
        uploaderName: 'One',
        uploaderChannelId: 'UCone',
      },
      {
        videoUrl: 'https://www.youtube.com/watch?v=ccc',
        uploaderName: 'Two',
        uploaderChannelId: 'UCtwo',
      },
    ]);
  });

  it('passes an empty list to the notifier when every uploader is registered', async () => {
    await command.execute({ urls: ['https://youtu.be/aaa'] });

    expect(mockNotifier.notify).toHaveBeenCalledWith([]);
  });

  it('rejects a video from a disabled uploader without emailing it', async () => {
    registered({ ...fireship, enabled: false });

    const result = await command.execute({ urls: ['https://youtu.be/aaa'] });

    expect(result.rejected).toEqual([
      {
        url: 'https://www.youtube.com/watch?v=aaa',
        reason: 'YouTube Channel Fireship (UCfireship) is disabled',
      },
    ]);
    expect(mockQueue.addTranscriptIngestJob).not.toHaveBeenCalled();
    expect(mockNotifier.notify).toHaveBeenCalledWith([]);
  });

  it('rejects a video whose info has no channel id and emails it', async () => {
    uploadersByVideo({ aaa: { channelId: undefined, name: 'Mystery' } });

    const result = await command.execute({ urls: ['https://youtu.be/aaa'] });

    expect(result.rejected).toEqual([
      {
        url: 'https://www.youtube.com/watch?v=aaa',
        reason: 'YouTube did not report the uploader channel id',
      },
    ]);
    expect(mockChannels.getChannelsByExternalIds).toHaveBeenCalledWith([]);
    expect(mockNotifier.notify.mock.calls).toStrictEqual([
      [
        [
          {
            videoUrl: 'https://www.youtube.com/watch?v=aaa',
            uploaderName: 'Mystery',
            uploaderChannelId: undefined,
          },
        ],
      ],
    ]);
  });

  it('rejects only the video whose YouTube lookup fails and goes on with the batch', async () => {
    uploadersByVideo({
      aaa: new Error('Video unavailable'),
      bbb: fireshipUpload,
    });

    const result = await command.execute({
      urls: ['https://youtu.be/aaa', 'https://youtu.be/bbb'],
    });

    expect(result).toEqual({
      accepted: ['https://www.youtube.com/watch?v=bbb'],
      skipped: [],
      rejected: [
        {
          url: 'https://www.youtube.com/watch?v=aaa',
          reason: 'Could not read the video from YouTube: Video unavailable',
        },
      ],
    });
    expect(mockNotifier.notify).toHaveBeenCalledWith([]);
    expect(Logger.prototype.warn).toHaveBeenCalledWith(
      'Failed to read the uploader of video https://www.youtube.com/watch?v=aaa: Video unavailable',
    );
  });

  it('reports a non-Error lookup failure by its string form', async () => {
    mockYoutube.getVideoUploader.mockRejectedValue('quota exceeded');

    const result = await command.execute({ urls: ['https://youtu.be/aaa'] });

    expect(result.rejected).toEqual([
      {
        url: 'https://www.youtube.com/watch?v=aaa',
        reason: 'Could not read the video from YouTube: quota exceeded',
      },
    ]);
  });
});
