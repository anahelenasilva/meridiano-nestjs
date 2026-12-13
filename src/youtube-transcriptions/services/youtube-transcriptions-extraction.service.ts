import { DatabaseService, isUniqueViolation, queryOne } from '@libs/database';
import { QueueService } from '@libs/queue';
import { Injectable, Logger } from '@nestjs/common';
import { VideoWithTranscript } from '../../shared/types/video';
import { YoutubeChannelsService } from '../../youtube-channels/youtube-channels.service';
import { extractVideoId } from '../helpers/extract-video-id';
import { StorageService } from './storage.service';
import { TranscriptFetcherService } from './transcript-fetcher.service';
import { YouTubeService } from './youtube.service';

@Injectable()
export class YoutubeTranscriptionsExtractionService {
  private readonly logger = new Logger(
    YoutubeTranscriptionsExtractionService.name,
  );

  constructor(
    private readonly youtubeService: YouTubeService,
    private readonly transcriptFetcher: TranscriptFetcherService,
    private readonly storageService: StorageService,
    private readonly databaseService: DatabaseService,
    private readonly queueService: QueueService,
    private readonly youtubeChannelsService: YoutubeChannelsService,
  ) {}

  async processSingleVideoUrl(
    videoUrl: string,
    channelDbId: string,
    proxyUrl?: string,
    customPrompt?: string,
    generateAudio?: boolean,
  ): Promise<string | null> {
    try {
      this.logger.log(
        `Processing single video: ${videoUrl} [channelId=${channelDbId}]`,
      );

      const channelConfig =
        await this.youtubeChannelsService.getChannelById(channelDbId);

      if (!channelConfig) {
        throw new Error(`Channel ${channelDbId} not found in configuration`);
      }

      if (channelConfig.enabled === false) {
        throw new Error(`Channel ${channelDbId} is disabled`);
      }

      const videoId = extractVideoId(videoUrl);

      if (!videoId) {
        throw new Error('Invalid YouTube URL or unable to extract video ID');
      }

      const videoMetadata = await this.youtubeService.getVideoMetadata(
        videoId,
        channelConfig.channelId,
        channelConfig.name,
        channelConfig.description || '',
        channelConfig.id,
      );

      const { transcript, transcriptText } = await this.transcriptFetcher.fetch(
        videoId,
        { proxyUrl },
      );

      const videoWithTranscript: VideoWithTranscript = {
        ...videoMetadata,
        transcript,
        transcriptText,
      };

      await this.storageService.saveTranscript(
        channelDbId,
        videoWithTranscript,
      );

      const transcriptionId = await this.addTranscription(
        videoWithTranscript,
        undefined,
        customPrompt,
      );

      if (transcriptionId === null) {
        this.logger.log(
          `Video already exists in database [videoId=${videoId}, channelId=${channelDbId}]`,
        );
        return null;
      }

      this.logger.log(
        `Enqueueing summary generation for transcription ID ${transcriptionId}... [videoId=${videoId}, channelId=${channelDbId}]`,
      );
      await this.queueService.addTranscriptionSummaryJob(
        transcriptionId,
        transcriptText,
        videoWithTranscript.title,
        generateAudio,
        channelDbId,
      );

      this.logger.log(
        `✓ Successfully processed video: ${videoMetadata.title} (ID: ${transcriptionId}) [videoId=${videoId}, channelId=${channelDbId}]`,
      );

      return transcriptionId;
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : String(error);
      this.logger.error(
        `Error processing video URL ${videoUrl} [channelId=${channelDbId}]: ${errorMessage}`,
        error instanceof Error ? error.stack : undefined,
      );
      throw error;
    }
  }

  async addTranscription(
    videoData: VideoWithTranscript,
    transcriptionSummary?: string,
    customPrompt?: string,
  ): Promise<string | null> {
    const db = this.databaseService.getDbConnection();

    try {
      const row = await queryOne<{ id: string }>(
        db,
        `
        INSERT INTO youtube_transcriptions (
          channel_id, video_title, posted_at, video_url,
          processed_at, transcription_text, transcription_summary, thumbnail_url, custom_prompt
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        RETURNING id
      `,
        [
          videoData.channel.databaseId,
          videoData.title,
          videoData.publishedAt !== 'Unknown' ? videoData.publishedAt : null,
          videoData.url,
          new Date().toISOString(),
          videoData.transcriptText,
          transcriptionSummary || null,
          videoData.thumbnailUrl || null,
          customPrompt || null,
        ],
      );
      return row?.id ?? null;
    } catch (err) {
      if (isUniqueViolation(err)) {
        this.logger.log(
          `Transcription already exists for video: ${videoData.title} [videoId=${videoData.videoId}, channelId=${videoData.channel?.id}]`,
        );
        return null;
      }
      throw err;
    }
  }
}
