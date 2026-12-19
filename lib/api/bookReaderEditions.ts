/**
 * Language editions as the `books` function sends them (snake_case) and as the
 * Languages view reads them (camelCase). `adaptReaderEditions` and
 * `adaptRegenerateResult` are the only place the two are mapped.
 */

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
  localeStatus: string;
  /** false while the language is only being backfilled: not served to the app. */
  live: boolean;
  readingDirection: 'ltr' | 'rtl';
  /** The language's coordinator row (`book_reader`). */
  status: EditionStatus;
  error: string | null;
  /** What the gates turned down on the last failed attempt. */
  rejectedText: string | null;
  attempts: number;
  updatedAt: string | null;
  /** The published revision, null until every unit is ready. */
  publishedRevision: string | null;
  units: EditionUnit[];
}

export interface ReaderEditions {
  bookId: string;
  /** null when the book has no reader source. */
  sourceHash: string | null;
  locales: EditionLocale[];
}

/** What a requeue will ask of the worker (it spends credit; the worker does the calls). */
export interface RegenerateResult {
  bookId: string;
  locale: string;
  unitsQueued: number;
  translationCalls: number;
  voiceCalls: number;
}

/** The unit as the route sends it. */
export interface WireEditionUnit {
  id: string;
  path: string[];
  voiced: boolean;
  status: EditionStatus;
  text: string | null;
  error: string | null;
  attempts: number;
  audio_url: string | null;
  duration_ms: number | null;
  cues: EditionUnit['cues'];
  words: Record<string, string>;
  updated_at: string | null;
}

export interface WireEditionLocale {
  code: string;
  english_name: string;
  native_name: string;
  locale_status: string;
  live: boolean;
  reading_direction: 'ltr' | 'rtl';
  status: EditionStatus;
  error: string | null;
  rejected_text: string | null;
  attempts: number;
  updated_at: string | null;
  progress: { ready: number; total: number };
  published_revision: string | null;
  /** The published edition (pages, narration); the view reads units instead. */
  edition: unknown;
  units: WireEditionUnit[];
}

export interface WireReaderEditions {
  book_id: string;
  source_hash: string | null;
  locales: WireEditionLocale[];
}

export interface WireRegenerateResult {
  book_id: string;
  locale: string;
  source_hash: string;
  units_queued: number;
  translation_calls: number;
  voice_calls: number;
}

export function adaptReaderEditions(wire: WireReaderEditions): ReaderEditions {
  return {
    bookId: wire.book_id,
    sourceHash: wire.source_hash,
    locales: wire.locales.map((l) => ({
      code: l.code,
      englishName: l.english_name,
      nativeName: l.native_name,
      localeStatus: l.locale_status,
      live: l.live,
      readingDirection: l.reading_direction,
      status: l.status,
      error: l.error,
      rejectedText: l.rejected_text,
      attempts: l.attempts,
      updatedAt: l.updated_at,
      publishedRevision: l.published_revision,
      units: l.units.map((u) => ({
        id: u.id,
        path: u.path,
        voiced: u.voiced,
        status: u.status,
        text: u.text,
        error: u.error,
        attempts: u.attempts,
        audioUrl: u.audio_url,
        durationMs: u.duration_ms,
        cues: u.cues,
        words: u.words,
        updatedAt: u.updated_at,
      })),
    })),
  };
}

export function adaptRegenerateResult(wire: WireRegenerateResult): RegenerateResult {
  return {
    bookId: wire.book_id,
    locale: wire.locale,
    unitsQueued: wire.units_queued,
    translationCalls: wire.translation_calls,
    voiceCalls: wire.voice_calls,
  };
}

export interface RegenerateWhat {
  /** Translate again. false keeps each unit's stored translation. */
  text: boolean;
  /** Voice again. Narration always follows its text. */
  audio: boolean;
}
