/**
 * The book reader source on the `books` edge function (content model CM-S10).
 * Staff only. Every refusal is an `ApiError` with the backend's code and
 * details (`READER_WORDS_INVALID` issues are read by lib/books/storyWords.ts).
 */

import { fetchWithAuth } from '@/lib/api/client';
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

// ---------------------------------------------------------------------------
// Language editions (read side)
//
// BACKEND GAP: the backend has no staff route that lists a book's language
// editions. `book_reader` / `book_reader_unit` rows live in
// `content_translations` (RLS on, no authenticated policy) and the edition
// JSON in `books.reader_editions` is stripped from `GET /books/admin/:bookId`.
// This is the shape of the route Studio needs; see lib/books/readerEditions.ts
// (`READER_GAPS`) for the full list. Until it exists the call answers 404 and
// the Languages view says so.
// ---------------------------------------------------------------------------

export type EditionStatus = 'ready' | 'pending' | 'failed' | 'stale' | 'missing';

/** One page-sized piece of text: the title, a page's text or picture description, a question or a choice. */
export interface EditionUnit {
  /** The unit id (`book_reader_unit` entity id); the same in every language. */
  id: string;
  /** Path into the edition, e.g. `["edition","pages","3","text"]`. */
  path: string[];
  /** true: the unit is narrated (a page's text). */
  voiced: boolean;
  status: EditionStatus;
  /** The translated text; may carry `{{word:<id>}}` tokens. */
  text: string | null;
  error: string | null;
  attempts: number;
  /** Public URL of the narration clip; null for an unvoiced or unfinished unit. */
  audioUrl: string | null;
  durationMs: number | null;
  /** One cue per word of the rendered text, ids `w1`, `w2`, ... */
  cues: Array<{ word_id: string; start_ms: number; end_ms: number }>;
  /** The spelling each `{{word:<id>}}` token was voiced with. */
  words: Record<string, string>;
  updatedAt: string | null;
}

export interface EditionLocale {
  code: string;
  englishName: string;
  nativeName: string;
  localeStatus: 'backfilling' | 'live';
  readingDirection: 'ltr' | 'rtl';
  /** The language's coordinator row (`book_reader`). */
  status: EditionStatus;
  error: string | null;
  attempts: number;
  updatedAt: string | null;
  /** The published revision, null until every unit is ready. */
  publishedRevision: string | null;
  units: EditionUnit[];
}

export interface ReaderEditions {
  bookId: string;
  sourceHash: string;
  locales: EditionLocale[];
}

/** `GET /books/admin/:bookId/reader/editions`. Does not exist yet (404): see the gap list. */
export async function getReaderEditions(bookId: string): Promise<ReaderEditions> {
  return fetchWithAuth<ReaderEditions>(`/books/admin/${enc(bookId)}/reader/editions`);
}
