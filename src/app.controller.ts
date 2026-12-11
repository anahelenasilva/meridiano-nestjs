import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation } from '@nestjs/swagger';
import { Public } from './auth/decorators/public.decorator';
import { BuildInfoService } from './build-info.service';
import { HealthResponseDto } from './dto/health-response.dto';

@Controller()
export class AppController {
  constructor(private readonly buildInfoService: BuildInfoService) {}

  @Public()
  @Get('api/health')
  @ApiOperation({ summary: 'Check API health' })
  @ApiOkResponse({
    description: 'Service is healthy',
    type: HealthResponseDto,
  })
  getHealth(): HealthResponseDto {
    return {
      status: 'ok',
      timestamp: new Date().toISOString(),
      commit: this.buildInfoService.getCommit(),
    };
  }
}
