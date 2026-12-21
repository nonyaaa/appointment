import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
  ApiUnauthorizedResponse,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { BusinessRoles } from '../common/decorators/business-roles.decorator.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { BusinessMemberGuard } from '../common/guards/business-member.guard.js';
import { BusinessRolesGuard } from '../common/guards/business-roles.guard.js';
import {
  extractRequestMeta,
  type AuthenticatedUser,
  type RequestWithContext,
} from '../common/http/request-context.js';
import { BusinessRole } from '../generated/prisma/enums.js';
import { AppointmentsService } from './appointments.service.js';
import {
  CancelAppointmentDto,
  ListBusinessAppointmentsQueryDto,
  RescheduleAppointmentDto,
  UpdateAppointmentStatusDto,
} from './dto/appointment.dto.js';
import {
  AppointmentEnvelopeDto,
  AppointmentHistoryResponseDto,
  AppointmentListResponseDto,
} from './dto/appointment-response.dto.js';

@ApiTags('Appointments')
@ApiBearerAuth('access-token')
@Controller('businesses/:businessId/appointments')
export class BusinessAppointmentsController {
  constructor(private readonly appointments: AppointmentsService) {}

  @Get()
  @UseGuards(BusinessMemberGuard, BusinessRolesGuard)
  @ApiOperation({
    summary: 'List business appointments with pagination and filters. Any business member.',
    description: 'Filter by date range (from/to UTC instants on startsAt), branch, staff, service, and status. Guest management tokens are never returned.',
  })
  @ApiParam({ name: 'businessId', format: 'uuid' })
  @ApiOkResponse({ type: AppointmentListResponseDto })
  @ApiBadRequestResponse({ description: 'Invalid filters or pagination.' })
  @ApiUnauthorizedResponse({ description: 'Authentication required.' })
  @ApiNotFoundResponse({ description: 'Business not found, or caller is not a member.' })
  list(
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Query() query: ListBusinessAppointmentsQueryDto,
  ): Promise<AppointmentListResponseDto> {
    return this.appointments.listForBusiness(businessId, query);
  }

  @Get('stats')
  @UseGuards(BusinessMemberGuard, BusinessRolesGuard)
  @ApiOperation({ summary: 'Get appointment statistics for the business. Any business member.' })
  @ApiParam({ name: 'businessId', format: 'uuid' })
  @ApiOkResponse({ description: 'Appointment statistics.' })
  @ApiUnauthorizedResponse({ description: 'Authentication required.' })
  @ApiNotFoundResponse({ description: 'Business not found, or caller is not a member.' })
  stats(
    @Param('businessId', ParseUUIDPipe) businessId: string,
  ): Promise<any> {
    return this.appointments.getStatsForBusiness(businessId);
  }

  @Get(':appointmentId')
  @UseGuards(BusinessMemberGuard, BusinessRolesGuard)
  @ApiOperation({ summary: 'Get an appointment by ID within the business. Any business member.' })
  @ApiParam({ name: 'businessId', format: 'uuid' })
  @ApiParam({ name: 'appointmentId', format: 'uuid' })
  @ApiOkResponse({ type: AppointmentEnvelopeDto })
  @ApiUnauthorizedResponse({ description: 'Authentication required.' })
  @ApiNotFoundResponse({ description: 'Business not found, caller is not a member, or appointment not in this business.' })
  getOne(
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('appointmentId', ParseUUIDPipe) appointmentId: string,
  ): Promise<AppointmentEnvelopeDto> {
    return this.appointments.getForBusiness(businessId, appointmentId);
  }

  @Get(':appointmentId/history')
  @UseGuards(BusinessMemberGuard, BusinessRolesGuard)
  @ApiOperation({ summary: 'Get appointment status history within the business. Any business member.' })
  @ApiParam({ name: 'businessId', format: 'uuid' })
  @ApiParam({ name: 'appointmentId', format: 'uuid' })
  @ApiOkResponse({ type: AppointmentHistoryResponseDto })
  @ApiUnauthorizedResponse({ description: 'Authentication required.' })
  @ApiNotFoundResponse({ description: 'Business not found, caller is not a member, or appointment not in this business.' })
  history(
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('appointmentId', ParseUUIDPipe) appointmentId: string,
  ): Promise<AppointmentHistoryResponseDto> {
    return this.appointments.historyForBusiness(businessId, appointmentId);
  }

