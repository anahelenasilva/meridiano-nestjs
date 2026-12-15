import { DatabaseService } from '@libs/database';
import { mock } from 'jest-mock-extended';
import { AudioFilesCleanupService } from '../audio-files/audio-files-cleanup.service';
import { NotesCleanupService } from '../notes/notes-cleanup.service';
import { DBArticle } from './article.entity';
import { ArticleRow } from './article-row';
import { ArticlesService } from './articles.service';

export function makeArticle(overrides: Partial<DBArticle> = {}): DBArticle {
  return {
    id: 'article-1',
    url: 'https://example.com/a',
    title: 'An Article',
    published_date: new Date('2026-01-01'),
    feed_source: 'Example Feed',
    raw_content: 'raw content body',
    feed_profile: 'general',
    created_at: new Date('2026-01-01'),
    ...overrides,
  };
}

export function makeArticleRow(
  overrides: Partial<ArticleRow> = {},
): ArticleRow {
  return {
    id: 'a-1',
    url: 'https://example.com/1',
    title: 'One',
    published_date: '2026-05-15T10:00:00.000Z',
    feed_source: 'Feed',
    raw_content: 'raw',
    feed_profile: 'technology',
    created_at: '2026-05-15T10:00:00.000Z',
    ...overrides,
  };
}

type DbCallback = (
  this: { changes: number },
  err: Error | null,
  result?: unknown,
) => void;

// Answers every call to one of mockDb's all/get/run with `result`, the way
// node-postgres would: run reports one changed row through `this.changes`.
export function answerDb(method: jest.Mock, result?: unknown): void {
  method.mockImplementation(
    (_sql: string, _params: unknown[], callback: DbCallback) => {
      callback.call({ changes: 1 }, null, result);
    },
  );
}

// The SQL of call `index` to a mockDb method, whitespace collapsed, and its params.
export function dbCall(
  method: jest.Mock,
  index = 0,
): { sql: string; params: unknown[] } {
  const [sql, params] = method.mock.calls[index] as [string, unknown[]];
  return { sql: sql.replace(/\s+/g, ' ').trim(), params };
}

export function createArticlesServiceMocks() {
  return {
    mockDatabaseService: mock<DatabaseService>(),
    mockNotesCleanupService: mock<NotesCleanupService>(),
    mockAudioFilesCleanupService: mock<AudioFilesCleanupService>(),
    mockDb: {
      all: jest.fn(),
      get: jest.fn(),
      run: jest.fn(),
    },
  };
}

export function buildArticlesService({
  mockDatabaseService,
  mockNotesCleanupService,
  mockAudioFilesCleanupService,
  mockDb,
}: ReturnType<typeof createArticlesServiceMocks>): ArticlesService {
  mockDatabaseService.getDbConnection.mockReturnValue(mockDb as never);
  mockNotesCleanupService.purgeNotesForSource.mockResolvedValue(0);
  mockAudioFilesCleanupService.purgeAudioForSource.mockResolvedValue();
  return new ArticlesService(
    mockDatabaseService,
    mockNotesCleanupService,
    mockAudioFilesCleanupService,
  );
}

export function resetArticlesServiceMocks(): void {
  jest.restoreAllMocks();
  jest.useRealTimers();
}
