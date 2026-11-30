import { IsString, IsNotEmpty, IsOptional, IsNumber, IsBoolean } from 'class-validator';

export class CreateBookDto {
  @IsString()
  @IsNotEmpty()
  title: string;

  @IsString()
  @IsOptional()
  author?: string;

  @IsString()
  @IsOptional()
  isbn?: string;

  @IsString()
  @IsOptional()
  category?: string;

  @IsString()
  @IsOptional()
  publisher?: string;

  @IsNumber()
  @IsOptional()
  copiesTotal?: number;

  @IsBoolean()
  @IsOptional()
  isEbook?: boolean;

  @IsString()
  @IsOptional()
  ebookUrl?: string;
}

export class IssueBookDto {
  @IsString()
  @IsNotEmpty()
  bookId: string;

  @IsString()
  @IsNotEmpty()
  studentId: string;

  @IsString()
  @IsOptional()
  dueDate?: string;
}

export class SaveReadingProgressDto {
  @IsString()
  @IsOptional()
  bookId?: string;

  @IsString()
  @IsOptional()
  book_id?: string;

  @IsString()
  @IsOptional()
  bookTitle?: string;

  @IsString()
  @IsOptional()
  title?: string;

  @IsString()
  @IsOptional()
  bookAuthor?: string;

  @IsString()
  @IsOptional()
  author?: string;

  @IsString()
  @IsOptional()
  coverUrl?: string;

  @IsString()
  @IsOptional()
  cover_url?: string;

  @IsString()
  @IsOptional()
  pdfUrl?: string;

  @IsString()
  @IsOptional()
  pdf_url?: string;

  @IsNumber()
  @IsOptional()
  lastPageRead?: number;

  @IsNumber()
  @IsOptional()
  last_page_read?: number;

  @IsNumber()
  @IsOptional()
  totalPages?: number;

  @IsNumber()
  @IsOptional()
  total_pages?: number;

  @IsNumber()
  @IsOptional()
  percentageRead?: number;

  @IsNumber()
  @IsOptional()
  percentage_read?: number;

  @IsBoolean()
  @IsOptional()
  isCompleted?: boolean;

  @IsBoolean()
  @IsOptional()
  is_completed?: boolean;

  @IsNumber()
  @IsOptional()
  readingTimeSeconds?: number;

  @IsNumber()
  @IsOptional()
  reading_time_seconds?: number;

  @IsNumber()
  @IsOptional()
  scrollPosition?: number;

  @IsNumber()
  @IsOptional()
  scroll_position?: number;

  @IsOptional()
  bookmarks?: any[];

  @IsString()
  @IsOptional()
  lastLocationDescription?: string;

  @IsString()
  @IsOptional()
  last_location_description?: string;

  // Compatibility fields from BookReaderModal (ignored by controller in favor of JWT/tenant)
  @IsOptional()
  userId?: string;

  @IsOptional()
  userRole?: string;

  @IsOptional()
  userName?: string;

  @IsOptional()
  tenantSlug?: string;

  @IsOptional()
  tenant?: string;
}

export class DigitalBookItemDto {
  @IsString()
  @IsNotEmpty()
  ttl_id: string;

  @IsString()
  @IsOptional()
  titleid?: string;

  @IsString()
  @IsNotEmpty()
  title: string;

  @IsString()
  @IsOptional()
  author?: string;

  @IsString()
  @IsOptional()
  isbn?: string;

  @IsString()
  @IsOptional()
  category?: string;

  @IsString()
  @IsOptional()
  publisher?: string;

  @IsString()
  @IsOptional()
  cover_url?: string;

  @IsString()
  @IsOptional()
  pdf_url?: string;

  @IsString()
  @IsOptional()
  external_link?: string;

  @IsBoolean()
  @IsOptional()
  has_digital_media?: boolean;

  @IsString()
  @IsOptional()
  raw_cover?: string;

  @IsString()
  @IsOptional()
  raw_pdf?: string;

  @IsString()
  @IsOptional()
  raw_link?: string;

  @IsString()
  @IsOptional()
  colg_cd?: string;
}

export class BulkUpsertDigitalBooksDto {
  @IsOptional()
  books: DigitalBookItemDto[];

  @IsString()
  @IsOptional()
  colg_cd?: string;
}

export class SyncDigitalBooksDto {
  @IsString()
  @IsOptional()
  searchvalue?: string;

  @IsString()
  @IsOptional()
  colg?: string;

  @IsString()
  @IsOptional()
  colg_cd?: string;
}

export class QueryBooksDto {
  @IsString()
  @IsOptional()
  q?: string;

  @IsString()
  @IsOptional()
  search?: string;

  @IsOptional()
  digitalOnly?: string | boolean;

  @IsString()
  @IsOptional()
  colg_cd?: string;

  @IsOptional()
  limit?: number | string;

  @IsOptional()
  offset?: number | string;
}


