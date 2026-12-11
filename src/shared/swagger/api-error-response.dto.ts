import { ApiProperty } from '@nestjs/swagger';

export class ValidationErrorResponseDto {
  @ApiProperty({ type: Number, example: 400 })
  statusCode: 400;

  @ApiProperty({ type: [String], example: ['source_id must be a valid UUID'] })
  message: string[];

  @ApiProperty({ type: String, example: 'Bad Request' })
  error: string;
}

export class UnauthorizedResponseDto {
  @ApiProperty({ type: Number, example: 401 })
  statusCode: 401;

  @ApiProperty({ type: String, example: 'Unauthorized' })
  message: string;
}
