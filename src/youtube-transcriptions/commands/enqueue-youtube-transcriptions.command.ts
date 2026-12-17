import { QueueService } from '@libs/queue';
import { Injectable, Logger } from '@nestjs/common';
import {
  YoutubeChannel,
  YoutubeChannelsService,
} from '../../youtube-channels/youtube-channels.service';
import { canonicalVideoUrl } from '../helpers/canonical-video-url';
import { extractVideoId } from '../helpers/extract-video-id';
import { mapWithConcurrency } from '../helpers/map-with-concurrency';
import {
  UnregisteredUploader,
  UnregisteredUploaderNotifier,
} from '../services/unregistered-uploader.notifier';
import { YoutubeTranscriptionsService } from '../services/youtube-transcriptions.service';
import { VideoUploader, YouTubeService } from '../services/youtube.service';

export type EnqueueYoutubeTranscriptionsInput = {
  urls: string[];
  customPrompt?: string;
  generateAudio?: boolean;
};

export type EnqueueTranscriptionsResponse = {
  accepted: string[];
  skipped: string[];
  rejected: { url: string; reason: string }[];
};

export const UPLOADER_LOOKUP_CONCURRENCY = 5;

const NOT_A_YOUTUBE_URL = 'Not a recognizable YouTube video URL';
const NO_UPLOADER_CHANNEL_ID = 'YouTube did not report the uploader channel id';

type Candidate = { videoId: string; videoUrl: string };

type UploaderLookup =
  | { ok: true; uploader: VideoUploader }
  | { ok: false; error: string };

type Filing =
  | { ok: true; channel: YoutubeChannel }
  | {
      ok: false;
      reason: string;
      unregistered?: Omit<UnregisteredUploader, 'videoUrl'>;
    };

@Injectable()
export class EnqueueYoutubeTranscriptionsCommand {
  private readonly logger = new Logger(
    EnqueueYoutubeTranscriptionsCommand.name,
  );

  constructor(
    private readonly youtubeChannelsService: YoutubeChannelsService,
    private readonly youtubeTranscriptionsService: YoutubeTranscriptionsService,
    private readonly youtubeService: YouTubeService,
    private readonly queueService: QueueService,
    private readonly unregisteredUploaderNotifier: UnregisteredUploaderNotifier,
  ) {}

  async execute(
    input: EnqueueYoutubeTranscriptionsInput,
  ): Promise<EnqueueTranscriptionsResponse> {
    const { urls, customPrompt, generateAudio } = input;

    const rejected: { url: string; reason: string }[] = [];
    const candidates = new Map<string, string>();

    for (const url of urls) {
      const trimmed = url.trim();
      // extractVideoId parses with `new URL()`, which throws on a schemeless
      // string. A share-sheet or hand-typed link (e.g. "youtube.com/watch?v=x")
      // has no scheme, so assume https rather than reject a valid video URL.
      // https://developer.mozilla.org/en-US/docs/Web/API/URL/URL#exceptions
      const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)
        ? trimmed
        : `https://${trimmed}`;
      const videoId = extractVideoId(withScheme);

      if (!videoId) {
        rejected.push({ url, reason: NOT_A_YOUTUBE_URL });
        continue;
      }

      candidates.set(videoId, canonicalVideoUrl(videoId));
    }

    const existing =
      await this.youtubeTranscriptionsService.findExistingVideoUrls([
        ...candidates.values(),
      ]);

    const skipped: string[] = [];
    const fresh: Candidate[] = [];

    for (const [videoId, videoUrl] of candidates) {
      if (existing.has(videoUrl)) {
        skipped.push(videoUrl);
      } else {
        fresh.push({ videoId, videoUrl });
      }
    }

    const lookups = await mapWithConcurrency(
      fresh,
      UPLOADER_LOOKUP_CONCURRENCY,
      (candidate) => this.lookUpUploader(candidate),
    );

    const uploaderChannelIds = lookups.flatMap((lookup) =>
      lookup.ok && lookup.uploader.channelId ? [lookup.uploader.channelId] : [],
    );
    const channels = await this.youtubeChannelsService.getChannelsByExternalIds(
      [...new Set(uploaderChannelIds)],
    );

    const accepted: string[] = [];
    const unregistered: UnregisteredUploader[] = [];

    for (const [index, { videoId, videoUrl }] of fresh.entries()) {
      const filing = this.fileUnderUploader(lookups[index], channels);

      if (!filing.ok) {
        rejected.push({ url: videoUrl, reason: filing.reason });
        if (filing.unregistered) {
          unregistered.push({ videoUrl, ...filing.unregistered });
        }
        continue;
      }

      await this.queueService.addTranscriptIngestJob(
        {
          videoUrl,
          channelDbId: filing.channel.id,
          customPrompt,
          generateAudio,
        },
        videoId,
      );

      accepted.push(videoUrl);
    }

    await this.unregisteredUploaderNotifier.notify(unregistered);

    return { accepted, skipped, rejected };
  }

  private fileUnderUploader(
    lookup: UploaderLookup,
    channels: Map<string, YoutubeChannel>,
  ): Filing {
    if (!lookup.ok) {
      return {
        ok: false,
        reason: `Could not read the video from YouTube: ${lookup.error}`,
      };
    }

    const { uploader } = lookup;
    const unregistered = {
      uploaderName: uploader.name,
      uploaderChannelId: uploader.channelId,
    };

    if (!uploader.channelId) {
      return { ok: false, reason: NO_UPLOADER_CHANNEL_ID, unregistered };
    }

    const channel = channels.get(uploader.channelId);

    if (!channel) {
      return {
        ok: false,
        reason: `Uploader ${uploader.name ?? 'unknown'} (${uploader.channelId}) is not a registered YouTube Channel`,
        unregistered,
      };
    }

    if (channel.enabled === false) {
      return {
        ok: false,
        reason: `YouTube Channel ${channel.name} (${channel.channelId}) is disabled`,
      };
    }

    return { ok: true, channel };
  }

  private async lookUpUploader({
    videoId,
    videoUrl,
  }: Candidate): Promise<UploaderLookup> {
    try {
      return {
        ok: true,
        uploader: await this.youtubeService.getVideoUploader(videoId),
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(
        `Failed to read the uploader of video ${videoUrl}: ${message}`,
      );
      return { ok: false, error: message };
    }
  }
}
