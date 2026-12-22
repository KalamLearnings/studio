/**
 * React Query hooks for a book's reader source (content model CM-S10).
 * The save mutation leaves errors to the caller: a `READER_WORDS_INVALID`
 * refusal is shown at its locations, not as a toast.
 */

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  getReaderEditions,
  getReaderSource,
  isEditionsRouteMissing,
  regenerateReaderLocale,
  regenerateReaderUnit,
  retryFailedReaderLocale,
  saveReaderSource,
  type RegenerateWhat,
} from '@/lib/api/bookReader';
import { refreshEvery } from '@/lib/books/readerEditions';
import type { ReaderSourceContent } from '@/lib/books/readerSource';

const key = (bookId: string | null) => ['book-reader-source', bookId] as const;
const editionsKey = (bookId: string | null) => ['book-reader-editions', bookId] as const;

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
    // A save queues the editions again, so the Languages view is out of date too.
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: key(bookId) }),
        queryClient.invalidateQueries({ queryKey: editionsKey(bookId) }),
      ]),
  });
}

/**
 * The book's language editions. The list refreshes while a language is queued
 * (less often when every queued one has stopped); a failed language is at rest
 * however many of its units never started, so it does not keep the list polling.
 */
export function useReaderEditions(bookId: string | null) {
  return useQuery({
    queryKey: editionsKey(bookId),
    queryFn: () => getReaderEditions(bookId!),
    enabled: !!bookId,
    staleTime: 10 * 1000,
    retry: (failures, error) => failures < 1 && !isEditionsRouteMissing(error),
    refetchInterval: (query) => refreshEvery(query.state.data?.locales ?? []),
  });
}

function useRequeue<V>(bookId: string, run: (vars: V) => ReturnType<typeof retryFailedReaderLocale>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: run,
    // Refetched whether the route queued the work or refused it: either way the list has moved on.
    onSettled: () => queryClient.invalidateQueries({ queryKey: editionsKey(bookId) }),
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

/** Requeues a language that did not finish: everything not ready runs, finished units are kept. */
export function useRetryFailedReaderLocale(bookId: string) {
  return useRequeue(bookId, (v: { locale: string }) => retryFailedReaderLocale(bookId, v.locale));
}
