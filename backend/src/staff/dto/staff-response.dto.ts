import { ApiProperty } from '@nestjs/swagger';

export class StaffResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  businessId!: string;

  @ApiProperty({ format: 'uuid', nullable: true, type: String })
  userId!: string | null;

  @ApiProperty({ example: 'Sara Bekele' })
  name!: string;

  @ApiProperty({ nullable: true, type: String })
  email!: string | null;

  @ApiProperty({ nullable: true, type: String })
  phone!: string | null;

  @ApiProperty({ nullable: true, type: String })
  title!: string | null;

  @ApiProperty()
  isActive!: boolean;

  @ApiProperty({ type: [String], format: 'uuid' })
  branchIds!: string[];

  @ApiProperty({ type: [String], format: 'uuid', description: 'Services this staff member is qualified for.' })
  serviceIds!: string[];

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  @ApiProperty({ format: 'date-time' })
  updatedAt!: string;
}

export class StaffEnvelopeDto {
  @ApiProperty({ type: StaffResponseDto })
  staff!: StaffResponseDto;
}

export class StaffListResponseDto {
  @ApiProperty({ type: [StaffResponseDto] })
  staff!: StaffResponseDto[];
}

export class StaffWorkingHourResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  branchId!: string;

  @ApiProperty({ minimum: 1, maximum: 7 })
  dayOfWeek!: number;

  @ApiProperty({ example: '09:00' })
  startTime!: string;

  @ApiProperty({ example: '17:00' })
  endTime!: string;
}

export class StaffWorkingHourEnvelopeDto {
  @ApiProperty({ type: StaffWorkingHourResponseDto })
  workingHour!: StaffWorkingHourResponseDto;
}

export class StaffWorkingHourListResponseDto {
  @ApiProperty({ type: [StaffWorkingHourResponseDto] })
  workingHours!: StaffWorkingHourResponseDto[];
}

export class StaffBreakResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  branchId!: string;

  @ApiProperty({ minimum: 1, maximum: 7 })
  dayOfWeek!: number;

  @ApiProperty({ example: '12:00' })
  startTime!: string;

  @ApiProperty({ example: '12:30' })
  endTime!: string;

  @ApiProperty({ nullable: true, type: String })
  name!: string | null;
}

export class StaffBreakEnvelopeDto {
  @ApiProperty({ type: StaffBreakResponseDto })
  break!: StaffBreakResponseDto;
}

export class StaffBreakListResponseDto {
  @ApiProperty({ type: [StaffBreakResponseDto] })
  breaks!: StaffBreakResponseDto[];
}

export class StaffTimeOffResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  branchId!: string;

  @ApiProperty({ format: 'date-time', description: 'UTC instant.' })
  startsAt!: string;

  @ApiProperty({ format: 'date-time', description: 'UTC instant.' })
  endsAt!: string;

  @ApiProperty({ nullable: true, type: String })
  reason!: string | null;
}

export class StaffTimeOffEnvelopeDto {
  @ApiProperty({ type: StaffTimeOffResponseDto })
  timeOff!: StaffTimeOffResponseDto;
}

export class StaffTimeOffListResponseDto {
  @ApiProperty({ type: [StaffTimeOffResponseDto] })
  timeOff!: StaffTimeOffResponseDto[];
}
