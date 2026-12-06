import { plainToInstance, Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsDate,
  IsEnum,
  IsInt,
  IsMongoId,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { PRODUCT_SIZES, type ProductSize } from '../product-sizes.js';
import { DiscountType } from '../schemas/product.schema.js';

export class VariantSizeDto {
  /** Existing size row id (keeps the variant id stable on edit). */
  @IsOptional()
  @IsMongoId()
  _id?: string;

  @IsString()
  size: ProductSize;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  stock: number;
}

export class ColorVariantDto {
  /** Existing color variant id when editing. */
  @IsOptional()
  @IsMongoId()
  _id?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  color?: string | null;

  @IsOptional()
  @IsString()
  @Matches(/^#[0-9a-fA-F]{6}$/, { message: 'Color hex must look like #A1B2C3' })
  hex?: string | null;

  @Type(() => Number)
  @IsNumber()
  @Min(0)
  price: number;

  @IsOptional()
  @IsEnum(DiscountType)
  discountType?: DiscountType;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  discountValue?: number;

  /** ISO datetime when the discount ends. Optional — omit for open-ended offers. */
  @IsOptional()
  @ValidateIf(
    (_o, value) => value !== null && value !== undefined && value !== '',
  )
  @Type(() => Date)
  @IsDate({ message: 'discountEndsAt must be a valid date' })
  discountEndsAt?: Date | null;

  @Type(() => Number)
  @IsNumber()
  @Min(0)
  costPrice: number;

  /** Already-uploaded image URLs to keep for this color. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(5)
  @IsString({ each: true })
  keepImages?: string[];

  /**
   * How many new files were uploaded for this color. Files are sent as
   * `variantImages_<index>` multipart fields.
   */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(5)
  newImageCount?: number;

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => VariantSizeDto)
  sizes: VariantSizeDto[];
}

/** colorVariants arrives as a JSON string inside multipart/form-data. */
export function parseColorVariants({ value }: { value: unknown }) {
  if (value === undefined || value === null || value === '') return undefined;
  let parsed: unknown = value;
  if (typeof value === 'string') {
    try {
      parsed = JSON.parse(value) as unknown;
    } catch {
      return value;
    }
  }
  if (!Array.isArray(parsed)) return parsed;
  return plainToInstance(ColorVariantDto, parsed as object[]);
}

export class CreateProductDto {
  @IsString()
  @MinLength(2)
  businessId: string;

  @IsString()
  @MinLength(2)
  name: string;

  @IsString()
  @MinLength(10)
  description: string;

  @Transform(parseColorVariants)
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(12)
  @ValidateNested({ each: true })
  @Type(() => ColorVariantDto)
  colorVariants: ColorVariantDto[];
}

export { PRODUCT_SIZES };
