import { Injectable } from '@nestjs/common';
import { Innertube } from 'youtubei.js/web';
import { VideoMetadata } from '../../shared/types/video';

@Injectable()
export class YouTubeService {
  private youtube: Innertube | null = null;

  private async getClient(): Promise<Innertube> {
    this.youtube ??= await Innertube.create({
      generate_session_locally: true,
      lang: 'en',
      location: 'US',
      retrieve_player: false,
    });

    if (!this.youtube) {
      throw new Error('Failed to initialize YouTube client');
    }

    return this.youtube;
  }

  async getVideoMetadata(
    videoId: string,
    channelId: string,
    channelName: string,
    channelDescription: string,
    channelDatabaseId: string,
  ): Promise<VideoMetadata> {
    try {
      const youtube = await this.getClient();

      console.log(`Fetching metadata for video: ${videoId}`);

      const info = await youtube.getInfo(videoId);
      const basicInfo = info.basic_info;

      const metadata: VideoMetadata = {
        channel: {
          id: channelId,
          databaseId: channelDatabaseId,
          name: channelName,
          description: channelDescription,
        },
        videoId: videoId,
        title: basicInfo.title || 'No title',
        url: `https://www.youtube.com/watch?v=${videoId}`,
        publishedAt: basicInfo.start_timestamp
          ? new Date(basicInfo.start_timestamp).toISOString()
          : new Date().toISOString(),
        description: basicInfo.short_description || undefined,
        thumbnailUrl: basicInfo.thumbnail?.[0]?.url || undefined,
      };

      console.log(`Successfully fetched metadata for video: ${metadata.title}`);
      return metadata;
    } catch (error) {
      console.error(`Error fetching metadata for video ${videoId}:`, error);
      throw error;
    }
  }
}
