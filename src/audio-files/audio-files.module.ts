import { AudioModule } from '@libs/audio';
import { DatabaseModule } from '@libs/database';
import { EmailModule } from '@libs/email';
import { QueueModule } from '@libs/queue';
import { S3Module } from '@libs/s3';
import { Module } from '@nestjs/common';
import { AiModule } from '../ai/ai.module';
import { ConfigModule } from '../config/config.module';
import { ConfigService } from '../config/config.service';
import { AudioFilesCleanupService } from './audio-files-cleanup.service';
import { AudioController } from './audio-files.controller';
import { AudioFilesService } from './audio-files.service';
import { AudioGenerationFailureNotifier } from './processors/audio-generation-failure.notifier';
import { AudioGenerationProcessor } from './processors/audio-generation.processor';
import { ListAudioLibraryQuery } from './queries/list-audio-library.query';
import { GenerateAudioUseCase } from './usecases/generate-audio.usecase';

@Module({
  imports: [
    DatabaseModule,
    S3Module,
    AiModule,
    ConfigModule,
    QueueModule,
    AudioModule,
    EmailModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config) => config.getMailgunConfig(),
    }),
  ],
  controllers: [AudioController],
  providers: [
    AudioFilesService,
    AudioFilesCleanupService,
    GenerateAudioUseCase,
    AudioGenerationProcessor,
    AudioGenerationFailureNotifier,
    ListAudioLibraryQuery,
  ],
  exports: [AudioFilesService, AudioFilesCleanupService, GenerateAudioUseCase],
})
export class AudioFilesModule {}
