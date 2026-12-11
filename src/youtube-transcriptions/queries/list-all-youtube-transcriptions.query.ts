import { Injectable } from '@nestjs/common';
import { CategoryResponseDto } from '../../categories/category';
import { attachNotes, WithNote } from '../../notes/attach-notes';
import { NotesReadService } from '../../notes/notes-read.service';
import { ChannelCategoriesService } from '../../youtube-channels/channel-categories.service';
import { DBYoutubeTranscription } from '../entities/youtube-transcription.entity';
import { YoutubeTranscriptionsService } from '../services/youtube-transcriptions.service';

export interface YoutubeTranscriptionListItem
  extends Omit<
    DBYoutubeTranscription,
    'transcriptionText' | 'transcriptionSummary'
  > {
  has_audio: boolean;
}

export type ListAllYoutubeTranscriptionsResponse = {
  transcriptions: WithNote<YoutubeTranscriptionListItem>[];
  available_channels: {
    id: string;
    name: string;
    categories: CategoryResponseDto[];
  }[];
};

@Injectable()
export class ListAllYoutubeTranscriptionsQuery {
  constructor(
    private readonly service: YoutubeTranscriptionsService,
    private readonly notesReadService: NotesReadService,
    private readonly channelCategoriesService: ChannelCategoriesService,
  ) {}

  async execute(
    userId: string,
  ): Promise<ListAllYoutubeTranscriptionsResponse | null> {
    const transcriptions = await this.service.getAllTranscriptions();
    const availableChannels = await this.service.getDistinctChannels();
    const categoriesByChannel =
      await this.channelCategoriesService.getCategoriesForChannels(
        availableChannels.map((channel) => channel.id),
      );

    const listItems: YoutubeTranscriptionListItem[] = transcriptions.map(
      ({ transcriptionText: _text, transcriptionSummary: _summary, ...rest }) =>
        rest,
    );

    const notesBySourceId =
      await this.notesReadService.getActiveNotesBySourceIds(
        userId,
        'transcription',
        transcriptions.map((transcription) => transcription.id),
      );

    return {
      transcriptions: attachNotes(
        listItems,
        (transcription) => transcription.id,
        notesBySourceId,
      ),
      available_channels: availableChannels.map((channel) => ({
        ...channel,
        categories: (categoriesByChannel.get(channel.id) ?? []).map(
          (category) => new CategoryResponseDto(category),
        ),
      })),
    };
  }
}
