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

/** An outside service the backend worker depends on. */
export type ServiceName = 'translator' | 'voice';

/** Why a service is refusing or down. */
export type ServiceFailureCode = 'not_configured' | 'auth' | 'no_credit' | 'rate_limited' | 'unavailable';

/** How one service is, as the worker last saw it. */
export interface ServiceStatus {
  service: ServiceName;
  /** true: its last call failed as a service and none has succeeded since. */
  failing: boolean;
  /** The failure, while failing. `message` is the provider's own words. */
  error: { code: ServiceFailureCode; message: string | null; at: string } | null;
  lastOkAt: string | null;
}

/**
 * What a queued language is doing. `working`: a worker holds it now. `queued`:
 * waiting its turn. `blocked`: a service it still needs is failing. `stalled`:
 * nobody is working on it until someone starts it again.
 */
export type WorkState = 'working' | 'queued' | 'blocked' | 'stalled';

export interface EditionWork {
  state: WorkState;
  /** The failing service, while blocked. */
  blockedBy: ServiceName | null;
  /** When the language was last queued, picked up or put down by a worker. */
  lastActivityAt: string | null;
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
  /** What the language is doing while it is queued (`pending`); null otherwise. */
  work: EditionWork | null;
  /** The published revision, null until every unit is ready. */
  publishedRevision: string | null;
  units: EditionUnit[];
}

export interface ReaderEditions {
  /** The translator and the voice. Empty from a backend that does not report them. */
  services: ServiceStatus[];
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
  /** Absent from a backend that does not report it. */
  work?: { state: WorkState; blocked_by: ServiceName | null; last_activity_at: string | null } | null;
  published_revision: string | null;
  /** The published edition (pages, narration); the view reads units instead. */
  edition: unknown;
  units: WireEditionUnit[];
}

export interface WireServiceStatus {
  service: ServiceName;
  failing: boolean;
  error: ServiceStatus['error'];
  last_ok_at: string | null;
}

export interface WireReaderEditions {
  book_id: string;
  source_hash: string | null;
  /** Absent from a backend that does not report it. */
  services?: WireServiceStatus[];
  locales: WireEditionLocale[];
}

/**
 * A requeue route's answer: everything the worker will run for the language,
 * and `already_running` when a worker holds it and nothing new was started.
 * An older backend counted only the units it reset. Fields this view does not
 * read are left out, so both answers fit.
 */
export interface WireRegenerateResult {
  units_queued?: number;
  translation_calls?: number;
  voice_calls?: number;
  already_running?: boolean;
  state?: string;
}

/**
 * A queued language's work. A backend that does not report it can only say the
 * language is queued, which the view shows as it always did: working.
 */
function adaptWork(l: WireEditionLocale): EditionWork | null {
  if (l.status !== 'pending') return null;
  if (!l.work) return { state: 'working', blockedBy: null, lastActivityAt: l.updated_at };
  return { state: l.work.state, blockedBy: l.work.blocked_by, lastActivityAt: l.work.last_activity_at };
}

export function adaptReaderEditions(wire: WireReaderEditions): ReaderEditions {
  return {
    services: (wire.services ?? []).map((s) => ({
      service: s.service,
      failing: s.failing,
      error: s.error,
      lastOkAt: s.last_ok_at,
    })),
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
      work: adaptWork(l),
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
