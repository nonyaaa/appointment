import {
  Body,
  Controller,
  Delete,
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
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { BusinessRoles } from '../common/decorators/business-roles.decorator.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { BusinessMemberGuard } from '../common/guards/business-member.guard.js';
import { BusinessRolesGuard } from '../common/guards/business-roles.guard.js';
import { extractRequestMeta, type AuthenticatedUser, type RequestWithContext } from '../common/http/request-context.js';
import { BusinessRole } from '../generated/prisma/enums.js';
import { StaffSchedulesService } from './staff-schedules.service.js';
import {
  CreateBreakDto,
  CreateTimeOffDto,
  CreateWorkingHourDto,
  StaffScheduleQueryDto,
  UpdateBreakDto,
  UpdateTimeOffDto,
  UpdateWorkingHourDto,
} from './dto/staff.dto.js';
import {
  StaffBreakEnvelopeDto,
  StaffBreakListResponseDto,
  StaffTimeOffEnvelopeDto,
  StaffTimeOffListResponseDto,
  StaffWorkingHourEnvelopeDto,
  StaffWorkingHourListResponseDto,
} from './dto/staff-response.dto.js';

@ApiTags('Staff schedules')
@ApiBearerAuth('access-token')
@Controller('businesses/:businessId/staff/:staffId')
@UseGuards(BusinessMemberGuard, BusinessRolesGuard)
export class StaffSchedulesController {
  constructor(private readonly schedules: StaffSchedulesService) {}

  // -------------------------------------------------------------- working hours

  @Get('working-hours')
  @ApiOperation({
    summary: 'List weekly working hours for a staff member. Any business member.',
    description: 'Times are local wall-clock times in the branch time zone. ISO weekday: 1 = Monday, 7 = Sunday.',
  })
  @ApiParam({ name: 'businessId', format: 'uuid' })
  @ApiParam({ name: 'staffId', format: 'uuid' })
  @ApiOkResponse({ type: StaffWorkingHourListResponseDto })
  @ApiNotFoundResponse({ description: 'Staff member not found.' })
  listWorkingHours(
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('staffId', ParseUUIDPipe) staffId: string,
    @Query() query: StaffScheduleQueryDto,
  ): Promise<StaffWorkingHourListResponseDto> {
    return this.schedules.listWorkingHours(businessId, staffId, query.branchId);
  }

  @Post('working-hours')
  @BusinessRoles(BusinessRole.OWNER, BusinessRole.MANAGER)
  @ApiOperation({
    summary: 'Add a weekly working interval for a staff member at a branch. OWNER or MANAGER.',
    description:
      'Multiple intervals per day are allowed. Staff must be assigned to the branch. ' +
      'Intervals for the same staff member, branch, and day must not overlap.',
  })
  @ApiParam({ name: 'businessId', format: 'uuid' })
  @ApiParam({ name: 'staffId', format: 'uuid' })
  @ApiCreatedResponse({ type: StaffWorkingHourEnvelopeDto })
  @ApiBadRequestResponse({ description: 'Validation failed, or end time is not after start time.' })
  @ApiConflictResponse({ description: 'Interval overlaps existing working hours.' })
  @ApiUnprocessableEntityResponse({ description: 'Staff member is not assigned to the branch.' })
  createWorkingHour(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('staffId', ParseUUIDPipe) staffId: string,
    @Body() dto: CreateWorkingHourDto,
    @Req() request: RequestWithContext,
  ): Promise<StaffWorkingHourEnvelopeDto> {
    return this.schedules.createWorkingHour(user.id, businessId, staffId, dto, extractRequestMeta(request));
  }

  @Patch('working-hours/:entryId')
  @BusinessRoles(BusinessRole.OWNER, BusinessRole.MANAGER)
  @ApiOperation({ summary: 'Update a working-hours interval. OWNER or MANAGER.' })
  @ApiParam({ name: 'businessId', format: 'uuid' })
  @ApiParam({ name: 'staffId', format: 'uuid' })
  @ApiParam({ name: 'entryId', format: 'uuid' })
  @ApiOkResponse({ type: StaffWorkingHourEnvelopeDto })
  @ApiBadRequestResponse({ description: 'Validation failed, or end time is not after start time.' })
  @ApiConflictResponse({ description: 'Interval overlaps existing working hours.' })
  @ApiNotFoundResponse({ description: 'Schedule entry not found.' })
  @ApiUnprocessableEntityResponse({ description: 'Staff member is not assigned to the branch.' })
  updateWorkingHour(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('staffId', ParseUUIDPipe) staffId: string,
    @Param('entryId', ParseUUIDPipe) entryId: string,
    @Body() dto: UpdateWorkingHourDto,
    @Req() request: RequestWithContext,
  ): Promise<StaffWorkingHourEnvelopeDto> {
    return this.schedules.updateWorkingHour(user.id, businessId, staffId, entryId, dto, extractRequestMeta(request));
  }

  @Delete('working-hours/:entryId')
  @HttpCode(204)
  @BusinessRoles(BusinessRole.OWNER, BusinessRole.MANAGER)
  @ApiOperation({ summary: 'Delete a working-hours interval. OWNER or MANAGER.' })
  @ApiParam({ name: 'businessId', format: 'uuid' })
  @ApiParam({ name: 'staffId', format: 'uuid' })
  @ApiParam({ name: 'entryId', format: 'uuid' })
  @ApiNoContentResponse({ description: 'Working-hours interval deleted.' })
  @ApiNotFoundResponse({ description: 'Schedule entry not found.' })
  async deleteWorkingHour(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('staffId', ParseUUIDPipe) staffId: string,
    @Param('entryId', ParseUUIDPipe) entryId: string,
    @Req() request: RequestWithContext,
  ): Promise<void> {
    await this.schedules.deleteWorkingHour(user.id, businessId, staffId, entryId, extractRequestMeta(request));
  }

  // -------------------------------------------------------------- recurring breaks

  @Get('breaks')
  @ApiOperation({
    summary: 'List recurring weekly breaks for a staff member at a branch. Any business member.',
    description: 'Times are local wall-clock times in the branch time zone.',
  })
  @ApiParam({ name: 'businessId', format: 'uuid' })
  @ApiParam({ name: 'staffId', format: 'uuid' })
  @ApiOkResponse({ type: StaffBreakListResponseDto })
  @ApiNotFoundResponse({ description: 'Staff member not found.' })
  listBreaks(
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('staffId', ParseUUIDPipe) staffId: string,
    @Query() query: StaffScheduleQueryDto,
  ): Promise<StaffBreakListResponseDto> {
    return this.schedules.listBreaks(businessId, staffId, query.branchId);
  }

  @Post('breaks')
  @BusinessRoles(BusinessRole.OWNER, BusinessRole.MANAGER)
  @ApiOperation({ summary: 'Add a recurring weekly break for a staff member at a branch. OWNER or MANAGER.' })
  @ApiParam({ name: 'businessId', format: 'uuid' })
  @ApiParam({ name: 'staffId', format: 'uuid' })
  @ApiCreatedResponse({ type: StaffBreakEnvelopeDto })
  @ApiBadRequestResponse({ description: 'Validation failed, or end time is not after start time.' })
  @ApiConflictResponse({ description: 'Break overlaps an existing break.' })
  @ApiUnprocessableEntityResponse({ description: 'Staff member is not assigned to the branch.' })
  createBreak(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('staffId', ParseUUIDPipe) staffId: string,
    @Body() dto: CreateBreakDto,
    @Req() request: RequestWithContext,
  ): Promise<StaffBreakEnvelopeDto> {
    return this.schedules.createBreak(user.id, businessId, staffId, dto, extractRequestMeta(request));
  }

  @Patch('breaks/:entryId')
  @BusinessRoles(BusinessRole.OWNER, BusinessRole.MANAGER)
  @ApiOperation({ summary: 'Update a recurring break. OWNER or MANAGER.' })
  @ApiParam({ name: 'businessId', format: 'uuid' })
  @ApiParam({ name: 'staffId', format: 'uuid' })
  @ApiParam({ name: 'entryId', format: 'uuid' })
  @ApiOkResponse({ type: StaffBreakEnvelopeDto })
  @ApiBadRequestResponse({ description: 'Validation failed, or end time is not after start time.' })
  @ApiConflictResponse({ description: 'Break overlaps an existing break.' })
  @ApiNotFoundResponse({ description: 'Schedule entry not found.' })
  updateBreak(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('staffId', ParseUUIDPipe) staffId: string,
    @Param('entryId', ParseUUIDPipe) entryId: string,
    @Body() dto: UpdateBreakDto,
    @Req() request: RequestWithContext,
  ): Promise<StaffBreakEnvelopeDto> {
    return this.schedules.updateBreak(user.id, businessId, staffId, entryId, dto, extractRequestMeta(request));
  }

  @Delete('breaks/:entryId')
  @HttpCode(204)
  @BusinessRoles(BusinessRole.OWNER, BusinessRole.MANAGER)
  @ApiOperation({ summary: 'Delete a recurring break. OWNER or MANAGER.' })
  @ApiParam({ name: 'businessId', format: 'uuid' })
  @ApiParam({ name: 'staffId', format: 'uuid' })
  @ApiParam({ name: 'entryId', format: 'uuid' })
  @ApiNoContentResponse({ description: 'Break deleted.' })
  @ApiNotFoundResponse({ description: 'Schedule entry not found.' })
  async deleteBreak(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('staffId', ParseUUIDPipe) staffId: string,
    @Param('entryId', ParseUUIDPipe) entryId: string,
    @Req() request: RequestWithContext,
  ): Promise<void> {
    await this.schedules.deleteBreak(user.id, businessId, staffId, entryId, extractRequestMeta(request));
  }

  // -------------------------------------------------------------- time off (UTC instants)

  @Get('time-off')
  @ApiOperation({
    summary: 'List branch-specific time off for a staff member. Any business member.',
    description: 'Times are stored and returned as UTC instants.',
  })
  @ApiParam({ name: 'businessId', format: 'uuid' })
  @ApiParam({ name: 'staffId', format: 'uuid' })
  @ApiOkResponse({ type: StaffTimeOffListResponseDto })
  @ApiNotFoundResponse({ description: 'Staff member not found.' })
  listTimeOff(
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('staffId', ParseUUIDPipe) staffId: string,
    @Query() query: StaffScheduleQueryDto,
  ): Promise<StaffTimeOffListResponseDto> {
    return this.schedules.listTimeOff(businessId, staffId, query.branchId);
  }

  @Post('time-off')
  @BusinessRoles(BusinessRole.OWNER, BusinessRole.MANAGER)
  @ApiOperation({
    summary: 'Add branch-specific time off using UTC instants. OWNER or MANAGER.',
    description: 'startsAt and endsAt must be ISO 8601 instants with Z or a numeric offset. Overlaps are rejected.',
  })
  @ApiParam({ name: 'businessId', format: 'uuid' })
  @ApiParam({ name: 'staffId', format: 'uuid' })
  @ApiCreatedResponse({ type: StaffTimeOffEnvelopeDto })
  @ApiBadRequestResponse({ description: 'Validation failed, or end is not after start.' })
  @ApiConflictResponse({ description: 'Time off overlaps an existing record.' })
  @ApiUnprocessableEntityResponse({ description: 'Staff member is not assigned to the branch.' })
  createTimeOff(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('staffId', ParseUUIDPipe) staffId: string,
    @Body() dto: CreateTimeOffDto,
    @Req() request: RequestWithContext,
  ): Promise<StaffTimeOffEnvelopeDto> {
    return this.schedules.createTimeOff(user.id, businessId, staffId, dto, extractRequestMeta(request));
  }

  @Patch('time-off/:entryId')
  @BusinessRoles(BusinessRole.OWNER, BusinessRole.MANAGER)
  @ApiOperation({ summary: 'Update a time-off record. OWNER or MANAGER.' })
  @ApiParam({ name: 'businessId', format: 'uuid' })
  @ApiParam({ name: 'staffId', format: 'uuid' })
  @ApiParam({ name: 'entryId', format: 'uuid' })
  @ApiOkResponse({ type: StaffTimeOffEnvelopeDto })
  @ApiBadRequestResponse({ description: 'Validation failed, or end is not after start.' })
  @ApiConflictResponse({ description: 'Time off overlaps an existing record.' })
  @ApiNotFoundResponse({ description: 'Schedule entry not found.' })
  updateTimeOff(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('staffId', ParseUUIDPipe) staffId: string,
    @Param('entryId', ParseUUIDPipe) entryId: string,
    @Body() dto: UpdateTimeOffDto,
    @Req() request: RequestWithContext,
  ): Promise<StaffTimeOffEnvelopeDto> {
    return this.schedules.updateTimeOff(user.id, businessId, staffId, entryId, dto, extractRequestMeta(request));
  }

  @Delete('time-off/:entryId')
  @HttpCode(204)
  @BusinessRoles(BusinessRole.OWNER, BusinessRole.MANAGER)
  @ApiOperation({ summary: 'Delete a time-off record. OWNER or MANAGER.' })
  @ApiParam({ name: 'businessId', format: 'uuid' })
  @ApiParam({ name: 'staffId', format: 'uuid' })
  @ApiParam({ name: 'entryId', format: 'uuid' })
  @ApiNoContentResponse({ description: 'Time-off record deleted.' })
  @ApiNotFoundResponse({ description: 'Schedule entry not found.' })
  async deleteTimeOff(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('staffId', ParseUUIDPipe) staffId: string,
    @Param('entryId', ParseUUIDPipe) entryId: string,
    @Req() request: RequestWithContext,
  ): Promise<void> {
    await this.schedules.deleteTimeOff(user.id, businessId, staffId, entryId, extractRequestMeta(request));
  }
}
