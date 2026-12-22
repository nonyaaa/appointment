import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiTags, ApiParam, ApiOperation } from '@nestjs/swagger';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { CurrentMembership } from '../common/decorators/current-membership.decorator.js';
import { BusinessRoles } from '../common/decorators/business-roles.decorator.js';
import { BusinessMemberGuard } from '../common/guards/business-member.guard.js';
import { BusinessRolesGuard } from '../common/guards/business-roles.guard.js';
import { extractRequestMeta, type AuthenticatedUser, type BusinessMembershipContext, type RequestWithContext } from '../common/http/request-context.js';
import { BusinessRole } from '../generated/prisma/enums.js';
import { QueuesService } from './queues.service.js';
import { CreateQueueTicketDto, ListQueueTicketsQueryDto, UpdateQueueTicketStatusDto } from './dto/queue.dto.js';

@ApiTags('Queues')
@Controller('businesses/:businessId/queue')
@UseGuards(BusinessMemberGuard, BusinessRolesGuard)
export class QueuesController {
  constructor(private readonly queues: QueuesService) {}

  @Get('tickets')
  @ApiOperation({ summary: 'List queue tickets for a business.' })
  list(
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Query() query: ListQueueTicketsQueryDto,
  ) {
    return this.queues.list(businessId, query);
  }

  @Get('tickets/:id')
  @ApiOperation({ summary: 'Get a queue ticket.' })
  getOne(
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.queues.getOne(businessId, id);
  }

  @Get('tickets/:id/history')
  @ApiOperation({ summary: 'Get the lifecycle history of a queue ticket.' })
  history(
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.queues.history(businessId, id);
  }

  @Post('tickets')
  @BusinessRoles(BusinessRole.OWNER, BusinessRole.MANAGER, BusinessRole.RECEPTIONIST)
  @ApiOperation({ summary: 'Create a walk-in queue ticket.' })
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Body() dto: CreateQueueTicketDto,
    @Req() request: RequestWithContext,
  ) {
    return this.queues.create(user.id, businessId, dto, extractRequestMeta(request));
  }

  @Get('overview')
  @ApiOperation({ summary: 'Queue overview for a branch.' })
  overview(
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Query('branchId', ParseUUIDPipe) branchId: string,
  ) {
    return this.queues.overview(businessId, branchId);
  }

  @Post('call-next')
  @BusinessRoles(BusinessRole.OWNER, BusinessRole.MANAGER, BusinessRole.RECEPTIONIST)
  @HttpCode(200)
  callNext(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Query('branchId', ParseUUIDPipe) branchId: string,
    @Req() request: RequestWithContext,
  ) {
    return this.queues.callNext(user.id, businessId, branchId, extractRequestMeta(request));
  }

  @Post('tickets/:id/start')
  @BusinessRoles(BusinessRole.OWNER, BusinessRole.MANAGER, BusinessRole.RECEPTIONIST, BusinessRole.EMPLOYEE)
  @HttpCode(200)
  start(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: RequestWithContext,
  ) {
    return this.queues.startServing(user.id, businessId, id, extractRequestMeta(request));
  }

  @Post('tickets/:id/complete')
  @BusinessRoles(BusinessRole.OWNER, BusinessRole.MANAGER, BusinessRole.RECEPTIONIST, BusinessRole.EMPLOYEE)
  @HttpCode(200)
  complete(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: RequestWithContext,
  ) {
    return this.queues.complete(user.id, businessId, id, extractRequestMeta(request));
  }

  @Post('tickets/:id/skip')
  @BusinessRoles(BusinessRole.OWNER, BusinessRole.MANAGER, BusinessRole.RECEPTIONIST)
  @HttpCode(200)
  skip(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: RequestWithContext,
  ) {
    return this.queues.skip(user.id, businessId, id, extractRequestMeta(request));
  }

  @Post('tickets/:id/reopen')
  @BusinessRoles(BusinessRole.OWNER, BusinessRole.MANAGER, BusinessRole.RECEPTIONIST)
  @HttpCode(200)
  reopen(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: RequestWithContext,
  ) {
    return this.queues.reopen(user.id, businessId, id, extractRequestMeta(request));
  }

  @Post('tickets/:id/cancel')
  @BusinessRoles(BusinessRole.OWNER, BusinessRole.MANAGER, BusinessRole.RECEPTIONIST)
  @HttpCode(200)
  cancel(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateQueueTicketStatusDto,
    @Req() request: RequestWithContext,
  ) {
    return this.queues.cancel(user.id, businessId, id, dto.reason ?? null, extractRequestMeta(request));
  }
}
