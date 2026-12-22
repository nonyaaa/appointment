import { Controller, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags, ApiUnauthorizedResponse } from '@nestjs/swagger';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import type { AuthenticatedUser } from '../common/http/request-context.js';
import { QueuesService } from './queues.service.js';

@ApiTags('Queue tickets (customer)')
@ApiBearerAuth('access-token')
@Controller('queue-tickets')
export class QueueMeController {
  constructor(private readonly queues: QueuesService) {}

  @Get('mine')
  @ApiOperation({
    summary: 'List the signed-in customer queue tickets matched by their email, with live estimates.',
  })
  @ApiOkResponse({ description: "The caller's queue tickets. Never includes other customers' tickets." })
  @ApiUnauthorizedResponse({ description: 'Authentication required.' })
  listMine(@CurrentUser() user: AuthenticatedUser) {
    return this.queues.listForCustomer(user.id);
  }
}
