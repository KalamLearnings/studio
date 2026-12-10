/**
 * Parents' translation reports on the review page (I18N R-12): labels and the
 * per-language filter. Pure; the page and component only render it.
 */

import type { ReportScreen, TranslationReport } from '@/lib/api/translationReports';

export const REPORT_SCREEN_LABELS: Record<ReportScreen, string> = {
  home: 'Home',
  map: 'Map',
  lesson: 'A lesson',
  spoken_instruction: 'A spoken instruction',
  shop: 'Shop',
  sticker_book: 'Sticker book',
  parent_area: 'Parent area',
  settings: 'Settings',
  sign_in: 'Sign in',
  other: 'Somewhere else',
};

export function screenLabel(screen: string): string {
  return REPORT_SCREEN_LABELS[screen as ReportScreen] ?? screen;
}

/** The reports of one language, or every report when the language is null. Order is kept (newest first). */
export function reportsFor(reports: readonly TranslationReport[], locale: string | null): TranslationReport[] {
  return locale === null ? [...reports] : reports.filter((r) => r.locale === locale);
}

/** How many reports each language has, for the "other languages" hint. */
export function reportCounts(reports: readonly TranslationReport[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const r of reports) counts[r.locale] = (counts[r.locale] ?? 0) + 1;
  return counts;
}
