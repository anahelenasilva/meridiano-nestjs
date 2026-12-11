export class InnertubeTranscriptFetchError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InnertubeTranscriptFetchError';
  }
}

export class InnertubeTimedTextFetchError extends InnertubeTranscriptFetchError {
  constructor(options: {
    cause?: unknown;
    url: string;
    videoId: string;
    status?: number;
  }) {
    const message = options.status
      ? `Failed to fetch timedtext XML for video ${options.videoId} from ${options.url} (status: ${options.status})`
      : `Failed to fetch timedtext XML for video ${options.videoId} from ${options.url}`;
    super(message);
    this.name = 'InnertubeTimedTextFetchError';
    if (options.cause) {
      this.cause = options.cause;
    }
  }
}

export class InnertubeClientCreateError extends InnertubeTranscriptFetchError {
  constructor(options: { cause?: unknown; videoId: string }) {
    super(`Failed to create Innertube client for video ${options.videoId}`);
    this.name = 'InnertubeClientCreateError';
    if (options.cause) {
      this.cause = options.cause;
    }
  }
}

export class InnertubeBasicInfoError extends InnertubeTranscriptFetchError {
  constructor(options: { cause?: unknown; videoId: string }) {
    super(`Failed to fetch basic info for video ${options.videoId}`);
    this.name = 'InnertubeBasicInfoError';
    if (options.cause) {
      this.cause = options.cause;
    }
  }
}

export class InnertubeNoCaptionTracksError extends InnertubeTranscriptFetchError {
  constructor(options: { videoId: string }) {
    super(`No caption tracks available for video ${options.videoId}`);
    this.name = 'InnertubeNoCaptionTracksError';
  }
}

export class InnertubeNoValidCaptionUrlError extends InnertubeTranscriptFetchError {
  constructor(options: { videoId: string; availableLanguages: string[] }) {
    super(
      `No valid caption URL found for video ${options.videoId}. Available languages: ${options.availableLanguages.join(', ')}`,
    );
    this.name = 'InnertubeNoValidCaptionUrlError';
  }
}

export class InnertubeTranscriptParseError extends InnertubeTranscriptFetchError {
  constructor(options: { videoId: string }) {
    super(`Failed to parse transcript XML for video ${options.videoId}`);
    this.name = 'InnertubeTranscriptParseError';
  }
}
