import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { Queue } from 'bullmq';
import {
  ARTICLE_PROCESSING_QUEUE,
  BACKUP_TRANSCRIPT_JOB,
  CUSTOM_BRIEFING_GENERATION_QUEUE,
  INGEST_TRANSCRIPT_JOB,
  PROCESS_TRANSCRIPTION_SUMMARY_JOB,
  TRANSCRIPT_BACKUP_QUEUE,
  YOUTUBE_TRANSCRIPT_INGEST_QUEUE,
  YOUTUBE_TRANSCRIPTION_SUMMARY_QUEUE,
} from './constants/queue.constants';
import type { BackupTranscriptJobData } from './interfaces/transcript-backup-job.interface';
import type { IngestTranscriptJobData } from './interfaces/transcript-ingest-job.interface';
import type { ProcessTranscriptionSummaryJobData } from './interfaces/youtube-transcription-job.interface';

export interface JobInfo {
  success: boolean;
  jobId: string;
  articleFileKey: string;
  message: string;
}

export interface JobStatus {
  jobId: string;
  state: string;
  progress: string | boolean | number | object;
  result: unknown;
  error: string | undefined;
  data: unknown;
}

@Injectable()
export class QueueService {
  constructor(
    @Inject(ARTICLE_PROCESSING_QUEUE)
    private readonly articleQueue: Queue,
    @Inject(YOUTUBE_TRANSCRIPTION_SUMMARY_QUEUE)
    private readonly transcriptionSummaryQueue: Queue,
    @Inject(CUSTOM_BRIEFING_GENERATION_QUEUE)
    private readonly customBriefingQueue: Queue,
    @Inject(YOUTUBE_TRANSCRIPT_INGEST_QUEUE)
    private readonly transcriptIngestQueue: Queue,
    @Inject(TRANSCRIPT_BACKUP_QUEUE)
    private readonly transcriptBackupQueue: Queue,
  ) {}

  async addTranscriptionSummaryJob(
    transcriptionId: string,
    transcriptText: string,
    videoTitle: string,
    generateAudio?: boolean,
    channelId?: string,
  ): Promise<JobInfo> {
    const jobData: ProcessTranscriptionSummaryJobData = {
      transcriptionId,
      transcriptText,
      videoTitle,
      generateAudio,
      channelId,
    };

    const job = await this.transcriptionSummaryQueue.add(
      PROCESS_TRANSCRIPTION_SUMMARY_JOB,
      jobData,
    );

    return {
      success: true,
      articleFileKey: transcriptionId,
      jobId: job.id as string,
      message: 'Transcription summary queued for processing',
    };
  }

  async addTranscriptBackupJob(
    data: BackupTranscriptJobData,
  ): Promise<{ jobId: string }> {
    const job = await this.transcriptBackupQueue.add(
      BACKUP_TRANSCRIPT_JOB,
      data,
    );

    return { jobId: job.id as string };
  }

  /**
   * BullMQ drops a re-submit of a custom job id while the job is live
   * (waiting, active or delayed). A finished job's Redis key also survives
   * until removed, and would swallow the enqueue.
   * https://docs.bullmq.io/guide/jobs/job-ids
   *
   * BullMQ rejects a custom job id containing `:` (it is the separator in its
   * own Redis keys; bullmq@5.66.0 dist/cjs/classes/job.js:989).
   */
  async addTranscriptIngestJob(
    data: IngestTranscriptJobData,
    videoId: string,
  ): Promise<string> {
    const jobId = `${data.channelDbId}__${videoId}`;

    const existing = await this.transcriptIngestQueue.getJob(jobId);
    if (existing) {
      const state = await existing.getState();
      if (state === 'failed' || state === 'completed') {
        await existing.remove();
      }
    }

    const job = await this.transcriptIngestQueue.add(
      INGEST_TRANSCRIPT_JOB,
      data,
      { jobId },
    );

    return job.id as string;
  }

  async getJobStatus(jobId: string): Promise<JobStatus> {
    const job = await this.articleQueue.getJob(jobId);

    if (!job) {
      throw new NotFoundException('Job not found');
    }

    const state = await job.getState();
    const progress = job.progress;
    const returnValue = job.returnvalue;
    const failedReason = job.failedReason;

    return {
      jobId: job.id as string,
      state,
      progress,
      result: returnValue,
      error: failedReason,
      data: job.data,
    };
  }

  async getCustomBriefingJobStatus(jobId: string): Promise<JobStatus> {
    const job = await this.customBriefingQueue.getJob(jobId);

    if (!job) {
      throw new NotFoundException('Job not found');
    }

    const state = await job.getState();
    const progress = job.progress;
    const returnValue = job.returnvalue;
    const failedReason = job.failedReason;

    return {
      jobId: job.id as string,
      state,
      progress,
      result: returnValue,
      error: failedReason,
      data: job.data,
    };
  }
}
