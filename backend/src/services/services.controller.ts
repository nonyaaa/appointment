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
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { BusinessRoles } from '../common/decorators/business-roles.decorator.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { BusinessMemberGuard } from '../common/guards/business-member.guard.js';
import { BusinessRolesGuard } from '../common/guards/business-roles.guard.js';
import { extractRequestMeta, type AuthenticatedUser, type RequestWithContext } from '../common/http/request-context.js';
import { BusinessRole } from '../generated/prisma/enums.js';
import { ServicesService } from './services.service.js';
import { AssignServiceBranchDto, CreateServiceDto, UpdateServiceDto } from './dto/service.dto.js';
import {
  ServiceBranchesResponseDto,
  ServiceEnvelopeDto,
  ServiceListResponseDto,
} from './dto/service-response.dto.js';

@ApiTags('Services')
@ApiBearerAuth('access-token')
@Controller('businesses/:businessId/services')
@UseGuards(BusinessMemberGuard, BusinessRolesGuard)
export class ServicesController {
  constructor(private readonly services: ServicesService) {}

  @Get()
  @ApiOperation({ summary: 'List services of the business. Any business member.' })
  @ApiParam({ name: 'businessId', format: 'uuid' })
  @ApiOkResponse({ type: ServiceListResponseDto })
  @ApiNotFoundResponse({ description: 'Business not found, or caller is not a member.' })
  list(@Param('businessId', ParseUUIDPipe) businessId: string): Promise<ServiceListResponseDto> {
    return this.services.list(businessId);
  }

