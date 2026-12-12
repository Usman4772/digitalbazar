import { describe, expect, it } from 'vitest';
import {
  OPTION_GROUPS,
  OPTION_SCHEME_IDS,
  effectiveOptionScheme,
  inferOptionScheme,
  NO_OPTION_VALUE,
  normalizeOptionValue,
  OPTION_SCHEMES,
  optionLabelFor,
  RING_SIZES,
  suggestedScheme,
  validateOptionRows,
} from './option-schemes.js';

describe('option schemes', () => {
  it('defines the requested preset lists', () => {
    expect(OPTION_SCHEMES.letter.values).toEqual(['XS', 'S', 'M', 'L', 'XL', 'XXL', '3XL', 'Free size']);
    expect(OPTION_SCHEMES.waist.values).toEqual(['28', '30', '32', '34', '36', '38', '40']);
    expect(OPTION_SCHEMES.shoe.values).toEqual([
      '36/2', '37/3', '38/4', '39/5', '40/6', '41/7', '42/8', '43/9', '44/10', '45/11', '46/12',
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

  it('only suggests a scheme per category and never restricts any', () => {
    expect(suggestedScheme('clothing')).toBe('letter');
    expect(suggestedScheme('shoes')).toBe('shoe');
    expect(suggestedScheme('perfumes')).toBe('volume');
    expect(suggestedScheme('jewelry')).toBe('ring');
    expect(suggestedScheme('audio')).toBe('storage');
    for (const slug of ['handbags', 'gifts', 'accessories', null]) {
      expect(suggestedScheme(slug)).toBeNull();
    }
    // every preset of every scheme validates; nothing category-specific in validation
    for (const id of OPTION_SCHEME_IDS) {
      for (const value of OPTION_SCHEMES[id].values) {
        expect(validateOptionRows(id, [{ size: value, stock: 1 }], 'x')[0].size).toBe(value);
      }
    }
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
    // custom values are free text — no scheme format is enforced
    expect(normalizeOptionValue('custom', 'Pack of 3')).toBe('Pack of 3');
    expect(normalizeOptionValue('custom', '  12.5   inches ')).toBe('12.5 inches');
    expect(normalizeOptionValue('custom', 'سرخ / Red')).toBe('سرخ / Red');
    expect(normalizeOptionValue('custom', 'M')).toBe('M');
    expect(normalizeOptionValue('custom', '')).toBeNull();
    expect(normalizeOptionValue('custom', 'x'.repeat(31))).toBeNull();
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

  describe('scheme catalogue', () => {
    it('groups every scheme except "none" exactly once', () => {
      const grouped = OPTION_GROUPS.flatMap((g) => g.schemes).sort();
      const expected = OPTION_SCHEME_IDS.filter((id) => id !== 'none').sort();
      expect(grouped).toEqual(expected);
      expect(OPTION_GROUPS.map((g) => g.name)).toEqual([
        'Clothing', 'Kids', 'Footwear', 'Jewelry', 'Beauty', 'Grocery', 'Home', 'Tech', 'Other',
      ]);
    });

    it('has the requested clothing presets', () => {
      expect(OPTION_SCHEMES.chest.values).toEqual(['34', '36', '38', '40', '42', '44', '46', '48']);
      expect(OPTION_SCHEMES.dress.values).toEqual(['6', '8', '10', '12', '14', '16', '18', '20']);
      expect(OPTION_SCHEMES['waist-length'].values).toContain('32×30');
      expect(OPTION_SCHEMES.fabric.values.slice(0, 2)).toEqual(['2-piece suit', '3-piece suit']);
      expect(OPTION_SCHEMES.bra.values).toHaveLength(30);
      expect(OPTION_SCHEMES.bra.values).toContain('34B');
      expect(OPTION_SCHEMES.free.values).toEqual(['Free size']);
      expect(OPTION_SCHEMES['kids-age'].values.slice(0, 5)).toEqual(['0-3M', '3-6M', '6-12M', '1-2Y', '2-3Y']);
      expect(OPTION_SCHEMES['kids-age'].values.at(-1)).toBe('13-14Y');
    });

    it('labels each scheme for the storefront', () => {
      const label = (id: Parameters<typeof optionLabelFor>[0]) => optionLabelFor(id);
      expect(label('chest')).toBe('Chest size');
      expect(label('dress')).toBe('UK dress size');
      expect(label('waist-length')).toBe('Waist × length');
      expect(label('fabric')).toBe('Fabric');
      expect(label('bra')).toBe('Bra size');
      expect(label('kids-age')).toBe('Age');
      expect(label('weight')).toBe('Weight');
      expect(label('pack')).toBe('Pack size');
      expect(label('dimensions')).toBe('Dimensions');
      expect(label('bed')).toBe('Bed size');
      expect(label('storage')).toBe('Storage');
      expect(label('ram')).toBe('RAM');
      expect(label('screen')).toBe('Screen size');
      expect(label('strap')).toBe('Strap width');
    });

    it('lightly validates and normalises free entry', () => {
      const n = normalizeOptionValue;
      expect(n('chest', '35')).toBe('35');
      expect(n('chest', 'abc')).toBeNull();
      expect(n('dress', '7')).toBe('7');
      expect(n('dress', '40')).toBeNull();
      expect(n('waist-length', '33 x 31')).toBe('33×31');
      expect(n('waist-length', '33')).toBeNull();
      expect(n('fabric', '3 piece')).toBe('3-piece suit');
      expect(n('fabric', '3.5 metres')).toBe('3.5 m');
      expect(n('fabric', '4 yards')).toBe('4 yd');
      expect(n('fabric', 'big')).toBeNull();
      expect(n('bra', '36dd')).toBe('36DD');
      expect(n('bra', '36Z')).toBeNull();
      expect(n('kids-age', '18-24m')).toBe('18-24M');
      expect(n('kids-age', '5-3Y')).toBeNull();
      expect(n('kids-age', '2–3y')).toBe('2-3Y');
      expect(n('weight', '750 GM')).toBe('750g');
      expect(n('weight', '1.5kg')).toBe('1.5kg');
      expect(n('weight', '5')).toBeNull();
      expect(n('pack', 'Pack of 4')).toBe('4 pcs');
      expect(n('pack', 'dozen')).toBe('Dozen');
      expect(n('pack', 'many')).toBeNull();
      expect(n('dimensions', '120 x 60 x 75 CM')).toBe('120×60×75 cm');
      expect(n('dimensions', '12*8 in')).toBe('12×8 in');
      expect(n('dimensions', '120')).toBeNull();
      expect(n('bed', 'super king')).toBe('super king');
      expect(n('storage', '2tb')).toBe('2TB');
      expect(n('storage', 'lots')).toBeNull();
      expect(n('ram', '24')).toBe('24GB');
      expect(n('screen', '27 inch')).toBe('27"');
      expect(n('screen', '500')).toBeNull();
      expect(n('strap', '26')).toBe('26mm');
      expect(n('strap', '99')).toBeNull();
      expect(n('letter', '3xl')).toBe('3XL');
    });

    it('provides captions for chips', () => {
      expect(OPTION_SCHEMES.shoe.valueHint?.('42/8')).toBe('EU 42 · UK 8');
      expect(OPTION_SCHEMES.dress.valueHint?.('8')).toBe('EU 36');
      expect(OPTION_SCHEMES.letter.valueHint?.('M')).toBe('Medium');
    });
  });
});
