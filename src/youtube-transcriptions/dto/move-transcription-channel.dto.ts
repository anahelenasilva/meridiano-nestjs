import { IsUUID } from 'class-validator';

export class MoveTranscriptionChannelDto {
  @IsUUID()
  channelId: string;
}
