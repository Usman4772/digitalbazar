import { Transform, Type } from 'class-transformer';
import {
  IsMongoId,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

function toOptionalNumber({ value }: { value: unknown }) {
  if (value === '' || value == null) return undefined;
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : value;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return undefined;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : value;
  }
  return value;
}

function toOptionalString({ value }: { value: unknown }) {
  if (value == null) return undefined;
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed ? trimmed : undefined;
}

export class RegisterBusinessDto {
  @IsString()
  @Matches(/^(03\d{9}|\+?92\d{10})$/, {
    message:
      'Enter a valid 11-digit Pakistani mobile number (e.g. 03001234567)',
  })
  phone: string;

  @IsString()
  @MinLength(6)
  password: string;

  @IsOptional()
  @IsString()
  @MinLength(2)
  partnerName?: string;

  @IsString()
  @MinLength(2)
  businessName: string;

  @IsMongoId()
  categoryId: string;

  @IsString()
  @MinLength(2)
  city: string;

  @IsOptional()
  @Transform(toOptionalString)
  @IsString()
  @MaxLength(2000)
  description?: string;

  @IsOptional()
  @Transform(toOptionalString)
  @IsString()
  @MaxLength(400)
  address?: string;

  @IsOptional()
  @Transform(toOptionalNumber)
  @Type(() => Number)
  @IsNumber()
  @Min(-90)
  @Max(90)
  lat?: number;

  @IsOptional()
  @Transform(toOptionalNumber)
  @Type(() => Number)
  @IsNumber()
  @Min(-180)
  @Max(180)
  lng?: number;
}
