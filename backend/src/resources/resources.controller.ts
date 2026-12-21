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
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { BusinessRoles } from '../common/decorators/business-roles.decorator.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { BusinessMemberGuard } from '../common/guards/business-member.guard.js';
import { BusinessRolesGuard } from '../common/guards/business-roles.guard.js';
import { extractRequestMeta, type AuthenticatedUser, type RequestWithContext } from '../common/http/request-context.js';
import { BusinessRole } from '../generated/prisma/enums.js';
import { ResourcesService } from './resources.service.js';
import {
  AssignResourceServiceBranchDto,
  CreateResourceDto,
  UpdateResourceDto,
} from './dto/resource.dto.js';
import {
  ResourceEnvelopeDto,
  ResourceListResponseDto,
  ResourceServiceBranchEnvelopeDto,
  ResourceServiceBranchListResponseDto,
} from './dto/resource-response.dto.js';

@ApiTags('Resources')
@ApiBearerAuth('access-token')
@Controller('businesses/:businessId/resources')
@UseGuards(BusinessMemberGuard, BusinessRolesGuard)
export class ResourcesController {
  constructor(private readonly resources: ResourcesService) {}

  @Get()
  @ApiOperation({ summary: 'List resources of the business. Any business member.' })
  @ApiParam({ name: 'businessId', format: 'uuid' })
  @ApiOkResponse({ type: ResourceListResponseDto })
  @ApiNotFoundResponse({ description: 'Business not found, or caller is not a member.' })
  list(@Param('businessId', ParseUUIDPipe) businessId: string): Promise<ResourceListResponseDto> {
    return this.resources.list(businessId);
  }

