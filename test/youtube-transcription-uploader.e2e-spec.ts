import { DatabaseConnection, DatabaseService, SqlParams } from '@libs/database';
import { EmailService } from '@libs/email';
import { IngestTranscriptJobData, QueueService } from '@libs/queue';
import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { Job } from 'bullmq';
import { randomUUID } from 'crypto';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { createValidationPipe } from '../src/shared/helpers/validation-pipe';
import {
  VideoUploader,
  YouTubeService,
} from '../src/youtube-transcriptions/services/youtube.service';
import { StorageService } from '../src/youtube-transcriptions/services/storage.service';
import { TranscriptFetcherService } from '../src/youtube-transcriptions/services/transcript-fetcher.service';
import { YoutubeTranscriptIngestProcessor } from '../src/youtube-transcriptions/processors/youtube-transcript-ingest.processor';

function runQuery(
  db: DatabaseConnection,
  sql: string,
  params: SqlParams,
): Promise<void> {
  return new Promise((resolve, reject) => {
    db.run(sql, params, (err) => (err ? reject(err) : resolve()));
  });
}

function getRow<T>(
  db: DatabaseConnection,
  sql: string,
  params: SqlParams,
): Promise<T | undefined> {
  return new Promise((resolve, reject) => {
    db.get<T>(sql, params, (err, row) => (err ? reject(err) : resolve(row)));
  });
}

const API_KEY = 'transcription-uploader-e2e-api-key';

const unregisteredEmailText = (lines: string[]) =>
  `These videos were not transcribed because their uploader is not a registered YouTube Channel.

${lines.join('\n')}

Add the channel, or fix its channel id, then submit the videos again.`;