  @Post()
  @BusinessRoles(BusinessRole.OWNER, BusinessRole.MANAGER)
  @ApiOperation({ summary: 'Create a service. OWNER or MANAGER.' })
  @ApiParam({ name: 'businessId', format: 'uuid' })
  @ApiCreatedResponse({ type: ServiceEnvelopeDto })
  @ApiBadRequestResponse({ description: 'Validation failed.' })
  @ApiUnauthorizedResponse({ description: 'Authentication required.' })
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Body() dto: CreateServiceDto,
    @Req() request: RequestWithContext,
  ): Promise<ServiceEnvelopeDto> {
    return this.services.create(user.id, businessId, dto, extractRequestMeta(request));
  }

  @Get(':serviceId')
  @ApiOperation({ summary: 'Get service details. Any business member.' })
  @ApiParam({ name: 'businessId', format: 'uuid' })
  @ApiParam({ name: 'serviceId', format: 'uuid' })
  @ApiOkResponse({ type: ServiceEnvelopeDto })
  @ApiNotFoundResponse({ description: 'Service not found.' })
  getOne(
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('serviceId', ParseUUIDPipe) serviceId: string,
  ): Promise<ServiceEnvelopeDto> {
    return this.services.getOne(businessId, serviceId);
  }

  @Patch(':serviceId')
  @BusinessRoles(BusinessRole.OWNER, BusinessRole.MANAGER)
  @ApiOperation({ summary: 'Update a service. OWNER or MANAGER.' })
  @ApiParam({ name: 'businessId', format: 'uuid' })
  @ApiParam({ name: 'serviceId', format: 'uuid' })
  @ApiOkResponse({ type: ServiceEnvelopeDto })
  @ApiBadRequestResponse({ description: 'Validation failed, or empty update.' })
  @ApiNotFoundResponse({ description: 'Service not found.' })
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('serviceId', ParseUUIDPipe) serviceId: string,
    @Body() dto: UpdateServiceDto,
    @Req() request: RequestWithContext,
  ): Promise<ServiceEnvelopeDto> {
    return this.services.update(user.id, businessId, serviceId, dto, extractRequestMeta(request));
  }

  @Post(':serviceId/deactivate')
  @HttpCode(200)
  @BusinessRoles(BusinessRole.OWNER, BusinessRole.MANAGER)
  @ApiOperation({ summary: 'Deactivate a service without deleting it. OWNER or MANAGER.' })
  @ApiParam({ name: 'businessId', format: 'uuid' })
  @ApiParam({ name: 'serviceId', format: 'uuid' })
  @ApiOkResponse({ type: ServiceEnvelopeDto })
  @ApiNotFoundResponse({ description: 'Service not found.' })
  deactivate(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('serviceId', ParseUUIDPipe) serviceId: string,
    @Req() request: RequestWithContext,
  ): Promise<ServiceEnvelopeDto> {
    return this.services.setActive(user.id, businessId, serviceId, false, extractRequestMeta(request));
  }

  @Post(':serviceId/activate')
  @HttpCode(200)
  @BusinessRoles(BusinessRole.OWNER, BusinessRole.MANAGER)
  @ApiOperation({ summary: 'Reactivate a service. OWNER or MANAGER.' })
  @ApiParam({ name: 'businessId', format: 'uuid' })
  @ApiParam({ name: 'serviceId', format: 'uuid' })
  @ApiOkResponse({ type: ServiceEnvelopeDto })
  @ApiNotFoundResponse({ description: 'Service not found.' })
  activate(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('serviceId', ParseUUIDPipe) serviceId: string,
    @Req() request: RequestWithContext,
  ): Promise<ServiceEnvelopeDto> {
    return this.services.setActive(user.id, businessId, serviceId, true, extractRequestMeta(request));
  }

  @Get(':serviceId/branches')
  @ApiOperation({ summary: 'List branches where a service is bookable. Any business member.' })
  @ApiParam({ name: 'businessId', format: 'uuid' })
  @ApiParam({ name: 'serviceId', format: 'uuid' })
  @ApiOkResponse({ type: ServiceBranchesResponseDto })
  @ApiNotFoundResponse({ description: 'Service not found.' })
  listBranches(
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('serviceId', ParseUUIDPipe) serviceId: string,
  ): Promise<ServiceBranchesResponseDto> {
    return this.services.listBranches(businessId, serviceId);
  }

  @Post(':serviceId/branches')
  @HttpCode(201)
  @BusinessRoles(BusinessRole.OWNER, BusinessRole.MANAGER)
  @ApiOperation({ summary: 'Assign a service to a branch. OWNER or MANAGER.' })
  @ApiParam({ name: 'businessId', format: 'uuid' })
  @ApiParam({ name: 'serviceId', format: 'uuid' })
  @ApiCreatedResponse({ description: 'Assignment created or already existed.', schema: { type: 'object' } })
  @ApiBadRequestResponse({ description: 'Validation failed.' })
  @ApiNotFoundResponse({ description: 'Service or branch not found.' })
  assignBranch(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('serviceId', ParseUUIDPipe) serviceId: string,
    @Body() dto: AssignServiceBranchDto,
    @Req() request: RequestWithContext,
  ): Promise<{ serviceId: string; branchIds: string[] }> {
    return this.services.assignBranch(user.id, businessId, serviceId, dto, extractRequestMeta(request));
  }

  @Delete(':serviceId/branches/:branchId')
  @HttpCode(204)
  @BusinessRoles(BusinessRole.OWNER, BusinessRole.MANAGER)
  @ApiOperation({ summary: 'Remove a service from a branch. OWNER or MANAGER.' })
  @ApiParam({ name: 'businessId', format: 'uuid' })
  @ApiParam({ name: 'serviceId', format: 'uuid' })
  @ApiParam({ name: 'branchId', format: 'uuid' })
  @ApiNoContentResponse({ description: 'Assignment removed.' })
  @ApiNotFoundResponse({ description: 'Service, branch, or assignment not found.' })
  async removeBranch(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('serviceId', ParseUUIDPipe) serviceId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Req() request: RequestWithContext,
  ): Promise<void> {
    await this.services.removeBranch(user.id, businessId, serviceId, branchId, extractRequestMeta(request));
  }
}
