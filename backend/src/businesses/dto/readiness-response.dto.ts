import { ApiProperty } from '@nestjs/swagger';

export class ReadinessCheckDto {
  @ApiProperty({
    enum: [
      'ACTIVE_BRANCH',
      'BRANCH_OPENING_HOURS',
      'ACTIVE_SERVICE_ASSIGNED',
      'QUALIFIED_ACTIVE_STAFF',
      'STAFF_WORKING_HOURS',
    ],
  })
  code!: string;

  @ApiProperty()
  ready!: boolean;

  @ApiProperty()
  message!: string;
}

export class BranchReadinessDto {
  @ApiProperty({ format: 'uuid' })
  branchId!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty()
  timezone!: string;

  @ApiProperty()
  ready!: boolean;

  @ApiProperty({ type: [String] })
  missing!: string[];

  @ApiProperty({ type: [ReadinessCheckDto] })
  checks!: ReadinessCheckDto[];
}

export class BusinessReadinessResponseDto {
  @ApiProperty({ format: 'uuid' })
  businessId!: string;

  @ApiProperty()
  ready!: boolean;

  @ApiProperty({ format: 'uuid', nullable: true, type: String })
  bestBranchId!: string | null;

  @ApiProperty({
    type: [String],
    example: ['BRANCH_OPENING_HOURS', 'QUALIFIED_ACTIVE_STAFF'],
    description: 'What is missing on the closest branch (or all checks when no active branch exists).',
  })
  missing!: string[];

  @ApiProperty({ type: [ReadinessCheckDto] })
  checks!: ReadinessCheckDto[];

  @ApiProperty({ type: [BranchReadinessDto] })
  branches!: BranchReadinessDto[];
}
