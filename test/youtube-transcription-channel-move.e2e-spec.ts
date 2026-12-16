import { DatabaseConnection, DatabaseService, SqlParams } from '@libs/database';
import { randomUUID } from 'crypto';
import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { createValidationPipe } from '../src/shared/helpers/validation-pipe';

function runQuery(
  db: DatabaseConnection,
  sql: string,
  params: SqlParams,
): Promise<void> {
  return new Promise((resolve, reject) => {
    db.run(sql, params, (err) => (err ? reject(err) : resolve()));
  });
}

const API_KEY = 'channel-move-e2e-api-key';

describe('PATCH /api/youtube/transcriptions/:id (e2e)', () => {
  let app: INestApplication<App> | undefined;
  let moduleFixture: TestingModule | undefined;
  let db: DatabaseConnection | undefined;
  let originalEnv: Record<string, string | undefined>;
  let token: string;

  const userId = randomUUID();
  const sourceChannelId = randomUUID();
  const targetChannelId = randomUUID();
  const disabledChannelId = randomUUID();
  const transcriptionId = randomUUID();
  const marker = `ChannelMoveE2E-${randomUUID()}`;
  const summary = `Summary ${marker}`;
  const noteContent = `Note ${marker}`;

  const patch = (id: string, body: object) =>
    request(app!.getHttpServer())
      .patch(`/api/youtube/transcriptions/${id}`)
      .set('Authorization', `Bearer ${token}`)
      .send(body);

  type TranscriptionBody = {
    channelId: string;
    channelName: string;
    transcriptionSummary: string;
    note: { content: string } | null;
  };

  const getTranscription = async (): Promise<TranscriptionBody> => {
    const response = await request(app!.getHttpServer())
      .get(`/api/youtube/transcriptions/${transcriptionId}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    return (response.body as { transcription: TranscriptionBody })
      .transcription;
  };

  const seedChannel = (id: string, name: string, enabled: boolean) =>
    runQuery(
      db!,
      `INSERT INTO youtube_channels (id, channel_id, name, url, enabled)
       VALUES (?, ?, ?, ?, ?)`,
      [id, `UC-${id}`, name, `https://www.youtube.com/@${id}`, enabled],
    );

  beforeAll(async () => {
    originalEnv = {
      JWT_SECRET: process.env.JWT_SECRET,
      MERIDIANO_API_KEY: process.env.MERIDIANO_API_KEY,
    };
    process.env.JWT_SECRET = 'test-jwt-secret-key-for-e2e-tests';
    process.env.MERIDIANO_API_KEY = API_KEY;

    moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(createValidationPipe());
    await app.init();

    db = moduleFixture.get(DatabaseService).getDbConnection();

    const email = `channel-move-e2e-${userId}@example.com`;
    await runQuery(
      db,
      `INSERT INTO users (id, email, username, password, is_email_verified)
       VALUES (?, ?, ?, ?, ?)`,
      [userId, email, `channel-move-e2e-${userId}`, 'unused', true],
    );
    token = moduleFixture.get(JwtService).sign({ sub: userId, email });

    await seedChannel(sourceChannelId, `Source ${marker}`, true);
    await seedChannel(targetChannelId, `Target ${marker}`, true);
    await seedChannel(disabledChannelId, `Disabled ${marker}`, false);

    await runQuery(
      db,
      `INSERT INTO youtube_transcriptions (id, channel_id, video_title, video_url, processed_at, transcription_text, transcription_summary)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        transcriptionId,
        sourceChannelId,
        `${marker} video`,
        `https://youtube.com/watch?v=${transcriptionId}`,
        '2026-01-01T00:00:00.000Z',
        'transcript text',
        summary,
      ],
    );
    await runQuery(
      db,
      `INSERT INTO notes (user_id, source_type, source_id, content)
       VALUES (?, ?, ?, ?)`,
      [userId, 'transcription', transcriptionId, noteContent],
    );
  });

  beforeEach(async () => {
    await runQuery(
      db!,
      'UPDATE youtube_transcriptions SET channel_id = ? WHERE id = ?',
      [sourceChannelId, transcriptionId],
    );
  });

  afterAll(async () => {
    if (db) {
      try {
        await runQuery(db, 'DELETE FROM notes WHERE source_id = ?', [
          transcriptionId,
        ]);
        await runQuery(db, 'DELETE FROM youtube_transcriptions WHERE id = ?', [
          transcriptionId,
        ]);
        await runQuery(
          db,
          'DELETE FROM youtube_channels WHERE id IN (?, ?, ?)',
          [sourceChannelId, targetChannelId, disabledChannelId],
        );
        await runQuery(db, 'DELETE FROM users WHERE id = ?', [userId]);
      } catch (err) {
        console.error('Failed to clean up seeded rows', err);
      }
    }

    for (const [key, value] of Object.entries(originalEnv)) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }

    if (app) {
      await app.close();
    }
    if (moduleFixture) {
      await moduleFixture.close();
    }
  });

  it('moves the transcription to another channel and the detail shows it', async () => {
    const response = await patch(transcriptionId, {
      channelId: targetChannelId,
    }).expect(200);

    expect(response.body).toEqual({ success: true });
    expect(await getTranscription()).toMatchObject({
      channelId: targetChannelId,
      channelName: `Target ${marker}`,
    });
  });

  it('keeps the summary and the note after a move', async () => {
    await patch(transcriptionId, { channelId: targetChannelId }).expect(200);

    const transcription = await getTranscription();
    expect(transcription.transcriptionSummary).toBe(summary);
    expect(transcription.note).toMatchObject({ content: noteContent });
  });

  it('moves the transcription into a disabled channel', async () => {
    await patch(transcriptionId, { channelId: disabledChannelId }).expect(200);

    expect(await getTranscription()).toMatchObject({
      channelId: disabledChannelId,
      channelName: `Disabled ${marker}`,
    });
  });

  it('returns 400 and keeps the channel when channelId names no channel', async () => {
    const unknownChannelId = randomUUID();

    const response = await patch(transcriptionId, {
      channelId: unknownChannelId,
    }).expect(400);

    expect(response.body.message).toBe(
      `YouTube channel ${unknownChannelId} not found`,
    );
    expect((await getTranscription()).channelId).toBe(sourceChannelId);
  });

  it('returns 400 when channelId is not a UUID', async () => {
    await patch(transcriptionId, { channelId: 'UC-not-a-uuid' }).expect(400);

    expect((await getTranscription()).channelId).toBe(sourceChannelId);
  });

  it('returns 404 when the transcription does not exist', async () => {
    const response = await patch(randomUUID(), {
      channelId: targetChannelId,
    }).expect(404);

    expect(response.body.message).toBe('YouTube transcription not found');
  });

  it('returns 401 with only the Meridiano API key', async () => {
    await request(app!.getHttpServer())
      .patch(`/api/youtube/transcriptions/${transcriptionId}`)
      .set('x-api-key', API_KEY)
      .send({ channelId: targetChannelId })
      .expect(401);

    const readWithKey = await request(app!.getHttpServer())
      .get(`/api/youtube/transcriptions/${transcriptionId}`)
      .set('x-api-key', API_KEY)
      .expect(200);
    expect(readWithKey.body.transcription.channelId).toBe(sourceChannelId);
  });
});
