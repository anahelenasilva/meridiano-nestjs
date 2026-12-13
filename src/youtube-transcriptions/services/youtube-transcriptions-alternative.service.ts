import { Injectable } from '@nestjs/common';
import { YoutubeTranscript } from 'youtube-transcript-plus';
import { TranscriptItem } from '../../shared/types/video';
import type { TranscriptSource } from './transcript-fetcher.service';

type PlayerFetchParams = {
  url: string;
  method?: string;
  body?: string;
  headers?: Record<string, string>;
  userAgent?: string;
};

type PlayerResponse = {
  captions?: {
    playerCaptionsTracklistRenderer?: {
      captionTracks?: unknown[];
      audioTracks?: { captionTrackIndices?: number[] }[];
      defaultAudioTrackIndex?: number;
    };
  };
};

// youtube-transcript-plus takes the first caption track, and YouTube sorts
// tracks by language name, so an auto-dubbed video can start with a dub. The
// default audio track's first caption index points at the original language.
// node_modules/youtube-transcript-plus/dist/youtube-transcript-plus.js (tracks[0])
export const fetchPlayerWithOriginalTrackFirst = async ({
  url,
  method,
  body,
  headers,
  userAgent,
}: PlayerFetchParams): Promise<Response> => {
  const response = await fetch(url, {
    method,
    body,
    headers: { ...(userAgent && { 'User-Agent': userAgent }), ...headers },
  });
  if (!response.ok) return response;

  const player = (await response.json()) as PlayerResponse;
  const tracklist = player.captions?.playerCaptionsTracklistRenderer;
  const tracks = tracklist?.captionTracks;
  const originalIndex =
    tracklist?.audioTracks?.[tracklist.defaultAudioTrackIndex ?? 0]
      ?.captionTrackIndices?.[0];

  if (tracks && originalIndex !== undefined && tracks[originalIndex]) {
    tracklist.captionTracks = [
      tracks[originalIndex],
      ...tracks.filter((_, index) => index !== originalIndex),
    ];
  }

  return Response.json(player);
};

@Injectable()
export class YoutubeTranscriptionsAlternativeService
  implements TranscriptSource
{
  readonly method = 'alternative';

  extractYouTubeId(input: string): string | null {
    if (!input) return null;
    const raw = String(input).trim();
    if (/^[a-zA-Z0-9_-]{11}$/.test(raw)) return raw;
    const m = raw.match(/(?:v=|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
    return m ? m[1] : null;
  }

  private decodeHtmlEntities(input: string): string {
    if (!input) return input;
    let text = input;
    for (let i = 0; i < 2; i++) {
      const decoded = text
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'")
        .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
        .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) =>
          String.fromCodePoint(parseInt(hex, 16)),
        );
      if (decoded === text) break;
      text = decoded;
    }
    return text;
  }

  async fetchTranscript(videoId: string): Promise<TranscriptItem[]> {
    const id = this.extractYouTubeId(videoId);
    if (!id) {
      throw new Error(`Invalid YouTube video ID: ${videoId}`);
    }

    const transcript = await YoutubeTranscript.fetchTranscript(id, {
      playerFetch: fetchPlayerWithOriginalTrackFirst,
    });

    return transcript.map((entry) => {
      const decodedText = this.decodeHtmlEntities(entry.text);
      return {
        text: decodedText,
        duration: entry.duration ?? 0,
        offset: entry.offset,
      };
    });
  }
}
