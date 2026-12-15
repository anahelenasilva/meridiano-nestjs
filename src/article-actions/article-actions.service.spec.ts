import { PG_UNIQUE_VIOLATION } from '@libs/database';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { SaveArticleActionDto } from './article-action.entity';
import { ArticleActionsService } from './article-actions.service';
import {
  ARTICLE_ID,
  actionRow,
  makeArticleActionsService,
  pgError,
  proposal,
  saveInput,
} from './test-helpers';

describe('ArticleActionsService', () => {
  let service: ArticleActionsService;
  let mockDb: ReturnType<typeof makeArticleActionsService>['mockDb'];
  let nextGet: ReturnType<typeof makeArticleActionsService>['nextGet'];

  beforeEach(() => {
    ({ service, mockDb, nextGet } = makeArticleActionsService());
  });

  it('findPending returns the oldest unclassified processed Manual article since the cutover', async () => {
    const pending = {
      id: ARTICLE_ID,
      title: 'How MCP servers work',
      url: 'https://example.com/mcp',
      processed_content: 'Summary',
    };
    nextGet(pending);

    const result = await service.findPending('2026-11-07');

    expect(result).toEqual(pending);
    const [sql, params] = mockDb.get.mock.calls[0];
    expect(sql).toContain('LEFT JOIN article_actions');
    expect(sql).toContain("a.feed_source = 'Manual'");
    expect(sql).toContain('a.processed_content IS NOT NULL');
    expect(sql).toContain('aa.id IS NULL');
    expect(sql).toContain('ORDER BY a.created_at ASC');
    const saoPauloMidnightAsUtc = '2026-11-07T03:00:00.000Z';
    expect(params).toEqual([saoPauloMidnightAsUtc]);
  });

  it('create inserts into article_actions and returns the joined row', async () => {
    nextGet(actionRow());

    const result = await service.create(saveInput());

    expect(result.title).toBe('How MCP servers work');
    expect(mockDb.get.mock.calls[0][0]).toContain(
      'INSERT INTO article_actions',
    );
  });

  it('create saves reference_only as status reference with a null proposal', async () => {
    nextGet(actionRow({ disposition: 'reference_only', status: 'reference' }));

    const result = await service.create(
      saveInput({ disposition: 'reference_only', proposal: null }),
    );

    expect(result.status).toBe('reference');
    expect(result.short_id).toBe('a22a8280');
    expect(mockDb.get.mock.calls[0][1]).toEqual([
      'reference_only',
      0.85,
      'Concrete setup steps Ana can follow',
      null,
      'reference',
      null,
      ARTICLE_ID,
    ]);
  });

  it('create saves reference_only when the proposal key is omitted', async () => {
    nextGet(actionRow({ disposition: 'reference_only', status: 'reference' }));
    const input = saveInput({ disposition: 'reference_only' });
    delete input.proposal;

    await service.create(input);

    expect(mockDb.get.mock.calls[0][1][4]).toBe('reference');
  });

  it('create rejects reference_only that carries a proposal', async () => {
    await expect(
      service.create(saveInput({ disposition: 'reference_only' })),
    ).rejects.toThrow(
      new BadRequestException('reference_only requires a null proposal'),
    );
    expect(mockDb.get).not.toHaveBeenCalled();
  });

  it('create rejects a task without a proposal', async () => {
    await expect(service.create(saveInput({ proposal: null }))).rejects.toThrow(
      new BadRequestException('task requires a proposal'),
    );
  });

  it('create rejects a task without a definition_of_done', async () => {
    await expect(
      service.create(
        saveInput({ proposal: proposal({ definition_of_done: '   ' }) }),
      ),
    ).rejects.toThrow(
      new BadRequestException('task requires proposal.definition_of_done'),
    );
  });

  it('create downgrades a 0.6 task to reference and records downgraded_from = task', async () => {
    nextGet(
      actionRow({
        disposition: 'reference_only',
        status: 'reference',
        downgraded_from: 'task',
      }),
    );

    await service.create(saveInput({ confidence: 0.6 }));

    expect(mockDb.get.mock.calls[0][1]).toEqual([
      'reference_only',
      0.6,
      'Concrete setup steps Ana can follow',
      null,
      'reference',
      'task',
      ARTICLE_ID,
    ]);
  });

  it('create keeps a 0.6 verify_claim as proposed', async () => {
    const claim = proposal({
      title: 'Verify the 40% latency claim',
      definition_of_done: null,
      source_claim: 'MCP cuts latency by 40%',
    });
    nextGet(actionRow({ disposition: 'verify_claim', proposal: claim }));

    await service.create(
      saveInput({
        disposition: 'verify_claim',
        confidence: 0.6,
        proposal: claim,
      }),
    );

    const params = mockDb.get.mock.calls[0][1];
    expect(params[0]).toBe('verify_claim');
    expect(JSON.parse(params[3])).toEqual(claim);
    expect(params[4]).toBe('proposed');
  });

  it('create rejects a task titled "Read more about MCP"', async () => {
    await expect(
      service.create(
        saveInput({ proposal: proposal({ title: 'Read more about MCP' }) }),
      ),
    ).rejects.toThrow(
      new BadRequestException(
        'task title must not start with "read", "look into" or "check out"',
      ),
    );
    expect(mockDb.get).not.toHaveBeenCalled();
  });

  function connectToNote(target: string): SaveArticleActionDto {
    return saveInput({
      disposition: 'connect_to_note',
      proposal: proposal({
        definition_of_done: null,
        target,
        wiki_bullet: '- Source: How MCP servers work',
      }),
    });
  }

  it.each([
    'wiki/index.md',
    'wiki/log.md',
    'wiki/../secrets.md',
    'wiki/topics/..md',
    'notes/mcp.md',
    'wiki/mcp.txt',
  ])('create rejects connect_to_note targeting %s', async (target) => {
    await expect(service.create(connectToNote(target))).rejects.toThrow(
      new BadRequestException(
        'connect_to_note requires proposal.target as wiki/<page>.md, not wiki/index.md or wiki/log.md',
      ),
    );
    expect(mockDb.get).not.toHaveBeenCalled();
  });

  it.each(['wiki/mcp.md', 'wiki/topics/index.md'])(
    'create accepts connect_to_note targeting %s',
    async (target) => {
      nextGet(actionRow({ disposition: 'connect_to_note' }));

      await service.create(connectToNote(target));

      expect(JSON.parse(mockDb.get.mock.calls[0][1][3])).toEqual(
        expect.objectContaining({ target }),
      );
    },
  );

  it('create returns 409 when the article already has an action', async () => {
    nextGet(undefined, pgError(PG_UNIQUE_VIOLATION));

    await expect(service.create(saveInput())).rejects.toThrow(
      new ConflictException(`Article ${ARTICLE_ID} already has an action`),
    );
  });

  it('create returns 404 when the article does not exist', async () => {
    nextGet(undefined, pgError('23503'));

    await expect(service.create(saveInput())).rejects.toThrow(
      new NotFoundException(`Article ${ARTICLE_ID} not found`),
    );
  });

  it('create throws when the insert returns no row', async () => {
    nextGet(undefined);

    await expect(service.create(saveInput())).rejects.toThrow(
      new Error(
        `article_actions insert for article ${ARTICLE_ID} returned no row`,
      ),
    );
  });

  it('create keeps a task at exactly the 0.7 confidence bar as proposed', async () => {
    nextGet(actionRow({ confidence: 0.7 }));

    await service.create(saveInput({ confidence: 0.7 }));

    const params = mockDb.get.mock.calls[0][1];
    expect(params[0]).toBe('task');
    expect(params[4]).toBe('proposed');
    expect(params[5]).toBeNull();
  });

  it('create stores an experiment with its timebox and success signal', async () => {
    const experiment = proposal({
      definition_of_done: null,
      timebox_minutes: 30,
      success_signal: 'The wiki search answers in under a second',
    });
    nextGet(actionRow({ disposition: 'experiment', proposal: experiment }));

    await service.create(
      saveInput({ disposition: 'experiment', proposal: experiment }),
    );

    const params = mockDb.get.mock.calls[0][1];
    expect(JSON.parse(params[3])).toEqual(
      expect.objectContaining({
        timebox_minutes: 30,
        success_signal: 'The wiki search answers in under a second',
      }),
    );
  });

  it('create rejects an experiment with a negative timebox', async () => {
    await expect(
      service.create(
        saveInput({
          disposition: 'experiment',
          proposal: proposal({
            timebox_minutes: -5,
            success_signal: 'The wiki search answers in under a second',
          }),
        }),
      ),
    ).rejects.toThrow(
      new BadRequestException(
        'experiment requires proposal.timebox_minutes greater than 0',
      ),
    );
  });
});
