import { BadRequestException } from '@nestjs/common';
import { Types } from 'mongoose';
import { describe, expect, it, vi } from 'vitest';
import { BusinessesService, sniffImageType } from './businesses.service.js';

const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]);
const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.from([0, 0, 0, 0]), Buffer.from('WEBP')]);
const gif = Buffer.from('GIF89a______');
const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>');

function file(buffer: Buffer, size = buffer.length) {
  return { buffer, size, mimetype: 'image/jpeg', originalname: 'c.jpg' } as Express.Multer.File;
}

function makeService(partnerId: Types.ObjectId) {
  const businessId = new Types.ObjectId();
  const business = {
    _id: businessId,
    partnerId,
    coverUrl: undefined as string | undefined,
    save: vi.fn(async () => business),
  };
  const businessModel = {
    findById: vi.fn(() => ({ exec: async () => business })),
    find: vi.fn(() => ({
      sort: () => ({
        populate: () => ({
          lean: () => ({
            exec: async () => [
              { _id: businessId, partnerId, name: 'Demo', slug: 'demo', city: 'Quetta', logoUrl: '', coverUrl: business.coverUrl, description: '' },
            ],
          }),
        }),
      }),
    })),
  };
  const cloudinary = {
    uploadImage: vi.fn(async () => ({ secure_url: 'https://res.cloudinary.com/demo/business-covers/new.jpg' })),
  };
  const service = new BusinessesService(
    businessModel as never,
    {} as never,
    {} as never,
    cloudinary as never,
  );
  return { service, business, businessId: String(businessId), cloudinary };
}

describe('sniffImageType', () => {
  it('detects jpeg, png and webp from magic bytes', () => {
    expect(sniffImageType(jpeg)).toBe('jpeg');
    expect(sniffImageType(png)).toBe('png');
    expect(sniffImageType(webp)).toBe('webp');
  });
  it('rejects other formats and empty buffers', () => {
    expect(sniffImageType(gif)).toBeNull();
    expect(sniffImageType(svg)).toBeNull();
    expect(sniffImageType(Buffer.alloc(0))).toBeNull();
    expect(sniffImageType(undefined)).toBeNull();
  });
});

describe('BusinessesService cover', () => {
  it('uploads a valid cover and returns the partner view with coverUrl', async () => {
    const partnerId = new Types.ObjectId();
    const { service, business, businessId, cloudinary } = makeService(partnerId);
    const view = await service.updateCover(businessId, String(partnerId), file(png));
    expect(cloudinary.uploadImage).toHaveBeenCalledWith(expect.anything(), 'business-covers', expect.any(Array));
    expect(business.coverUrl).toBe('https://res.cloudinary.com/demo/business-covers/new.jpg');
    expect(business.save).toHaveBeenCalled();
    expect(view?.coverUrl).toBe('https://res.cloudinary.com/demo/business-covers/new.jpg');
  });

  it('rejects a missing file', async () => {
    const partnerId = new Types.ObjectId();
    const { service, businessId, cloudinary } = makeService(partnerId);
    await expect(service.updateCover(businessId, String(partnerId), undefined)).rejects.toBeInstanceOf(BadRequestException);
    expect(cloudinary.uploadImage).not.toHaveBeenCalled();
  });

  it('rejects files whose bytes are not JPG/PNG/WebP even if the MIME says jpeg', async () => {
    const partnerId = new Types.ObjectId();
    const { service, businessId, cloudinary } = makeService(partnerId);
    await expect(service.updateCover(businessId, String(partnerId), file(svg))).rejects.toThrow(/JPG, PNG, or WebP/);
    expect(cloudinary.uploadImage).not.toHaveBeenCalled();
  });

  it('rejects covers over 5MB', async () => {
    const partnerId = new Types.ObjectId();
    const { service, businessId } = makeService(partnerId);
    await expect(
      service.updateCover(businessId, String(partnerId), file(jpeg, 5 * 1024 * 1024 + 1)),
    ).rejects.toThrow(/5MB/);
  });

  it("refuses to change another partner's business", async () => {
    const owner = new Types.ObjectId();
    const other = new Types.ObjectId();
    const { service, businessId, cloudinary } = makeService(owner);
    await expect(service.updateCover(businessId, String(other), file(jpeg))).rejects.toThrow(/do not own/);
    await expect(service.removeCover(businessId, String(other))).rejects.toThrow(/do not own/);
    expect(cloudinary.uploadImage).not.toHaveBeenCalled();
  });

  it('removes the cover', async () => {
    const partnerId = new Types.ObjectId();
    const { service, business, businessId } = makeService(partnerId);
    business.coverUrl = 'https://res.cloudinary.com/demo/old.jpg';
    const view = await service.removeCover(businessId, String(partnerId));
    expect(business.coverUrl).toBeUndefined();
    expect(business.save).toHaveBeenCalled();
    expect(view?.coverUrl).toBeNull();
  });
});
