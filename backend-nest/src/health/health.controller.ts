import { Controller, Get, HttpCode } from '@nestjs/common';
import { ApiOkResponse, ApiServiceUnavailableResponse, ApiTags } from '@nestjs/swagger';
import { Public } from '../common/decorators/public.decorator.js';
import { HealthService, type LivenessResponse, type ReadinessResponse } from './health.service.js';

@ApiTags('Health')
@Public()
@Controller('health')
export class HealthController {
  constructor(private readonly health: HealthService) {}

  @Get('live')
  @HttpCode(200)
  @ApiOkResponse({ description: 'Process is alive.', schema: { example: { status: 'ok' } } })
  live(): LivenessResponse {
    return this.health.getLiveness();
  }

  @Get('ready')
  @HttpCode(200)
  @ApiOkResponse({
    description: 'Service is ready. The database check passed.',
    schema: { example: { status: 'ok', checks: { database: 'up' } } },
  })
  @ApiServiceUnavailableResponse({ description: 'Database is not reachable.' })
  ready(): Promise<ReadinessResponse> {
    return this.health.getReadiness();
  }
}
