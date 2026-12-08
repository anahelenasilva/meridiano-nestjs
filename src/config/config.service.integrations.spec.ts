import { ConfigService } from './config.service';

describe('ConfigService integrations and flags', () => {
  let service: ConfigService;

  beforeEach(() => {
    service = new ConfigService();
  });

  // Unlike isBriefingsGenerationEnabled, an unset env var leaves external
  // submission disabled, so the endpoint stays off until it is opted in.
  describe('isExternalArticleSubmissionEnabled', () => {
    afterEach(() => {
      delete process.env.EXTERNAL_ARTICLE_SUBMISSION_ENABLED;
    });

    it("returns true when the env var is 'true'", () => {
      process.env.EXTERNAL_ARTICLE_SUBMISSION_ENABLED = 'true';

      expect(service.isExternalArticleSubmissionEnabled()).toBe(true);
    });

    it("returns true when the env var is '1'", () => {
      process.env.EXTERNAL_ARTICLE_SUBMISSION_ENABLED = '1';

      expect(service.isExternalArticleSubmissionEnabled()).toBe(true);
    });

    it('returns false when the env var is not set', () => {
      delete process.env.EXTERNAL_ARTICLE_SUBMISSION_ENABLED;

      expect(service.isExternalArticleSubmissionEnabled()).toBe(false);
    });
  });

  describe('getNewsDigestPrompt', () => {
    afterEach(() => {
      delete process.env.NEWS_DIGEST_PROMPT;
    });

    it('returns the prompt when it is set', () => {
      process.env.NEWS_DIGEST_PROMPT = 'Focus on AI and cloud infrastructure';

      expect(service.getNewsDigestPrompt()).toBe(
        'Focus on AI and cloud infrastructure',
      );
    });

    it('returns empty string when the prompt is not set', () => {
      expect(service.getNewsDigestPrompt()).toBe('');
    });

    it('returns empty string when the prompt is set to empty string', () => {
      process.env.NEWS_DIGEST_PROMPT = '';

      expect(service.getNewsDigestPrompt()).toBe('');
    });

    it('trims the prompt', () => {
      process.env.NEWS_DIGEST_PROMPT = '  Focus on AI  ';

      expect(service.getNewsDigestPrompt()).toBe('Focus on AI');
    });
  });

  describe('getCorsOrigins', () => {
    afterEach(() => {
      delete process.env.CORS_ORIGINS;
    });

    it('returns undefined when CORS_ORIGINS is not set', () => {
      delete process.env.CORS_ORIGINS;

      expect(service.getCorsOrigins()).toBeUndefined();
    });

    it('splits and trims a comma-separated list of origins', () => {
      process.env.CORS_ORIGINS = 'https://a.com, https://b.com';

      expect(service.getCorsOrigins()).toEqual([
        'https://a.com',
        'https://b.com',
      ]);
    });

    // Compose passes CORS_ORIGINS through as an empty string when the Pi's .env
    // leaves it unset. That has to mean "allow any origin", not "allow none".
    it('returns undefined when CORS_ORIGINS is empty', () => {
      process.env.CORS_ORIGINS = '';

      expect(service.getCorsOrigins()).toBeUndefined();
    });

    it('drops blank entries from the list', () => {
      process.env.CORS_ORIGINS = 'https://a.com, ,';

      expect(service.getCorsOrigins()).toEqual(['https://a.com']);
    });
  });

  describe('getS3ArticlesBucketName', () => {
    afterEach(() => {
      delete process.env.S3_ARTICLES_BUCKET_NAME;
    });

    it('returns undefined when not set', () => {
      delete process.env.S3_ARTICLES_BUCKET_NAME;

      expect(service.getS3ArticlesBucketName()).toBeUndefined();
    });

    it('returns the configured bucket name', () => {
      process.env.S3_ARTICLES_BUCKET_NAME = 'my-bucket';

      expect(service.getS3ArticlesBucketName()).toBe('my-bucket');
    });
  });

  describe('getJwtSecret', () => {
    afterEach(() => {
      delete process.env.JWT_SECRET;
    });

    it('returns the configured secret', () => {
      process.env.JWT_SECRET = 'super-secret';

      expect(service.getJwtSecret()).toBe('super-secret');
    });

    it('throws when JWT_SECRET is unset', () => {
      delete process.env.JWT_SECRET;

      expect(() => service.getJwtSecret()).toThrow(
        new Error(
          'JWT_SECRET is required but not found in environment variables',
        ),
      );
    });

    it('throws when JWT_SECRET is blank', () => {
      process.env.JWT_SECRET = '   ';

      expect(() => service.getJwtSecret()).toThrow(
        new Error(
          'JWT_SECRET is required but not found in environment variables',
        ),
      );
    });
  });

  describe('getMeridianoApiKey', () => {
    afterEach(() => {
      delete process.env.MERIDIANO_API_KEY;
    });

    it('returns undefined when unset', () => {
      delete process.env.MERIDIANO_API_KEY;

      expect(service.getMeridianoApiKey()).toBeUndefined();
    });

    it('returns undefined when empty', () => {
      process.env.MERIDIANO_API_KEY = '';

      expect(service.getMeridianoApiKey()).toBeUndefined();
    });

    it('returns the configured key', () => {
      process.env.MERIDIANO_API_KEY = 'secret-key';

      expect(service.getMeridianoApiKey()).toBe('secret-key');
    });
  });

  describe('getGithubFeedbackConfig', () => {
    afterEach(() => {
      delete process.env.GITHUB_FEEDBACK_TOKEN;
      delete process.env.GITHUB_FEEDBACK_REPO;
    });

    it('returns null when the token is unset', () => {
      process.env.GITHUB_FEEDBACK_REPO = 'owner/repo';

      expect(service.getGithubFeedbackConfig()).toBeNull();
    });

    it('returns null when the repo is unset', () => {
      process.env.GITHUB_FEEDBACK_TOKEN = 'github-token';

      expect(service.getGithubFeedbackConfig()).toBeNull();
    });

    it('returns null when the repo is not owner/name', () => {
      process.env.GITHUB_FEEDBACK_TOKEN = 'github-token';
      process.env.GITHUB_FEEDBACK_REPO = 'https://github.com/owner/repo';

      expect(service.getGithubFeedbackConfig()).toBeNull();
    });

    it('returns null when the repo has a path after owner/name', () => {
      process.env.GITHUB_FEEDBACK_TOKEN = 'github-token';
      process.env.GITHUB_FEEDBACK_REPO = 'owner/repo/issues';

      expect(service.getGithubFeedbackConfig()).toBeNull();
    });

    it('returns the trimmed token and repo', () => {
      process.env.GITHUB_FEEDBACK_TOKEN = ' github-token ';
      process.env.GITHUB_FEEDBACK_REPO = 'owner/meridiano-nestjs';

      expect(service.getGithubFeedbackConfig()).toEqual({
        token: 'github-token',
        repo: 'owner/meridiano-nestjs',
      });
    });

    it('trims the repo before checking it', () => {
      process.env.GITHUB_FEEDBACK_TOKEN = 'github-token';
      process.env.GITHUB_FEEDBACK_REPO = ' owner/meridiano-nestjs ';

      expect(service.getGithubFeedbackConfig()).toEqual({
        token: 'github-token',
        repo: 'owner/meridiano-nestjs',
      });
    });
  });

  describe('getMailgunConfig', () => {
    afterEach(() => {
      delete process.env.MAILGUN_API_KEY;
      delete process.env.MAILGUN_DOMAIN;
      delete process.env.MAILGUN_URL;
    });

    it('returns the configured mailgun settings', () => {
      process.env.MAILGUN_API_KEY = 'key';
      process.env.MAILGUN_DOMAIN = 'domain.com';
      process.env.MAILGUN_URL = 'https://api.eu.mailgun.net';

      expect(service.getMailgunConfig()).toEqual({
        apiKey: 'key',
        domain: 'domain.com',
        url: 'https://api.eu.mailgun.net',
      });
    });

    it('returns undefined fields when unset', () => {
      delete process.env.MAILGUN_API_KEY;
      delete process.env.MAILGUN_DOMAIN;
      delete process.env.MAILGUN_URL;

      expect(service.getMailgunConfig()).toStrictEqual({
        apiKey: undefined,
        domain: undefined,
        url: undefined,
      });
    });
  });

  // Unlike isExternalArticleSubmissionEnabled, an unset env var leaves
  // briefings generation on.
  describe('isBriefingsGenerationEnabled', () => {
    afterEach(() => {
      delete process.env.ENABLE_BRIEFINGS_GENERATION;
    });

    it('returns true when the env var is not set', () => {
      expect(service.isBriefingsGenerationEnabled()).toBe(true);
    });

    it.each(['true', '1'])('returns true when the env var is %p', (value) => {
      process.env.ENABLE_BRIEFINGS_GENERATION = value;

      expect(service.isBriefingsGenerationEnabled()).toBe(true);
    });

    it.each(['false', '0', ''])(
      'returns false when the env var is %p',
      (value) => {
        process.env.ENABLE_BRIEFINGS_GENERATION = value;

        expect(service.isBriefingsGenerationEnabled()).toBe(false);
      },
    );
  });

  describe('getExternalApiTokens', () => {
    afterEach(() => {
      delete process.env.EXTERNAL_API_TOKENS;
    });

    it('returns no tokens when the env var is not set', () => {
      expect(service.getExternalApiTokens()).toEqual([]);
    });

    it('splits, trims and drops blank tokens', () => {
      process.env.EXTERNAL_API_TOKENS = ' token-a , token-b ,, ';

      expect(service.getExternalApiTokens()).toEqual(['token-a', 'token-b']);
    });
  });
});
