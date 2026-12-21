import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiHeader,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
  ApiUnauthorizedResponse,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { CurrentMembership } from '../common/decorators/current-membership.decorator.js';
import { BusinessRoles } from '../common/decorators/business-roles.decorator.js';
import { BusinessMemberGuard } from '../common/guards/business-member.guard.js';
import { BusinessRolesGuard } from '../common/guards/business-roles.guard.js';
import {
  extractRequestMeta,
  type AuthenticatedUser,
  type BusinessMembershipContext,
  type RequestWithContext,
} from '../common/http/request-context.js';
import { BusinessRole } from '../generated/prisma/enums.js';
import { BusinessesService } from './businesses.service.js';
import { BusinessReadinessService } from './business-readiness.service.js';
import { BusinessReadinessResponseDto } from './dto/readiness-response.dto.js';
import { CreateBusinessDto } from './dto/create-business.dto.js';
import { UpdateBusinessDto } from './dto/update-business.dto.js';
import {
  BusinessEnvelopeDto,
  BusinessListResponseDto,
} from './dto/business-response.dto.js';

@ApiTags('Businesses')
@ApiBearerAuth('access-token')
@Controller('businesses')
export class BusinessesController {
  constructor(
    private readonly businesses: BusinessesService,
    private readonly readiness: BusinessReadinessService,
  ) {}

  @Post()
  @ApiOperation({
    summary: 'Create a business. The caller automatically becomes OWNER.',
    description:
      'Creates the business, the OWNER membership, and the audit entry in one transaction. ' +
      'The server ignores any client-supplied ownerId, role, or businessId (unknown fields are rejected).',
  })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: false,
    description: 'Retry-safe key. Repeating the same key and body replays the original response for 24 hours.',
  })
  @ApiCreatedResponse({ type: BusinessEnvelopeDto })
  @ApiBadRequestResponse({ description: 'Validation failed.' })
  @ApiUnprocessableEntityResponse({ description: 'Category does not exist, or Idempotency-Key was reused with a different body.' })
  @ApiUnauthorizedResponse({ description: 'Authentication required.' })
  async create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateBusinessDto,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Req() request: RequestWithContext,
    @Res({ passthrough: true }) response: Response,
  ): Promise<BusinessEnvelopeDto> {
    const result = await this.businesses.create(user, dto, idempotencyKey, extractRequestMeta(request));
    if (result.replayed) {
      response.setHeader('Idempotency-Replayed', 'true');
    }
    response.status(result.statusCode);
    return result.body;
  }

  @Get()
  @ApiOperation({ summary: 'List businesses where the caller is a member.' })
  @ApiOkResponse({ type: BusinessListResponseDto })
  @ApiUnauthorizedResponse({ description: 'Authentication required.' })
  list(@CurrentUser() user: AuthenticatedUser): Promise<BusinessListResponseDto> {
    return this.businesses.list(user.id);
  }

  @Get(':businessId')
  @UseGuards(BusinessMemberGuard, BusinessRolesGuard)
  @ApiOperation({ summary: 'Get business details. Requires membership (any role).' })
  @ApiParam({ name: 'businessId', format: 'uuid' })
  @ApiOkResponse({ type: BusinessEnvelopeDto })
  @ApiUnauthorizedResponse({ description: 'Authentication required.' })
  @ApiNotFoundResponse({ description: 'Business not found, or caller is not a member.' })
  getOne(
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @CurrentMembership() membership: BusinessMembershipContext,
  ): Promise<BusinessEnvelopeDto> {
    return this.businesses.getOne(businessId, membership.role);
  }

  @Get(':businessId/readiness')
  @UseGuards(BusinessMemberGuard, BusinessRolesGuard)
  @ApiOperation({ summary: 'Check whether the business is ready to publish. Any business member.' })
  @ApiParam({ name: 'businessId', format: 'uuid' })
  @ApiOkResponse({ type: BusinessReadinessResponseDto })
  @ApiNotFoundResponse({ description: 'Business not found, or caller is not a member.' })
  getReadiness(
    @Param('businessId', ParseUUIDPipe) businessId: string,
  ): Promise<BusinessReadinessResponseDto> {
    return this.readiness.getReadiness(businessId);
  }

  @Post(':businessId/publish')
  @HttpCode(200)
  @UseGuards(BusinessMemberGuard, BusinessRolesGuard)
  @BusinessRoles(BusinessRole.OWNER, BusinessRole.MANAGER)
  @ApiOperation({
    summary: 'Publish the business. OWNER or MANAGER.',
    description: 'Requires a ready branch configuration. Returns 422 BUSINESS_NOT_READY with details when not ready.',
  })
  @ApiParam({ name: 'businessId', format: 'uuid' })
  @ApiOkResponse({ type: BusinessEnvelopeDto })
  @ApiNotFoundResponse({ description: 'Business not found, or caller is not a member.' })
  @ApiUnprocessableEntityResponse({ description: 'Business is not ready to publish.' })
  publish(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentMembership() membership: BusinessMembershipContext,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Req() request: RequestWithContext,
  ): Promise<BusinessEnvelopeDto> {
    return this.businesses.publish(user.id, businessId, membership.role, extractRequestMeta(request));
  }

  @Post(':businessId/unpublish')
  @HttpCode(200)
  @UseGuards(BusinessMemberGuard, BusinessRolesGuard)
  @BusinessRoles(BusinessRole.OWNER, BusinessRole.MANAGER)
  @ApiOperation({ summary: 'Unpublish the business. OWNER or MANAGER.' })
  @ApiParam({ name: 'businessId', format: 'uuid' })
  @ApiOkResponse({ type: BusinessEnvelopeDto })
  @ApiNotFoundResponse({ description: 'Business not found, or caller is not a member.' })
  unpublish(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentMembership() membership: BusinessMembershipContext,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Req() request: RequestWithContext,
  ): Promise<BusinessEnvelopeDto> {
    return this.businesses.unpublish(user.id, businessId, membership.role, extractRequestMeta(request));
  }

  @Patch(':businessId')
  @UseGuards(BusinessMemberGuard, BusinessRolesGuard)
  @BusinessRoles(BusinessRole.OWNER)
  @ApiOperation({ summary: 'Update permitted business settings. Owner only.' })
  @ApiParam({ name: 'businessId', format: 'uuid' })
  @ApiOkResponse({ type: BusinessEnvelopeDto })
  @ApiBadRequestResponse({ description: 'Validation failed, or empty update.' })
  @ApiUnauthorizedResponse({ description: 'Authentication required.' })
  @ApiNotFoundResponse({ description: 'Business not found, or caller is not a member.' })
  @ApiUnprocessableEntityResponse({ description: 'Category does not exist.' })
  async update(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentMembership() membership: BusinessMembershipContext,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Body() dto: UpdateBusinessDto,
    @Req() request: RequestWithContext,
  ): Promise<BusinessEnvelopeDto> {
    return this.businesses.update(
      user.id,
      businessId,
      membership.role,
      dto,
      extractRequestMeta(request),
    );
  }
}
