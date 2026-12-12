import { NEWS_DIGEST_JOB, NEWS_DIGEST_QUEUE } from '@libs/queue';
import { closeWorker } from '@libs/queue/close-worker';
import { createWorker } from '@libs/queue/create-worker';
import {
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { Queue, Worker } from 'bullmq';
import { NewsDigestService } from '../news-digest.service';

@Injectable()
export class NewsDigestProcessor implements OnModuleInit, OnModuleDestroy {
  private worker: Worker;
  private readonly logger = new Logger(NewsDigestProcessor.name);

  constructor(
    @Inject(NEWS_DIGEST_QUEUE)
    private readonly queue: Queue,
    private readonly newsDigestService: NewsDigestService,
  ) {}

  onModuleInit() {
    this.seedRepeatableJob().catch((err: Error) => {
      this.logger.error('Failed to seed news digest repeatable job', err.stack);
    });

    this.worker = createWorker(
      this.queue,
      () => this.newsDigestService.runDigest(),
      { logger: this.logger },
    );

    this.logger.log('News digest worker initialized');
  }

  private async seedRepeatableJob(): Promise<void> {
    await this.queue.add(
      NEWS_DIGEST_JOB,
      {},
      {
        repeat: { pattern: '0 10 * * *' },
      },
    );
    this.logger.log('News digest repeatable job seeded at 10:00 UTC daily');
  }

  async onModuleDestroy(): Promise<void> {
    if (this.worker) {
      await closeWorker(this.worker);
    }
  }
}
