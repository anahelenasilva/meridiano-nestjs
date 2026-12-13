import { Config } from './config.entity';
import { ConfigService } from './config.service';

describe('ConfigService runtime tuning', () => {
  let service: ConfigService;

  beforeEach(() => {
    service = new ConfigService();
  });

  describe('getPresignedUrlExpirySeconds', () => {
    afterEach(() => {
      delete process.env.PRESIGNED_URL_EXPIRY_SECONDS;
    });

    it('should return 3600 when env var is not set', () => {
      delete process.env.PRESIGNED_URL_EXPIRY_SECONDS;

      const result = service.getPresignedUrlExpirySeconds();

      expect(result).toBe(3600);
    });

    it('should return env var value when set', () => {
      process.env.PRESIGNED_URL_EXPIRY_SECONDS = '7200';

      const result = service.getPresignedUrlExpirySeconds();

      expect(result).toBe(7200);
    });

    it('should return 3600 when env var is invalid', () => {
      process.env.PRESIGNED_URL_EXPIRY_SECONDS = 'invalid';

      const result = service.getPresignedUrlExpirySeconds();

      expect(result).toBe(3600);
    });

    it('should return 3600 when env var is zero', () => {
      process.env.PRESIGNED_URL_EXPIRY_SECONDS = '0';

      const result = service.getPresignedUrlExpirySeconds();

      expect(result).toBe(3600);
    });

    it('accepts 1 second, the smallest expiry', () => {
      process.env.PRESIGNED_URL_EXPIRY_SECONDS = '1';

      expect(service.getPresignedUrlExpirySeconds()).toBe(1);
    });
  });

  describe('getArticleProcessingDelayMs', () => {
    afterEach(() => {
      delete process.env.ARTICLE_PROCESSING_DELAY_MS;
    });

    it('defaults to 1000 when env var is not set', () => {
      delete process.env.ARTICLE_PROCESSING_DELAY_MS;

      expect(service.getArticleProcessingDelayMs()).toBe(1000);
    });

    it('returns the env var value when set', () => {
      process.env.ARTICLE_PROCESSING_DELAY_MS = '250';

      expect(service.getArticleProcessingDelayMs()).toBe(250);
    });

    it('allows 0 to disable the delay', () => {
      process.env.ARTICLE_PROCESSING_DELAY_MS = '0';

      expect(service.getArticleProcessingDelayMs()).toBe(0);
    });

    it('falls back to 1000 when the env var is invalid', () => {
      process.env.ARTICLE_PROCESSING_DELAY_MS = 'nope';

      expect(service.getArticleProcessingDelayMs()).toBe(1000);
    });

    it('falls back to 1000 when the env var is negative', () => {
      process.env.ARTICLE_PROCESSING_DELAY_MS = '-5';

      expect(service.getArticleProcessingDelayMs()).toBe(1000);
    });
  });

  describe('getCustomBriefingQueueConfig', () => {
    afterEach(() => {
      delete process.env.CUSTOM_BRIEFING_WORKER_CONCURRENCY;
      delete process.env.CUSTOM_BRIEFING_JOB_ATTEMPTS;
      delete process.env.CUSTOM_BRIEFING_JOB_BACKOFF_DELAY_MS;
    });

    it('returns defaults when custom briefing env vars are not set', () => {
      expect(service.getCustomBriefingQueueConfig()).toEqual({
        concurrency: 1,
        attempts: 3,
        backoffDelayMs: 5000,
      });
    });

    it('returns positive integer env values when set', () => {
      process.env.CUSTOM_BRIEFING_WORKER_CONCURRENCY = '4';
      process.env.CUSTOM_BRIEFING_JOB_ATTEMPTS = '5';
      process.env.CUSTOM_BRIEFING_JOB_BACKOFF_DELAY_MS = '10000';

      expect(service.getCustomBriefingQueueConfig()).toEqual({
        concurrency: 4,
        attempts: 5,
        backoffDelayMs: 10000,
      });
    });

    it('falls back to defaults for invalid env values', () => {
      process.env.CUSTOM_BRIEFING_WORKER_CONCURRENCY = 'invalid';
      process.env.CUSTOM_BRIEFING_JOB_ATTEMPTS = '0';
      process.env.CUSTOM_BRIEFING_JOB_BACKOFF_DELAY_MS = '-1';

      expect(service.getCustomBriefingQueueConfig()).toEqual({
        concurrency: 1,
        attempts: 3,
        backoffDelayMs: 5000,
      });
    });
  });

  describe('getPort', () => {
    afterEach(() => {
      delete process.env.PORT;
    });

    it('defaults to 3001 when PORT is not set', () => {
      delete process.env.PORT;

      expect(service.getPort()).toBe(3001);
    });

    it('returns the parsed PORT value when set', () => {
      process.env.PORT = '4000';

      expect(service.getPort()).toBe(4000);
    });

    it('falls back to 3001 when PORT is invalid', () => {
      process.env.PORT = 'nope';

      expect(service.getPort()).toBe(3001);
    });

    it.each(['0', '-1'])('falls back to 3001 when PORT is %p', (port) => {
      process.env.PORT = port;

      expect(service.getPort()).toBe(3001);
    });
  });

  describe('getProcessingConfig', () => {
    afterEach(() => {
      delete process.env.CLUSTER_ANALYSIS_DELAY_MS;
    });

    it('returns the processing defaults when the env var is not set', () => {
      expect(service.getProcessingConfig()).toEqual({
        briefingArticleLookbackHours: 24,
        minArticlesForBriefing: 5,
        articlesPerPage: 15,
        clustersQtd: 10,
        clusterAnalysisDelayMs: 0,
        articleProcessingDelayMs: 1000,
      });
    });

    it('overrides the cluster analysis delay from the env var', () => {
      process.env.CLUSTER_ANALYSIS_DELAY_MS = '250';

      expect(service.getProcessingConfig().clusterAnalysisDelayMs).toBe(250);
    });

    it('accepts 0 to turn off a non-zero default delay', () => {
      (
        service as unknown as { CONFIGS: Config }
      ).CONFIGS.processing.clusterAnalysisDelayMs = 500;
      process.env.CLUSTER_ANALYSIS_DELAY_MS = '0';

      expect(service.getProcessingConfig().clusterAnalysisDelayMs).toBe(0);
    });

    it.each(['nope', '-1'])(
      'keeps the default delay when the env var is %p',
      (delay) => {
        process.env.CLUSTER_ANALYSIS_DELAY_MS = delay;

        expect(service.getProcessingConfig().clusterAnalysisDelayMs).toBe(0);
      },
    );

    it('does not change the shared config when overriding the delay', () => {
      process.env.CLUSTER_ANALYSIS_DELAY_MS = '250';
      service.getProcessingConfig();
      delete process.env.CLUSTER_ANALYSIS_DELAY_MS;

      expect(service.getProcessingConfig().clusterAnalysisDelayMs).toBe(0);
    });
  });
});
