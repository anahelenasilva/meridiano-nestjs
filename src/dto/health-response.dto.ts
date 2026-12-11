import { ApiProperty } from '@nestjs/swagger';

export class HealthResponseDto {
  @ApiProperty({ example: 'ok' })
  status: string;

  @ApiProperty({ example: '2026-12-11T12:00:00.000Z' })
  timestamp: string;

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'Full SHA of the commit the running build came from, null when the build had no git history to read',
    example: 'e917723c0f3b6c2a8d9e4f1a2b3c4d5e6f708192',
  })
  commit: string | null;
}
