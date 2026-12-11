export interface IngestTranscriptJobData {
  videoUrl: string;
  channelDbId: string;
  customPrompt?: string;
  generateAudio?: boolean;
}
