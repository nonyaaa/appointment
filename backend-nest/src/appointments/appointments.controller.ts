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
  ApiSecurity,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { Public } from '../common/decorators/public.decorator.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { OptionalJwtAuthGuard } from '../common/guards/optional-jwt-auth.guard.js';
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
  GuestAppointmentEnvelopeDto,
} from './dto/appointment-response.dto.js';

@ApiTags('Appointments')
@Controller('appointments')
export class AppointmentsController {
  constructor(private readonly appointments: AppointmentsService) {}

  @Public()
  @UseGuards(OptionalJwtAuthGuard, RateLimitGuard)
  @RateLimit({ limit: 30, windowMs: 60_000 })
  @Post()
  @ApiOperation({
    summary: 'Create an appointment as an authenticated customer or a guest.',
    description:
      'The backend is the source of truth: it recalculates availability, locks the staff and exclusive-resource rows, ' +
      'rechecks conflicts inside a transaction, and enforces database exclusion constraints. ' +
      'Guest bookings require guestName and guestEmail and return a plaintext managementToken exactly once. ' +
      'Send Idempotency-Key to make retries safe.',
  })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: false,
    description: 'Retry-safe key. Repeating the same key and body replays the original response for 24 hours without a new booking or email.',
  })
  @ApiCreatedResponse({ type: GuestAppointmentEnvelopeDto, description: 'Authenticated bookings omit managementToken.' })
  @ApiBadRequestResponse({ description: 'Validation failed, missing guest fields, or invalid Idempotency-Key.' })
  @ApiUnauthorizedResponse({ description: 'A present Authorization header is invalid.' })
  @ApiConflictResponse({ description: 'SLOT_UNAVAILABLE: staff or exclusive resource conflict, or concurrent booking.' })
  @ApiUnprocessableEntityResponse({ description: 'Inactive branch/service/staff, timing window rule, or reused Idempotency-Key with a different body.' })
  @ApiTooManyRequestsResponse({ description: 'Rate limit exceeded.' })
  async create(
    @Req() request: RequestWithContext,
    @Body() dto: CreateAppointmentDto,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ): Promise<GuestAppointmentEnvelopeDto> {
    const result = await this.appointments.create(
      request.user ?? null,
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

  @Public()
  @UseGuards(RateLimitGuard)
  @RateLimit({ limit: 30, windowMs: 60_000 })
  @Get('guest/:bookingReference')
  @ApiTags('Guest appointments')
  @ApiSecurity('guest-management-token')
  @ApiOperation({
    summary: 'Retrieve a guest appointment with its management token.',
    description: 'Requires the X-Management-Token header returned at booking creation. The booking reference alone is not enough. Failed lookups return a generic 404.',
  })
  @ApiHeader({ name: 'X-Management-Token', required: true, description: 'Plaintext guest management token from the creation response.' })
  @ApiParam({ name: 'bookingReference', example: 'APT-7K3M-9QX2' })
  @ApiOkResponse({ type: AppointmentEnvelopeDto })
  @ApiNotFoundResponse({ description: 'Appointment not found, token invalid, or token expired.' })
  @ApiTooManyRequestsResponse({ description: 'Rate limit exceeded.' })
  getGuest(
    @Param('bookingReference') bookingReference: string,
    @Headers('x-management-token') token: string | undefined,
  ): Promise<AppointmentEnvelopeDto> {
    return this.appointments.getForGuest(bookingReference, token);
  }

  @Public()
  @UseGuards(RateLimitGuard)
  @RateLimit({ limit: 10, windowMs: 60_000 })
  @Post('guest/:bookingReference/cancel')
  @HttpCode(200)
  @ApiTags('Guest appointments')
  @ApiSecurity('guest-management-token')
  @ApiOperation({
    summary: 'Cancel a guest appointment with its management token.',
    description: 'Allowed while the appointment is CONFIRMED and inside the business cancellation policy.',
  })
  @ApiHeader({ name: 'X-Management-Token', required: true })
  @ApiParam({ name: 'bookingReference', example: 'APT-7K3M-9QX2' })
  @ApiOkResponse({ type: AppointmentEnvelopeDto })
  @ApiBadRequestResponse({ description: 'Validation failed.' })
  @ApiNotFoundResponse({ description: 'Appointment not found, token invalid, or token expired.' })
  @ApiConflictResponse({ description: 'INVALID_STATUS_TRANSITION.' })
  @ApiUnprocessableEntityResponse({ description: 'CANCELLATION_NOT_ALLOWED inside the cancellation cutoff.' })
  @ApiTooManyRequestsResponse({ description: 'Rate limit exceeded.' })
  cancelGuest(
    @Param('bookingReference') bookingReference: string,
    @Headers('x-management-token') token: string | undefined,
    @Body() dto: CancelAppointmentDto,
    @Req() request: RequestWithContext,
  ): Promise<AppointmentEnvelopeDto> {
    return this.appointments.cancelForGuest(bookingReference, token, dto, extractRequestMeta(request));
  }

  @Public()
  @UseGuards(RateLimitGuard)
  @RateLimit({ limit: 10, windowMs: 60_000 })
  @Post('guest/:bookingReference/reschedule')
  @HttpCode(200)
  @ApiTags('Guest appointments')
  @ApiSecurity('guest-management-token')
  @ApiOperation({
    summary: 'Reschedule a guest appointment with its management token.',
    description: 'Validates the new slot, rechecks conflicts and exclusive resources (excluding itself), and rolls back fully on failure.',
  })
  @ApiHeader({ name: 'X-Management-Token', required: true })
  @ApiParam({ name: 'bookingReference', example: 'APT-7K3M-9QX2' })
  @ApiOkResponse({ type: AppointmentEnvelopeDto })
  @ApiBadRequestResponse({ description: 'Validation failed.' })
  @ApiNotFoundResponse({ description: 'Appointment not found, token invalid, or token expired.' })
  @ApiConflictResponse({ description: 'SLOT_UNAVAILABLE or INVALID_STATUS_TRANSITION.' })
  @ApiUnprocessableEntityResponse({ description: 'Inactive configuration, timing rule, or RESCHEDULE_NOT_ALLOWED.' })
  @ApiTooManyRequestsResponse({ description: 'Rate limit exceeded.' })
  rescheduleGuest(
    @Param('bookingReference') bookingReference: string,
    @Headers('x-management-token') token: string | undefined,
    @Body() dto: RescheduleAppointmentDto,
    @Req() request: RequestWithContext,
  ): Promise<AppointmentEnvelopeDto> {
    return this.appointments.rescheduleForGuest(bookingReference, token, dto, extractRequestMeta(request));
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
