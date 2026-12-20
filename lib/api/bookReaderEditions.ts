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
}

export interface EditionLocale {
  code: string;
  englishName: string;
  nativeName: string;
  /** false while the language is only being backfilled: not served to the app. */
  live: boolean;
  readingDirection: 'ltr' | 'rtl';
  /** The language's coordinator row (`book_reader`). */
  status: EditionStatus;
  error: string | null;
  /** What the gates turned down on the last failed attempt. */
  rejectedText: string | null;
  attempts: number;
  /** The published revision, null until every unit is ready. */
  publishedRevision: string | null;
  units: EditionUnit[];
}

export interface ReaderEditions {
  /** Empty when the book has no reader source. */
  locales: EditionLocale[];
}

/** What a requeue route answered (it spends credit; the worker does the calls). */
export interface RegenerateResult {
  unitsQueued: number;
  translationCalls: number;
  voiceCalls: number;
  /** true: the language was already being worked on and nothing new was queued. */
  alreadyRunning: boolean;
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

/**
 * A requeue route's answer. Today the counts cover only the units the route
 * reset; a later backend counts everything the worker will run and may answer
 * that the language is already running instead of queueing it again. Fields
 * this view does not read are left out, so both answers fit.
 */
export interface WireRegenerateResult {
  units_queued?: number;
  translation_calls?: number;
  voice_calls?: number;
  already_running?: boolean;
  state?: string;
}

export function adaptReaderEditions(wire: WireReaderEditions): ReaderEditions {
  return {
    locales: wire.locales.map((l) => ({
      code: l.code,
      englishName: l.english_name,
      nativeName: l.native_name,
      live: l.live,
      readingDirection: l.reading_direction,
      status: l.status,
      error: l.error,
      rejectedText: l.rejected_text,
      attempts: l.attempts,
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
      })),
    })),
  };
}

export function adaptRegenerateResult(wire: WireRegenerateResult): RegenerateResult {
  return {
    unitsQueued: wire.units_queued ?? 0,
    translationCalls: wire.translation_calls ?? 0,
    voiceCalls: wire.voice_calls ?? 0,
    alreadyRunning: wire.already_running === true || wire.state === 'already_running',
  };
}

export interface RegenerateWhat {
  /** Translate again. false keeps each unit's stored translation. */
  text: boolean;
  /** Voice again. Narration always follows its text. */
  audio: boolean;
}
