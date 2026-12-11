import { applyDecorators } from '@nestjs/common';
import { ApiProperty } from '@nestjs/swagger';
import { ArrayMaxSize, IsArray, IsString } from 'class-validator';

const MAX_CATEGORIES_PER_CHANNEL = 20;

export function IsCategoryNamesArray() {
  return applyDecorators(
    IsArray(),
    ArrayMaxSize(MAX_CATEGORIES_PER_CHANNEL, {
      message: `A channel may have at most ${MAX_CATEGORIES_PER_CHANNEL} categories`,
    }),
    IsString({ each: true, message: 'Each category name must be a string' }),
    // The swagger plugin cannot see inside applyDecorators, so ArrayMaxSize
    // alone never reaches openapi.json.
    // (@nestjs/swagger@11.4.5 dist/plugin/visitors/model-class.visitor.js:449)
    ApiProperty({ maxItems: MAX_CATEGORIES_PER_CHANNEL }),
  );
}
