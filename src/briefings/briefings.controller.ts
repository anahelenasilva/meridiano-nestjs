import { QueueService } from '@libs/queue';
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
} from '@nestjs/swagger';
import {
  ApiAuthErrorResponse,
  ApiValidationErrorResponse,
} from '../shared/swagger/api-error-response.decorators';
import type { FeedProfile } from '../shared/types/feed';
import { BriefingsService } from './briefings.service';
import { UpdateBriefTitleDto } from './dto/update-brief-title.dto';
import { ListBriefingsQuery } from './queries/list-briefings.query';
import { GenerateBriefInputDto } from './usecases/dto/generate-brief.dto';
import { GenerateCustomBriefInputDto } from './usecases/dto/generate-custom-brief.dto';
import { GenerateBriefUseCase } from './usecases/generate-brief.usecase';
import { GenerateCustomBriefUseCase } from './usecases/generate-custom-brief.usecase';

@Controller('api/briefings')
@ApiAuthErrorResponse()
export class BriefingsController {
  constructor(
    private readonly briefingsService: BriefingsService,
    private readonly listBriefingsQuery: ListBriefingsQuery,
    private readonly generateBriefUseCase: GenerateBriefUseCase,
    private readonly generateCustomBriefUseCase: GenerateCustomBriefUseCase,
    private readonly queueService: QueueService,
  ) {}

  private static readonly MAX_LIMIT = 100;

  @Get()
  @ApiOperation({
    summary: 'List briefings, optionally filtered by feed profile',
  })
  @ApiOkResponse({ description: 'List of briefings' })
  @ApiValidationErrorResponse()
  async listBriefings(
    @Query('feedProfile') feedProfile?: FeedProfile,
    @Query('limit') limit?: string,
  ) {
    const parsed = limit !== undefined ? parseInt(limit, 10) : undefined;
    const parsedLimit =
      parsed !== undefined && !isNaN(parsed)
        ? Math.min(parsed, BriefingsController.MAX_LIMIT)
        : undefined;

    // TypeORM passes any non-null take through, so a limit under 1 would reach
    // Postgres as `LIMIT 0`/`LIMIT -5` (issue #331).
    // (typeorm@0.3.31 query-builder/SelectQueryBuilder.js:1368)
    if (parsedLimit !== undefined && parsedLimit < 1) {
      throw new BadRequestException('limit must be an integer of 1 or more');
    }

    return this.listBriefingsQuery.execute(feedProfile, parsedLimit);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a briefing by id' })
  @ApiOkResponse({ description: 'Briefing retrieved' })
  @ApiNotFoundResponse({ description: 'Briefing not found' })
  async getBriefing(@Param('id', ParseUUIDPipe) id: string) {
    const briefing = await this.briefingsService.getBriefById(id);
    if (!briefing) {
      throw new NotFoundException('Briefing not found');
    }
    return briefing;
  }

  @Post('generate')
  @ApiOperation({ summary: 'Generate a briefing for a feed profile' })
  @ApiCreatedResponse({ description: 'Generated briefing' })
  @ApiValidationErrorResponse()
  async generateBriefing(@Body() input: GenerateBriefInputDto) {
    return this.generateBriefUseCase.execute(input);
  }

  @Post('custom')
  @ApiOperation({
    summary: 'Generate a custom briefing from a specific set of articles',
  })
  @ApiCreatedResponse({ description: 'Generated custom briefing' })
  @ApiValidationErrorResponse()
  async generateCustomBriefing(@Body() input: GenerateCustomBriefInputDto) {
    return this.generateCustomBriefUseCase.execute(input);
  }

  @Get('jobs/:jobId')
  @ApiOperation({
    summary: 'Get the status of a custom briefing generation job',
  })
  @ApiOkResponse({ description: 'Job status retrieved' })
  async getCustomBriefingJobStatus(@Param('jobId') jobId: string) {
    return this.queueService.getCustomBriefingJobStatus(jobId);
  }

  @Patch(':id/title')
  @ApiOperation({ summary: 'Update the custom title of a briefing' })
  @ApiOkResponse({ description: 'Brief title updated' })
  @ApiValidationErrorResponse()
  async updateBriefTitle(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateBriefTitleDto,
  ) {
    await this.briefingsService.updateBriefTitle(id, body.customTitle);
    return { success: true };
  }
}
