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
  Put,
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
import { BranchesService } from './branches.service.js';
import {
  CreateBranchDto,
  CreateBranchHolidayDto,
  SetOpeningHoursDto,
  UpdateBranchDto,
} from './dto/branch.dto.js';
import {
  BranchEnvelopeDto,
  BranchHolidayEnvelopeDto,
  BranchHolidayListResponseDto,
  BranchListResponseDto,
  BranchOpeningHoursResponseDto,
} from './dto/branch-response.dto.js';

@ApiTags('Branches')
@ApiBearerAuth('access-token')
@Controller('businesses/:businessId/branches')
@UseGuards(BusinessMemberGuard, BusinessRolesGuard)
export class BranchesController {
  constructor(private readonly branches: BranchesService) {}

  @Get()
  @ApiOperation({ summary: 'List branches of the business. Any business member.' })
  @ApiParam({ name: 'businessId', format: 'uuid' })
  @ApiOkResponse({ type: BranchListResponseDto })
  @ApiUnauthorizedResponse({ description: 'Authentication required.' })
  @ApiNotFoundResponse({ description: 'Business not found, or caller is not a member.' })
  list(@Param('businessId', ParseUUIDPipe) businessId: string): Promise<BranchListResponseDto> {
    return this.branches.list(businessId);
  }

  @Post()
  @BusinessRoles(BusinessRole.OWNER, BusinessRole.MANAGER)
  @ApiOperation({
    summary: 'Create a branch. OWNER or MANAGER.',
    description: 'The branch timezone defaults to the business timezone.',
  })
  @ApiParam({ name: 'businessId', format: 'uuid' })
  @ApiCreatedResponse({ type: BranchEnvelopeDto })
  @ApiBadRequestResponse({ description: 'Validation failed.' })
  @ApiUnauthorizedResponse({ description: 'Authentication required.' })
  @ApiNotFoundResponse({ description: 'Business not found, or caller is not a member.' })
  async create(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Body() dto: CreateBranchDto,
    @Req() request: RequestWithContext,
  ): Promise<BranchEnvelopeDto> {
    return this.branches.create(user.id, businessId, dto, extractRequestMeta(request));
  }

  @Get(':branchId')
  @ApiOperation({ summary: 'Get branch details. Any business member.' })
  @ApiParam({ name: 'businessId', format: 'uuid' })
  @ApiParam({ name: 'branchId', format: 'uuid' })
  @ApiOkResponse({ type: BranchEnvelopeDto })
  @ApiNotFoundResponse({ description: 'Branch not found.' })
  getOne(
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
  ): Promise<BranchEnvelopeDto> {
    return this.branches.getOne(businessId, branchId);
  }

