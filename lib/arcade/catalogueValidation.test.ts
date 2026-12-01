import { describe, expect, it } from 'vitest';
import type { ArcadeCatalogueEntry, StarThresholds } from '@/lib/api/games';
import {
  buildCatalogueEdit,
  formFromEntry,
  StarThresholdsSchema,
  unlockLabel,
  UpdateArcadeCatalogueSchema,
  withDefaultThresholds,
} from './catalogueValidation';

const DEFAULTS: StarThresholds = { little: [170, 340, 510], middle: [320, 640, 960], big: [320, 640, 960] };

const entry = (over: Partial<ArcadeCatalogueEntry> = {}): ArcadeCatalogueEntry => ({
  game_id: 'g1',
  game_key: 'chick-dash',
  title: 'Chick Dash',
  image_url: null,
  sort_order: 8,
  price: 150,
  is_premium: false,
  unlocked_by_default: false,
  is_active: true,
  unlock: { kind: 'after_topic', topic_id: 'alif', topic_name: 'Letter Alif' },
  availability_rules: [],
  scored: true,
  star_thresholds: DEFAULTS,
  default_star_thresholds: DEFAULTS,
  ...over,
});

describe('buildCatalogueEdit', () => {
  it('sends nothing when nothing changed', () => {
    const e = entry();
    expect(buildCatalogueEdit(formFromEntry(e), e)).toEqual({ errors: {}, edit: null });
  });

  it('sends only the changed fields', () => {
    const e = entry();
    const form = formFromEntry(e);
    form.price = '0';
    form.unlocked_by_default = true;
    form.thresholds.big = ['300', '600', '900'];
    expect(buildCatalogueEdit(form, e)).toEqual({
      errors: {},
      edit: {
        price: 0,
        unlocked_by_default: true,
        star_thresholds: { ...DEFAULTS, big: [300, 600, 900] },
      },
    });
  });

  it('refuses a price that is not a whole number of 0 or more', () => {
    for (const price of ['', '-1', '1.5', 'ten']) {
      const e = entry();
      const result = buildCatalogueEdit({ ...formFromEntry(e), price }, e);
      expect(result.edit).toBeNull();
      expect(result.errors.price).toBeTruthy();
    }
  });

  it('refuses thresholds that do not rise, are not whole, or are out of range, per tier', () => {
    const e = entry();
    const cases: Array<[string, string, string]> = [
      ['300', '300', '900'],
      ['900', '600', '300'],
      ['0', '600', '900'],
      ['1.5', '600', '900'],
      ['', '600', '900'],
      ['300', '600', '2000000'],
    ];
    for (const middle of cases) {
      const form = formFromEntry(e);
      form.thresholds.middle = middle;
      const result = buildCatalogueEdit(form, e);
      expect(result.edit).toBeNull();
      expect(Object.keys(result.errors)).toEqual(['middle']);
    }
  });

  it('leaves an unscored game without thresholds, and fills a scored one from the defaults', () => {
    const unscored = entry({ scored: false, star_thresholds: null, default_star_thresholds: null });
    const form = formFromEntry(unscored);
    expect(form.thresholds.little).toEqual(['', '', '']);
    expect(buildCatalogueEdit({ ...form, price: '10' }, unscored)).toEqual({ errors: {}, edit: { price: 10 } });

    const unset = entry({ star_thresholds: null });
    expect(buildCatalogueEdit(formFromEntry(unset), unset)).toEqual({ errors: {}, edit: null });
    expect(buildCatalogueEdit(withDefaultThresholds(formFromEntry(unset), unset), unset).edit).toEqual({
      star_thresholds: DEFAULTS,
    });
  });

  it('builds only edits the backend schema accepts', () => {
    expect(StarThresholdsSchema.safeParse(DEFAULTS).success).toBe(true);
    expect(StarThresholdsSchema.safeParse({ little: DEFAULTS.little, middle: DEFAULTS.middle }).success).toBe(false);
    expect(UpdateArcadeCatalogueSchema.safeParse({}).success).toBe(false);
    expect(UpdateArcadeCatalogueSchema.safeParse({ is_premium: true }).success).toBe(false);
    expect(UpdateArcadeCatalogueSchema.safeParse({ price: 0, star_thresholds: DEFAULTS }).success).toBe(true);
  });
});

describe('unlockLabel', () => {
  it('names how a child gets the game', () => {
    expect(unlockLabel({ kind: 'free' })).toBe('Free and unlocked for every child');
    expect(unlockLabel({ kind: 'store_always' })).toBe('Sold in the arcade at any time');
    expect(unlockLabel({ kind: 'after_topic', topic_id: 'alif', topic_name: 'Letter Alif' })).toBe(
      'Sold after the topic Letter Alif'
    );
    expect(unlockLabel({ kind: 'not_sold' })).toBe('Not sold: no store rule');
  });
});
