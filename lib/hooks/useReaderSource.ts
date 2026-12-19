/**
 * React Query hooks for a book's reader source (content model CM-S10).
 * The save mutation leaves errors to the caller: a `READER_WORDS_INVALID`
 * refusal is shown at its locations, not as a toast.
 */

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getReaderEditions, getReaderSource, saveReaderSource } from '@/lib/api/bookReader';
import { ApiError } from '@/lib/api/client';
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

/**
 * The book's language editions. The route does not exist on the backend yet
 * (404, see READER_GAPS); that answer is kept as an error the view explains,
 * not retried. While any language is working the list refreshes.
 */
export function useReaderEditions(bookId: string | null) {
  return useQuery({
    queryKey: editionsKey(bookId),
    queryFn: () => getReaderEditions(bookId!),
    enabled: !!bookId,
    staleTime: 10 * 1000,
    retry: (count, error) => !(error instanceof ApiError && error.status === 404) && count < 2,
    refetchInterval: (query) =>
      query.state.data?.locales.some((l) => l.status === 'pending' || l.units.some((u) => u.status === 'pending'))
        ? 8000
        : false,
  });
}

/**
 * "Retry failed": saves the stored source again. The backend queues again every
 * language whose edition is not ready or pending for this source (failed and
 * stale ones), clears their failure and keeps every finished page. Ready
 * languages are left alone, so it spends credit only on what failed.
 */
export function useRetryFailedReader(bookId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const view = await getReaderSource(bookId);
      if (!view.source) throw new Error('This book has no saved reader source to queue.');
      return saveReaderSource(bookId, view.source.content);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: editionsKey(bookId) });
      queryClient.invalidateQueries({ queryKey: key(bookId) });
    },
  });
}
