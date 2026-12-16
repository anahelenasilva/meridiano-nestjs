import { BadRequestException, NotFoundException } from '@nestjs/common';
import { mock, mockReset } from 'jest-mock-extended';
import { YoutubeChannelsService } from '../../youtube-channels/youtube-channels.service';
import { YoutubeTranscriptionsService } from '../services/youtube-transcriptions.service';
import { MoveTranscriptionChannelCommand } from './move-transcription-channel.command';

type YoutubeChannel = NonNullable<
  Awaited<ReturnType<YoutubeChannelsService['getChannelById']>>
>;

describe('MoveTranscriptionChannelCommand', () => {
  const channelsService = mock<YoutubeChannelsService>();
  const transcriptionsService = mock<YoutubeTranscriptionsService>();
  let command: MoveTranscriptionChannelCommand;

  const transcriptionId = '33333333-3333-3333-3333-333333333333';
  const channelId = '44444444-4444-4444-4444-444444444444';

  const buildChannel = (
    overrides: Partial<YoutubeChannel> = {},
  ): YoutubeChannel => ({
    id: channelId,
    channelId: 'UC-target',
    name: 'Target Channel',
    url: 'https://www.youtube.com/@target',
    description: '',
    enabled: true,
    maxVideos: null,
    createdAt: new Date('2026-08-16T12:00:00.000Z'),
    updatedAt: new Date('2026-08-16T12:00:00.000Z'),
    ...overrides,
  });

  beforeEach(() => {
    mockReset(channelsService);
    mockReset(transcriptionsService);
    command = new MoveTranscriptionChannelCommand(
      channelsService,
      transcriptionsService,
    );
  });

  it('updates the transcription to the target channel', async () => {
    channelsService.getChannelById.mockResolvedValue(buildChannel());

    await command.execute(transcriptionId, channelId);

    expect(channelsService.getChannelById).toHaveBeenCalledWith(channelId);
    expect(transcriptionsService.updateChannel).toHaveBeenCalledWith(
      transcriptionId,
      channelId,
    );
  });

  it('moves the transcription into a disabled channel', async () => {
    channelsService.getChannelById.mockResolvedValue(
      buildChannel({ enabled: false }),
    );

    await command.execute(transcriptionId, channelId);

    expect(transcriptionsService.updateChannel).toHaveBeenCalledWith(
      transcriptionId,
      channelId,
    );
  });

  it('rejects an unknown channel with BadRequestException and updates nothing', async () => {
    channelsService.getChannelById.mockResolvedValue(null);

    await expect(command.execute(transcriptionId, channelId)).rejects.toThrow(
      new BadRequestException(`YouTube channel ${channelId} not found`),
    );
    expect(transcriptionsService.updateChannel).not.toHaveBeenCalled();
  });

  it('passes on the NotFoundException for an unknown transcription', async () => {
    channelsService.getChannelById.mockResolvedValue(buildChannel());
    transcriptionsService.updateChannel.mockRejectedValue(
      new NotFoundException('YouTube transcription not found'),
    );

    await expect(command.execute(transcriptionId, channelId)).rejects.toThrow(
      new NotFoundException('YouTube transcription not found'),
    );
  });
});
