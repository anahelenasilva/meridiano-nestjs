import {
  DatabaseService,
  isUniqueViolation,
  queryAll,
  queryOne,
  type SqlParams,
} from '@libs/database';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { startOfMeridianoDay } from '../shared/helpers/meridiano-day';
import {
  ActionProposal,
  ActionStatus,
  ArticleAction,
  ArticleActionRow,
  Disposition,
  mapRowToArticleAction,
  PendingArticle,
  SaveArticleActionDto,
  TransitionArticleActionDto,
  TransitionTarget,
} from './article-action.entity';

const MIN_CONFIDENCE = 0.7;
const VAGUE_TASK_TITLE = /^\s*(read|look into|check out)\b/i;
const WIKI_PAGE_PATH = /^wiki\/.+\.md$/;
const WIKI_TOOLING_PAGES = new Set(['wiki/index.md', 'wiki/log.md']);

function isSafeWikiPagePath(target: string): boolean {
  return (
    WIKI_PAGE_PATH.test(target) &&
    !target.includes('..') &&
    !WIKI_TOOLING_PAGES.has(target)
  );
}

const ACTION_COLUMNS = `
  aa.id, aa.article_id, a.title, a.url, aa.disposition, aa.confidence,
  aa.rationale, aa.proposal, aa.status, aa.downgraded_from, aa.external_ref,
  aa.error, aa.created_at, aa.updated_at
`;

function writeAndJoinArticle(writeSql: string): string {
  return `
    WITH saved AS (${writeSql} RETURNING *)
    SELECT ${ACTION_COLUMNS}
    FROM saved aa
    JOIN articles a ON a.id = aa.article_id
  `;
}

const CRASHED_EXECUTING_RUN = `(status = 'executing' AND updated_at < CURRENT_TIMESTAMP - INTERVAL '10 minutes')`;

const ALLOWED_FROM_STATUSES: Record<TransitionTarget, string> = {
  dismissed: `status IN ('proposed', 'failed', 'dismissed')`,
  executing: `(status IN ('proposed', 'failed') OR ${CRASHED_EXECUTING_RUN})`,
  executed: `status = 'executing'`,
  failed: `status = 'executing'`,
};

function transitionAssignments(
  input: TransitionArticleActionDto,
): [string, SqlParams] {
  switch (input.status) {
    case 'executed':
      return [', external_ref = ?, error = NULL', [input.external_ref]];
    case 'failed':
      return [', error = ?', [input.error]];
    default:
      return ['', []];
  }
}

interface ResolvedOutcome {
  disposition: Disposition;
  status: Extract<ActionStatus, 'reference' | 'proposed'>;
  proposal: ActionProposal | null;
  downgraded_from: Disposition | null;
}

interface PgError {
  code?: string;
}

function isBlank(value: string | null | undefined): boolean {
  return value === null || value === undefined || value.trim().length === 0;
}

function requireField(
  disposition: Disposition,
  field: keyof ActionProposal,
  value: string | null,
): void {
  if (isBlank(value)) {
    throw new BadRequestException(`${disposition} requires proposal.${field}`);
  }
}

function isTooUnsureToPropose(input: SaveArticleActionDto): boolean {
  return (
    input.confidence < MIN_CONFIDENCE && input.disposition !== 'verify_claim'
  );
}

function withOmittedFieldsAsNull(
  proposal: NonNullable<SaveArticleActionDto['proposal']>,
): ActionProposal {
  return {
    title: proposal.title,
    details: proposal.details,
    definition_of_done: proposal.definition_of_done ?? null,
    source_claim: proposal.source_claim ?? null,
    timebox_minutes: proposal.timebox_minutes ?? null,
    success_signal: proposal.success_signal ?? null,
    target: proposal.target ?? null,
    wiki_bullet: proposal.wiki_bullet ?? null,
  };
}

function resolveOutcome(input: SaveArticleActionDto): ResolvedOutcome {
  const { disposition } = input;

  if (disposition === 'reference_only') {
    if (input.proposal !== null && input.proposal !== undefined) {
      throw new BadRequestException('reference_only requires a null proposal');
    }
    return {
      disposition,
      status: 'reference',
      proposal: null,
      downgraded_from: null,
    };
  }

  if (isTooUnsureToPropose(input)) {
    return {
      disposition: 'reference_only',
      status: 'reference',
      proposal: null,
      downgraded_from: disposition,
    };
  }

  if (input.proposal === null || input.proposal === undefined) {
    throw new BadRequestException(`${disposition} requires a proposal`);
  }
  const proposal = withOmittedFieldsAsNull(input.proposal);
  requireField(disposition, 'title', proposal.title);

  switch (disposition) {
    case 'task':
      requireField(
        disposition,
        'definition_of_done',
        proposal.definition_of_done,
      );
      if (VAGUE_TASK_TITLE.test(proposal.title)) {
        throw new BadRequestException(
          'task title must not start with "read", "look into" or "check out"',
        );
      }
      break;
    case 'experiment':
      if (!proposal.timebox_minutes || proposal.timebox_minutes <= 0) {
        throw new BadRequestException(
          'experiment requires proposal.timebox_minutes greater than 0',
        );
      }
      requireField(disposition, 'success_signal', proposal.success_signal);
      break;
    case 'verify_claim':
      requireField(disposition, 'source_claim', proposal.source_claim);
      break;
    case 'connect_to_note':
      if (!proposal.target || !isSafeWikiPagePath(proposal.target)) {
        throw new BadRequestException(
          'connect_to_note requires proposal.target as wiki/<page>.md, not wiki/index.md or wiki/log.md',
        );
      }
      requireField(disposition, 'wiki_bullet', proposal.wiki_bullet);
      break;
  }

  return { disposition, status: 'proposed', proposal, downgraded_from: null };
}