  @Patch(':branchId')
  @BusinessRoles(BusinessRole.OWNER, BusinessRole.MANAGER)
  @ApiOperation({ summary: 'Update branch name, address, or timezone. OWNER or MANAGER.' })
  @ApiParam({ name: 'businessId', format: 'uuid' })
  @ApiParam({ name: 'branchId', format: 'uuid' })
  @ApiOkResponse({ type: BranchEnvelopeDto })
  @ApiBadRequestResponse({ description: 'Validation failed, or empty update.' })
  @ApiNotFoundResponse({ description: 'Branch not found.' })
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Body() dto: UpdateBranchDto,
    @Req() request: RequestWithContext,
  ): Promise<BranchEnvelopeDto> {
    return this.branches.update(user.id, businessId, branchId, dto, extractRequestMeta(request));
  }

  @Post(':branchId/deactivate')
  @HttpCode(200)
  @BusinessRoles(BusinessRole.OWNER, BusinessRole.MANAGER)
  @ApiOperation({ summary: 'Deactivate a branch without deleting its records. OWNER or MANAGER.' })
  @ApiParam({ name: 'businessId', format: 'uuid' })
  @ApiParam({ name: 'branchId', format: 'uuid' })
  @ApiOkResponse({ type: BranchEnvelopeDto })
  @ApiNotFoundResponse({ description: 'Branch not found.' })
  deactivate(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Req() request: RequestWithContext,
  ): Promise<BranchEnvelopeDto> {
    return this.branches.setActive(user.id, businessId, branchId, false, extractRequestMeta(request));
  }

  @Post(':branchId/activate')
  @HttpCode(200)
  @BusinessRoles(BusinessRole.OWNER, BusinessRole.MANAGER)
  @ApiOperation({ summary: 'Reactivate a branch. OWNER or MANAGER.' })
  @ApiParam({ name: 'businessId', format: 'uuid' })
  @ApiParam({ name: 'branchId', format: 'uuid' })
  @ApiOkResponse({ type: BranchEnvelopeDto })
  @ApiNotFoundResponse({ description: 'Branch not found.' })
  activate(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Req() request: RequestWithContext,
  ): Promise<BranchEnvelopeDto> {
    return this.branches.setActive(user.id, businessId, branchId, true, extractRequestMeta(request));
  }

  @Get(':branchId/opening-hours')
  @ApiOperation({ summary: 'List branch opening hours. Local wall-clock times in the branch timezone.' })
  @ApiParam({ name: 'businessId', format: 'uuid' })
  @ApiParam({ name: 'branchId', format: 'uuid' })
  @ApiOkResponse({ type: BranchOpeningHoursResponseDto })
  @ApiNotFoundResponse({ description: 'Branch not found.' })
  getOpeningHours(
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
  ): Promise<BranchOpeningHoursResponseDto> {
    return this.branches.getOpeningHours(businessId, branchId);
  }

  @Put(':branchId/opening-hours')
  @BusinessRoles(BusinessRole.OWNER, BusinessRole.MANAGER)
  @ApiOperation({
    summary: 'Replace all branch opening intervals. OWNER or MANAGER.',
    description:
      'Multiple intervals per day are allowed. Intervals on the same day must not overlap. ' +
      'Day of week uses ISO numbering: 1 = Monday, 7 = Sunday.',
  })
  @ApiParam({ name: 'businessId', format: 'uuid' })
  @ApiParam({ name: 'branchId', format: 'uuid' })
  @ApiOkResponse({ type: BranchOpeningHoursResponseDto })
  @ApiBadRequestResponse({ description: 'Validation failed, or closing time is not after opening time.' })
  @ApiConflictResponse({ description: 'Opening intervals overlap on the same day.' })
  @ApiNotFoundResponse({ description: 'Branch not found.' })
  setOpeningHours(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Body() dto: SetOpeningHoursDto,
    @Req() request: RequestWithContext,
  ): Promise<BranchOpeningHoursResponseDto> {
    return this.branches.setOpeningHours(user.id, businessId, branchId, dto, extractRequestMeta(request));
  }

  @Get(':branchId/holidays')
  @ApiOperation({ summary: 'List branch holidays and closed dates.' })
  @ApiParam({ name: 'businessId', format: 'uuid' })
  @ApiParam({ name: 'branchId', format: 'uuid' })
  @ApiOkResponse({ type: BranchHolidayListResponseDto })
  @ApiNotFoundResponse({ description: 'Branch not found.' })
  listHolidays(
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
  ): Promise<BranchHolidayListResponseDto> {
    return this.branches.listHolidays(businessId, branchId);
  }

  @Post(':branchId/holidays')
  @BusinessRoles(BusinessRole.OWNER, BusinessRole.MANAGER)
  @ApiOperation({ summary: 'Add a branch holiday or closed date. OWNER or MANAGER.' })
  @ApiParam({ name: 'businessId', format: 'uuid' })
  @ApiParam({ name: 'branchId', format: 'uuid' })
  @ApiCreatedResponse({ type: BranchHolidayEnvelopeDto })
  @ApiBadRequestResponse({ description: 'Validation failed, or invalid calendar date.' })
  @ApiConflictResponse({ description: 'A holiday already exists on that date for this branch.' })
  @ApiNotFoundResponse({ description: 'Branch not found.' })
  @ApiUnprocessableEntityResponse({ description: 'Not used for this route.' })
  addHoliday(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Body() dto: CreateBranchHolidayDto,
    @Req() request: RequestWithContext,
  ): Promise<BranchHolidayEnvelopeDto> {
    return this.branches.addHoliday(user.id, businessId, branchId, dto, extractRequestMeta(request));
  }

  @Delete(':branchId/holidays/:holidayId')
  @HttpCode(204)
  @BusinessRoles(BusinessRole.OWNER, BusinessRole.MANAGER)
  @ApiOperation({ summary: 'Remove a branch holiday. OWNER or MANAGER.' })
  @ApiParam({ name: 'businessId', format: 'uuid' })
  @ApiParam({ name: 'branchId', format: 'uuid' })
  @ApiParam({ name: 'holidayId', format: 'uuid' })
  @ApiNoContentResponse({ description: 'Holiday removed.' })
  @ApiNotFoundResponse({ description: 'Branch or holiday not found.' })
  async removeHoliday(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Param('holidayId', ParseUUIDPipe) holidayId: string,
    @Req() request: RequestWithContext,
  ): Promise<void> {
    await this.branches.removeHoliday(user.id, businessId, branchId, holidayId, extractRequestMeta(request));
  }
}
