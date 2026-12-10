/**
 * The Translations review page's read and its approve action (I18N R-10).
 * Glue only: the rules live in lib/translations/review.ts.
 *
 * An approval is applied to the page in place (the row stays where it is, so
 * a quick pass keeps its place); Refresh reads the page again.
 */

import { useCallback } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  approveTranslation,
  listTranslationReview,
  type TranslationReviewPage,
  type TranslationReviewQuery,
  type TranslationReviewItem,
} from '@/lib/api/translationReview';
import { listLocalizationLocales } from '@/lib/api/localization';
import { getPersistedEnvironment } from '@/lib/stores/environmentStore';
import { applyApproval, approveBody, reviewErrorText, type ReviewEdit } from '@/lib/translations/review';

export const TRANSLATION_REVIEW_KEY = ['translation-review'] as const;

export type ApproveOutcome = { ok: true; revoicing: boolean; gateFailures: string[] } | { ok: false; message: string };

/** The languages that can be reviewed: every translation target (backfilling or live), English excluded. */
export function useReviewLocales(enabled: boolean) {
  const env = getPersistedEnvironment();
  return useQuery({
    queryKey: ['translation-review-locales', env],
    queryFn: async () =>
      (await listLocalizationLocales())
        .filter((l) => l.code !== 'en' && l.status !== 'disabled')
        .sort((a, b) => a.englishName.localeCompare(b.englishName)),
    enabled,
    staleTime: 5 * 60_000,
  });
}

export function useTranslationReview(query: TranslationReviewQuery | null) {
  const env = getPersistedEnvironment();
  return useQuery({
    queryKey: [...TRANSLATION_REVIEW_KEY, env, query],
    queryFn: () => listTranslationReview(query as TranslationReviewQuery),
    enabled: query !== null,
    placeholderData: keepPreviousData,
  });
}

export function useApproveTranslation(query: TranslationReviewQuery | null) {
  const queryClient = useQueryClient();
  const env = getPersistedEnvironment();
  return useCallback(
    async (item: TranslationReviewItem, edit?: ReviewEdit): Promise<ApproveOutcome> => {
      if (!query) return { ok: false, message: 'Pick a language first.' };
      try {
        const result = await approveTranslation(approveBody(item, query.locale, edit));
        queryClient.setQueryData<TranslationReviewPage>([...TRANSLATION_REVIEW_KEY, env, query], (page) =>
          page ? applyApproval(page, result) : page,
        );
        return { ok: true, revoicing: result.revoicing, gateFailures: result.gates.failures };
      } catch (e) {
        return { ok: false, message: reviewErrorText(e) };
      }
    },
    [queryClient, env, query],
  );
}