@Injectable()
export class ArticleActionsService {
  constructor(private readonly databaseService: DatabaseService) {}

  async findPending(since: string): Promise<PendingArticle | null> {
    let start: Date;
    try {
      start = startOfMeridianoDay(since);
    } catch (error) {
      throw new BadRequestException((error as Error).message);
    }

    const row = await queryOne<PendingArticle>(
      this.databaseService.getDbConnection(),
      `
        SELECT a.id, a.title, a.url, a.processed_content
        FROM articles a
        LEFT JOIN article_actions aa ON aa.article_id = a.id
        WHERE a.feed_source = 'Manual'
          AND a.processed_content IS NOT NULL
          AND a.created_at >= ?
          AND aa.id IS NULL
        ORDER BY a.created_at ASC
        LIMIT 1
      `,
      [start.toISOString()],
    );
    return row ?? null;
  }

  async create(input: SaveArticleActionDto): Promise<ArticleAction> {
    try {
      return await this.save(
        `
          INSERT INTO article_actions
            (disposition, confidence, rationale, proposal, status, downgraded_from, article_id)
          VALUES (?, ?, ?, ?::jsonb, ?, ?, ?)
        `,
        input,
        () =>
          new Error(
            `article_actions insert for article ${input.article_id} returned no row`,
          ),
      );
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException(
          `Article ${input.article_id} already has an action`,
        );
      }
      if ((error as PgError).code === '23503') {
        throw new NotFoundException(`Article ${input.article_id} not found`);
      }
      throw error;
    }
  }

  async revise(
    shortId: string,
    input: SaveArticleActionDto,
  ): Promise<ArticleAction> {
    const current = await this.getByShortId(shortId);
    if (current.article_id !== input.article_id) {
      throw new BadRequestException(
        `Action ${shortId} belongs to article ${current.article_id}, not ${input.article_id}`,
      );
    }
    if (current.status !== 'proposed') {
      throw new ConflictException(
        `Action ${shortId} is ${current.status}; only a proposed action can be revised`,
      );
    }

    return this.save(
      `
        UPDATE article_actions
        SET disposition = ?, confidence = ?, rationale = ?, proposal = ?::jsonb,
            status = ?, downgraded_from = ?, updated_at = CURRENT_TIMESTAMP
        WHERE article_id = ? AND status = 'proposed'
      `,
      input,
      () =>
        new ConflictException(
          `Action ${shortId} changed status while it was being revised`,
        ),
    );
  }

  private async save(
    writeSql: string,
    input: SaveArticleActionDto,
    noRowError: () => Error,
  ): Promise<ArticleAction> {
    const action = resolveOutcome(input);
    const row = await queryOne<ArticleActionRow>(
      this.databaseService.getDbConnection(),
      writeAndJoinArticle(writeSql),
      [
        action.disposition,
        input.confidence,
        input.rationale,
        action.proposal && JSON.stringify(action.proposal),
        action.status,
        action.downgraded_from,
        input.article_id,
      ],
    );
    if (!row) {
      throw noRowError();
    }
    return mapRowToArticleAction(row);
  }

  async getByShortId(shortId: string): Promise<ArticleAction> {
    const rows = await queryAll<ArticleActionRow>(
      this.databaseService.getDbConnection(),
      `
        SELECT ${ACTION_COLUMNS}
        FROM article_actions aa
        JOIN articles a ON a.id = aa.article_id
        WHERE LEFT(aa.article_id::text, 8) = ?
        LIMIT 2
      `,
      [shortId],
    );

    if (rows.length === 0) {
      throw new NotFoundException(`No article action with short id ${shortId}`);
    }
    if (rows.length > 1) {
      throw new ConflictException(
        `Short id ${shortId} matches more than one article action`,
      );
    }
    return mapRowToArticleAction(rows[0]);
  }

  async transition(
    shortId: string,
    input: TransitionArticleActionDto,
  ): Promise<ArticleAction> {
    if (input.status === 'executed' && isBlank(input.external_ref)) {
      throw new BadRequestException('executed requires external_ref');
    }
    if (input.status === 'failed' && isBlank(input.error)) {
      throw new BadRequestException('failed requires error');
    }

    const current = await this.getByShortId(shortId);
    const isRetryOfFinishedTransition =
      current.status === input.status &&
      (input.status === 'dismissed' || input.status === 'executed');
    if (isRetryOfFinishedTransition) {
      return current;
    }

    const [assignments, params] = transitionAssignments(input);

    const row = await queryOne<ArticleActionRow>(
      this.databaseService.getDbConnection(),
      writeAndJoinArticle(`
        UPDATE article_actions
        SET status = ?${assignments}, updated_at = CURRENT_TIMESTAMP
        WHERE article_id = ? AND ${ALLOWED_FROM_STATUSES[input.status]}
      `),
      [input.status, ...params, current.article_id],
    );
    if (!row) {
      throw new ConflictException(
        `Action ${shortId} is ${current.status} and cannot move to ${input.status}`,
      );
    }
    return mapRowToArticleAction(row);
  }
}
