import { Injectable } from '@nestjs/common';
import { Innertube } from 'youtubei.js/web';
import type { Helpers, YTNodes } from 'youtubei.js/web';
import { ChannelConfig } from '../../shared/types/channel';
import { VideoMetadata } from '../../shared/types/video';
import { parseRelativeTime } from '../helpers/parse-relative-time';

// Compares the node's type string instead of calling is(YTNodes.Video),
// because the jest youtubei.js mock has no YTNodes. The string is the one is()
// uses.
const isVideo = (node: Helpers.YTNode): node is YTNodes.Video =>
  node.type === 'Video';

@Injectable()
export class YouTubeService {
  private youtube: Innertube | null = null;

  private async initialize() {
    if (!this.youtube) {
      this.youtube = await Innertube.create({
        generate_session_locally: true,
        lang: 'en',
        location: 'US',
        retrieve_player: false,
      });
    }
  }

  async getVideoMetadata(
    videoId: string,
    channelId: string,
    channelName: string,
    channelDescription: string,
    channelDatabaseId: string,
  ): Promise<VideoMetadata> {
    try {
      await this.initialize();

      if (!this.youtube) {
        throw new Error('Failed to initialize YouTube client');
      }

      console.log(`Fetching metadata for video: ${videoId}`);

      const info = await this.youtube.getInfo(videoId);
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

  async getChannelVideos(channelConfig: ChannelConfig) {
    try {
      await this.initialize();

      if (!this.youtube) {
        throw new Error('Failed to initialize YouTube client');
      }

      const {
        channelId,
        channelName,
        channelDescription,
        maxVideos,
        databaseId,
      } = channelConfig;

      console.log(`Fetching videos from channel ${channelName}`);

      const channelData = await this.youtube.getChannel(channelId);
      const videos = await channelData.getVideos();

      const videoMetadataList: VideoMetadata[] = videos.videos
        .filter(isVideo)
        .slice(0, maxVideos)
        .map((video) => ({
          channel: {
            id: channelId,
            databaseId,
            name: channelName,
            description: channelDescription,
          },
          videoId: video.video_id,
          title: video.title.text || 'No title',
          url: `https://www.youtube.com/watch?v=${video.video_id}`,
          publishedAt: parseRelativeTime(video.published?.text || 'Unknown'),
          description: video.description || undefined,
          thumbnailUrl: video.thumbnails[0]?.url || undefined,
        }));

      console.log(
        `Found ${videoMetadataList.length} videos from channel ${channelName}`,
      );
      return videoMetadataList;
    } catch (error) {
      console.error(
        `Error fetching videos from channel ${channelConfig.channelId}: ${channelConfig.channelName}:`,
        error,
      );
      throw error;
    }
  }
}
