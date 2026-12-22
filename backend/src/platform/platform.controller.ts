import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { PlatformAdminGuard } from '../common/guards/platform-admin.guard.js';
import { PlatformPermissionGuard } from '../common/guards/platform-permission.guard.js';
import { PlatformPermissions } from '../common/decorators/platform-permissions.decorator.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import type { AuthenticatedUser, RequestWithContext } from '../common/http/request-context.js';
import { PlatformService } from './platform.service.js';
import { ApiError } from '../common/errors/api-error.js';
import { PlatformAuditService } from './platform-audit.service.js';
import { SuspendDto } from './dto/suspend.dto.js';
import { CreatePlatformAdminDto } from './dto/create-platform-admin.dto.js';
import { UpdatePlatformAdminDto } from './dto/update-platform-admin.dto.js';
import { extractRequestMeta } from '../common/http/request-context.js';

@ApiTags('Platform')
@ApiBearerAuth('access-token')
@Controller('platform')
@UseGuards(PlatformAdminGuard, PlatformPermissionGuard)
export class PlatformController {
  constructor(
    private readonly platform: PlatformService,
    private readonly audit: PlatformAuditService,
  ) {}

  @Get('me')
  @ApiOperation({ summary: 'Current platform administrator info.' })
  async me(@Req() request: RequestWithContext) {
    return request.platformAdmin;
  }

  @Get('overview')
  @PlatformPermissions('OVERVIEW_READ')
  @ApiOperation({ summary: 'Platform overview statistics.' })
  overview() {
    return this.platform.overview();
  }

  @Get('businesses')
  @PlatformPermissions('BUSINESSES_READ')
  @ApiOperation({ summary: 'Business directory.' })
  @ApiQuery({ name: 'q', required: false })
  @ApiQuery({ name: 'status', required: false })
  @ApiQuery({ name: 'page', required: false })
  @ApiQuery({ name: 'pageSize', required: false })
  listBusinesses(
    @Query('q') q?: string,
    @Query('status') status?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.platform.listBusinesses({
      q,
      status,
      page: page ? Number(page) : undefined,
      pageSize: pageSize ? Number(pageSize) : undefined,
    });
  }

  @Get('businesses/:id')
  @PlatformPermissions('BUSINESSES_READ')
  @ApiOperation({ summary: 'Business details.' })
  @ApiParam({ name: 'id', format: 'uuid' })
  getBusiness(@Param('id', ParseUUIDPipe) id: string) {
    return this.platform.getBusiness(id);
  }

  @Patch('businesses/:id/suspend')
  @PlatformPermissions('BUSINESSES_MANAGE')
  @ApiOperation({ summary: 'Suspend a business.' })
  async suspendBusiness(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SuspendDto,
    @Req() request: RequestWithContext,
  ) {
    const result = await this.platform.suspendBusiness(id, dto.reason, user.id);
    await this.audit.record({
      actorUserId: user.id,
      action: 'BUSINESS_SUSPENDED',
      entityType: 'Business',
      entityId: id,
      metadata: { reason: dto.reason ?? null },
      meta: extractRequestMeta(request),
    });
    return result;
  }

  @Patch('businesses/:id/reactivate')
  @PlatformPermissions('BUSINESSES_MANAGE')
  @ApiOperation({ summary: 'Reactivate a suspended business.' })
  async reactivateBusiness(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: RequestWithContext,
  ) {
    const result = await this.platform.reactivateBusiness(id);
    await this.audit.record({
      actorUserId: user.id,
      action: 'BUSINESS_REACTIVATED',
      entityType: 'Business',
      entityId: id,
      meta: extractRequestMeta(request),
    });
    return result;
  }

  @Post('businesses/:id/publish')
  @PlatformPermissions('BUSINESSES_MANAGE')
  @ApiOperation({ summary: 'Publish a business (platform admin).' })
  async publishBusiness(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: RequestWithContext,
  ) {
    const result = await this.platform.setBusinessPublished(id, true);
    await this.audit.record({
      actorUserId: user.id,
      action: 'BUSINESS_PUBLISHED',
      entityType: 'Business',
      entityId: id,
      meta: extractRequestMeta(request),
    });
    return result;
  }

  @Post('businesses/:id/unpublish')
  @PlatformPermissions('BUSINESSES_MANAGE')
  @ApiOperation({ summary: 'Unpublish a business (platform admin).' })
  async unpublishBusiness(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: RequestWithContext,
  ) {
    const result = await this.platform.setBusinessPublished(id, false);
    await this.audit.record({
      actorUserId: user.id,
      action: 'BUSINESS_UNPUBLISHED',
      entityType: 'Business',
      entityId: id,
      meta: extractRequestMeta(request),
    });
    return result;
  }

  @Post('businesses/:id/reject')
  @PlatformPermissions('BUSINESSES_MANAGE')
  @ApiOperation({ summary: 'Reject a business publishing request with a reason.' })
  @ApiParam({ name: 'id', format: 'uuid' })
  async rejectBusiness(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SuspendDto,
    @Req() request: RequestWithContext,
  ) {
    const result = await this.platform.rejectBusiness(id, dto.reason, user.id);
    await this.audit.record({
      actorUserId: user.id,
      action: 'BUSINESS_REJECTED',
      entityType: 'Business',
      entityId: id,
      metadata: { reason: dto.reason ?? null },
      meta: extractRequestMeta(request),
    });
    return result;
  }