  @Post()
  @BusinessRoles(BusinessRole.OWNER, BusinessRole.MANAGER)
  @ApiOperation({
    summary: 'Create a resource. OWNER or MANAGER.',
    description:
      'Resources are EXCLUSIVE by default (one appointment at a time). SHARED_CAPACITY is modeled ' +
      'for the future but is not enforced in Phase 1.',
  })
  @ApiParam({ name: 'businessId', format: 'uuid' })
  @ApiCreatedResponse({ type: ResourceEnvelopeDto })
  @ApiBadRequestResponse({ description: 'Validation failed.' })
  @ApiNotFoundResponse({ description: 'Branch not found.' })
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Body() dto: CreateResourceDto,
    @Req() request: RequestWithContext,
  ): Promise<ResourceEnvelopeDto> {
    return this.resources.create(user.id, businessId, dto, extractRequestMeta(request));
  }

  @Get(':resourceId')
  @ApiOperation({ summary: 'Get resource details. Any business member.' })
  @ApiParam({ name: 'businessId', format: 'uuid' })
  @ApiParam({ name: 'resourceId', format: 'uuid' })
  @ApiOkResponse({ type: ResourceEnvelopeDto })
  @ApiNotFoundResponse({ description: 'Resource not found.' })
  getOne(
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('resourceId', ParseUUIDPipe) resourceId: string,
  ): Promise<ResourceEnvelopeDto> {
    return this.resources.getOne(businessId, resourceId);
  }

  @Patch(':resourceId')
  @BusinessRoles(BusinessRole.OWNER, BusinessRole.MANAGER)
  @ApiOperation({ summary: 'Update a resource. OWNER or MANAGER.' })
  @ApiParam({ name: 'businessId', format: 'uuid' })
  @ApiParam({ name: 'resourceId', format: 'uuid' })
  @ApiOkResponse({ type: ResourceEnvelopeDto })
  @ApiBadRequestResponse({ description: 'Validation failed, or empty update.' })
  @ApiConflictResponse({ description: 'Remove service-branch assignments before moving the resource.' })
  @ApiNotFoundResponse({ description: 'Resource or branch not found.' })
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('resourceId', ParseUUIDPipe) resourceId: string,
    @Body() dto: UpdateResourceDto,
    @Req() request: RequestWithContext,
  ): Promise<ResourceEnvelopeDto> {
    return this.resources.update(user.id, businessId, resourceId, dto, extractRequestMeta(request));
  }

  @Post(':resourceId/deactivate')
  @HttpCode(200)
  @BusinessRoles(BusinessRole.OWNER, BusinessRole.MANAGER)
  @ApiOperation({ summary: 'Deactivate a resource. OWNER or MANAGER.' })
  @ApiParam({ name: 'businessId', format: 'uuid' })
  @ApiParam({ name: 'resourceId', format: 'uuid' })
  @ApiOkResponse({ type: ResourceEnvelopeDto })
  @ApiNotFoundResponse({ description: 'Resource not found.' })
  deactivate(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('resourceId', ParseUUIDPipe) resourceId: string,
    @Req() request: RequestWithContext,
  ): Promise<ResourceEnvelopeDto> {
    return this.resources.setActive(user.id, businessId, resourceId, false, extractRequestMeta(request));
  }

  @Post(':resourceId/activate')
  @HttpCode(200)
  @BusinessRoles(BusinessRole.OWNER, BusinessRole.MANAGER)
  @ApiOperation({ summary: 'Reactivate a resource. OWNER or MANAGER.' })
  @ApiParam({ name: 'businessId', format: 'uuid' })
  @ApiParam({ name: 'resourceId', format: 'uuid' })
  @ApiOkResponse({ type: ResourceEnvelopeDto })
  @ApiNotFoundResponse({ description: 'Resource not found.' })
  activate(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('resourceId', ParseUUIDPipe) resourceId: string,
    @Req() request: RequestWithContext,
  ): Promise<ResourceEnvelopeDto> {
    return this.resources.setActive(user.id, businessId, resourceId, true, extractRequestMeta(request));
  }

  @Get(':resourceId/service-branches')
  @ApiOperation({ summary: 'List service-branch assignments for a resource. Any business member.' })
  @ApiParam({ name: 'businessId', format: 'uuid' })
  @ApiParam({ name: 'resourceId', format: 'uuid' })
  @ApiOkResponse({ type: ResourceServiceBranchListResponseDto })
  @ApiNotFoundResponse({ description: 'Resource not found.' })
  listServiceBranches(
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('resourceId', ParseUUIDPipe) resourceId: string,
  ): Promise<ResourceServiceBranchListResponseDto> {
    return this.resources.listServiceBranches(businessId, resourceId);
  }

  @Post(':resourceId/service-branches')
  @BusinessRoles(BusinessRole.OWNER, BusinessRole.MANAGER)
  @ApiOperation({
    summary: 'Assign a resource to a service-branch combination. OWNER or MANAGER.',
    description: 'The service must already be assigned to the branch, and the branch must match the resource branch.',
  })
  @ApiParam({ name: 'businessId', format: 'uuid' })
  @ApiParam({ name: 'resourceId', format: 'uuid' })
  @ApiCreatedResponse({ type: ResourceServiceBranchEnvelopeDto })
  @ApiBadRequestResponse({ description: 'Validation failed.' })
  @ApiNotFoundResponse({ description: 'Resource, branch, or service not found.' })
  @ApiUnprocessableEntityResponse({ description: 'Resource branch mismatch, or service is not assigned to the branch.' })
  assignServiceBranch(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('resourceId', ParseUUIDPipe) resourceId: string,
    @Body() dto: AssignResourceServiceBranchDto,
    @Req() request: RequestWithContext,
  ): Promise<ResourceServiceBranchEnvelopeDto> {
    return this.resources.assignServiceBranch(user.id, businessId, resourceId, dto, extractRequestMeta(request));
  }

  @Delete(':resourceId/service-branches/:serviceId/:branchId')
  @HttpCode(204)
  @BusinessRoles(BusinessRole.OWNER, BusinessRole.MANAGER)
  @ApiOperation({ summary: 'Remove a resource from a service-branch combination. OWNER or MANAGER.' })
  @ApiParam({ name: 'businessId', format: 'uuid' })
  @ApiParam({ name: 'resourceId', format: 'uuid' })
  @ApiParam({ name: 'serviceId', format: 'uuid' })
  @ApiParam({ name: 'branchId', format: 'uuid' })
  @ApiNoContentResponse({ description: 'Assignment removed.' })
  @ApiNotFoundResponse({ description: 'Resource or assignment not found.' })
  async removeServiceBranch(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('resourceId', ParseUUIDPipe) resourceId: string,
    @Param('serviceId', ParseUUIDPipe) serviceId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Req() request: RequestWithContext,
  ): Promise<void> {
    await this.resources.removeServiceBranch(
      user.id,
      businessId,
      resourceId,
      serviceId,
      branchId,
      extractRequestMeta(request),
    );
  }
}
