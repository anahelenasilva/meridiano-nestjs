import { DatabaseConnection, DatabaseService, SqlParams } from '@libs/database';
import { randomUUID } from 'crypto';
import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';

function runQuery(
  db: DatabaseConnection,
  sql: string,
  params: SqlParams,
): Promise<void> {
  return new Promise((resolve, reject) => {
    db.run(sql, params, (err) => (err ? reject(err) : resolve()));
  });
}

describe('GET /api/audio (e2e)', () => {
  let app: INestApplication<App> | undefined;
  let moduleFixture: TestingModule | undefined;
  let db: DatabaseConnection | undefined;
  let originalEnv: NodeJS.ProcessEnv;
  let token: string;

  const userId = randomUUID();
  const channelId = randomUUID();
  const articleId = randomUUID();
  const transcriptionId = randomUUID();
  const orphanSourceId = randomUUID();

  const seededArticle = {
    title: 'Seeded Article Title',
    feedSource: 'Seeded Feed Source',
    publishedDate: '2026-01-01T00:00:00.000Z',
  };
  const seededChannel = {
    name: 'Seeded Channel Name',
  };
  const seededTranscription = {
    videoTitle: 'Seeded Video Title',
    postedAt: '2026-02-01T00:00:00.000Z',
  };

  beforeAll(async () => {
    // Without keys the AWS SDK falls back to its credential chain, whose
    // dynamic import() Jest's VM rejects. Presigned URLs sign locally.
    originalEnv = process.env;
    process.env = {
      ...originalEnv,
      JWT_SECRET: 'test-jwt-secret-key-for-e2e-tests',
      AWS_ACCESS_KEY_ID: 'test-access-key-id',
      AWS_SECRET_ACCESS_KEY: 'test-secret-access-key',
    };

    moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    await app.init();

    db = moduleFixture.get(DatabaseService).getDbConnection();

    await runQuery(db, `DELETE FROM audio_files`, []);

    await runQuery(
      db,
      `INSERT INTO users (id, email, username, password, is_email_verified)
       VALUES (?, ?, ?, ?, ?)`,
      [
        userId,
        `audio-library-e2e-${userId}@example.com`,
        `audio-library-e2e-${userId}`,
        'unused',
        true,
      ],
    );

    const jwtService = moduleFixture.get(JwtService);
    token = jwtService.sign({
      sub: userId,
      email: `audio-library-e2e-${userId}@example.com`,
    });

    await runQuery(
      db,
      `INSERT INTO articles (id, url, title, published_date, feed_source, raw_content, feed_profile)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        articleId,
        `https://example.com/${articleId}`,
        seededArticle.title,
        seededArticle.publishedDate,
        seededArticle.feedSource,
        'raw content',
        'technology',
      ],
    );

    await runQuery(
      db,
      `INSERT INTO youtube_channels (id, channel_id, name, url, enabled)
       VALUES (?, ?, ?, ?, ?)`,
      [
        channelId,
        `ext-${channelId}`,
        seededChannel.name,
        'https://youtube.com/channel/seeded',
        true,
      ],
    );
    await runQuery(
      db,
      `INSERT INTO youtube_transcriptions
         (id, channel_id, video_title, video_url, processed_at, transcription_text, posted_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        transcriptionId,
        channelId,
        seededTranscription.videoTitle,
        `https://youtube.com/watch?v=${transcriptionId}`,
        '2026-02-01T00:00:00.000Z',
        'transcript text',
        seededTranscription.postedAt,
      ],
    );

    await runQuery(
      db,
      `INSERT INTO audio_files (source_type, source_id, s3_bucket, s3_key, file_size_bytes, duration_seconds, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        'article',
        articleId,
        'test-bucket',
        'audio/article.mp3',
        1000,
        60,
        '2026-01-10T00:00:00.000Z',
      ],
    );
    await runQuery(
      db,
      `INSERT INTO audio_files (source_type, source_id, s3_bucket, s3_key, file_size_bytes, duration_seconds, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        'transcription',
        transcriptionId,
        'test-bucket',
        'audio/transcription.mp3',
        2000,
        120,
        '2026-01-20T00:00:00.000Z',
      ],
    );
    await runQuery(
      db,
      `INSERT INTO audio_files (source_type, source_id, s3_bucket, s3_key, file_size_bytes, duration_seconds, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        'article',
        orphanSourceId,
        'test-bucket',
        'audio/orphan.mp3',
        500,
        30,
        '2026-01-25T00:00:00.000Z',
      ],
    );
  });

  afterAll(async () => {
    if (db) {
      try {
        await runQuery(db, `DELETE FROM youtube_transcriptions WHERE id = ?`, [
          transcriptionId,
        ]);
        await runQuery(db, `DELETE FROM youtube_channels WHERE id = ?`, [
          channelId,
        ]);
        await runQuery(db, `DELETE FROM articles WHERE id = ?`, [articleId]);
        await runQuery(db, `DELETE FROM users WHERE id = ?`, [userId]);
      } catch (err) {
        console.error('Failed to clean up seeded rows', err);
      }
    }

    process.env = originalEnv;

    if (app) {
      await app.close();
    }
    if (moduleFixture) {
      await moduleFixture.close();
    }
  });

  it('returns 401 without a bearer token', async () => {
    await request(app!.getHttpServer()).get('/api/audio').expect(401);
  });

  it('returns the joined library, newest generated audio first, orphan dropped', async () => {
    const response = await request(app!.getHttpServer())
      .get('/api/audio')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(response.body.audios).toHaveLength(2);

    const [first, second] = response.body.audios;

    expect(first.source_type).toBe('transcription');
    expect(first.source_id).toBe(transcriptionId);
    expect(second.source_type).toBe('article');
    expect(second.source_id).toBe(articleId);

    for (const item of response.body.audios) {
      expect(item).toHaveProperty('source_type');
      expect(item).toHaveProperty('source_id');
      expect(item).toHaveProperty('title');
      expect(item).toHaveProperty('source_label');
      expect(item).toHaveProperty('published_at');
      expect(item.audio).toMatchObject({
        duration_seconds: expect.any(Number),
        file_size_bytes: expect.any(Number),
      });
      expect(typeof item.audio.presigned_url).toBe('string');
      expect(item.audio.presigned_url.length).toBeGreaterThan(0);
      expect(item.audio).toHaveProperty('created_at');
      expect(item).not.toHaveProperty('s3_key');
      expect(item.audio).not.toHaveProperty('s3_key');
    }

    expect(first.title).toBe(seededTranscription.videoTitle);
    expect(first.source_label).toBe(seededChannel.name);
    expect(second.title).toBe(seededArticle.title);
    expect(second.source_label).toBe(seededArticle.feedSource);

    expect(response.body.pagination).toEqual({
      page: 1,
      per_page: 20,
      total_pages: 1,
      total_audios: 2,
    });
  });

  it('paginates with perPage=1, orphan not counted toward total', async () => {
    const response = await request(app!.getHttpServer())
      .get('/api/audio')
      .query({ page: 1, perPage: 1 })
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(response.body.audios).toHaveLength(1);
    expect(response.body.audios[0].source_type).toBe('transcription');
    expect(response.body.pagination).toEqual({
      page: 1,
      per_page: 1,
      total_pages: 2,
      total_audios: 2,
    });
  });
});
