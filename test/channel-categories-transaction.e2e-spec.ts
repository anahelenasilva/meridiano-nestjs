import { DatabaseConnection, DatabaseService, execute } from '@libs/database';
import { randomUUID } from 'crypto';
import { INestApplication, InternalServerErrorException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { AppModule } from '../src/app.module';
import { ChannelCategoriesService } from '../src/youtube-channels/channel-categories.service';

describe('ChannelCategoriesService.replaceChannelCategories (e2e, real Postgres)', () => {
  let app: INestApplication | undefined;
  let moduleFixture: TestingModule | undefined;
  let db: DatabaseConnection | undefined;
  let service: ChannelCategoriesService;

  const marker = `ChannelCategoriesTxE2E-${randomUUID()}`;
  const channelId = randomUUID();
  const kept = randomUUID();
  const dropped = randomUUID();
  const added = randomUUID();
  const missingCategory = randomUUID();

  async function assignedIds(): Promise<string[]> {
    const categories = await service.getCategoriesForChannel(channelId);
    return categories.map((category) => category.id).sort();
  }

  async function assign(categoryIds: string[]): Promise<void> {
    await execute(db!, 'DELETE FROM channel_categories WHERE channel_id = ?', [
      channelId,
    ]);
    for (const categoryId of categoryIds) {
      await execute(
        db!,
        'INSERT INTO channel_categories (channel_id, category_id) VALUES (?, ?) RETURNING channel_id',
        [channelId, categoryId],
      );
    }
  }

  beforeAll(async () => {
    moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    await app.init();

    db = moduleFixture.get(DatabaseService).getDbConnection();
    service = moduleFixture.get(ChannelCategoriesService);

    await execute(
      db,
      'INSERT INTO youtube_channels (id, channel_id, name, url) VALUES (?, ?, ?, ?)',
      [channelId, marker, marker, `https://www.youtube.com/@${marker}`],
    );
    for (const [id, suffix] of [
      [kept, 'kept'],
      [dropped, 'dropped'],
      [added, 'added'],
    ]) {
      await execute(
        db,
        'INSERT INTO categories (id, name, color) VALUES (?, ?, ?)',
        [id, `${marker}-${suffix}`, '#3b82f6'],
      );
    }
  });

  beforeEach(async () => {
    await assign([kept, dropped]);
  });

  afterAll(async () => {
    if (db) {
      try {
        await execute(db, 'DELETE FROM youtube_channels WHERE id = ?', [
          channelId,
        ]);
        await execute(db, 'DELETE FROM categories WHERE id = ANY(?)', [
          [kept, dropped, added],
        ]);
      } catch (err) {
        console.error('Failed to clean up seeded rows', err);
      }
    }

    if (app) {
      await app.close();
    }
    if (moduleFixture) {
      await moduleFixture.close();
    }
  });

  it('leaves the old categories in place when the insert fails after the delete', async () => {
    await expect(
      service.replaceChannelCategories(channelId, [kept, missingCategory]),
    ).rejects.toEqual(
      new InternalServerErrorException('Failed to update channel categories'),
    );

    await expect(assignedIds()).resolves.toEqual([kept, dropped].sort());
  });

  it('replaces the set when every write succeeds', async () => {
    await service.replaceChannelCategories(channelId, [kept, added]);

    await expect(assignedIds()).resolves.toEqual([kept, added].sort());
  });
});