  @Get('users')
  @PlatformPermissions('USERS_READ')
  @ApiOperation({ summary: 'User directory.' })
  @ApiQuery({ name: 'q', required: false })
  @ApiQuery({ name: 'status', required: false })
  @ApiQuery({ name: 'page', required: false })
  @ApiQuery({ name: 'pageSize', required: false })
  listUsers(
    @Query('q') q?: string,
    @Query('status') status?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.platform.listUsers({
      q,
      status,
      page: page ? Number(page) : undefined,
      pageSize: pageSize ? Number(pageSize) : undefined,
    });
  }

  @Get('users/:id')
  @PlatformPermissions('USERS_READ')
  @ApiOperation({ summary: 'User details.' })
  @ApiParam({ name: 'id', format: 'uuid' })
  getUser(@Param('id', ParseUUIDPipe) id: string) {
    return this.platform.getUser(id);
  }

  @Patch('users/:id/suspend')
  @PlatformPermissions('USERS_MANAGE')
  @ApiOperation({ summary: 'Suspend a user account.' })
  async suspendUser(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SuspendDto,
    @Req() request: RequestWithContext,
  ) {
    const result = await this.platform.suspendUser(id, dto.reason);
    await this.audit.record({
      actorUserId: user.id,
      action: 'USER_SUSPENDED',
      entityType: 'User',
      entityId: id,
      metadata: { reason: dto.reason ?? null },
      meta: extractRequestMeta(request),
    });
    return result;
  }

  @Patch('users/:id/reactivate')
  @PlatformPermissions('USERS_MANAGE')
  @ApiOperation({ summary: 'Reactivate a suspended user account.' })
  async reactivateUser(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: RequestWithContext,
  ) {
    const result = await this.platform.reactivateUser(id);
    await this.audit.record({
      actorUserId: user.id,
      action: 'USER_REACTIVATED',
      entityType: 'User',
      entityId: id,
      meta: extractRequestMeta(request),
    });
    return result;
  }

  @Get('audit-logs')
  @PlatformPermissions('AUDIT_READ')
  @ApiOperation({ summary: 'Platform audit log.' })
  @ApiQuery({ name: 'page', required: false })
  @ApiQuery({ name: 'pageSize', required: false })
  listAuditLogs(@Query('page') page?: string, @Query('pageSize') pageSize?: string) {
    return this.platform.listAuditLogs({
      page: page ? Number(page) : undefined,
      pageSize: pageSize ? Number(pageSize) : undefined,
    });
  }

  @Get('admins')
  @PlatformPermissions('ADMINS_MANAGE')
  @ApiOperation({ summary: 'List platform administrators.' })
  listAdmins() {
    return this.platform.listAdmins();
  }

  @Post('admins')
  @PlatformPermissions('ADMINS_MANAGE')
  @ApiOperation({ summary: 'Create a platform administrator.' })
  async createAdmin(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreatePlatformAdminDto,
    @Req() request: RequestWithContext,
  ) {
    if (request.platformAdmin?.role !== 'SUPER_ADMIN') throw new ApiError(403, 'FORBIDDEN', 'Super administrator access required.');
    const result = await this.platform.createAdmin(dto, user.id);
    await this.audit.record({
      actorUserId: user.id,
      action: 'PLATFORM_ADMIN_CREATED',
      entityType: 'User',
      entityId: result.id,
      metadata: { email: result.email, role: result.role },
      meta: extractRequestMeta(request),
    });
    return result;
  }

  @Patch('admins/:id')
  @PlatformPermissions('ADMINS_MANAGE')
  @ApiOperation({ summary: 'Update a platform administrator.' })
  @ApiParam({ name: 'id', format: 'uuid' })
  async updateAdmin(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePlatformAdminDto,
    @Req() request: RequestWithContext,
  ) {
    if (request.platformAdmin?.role !== 'SUPER_ADMIN') throw new ApiError(403, 'FORBIDDEN', 'Super administrator access required.');
    const result = await this.platform.updateAdmin(id, dto, user.id);
    await this.audit.record({
      actorUserId: user.id,
      action: 'PLATFORM_ADMIN_UPDATED',
      entityType: 'User',
      entityId: id,
      metadata: { role: result.role },
      meta: extractRequestMeta(request),
    });
    return result;
  }

  @Delete('admins/:id')
  @PlatformPermissions('ADMINS_MANAGE')
  @ApiOperation({ summary: 'Remove platform administrator access.' })
  @ApiParam({ name: 'id', format: 'uuid' })
  async removeAdmin(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: RequestWithContext,
  ) {
    if (request.platformAdmin?.role !== 'SUPER_ADMIN') throw new ApiError(403, 'FORBIDDEN', 'Super administrator access required.');
    const result = await this.platform.removeAdmin(id, user.id);
    await this.audit.record({
      actorUserId: user.id,
      action: 'PLATFORM_ADMIN_REMOVED',
      entityType: 'User',
      entityId: id,
      meta: extractRequestMeta(request),
    });
    return result;
  }
}
