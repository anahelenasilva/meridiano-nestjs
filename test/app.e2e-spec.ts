import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';

describe('AppController (e2e)', () => {
  let app: INestApplication<App>;
  let moduleFixture: TestingModule;

  beforeEach(async () => {
    moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    await app.init();
  });

  afterEach(async () => {
    // Add a small delay to let BullMQ workers settle before closing
    // This prevents ECONNRESET/EPIPE errors during test teardown
    await new Promise((resolve) => setTimeout(resolve, 100));

    if (app) {
      await app.close();
    }
  });

  // Under ts-jest the app runs from src/, where no build wrote
  // build-info.json, so the commit is null. After `pnpm build`, dist/ has one.
  it('GET /api/health returns status, timestamp and commit', () => {
    return request(app.getHttpServer())
      .get('/api/health')
      .expect(200)
      .expect((res) => {
        expect(res.body).toStrictEqual({
          status: 'ok',
          timestamp: expect.any(String),
          commit: null,
        });
      });
  });
});
