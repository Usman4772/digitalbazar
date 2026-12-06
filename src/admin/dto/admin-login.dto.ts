import { IsString, MinLength } from 'class-validator';

export class AdminLoginDto {
  @IsString()
  @MinLength(10)
  phone: string;

  @IsString()
  @MinLength(4)
  password: string;
}