describe('POST /api/youtube/transcriptions files each video under its uploader (e2e)', () => {
  let app: INestApplication<App> | undefined;
  let moduleFixture: TestingModule | undefined;
  let db: DatabaseConnection | undefined;
  let originalEnv: Record<string, string | undefined>;
  let uploaders: Record<string, VideoUploader | Error>;

  const run = randomUUID().slice(0, 8);
  const uploaderChannelId = randomUUID();
  const otherChannelId = randomUUID();
  const disabledChannelId = randomUUID();
  const uploaderExternalId = `UCuploader-${run}`;
  const otherExternalId = `UCother-${run}`;
  const disabledExternalId = `UCdisabled-${run}`;
  const videoId = (name: string) => `${name}-${run}`;
  const videoUrl = (name: string) =>
    `https://www.youtube.com/watch?v=${videoId(name)}`;

  const post = (body: object) =>
    request(app!.getHttpServer())
      .post('/api/youtube/transcriptions')
      .set('x-api-key', API_KEY)
      .send(body);

  const seedChannel = (
    id: string,
    externalId: string,
    name: string,
    enabled: boolean,
  ) =>
    runQuery(
      db!,
      `INSERT INTO youtube_channels (id, channel_id, name, url, enabled)
       VALUES (?, ?, ?, ?, ?)`,
      [
        id,
        externalId,
        name,
        `https://www.youtube.com/channel/${externalId}`,
        enabled,
      ],
    );

  const countChannels = async () =>
    Number(
      (await getRow<{ count: string }>(
        db!,
        'SELECT COUNT(*) AS count FROM youtube_channels',
        [],
      ))!.count,
    );

  beforeAll(async () => {
    originalEnv = {
      MERIDIANO_API_KEY: process.env.MERIDIANO_API_KEY,
      ARTICLE_FAILURE_NOTIFICATION_EMAIL:
        process.env.ARTICLE_FAILURE_NOTIFICATION_EMAIL,
      ARTICLE_FAILURE_NOTIFICATION_EMAIL_FROM:
        process.env.ARTICLE_FAILURE_NOTIFICATION_EMAIL_FROM,
    };
    process.env.MERIDIANO_API_KEY = API_KEY;
    process.env.ARTICLE_FAILURE_NOTIFICATION_EMAIL = 'owner@example.com';
    process.env.ARTICLE_FAILURE_NOTIFICATION_EMAIL_FROM =
      'meridiano@example.com';

    moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(createValidationPipe());
    await app.init();

    db = moduleFixture.get(DatabaseService).getDbConnection();

    await seedChannel(
      uploaderChannelId,
      uploaderExternalId,
      `Uploader ${run}`,
      true,
    );
    await seedChannel(otherChannelId, otherExternalId, `Other ${run}`, true);
    await seedChannel(
      disabledChannelId,
      disabledExternalId,
      `Disabled ${run}`,
      false,
    );
  });

  beforeEach(() => {
    uploaders = {};
    const youtubeService = moduleFixture!.get(YouTubeService, {
      strict: false,
    });
    jest.spyOn(youtubeService, 'getVideoUploader').mockImplementation((id) => {
      const uploader = uploaders[id];
      return uploader instanceof Error
        ? Promise.reject(uploader)
        : Promise.resolve(uploader);
    });
    jest
      .spyOn(youtubeService, 'getVideoMetadata')
      .mockImplementation(
        (id, channelId, channelName, description, databaseId) =>
          Promise.resolve({
            channel: {
              id: channelId,
              databaseId,
              name: channelName,
              description,
            },
            videoId: id,
            title: `Video ${id}`,
            url: `https://www.youtube.com/watch?v=${id}`,
            publishedAt: '2026-12-01T00:00:00.000Z',
          }),
      );
    jest
      .spyOn(
        moduleFixture!.get(TranscriptFetcherService, { strict: false }),
        'fetch',
      )
      .mockResolvedValue({
        method: 'library',
        transcript: [{ text: 'hello', start: 0, duration: 1 }],
        transcriptText: 'hello',
      } as never);
    jest
      .spyOn(
        moduleFixture!.get(StorageService, { strict: false }),
        'saveTranscript',
      )
      .mockResolvedValue(undefined as never);

    const queueService = moduleFixture!.get(QueueService, { strict: false });
    jest
      .spyOn(queueService, 'addTranscriptIngestJob')
      .mockResolvedValue('job-1');
    jest
      .spyOn(queueService, 'addTranscriptionSummaryJob')
      .mockResolvedValue(undefined as never);
    jest.spyOn(EmailService.prototype, 'sendEmail').mockResolvedValue();
  });

  afterAll(async () => {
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

  const queuedJobs = (): IngestTranscriptJobData[] =>
    jest
      .mocked(
        moduleFixture!.get(QueueService, { strict: false })
          .addTranscriptIngestJob,
      )
      .mock.calls.map(([data]) => data);

  const ingestQueuedJob = async (data: IngestTranscriptJobData) =>
    moduleFixture!
      .get(YoutubeTranscriptIngestProcessor, { strict: false })
      .ingestTranscript({ data } as Job<IngestTranscriptJobData>);

  const storedChannelId = async (url: string) =>
    (
      await getRow<{ channel_id: string }>(
        db!,
        'SELECT channel_id FROM youtube_transcriptions WHERE video_url = ?',
        [url],
      )
    )?.channel_id;

  it("accepts a video with no channelId and stores it under its uploader's YouTube Channel", async () => {
    uploaders[videoId('plain')] = {
      channelId: uploaderExternalId,
      name: 'Uploader',
    };

    const response = await post({ urls: [videoUrl('plain')] }).expect(202);

    expect(response.body).toEqual({
      accepted: [videoUrl('plain')],
      skipped: [],
      rejected: [],
    });
    expect(queuedJobs()).toEqual([
      expect.objectContaining({
        videoUrl: videoUrl('plain'),
        channelDbId: uploaderChannelId,
      }),
    ]);

    await ingestQueuedJob(queuedJobs()[0]);

    await expect(storedChannelId(videoUrl('plain'))).resolves.toBe(
      uploaderChannelId,
    );
  });

  it("stores the uploader's channel even when the request names another channelId", async () => {
    uploaders[videoId('override')] = {
      channelId: uploaderExternalId,
      name: 'Uploader',
    };

    const response = await post({
      urls: [videoUrl('override')],
      channelId: otherChannelId,
    }).expect(202);

    expect(response.body.accepted).toEqual([videoUrl('override')]);

    await ingestQueuedJob(queuedJobs()[0]);

    await expect(storedChannelId(videoUrl('override'))).resolves.toBe(
      uploaderChannelId,
    );
  });

  it('rejects a video from an unregistered uploader, naming it, without registering the channel', async () => {
    uploaders[videoId('stranger')] = {
      channelId: `UCstranger-${run}`,
      name: 'Stranger',
    };
    const channelsBefore = await countChannels();

    const response = await post({ urls: [videoUrl('stranger')] }).expect(202);

    expect(response.body).toEqual({
      accepted: [],
      skipped: [],
      rejected: [
        {
          url: videoUrl('stranger'),
          reason: `Uploader Stranger (UCstranger-${run}) is not a registered YouTube Channel`,
        },
      ],
    });
    expect(queuedJobs()).toEqual([]);
    await expect(countChannels()).resolves.toBe(channelsBefore);
  });

  it('sends one email naming both unregistered uploaders of a request', async () => {
    uploaders[videoId('first')] = {
      channelId: `UCfirst-${run}`,
      name: 'First Stranger',
    };
    uploaders[videoId('second')] = {
      channelId: `UCsecond-${run}`,
      name: 'Second Stranger',
    };

    await post({ urls: [videoUrl('first'), videoUrl('second')] }).expect(202);

    expect(EmailService.prototype.sendEmail).toHaveBeenCalledTimes(1);
    expect(EmailService.prototype.sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'owner@example.com',
        from: 'meridiano@example.com',
        text: unregisteredEmailText([
          `- ${videoUrl('first')}: uploader First Stranger (UCfirst-${run})`,
          `- ${videoUrl('second')}: uploader Second Stranger (UCsecond-${run})`,
        ]),
      }),
    );
  });

  it('rejects a video from a disabled uploader without an email', async () => {
    uploaders[videoId('disabled')] = {
      channelId: disabledExternalId,
      name: 'Disabled',
    };

    const response = await post({ urls: [videoUrl('disabled')] }).expect(202);

    expect(response.body.rejected).toEqual([
      {
        url: videoUrl('disabled'),
        reason: `YouTube Channel Disabled ${run} (${disabledExternalId}) is disabled`,
      },
    ]);
    expect(EmailService.prototype.sendEmail).not.toHaveBeenCalled();
  });

  it('rejects a video whose info has no channel id and emails it', async () => {
    uploaders[videoId('noid')] = { channelId: undefined, name: 'Mystery' };

    const response = await post({ urls: [videoUrl('noid')] }).expect(202);

    expect(response.body.rejected).toEqual([
      {
        url: videoUrl('noid'),
        reason: 'YouTube did not report the uploader channel id',
      },
    ]);
    expect(EmailService.prototype.sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        text: unregisteredEmailText([
          `- ${videoUrl('noid')}: uploader Mystery (no channel id)`,
        ]),
      }),
    );
  });

  it('rejects only the video whose YouTube lookup fails and accepts the rest of the batch', async () => {
    uploaders[videoId('broken')] = new Error('Video unavailable');
    uploaders[videoId('fine')] = {
      channelId: uploaderExternalId,
      name: 'Uploader',
    };

    const response = await post({
      urls: [videoUrl('broken'), videoUrl('fine')],
    }).expect(202);

    expect(response.body).toEqual({
      accepted: [videoUrl('fine')],
      skipped: [],
      rejected: [
        {
          url: videoUrl('broken'),
          reason: 'Could not read the video from YouTube: Video unavailable',
        },
      ],
    });
  });

  it('still returns 202 when the email fails to send', async () => {
    jest
      .spyOn(EmailService.prototype, 'sendEmail')
      .mockRejectedValue(new Error('Mailgun down'));
    uploaders[videoId('mailfail')] = {
      channelId: `UCmailfail-${run}`,
      name: 'Stranger',
    };

    const response = await post({ urls: [videoUrl('mailfail')] }).expect(202);

    expect(response.body.rejected).toEqual([
      {
        url: videoUrl('mailfail'),
        reason: `Uploader Stranger (UCmailfail-${run}) is not a registered YouTube Channel`,
      },
    ]);
    expect(EmailService.prototype.sendEmail).toHaveBeenCalledTimes(1);
  });
});
