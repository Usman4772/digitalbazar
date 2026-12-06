import { Controller, Get, Query } from '@nestjs/common';
import { GeocodeService } from './geocode.service.js';

@Controller('geocode')
export class GeocodeController {
  constructor(private readonly geocodeService: GeocodeService) {}

  @Get('search')
  search(@Query('q') q?: string) {
    return this.geocodeService.search(q ?? '');
  }

  @Get('reverse')
  reverse(@Query('lat') lat?: string, @Query('lng') lng?: string) {
    return this.geocodeService.reverse(lat, lng);
  }
}
