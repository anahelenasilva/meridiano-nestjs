import { DatabaseService } from '@libs/database';
import { mock } from 'jest-mock-extended';
import {
  ActionProposalDto,
  ArticleActionRow,
  SaveArticleActionDto,
} from './article-action.entity';
import { ArticleActionsService } from './article-actions.service';

export const ARTICLE_ID = 'a22a8280-1111-4111-8111-111111111111';

export function actionRow(
  overrides: Partial<ArticleActionRow> = {},
): ArticleActionRow {
  return {
    id: '99999999-9999-4999-8999-999999999999',
    article_id: ARTICLE_ID,
    title: 'How MCP servers work',
    url: 'https://example.com/mcp',
    disposition: 'task',
    confidence: 0.85,
    rationale: 'Concrete setup steps Ana can follow',
    proposal: null,
    status: 'proposed',
    downgraded_from: null,
    external_ref: null,
    error: null,
    created_at: '2026-11-08T12:00:00.000Z',
    updated_at: '2026-11-08T12:00:00.000Z',
    ...overrides,
  };
}

export function proposal(
  overrides: Partial<ActionProposalDto> = {},
): ActionProposalDto {
  return {
    title: 'Set up an MCP server for the wiki',
    details: 'Follow the article setup section',
    definition_of_done: 'The wiki MCP server answers a search',
    source_claim: null,
    timebox_minutes: null,
    success_signal: null,
    target: null,
    wiki_bullet: null,
    ...overrides,
  };
}

export function saveInput(
  overrides: Partial<SaveArticleActionDto> = {},
): SaveArticleActionDto {
  return {
    article_id: ARTICLE_ID,
    disposition: 'task',
    confidence: 0.85,
    rationale: 'Concrete setup steps Ana can follow',
    proposal: proposal(),
    ...overrides,
  };
}

export function pgError(code: string): Error {
  return Object.assign(new Error(`pg error ${code}`), { code });
}

type DbCallback = (err: Error | null, result?: unknown) => void;

// A service on a fake connection. nextGet and nextAll queue the answer of the
// next db.get or db.all call, the way node-postgres calls back.
export function makeArticleActionsService() {
  const mockDatabaseService = mock<DatabaseService>();
  const mockDb = { get: jest.fn(), all: jest.fn() };
  mockDatabaseService.getDbConnection.mockReturnValue(mockDb as never);

  function nextGet(row: unknown, err: Error | null = null): void {
    mockDb.get.mockImplementationOnce(
      (_sql: string, _params: unknown[], callback: DbCallback) => {
        callback(err, row);
      },
    );
  }

  function nextAll(rows: unknown[]): void {
    mockDb.all.mockImplementationOnce(
      (_sql: string, _params: unknown[], callback: DbCallback) => {
        callback(null, rows);
      },
    );
  }

  return {
    service: new ArticleActionsService(mockDatabaseService),
    mockDb,
    nextGet,
    nextAll,
  };
}
