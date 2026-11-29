import { AudioModule } from '@libs/audio';
import { EmailModule } from '@libs/email';
import { QueueModule } from '@libs/queue';
import { S3Module } from '@libs/s3';
import { Module } from '@nestjs/common';
import { ArticlesModule } from '../articles/articles.module';
import { ArticleIngestionModule } from '../articles/article-ingestion';
import {
  MarkdownArticleProcessor,
  MarkdownUploadFailureNotifier,
} from '../articles/markdown-article-processing';
import { ConfigModule } from '../config/config.module';
import { ConfigService } from '../config/config.service';
import { ArticleProcessingPipelineModule } from './pipeline/article-processing-pipeline.module';
import { ArticleProcessor } from './processors/article.processor';
import { ProcessorService } from './processor.service';

@Module({
  imports: [
    ArticlesModule,
    ArticleIngestionModule,
    ArticleProcessingPipelineModule,
    S3Module,
    AudioModule,
    ConfigModule,
    QueueModule,
    EmailModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config) => config.getMailgunConfig(),
    }),
  ],
  providers: [
    ProcessorService,
    ArticleProcessor,
    MarkdownArticleProcessor,
    MarkdownUploadFailureNotifier,
  ],
  exports: [ProcessorService],
})
export class ProcessorModule {}
