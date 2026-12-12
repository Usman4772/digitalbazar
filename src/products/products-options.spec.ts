import { BadRequestException } from '@nestjs/common';
import { Types } from 'mongoose';
import { describe, expect, it, vi } from 'vitest';
import { ProductsService } from './products.service.js';
import type { CreateProductDto } from './dto/create-product.dto.js';
import { productOptionLabel } from '../discovery/discovery.helpers.js';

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
      tech.service.create(
        String(partnerId),
        dto([{ size: 'Standard', stock: 1 }], { optionScheme: 'none', category: 'spaceships' }),
        [image()],
      ),
    ).rejects.toThrow(/Unknown category/);
  });

  it('lets any scheme be used in any category', async () => {
    const { service, created } = makeService('audio');
    const view = await service.create(
      String(partnerId),
      dto([{ size: 'M', stock: 1 }, { size: 'XL', stock: 2 }], { optionScheme: 'letter' }),
      [image()],
    );
    expect(created[0].optionScheme).toBe('letter');
    expect(view.optionLabel).toBe('Size');
  });

  it('saves a custom unit label and free-text values', async () => {
    const { service, created } = makeService('furniture');
    const view = await service.create(
      String(partnerId),
      dto([{ size: '12 inches', stock: 2 }, { size: 'Pack of 3', stock: 5 }], {
        optionScheme: 'custom',
        optionLabel: 'Length (inches)',
      }),
      [image()],
    );
    expect(created[0].optionScheme).toBe('custom');
    expect(created[0].optionLabel).toBe('Length (inches)');
    expect(view.optionLabel).toBe('Length (inches)');
    expect(view.customOptionLabel).toBe('Length (inches)');
    expect(view.colorVariants[0].sizes.map((r) => r.size)).toEqual(['12 inches', 'Pack of 3']);
    expect(productOptionLabel(created[0] as never)).toBe('Length (inches)');
  });

  it('falls back to "Option" when a custom label is empty', async () => {
    const { service } = makeService('gifts');
    const view = await service.create(
      String(partnerId),
      dto([{ size: 'Large box', stock: 1 }], { optionScheme: 'custom' }),
      [image()],
    );
    expect(view.optionLabel).toBe('Option');
  });

  it('lets the partner pick a different category', async () => {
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

describe('optional description and per-colour pricing', () => {
  it('validates a create payload without a description', async () => {
    const { plainToInstance } = await import('class-transformer');
    const { validate } = await import('class-validator');
    const { CreateProductDto } = await import('./dto/create-product.dto.js');
    const { UpdateProductDto } = await import('./dto/update-product.dto.js');
    const base = {
      businessId: String(businessId),
      name: 'No description product',
      colorVariants: [{ price: 100, costPrice: 50, sizes: [{ size: 'Standard', stock: 1 }] }],
    };
    for (const body of [base, { ...base, description: '' }, { ...base, description: 'x' }]) {
      const errors = await validate(plainToInstance(CreateProductDto, body));
      expect(errors.filter((e) => e.property === 'description')).toEqual([]);
    }
    const tooLong = await validate(plainToInstance(CreateProductDto, { ...base, description: 'a'.repeat(601) }));
    expect(tooLong.some((e) => e.property === 'description')).toBe(true);
    expect(await validate(plainToInstance(UpdateProductDto, { description: '' }))).toEqual([]);
  });

  it('stores a blank description as an empty string', async () => {
    const { service, created } = makeService('audio');
    const view = await service.create(
      String(partnerId),
      dto([{ size: 'Standard', stock: 2 }], { optionScheme: 'none', description: undefined }),
      [image()],
    );
    expect(created[0].description).toBe('');
    expect(view.description).toBe('');
  });

  it('keeps an independent price, cost and discount per colour', async () => {
    const { service } = makeService('clothing');
    const view = await service.create(
      String(partnerId),
      {
        businessId: String(businessId),
        name: 'Two colour tee',
        optionScheme: 'letter',
        colorVariants: [
          { color: 'Black', hex: '#1F1F1F', price: 2000, costPrice: 1000, sizes: [{ size: 'M', stock: 3 }] },
          {
            color: 'Red', hex: '#C0392B', price: 2500, costPrice: 1200,
            discountType: 'percent', discountValue: 20,
            sizes: [{ size: 'M', stock: 1 }],
          },
        ],
      } as unknown as CreateProductDto,
      [image(0), image(1)],
    );
    const [black, red] = view.colorVariants;
    expect([black.price, black.sellingPrice, black.costPrice]).toEqual([2000, 2000, 1000]);
    expect([red.price, red.sellingPrice, red.costPrice]).toEqual([2500, 2000, 1200]);
    expect(view.minPrice).toBe(2000);
    expect(view.maxPrice).toBe(2000);
  });
});
