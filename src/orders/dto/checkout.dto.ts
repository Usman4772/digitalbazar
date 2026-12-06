import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEmail,
  IsInt,
  IsMongoId,
  IsNumber,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';

export class CheckoutContactDto {
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  fullName: string;

  @IsString()
  @Matches(/^(03\d{9}|\+?92\d{10})$/, {
    message: 'Enter a valid 11-digit Pakistani mobile number (e.g. 03001234567)',
  })
  phone: string;

  @IsOptional()
  @IsEmail()
  @MaxLength(120)
  email?: string;
}

export class CheckoutLocationDto {
  @Type(() => Number)
  @IsNumber()
  @Min(-90)
  @Max(90)
  lat: number;

  @Type(() => Number)
  @IsNumber()
  @Min(-180)
  @Max(180)
  lng: number;
}

export class CheckoutAddressDto {
  @IsString()
  @MinLength(5)
  @MaxLength(200)
  line1: string;

  @IsString()
  @MinLength(2)
  @MaxLength(100)
  area: string;

  @IsString()
  @MinLength(2)
  @MaxLength(60)
  city: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  notes?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => CheckoutLocationDto)
  location?: CheckoutLocationDto;
}

export class CheckoutItemDto {
  @IsMongoId()
  productId: string;

  @IsMongoId()
  variantId: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  qty: number;
}

export class CheckoutDto {
  @ValidateNested()
  @Type(() => CheckoutContactDto)
  contact: CheckoutContactDto;

  @ValidateNested()
  @Type(() => CheckoutAddressDto)
  shippingAddress: CheckoutAddressDto;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => CheckoutItemDto)
  items: CheckoutItemDto[];

  /** Client-generated UUID; repeating a submit returns the same checkout. */
  @IsString()
  @Length(8, 100)
  idempotencyKey: string;
}
