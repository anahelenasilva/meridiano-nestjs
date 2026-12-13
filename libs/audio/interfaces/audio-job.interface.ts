export interface GenerateAudioJobData {
  sourceType: 'article' | 'transcription';
  sourceId: string;
  text: string;
  date: Date | string;
}

export interface JobInfo {
  jobId: string;
  status: 'queued';
}

export interface AudioJobStatus {
  jobId: string;
  state: 'completed' | 'failed' | 'unknown';
  progress: number;
  result?: {
    audioKey?: string;
    duration?: number;
  };
  error?: string;
  data: GenerateAudioJobData;
}

export interface EnqueueOptions {
  priority?: number;
  delay?: number;
}

export interface AudioJobDescriptor {
  source_type: 'article' | 'transcription';
  source_id: string;
  state: 'queued' | 'generating' | 'failed';
  error: string | null;
}
