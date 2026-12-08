import { RedisModule, RedisService } from '@libs/redis';
import { Module, OnModuleDestroy } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { Queue } from 'bullmq';
import {
  ARTICLE_PROCESSING_QUEUE,
  AUDIO_GENERATION_QUEUE,
  CUSTOM_BRIEFING_GENERATION_QUEUE,
  MARKDOWN_ARTICLE_PROCESSING_QUEUE,
  NEWS_DIGEST_QUEUE,
  TRANSCRIPT_BACKUP_QUEUE,
  YOUTUBE_TRANSCRIPT_INGEST_QUEUE,
  YOUTUBE_TRANSCRIPTION_SUMMARY_QUEUE,
} from './constants/queue.constants';
import { QueueService } from './queue.service';

const QUEUE_TOKENS = [
  ARTICLE_PROCESSING_QUEUE,
  MARKDOWN_ARTICLE_PROCESSING_QUEUE,
  YOUTUBE_TRANSCRIPTION_SUMMARY_QUEUE,
  CUSTOM_BRIEFING_GENERATION_QUEUE,
  AUDIO_GENERATION_QUEUE,
  YOUTUBE_TRANSCRIPT_INGEST_QUEUE,
  TRANSCRIPT_BACKUP_QUEUE,
  NEWS_DIGEST_QUEUE,
];

@Module({
  imports: [RedisModule],
  providers: [
    {
      provide: ARTICLE_PROCESSING_QUEUE,
      useFactory: (redisService: RedisService) => {
        return new Queue(ARTICLE_PROCESSING_QUEUE, {
          connection: redisService.getClient(),
        });
      },
      inject: [RedisService],
    },
    {
      provide: MARKDOWN_ARTICLE_PROCESSING_QUEUE,
      useFactory: (redisService: RedisService) => {
        return new Queue(MARKDOWN_ARTICLE_PROCESSING_QUEUE, {
          connection: redisService.getClient(),
          defaultJobOptions: {
            attempts: 3,
            backoff: { type: 'exponential', delay: 5000 },
          },
        });
      },
      inject: [RedisService],
    },
    {
      provide: YOUTUBE_TRANSCRIPTION_SUMMARY_QUEUE,
      useFactory: (redisService: RedisService) => {
        return new Queue(YOUTUBE_TRANSCRIPTION_SUMMARY_QUEUE, {
          connection: redisService.getClient(),
          defaultJobOptions: {
            attempts: 3,
            backoff: { type: 'exponential', delay: 5000 },
          },
        });
      },
      inject: [RedisService],
    },
    {
      provide: CUSTOM_BRIEFING_GENERATION_QUEUE,
      useFactory: (redisService: RedisService) => {
        return new Queue(CUSTOM_BRIEFING_GENERATION_QUEUE, {
          connection: redisService.getClient(),
        });
      },
      inject: [RedisService],
    },
    {
      provide: AUDIO_GENERATION_QUEUE,
      useFactory: (redisService: RedisService) => {
        return new Queue(AUDIO_GENERATION_QUEUE, {
          connection: redisService.getClient(),
          defaultJobOptions: {
            attempts: 2,
            backoff: { type: 'exponential', delay: 2000 },
            removeOnComplete: { count: 100 },
            removeOnFail: { count: 500 },
          },
        });
      },
      inject: [RedisService],
    },
    {
      provide: YOUTUBE_TRANSCRIPT_INGEST_QUEUE,
      useFactory: (redisService: RedisService) => {
        return new Queue(YOUTUBE_TRANSCRIPT_INGEST_QUEUE, {
          connection: redisService.getClient(),
          defaultJobOptions: {
            attempts: 3,
            backoff: { type: 'exponential', delay: 5000 },
            removeOnComplete: { count: 100 },
            // Failed jobs are the dismissible strip on the transcriptions page,
            // so they stay until the user removes them.
            removeOnFail: false,
          },
        });
      },
      inject: [RedisService],
    },
    {
      provide: TRANSCRIPT_BACKUP_QUEUE,
      useFactory: (redisService: RedisService) => {
        return new Queue(TRANSCRIPT_BACKUP_QUEUE, {
          connection: redisService.getClient(),
          defaultJobOptions: {
            attempts: 3,
            backoff: { type: 'exponential', delay: 5000 },
            removeOnComplete: true,
            removeOnFail: false,
          },
        });
      },
      inject: [RedisService],
    },
    {
      provide: NEWS_DIGEST_QUEUE,
      useFactory: (redisService: RedisService) => {
        // Retry options must live on defaultJobOptions: BullMQ ignores
        // attempts/backoff passed to add() for repeatable jobs.
        return new Queue(NEWS_DIGEST_QUEUE, {
          connection: redisService.getClient(),
          defaultJobOptions: {
            attempts: 2,
            backoff: { type: 'fixed', delay: 600_000 },
          },
        });
      },
      inject: [RedisService],
    },
    QueueService,
  ],
  exports: [...QUEUE_TOKENS, QueueService],
})
export class QueueModule implements OnModuleDestroy {
  constructor(private readonly moduleRef: ModuleRef) {}

  /**
   * Nest does not close BullMQ queues for us. Each one keeps an error listener
   * on the ioredis client RedisService owns and only drops it on close(), so
   * the queues have to go first. Nest runs this before RedisModule quits that
   * client, since QueueModule depends on RedisModule. The client itself is
   * RedisService's to close: BullMQ treats a connection it was handed as
   * shared and never quits it (bullmq@5.66.0
   * dist/cjs/classes/queue-base.js:38).
   */
  async onModuleDestroy() {
    await Promise.all(
      QUEUE_TOKENS.map((token) => this.moduleRef.get<Queue>(token).close()),
    );
  }
}
