import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { Public } from '../common/decorators/public.decorator.js';
import { PublicService } from './public.service.js';
import { AvailabilityQueryDto, AvailabilityResponseDto } from '../availability/dto/availability.dto.js';

@ApiTags('Public catalog')
@Public()
@Controller('public')
export class PublicController {
  constructor(private readonly publicService: PublicService) {}

  @Get('businesses')
  @ApiOperation({ summary: 'List published businesses for the public catalog.' })
  @ApiQuery({ name: 'categoryId', required: false })
  @ApiQuery({ name: 'category', required: false, description: 'Category slug.' })
  @ApiQuery({ name: 'q', required: false, description: 'Search by business or category name.' })
  async listBusinesses(
    @Query('categoryId') categoryId?: string,
    @Query('category') category?: string,
    @Query('q') search?: string,
  ) {
    return this.publicService.listBusinesses({
      categoryId,
      categorySlug: category,
      search,
    });
  }

  @Get('businesses/:businessId')
  @ApiOperation({ summary: 'Get a published business with its active branches.' })
  @ApiParam({ name: 'businessId', format: 'uuid' })
  @ApiOkResponse({ description: 'Published business and branches.' })
  @ApiNotFoundResponse({ description: 'Business not found or not published.' })
  async getBusiness(@Param('businessId', ParseUUIDPipe) businessId: string) {
    return this.publicService.getBusiness(businessId);
  }

  @Get('businesses/:businessId/branches')
  @ApiOperation({ summary: 'List active branches of a published business.' })
  @ApiParam({ name: 'businessId', format: 'uuid' })
  async listBranches(@Param('businessId', ParseUUIDPipe) businessId: string) {
    return this.publicService.listBranches(businessId);
  }

  @Get('businesses/:businessId/branches/:branchId/services')
  @ApiOperation({ summary: 'List active services available at a branch of a published business.' })
  @ApiParam({ name: 'businessId', format: 'uuid' })
  @ApiParam({ name: 'branchId', format: 'uuid' })
  async listBranchServices(
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
  ) {
    return this.publicService.listBranchServices(businessId, branchId);
  }

  @Get('businesses/:businessId/availability')
  @ApiOperation({ summary: 'Get availability for a published business.' })
  @ApiParam({ name: 'businessId', format: 'uuid' })
  async getAvailability(
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Query() query: AvailabilityQueryDto,
  ): Promise<AvailabilityResponseDto> {
    return this.publicService.getAvailability(businessId, query);
  }
}
