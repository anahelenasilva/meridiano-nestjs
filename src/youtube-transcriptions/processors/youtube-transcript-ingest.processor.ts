import {
  IngestTranscriptJobData,
  YOUTUBE_TRANSCRIPT_INGEST_QUEUE,
} from '@libs/queue';
import { closeWorker } from '@libs/queue/close-worker';
import { createWorker } from '@libs/queue/create-worker';
import {
  Inject,
  Injectable,
  Logger,
  OnModuleInit,
  OnModuleDestroy,
} from '@nestjs/common';
import { Job, Queue, Worker } from 'bullmq';
import { YoutubeTranscriptionsExtractionService } from '../services/youtube-transcriptions-extraction.service';

@Injectable()
export class YoutubeTranscriptIngestProcessor
  implements OnModuleInit, OnModuleDestroy
{
  private worker: Worker;
  private readonly logger = new Logger(YoutubeTranscriptIngestProcessor.name);

  constructor(
    @Inject(YOUTUBE_TRANSCRIPT_INGEST_QUEUE)
    private readonly queue: Queue,
    private readonly extractionService: YoutubeTranscriptionsExtractionService,
  ) {}

  onModuleInit() {
    this.worker = createWorker(
      this.queue,
      (job: Job<IngestTranscriptJobData>) => this.ingestTranscript(job),
      { logger: this.logger },
    );

    this.logger.log('YouTube transcript ingest worker initialized');
  }

  async onModuleDestroy() {
    if (this.worker) {
      await closeWorker(this.worker);
    }
  }

  async ingestTranscript(
    job: Job<IngestTranscriptJobData>,
  ): Promise<{ success: boolean; transcriptionId: string | null }> {
    const { videoUrl, channelDbId, customPrompt, generateAudio } = job.data;

    const transcriptionId = await this.extractionService.processSingleVideoUrl(
      videoUrl,
      channelDbId,
      undefined,
      customPrompt,
      generateAudio,
    );

    return { success: true, transcriptionId };
  }
}
