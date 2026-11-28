/**
 * The Arcade catalogue form (GM-548): what the form holds, the edit it sends,
 * and the rules the edit must meet.
 *
 * The rules are the backend's `UpdateArcadeCatalogueSchema` and
 * `StarThresholdsSchema` (kalam-readers-backend
 * `_shared/core/contracts/games.ts`): a whole price of 0 or more; star
 * thresholds whole, 1 to 1 000 000, rising within each tier, for all three
 * tiers at once. Change both together.
 */

import { z } from 'zod';
import type {
  AgeTier,
  ArcadeCatalogueEntry,
  StarThresholds,
  UnlockSummary,
  UpdateArcadeCatalogueRequest,
} from '@/lib/api/games';

export const AGE_TIERS: readonly AgeTier[] = ['little', 'middle', 'big'];

export const AGE_TIER_LABELS: Record<AgeTier, string> = {
  little: 'Little (7 and under)',
  middle: 'Middle (8 to 10)',
  big: 'Big (11 and over)',
};

export const MAX_STAR_THRESHOLD = 1_000_000;

const tierThresholds = z
  .tuple([
    z.number().int().min(1).max(MAX_STAR_THRESHOLD),
    z.number().int().min(1).max(MAX_STAR_THRESHOLD),
    z.number().int().min(1).max(MAX_STAR_THRESHOLD),
  ])
  .refine(([one, two, three]) => one < two && two < three);

export const StarThresholdsSchema = z
  .object({ little: tierThresholds, middle: tierThresholds, big: tierThresholds })
  .strict();

export const UpdateArcadeCatalogueSchema = z
  .object({
    price: z.number().int().min(0).optional(),
    unlocked_by_default: z.boolean().optional(),
    is_active: z.boolean().optional(),
    star_thresholds: StarThresholdsSchema.optional(),
  })
  .strict()
  .refine((edit) => Object.values(edit).some((value) => value !== undefined));

/** The form keeps what the inputs show: numbers as typed text. */
export interface CatalogueForm {
  price: string;
  unlocked_by_default: boolean;
  is_active: boolean;
  /** Per tier, the one, two and three star scores as typed. */
  thresholds: Record<AgeTier, [string, string, string]>;
}

/** Field keys for errors: `price`, or `<tier>` for a tier's thresholds, or `thresholds` for all. */
export type CatalogueErrors = Partial<Record<'price' | 'thresholds' | AgeTier, string>>;

const asText = (thresholds: StarThresholds | null): CatalogueForm['thresholds'] => {
  const tier = (t: AgeTier): [string, string, string] =>
    thresholds ? [String(thresholds[t][0]), String(thresholds[t][1]), String(thresholds[t][2])] : ['', '', ''];
  return { little: tier('little'), middle: tier('middle'), big: tier('big') };
};

export function formFromEntry(entry: ArcadeCatalogueEntry): CatalogueForm {
  return {
    price: String(entry.price),
    unlocked_by_default: entry.unlocked_by_default,
    is_active: entry.is_active,
    thresholds: asText(entry.star_thresholds),
  };
}

/** The form with the scoring spec's default thresholds filled in. */
export function withDefaultThresholds(form: CatalogueForm, entry: ArcadeCatalogueEntry): CatalogueForm {
  return entry.default_star_thresholds ? { ...form, thresholds: asText(entry.default_star_thresholds) } : form;
}

/** A whole number as typed, or null when the text is not one. */
function wholeNumber(text: string): number | null {
  const trimmed = text.trim();
  if (!/^[0-9]+$/.test(trimmed)) return null;
  const value = Number(trimmed);
  return Number.isSafeInteger(value) ? value : null;
}

function sameThresholds(a: StarThresholds | null, b: StarThresholds): boolean {
  return a !== null && AGE_TIERS.every((t) => a[t].every((v, i) => v === b[t][i]));
}

/**
 * Checks the form and builds the edit: only the fields that differ from the
 * entry. `edit` is null when there are errors or nothing changed.
 */
export function buildCatalogueEdit(
  form: CatalogueForm,
  entry: ArcadeCatalogueEntry
): { errors: CatalogueErrors; edit: UpdateArcadeCatalogueRequest | null } {
  const errors: CatalogueErrors = {};
  const edit: UpdateArcadeCatalogueRequest = {};

  const price = wholeNumber(form.price);
  if (price === null) errors.price = 'Price is a whole number of coins, 0 or more.';
  else if (price !== entry.price) edit.price = price;

  if (form.unlocked_by_default !== entry.unlocked_by_default) edit.unlocked_by_default = form.unlocked_by_default;
  if (form.is_active !== entry.is_active) edit.is_active = form.is_active;

  if (entry.scored) {
    const cells = AGE_TIERS.flatMap((t) => form.thresholds[t]);
    const empty = cells.every((c) => c.trim() === '');
    if (!(empty && entry.star_thresholds === null)) {
      const thresholds = {} as StarThresholds;
      for (const tier of AGE_TIERS) {
        const values = form.thresholds[tier].map(wholeNumber);
        if (values.some((v) => v === null || v < 1 || v > MAX_STAR_THRESHOLD)) {
          errors[tier] = `Each score is a whole number from 1 to ${MAX_STAR_THRESHOLD.toLocaleString('en')}.`;
          continue;
        }
        const [one, two, three] = values as [number, number, number];
        if (!(one < two && two < three)) {
          errors[tier] = 'Scores must rise: one star < two stars < three stars.';
          continue;
        }
        thresholds[tier] = [one, two, three];
      }
      if (!AGE_TIERS.some((t) => errors[t]) && !sameThresholds(entry.star_thresholds, thresholds)) {
        edit.star_thresholds = thresholds;
      }
    }
  }

  if (Object.keys(errors).length > 0) return { errors, edit: null };
  if (Object.keys(edit).length === 0) return { errors, edit: null };
  // The backend's own schema, so the form never sends what the server refuses.
  if (!UpdateArcadeCatalogueSchema.safeParse(edit).success) {
    return { errors: { thresholds: 'The edit does not meet the catalogue rules.' }, edit: null };
  }
  return { errors, edit };
}

/** One line for how a child gets the game. */
export function unlockLabel(unlock: UnlockSummary): string {
  switch (unlock.kind) {
    case 'free':
      return 'Free and unlocked for every child';
    case 'store_always':
      return 'Sold in the arcade at any time';
    case 'after_topic':
      return `Sold after the topic ${unlock.topic_name ?? unlock.topic_id ?? '(unknown)'}`;
    case 'after_node':
      return `Sold after a lesson in ${unlock.topic_name ?? unlock.topic_id ?? '(unknown topic)'}`;
    case 'not_sold':
      return 'Not sold: no store rule';
  }
}
