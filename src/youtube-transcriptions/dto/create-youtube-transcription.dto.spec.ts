import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateYoutubeTranscriptionDto } from './create-youtube-transcription.dto';

describe('CreateYoutubeTranscriptionDto', () => {
  const makeDto = (urlCount: number) =>
    plainToInstance(CreateYoutubeTranscriptionDto, {
      urls: Array.from(
        { length: urlCount },
        (_, i) => `https://www.youtube.com/watch?v=${i}`,
      ),
      channelId: 'channel-1',
    });

  it('fails validation with an empty urls array', async () => {
    const errors = await validate(makeDto(0));

    expect(errors.some((e) => e.property === 'urls')).toBe(true);
  });

  it('passes validation with exactly 25 urls', async () => {
    const errors = await validate(makeDto(25));

    expect(errors).toHaveLength(0);
  });

  it('fails validation with 26 urls', async () => {
    const errors = await validate(makeDto(26));

    expect(errors.some((e) => e.property === 'urls')).toBe(true);
  });

  it('passes validation without a channelId', async () => {
    const dto = plainToInstance(CreateYoutubeTranscriptionDto, {
      urls: ['https://www.youtube.com/watch?v=a'],
    });

    await expect(validate(dto)).resolves.toHaveLength(0);
  });

  it('fails validation with a non-string channelId', async () => {
    const dto = plainToInstance(CreateYoutubeTranscriptionDto, {
      urls: ['https://www.youtube.com/watch?v=a'],
      channelId: 42,
    });

    const errors = await validate(dto);

    expect(errors.map((e) => e.property)).toEqual(['channelId']);
  });
});
