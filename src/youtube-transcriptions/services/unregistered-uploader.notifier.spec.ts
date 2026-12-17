import { EmailService } from '@libs/email';
import { Logger } from '@nestjs/common';
import { mock, mockReset } from 'jest-mock-extended';
import { ConfigService } from '../../config/config.service';
import { UnregisteredUploaderNotifier } from './unregistered-uploader.notifier';

describe('UnregisteredUploaderNotifier', () => {
  const emailService = mock<EmailService>();
  const configService = mock<ConfigService>();
  let notifier: UnregisteredUploaderNotifier;

  const stranger = {
    videoUrl: 'https://www.youtube.com/watch?v=aaa',
    uploaderName: 'Stranger',
    uploaderChannelId: 'UCstranger',
  };
  const mystery = {
    videoUrl: 'https://www.youtube.com/watch?v=bbb',
    uploaderName: undefined,
    uploaderChannelId: undefined,
  };

  beforeEach(() => {
    mockReset(emailService);
    mockReset(configService);
    configService.getArticleEmailsNotifications.mockReturnValue({
      failureNotificationEmail: 'owner@example.com',
      failureNotificationEmailFrom: 'meridiano@example.com',
    });
    notifier = new UnregisteredUploaderNotifier(emailService, configService);
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  it('sends one email listing every video with its uploader name and channel id', async () => {
    await notifier.notify([stranger, mystery]);

    expect(emailService.sendEmail).toHaveBeenCalledTimes(1);
    expect(emailService.sendEmail).toHaveBeenCalledWith({
      from: 'meridiano@example.com',
      to: 'owner@example.com',
      subject: 'YouTube videos rejected: uploader is not a registered channel',
      text: `These videos were not transcribed because their uploader is not a registered YouTube Channel.

- https://www.youtube.com/watch?v=aaa: uploader Stranger (UCstranger)
- https://www.youtube.com/watch?v=bbb: uploader unknown (no channel id)

Add the channel, or fix its channel id, then submit the videos again.`,
    });
  });

  it('sends nothing for an empty list', async () => {
    await notifier.notify([]);

    expect(emailService.sendEmail).not.toHaveBeenCalled();
    expect(configService.getArticleEmailsNotifications).not.toHaveBeenCalled();
  });

  it.each([
    [
      'recipient',
      {
        failureNotificationEmail: '',
        failureNotificationEmailFrom: 'meridiano@example.com',
      },
    ],
    [
      'sender',
      {
        failureNotificationEmail: 'owner@example.com',
        failureNotificationEmailFrom: '',
      },
    ],
  ])(
    'logs a warning and sends nothing when the %s is not configured',
    async (_label, config) => {
      configService.getArticleEmailsNotifications.mockReturnValue(config);

      await notifier.notify([stranger]);

      expect(emailService.sendEmail).not.toHaveBeenCalled();
      expect(Logger.prototype.warn).toHaveBeenCalledWith(
        'Rejected the videos of unregistered uploaders (https://www.youtube.com/watch?v=aaa), but no notification email is configured (ARTICLE_FAILURE_NOTIFICATION_EMAIL and ARTICLE_FAILURE_NOTIFICATION_EMAIL_FROM).',
      );
    },
  );

  it('logs and resolves when the email fails to send', async () => {
    emailService.sendEmail.mockRejectedValue(new Error('Mailgun down'));

    await expect(notifier.notify([stranger, mystery])).resolves.toBeUndefined();

    expect(Logger.prototype.error).toHaveBeenCalledWith(
      'Failed to send the unregistered uploader email for videos https://www.youtube.com/watch?v=aaa, https://www.youtube.com/watch?v=bbb:',
      'Mailgun down',
    );
  });

  it('logs a non-Error send failure by its string form', async () => {
    emailService.sendEmail.mockRejectedValue('timeout');

    await notifier.notify([stranger]);

    expect(Logger.prototype.error).toHaveBeenCalledWith(
      'Failed to send the unregistered uploader email for videos https://www.youtube.com/watch?v=aaa:',
      'timeout',
    );
  });
});
