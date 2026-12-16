import { BadRequestException, Injectable } from '@nestjs/common';
import { YoutubeChannelsService } from '../../youtube-channels/youtube-channels.service';
import { YoutubeTranscriptionsService } from '../services/youtube-transcriptions.service';

@Injectable()
export class MoveTranscriptionChannelCommand {
  constructor(
    private readonly youtubeChannelsService: YoutubeChannelsService,
    private readonly youtubeTranscriptionsService: YoutubeTranscriptionsService,
  ) {}

  async execute(transcriptionId: string, channelId: string): Promise<void> {
    const channel = await this.youtubeChannelsService.getChannelById(channelId);

    if (!channel) {
      throw new BadRequestException(`YouTube channel ${channelId} not found`);
    }

    await this.youtubeTranscriptionsService.updateChannel(
      transcriptionId,
      channel.id,
    );
  }
}
