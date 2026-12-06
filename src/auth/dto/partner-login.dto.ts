import { IsString, Matches, MinLength } from 'class-validator';

export class PartnerLoginDto {
  @IsString()
  @Matches(/^(03\d{9}|\+?92\d{10})$/, {
    message:
      'Enter a valid 11-digit Pakistani mobile number (e.g. 03001234567)',
  })
  phone: string;

  @IsString()
  @MinLength(6)
  password: string;
}
