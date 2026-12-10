import { describe, it, expect } from 'vitest';
import type { TranslationReport } from '@/lib/api/translationReports';
import { reportCounts, reportsFor, screenLabel } from '@/lib/translations/reports';

const report = (id: string, locale: string, screen: TranslationReport['screen'] = 'home'): TranslationReport => ({
  id,
  createdAt: '2026-12-10T00:00:00Z',
  locale,
  appVersion: '2.0.0',
  screen,
  note: null,
});

describe('translation reports', () => {
  const all = [report('1', 'ar'), report('2', 'fr'), report('3', 'ar', 'lesson')];

  it('filters by language and keeps the order', () => {
    expect(reportsFor(all, 'ar').map((r) => r.id)).toEqual(['1', '3']);
    expect(reportsFor(all, null).map((r) => r.id)).toEqual(['1', '2', '3']);
  });

  it('counts per language', () => {
    expect(reportCounts(all)).toEqual({ ar: 2, fr: 1 });
  });

  it('names screens, and passes an unknown one through', () => {
    expect(screenLabel('spoken_instruction')).toBe('A spoken instruction');
    expect(screenLabel('future_screen')).toBe('future_screen');
  });
});
