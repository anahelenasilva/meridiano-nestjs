import { IsString, MaxLength } from 'class-validator';

export class UpdateBriefTitleDto {
  @IsString()
  @MaxLength(200)
  customTitle: string;
}
