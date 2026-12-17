import {
  IsDateString, IsString, IsOptional,
  IsArray, ValidateNested, IsEnum, ArrayMinSize, IsBoolean,
  IsNotEmpty, IsIn,
} from 'class-validator';
import { Type, Transform } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export enum AttendanceStatus {
  PRESENT = 'PRESENT',
  ABSENT = 'ABSENT',
  LATE = 'LATE',
  EXCUSED = 'EXCUSED',
}

export class AttendanceEntryDto {
  @ApiProperty({ description: 'Student UUID or registration/enrollment number' })
  @IsString()
  @IsNotEmpty()
  studentId: string; // Accepts UUID or any student identifier string

  @ApiProperty({ enum: AttendanceStatus })
  @IsEnum(AttendanceStatus)
  status: AttendanceStatus;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  remarks?: string;

  @ApiPropertyOptional({ description: 'Leave Type ID if status is EXCUSED' })
  @IsOptional()
  @IsString()
  leaveTypeId?: string;

  @ApiPropertyOptional({ description: 'Whether session is excused from denominator' })
  @IsOptional()
  @IsBoolean()
  isExcused?: boolean;
}

export class CreateSessionDto {
  @ApiPropertyOptional({ description: 'Optional session ID for updating an existing session' })
  @IsOptional()
  @IsString()
  sessionId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  offeringId?: string;

  @ApiPropertyOptional({ description: 'Subject UUID or subject_cd numeric code — optional; auto-resolved from timetableSlotId if absent' })
  @IsOptional()
  @IsString()
  subjectId?: string;

  @ApiPropertyOptional({ description: 'Subject numeric code (e.g. "87659") per RestrictAPI.md' })
  @IsOptional()
  @IsString()
  subjectCd?: string;

  @ApiPropertyOptional({ description: 'Batch UUID or batch_cd numeric code (e.g. "2", "2025") per RestrictAPI.md' })
  @IsOptional()
  @IsString()
  batchId?: string;

  @ApiPropertyOptional({ description: 'Batch numeric code (e.g. "17", "2025") per RestrictAPI.md' })
  @IsOptional()
  @IsString()
  batchCd?: string;

  @ApiProperty({ example: '2025-09-23' })
  @IsDateString()
  sessionDate: string;

  @ApiPropertyOptional({ example: 'THEORY', enum: ['THEORY', 'PRACTICAL', 'TUTORIAL', 'LECTURE', 'LAB', 'SDL'] })
  @IsOptional()
  @IsString()
  sessionType?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  topicCovered?: string;

  @ApiPropertyOptional({ description: 'UUID of the timetable slot this session belongs to' })
  @IsOptional()
  @IsString()
  timetableSlotId?: string;

  @ApiPropertyOptional({ description: 'Group ID for practical/clinical/community sessions' })
  @IsOptional()
  @IsString()
  groupId?: string;

  @ApiPropertyOptional({ description: 'Group type e.g. PRACTICAL, CLINICAL, COMMUNITY' })
  @IsOptional()
  @IsString()
  groupType?: string;

  @ApiPropertyOptional({ description: 'Section ID for theory sessions' })
  @IsOptional()
  @IsString()
  sectionId?: string;

  @ApiPropertyOptional({ description: 'Phase ID for medical/professional courses' })
  @IsOptional()
  @IsString()
  phaseId?: string;

  @ApiProperty({ type: [AttendanceEntryDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => AttendanceEntryDto)
  records: AttendanceEntryDto[];
}

export class UpdateRecordDto {
  @ApiProperty({ enum: AttendanceStatus })
  @IsEnum(AttendanceStatus)
  status: AttendanceStatus;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  remarks?: string;
}

export class AttendanceQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  studentId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  subjectId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  batchId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  fromDate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  toDate?: string;
}

export class BulkAttendanceScopeDto {
  @ApiPropertyOptional({ description: 'Single tenant slug (SuperAdmin only; ignored/enforced for College Admin)' })
  @IsOptional()
  @IsString()
  tenant?: string;

  @ApiPropertyOptional({ description: 'Explicit college slug for particular college scoping' })
  @IsOptional()
  @IsString()
  collegeSlug?: string;

  @ApiPropertyOptional({ description: 'Explicit college code for audit/label verification' })
  @IsOptional()
  @IsString()
  collegeCode?: string;

  @ApiProperty({ description: 'Course code or UUID' })
  @IsString()
  @IsNotEmpty()
  courseCd: string;

  @ApiProperty({ description: 'Branch/Department ID or code' })
  @IsString()
  @IsNotEmpty()
  branchCd: string;

  @ApiProperty({ description: 'Batch ID, batch_cd, or batch year' })
  @IsString()
  @IsNotEmpty()
  batchId: string;

  @ApiProperty({ description: 'Target semester number (e.g. "1".."8")' })
  @IsString()
  @IsNotEmpty()
  semester: string;

  @ApiPropertyOptional({ description: 'Section code/name or ALL' })
  @IsOptional()
  @IsString()
  section?: string;

  @ApiPropertyOptional({ description: 'Optional subject UUID or ALL' })
  @IsOptional()
  @IsString()
  subjectId?: string;

  @ApiProperty({ example: '2026-01-01' })
  @IsDateString()
  fromDate: string;

  @ApiProperty({ example: '2026-06-30' })
  @IsDateString()
  toDate: string;

  @ApiPropertyOptional({ enum: ['EXCEL_IMPORT', 'MANUAL_ONLY', 'ALL'], default: 'EXCEL_IMPORT' })
  @IsOptional()
  @IsIn(['EXCEL_IMPORT', 'MANUAL_ONLY', 'ALL'])
  sourceFilter?: 'EXCEL_IMPORT' | 'MANUAL_ONLY' | 'ALL';

  @ApiPropertyOptional({ description: 'Explicit confirmation flag required when executing deletion' })
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  confirm?: boolean;
}
