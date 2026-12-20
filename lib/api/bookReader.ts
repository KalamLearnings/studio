/**
 * The book reader source on the `books` edge function (content model CM-S10).
 * Staff only. Every refusal is an `ApiError` with the backend's code and
 * details (`READER_WORDS_INVALID` issues are read by lib/books/storyWords.ts).
 */

import { ApiError, fetchWithAuth } from '@/lib/api/client';
import {
  adaptReaderEditions,
  adaptRegenerateResult,
  type ReaderEditions,
  type RegenerateResult,
  type RegenerateWhat,
  type WireReaderEditions,
  type WireRegenerateResult,
} from '@/lib/api/bookReaderEditions';
import type { ReaderSourceContent, ReaderSourceSaved, ReaderSourceView } from '@/lib/books/readerSource';

const enc = encodeURIComponent;

/** `GET /books/admin/:bookId/reader/source`: the saved source, or null. Writes nothing. */
export async function getReaderSource(bookId: string): Promise<ReaderSourceView> {
  return fetchWithAuth<ReaderSourceView>(`/books/admin/${enc(bookId)}/reader/source`);
}

/**
 * `PUT /books/admin/:bookId/reader/source`: saves the source and queues the
 * translated, narrated editions of every live locale (spends translation and
 * TTS credit). Answers what was queued, not a publication.
 */
export async function saveReaderSource(bookId: string, content: ReaderSourceContent): Promise<ReaderSourceSaved> {
  return fetchWithAuth<ReaderSourceSaved>(`/books/admin/${enc(bookId)}/reader/source`, {
    method: 'PUT',
    body: JSON.stringify(content),
  });
}

// Language editions: the camelCase types live in ./bookReaderEditions with the one adapter.
export type * from '@/lib/api/bookReaderEditions';

/** `GET /books/admin/:bookId/reader/editions` (staff). */
export async function getReaderEditions(bookId: string): Promise<ReaderEditions> {
  return adaptReaderEditions(await fetchWithAuth<WireReaderEditions>(`/books/admin/${enc(bookId)}/reader/editions`));
}

/**
 * true: this environment's backend has no editions route. The route itself
 * never answers 404 (a book without a source lists no languages), so a 404 is
 * the function not knowing the path.
 */
export function isEditionsRouteMissing(error: unknown): boolean {
  return error instanceof ApiError && error.status === 404;
}

/** true: the backend refused a requeue because the language is already being worked on. */
export function isAlreadyRunning(error: unknown): boolean {
  return error instanceof ApiError && error.status === 409;
}

const localeBase = (bookId: string, locale: string) => `/books/admin/${enc(bookId)}/reader/locales/${enc(locale)}`;

/** `POST .../locales/:locale/regenerate`: requeues the whole language (spends credit). */
export async function regenerateReaderLocale(
  bookId: string,
  locale: string,
  what: RegenerateWhat,
): Promise<RegenerateResult> {
  return adaptRegenerateResult(
    await fetchWithAuth<WireRegenerateResult>(`${localeBase(bookId, locale)}/regenerate`, {
      method: 'POST',
      body: JSON.stringify(what),
    }),
  );
}

/** `POST .../locales/:locale/units/:unitId/regenerate`: requeues one text or narration unit. */
export async function regenerateReaderUnit(
  bookId: string,
  locale: string,
  unitId: string,
  what: RegenerateWhat,
): Promise<RegenerateResult> {
  return adaptRegenerateResult(
    await fetchWithAuth<WireRegenerateResult>(`${localeBase(bookId, locale)}/units/${enc(unitId)}/regenerate`, {
      method: 'POST',
      body: JSON.stringify(what),
    }),
  );
}

/**
 * `POST .../locales/:locale/retry-failed`: resets what failed or went stale and
 * requeues the language, so the worker also runs every unit that never started.
 */
export async function retryFailedReaderLocale(bookId: string, locale: string): Promise<RegenerateResult> {
  return adaptRegenerateResult(
    await fetchWithAuth<WireRegenerateResult>(`${localeBase(bookId, locale)}/retry-failed`, { method: 'POST' }),
  );
}
