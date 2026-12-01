/**
 * Film-line endpoints on the `audio` edge function (GM-729, GM-729b; staff
 * only). Every write sends intent only: a language, a decision, or corrected
 * timing. Never a file, a path or a text.
 */

import { fetchWithAuth } from '@/lib/api/client';
import type { CueMarks, WordSpan } from '@/lib/audio/cueMarks';
import type { FilmLinesList, FilmLineTakeResult, LineReviewBody } from '@/lib/audio/filmLines';

const enc = encodeURIComponent;

/** `GET /audio/film-lines`: the app's synced manifest by film, scene and beat, each line with its takes per language. */
export async function listFilmLines(): Promise<FilmLinesList> {
  return fetchWithAuth<FilmLinesList>('/audio/film-lines');
}

/**
 * `POST /audio/film-lines/:key/generate` `{ locale }`: a new take waiting for
 * review. Spends voicing credit. 503 SPEND_DISABLED while voicing is off; 409
 * LINE_NOT_TRANSLATED, TAKE_AWAITING_REVIEW.
 */
export async function generateFilmLineTake(key: string, locale: string): Promise<FilmLineTakeResult> {
  return fetchWithAuth<FilmLineTakeResult>(`/audio/film-lines/${enc(key)}/generate`, {
    method: 'POST',
    body: JSON.stringify({ locale }),
  });
}

/** `POST /audio/film-lines/:key/takes/:takeId/review`: approve, or reject with a reason (and regenerate). */
export async function reviewFilmLineTake(key: string, takeId: string, body: LineReviewBody): Promise<FilmLineTakeResult> {
  return fetchWithAuth<FilmLineTakeResult>(`/audio/film-lines/${enc(key)}/takes/${enc(takeId)}/review`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

/** `PUT /audio/film-lines/:key/takes/:takeId/marks` `{ words?, marks? }`: 400 TAKE_MARKS_INVALID with its flags. */
export async function correctFilmLineTiming(
  key: string,
  takeId: string,
  body: { words?: WordSpan[]; marks?: CueMarks },
): Promise<FilmLineTakeResult> {
  return fetchWithAuth<FilmLineTakeResult>(`/audio/film-lines/${enc(key)}/takes/${enc(takeId)}/marks`, {
    method: 'PUT',
    body: JSON.stringify(body),
  });
}
