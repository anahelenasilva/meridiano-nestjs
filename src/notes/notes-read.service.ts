import { DatabaseService, queryAll, queryOne } from '@libs/database';
import { Injectable } from '@nestjs/common';
import { mapRowToNote, Note, NoteRow, NoteSourceType } from './note.entity';

@Injectable()
export class NotesReadService {
  constructor(private readonly databaseService: DatabaseService) {}

  async getActiveNote(
    userId: string,
    sourceType: NoteSourceType,
    sourceId: string,
  ): Promise<Note | null> {
    const db = this.databaseService.getDbConnection();

    const row = await queryOne<NoteRow>(
      db,
      `
        SELECT id, user_id, source_type, source_id, content, created_at, updated_at
        FROM notes
        WHERE user_id = ? AND source_type = ? AND source_id = ? AND deleted_at IS NULL
        LIMIT 1
      `,
      [userId, sourceType, sourceId],
    );

    return row ? mapRowToNote(row) : null;
  }

  async getActiveNotesBySourceIds(
    userId: string,
    sourceType: NoteSourceType,
    sourceIds: readonly string[],
  ): Promise<Map<string, Note>> {
    if (sourceIds.length === 0) {
      return new Map();
    }

    const uniqueSourceIds = [...new Set(sourceIds)];
    const db = this.databaseService.getDbConnection();

    const rows = await queryAll<NoteRow>(
      db,
      `
        SELECT id, user_id, source_type, source_id, content, created_at, updated_at
        FROM notes
        WHERE user_id = ? AND source_type = ? AND source_id = ANY(?::uuid[]) AND deleted_at IS NULL
      `,
      [userId, sourceType, uniqueSourceIds],
    );

    const notesBySourceId = new Map<string, Note>();
    for (const row of rows) {
      const note = mapRowToNote(row);
      notesBySourceId.set(note.source_id, note);
    }

    return notesBySourceId;
  }
}
