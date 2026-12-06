import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';

export class UpdateBusinessSettingsDto {
  /** Flat delivery fee in PKR charged once per business order. 0 = free. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100000)
  deliveryFee?: number;
}
