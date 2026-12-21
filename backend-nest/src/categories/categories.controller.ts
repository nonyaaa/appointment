import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiProperty, ApiTags } from '@nestjs/swagger';
import { Public } from '../common/decorators/public.decorator.js';
import { CategoriesService } from './categories.service.js';

export class CategoryResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Health' })
  name!: string;

  @ApiProperty({ example: 'health' })
  slug!: string;
}

export class CategoryListResponseDto {
  @ApiProperty({ type: [CategoryResponseDto] })
  categories!: CategoryResponseDto[];
}

@ApiTags('Categories')
@Public()
@Controller('categories')
export class CategoriesController {
  constructor(private readonly categories: CategoriesService) {}

  @Get()
  @ApiOkResponse({ type: CategoryListResponseDto, description: 'List of business categories.' })
  async list(): Promise<CategoryListResponseDto> {
    return { categories: await this.categories.list() };
  }
}
