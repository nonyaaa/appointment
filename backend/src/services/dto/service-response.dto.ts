import { ApiProperty } from '@nestjs/swagger';

export class ServiceResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  businessId!: string;

  @ApiProperty({ example: 'Haircut' })
  name!: string;

  @ApiProperty({ nullable: true, type: String })
  description!: string | null;

  @ApiProperty({ example: 45 })
  durationMinutes!: number;

  @ApiProperty({ example: 5 })
  preBufferMinutes!: number;

  @ApiProperty({ example: 10 })
  postBufferMinutes!: number;

  @ApiProperty({ example: 25000, description: 'Price in minor currency units.' })
  priceAmount!: number;

  @ApiProperty({ example: 'ETB' })
  currency!: string;

  @ApiProperty()
  isActive!: boolean;

  @ApiProperty({ type: [String], format: 'uuid', description: 'Branches where this service is bookable.' })
  branchIds!: string[];

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  @ApiProperty({ format: 'date-time' })
  updatedAt!: string;
}

export class ServiceEnvelopeDto {
  @ApiProperty({ type: ServiceResponseDto })
  service!: ServiceResponseDto;
}

export class ServiceListResponseDto {
  @ApiProperty({ type: [ServiceResponseDto] })
  services!: ServiceResponseDto[];
}

export class ServiceBranchSummaryDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty()
  isActive!: boolean;
}

export class ServiceBranchesResponseDto {
  @ApiProperty({ type: [ServiceBranchSummaryDto] })
  branches!: ServiceBranchSummaryDto[];

  @ApiProperty({ type: [String], format: 'uuid' })
  branchIds!: string[];
}
