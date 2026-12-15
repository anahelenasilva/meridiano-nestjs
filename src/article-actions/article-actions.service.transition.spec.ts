import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { ArticleActionsService } from './article-actions.service';
import {
  ARTICLE_ID,
  actionRow,
  makeArticleActionsService,
  saveInput,
} from './test-helpers';

describe('ArticleActionsService lookups, revisions and transitions', () => {
  let service: ArticleActionsService;
  let mockDb: ReturnType<typeof makeArticleActionsService>['mockDb'];
  let nextGet: ReturnType<typeof makeArticleActionsService>['nextGet'];
  let nextAll: ReturnType<typeof makeArticleActionsService>['nextAll'];

  beforeEach(() => {
    ({ service, mockDb, nextGet, nextAll } = makeArticleActionsService());
  });

  it('getByShortId looks the action up by the first 8 chars of its article id', async () => {
    nextAll([actionRow()]);

    const result = await service.getByShortId('a22a8280');

    expect(result.article_id).toBe(ARTICLE_ID);
    const [sql, params] = mockDb.all.mock.calls[0];
    expect(sql).toContain('WHERE LEFT(aa.article_id::text, 8) = ?');
    expect(params).toEqual(['a22a8280']);
  });

  it('getByShortId returns 404 when no action matches', async () => {
    nextAll([]);

    await expect(service.getByShortId('a22a8280')).rejects.toThrow(
      new NotFoundException('No article action with short id a22a8280'),
    );
  });

  it('getByShortId returns 409 when two article ids share the first 8 hex chars', async () => {
    nextAll([
      actionRow(),
      actionRow({ article_id: 'a22a8280-2222-4222-8222-222222222222' }),
    ]);

    await expect(service.getByShortId('a22a8280')).rejects.toThrow(
      new ConflictException(
        'Short id a22a8280 matches more than one article action',
      ),
    );
  });

  it('revise updates a proposed action in place', async () => {
    nextAll([actionRow()]);
    nextGet(actionRow({ confidence: 0.9 }));

    const result = await service.revise(
      'a22a8280',
      saveInput({ confidence: 0.9 }),
    );

    expect(result.confidence).toBe(0.9);
    const [sql, params] = mockDb.get.mock.calls[0];
    expect(sql).toContain('UPDATE article_actions');
    expect(sql).toContain("WHERE article_id = ? AND status = 'proposed'");
    expect(params[1]).toBe(0.9);
  });

  it('revise rejects an input for another article', async () => {
    nextAll([actionRow()]);
    const otherArticle = 'b33b9391-2222-4222-8222-222222222222';

    await expect(
      service.revise('a22a8280', saveInput({ article_id: otherArticle })),
    ).rejects.toThrow(
      new BadRequestException(
        `Action a22a8280 belongs to article ${ARTICLE_ID}, not ${otherArticle}`,
      ),
    );
    expect(mockDb.get).not.toHaveBeenCalled();
  });

  it('revise returns 409 unless the action is proposed', async () => {
    nextAll([actionRow({ status: 'executed', external_ref: 'notion-page' })]);

    await expect(service.revise('a22a8280', saveInput())).rejects.toThrow(
      new ConflictException(
        'Action a22a8280 is executed; only a proposed action can be revised',
      ),
    );
    expect(mockDb.get).not.toHaveBeenCalled();
  });

  it('revise returns 409 when the action leaves proposed during the update', async () => {
    nextAll([actionRow()]);
    nextGet(undefined);

    await expect(service.revise('a22a8280', saveInput())).rejects.toThrow(
      new ConflictException(
        'Action a22a8280 changed status while it was being revised',
      ),
    );
  });

  it('transition to executed without external_ref is rejected', async () => {
    await expect(
      service.transition('a22a8280', { status: 'executed' }),
    ).rejects.toThrow(
      new BadRequestException('executed requires external_ref'),
    );
    expect(mockDb.all).not.toHaveBeenCalled();
  });

  it('transition to executed with a whitespace external_ref is rejected', async () => {
    await expect(
      service.transition('a22a8280', {
        status: 'executed',
        external_ref: '  ',
      }),
    ).rejects.toThrow(
      new BadRequestException('executed requires external_ref'),
    );
  });

  it('transition to failed without an error is rejected', async () => {
    await expect(
      service.transition('a22a8280', { status: 'failed' }),
    ).rejects.toThrow(new BadRequestException('failed requires error'));
    expect(mockDb.all).not.toHaveBeenCalled();
  });

  it('transition to executed stores external_ref and clears error', async () => {
    nextAll([actionRow({ status: 'executing' })]);
    nextGet(actionRow({ status: 'executed', external_ref: 'notion-page' }));

    await service.transition('a22a8280', {
      status: 'executed',
      external_ref: 'notion-page',
    });

    const [sql, params] = mockDb.get.mock.calls[0];
    expect(sql).toContain(
      'SET status = ?, external_ref = ?, error = NULL, updated_at',
    );
    expect(params).toEqual(['executed', 'notion-page', ARTICLE_ID]);
  });

  it('transition to failed stores the error', async () => {
    nextAll([actionRow({ status: 'executing' })]);
    nextGet(actionRow({ status: 'failed', error: 'Notion timed out' }));

    await service.transition('a22a8280', {
      status: 'failed',
      error: 'Notion timed out',
    });

    const [sql, params] = mockDb.get.mock.calls[0];
    expect(sql).toContain('SET status = ?, error = ?, updated_at');
    expect(params).toEqual(['failed', 'Notion timed out', ARTICLE_ID]);
  });

  it('transition to dismissed sets only the status', async () => {
    nextAll([actionRow()]);
    nextGet(actionRow({ status: 'dismissed' }));

    await service.transition('a22a8280', { status: 'dismissed' });

    const [sql, params] = mockDb.get.mock.calls[0];
    expect(sql).toContain('SET status = ?, updated_at');
    expect(params).toEqual(['dismissed', ARTICLE_ID]);
  });

  it('transition to executing from executed returns 409', async () => {
    nextAll([actionRow({ status: 'executed', external_ref: 'notion-page' })]);
    nextGet(undefined);

    await expect(
      service.transition('a22a8280', { status: 'executing' }),
    ).rejects.toThrow(
      new ConflictException(
        'Action a22a8280 is executed and cannot move to executing',
      ),
    );
  });

  it('transition to executing on an executing row updated under 10 minutes ago returns 409', async () => {
    nextAll([actionRow({ status: 'executing' })]);
    nextGet(undefined);

    await expect(
      service.transition('a22a8280', { status: 'executing' }),
    ).rejects.toThrow(ConflictException);
  });

  it('reclaims a stale executing row older than 10 minutes', async () => {
    nextAll([actionRow({ status: 'executing' })]);
    nextGet(
      actionRow({
        status: 'executing',
        updated_at: '2026-11-08T12:30:00.000Z',
      }),
    );

    const result = await service.transition('a22a8280', {
      status: 'executing',
    });

    expect(result.updated_at).toEqual(new Date('2026-11-08T12:30:00.000Z'));
    const [sql, params] = mockDb.get.mock.calls[0];
    expect(sql).toContain(
      "status = 'executing' AND updated_at < CURRENT_TIMESTAMP - INTERVAL '10 minutes'",
    );
    expect(params).toEqual(['executing', ARTICLE_ID]);
  });

  it('transition to dismissed twice returns the same row', async () => {
    const dismissed = actionRow({
      status: 'dismissed',
      updated_at: '2026-11-08T13:00:00.000Z',
    });
    nextAll([actionRow()]);
    nextGet(dismissed);
    nextAll([dismissed]);

    const first = await service.transition('a22a8280', { status: 'dismissed' });
    const second = await service.transition('a22a8280', {
      status: 'dismissed',
    });

    expect(second).toEqual(first);
    expect(mockDb.get).toHaveBeenCalledTimes(1);
  });

  it('transition to executed on an executed row returns it without writing', async () => {
    const executed = actionRow({
      status: 'executed',
      external_ref: 'notion-page',
    });
    nextAll([executed]);
    nextGet(executed);

    const result = await service.transition('a22a8280', {
      status: 'executed',
      external_ref: 'notion-page',
    });

    expect(result.status).toBe('executed');
    expect(mockDb.get).not.toHaveBeenCalled();
  });
});
