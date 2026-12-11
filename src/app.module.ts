import { DatabaseModule } from '@libs/database';
import { QueueModule } from '@libs/queue';
import { S3Module } from '@libs/s3';
import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtAuthGuard } from './auth/guards/jwt-auth.guard';
import { AuthModule } from './auth/auth.module';
import { AiModule } from './ai/ai.module';
import { AppController } from './app.controller';
import { BuildInfoService } from './build-info.service';
import { ArticleActionsModule } from './article-actions/article-actions.module';
import { ArticlesModule } from './articles/articles.module';
import { AskModule } from './ask/ask.module';
import { AudioFilesModule } from './audio-files/audio-files.module';
import { BookmarksModule } from './bookmarks/bookmarks.module';
import { BriefingsModule } from './briefings/briefings.module';
import { CategoriesModule } from './categories/categories.module';
import { ConfigModule } from './config/config.module';
import { FeedbackModule } from './feedback/feedback.module';
import { FeedsModule } from './feeds/feeds.module';
import { ProcessorModule } from './processor/processor.module';
import { ProfilesModule } from './profiles/profiles.module';
import { ScraperModule } from './scraper/scraper.module';
import { UsersModule } from './users/users.module';
import { NewsDigestModule } from './news-digest/news-digest.module';
import { NotesModule } from './notes/notes.module';
import { YoutubeChannelsModule } from './youtube-channels/youtube-channels.module';
import { YoutubeTranscriptionsModule } from './youtube-transcriptions/youtube-transcriptions.module';

@Module({
  imports: [
    ConfigModule,
    DatabaseModule,
    AuthModule,
    AiModule,
    ArticlesModule,
    AskModule,
    ArticleActionsModule,
    AudioFilesModule,
    BriefingsModule,
    FeedbackModule,
    FeedsModule,
    ProfilesModule,
    ScraperModule,
    ProcessorModule,
    YoutubeChannelsModule,
    YoutubeTranscriptionsModule,
    CategoriesModule,
    QueueModule,
    UsersModule,
    BookmarksModule,
    S3Module,
    NewsDigestModule,
    NotesModule,
  ],
  controllers: [AppController],
  providers: [
    BuildInfoService,
    {
      provide: APP_GUARD,
      useClass: JwtAuthGuard,
    },
  ],
})
export class AppModule {}
