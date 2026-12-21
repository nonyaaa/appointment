import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { ApiError } from '../common/errors/api-error.js';

export interface LivenessResponse {
  status: 'ok';
}

export interface ReadinessResponse {
  status: 'ok';
  checks: {
    database: 'up';
  };
}

@Injectable()
export class HealthService {
  private readonly logger = new Logger(HealthService.name);

  constructor(private readonly prisma: PrismaService) {}

  getLiveness(): LivenessResponse {
    return { status: 'ok' };
  }

  async getReadiness(): Promise<ReadinessResponse> {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return { status: 'ok', checks: { database: 'up' } };
    } catch (error) {
      this.logger.error('Readiness check failed: database is not reachable');
      throw new ApiError(503, 'NOT_READY', 'Service is not ready.', { checks: { database: 'down' } });
    }
  }
}
