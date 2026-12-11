import { BadRequestException } from '@nestjs/common';
import { Types } from 'mongoose';
import { describe, expect, it, vi } from 'vitest';
import { ProductsService } from './products.service.js';
import type { CreateProductDto } from './dto/create-product.dto.js';

const partnerId = new Types.ObjectId();
const businessId = new Types.ObjectId();

function image(index = 0) {
  return {
    fieldname: `variantImages_${index}`,
    mimetype: 'image/jpeg',
    size: 1000,
    buffer: Buffer.from([0xff, 0xd8, 0xff]),
    originalname: 'p.jpg',
  } as Express.Multer.File;
}

function makeService(businessCategory: string) {
  const created: Record<string, unknown>[] = [];
  const productModel = {
    create: vi.fn(async (doc: Record<string, unknown>) => {
      created.push(doc);
      return { _id: new Types.ObjectId(), ...doc };
    }),
  };
  const businesses = {
    assertOwnedBy: vi.fn(async () => ({ _id: businessId, partnerId, categoryId: new Types.ObjectId() })),
    categorySlugOf: vi.fn(async () => businessCategory),
    isCategorySlug: vi.fn(async (slug: string) =>
      ['clothing', 'shoes', 'jewelry', 'accessories', 'perfumes', 'audio', 'gifts', 'furniture', 'handbags'].includes(slug),
    ),
  };
  const cloudinary = {
    uploadImage: vi.fn(async () => ({ secure_url: 'https://res.cloudinary.com/demo/p.jpg' })),
  };
  const service = new ProductsService(
    productModel as never,
    {} as never,
    businesses as never,
    cloudinary as never,
  );
  return { service, created };
}

function dto(sizes: { size: string; stock: number }[], extra: Partial<CreateProductDto> = {}) {
  return {
    businessId: String(businessId),
    name: 'Test product',
    description: 'A product used in unit tests',
    colorVariants: [{ color: null, price: 1000, costPrice: 500, sizes }],
    ...extra,
  } as unknown as CreateProductDto;
}

