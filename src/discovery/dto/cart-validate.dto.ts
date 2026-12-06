import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsInt,
  IsMongoId,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';

export class CartLineDto {
  @IsMongoId()
  productId: string;

  /** The size-row `_id` inside a color variant. */
  @IsMongoId()
  variantId: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  qty: number;
}

export class CartValidateDto {
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => CartLineDto)
  items: CartLineDto[];
}
