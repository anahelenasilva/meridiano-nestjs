import { FeedProfile } from '../shared/types/feed';

export type ArticleEmailsNotifications = {
  failureNotificationEmail: string;
  failureNotificationEmailFrom: string;
};

export type AudioFailureNotification = {
  to: string;
  from: string;
};

export type EmbeddingFailureNotification = {
  to: string;
  from: string;
};

export const VALID_CHAT_MODELS = {
  openai: 'gpt-6-luna',
  deepseek: 'deepseek-flash',
} as const;
export type ValidChatModel = keyof typeof VALID_CHAT_MODELS;
export const CHAT_MODEL_IDS = Object.keys(
  VALID_CHAT_MODELS,
) as ValidChatModel[];

export const VALID_TTS_MODELS = {
  openai: 'gpt-realtime-2.1-mini',
  groq: 'canopylabs/orpheus-v1-english',
} as const;
export type ValidTtsModel = keyof typeof VALID_TTS_MODELS;

export type ProcessingMode = 'chunked' | 'full-context';

export type Config = {
  prompts: {
    articleSummary: string;
    impactRating: string;
    categoryClassification: string;
    clusterAnalysis: string;
    briefSynthesis: string;
    customBriefing: string;
    transcriptionSummary: string;
    transcriptionAnalysis: string;
    transcriptionClassification: string;
  };
  processing: {
    briefingArticleLookbackHours: number;
    minArticlesForBriefing: number;
    articlesPerPage: number;
    clustersQtd: number;
    clusterAnalysisDelayMs: number;
    articleProcessingDelayMs: number;
  };
  models: {
    deepseekChatModel: string;
    openaiChatModel: string;
    embeddingModel: string;
    enabledChatModel: ValidChatModel;
    enabledTtsModel: ValidTtsModel;
    openaiTtsVoice: string;
    groqTtsVoice: string;
    maxTokens: number;
    temperature: number;
  };
  app: {
    defaultFeedProfile: FeedProfile;
    maxArticlesForScrapping: number;
  };
  youtubeTranscriptions: {
    channels: {
      [channelId: string]: {
        name: string;
        url: string;
        description: string;
        enabled: boolean;
        maxVideos?: number;
      };
    };
    maxVideosPerChannel: number;
    maxTranscriptionTokens: number;
    transcriptionChunkSize: number;
    transcriptionChunkOverlap: number;
    defaultProcessingMode: ProcessingMode;
    fullContextChannels: string[];
  };
};