  @Post(':appointmentId/cancel')
  @HttpCode(200)
  @UseGuards(BusinessMemberGuard, BusinessRolesGuard)
  @BusinessRoles(BusinessRole.OWNER, BusinessRole.MANAGER, BusinessRole.RECEPTIONIST)
  @ApiOperation({ summary: 'Cancel a business appointment. OWNER, MANAGER, or RECEPTIONIST.' })
  @ApiParam({ name: 'businessId', format: 'uuid' })
  @ApiParam({ name: 'appointmentId', format: 'uuid' })
  @ApiOkResponse({ type: AppointmentEnvelopeDto })
  @ApiBadRequestResponse({ description: 'Validation failed.' })
  @ApiUnauthorizedResponse({ description: 'Authentication required.' })
  @ApiForbiddenResponse({ description: 'Caller role cannot cancel appointments.' })
  @ApiNotFoundResponse({ description: 'Appointment not found in this business.' })
  @ApiConflictResponse({ description: 'INVALID_STATUS_TRANSITION.' })
  cancel(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('appointmentId', ParseUUIDPipe) appointmentId: string,
    @Body() dto: CancelAppointmentDto,
    @Req() request: RequestWithContext,
  ): Promise<AppointmentEnvelopeDto> {
    return this.appointments.cancelForBusiness(
      businessId,
      user.id,
      appointmentId,
      dto,
      extractRequestMeta(request),
    );
  }

  @Post(':appointmentId/reschedule')
  @HttpCode(200)
  @UseGuards(BusinessMemberGuard, BusinessRolesGuard)
  @BusinessRoles(BusinessRole.OWNER, BusinessRole.MANAGER, BusinessRole.RECEPTIONIST)
  @ApiOperation({
    summary: 'Reschedule a business appointment. OWNER, MANAGER, or RECEPTIONIST.',
    description: 'Business members are not restricted by the customer reschedule cutoff. Conflicts and exclusive resources are rechecked transactionally.',
  })
  @ApiParam({ name: 'businessId', format: 'uuid' })
  @ApiParam({ name: 'appointmentId', format: 'uuid' })
  @ApiOkResponse({ type: AppointmentEnvelopeDto })
  @ApiBadRequestResponse({ description: 'Validation failed.' })
  @ApiUnauthorizedResponse({ description: 'Authentication required.' })
  @ApiForbiddenResponse({ description: 'Caller role cannot reschedule appointments.' })
  @ApiNotFoundResponse({ description: 'Appointment not found in this business.' })
  @ApiConflictResponse({ description: 'SLOT_UNAVAILABLE or INVALID_STATUS_TRANSITION.' })
  @ApiUnprocessableEntityResponse({ description: 'Inactive configuration or timing rule.' })
  reschedule(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('appointmentId', ParseUUIDPipe) appointmentId: string,
    @Body() dto: RescheduleAppointmentDto,
    @Req() request: RequestWithContext,
  ): Promise<AppointmentEnvelopeDto> {
    return this.appointments.rescheduleForBusiness(
      businessId,
      user.id,
      appointmentId,
      dto,
      extractRequestMeta(request),
    );
  }

  @Patch(':appointmentId/status')
  @ApiOperation({
    summary: 'Change appointment status. OWNER/MANAGER may set CANCELLED, COMPLETED, or NO_SHOW; assigned linked staff may COMPLETE or mark NO_SHOW on their own appointments.',
    description:
      'New appointments are auto-confirmed. Only CONFIRMED appointments can transition. Terminal statuses reject further changes and release resource allocations.',
  })
  @ApiParam({ name: 'businessId', format: 'uuid' })
  @ApiParam({ name: 'appointmentId', format: 'uuid' })
  @ApiOkResponse({ type: AppointmentEnvelopeDto })
  @ApiBadRequestResponse({ description: 'Validation failed.' })
  @ApiUnauthorizedResponse({ description: 'Authentication required.' })
  @ApiForbiddenResponse({ description: 'Caller is not allowed to set this status.' })
  @ApiNotFoundResponse({ description: 'Business not found or caller not associated, or appointment not in this business.' })
  @ApiConflictResponse({ description: 'INVALID_STATUS_TRANSITION.' })
  updateStatus(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('appointmentId', ParseUUIDPipe) appointmentId: string,
    @Body() dto: UpdateAppointmentStatusDto,
    @Req() request: RequestWithContext,
  ): Promise<AppointmentEnvelopeDto> {
    return this.appointments.updateStatusForBusiness(
      businessId,
      user.id,
      appointmentId,
      dto,
      extractRequestMeta(request),
    );
  }
}
