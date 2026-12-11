import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import {
  CHAT_MODEL_IDS,
  type ValidChatModel,
} from '../../config/config.entity';
import {
  NOTE_SOURCE_TYPES,
  type NoteSourceType,
} from '../../notes/note.entity';

export const MAX_ASK_QUESTION_LENGTH = 2000;
export const MAX_ASK_ANSWER_LENGTH = 20000;

const NOT_BLANK = /\S/;

export class AskTurnDto {
  @IsString({ message: 'history question must be a string' })
  @MaxLength(MAX_ASK_QUESTION_LENGTH, {
    message: `history question must not exceed ${MAX_ASK_QUESTION_LENGTH} characters`,
  })
  question: string;

  @IsString({ message: 'history answer must be a string' })
  @MaxLength(MAX_ASK_ANSWER_LENGTH, {
    message: `history answer must not exceed ${MAX_ASK_ANSWER_LENGTH} characters`,
  })
  answer: string;
}

export class AskRequestDto {
  @IsIn(NOTE_SOURCE_TYPES, {
    message: `source_type must be one of: ${NOTE_SOURCE_TYPES.join(', ')}`,
  })
  source_type: NoteSourceType;

  @IsUUID('4', { message: 'source_id must be a valid UUID' })
  source_id: string;

  @IsString({ message: 'question must be a string' })
  @Matches(NOT_BLANK, { message: 'question must not be empty' })
  @MaxLength(MAX_ASK_QUESTION_LENGTH, {
    message: `question must not exceed ${MAX_ASK_QUESTION_LENGTH} characters`,
  })
  question: string;

  @IsOptional()
  @IsArray({ message: 'history must be an array' })
  // A literal, not a constant: the swagger plugin only copies a literal into maxItems.
  // (@nestjs/swagger@11.4.5 dist/plugin/visitors/model-class.visitor.js:488)
  @ArrayMaxSize(20, {
    message: 'history must not exceed 20 turns',
  })
  @ValidateNested({ each: true })
  @Type(() => AskTurnDto)
  history?: AskTurnDto[];

  @IsOptional()
  @IsIn(CHAT_MODEL_IDS, {
    message: `model must be one of: ${CHAT_MODEL_IDS.join(', ')}`,
  })
  model?: ValidChatModel;
}

export class AskResponseDto {
  answer: string;
  model: ValidChatModel;
  truncated: boolean;
}

export class AskModelDto {
  id: ValidChatModel;
  label: string;
  model_name: string;
  is_default: boolean;
}
