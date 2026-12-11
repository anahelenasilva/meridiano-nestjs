import { EmailModule } from '@libs/email';
import { Module } from '@nestjs/common';
import { AiAdapter } from '../../ai/ai-adapter';
import { AiModule } from '../../ai/ai.module';
import { AiService } from '../../ai/ai.service';
import { runPromiseOrThrow } from '../../ai/run-effect';
import { ArticlesModule } from '../../articles/articles.module';
import { ConfigModule } from '../../config/config.module';
import { ConfigService } from '../../config/config.service';
import { ProfilesModule } from '../../profiles/profiles.module';
import { AI_ADAPTER } from './ai-adapter.token';
import { ArticleProcessingPipelineService } from './article-processing-pipeline.service';
import { EmailProcessingNotifier } from './email-processing-notifier';
import { PROCESSING_NOTIFIER } from './processing-notifier';

@Module({
  imports: [
    AiModule,
    ArticlesModule,
    ConfigModule,
    ProfilesModule,
    EmailModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config) => config.getMailgunConfig(),
    }),
  ],
  providers: [
    ArticleProcessingPipelineService,
    { provide: PROCESSING_NOTIFIER, useClass: EmailProcessingNotifier },
    {
      provide: AI_ADAPTER,
      useFactory: (ai: AiService): AiAdapter => ({
        chat: (prompt, systemPrompt, model) =>
          ai.callChatOrThrow(prompt, model, systemPrompt),
        async embed(text) {
          const result = await ai.getEmbedding(text);
          if (result === null) {
            throw new Error('AI embedding returned no content');
          }
          return result;
        },
        generateAudio: (text, voice) =>
          runPromiseOrThrow(ai.generateAudio(text, voice)),
      }),
      inject: [AiService],
    },
  ],
  exports: [ArticleProcessingPipelineService],
})
export class ArticleProcessingPipelineModule {}
