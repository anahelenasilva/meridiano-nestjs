import { EmailService } from '@libs/email';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '../../config/config.service';

export type UnregisteredUploader = {
  videoUrl: string;
  uploaderName: string | undefined;
  uploaderChannelId: string | undefined;
};

@Injectable()
export class UnregisteredUploaderNotifier {
  private readonly logger = new Logger(UnregisteredUploaderNotifier.name);

  constructor(
    private readonly emailService: EmailService,
    private readonly configService: ConfigService,
  ) {}

  async notify(videos: UnregisteredUploader[]): Promise<void> {
    if (videos.length === 0) {
      return;
    }

    const { failureNotificationEmail, failureNotificationEmailFrom } =
      this.configService.getArticleEmailsNotifications();
    const videoUrls = videos.map((video) => video.videoUrl).join(', ');

    if (!failureNotificationEmail || !failureNotificationEmailFrom) {
      this.logger.warn(
        `Rejected the videos of unregistered uploaders (${videoUrls}), but no notification email is configured (ARTICLE_FAILURE_NOTIFICATION_EMAIL and ARTICLE_FAILURE_NOTIFICATION_EMAIL_FROM).`,
      );
      return;
    }

    const lines = videos.map(
      (video) =>
        `- ${video.videoUrl}: uploader ${video.uploaderName ?? 'unknown'} (${video.uploaderChannelId ?? 'no channel id'})`,
    );

    try {
      await this.emailService.sendEmail({
        from: failureNotificationEmailFrom,
        to: failureNotificationEmail,
        subject:
          'YouTube videos rejected: uploader is not a registered channel',
        text: `These videos were not transcribed because their uploader is not a registered YouTube Channel.

${lines.join('\n')}

Add the channel, or fix its channel id, then submit the videos again.`,
      });
    } catch (error) {
      this.logger.error(
        `Failed to send the unregistered uploader email for videos ${videoUrls}:`,
        error instanceof Error ? error.message : String(error),
      );
    }
  }
}
