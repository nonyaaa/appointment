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
  ApiUnauthorizedResponse,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { BusinessRoles } from '../common/decorators/business-roles.decorator.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { BusinessMemberGuard } from '../common/guards/business-member.guard.js';
import { BusinessRolesGuard } from '../common/guards/business-roles.guard.js';
import { extractRequestMeta, type AuthenticatedUser, type RequestWithContext } from '../common/http/request-context.js';
import { BusinessRole } from '../generated/prisma/enums.js';
import { StaffService } from './staff.service.js';
import {
  AssignStaffBranchDto,
  AssignStaffServiceDto,
  CreateStaffDto,
  UpdateStaffDto,
} from './dto/staff.dto.js';
import { StaffEnvelopeDto, StaffListResponseDto } from './dto/staff-response.dto.js';

@ApiTags('Staff')
@ApiBearerAuth('access-token')
@Controller('businesses/:businessId/staff')
@UseGuards(BusinessMemberGuard, BusinessRolesGuard)
export class StaffController {
  constructor(private readonly staff: StaffService) {}

  @Get()
  @ApiOperation({ summary: 'List staff profiles of the business. Any business member.' })
  @ApiParam({ name: 'businessId', format: 'uuid' })
  @ApiOkResponse({ type: StaffListResponseDto })
  @ApiNotFoundResponse({ description: 'Business not found, or caller is not a member.' })
  list(@Param('businessId', ParseUUIDPipe) businessId: string): Promise<StaffListResponseDto> {
    return this.staff.list(businessId);
  }

