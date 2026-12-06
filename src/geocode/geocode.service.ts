import { BadRequestException, Injectable, Logger } from '@nestjs/common';

const NOMINATIM_BASE = 'https://nominatim.openstreetmap.org';
const USER_AGENT = 'SabAikJaga/1.0';
const REQUEST_GAP_MS = 1100;
const TIMEOUT_MS = 8000;

export type GeocodeItem = {
  displayName: string;
  address: string;
  lat: number;
  lng: number;
};

type NominatimAddress = {
  shop?: string;
  amenity?: string;
  building?: string;
  road?: string;
  pedestrian?: string;
  neighbourhood?: string;
  suburb?: string;
  village?: string;
  town?: string;
  city?: string;
  county?: string;
  state?: string;
  postcode?: string;
  country?: string;
};

type NominatimSearchResult = {
  display_name?: string;
  lat?: string;
  lon?: string;
  address?: NominatimAddress;
};

type NominatimReverseResult = NominatimSearchResult & {
  error?: string;
};

@Injectable()
export class GeocodeService {
  private readonly logger = new Logger(GeocodeService.name);
  private chain: Promise<void> = Promise.resolve();
  private lastRequestAt = 0;

  async search(query: string): Promise<{ items: GeocodeItem[] }> {
    const q = query.trim();
    if (q.length < 2) {
      return { items: [] };
    }

    try {
      let items = await this.nominatimSearch(q, true);
      if (!items.length) {
        items = await this.nominatimSearch(q, false);
      }
      return { items };
    } catch (error) {
      this.logger.warn(
        `Nominatim search failed: ${error instanceof Error ? error.message : 'unknown error'}`,
      );
      return { items: [] };
    }
  }

  async reverse(latRaw?: string, lngRaw?: string): Promise<{ item: GeocodeItem | null }> {
    const lat = Number(latRaw);
    const lng = Number(lngRaw);
    if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
      throw new BadRequestException('Latitude must be between -90 and 90');
    }
    if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
      throw new BadRequestException('Longitude must be between -180 and 180');
    }

    try {
      const data = await this.requestJson<NominatimReverseResult>(
        `/reverse?lat=${encodeURIComponent(String(lat))}&lon=${encodeURIComponent(String(lng))}&format=jsonv2&addressdetails=1`,
      );
      if (!data || data.error || data.lat == null || data.lon == null) {
        return { item: null };
      }
      return { item: this.toItem(data) };
    } catch (error) {
      this.logger.warn(
        `Nominatim reverse failed: ${error instanceof Error ? error.message : 'unknown error'}`,
      );
      return { item: null };
    }
  }

  private async nominatimSearch(query: string, pakistanOnly: boolean) {
    const country = pakistanOnly ? '&countrycodes=pk' : '';
    const path = `/search?q=${encodeURIComponent(query)}&format=jsonv2&addressdetails=1&limit=6${country}`;
    const rows = await this.requestJson<NominatimSearchResult[]>(path);
    if (!Array.isArray(rows)) return [];
    return rows
      .map((row) => this.toItem(row))
      .filter((item): item is GeocodeItem => item != null);
  }

  private toItem(row: NominatimSearchResult): GeocodeItem | null {
    const lat = Number(row.lat);
    const lng = Number(row.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    const displayName = row.display_name?.trim() || `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
    return {
      displayName,
      address: this.formatAddress(row) || displayName,
      lat,
      lng,
    };
  }

  private formatAddress(row: NominatimSearchResult) {
    const address = row.address;
    if (!address) return row.display_name?.trim() ?? '';
    const parts = [
      address.shop || address.amenity || address.building,
      address.road || address.pedestrian,
      address.neighbourhood || address.suburb,
      address.village || address.town || address.city,
      address.state,
    ].filter((part): part is string => Boolean(part && part.trim()));
    const unique = [...new Set(parts)];
    return unique.join(', ') || row.display_name?.trim() || '';
  }

  private async requestJson<T>(path: string): Promise<T> {
    await this.throttle();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const response = await fetch(`${NOMINATIM_BASE}${path}`, {
        signal: controller.signal,
        headers: {
          Accept: 'application/json',
          'User-Agent': USER_AGENT,
        },
      });
      if (!response.ok) {
        throw new Error(`Nominatim responded with ${response.status}`);
      }
      return (await response.json()) as T;
    } finally {
      clearTimeout(timer);
    }
  }

  private throttle() {
    const run = async () => {
      const wait = REQUEST_GAP_MS - (Date.now() - this.lastRequestAt);
      if (wait > 0) {
        await new Promise((resolve) => setTimeout(resolve, wait));
      }
      this.lastRequestAt = Date.now();
    };
    this.chain = this.chain.then(run, run);
    return this.chain;
  }
}
