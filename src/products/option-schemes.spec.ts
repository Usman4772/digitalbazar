import { describe, expect, it } from 'vitest';
import {
  CATEGORY_OPTION_RULES,
  effectiveOptionScheme,
  inferOptionScheme,
  isSchemeAllowed,
  NO_OPTION_VALUE,
  normalizeOptionValue,
  OPTION_SCHEMES,
  optionLabelFor,
  RING_SIZES,
  validateOptionRows,
} from './option-schemes.js';

describe('option schemes', () => {
  it('defines the requested preset lists', () => {
    expect(OPTION_SCHEMES.letter.values).toEqual(['XS', 'S', 'M', 'L', 'XL', 'XXL', 'Free size']);
    expect(OPTION_SCHEMES.waist.values).toEqual(['28', '30', '32', '34', '36', '38', '40']);
    expect(OPTION_SCHEMES.shoe.values).toEqual([
      '39/5', '40/6', '41/7', '42/8', '43/9', '44/10', '45/11', '46/12',
    ]);
    expect(OPTION_SCHEMES.bangle.values).toEqual(['2.4', '2.6', '2.8', '2.10', 'Adjustable']);
    expect(OPTION_SCHEMES.volume.values).toEqual(['30ml', '50ml', '100ml']);
    expect(RING_SIZES[0]).toBe('6');
    expect(RING_SIZES.at(-1)).toBe('28');
    expect(OPTION_SCHEMES.ring.values).toContain('Adjustable');
  });

  it('labels the storefront picker per scheme', () => {
    expect(optionLabelFor('letter')).toBe('Size');
    expect(optionLabelFor('shoe')).toBe('Size');
    expect(optionLabelFor('ring')).toBe('Ring size');
    expect(optionLabelFor('bangle')).toBe('Bangle size');
    expect(optionLabelFor('volume')).toBe('Volume');
    expect(optionLabelFor('none')).toBeNull();
    expect(optionLabelFor('custom', 'Storage')).toBe('Storage');
    expect(optionLabelFor('custom', '  ')).toBe('Option');
  });

  it('maps categories to default + allowed schemes', () => {
    expect(CATEGORY_OPTION_RULES.clothing.defaultScheme).toBe('letter');
    expect(CATEGORY_OPTION_RULES.shoes.defaultScheme).toBe('shoe');
    expect(CATEGORY_OPTION_RULES.jewelry.defaultScheme).toBe('none');
    expect(CATEGORY_OPTION_RULES.perfumes.defaultScheme).toBe('none');
    for (const slug of ['handbags', 'gifts', 'furniture', 'audio']) {
      expect(CATEGORY_OPTION_RULES[slug].defaultScheme).toBe('none');
      expect(isSchemeAllowed('letter', slug)).toBe(false);
      expect(isSchemeAllowed('none', slug)).toBe(true);
    }
    expect(isSchemeAllowed('ring', 'jewelry')).toBe(true);
    expect(isSchemeAllowed('volume', 'perfumes')).toBe(true);
    expect(isSchemeAllowed('ring', 'perfumes')).toBe(false);
    expect(isSchemeAllowed('waist', 'clothing')).toBe(true);
    expect(isSchemeAllowed('shoe-kids', 'shoes')).toBe(true);
  });

  it('normalises preset and custom values', () => {
    expect(normalizeOptionValue('letter', 'xl')).toBe('XL');
    expect(normalizeOptionValue('letter', 'free SIZE')).toBe('Free size');
    expect(normalizeOptionValue('letter', '3xl')).toBe('3XL');
    expect(normalizeOptionValue('waist', '42')).toBe('42');
    expect(normalizeOptionValue('waist', 'M')).toBeNull();
    expect(normalizeOptionValue('shoe', '38 / 4')).toBe('38/4');
    expect(normalizeOptionValue('shoe', 'L')).toBeNull();
    expect(normalizeOptionValue('ring', 'adjustable')).toBe('Adjustable');
    expect(normalizeOptionValue('ring', '30')).toBe('30');
    expect(normalizeOptionValue('ring', '99')).toBeNull();
    expect(normalizeOptionValue('bangle', '2.12')).toBe('2.12');
    expect(normalizeOptionValue('bangle', '3.4')).toBeNull();
    expect(normalizeOptionValue('volume', '75 ML')).toBe('75ml');
    expect(normalizeOptionValue('volume', '15')).toBe('15ml');
    expect(normalizeOptionValue('volume', 'big')).toBeNull();
    expect(normalizeOptionValue('custom', '128GB')).toBe('128GB');
    expect(normalizeOptionValue('custom', NO_OPTION_VALUE)).toBeNull();
    expect(normalizeOptionValue('none', NO_OPTION_VALUE)).toBe(NO_OPTION_VALUE);
    expect(normalizeOptionValue('none', 'M')).toBeNull();
  });

  it('infers the scheme of products saved before schemes existed', () => {
    expect(inferOptionScheme(['S', 'M', 'L'])).toBe('letter');
    expect(inferOptionScheme(['XS', 'XXL'])).toBe('letter');
    expect(inferOptionScheme([NO_OPTION_VALUE])).toBe('none');
    expect(inferOptionScheme(['40/6', '41/7'])).toBe('shoe');
    expect(inferOptionScheme(['50ml'])).toBe('volume');
    expect(inferOptionScheme([])).toBe('letter');
    expect(
      effectiveOptionScheme({ colorVariants: [{ sizes: [{ size: 'M' }] }] }),
    ).toBe('letter');
    expect(
      effectiveOptionScheme({ optionScheme: 'ring', colorVariants: [{ sizes: [{ size: '12' }] }] }),
    ).toBe('ring');
  });

  describe('validateOptionRows', () => {
    it('requires exactly one Standard row for products without options', () => {
      expect(validateOptionRows('none', [{ size: NO_OPTION_VALUE, stock: 4 }], 'Black')).toEqual([
        { _id: undefined, size: NO_OPTION_VALUE, stock: 4 },
      ]);
      expect(() => validateOptionRows('none', [], 'Black')).toThrow(/exactly one/);
      expect(() =>
        validateOptionRows('none', [{ size: 'M', stock: 1 }], 'Black'),
      ).toThrow(/not allowed/);
    });

    it('accepts values consistent with the scheme and rejects others', () => {
      expect(
        validateOptionRows('shoe', [
          { size: '42/8', stock: 3 },
          { size: '43/9', stock: 0 },
        ], 'Brown'),
      ).toEqual([
        { _id: undefined, size: '42/8', stock: 3 },
        { _id: undefined, size: '43/9', stock: 0 },
      ]);
      expect(() => validateOptionRows('shoe', [{ size: 'M', stock: 1 }], 'Brown')).toThrow(
        /not a valid size/,
      );
      expect(() => validateOptionRows('ring', [{ size: 'Standard', stock: 1 }], 'Gold')).toThrow(
        /not a valid ring size/,
      );
    });

    it('rejects duplicates, empty lists and bad stock', () => {
      expect(() =>
        validateOptionRows('letter', [{ size: 'm', stock: 1 }, { size: 'M', stock: 2 }], 'Red'),
      ).toThrow(/Duplicate size M/);
      expect(() => validateOptionRows('volume', [], 'Oud')).toThrow(/at least one volume/);
      expect(() =>
        validateOptionRows('letter', [{ size: 'S', stock: -1 }], 'Red'),
      ).toThrow(/Invalid stock/);
    });
  });
});
