import { ApiProperty } from '@nestjs/swagger';
import { ResourceCapacityMode } from '../../generated/prisma/enums.js';

export class ResourceServiceBranchSummaryDto {
  @ApiProperty({ format: 'uuid' })
  serviceId!: string;

  @ApiProperty({ format: 'uuid' })
  branchId!: string;
}

export class ResourceResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  businessId!: string;

  @ApiProperty({ format: 'uuid' })
  branchId!: string;

  @ApiProperty({ example: 'Treatment Room 1' })
  name!: string;

  @ApiProperty({ example: 'room' })
  type!: string;

  @ApiProperty({ enum: Object.values(ResourceCapacityMode) })
  capacityMode!: ResourceCapacityMode;

  @ApiProperty({ example: 1 })
  capacity!: number;

  @ApiProperty()
  isActive!: boolean;

  @ApiProperty({ type: [ResourceServiceBranchSummaryDto] })
  serviceBranches!: ResourceServiceBranchSummaryDto[];

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  @ApiProperty({ format: 'date-time' })
  updatedAt!: string;
}

export class ResourceEnvelopeDto {
  @ApiProperty({ type: ResourceResponseDto })
  resource!: ResourceResponseDto;
}

export class ResourceListResponseDto {
  @ApiProperty({ type: [ResourceResponseDto] })
  resources!: ResourceResponseDto[];
}

export class ResourceServiceBranchEnvelopeDto {
  @ApiProperty({ type: ResourceServiceBranchSummaryDto })
  assignment!: ResourceServiceBranchSummaryDto;
}

export class ResourceServiceBranchListResponseDto {
  @ApiProperty({ type: [ResourceServiceBranchSummaryDto] })
  assignments!: ResourceServiceBranchSummaryDto[];
}
