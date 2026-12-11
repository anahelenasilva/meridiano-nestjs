import { DatabaseService, execute } from '@libs/database';
import { Injectable } from '@nestjs/common';
import { NoteSourceType } from './note.entity';

@Injectable()
export class NotesCleanupService {
  constructor(private readonly databaseService: DatabaseService) {}

  async purgeNotesForSource(
    sourceType: NoteSourceType,
    sourceId: string,
  ): Promise<number> {
    return execute(
      this.databaseService.getDbConnection(),
      `DELETE FROM notes WHERE source_type = ? AND source_id = ?`,
      [sourceType, sourceId],
    );
  }
}
