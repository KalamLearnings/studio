/**
 * React Query hooks for a book's reader source (content model CM-S10).
 * The save mutation leaves errors to the caller: a `READER_WORDS_INVALID`
 * refusal is shown at its locations, not as a toast.
 */

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  getReaderEditions,
  getReaderSource,
  regenerateReaderLocale,
  regenerateReaderUnit,
  retryFailedReaderLocale,
  saveReaderSource,
  type RegenerateWhat,
} from '@/lib/api/bookReader';
import type { ReaderSourceContent } from '@/lib/books/readerSource';

const key = (bookId: string | null) => ['book-reader-source', bookId] as const;

export function useReaderSource(bookId: string | null) {
  return useQuery({
    queryKey: key(bookId),
    queryFn: () => getReaderSource(bookId!),
    enabled: !!bookId,
    staleTime: 60 * 1000,
  });
}

export function useSaveReaderSource(bookId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (content: ReaderSourceContent) => saveReaderSource(bookId, content),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: key(bookId) }),
  });
}

const editionsKey = (bookId: string | null) => ['book-reader-editions', bookId] as const;

/** The book's language editions. While any language is working the list refreshes. */
export function useReaderEditions(bookId: string | null) {
  return useQuery({
    queryKey: editionsKey(bookId),
    queryFn: () => getReaderEditions(bookId!),
    enabled: !!bookId,
    staleTime: 10 * 1000,
    retry: 1,
    refetchInterval: (query) =>
      query.state.data?.locales.some((l) => l.status === 'pending' || l.units.some((u) => u.status === 'pending'))
        ? 8000
        : false,
  });
}

function useRequeue<V>(bookId: string, run: (vars: V) => ReturnType<typeof retryFailedReaderLocale>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: run,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: editionsKey(bookId) }),
  });
}

/** Requeues a whole language (spends translation and voice credit). */
export function useRegenerateReaderLocale(bookId: string) {
  return useRequeue(bookId, (v: { locale: string; what: RegenerateWhat }) =>
    regenerateReaderLocale(bookId, v.locale, v.what),
  );
}

/** Requeues one page's text and/or narration in one language. */
export function useRegenerateReaderUnit(bookId: string) {
  return useRequeue(bookId, (v: { locale: string; unitId: string; what: RegenerateWhat }) =>
    regenerateReaderUnit(bookId, v.locale, v.unitId, v.what),
  );
}

/** Requeues only what failed or went stale in one language; finished units are kept. */
export function useRetryFailedReaderLocale(bookId: string) {
  return useRequeue(bookId, (v: { locale: string }) => retryFailedReaderLocale(bookId, v.locale));
}
