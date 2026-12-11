import { BadRequestException } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsInt, IsString } from 'class-validator';
import { createValidationPipe } from './validation-pipe';

class SampleDto {
  @IsString()
  name: string;

  @Type(() => Number)
  @IsInt()
  count: number;
}

const validate = (body: unknown) =>
  createValidationPipe().transform(body, {
    type: 'body',
    metatype: SampleDto,
  });

describe('createValidationPipe', () => {
  it('turns a valid body into an instance of its DTO', async () => {
    const result: unknown = await validate({ name: 'News', count: '3' });

    expect(result).toBeInstanceOf(SampleDto);
    expect(result).toStrictEqual(
      Object.assign(new SampleDto(), { name: 'News', count: 3 }),
    );
  });

  it('rejects a property the DTO does not declare', async () => {
    const error: unknown = await validate({
      name: 'News',
      count: 3,
      extra: 1,
    }).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(BadRequestException);
    expect((error as BadRequestException).getResponse()).toStrictEqual({
      statusCode: 400,
      message: ['property extra should not exist'],
      error: 'Bad Request',
    });
  });
});