  @Post()
  @BusinessRoles(BusinessRole.OWNER, BusinessRole.MANAGER)
  @ApiOperation({ summary: 'Create a staff profile. OWNER or MANAGER.' })
  @ApiParam({ name: 'businessId', format: 'uuid' })
  @ApiCreatedResponse({ type: StaffEnvelopeDto })
  @ApiBadRequestResponse({ description: 'Validation failed.' })
  @ApiConflictResponse({ description: 'The user account is already linked to another staff profile in this business.' })
  @ApiUnprocessableEntityResponse({ description: 'The linked user account does not exist.' })
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Body() dto: CreateStaffDto,
    @Req() request: RequestWithContext,
  ): Promise<StaffEnvelopeDto> {
    return this.staff.create(user.id, businessId, dto, extractRequestMeta(request));
  }

  @Get(':staffId')
  @ApiOperation({ summary: 'Get staff profile details. Any business member.' })
  @ApiParam({ name: 'businessId', format: 'uuid' })
  @ApiParam({ name: 'staffId', format: 'uuid' })
  @ApiOkResponse({ type: StaffEnvelopeDto })
  @ApiNotFoundResponse({ description: 'Staff member not found.' })
  getOne(
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('staffId', ParseUUIDPipe) staffId: string,
  ): Promise<StaffEnvelopeDto> {
    return this.staff.getOne(businessId, staffId);
  }

  @Patch(':staffId')
  @BusinessRoles(BusinessRole.OWNER, BusinessRole.MANAGER)
  @ApiOperation({ summary: 'Update a staff profile. OWNER or MANAGER.' })
  @ApiParam({ name: 'businessId', format: 'uuid' })
  @ApiParam({ name: 'staffId', format: 'uuid' })
  @ApiOkResponse({ type: StaffEnvelopeDto })
  @ApiBadRequestResponse({ description: 'Validation failed, or empty update.' })
  @ApiNotFoundResponse({ description: 'Staff member not found.' })
  @ApiConflictResponse({ description: 'The user account is already linked to another staff profile in this business.' })
  @ApiUnprocessableEntityResponse({ description: 'The linked user account does not exist.' })
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('staffId', ParseUUIDPipe) staffId: string,
    @Body() dto: UpdateStaffDto,
    @Req() request: RequestWithContext,
  ): Promise<StaffEnvelopeDto> {
    return this.staff.update(user.id, businessId, staffId, dto, extractRequestMeta(request));
  }

  @Post(':staffId/deactivate')
  @HttpCode(200)
  @BusinessRoles(BusinessRole.OWNER, BusinessRole.MANAGER)
  @ApiOperation({
    summary: 'Deactivate staff without deleting records or history. OWNER or MANAGER.',
  })
  @ApiParam({ name: 'businessId', format: 'uuid' })
  @ApiParam({ name: 'staffId', format: 'uuid' })
  @ApiOkResponse({ type: StaffEnvelopeDto })
  @ApiNotFoundResponse({ description: 'Staff member not found.' })
  deactivate(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('staffId', ParseUUIDPipe) staffId: string,
    @Req() request: RequestWithContext,
  ): Promise<StaffEnvelopeDto> {
    return this.staff.setActive(user.id, businessId, staffId, false, extractRequestMeta(request));
  }

  @Post(':staffId/activate')
  @HttpCode(200)
  @BusinessRoles(BusinessRole.OWNER, BusinessRole.MANAGER)
  @ApiOperation({ summary: 'Reactivate a staff profile. OWNER or MANAGER.' })
  @ApiParam({ name: 'businessId', format: 'uuid' })
  @ApiParam({ name: 'staffId', format: 'uuid' })
  @ApiOkResponse({ type: StaffEnvelopeDto })
  @ApiNotFoundResponse({ description: 'Staff member not found.' })
  activate(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('staffId', ParseUUIDPipe) staffId: string,
    @Req() request: RequestWithContext,
  ): Promise<StaffEnvelopeDto> {
    return this.staff.setActive(user.id, businessId, staffId, true, extractRequestMeta(request));
  }

  @Post(':staffId/branches')
  @BusinessRoles(BusinessRole.OWNER, BusinessRole.MANAGER)
  @ApiOperation({ summary: 'Assign a staff member to a branch. OWNER or MANAGER.' })
  @ApiParam({ name: 'businessId', format: 'uuid' })
  @ApiParam({ name: 'staffId', format: 'uuid' })
  @ApiCreatedResponse({ description: 'Assignment created or already existed.', schema: { type: 'object' } })
  @ApiNotFoundResponse({ description: 'Staff member or branch not found.' })
  assignBranch(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('staffId', ParseUUIDPipe) staffId: string,
    @Body() dto: AssignStaffBranchDto,
    @Req() request: RequestWithContext,
  ): Promise<{ staffId: string; branchIds: string[] }> {
    return this.staff.assignBranch(user.id, businessId, staffId, dto, extractRequestMeta(request));
  }

  @Delete(':staffId/branches/:branchId')
  @HttpCode(204)
  @BusinessRoles(BusinessRole.OWNER, BusinessRole.MANAGER)
  @ApiOperation({
    summary: 'Remove a staff member from a branch. OWNER or MANAGER.',
    description: 'Rejected when the staff member still has schedule entries in that branch.',
  })
  @ApiParam({ name: 'businessId', format: 'uuid' })
  @ApiParam({ name: 'staffId', format: 'uuid' })
  @ApiParam({ name: 'branchId', format: 'uuid' })
  @ApiNoContentResponse({ description: 'Assignment removed.' })
  @ApiConflictResponse({ description: 'The staff member still has schedule entries in that branch.' })
  @ApiNotFoundResponse({ description: 'Staff member, branch, or assignment not found.' })
  async removeBranch(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('staffId', ParseUUIDPipe) staffId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Req() request: RequestWithContext,
  ): Promise<void> {
    await this.staff.removeBranch(user.id, businessId, staffId, branchId, extractRequestMeta(request));
  }

  @Post(':staffId/services')
  @BusinessRoles(BusinessRole.OWNER, BusinessRole.MANAGER)
  @ApiOperation({ summary: 'Qualify a staff member for a service. OWNER or MANAGER.' })
  @ApiParam({ name: 'businessId', format: 'uuid' })
  @ApiParam({ name: 'staffId', format: 'uuid' })
  @ApiCreatedResponse({ description: 'Qualification created or already existed.', schema: { type: 'object' } })
  @ApiNotFoundResponse({ description: 'Staff member or service not found.' })
  assignService(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('staffId', ParseUUIDPipe) staffId: string,
    @Body() dto: AssignStaffServiceDto,
    @Req() request: RequestWithContext,
  ): Promise<{ staffId: string; serviceIds: string[] }> {
    return this.staff.assignService(user.id, businessId, staffId, dto, extractRequestMeta(request));
  }

  @Delete(':staffId/services/:serviceId')
  @HttpCode(204)
  @BusinessRoles(BusinessRole.OWNER, BusinessRole.MANAGER)
  @ApiOperation({ summary: 'Remove a staff qualification for a service. OWNER or MANAGER.' })
  @ApiParam({ name: 'businessId', format: 'uuid' })
  @ApiParam({ name: 'staffId', format: 'uuid' })
  @ApiParam({ name: 'serviceId', format: 'uuid' })
  @ApiNoContentResponse({ description: 'Qualification removed.' })
  @ApiNotFoundResponse({ description: 'Staff member, service, or qualification not found.' })
  async removeService(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('staffId', ParseUUIDPipe) staffId: string,
    @Param('serviceId', ParseUUIDPipe) serviceId: string,
    @Req() request: RequestWithContext,
  ): Promise<void> {
    await this.staff.removeService(user.id, businessId, staffId, serviceId, extractRequestMeta(request));
  }
}
