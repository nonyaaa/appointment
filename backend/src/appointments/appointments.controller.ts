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
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiHeader,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { RateLimit, RateLimitGuard } from '../common/guards/rate-limit.guard.js';
import {
  extractRequestMeta,
  type AuthenticatedUser,
  type RequestWithContext,
} from '../common/http/request-context.js';
import { AppointmentsService } from './appointments.service.js';
import {
  CancelAppointmentDto,
  CreateAppointmentDto,
  ListMyAppointmentsQueryDto,
  RescheduleAppointmentDto,
} from './dto/appointment.dto.js';
import {
  AppointmentEnvelopeDto,
  AppointmentHistoryResponseDto,
  AppointmentListResponseDto,
} from './dto/appointment-response.dto.js';

@ApiTags('Appointments')
@Controller('appointments')
export class AppointmentsController {
  constructor(private readonly appointments: AppointmentsService) {}

  @UseGuards(RateLimitGuard)
  @RateLimit({ limit: 30, windowMs: 60_000 })
  @Post()
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Create an appointment for the authenticated customer.',
    description:
      'Sign-in is required to book. The backend is the source of truth: it recalculates availability, locks the staff and exclusive-resource rows, ' +
      'rechecks conflicts inside a transaction, and enforces database exclusion constraints. ' +
      'Send Idempotency-Key to make retries safe.',
  })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: false,
    description: 'Retry-safe key. Repeating the same key and body replays the original response for 24 hours without a new booking or email.',
  })
  @ApiCreatedResponse({ type: AppointmentEnvelopeDto })
  @ApiBadRequestResponse({ description: 'Validation failed or invalid Idempotency-Key.' })
  @ApiUnauthorizedResponse({ description: 'Authentication required. Sign in or register to book an appointment.' })
  @ApiConflictResponse({ description: 'SLOT_UNAVAILABLE: staff or exclusive resource conflict, or concurrent booking.' })
  @ApiUnprocessableEntityResponse({ description: 'Inactive branch/service/staff, timing window rule, or reused Idempotency-Key with a different body.' })
  @ApiTooManyRequestsResponse({ description: 'Rate limit exceeded.' })
  async create(
    @CurrentUser() user: AuthenticatedUser,
    @Req() request: RequestWithContext,
    @Body() dto: CreateAppointmentDto,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AppointmentEnvelopeDto> {
    const result = await this.appointments.create(
      user,
      dto,
      idempotencyKey,
      extractRequestMeta(request),
    );
    if (result.replayed) {
      response.setHeader('Idempotency-Replayed', 'true');
    }
    response.status(result.statusCode);
    return result.body;
  }

  @Get('reference/:bookingReference')
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Retrieve an appointment by booking reference.',
    description: 'Allowed for the booking customer or a member of the appointment business. Others receive a generic 404.',
  })
  @ApiParam({ name: 'bookingReference', example: 'APT-7K3M-9QX2' })
  @ApiOkResponse({ type: AppointmentEnvelopeDto })
  @ApiUnauthorizedResponse({ description: 'Authentication required.' })
  @ApiNotFoundResponse({ description: 'Appointment not found, or caller is not authorized.' })
  getByReference(
    @CurrentUser() user: AuthenticatedUser,
    @Param('bookingReference') bookingReference: string,
  ): Promise<AppointmentEnvelopeDto> {
    return this.appointments.getByReference(user.id, bookingReference);
  }

  @Get('me')
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: "List the authenticated customer's appointments with pagination and optional status filter." })
  @ApiOkResponse({ type: AppointmentListResponseDto })
  @ApiBadRequestResponse({ description: 'Validation failed.' })
  @ApiUnauthorizedResponse({ description: 'Authentication required.' })
  listMine(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ListMyAppointmentsQueryDto,
  ): Promise<AppointmentListResponseDto> {
    return this.appointments.listForCustomer(user.id, query);
  }

  @Get('me/:appointmentId')
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: "Get one of the authenticated customer's own appointments." })
  @ApiParam({ name: 'appointmentId', format: 'uuid' })
  @ApiOkResponse({ type: AppointmentEnvelopeDto })
  @ApiUnauthorizedResponse({ description: 'Authentication required.' })
  @ApiNotFoundResponse({ description: 'Appointment not found or belongs to another customer.' })
  getMine(
    @CurrentUser() user: AuthenticatedUser,
    @Param('appointmentId', ParseUUIDPipe) appointmentId: string,
  ): Promise<AppointmentEnvelopeDto> {
    return this.appointments.getForCustomer(user.id, appointmentId);
  }

  @Post('me/:appointmentId/cancel')
  @HttpCode(200)
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: "Cancel the authenticated customer's own appointment within the cancellation policy." })
  @ApiParam({ name: 'appointmentId', format: 'uuid' })
  @ApiOkResponse({ type: AppointmentEnvelopeDto })
  @ApiBadRequestResponse({ description: 'Validation failed.' })
  @ApiUnauthorizedResponse({ description: 'Authentication required.' })
  @ApiNotFoundResponse({ description: 'Appointment not found or belongs to another customer.' })
  @ApiConflictResponse({ description: 'INVALID_STATUS_TRANSITION.' })
  @ApiUnprocessableEntityResponse({ description: 'CANCELLATION_NOT_ALLOWED inside the cancellation cutoff.' })
  cancelMine(
    @CurrentUser() user: AuthenticatedUser,
    @Param('appointmentId', ParseUUIDPipe) appointmentId: string,
    @Body() dto: CancelAppointmentDto,
    @Req() request: RequestWithContext,
  ): Promise<AppointmentEnvelopeDto> {
    return this.appointments.cancelForCustomer(user.id, appointmentId, dto, extractRequestMeta(request));
  }

  @Post('me/:appointmentId/reschedule')
  @HttpCode(200)
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: "Reschedule the authenticated customer's own appointment." })
  @ApiParam({ name: 'appointmentId', format: 'uuid' })
  @ApiOkResponse({ type: AppointmentEnvelopeDto })
  @ApiBadRequestResponse({ description: 'Validation failed.' })
  @ApiUnauthorizedResponse({ description: 'Authentication required.' })
  @ApiNotFoundResponse({ description: 'Appointment not found or belongs to another customer.' })
  @ApiConflictResponse({ description: 'SLOT_UNAVAILABLE or INVALID_STATUS_TRANSITION.' })
  @ApiUnprocessableEntityResponse({ description: 'Inactive configuration, timing rule, or RESCHEDULE_NOT_ALLOWED.' })
  rescheduleMine(
    @CurrentUser() user: AuthenticatedUser,
    @Param('appointmentId', ParseUUIDPipe) appointmentId: string,
    @Body() dto: RescheduleAppointmentDto,
    @Req() request: RequestWithContext,
  ): Promise<AppointmentEnvelopeDto> {
    return this.appointments.rescheduleForCustomer(user.id, appointmentId, dto, extractRequestMeta(request));
  }

  @Get('me/:appointmentId/history')
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: "Get the status history of the authenticated customer's own appointment." })
  @ApiParam({ name: 'appointmentId', format: 'uuid' })
  @ApiOkResponse({ type: AppointmentHistoryResponseDto })
  @ApiUnauthorizedResponse({ description: 'Authentication required.' })
  @ApiNotFoundResponse({ description: 'Appointment not found or belongs to another customer.' })
  historyMine(
    @CurrentUser() user: AuthenticatedUser,
    @Param('appointmentId', ParseUUIDPipe) appointmentId: string,
  ): Promise<AppointmentHistoryResponseDto> {
    return this.appointments.historyForCustomer(user.id, appointmentId);
  }
}