describe('ProductsService option schemes', () => {
  it('saves a shoe product with EU/UK sizes and per-size stock', async () => {
    const { service, created } = makeService('shoes');
    const view = await service.create(
      String(partnerId),
      dto([{ size: '42/8', stock: 2 }, { size: '43/9', stock: 0 }], { optionScheme: 'shoe' }),
      [image()],
    );
    expect(created[0].optionScheme).toBe('shoe');
    expect(created[0].category).toBe('shoes');
    expect(view.optionLabel).toBe('Size');
    expect(view.colorVariants[0].sizes.map((s) => [s.size, s.stock])).toEqual([
      ['42/8', 2],
      ['43/9', 0],
    ]);
  });

  it('saves a tech product without sizes as one Standard row', async () => {
    const { service, created } = makeService('audio');
    const view = await service.create(
      String(partnerId),
      dto([{ size: 'Standard', stock: 7 }], { optionScheme: 'none' }),
      [image()],
    );
    expect(created[0].optionScheme).toBe('none');
    expect(view.optionLabel).toBeNull();
    expect(view.totalStock).toBe(7);
  });

  it('accepts optional ring sizes and perfume volume', async () => {
    const ring = makeService('jewelry');
    const ringView = await ring.service.create(
      String(partnerId),
      dto([{ size: '14', stock: 1 }, { size: 'adjustable', stock: 3 }], { optionScheme: 'ring' }),
      [image()],
    );
    expect(ringView.optionLabel).toBe('Ring size');
    expect(ringView.colorVariants[0].sizes.map((s) => s.size)).toEqual(['14', 'Adjustable']);

    const perfume = makeService('perfumes');
    const perfumeView = await perfume.service.create(
      String(partnerId),
      dto([{ size: '50ml', stock: 4 }, { size: '75 ml', stock: 1 }], { optionScheme: 'volume' }),
      [image()],
    );
    expect(perfumeView.optionLabel).toBe('Volume');
    expect(perfumeView.colorVariants[0].sizes.map((s) => s.size)).toEqual(['50ml', '75ml']);
  });

  it('rejects options that do not match the scheme or category', async () => {
    const { service } = makeService('shoes');
    await expect(
      service.create(String(partnerId), dto([{ size: 'M', stock: 1 }], { optionScheme: 'shoe' }), [image()]),
    ).rejects.toBeInstanceOf(BadRequestException);

    const tech = makeService('audio');
    await expect(
      tech.service.create(String(partnerId), dto([{ size: 'M', stock: 1 }], { optionScheme: 'letter' }), [image()]),
    ).rejects.toThrow(/can't be used/);

    await expect(
      tech.service.create(
        String(partnerId),
        dto([{ size: 'Standard', stock: 1 }], { optionScheme: 'none', category: 'spaceships' }),
        [image()],
      ),
    ).rejects.toThrow(/Unknown category/);
  });

  it('lets the partner pick a different category that allows the scheme', async () => {
    const { service, created } = makeService('gifts');
    await service.create(
      String(partnerId),
      dto([{ size: '2.6', stock: 2 }], { optionScheme: 'bangle', category: 'jewelry' }),
      [image()],
    );
    expect(created[0].category).toBe('jewelry');
    expect(created[0].optionScheme).toBe('bangle');
  });

  it('infers letter sizes for older clients that send no scheme', async () => {
    const { service, created } = makeService('clothing');
    await service.create(String(partnerId), dto([{ size: 'M', stock: 1 }]), [image()]);
    expect(created[0].optionScheme).toBe('letter');
  });
});

describe('ProductsService option schemes on update', () => {
  function existingProduct() {
    const sizeId = new Types.ObjectId();
    const colorId = new Types.ObjectId();
    const state: Record<string, unknown> = {
      _id: new Types.ObjectId(),
      businessId,
      partnerId,
      name: 'Old tee',
      description: 'Saved before option schemes existed',
      // no category / optionScheme on purpose (legacy document)
      colorVariants: [
        {
          _id: colorId,
          color: null,
          hex: null,
          images: ['https://res.cloudinary.com/demo/old.jpg'],
          price: 1000,
          discountType: 'none',
          discountValue: 0,
          discountEndsAt: null,
          sellingPrice: 1000,
          costPrice: 500,
          sizes: [{ _id: sizeId, size: 'M', stock: 4 }],
        },
      ],
    };
    const doc = {
      ...state,
      get optionScheme() {
        return state.optionScheme as string | undefined;
      },
      toObject: () => ({ ...state }),
      set: vi.fn((key: string | Record<string, unknown>, value?: unknown) => {
        if (typeof key === 'string') state[key] = value;
        else Object.assign(state, key);
      }),
      save: vi.fn(async () => doc),
    };
    return { doc, state, sizeId, colorId };
  }

  function makeUpdateService(doc: unknown, category = 'gifts') {
    const productModel = { findOne: vi.fn(async () => doc) };
    const businesses = {
      assertOwnedBy: vi.fn(async () => ({ _id: businessId, partnerId, categoryId: new Types.ObjectId() })),
      categorySlugOf: vi.fn(async () => category),
      isCategorySlug: vi.fn(async () => true),
    };
    return new ProductsService(productModel as never, {} as never, businesses as never, {} as never);
  }

  it('keeps a legacy letter-size product editable in a no-size category', async () => {
    const { doc, state } = existingProduct();
    const service = makeUpdateService(doc, 'gifts');
    await service.update(String(state._id), String(partnerId), { name: 'Renamed tee' } as never);
    const view = await service.update(String(state._id), String(partnerId), {
      colorVariants: [
        { color: null, price: 1000, costPrice: 500, keepImages: ['https://res.cloudinary.com/demo/old.jpg'], sizes: [{ size: 'L', stock: 2 }] },
      ],
    } as never);
    expect(view.optionScheme).toBe('letter');
  });

  it('switches to "no size" and keeps the variant id so carts stay valid', async () => {
    const { doc, state, sizeId } = existingProduct();
    const service = makeUpdateService(doc, 'gifts');
    const view = await service.update(String(state._id), String(partnerId), {
      optionScheme: 'none',
      colorVariants: [
        { color: null, price: 1000, costPrice: 500, keepImages: ['https://res.cloudinary.com/demo/old.jpg'], sizes: [{ size: 'Standard', stock: 4 }] },
      ],
    } as never);
    expect(state.optionScheme).toBe('none');
    expect(state.category).toBe('gifts');
    expect(view.optionLabel).toBeNull();
    expect(view.colorVariants[0].sizes).toEqual([{ id: String(sizeId), size: 'Standard', stock: 4 }]);
  });

  it('refuses a scheme change without the new option rows', async () => {
    const { doc, state } = existingProduct();
    const service = makeUpdateService(doc, 'gifts');
    await expect(
      service.update(String(state._id), String(partnerId), { optionScheme: 'none' } as never),
    ).rejects.toThrow(/Send the colours and sizes again/);
  });
});
