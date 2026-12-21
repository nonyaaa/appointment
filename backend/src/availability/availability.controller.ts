import { Controller, Get, Param, ParseUUIDPipe, Query, UseGuards } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { BusinessMemberGuard } from '../common/guards/business-member.guard.js';
import { BusinessRolesGuard } from '../common/guards/business-roles.guard.js';
import { AvailabilityService } from './availability.service.js';
import { AvailabilityQueryDto, AvailabilityResponseDto } from './dto/availability.dto.js';

@ApiTags('Availability')
@ApiBearerAuth('access-token')
@Controller('businesses/:businessId/availability')
@UseGuards(BusinessMemberGuard, BusinessRolesGuard)
export class AvailabilityController {
  constructor(private readonly availability: AvailabilityService) {}

  @Get()
  @ApiOperation({
    summary: 'Calculate appointment availability. Any business member.',
    description:
      'Returns UTC start instants and branch-local labels for a maximum range of 31 local days. ' +
      'Uses branch opening hours, holidays, service duration and buffers, service-branch assignment, ' +
      'staff branch assignment, qualifications, weekly working hours, recurring breaks, UTC time off, ' +
      'confirmed appointments (including buffers), and exclusive-resource allocations. Shared-capacity limits are not enforced in Phase 1.',
  })
  @ApiParam({ name: 'businessId', format: 'uuid' })
  @ApiOkResponse({ type: AvailabilityResponseDto })
  @ApiBadRequestResponse({ description: 'Invalid filters or date range longer than 31 days.' })
  @ApiUnauthorizedResponse({ description: 'Authentication required.' })
  @ApiNotFoundResponse({ description: 'Business, branch, service, or staff member not found.' })
  getAvailability(
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Query() query: AvailabilityQueryDto,
  ): Promise<AvailabilityResponseDto> {
    return this.availability.getAvailability(businessId, query);
  }
}
