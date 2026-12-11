import { S3Service } from '@libs/s3';
import { Injectable, Logger } from '@nestjs/common';
import { AudioFilesService } from './audio-files.service';

@Injectable()
export class AudioFilesCleanupService {
  private readonly logger = new Logger(AudioFilesCleanupService.name);

  constructor(
    private readonly audioFilesService: AudioFilesService,
    private readonly s3Service: S3Service,
  ) {}

  // S3 DeleteObject is idempotent, so retrying a delete still converges.
  // https://docs.aws.amazon.com/AmazonS3/latest/API/API_DeleteObject.html
  async purgeAudioForSource(
    sourceType: 'article' | 'transcription',
    sourceId: string,
  ): Promise<void> {
    const audioFile = await this.audioFilesService.getAudioFileBySource(
      sourceType,
      sourceId,
    );

    if (!audioFile) {
      return;
    }

    await this.s3Service.deleteObject(audioFile.s3_bucket, audioFile.s3_key);
    await this.audioFilesService.deleteAudioFileBySource(sourceType, sourceId);

    this.logger.log(
      `Purged audio for ${sourceType} ${sourceId} (${audioFile.s3_bucket}/${audioFile.s3_key})`,
    );
  }
}
