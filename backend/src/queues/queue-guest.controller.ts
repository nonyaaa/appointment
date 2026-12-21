import { Controller, Get, Headers, Param, UseGuards } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiSecurity } from '@nestjs/swagger';
import { Public } from '../common/decorators/public.decorator.js';
import { RateLimit, RateLimitGuard } from '../common/guards/rate-limit.guard.js';
import { QueuesService } from './queues.service.js';

@ApiTags('Queue tickets (guest)')
@Controller('queue-tickets')
export class QueueGuestController {
  constructor(private readonly queues: QueuesService) {}

  @Public()
  @UseGuards(RateLimitGuard)
  @RateLimit({ limit: 30, windowMs: 60_000 })
  @Get('guest/:reference')
  @ApiSecurity('queue-management-token')
  @ApiOperation({ summary: 'Retrieve a queue ticket with a management token.' })
  getGuest(
    @Param('reference') reference: string,
    @Headers('x-management-token') token: string | undefined,
  ) {
    return this.queues.getForGuest(reference, token);
  }
}
