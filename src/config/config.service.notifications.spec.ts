import { ConfigService } from './config.service';

describe('ConfigService notification emails', () => {
  let service: ConfigService;

  beforeEach(() => {
    service = new ConfigService();
  });

  describe('getArticleEmailsNotifications', () => {
    it('should return email from environment variable when set', () => {
      process.env.ARTICLE_FAILURE_NOTIFICATION_EMAIL = 'test@example.com';
      process.env.ARTICLE_FAILURE_NOTIFICATION_EMAIL_FROM = 'test@example.com';

      const result = service.getArticleEmailsNotifications();

      expect(result).toEqual({
        failureNotificationEmail: 'test@example.com',
        failureNotificationEmailFrom: 'test@example.com',
      });

      delete process.env.ARTICLE_FAILURE_NOTIFICATION_EMAIL;
      delete process.env.ARTICLE_FAILURE_NOTIFICATION_EMAIL_FROM;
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

      delete process.env.ARTICLE_FAILURE_NOTIFICATION_EMAIL;
      delete process.env.ARTICLE_FAILURE_NOTIFICATION_EMAIL_FROM;
    });
  });

  describe('getAudioFailureNotificationEmail', () => {
    it('should return config when both to and from are set', () => {
      process.env.AUDIO_FAILURE_SUPPORT_EMAIL = 'support@example.com';
      process.env.AUDIO_FAILURE_SUPPORT_EMAIL_FROM = 'noreply@example.com';

      const result = service.getAudioFailureNotificationEmail();

      expect(result).toEqual({
        to: 'support@example.com',
        from: 'noreply@example.com',
      });

      delete process.env.AUDIO_FAILURE_SUPPORT_EMAIL;
      delete process.env.AUDIO_FAILURE_SUPPORT_EMAIL_FROM;
    });

    it('should fall back to ARTICLE_FAILURE_NOTIFICATION_EMAIL_FROM when AUDIO_FAILURE_SUPPORT_EMAIL_FROM is not set', () => {
      process.env.AUDIO_FAILURE_SUPPORT_EMAIL = 'support@example.com';
      process.env.ARTICLE_FAILURE_NOTIFICATION_EMAIL_FROM =
        'article-from@example.com';

      const result = service.getAudioFailureNotificationEmail();

      expect(result).toEqual({
        to: 'support@example.com',
        from: 'article-from@example.com',
      });

      delete process.env.AUDIO_FAILURE_SUPPORT_EMAIL;
      delete process.env.ARTICLE_FAILURE_NOTIFICATION_EMAIL_FROM;
    });

    it('should return null when AUDIO_FAILURE_SUPPORT_EMAIL is not set', () => {
      delete process.env.AUDIO_FAILURE_SUPPORT_EMAIL;
      delete process.env.AUDIO_FAILURE_SUPPORT_EMAIL_FROM;

      const result = service.getAudioFailureNotificationEmail();

      expect(result).toBeNull();
    });

    it('should return null when from is not configured', () => {
      process.env.AUDIO_FAILURE_SUPPORT_EMAIL = 'support@example.com';
      delete process.env.AUDIO_FAILURE_SUPPORT_EMAIL_FROM;
      delete process.env.ARTICLE_FAILURE_NOTIFICATION_EMAIL_FROM;

      const result = service.getAudioFailureNotificationEmail();

      expect(result).toBeNull();

      delete process.env.AUDIO_FAILURE_SUPPORT_EMAIL;
    });
  });

  describe('getEmbeddingFailureNotificationEmail', () => {
    it('should return config when both to and from are set', () => {
      process.env.EMBEDDING_FAILURE_NOTIFICATION_EMAIL =
        'embedding@example.com';
      process.env.EMBEDDING_FAILURE_NOTIFICATION_EMAIL_FROM =
        'noreply@example.com';

      const result = service.getEmbeddingFailureNotificationEmail();

      expect(result).toEqual({
        to: 'embedding@example.com',
        from: 'noreply@example.com',
      });

      delete process.env.EMBEDDING_FAILURE_NOTIFICATION_EMAIL;
      delete process.env.EMBEDDING_FAILURE_NOTIFICATION_EMAIL_FROM;
    });

    it('should fall back to ARTICLE_FAILURE_NOTIFICATION_EMAIL_FROM when EMBEDDING_FAILURE_NOTIFICATION_EMAIL_FROM is not set', () => {
      process.env.EMBEDDING_FAILURE_NOTIFICATION_EMAIL =
        'embedding@example.com';
      process.env.ARTICLE_FAILURE_NOTIFICATION_EMAIL_FROM =
        'article-from@example.com';

      const result = service.getEmbeddingFailureNotificationEmail();

      expect(result).toEqual({
        to: 'embedding@example.com',
        from: 'article-from@example.com',
      });

      delete process.env.EMBEDDING_FAILURE_NOTIFICATION_EMAIL;
      delete process.env.ARTICLE_FAILURE_NOTIFICATION_EMAIL_FROM;
    });

    it('should return null when EMBEDDING_FAILURE_NOTIFICATION_EMAIL is not set', () => {
      delete process.env.EMBEDDING_FAILURE_NOTIFICATION_EMAIL;
      delete process.env.EMBEDDING_FAILURE_NOTIFICATION_EMAIL_FROM;

      const result = service.getEmbeddingFailureNotificationEmail();

      expect(result).toBeNull();
    });

    it('should return null when from is not configured', () => {
      process.env.EMBEDDING_FAILURE_NOTIFICATION_EMAIL =
        'embedding@example.com';
      delete process.env.EMBEDDING_FAILURE_NOTIFICATION_EMAIL_FROM;
      delete process.env.ARTICLE_FAILURE_NOTIFICATION_EMAIL_FROM;

      const result = service.getEmbeddingFailureNotificationEmail();

      expect(result).toBeNull();

      delete process.env.EMBEDDING_FAILURE_NOTIFICATION_EMAIL;
    });
  });

  // Both support emails trim their env vars and need a recipient: a sender on
  // its own, or a recipient that is only whitespace, sends nothing.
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
  ])('$method trimming', ({ method, to, from }) => {
    afterEach(() => {
      delete process.env[to];
      delete process.env[from];
      delete process.env.ARTICLE_FAILURE_NOTIFICATION_EMAIL_FROM;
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
