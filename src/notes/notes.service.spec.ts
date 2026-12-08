import { DatabaseService, PG_UNIQUE_VIOLATION } from '@libs/database';
import { mock } from 'jest-mock-extended';
import { NotFoundException } from '@nestjs/common';
import { ArticlesService } from '../articles/articles.service';
import { YoutubeTranscriptionsService } from '../youtube-transcriptions/youtube-transcriptions';
import { Note } from './note.entity';
import { NotesReadService } from './notes-read.service';
import { NotesService } from './notes.service';

describe('NotesService', () => {
  const mockDatabaseService = mock<DatabaseService>();
  const mockArticlesService = mock<ArticlesService>();
  const mockYoutubeTranscriptionsService = mock<YoutubeTranscriptionsService>();
  const mockNotesReadService = mock<NotesReadService>();
  const mockDb = {
    get: jest.fn(),
    run: jest.fn(),
  };

  let service: NotesService;

  beforeEach(() => {
    jest.clearAllMocks();
    mockDatabaseService.getDbConnection.mockReturnValue(mockDb as never);
    service = new NotesService(
      mockDatabaseService,
      mockArticlesService,
      mockYoutubeTranscriptionsService,
      mockNotesReadService,
    );
  });

  it('creates a new article note when no active note exists', async () => {
    const userId = 'user-1';
    const articleId = '11111111-1111-1111-1111-111111111111';
    mockArticlesService.getArticleById.mockResolvedValue({
      id: articleId,
    } as never);
    mockNotesReadService.getActiveNote.mockResolvedValue(null);
    mockDb.get.mockImplementationOnce((query, params, callback) => {
      callback(null, {
        id: 'note-1',
        user_id: userId,
        source_type: 'article',
        source_id: articleId,
        content: 'My note',
        created_at: '2026-05-17T12:00:00.000Z',
        updated_at: '2026-05-17T12:00:00.000Z',
      });
    });

    const result = await service.saveNote(userId, {
      source_type: 'article',
      source_id: articleId,
      content: 'My note',
    });

    expect(result).toEqual(
      expect.objectContaining({
        id: 'note-1',
        user_id: userId,
        source_type: 'article',
        source_id: articleId,
        content: 'My note',
      }),
    );
    expect(mockArticlesService.getArticleById).toHaveBeenCalledWith(articleId);
    expect(mockNotesReadService.getActiveNote).toHaveBeenCalledWith(
      userId,
      'article',
      articleId,
    );
    expect(mockDb.get.mock.calls[0][0]).toContain('INSERT INTO notes');
  });

  it('updates the active note in place for non-empty saves', async () => {
    const userId = 'user-1';
    const transcriptionId = '22222222-2222-2222-2222-222222222222';
    mockYoutubeTranscriptionsService.getTranscriptionById.mockResolvedValue({
      id: transcriptionId,
    } as never);
    mockNotesReadService.getActiveNote.mockResolvedValue({
      id: 'note-1',
      user_id: userId,
      source_type: 'transcription',
      source_id: transcriptionId,
      content: 'Old content',
      created_at: new Date('2026-05-17T12:00:00.000Z'),
      updated_at: new Date('2026-05-17T12:00:00.000Z'),
    } as Note);
    mockDb.get.mockImplementationOnce((query, params, callback) => {
      callback(null, {
        id: 'note-1',
        user_id: userId,
        source_type: 'transcription',
        source_id: transcriptionId,
        content: 'Updated content',
        created_at: '2026-05-17T12:00:00.000Z',
        updated_at: '2026-05-17T12:05:00.000Z',
      });
    });

    const result = await service.saveNote(userId, {
      source_type: 'transcription',
      source_id: transcriptionId,
      content: 'Updated content',
    });

    expect(result?.content).toBe('Updated content');
    expect(mockDb.get.mock.calls[0][0]).toContain('UPDATE notes');
  });

  it('soft-deletes the active note when content is whitespace-only', async () => {
    const userId = 'user-1';
    const articleId = '11111111-1111-1111-1111-111111111111';
    mockArticlesService.getArticleById.mockResolvedValue({
      id: articleId,
    } as never);
    mockNotesReadService.getActiveNote.mockResolvedValue({
      id: 'note-1',
      user_id: userId,
      source_type: 'article',
      source_id: articleId,
      content: 'Existing note',
      created_at: new Date('2026-05-17T12:00:00.000Z'),
      updated_at: new Date('2026-05-17T12:00:00.000Z'),
    } as Note);
    mockDb.run.mockImplementationOnce((query, params, callback) => {
      callback.call({ changes: 1 }, null);
      return {};
    });

    const result = await service.saveNote(userId, {
      source_type: 'article',
      source_id: articleId,
      content: '   ',
    });

    expect(result).toBeNull();
    expect(mockDb.run).toHaveBeenCalledWith(
      expect.stringContaining('UPDATE notes'),
      ['note-1'],
      expect.any(Function),
    );
  });

  it('returns null without writing when blank content is saved with no active note', async () => {
    const userId = 'user-1';
    const articleId = '11111111-1111-1111-1111-111111111111';
    mockArticlesService.getArticleById.mockResolvedValue({
      id: articleId,
    } as never);
    mockNotesReadService.getActiveNote.mockResolvedValue(null);

    const result = await service.saveNote(userId, {
      source_type: 'article',
      source_id: articleId,
      content: '\n\t',
    });

    expect(result).toBeNull();
    expect(mockDb.run).not.toHaveBeenCalled();
    expect(mockDb.get).not.toHaveBeenCalled();
  });

  it('retries on unique constraint conflicts so concurrent creates become last-write-wins', async () => {
    const userId = 'user-1';
    const articleId = '11111111-1111-1111-1111-111111111111';
    mockArticlesService.getArticleById.mockResolvedValue({
      id: articleId,
    } as never);
    mockNotesReadService.getActiveNote
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        id: 'note-1',
        user_id: userId,
        source_type: 'article',
        source_id: articleId,
        content: 'Other writer content',
        created_at: new Date('2026-05-17T12:00:00.000Z'),
        updated_at: new Date('2026-05-17T12:00:00.000Z'),
      } as Note);
    mockDb.get
      .mockImplementationOnce((query, params, callback) => {
        const error = new Error(
          'duplicate key value violates unique constraint',
        );
        (error as Error & { code?: string }).code = PG_UNIQUE_VIOLATION;
        callback(error);
      })
      .mockImplementationOnce((query, params, callback) => {
        callback(null, {
          id: 'note-1',
          user_id: userId,
          source_type: 'article',
          source_id: articleId,
          content: 'Latest content',
          created_at: '2026-05-17T12:00:00.000Z',
          updated_at: '2026-05-17T12:01:00.000Z',
        });
      });

    const result = await service.saveNote(userId, {
      source_type: 'article',
      source_id: articleId,
      content: 'Latest content',
    });

    expect(result?.content).toBe('Latest content');
    expect(mockNotesReadService.getActiveNote).toHaveBeenCalledTimes(2);
    expect(mockDb.get.mock.calls[0][0]).toContain('INSERT INTO notes');
    expect(mockDb.get.mock.calls[1][0]).toContain('UPDATE notes');
  });

  it('rethrows an insert error that is not a unique violation without retrying', async () => {
    const articleId = '11111111-1111-1111-1111-111111111111';
    mockArticlesService.getArticleById.mockResolvedValue({
      id: articleId,
    } as never);
    mockNotesReadService.getActiveNote.mockResolvedValue(null);
    const insertError = Object.assign(new Error('connection reset'), {
      code: '08006',
    });
    mockDb.get.mockImplementationOnce((query, params, callback) => {
      callback(insertError);
    });

    await expect(
      service.saveNote('user-1', {
        source_type: 'article',
        source_id: articleId,
        content: 'My note',
      }),
    ).rejects.toBe(insertError);
    expect(mockNotesReadService.getActiveNote).toHaveBeenCalledTimes(1);
  });

  it('rethrows a second unique violation instead of retrying again', async () => {
    const articleId = '11111111-1111-1111-1111-111111111111';
    mockArticlesService.getArticleById.mockResolvedValue({
      id: articleId,
    } as never);
    mockNotesReadService.getActiveNote.mockResolvedValue(null);
    const conflict = Object.assign(new Error('conflict'), {
      code: PG_UNIQUE_VIOLATION,
    });
    mockDb.get
      .mockImplementationOnce((query, params, callback) => {
        callback(conflict);
      })
      .mockImplementationOnce((query, params, callback) => {
        callback(conflict);
      });

    await expect(
      service.saveNote('user-1', {
        source_type: 'article',
        source_id: articleId,
        content: 'My note',
      }),
    ).rejects.toBe(conflict);
    expect(mockNotesReadService.getActiveNote).toHaveBeenCalledTimes(2);
  });

  it('rejects when the insert returns no row', async () => {
    mockArticlesService.getArticleById.mockResolvedValue({
      id: '11111111-1111-1111-1111-111111111111',
    } as never);
    mockNotesReadService.getActiveNote.mockResolvedValue(null);
    mockDb.get.mockImplementationOnce((query, params, callback) => {
      callback(null, undefined);
    });

    await expect(
      service.saveNote('user-1', {
        source_type: 'article',
        source_id: '11111111-1111-1111-1111-111111111111',
        content: 'My note',
      }),
    ).rejects.toThrow(new Error('Note not found after creation'));
  });

  it('throws not found when the parent article does not exist', async () => {
    mockArticlesService.getArticleById.mockResolvedValue(null);

    await expect(
      service.saveNote('user-1', {
        source_type: 'article',
        source_id: '11111111-1111-1111-1111-111111111111',
        content: 'My note',
      }),
    ).rejects.toThrow(new NotFoundException('Article not found'));
  });

  describe('appendToNote', () => {
    const userId = 'user-1';
    const articleId = '11111111-1111-1111-1111-111111111111';
    const activeNote = {
      id: 'note-1',
      user_id: userId,
      source_type: 'article',
      source_id: articleId,
      content: 'Existing note',
      created_at: new Date('2026-05-17T12:00:00.000Z'),
      updated_at: new Date('2026-05-17T12:00:00.000Z'),
    } as Note;

    beforeEach(() => {
      mockArticlesService.getArticleById.mockResolvedValue({
        id: articleId,
      } as never);
    });

    it('appends to the active note after a blank line, in the database', async () => {
      mockNotesReadService.getActiveNote.mockResolvedValue(activeNote);
      mockDb.get.mockImplementationOnce((query, params, callback) => {
        callback(null, {
          id: 'note-1',
          user_id: userId,
          source_type: 'article',
          source_id: articleId,
          content: 'Existing note\n\n**Q:** Why?\n\nBecause.',
          created_at: '2026-05-17T12:00:00.000Z',
          updated_at: '2026-05-17T12:05:00.000Z',
        });
      });

      const result = await service.appendToNote(userId, {
        source_type: 'article',
        source_id: articleId,
        content: '**Q:** Why?\n\nBecause.',
      });

      expect(result.content).toBe('Existing note\n\n**Q:** Why?\n\nBecause.');
      const [query, params] = mockDb.get.mock.calls[0];
      expect(query).toContain('content = content || ?');
      expect(params).toEqual(['\n\n**Q:** Why?\n\nBecause.', 'note-1']);
    });

    it('creates the note with the appended content when none exists', async () => {
      mockNotesReadService.getActiveNote.mockResolvedValue(null);
      mockDb.get.mockImplementationOnce((query, params, callback) => {
        callback(null, {
          id: 'note-2',
          user_id: userId,
          source_type: 'article',
          source_id: articleId,
          content: '**Q:** Why?\n\nBecause.',
          created_at: '2026-05-17T12:00:00.000Z',
          updated_at: '2026-05-17T12:00:00.000Z',
        });
      });

      const result = await service.appendToNote(userId, {
        source_type: 'article',
        source_id: articleId,
        content: '**Q:** Why?\n\nBecause.',
      });

      expect(result.content).toBe('**Q:** Why?\n\nBecause.');
      const [query, params] = mockDb.get.mock.calls[0];
      expect(query).toContain('INSERT INTO notes');
      expect(params).toEqual([
        userId,
        'article',
        articleId,
        '**Q:** Why?\n\nBecause.',
      ]);
    });

    it('creates the note when the active one is deleted before the append lands', async () => {
      mockNotesReadService.getActiveNote
        .mockResolvedValueOnce(activeNote)
        .mockResolvedValueOnce(null);
      mockDb.get
        .mockImplementationOnce((query, params, callback) => {
          callback(null, undefined);
        })
        .mockImplementationOnce((query, params, callback) => {
          callback(null, {
            id: 'note-2',
            user_id: userId,
            source_type: 'article',
            source_id: articleId,
            content: 'Turn',
            created_at: '2026-05-17T12:00:00.000Z',
            updated_at: '2026-05-17T12:00:00.000Z',
          });
        });

      const result = await service.appendToNote(userId, {
        source_type: 'article',
        source_id: articleId,
        content: 'Turn',
      });

      expect(result.content).toBe('Turn');
      expect(mockDb.get.mock.calls[0][0]).toContain('UPDATE notes');
      expect(mockDb.get.mock.calls[1][0]).toContain('INSERT INTO notes');
    });

    it('throws not found when the parent transcription does not exist', async () => {
      mockYoutubeTranscriptionsService.getTranscriptionById.mockResolvedValue(
        null,
      );

      await expect(
        service.appendToNote(userId, {
          source_type: 'transcription',
          source_id: '22222222-2222-2222-2222-222222222222',
          content: 'Turn',
        }),
      ).rejects.toThrow(
        new NotFoundException('YouTube transcription not found'),
      );
      expect(mockDb.get).not.toHaveBeenCalled();
    });

    it('rejects an append that would take the note past 20,000 characters', async () => {
      mockNotesReadService.getActiveNote.mockResolvedValue({
        ...activeNote,
        content: 'a'.repeat(19_990),
      });

      await expect(
        service.appendToNote(userId, {
          source_type: 'article',
          source_id: articleId,
          content: 'b'.repeat(9),
        }),
      ).rejects.toMatchObject({
        status: 400,
        response: {
          message: ['Note would exceed 20000 characters'],
        },
      });
      expect(mockDb.get).not.toHaveBeenCalled();
    });

    it('accepts an append that lands exactly on 20,000 characters', async () => {
      mockNotesReadService.getActiveNote.mockResolvedValue({
        ...activeNote,
        content: 'a'.repeat(19_990),
      });
      mockDb.get.mockImplementationOnce((query, params, callback) => {
        callback(null, {
          ...activeNote,
          content: `${'a'.repeat(19_990)}\n\n${'b'.repeat(8)}`,
          created_at: '2026-05-17T12:00:00.000Z',
          updated_at: '2026-05-17T12:05:00.000Z',
        });
      });

      const result = await service.appendToNote(userId, {
        source_type: 'article',
        source_id: articleId,
        content: 'b'.repeat(8),
      });

      expect(result.content).toHaveLength(20_000);
    });
  });
});
