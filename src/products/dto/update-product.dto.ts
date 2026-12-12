import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';
import {
  MAX_OPTION_LABEL_LENGTH,
  OPTION_SCHEME_IDS,
  type OptionSchemeId,
} from '../option-schemes.js';
import { ColorVariantDto, parseColorVariants } from './create-product.dto.js';

export class UpdateProductDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(600)
  description?: string;

  @IsOptional()
  @Transform(parseColorVariants)
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(12)
  @ValidateNested({ each: true })
  @Type(() => ColorVariantDto)
  colorVariants?: ColorVariantDto[];

  @IsOptional()
  @IsString()
  @MaxLength(40)
  category?: string;

  @IsOptional()
  @IsIn(OPTION_SCHEME_IDS)
  optionScheme?: OptionSchemeId;

  @IsOptional()
  @IsString()
  @MaxLength(MAX_OPTION_LABEL_LENGTH)
  optionLabel?: string;
}
