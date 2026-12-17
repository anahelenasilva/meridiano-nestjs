import { AudioModule } from '@libs/audio';
import { DatabaseModule } from '@libs/database';
import { EmailModule } from '@libs/email';
import { QueueModule } from '@libs/queue';
import { S3Module } from '@libs/s3';
import { AudioFilesModule } from '../audio-files/audio-files.module';
import { Module } from '@nestjs/common';
import { AiModule } from '../ai/ai.module';
import { AiService } from '../ai/ai.service';
import { ConfigModule } from '../config/config.module';
import { ConfigService } from '../config/config.service';
import { NotesCleanupModule } from '../notes/notes-cleanup.module';
import { NotesReadModule } from '../notes/notes-read.module';
import { YoutubeChannelsModule } from '../youtube-channels/youtube-channels.module';
import { DismissIngestJobCommand } from './commands/dismiss-ingest-job.command';
import { EnqueueYoutubeTranscriptionsCommand } from './commands/enqueue-youtube-transcriptions.command';
import { MoveTranscriptionChannelCommand } from './commands/move-transcription-channel.command';
import { TranscriptBackupProcessor } from './processors/transcript-backup.processor';
import { YoutubeTranscriptionProcessor } from './processors/youtube-transcription.processor';
import { YoutubeTranscriptIngestProcessor } from './processors/youtube-transcript-ingest.processor';
import { GetYoutubeTranscriptionByIdQuery } from './queries/get-youtube-transcription-by-id.query';
import { ListAllYoutubeTranscriptionsQuery } from './queries/list-all-youtube-transcriptions.query';
import { ListTranscriptionsLeanQuery } from './queries/list-transcriptions-lean.query';
import { ListFailedIngestJobsQuery } from './queries/list-failed-ingest-jobs.query';
import { StorageService } from './services/storage.service';
import { UnregisteredUploaderNotifier } from './services/unregistered-uploader.notifier';
import { TranscriptChunkingService } from './services/transcript-chunking.service';
import { TranscriptService } from './services/transcript.service';
import { TranscriptFetcherService } from './services/transcript-fetcher.service';
import { YoutubeTranscriptionsAlternativeService } from './services/youtube-transcriptions-alternative.service';
import { YoutubeTranscriptionsInnertubeService } from './services/youtube-transcriptions-innertube.service';
import { YoutubeTranscriptionsExtractionService } from './services/youtube-transcriptions-extraction.service';
import { YoutubeTranscriptionsService } from './services/youtube-transcriptions.service';
import { YouTubeService } from './services/youtube.service';
import { YoutubeTranscriptionsController } from './youtube-transcriptions.controller';

@Module({
  imports: [
    DatabaseModule,
    AudioFilesModule,
    S3Module,
    AiModule,
    ConfigModule,
    YoutubeChannelsModule,
    QueueModule,
    AudioModule,
    NotesCleanupModule,
    NotesReadModule,
    EmailModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config) => config.getMailgunConfig(),
    }),
  ],
  providers: [
    YoutubeTranscriptionsService,
    YoutubeTranscriptionsExtractionService,
    YouTubeService,
    TranscriptService,
    YoutubeTranscriptionsAlternativeService,
    YoutubeTranscriptionsInnertubeService,
    {
      provide: TranscriptFetcherService,
      useFactory: (
        alternative: YoutubeTranscriptionsAlternativeService,
        library: TranscriptService,
        innertube: YoutubeTranscriptionsInnertubeService,
      ) => new TranscriptFetcherService([alternative, library, innertube]),
      inject: [
        YoutubeTranscriptionsAlternativeService,
        TranscriptService,
        YoutubeTranscriptionsInnertubeService,
      ],
    },
    StorageService,
    UnregisteredUploaderNotifier,
    AiService,
    ConfigService,
    TranscriptChunkingService,
    ListAllYoutubeTranscriptionsQuery,
    ListTranscriptionsLeanQuery,
    GetYoutubeTranscriptionByIdQuery,
    EnqueueYoutubeTranscriptionsCommand,
    ListFailedIngestJobsQuery,
    DismissIngestJobCommand,
    MoveTranscriptionChannelCommand,
    YoutubeTranscriptionProcessor,
    YoutubeTranscriptIngestProcessor,
    TranscriptBackupProcessor,
  ],
  exports: [YoutubeTranscriptionsService],
  controllers: [YoutubeTranscriptionsController],
})
export class YoutubeTranscriptionsModule {}
