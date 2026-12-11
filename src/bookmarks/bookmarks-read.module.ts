import { DatabaseModule } from '@libs/database';
import { Module } from '@nestjs/common';
import { BookmarksReadService } from './bookmarks-read.service';

@Module({
  imports: [DatabaseModule],
  providers: [BookmarksReadService],
  exports: [BookmarksReadService],
})
export class BookmarksReadModule {}
