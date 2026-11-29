import { ConfigService } from './config.service';

describe('ConfigService notification emails', () => {
  let service: ConfigService;

  beforeEach(() => {
    service = new ConfigService();
  });

  describe('getArticleEmailsNotifications', () => {
    afterEach(() => {
      delete process.env.ARTICLE_FAILURE_NOTIFICATION_EMAIL;
      delete process.env.ARTICLE_FAILURE_NOTIFICATION_EMAIL_FROM;
    });

    it('should return email from environment variable when set', () => {
      process.env.ARTICLE_FAILURE_NOTIFICATION_EMAIL = 'test@example.com';
      process.env.ARTICLE_FAILURE_NOTIFICATION_EMAIL_FROM = 'test@example.com';

      const result = service.getArticleEmailsNotifications();

      expect(result).toEqual({
        failureNotificationEmail: 'test@example.com',
        failureNotificationEmailFrom: 'test@example.com',
      });
    });

    it('should return empty string when environment variable is not set', () => {
      delete process.env.ARTICLE_FAILURE_NOTIFICATION_EMAIL;
      delete process.env.ARTICLE_FAILURE_NOTIFICATION_EMAIL_FROM;

      const result = service.getArticleEmailsNotifications();

      expect(result).toEqual({
        failureNotificationEmail: '',
        failureNotificationEmailFrom: '',
      });
    });

    it('should return empty string when environment variable is empty', () => {
      process.env.ARTICLE_FAILURE_NOTIFICATION_EMAIL = '';
      process.env.ARTICLE_FAILURE_NOTIFICATION_EMAIL_FROM = '';

      const result = service.getArticleEmailsNotifications();

      expect(result).toEqual({
        failureNotificationEmail: '',
        failureNotificationEmailFrom: '',
      });
    });
  });

  // Both support emails read a recipient and a sender, fall back to the article
  // sender, and trim each: a sender on its own, or a recipient that is only
  // whitespace, sends nothing.
  describe.each([
    {
      method: 'getAudioFailureNotificationEmail' as const,
      to: 'AUDIO_FAILURE_SUPPORT_EMAIL',
      from: 'AUDIO_FAILURE_SUPPORT_EMAIL_FROM',
    },
    {
      method: 'getEmbeddingFailureNotificationEmail' as const,
      to: 'EMBEDDING_FAILURE_NOTIFICATION_EMAIL',
      from: 'EMBEDDING_FAILURE_NOTIFICATION_EMAIL_FROM',
    },
  ])('$method', ({ method, to, from }) => {
    afterEach(() => {
      delete process.env[to];
      delete process.env[from];
      delete process.env.ARTICLE_FAILURE_NOTIFICATION_EMAIL_FROM;
    });

    it('returns the recipient and sender when both are set', () => {
      process.env[to] = 'support@example.com';
      process.env[from] = 'noreply@example.com';

      expect(service[method]()).toEqual({
        to: 'support@example.com',
        from: 'noreply@example.com',
      });
    });

    it('falls back to ARTICLE_FAILURE_NOTIFICATION_EMAIL_FROM when its own sender is unset', () => {
      process.env[to] = 'support@example.com';
      process.env.ARTICLE_FAILURE_NOTIFICATION_EMAIL_FROM =
        'article-from@example.com';

      expect(service[method]()).toEqual({
        to: 'support@example.com',
        from: 'article-from@example.com',
      });
    });

    it('returns null when the recipient is unset', () => {
      expect(service[method]()).toBeNull();
    });

    it('returns null when no sender is configured', () => {
      process.env[to] = 'support@example.com';

      expect(service[method]()).toBeNull();
    });

    it('returns null when only a sender is set', () => {
      process.env[from] = 'noreply@example.com';

      expect(service[method]()).toBeNull();
    });

    it('returns null when the recipient is only whitespace', () => {
      process.env[to] = '   ';
      process.env[from] = 'noreply@example.com';

      expect(service[method]()).toBeNull();
    });

    it('trims the recipient and the sender', () => {
      process.env[to] = '  support@example.com  ';
      process.env[from] = '  noreply@example.com  ';

      expect(service[method]()).toEqual({
        to: 'support@example.com',
        from: 'noreply@example.com',
      });
    });

    it('trims the article sender it falls back to', () => {
      process.env[to] = 'support@example.com';
      process.env[from] = '   ';
      process.env.ARTICLE_FAILURE_NOTIFICATION_EMAIL_FROM =
        '  article-from@example.com  ';

      expect(service[method]()).toEqual({
        to: 'support@example.com',
        from: 'article-from@example.com',
      });
    });

    it('returns null when every sender is only whitespace', () => {
      process.env[to] = 'support@example.com';
      process.env[from] = '   ';
      process.env.ARTICLE_FAILURE_NOTIFICATION_EMAIL_FROM = '   ';

      expect(service[method]()).toBeNull();
    });
  });
});
