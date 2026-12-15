import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';

const BRIEFING_ID = '33333333-3333-3333-3333-333333333333';

describe('Notes and briefings write routes authentication (e2e)', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
  });

  it('POST /api/notes returns 401 without a token', async () => {
    await request(app.getHttpServer()).post('/api/notes').expect(401);
  });

  it('PATCH /api/briefings/:id/title returns 401 without a token', async () => {
    await request(app.getHttpServer())
      .patch(`/api/briefings/${BRIEFING_ID}/title`)
      .expect(401);
  });
});
