import { DatabaseModule } from '@libs/database';
import { Module } from '@nestjs/common';
import { NotesReadService } from './notes-read.service';

@Module({
  imports: [DatabaseModule],
  providers: [NotesReadService],
  exports: [NotesReadService],
})
export class NotesReadModule {}
