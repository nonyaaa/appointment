import { ApiProperty } from '@nestjs/swagger';

export class BranchOpeningHourResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ minimum: 1, maximum: 7, description: 'ISO weekday: 1 = Monday, 7 = Sunday.' })
  dayOfWeek!: number;

  @ApiProperty({ example: '09:00' })
  opensAt!: string;

  @ApiProperty({ example: '17:00' })
  closesAt!: string;
}

export class BranchHolidayResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: '2026-01-07' })
  date!: string;

  @ApiProperty({ nullable: true, type: String })
  name!: string | null;
}

export class BranchResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  businessId!: string;

  @ApiProperty({ example: 'Bole Main Branch' })
  name!: string;

  @ApiProperty({ nullable: true, type: String })
  address!: string | null;

  @ApiProperty({ example: 'Africa/Addis_Ababa' })
  timezone!: string;

  @ApiProperty()
  isActive!: boolean;

  @ApiProperty({ type: [BranchOpeningHourResponseDto] })
  openingHours!: BranchOpeningHourResponseDto[];

  @ApiProperty({ type: [BranchHolidayResponseDto] })
  holidays!: BranchHolidayResponseDto[];

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  @ApiProperty({ format: 'date-time' })
  updatedAt!: string;
}

export class BranchEnvelopeDto {
  @ApiProperty({ type: BranchResponseDto })
  branch!: BranchResponseDto;
}

export class BranchListResponseDto {
  @ApiProperty({ type: [BranchResponseDto] })
  branches!: BranchResponseDto[];
}

export class BranchOpeningHoursResponseDto {
  @ApiProperty({ type: [BranchOpeningHourResponseDto] })
  intervals!: BranchOpeningHourResponseDto[];
}

export class BranchHolidayEnvelopeDto {
  @ApiProperty({ type: BranchHolidayResponseDto })
  holiday!: BranchHolidayResponseDto;
}

export class BranchHolidayListResponseDto {
  @ApiProperty({ type: [BranchHolidayResponseDto] })
  holidays!: BranchHolidayResponseDto[];
}
