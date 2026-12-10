/**
 * Parents' translation reports (I18N R-12): the backend admin function's
 * `GET /admin/localization/reports` (staff JWT). A report is a language, an
 * app version, the screen the parent picked and an optional note; it holds no
 * user, child or device identifier. See kalam-readers-backend
 * docs/LOCALIZATION.md, "Parents' translation reports".
 */

import { fetchWithAuth } from './client';

export type ReportScreen =
  | 'home'
  | 'map'
  | 'lesson'
  | 'spoken_instruction'
  | 'shop'
  | 'sticker_book'
  | 'parent_area'
  | 'settings'
  | 'sign_in'
  | 'other';

export interface TranslationReport {
  id: string;
  createdAt: string;
  locale: string;
  appVersion: string;
  screen: ReportScreen;
  note: string | null;
}

export interface TranslationReportsPage {
  total: number;
  reports: TranslationReport[];
}

export async function listTranslationReports(limit = 200, offset = 0): Promise<TranslationReportsPage> {
  const params = new URLSearchParams({ limit: String(limit), offset: String(offset) });
  return fetchWithAuth<TranslationReportsPage>(`/admin/localization/reports?${params.toString()}`);
}
