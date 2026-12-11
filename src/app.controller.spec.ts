import { Test, TestingModule } from '@nestjs/testing';
import { AppController } from './app.controller';
import { BuildInfoService } from './build-info.service';

const SHA = 'e917723c0f3b6c2a8d9e4f1a2b3c4d5e6f708192';

describe('AppController', () => {
  let appController: AppController;
  let getCommit: jest.Mock<string | null, []>;

  beforeEach(async () => {
    getCommit = jest.fn<string | null, []>();
    const app: TestingModule = await Test.createTestingModule({
      controllers: [AppController],
      providers: [{ provide: BuildInfoService, useValue: { getCommit } }],
    }).compile();

    appController = app.get<AppController>(AppController);
  });

  describe('getHealth', () => {
    it('returns status ok, an ISO timestamp and the commit SHA', () => {
      getCommit.mockReturnValue(SHA);

      const health = appController.getHealth();

      expect(health).toEqual({
        status: 'ok',
        timestamp: expect.any(String),
        commit: SHA,
      });
      expect(new Date(health.timestamp).toISOString()).toBe(health.timestamp);
    });

    it('returns commit null when the build recorded no commit', () => {
      getCommit.mockReturnValue(null);

      expect(appController.getHealth()).toStrictEqual({
        status: 'ok',
        timestamp: expect.any(String),
        commit: null,
      });
    });
  });
});
