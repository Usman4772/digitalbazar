import { IsEnum } from 'class-validator';
import { BusinessOrderStatus } from '../schemas/business-order.schema.js';

export class UpdateOrderStatusDto {
  @IsEnum(BusinessOrderStatus)
  status: BusinessOrderStatus;
}
