/**
 * The owner's Translations review (I18N R-10): the backend admin function's
 * `GET /admin/localization/review` and `POST /admin/localization/review/approve`
 * (staff JWT). See kalam-readers-backend docs/LOCALIZATION.md, "Owner review".
 */

import { fetchWithAuth } from './client';

export type ReviewRegister = 'child' | 'parent';
export type ReviewKind = 'app_string' | 'instruction' | 'feedback' | 'label';
export type FeedbackOutcome = 'correct' | 'partial' | 'wrong' | 'custom' | 'other';

/** Where a feedback line is spoken: its activity and the outcome it answers (I18N C-4). */
export interface FeedbackPlace {
  activityId: string;
  activityType: string | null;
  /** The outcome key (`onSuccess`) or `rules.<rule id>`. */
  slot: string;
  outcome: FeedbackOutcome;
  /** The custom rule's id; null for an outcome clip. */
  ruleId: string | null;
}
export type ReviewFilter = 'unreviewed' | 'failed' | 'recent' | 'all';
export type ReviewItemStatus = 'ready' | 'pending' | 'failed' | 'stale';

export interface ReviewGateReport {
  ok: boolean;
  failures: string[];
}

export interface ReviewGlossaryTerm {
  id: string;
  say: string;
  gated: boolean;
  found: boolean;
}

export interface TranslationReviewItem {
  kind: ReviewKind;
  entityType: string;
  entityId: string;
  keys: string[];
  register: ReviewRegister;
  english: string | null;
  englishForms: Record<string, string> | null;
  text: string | null;
  forms: Record<string, string> | null;
  status: ReviewItemStatus;
  sourceHash: string;
  updatedAt: string;
  model: string | null;
  error: string | null;
  reviewedAt: string | null;
  reviewedBy: string | null;
  gates: ReviewGateReport | null;
  glossary: ReviewGlossaryTerm[];
  audioUrl: string | null;
  /** Set on feedback lines only. */
  feedback?: FeedbackPlace | null;
}

export interface TranslationReviewPage {
  locale: string;
  register: ReviewRegister;
  filter: ReviewFilter;
  counts: Record<ReviewFilter, number>;
  total: number;
  offset: number;
  limit: number;
  items: TranslationReviewItem[];
}

export interface TranslationReviewQuery {
  locale: string;
  register: ReviewRegister;
  kind?: ReviewKind;
  filter: ReviewFilter;
  q?: string;
  offset: number;
  limit: number;
}

export interface ApproveTranslationBody {
  locale: string;
  entityType: string;
  entityId: string;
  expected: { sourceHash: string; updatedAt: string };
  text?: string;
  forms?: Record<string, string>;
}

export interface ApprovedTranslation {
  entityType: string;
  entityId: string;
  locale: string;
  status: 'ready' | 'pending';
  text: string | null;
  forms: Record<string, string> | null;
  sourceHash: string;
  updatedAt: string;
  reviewedAt: string;
  reviewedBy: string;
  edited: boolean;
  revoicing: boolean;
  gates: ReviewGateReport;
}

export async function listTranslationReview(query: TranslationReviewQuery): Promise<TranslationReviewPage> {
  const params = new URLSearchParams({
    locale: query.locale,
    register: query.register,
    filter: query.filter,
    offset: String(query.offset),
    limit: String(query.limit),
  });
  if (query.kind) params.set('kind', query.kind);
  if (query.q && query.q.trim() !== '') params.set('q', query.q.trim());
  return fetchWithAuth<TranslationReviewPage>(`/admin/localization/review?${params.toString()}`);
}

export async function approveTranslation(body: ApproveTranslationBody): Promise<ApprovedTranslation> {
  return fetchWithAuth<ApprovedTranslation>('/admin/localization/review/approve', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}
