/**
 * Film lines in Studio (GM-730; ADR 0138 decision 9 in mobile-app-v2,
 * TIMED_AUDIO_ASSET_DESIGN.md 10): a film's words are written in the app's
 * code; the backend keeps each line's voice takes (owner `app_line`, one slot
 * per language) and Studio reviews them. Studio sends intent only (generate,
 * approve, reject with a reason, regenerate, corrected word and cue timing),
 * never a file, a path or a text, and never edits a film, its words or its
 * timing.
 *
 * The shapes mirror the backend's `filmLinesOutput` and
 * `filmLineTakeResultOutput` (core/contracts/localization.ts). Pure: no
 * React, no fetch.
 */

import { takeErrorText, type TakeStatus } from "./takes";
import type { CueMarks, WordSpan } from "./cueMarks";

// ---------------------------------------------------------------------------
// Shapes (the backend's)
// ---------------------------------------------------------------------------

export interface FilmLineQaFlag {
  check: string;
  unit?: number;
  message: string;
}

export interface FilmLineTake {
  id: string;
  status: TakeStatus | string;
  /** Of the line's current English (the hash the app is built with). */
  current: boolean;
  url: string | null;
  durationMs: number | null;
  /** The words the take says, in its language (the English, or the line's caption). */
  text: string | null;
  /** One span per word of `text`; null when the take is not timed by word. */
  words: WordSpan[] | null;
  /** Named cue times in ms. */
  marks: CueMarks | null;
  /** The anchors, in the take's language, its marks were placed from. */
  anchors: Record<string, string> | null;
  qaFlags: FilmLineQaFlag[];
  error: string | null;
  createdAt: string;
}

export interface FilmLine {
  /** The `voice.*` key the app plays the line by. */
  key: string;
  /** The English, as the app's code says it. */
  text: string;
  hash: string;
  audience: string;
  /** Cue id -> the English words it is anchored to. */
  cues: Record<string, string>;
  /** Per language, every take newest first; each live language is present. */
  takes: Record<string, FilmLineTake[]>;
}

export interface FilmBeat {
  beat: string;
  lines: FilmLine[];
}

export interface FilmScene {
  scene: string;
  beats: FilmBeat[];
}

export interface Film {
  film: string;
  scenes: FilmScene[];
}

export interface FilmLinesList {
  /** The app build whose manifest was synced last (`npm run film:sync`); null before any sync. */
  appBuild: string | null;
  syncedAt: string | null;
  /** The live languages, English first. */
  locales: string[];
  films: Film[];
}

export interface FilmLineTakeResult {
  key: string;
  locale: string;
  take: FilmLineTake;
  /** Takes this call moved to `rejected`. */
  rejected: string[];
  /** A take made by this call (Generate, or a rejection with regenerate). */
  made: FilmLineTake | null;
}

// ---------------------------------------------------------------------------
// Reasons
// ---------------------------------------------------------------------------

/** The backend's `LINE_REJECT_REASONS`. */
export const LINE_REJECT_REASONS = ["wrong_text", "wrong_language", "too_fast", "mispronounced", "noise", "other"] as const;
export type LineRejectReason = (typeof LINE_REJECT_REASONS)[number];

export const LINE_REJECT_REASON_LABELS: Record<LineRejectReason, string> = {
  wrong_text: "Wrong words",
  wrong_language: "Wrong language",
  too_fast: "Too fast",
  mispronounced: "Mispronounced",
  noise: "Noise",
  other: "Other (say why in the note)",
};

export function lineTakeErrorText(error: string | null | undefined): string | null {
  return takeErrorText(error, LINE_REJECT_REASON_LABELS);
}

export const LOCALE_NAMES: Record<string, string> = { en: "English", ar: "Arabic", fr: "French" };

export function localeName(code: string): string {
  const base = LOCALE_NAMES[code] ?? LOCALE_NAMES[code.split("-")[0]];
  return base ? (base === LOCALE_NAMES[code] ? base : `${base} (${code})`) : code;
}

// ---------------------------------------------------------------------------
// One line in one language
// ---------------------------------------------------------------------------

export interface LineSlotState {
  /** The take the app plays now: ready, of the current English. */
  served: FilmLineTake | null;
  /** A take of the current English being made or waiting for a person. */
  waiting: FilmLineTake | null;
  /** No ready take of the current English: the app has no voice for this line here. */
  unvoiced: boolean;
  /** A ready take of an older English (the app's words changed since). */
  outdated: FilmLineTake | null;
}

const isWaiting = (t: FilmLineTake) => t.status === "pending" || t.status === "needs_review";

/** Takes come newest first. */
export function lineSlotState(takes: readonly FilmLineTake[] | undefined): LineSlotState {
  const list = takes ?? [];
  const served = list.find((t) => t.current && t.status === "ready") ?? null;
  return {
    served,
    waiting: list.find((t) => t.current && isWaiting(t)) ?? null,
    unvoiced: !served,
    outdated: served ? null : (list.find((t) => !t.current && t.status === "ready") ?? null),
  };
}

/** What a reviewer may do with a take, as the backend allows it. */
export function lineTakeActions(take: FilmLineTake): { approve: boolean; reject: boolean; editMarks: boolean } {
  const reviewable = take.current && take.status === "needs_review";
  const timed = !!take.words && take.words.length > 0;
  return {
    approve: reviewable && !!take.url,
    reject: take.status === "needs_review",
    editMarks: reviewable && timed && !!take.url && typeof take.durationMs === "number",
  };
}

/**
 * Generate for one line in one language: a new take waiting for review. The
 * served take stays served until a new one is approved. Refused while a take
 * of the current English waits (review it first).
 */
export function generateState(takes: readonly FilmLineTake[] | undefined): { label: string; disabledReason: string | null } {
  const state = lineSlotState(takes);
  const label = (takes ?? []).some((t) => t.current) ? "Regenerate" : "Generate";
  if (state.waiting) {
    return {
      label,
      disabledReason: state.waiting.status === "pending" ? "A take is being made." : "Review the waiting take first.",
    };
  }
  return { label, disabledReason: null };
}

// ---------------------------------------------------------------------------
// The page: filters and counts
// ---------------------------------------------------------------------------

export type FilmLinesFilter = "all" | "needs_review" | "unvoiced";

export const FILM_LINES_FILTERS: { value: FilmLinesFilter; label: string }[] = [
  { value: "all", label: "All lines" },
  { value: "needs_review", label: "Needs review" },
  { value: "unvoiced", label: "Unvoiced" },
];

function lineMatches(line: FilmLine, locales: readonly string[], filter: FilmLinesFilter): boolean {
  if (filter === "all") return true;
  return locales.some((locale) => {
    const state = lineSlotState(line.takes[locale]);
    return filter === "unvoiced" ? state.unvoiced : state.waiting?.status === "needs_review";
  });
}

/** The films with only the lines that match, empty scenes and beats left out; order kept. */
export function filterFilms(list: FilmLinesList, filter: FilmLinesFilter): Film[] {
  return list.films
    .map((film) => ({
      film: film.film,
      scenes: film.scenes
        .map((scene) => ({
          scene: scene.scene,
          beats: scene.beats
            .map((beat) => ({ beat: beat.beat, lines: beat.lines.filter((l) => lineMatches(l, list.locales, filter)) }))
            .filter((beat) => beat.lines.length > 0),
        }))
        .filter((scene) => scene.beats.length > 0),
    }))
    .filter((film) => film.scenes.length > 0);
}

/** Every distinct line once (a line said in several films is one owner). */
export function distinctLines(list: FilmLinesList): FilmLine[] {
  const seen = new Map<string, FilmLine>();
  for (const film of list.films)
    for (const scene of film.scenes) for (const beat of scene.beats) for (const line of beat.lines) if (!seen.has(line.key)) seen.set(line.key, line);
  return Array.from(seen.values());
}

export interface FilmLinesCounts {
  films: number;
  lines: number;
  /** Distinct (line, language) slots with no voice the app can play. */
  unvoiced: { key: string; locale: string }[];
  /** Distinct (line, language) slots with a take waiting for a person. */
  needsReview: number;
  /** Distinct lines each filter shows. */
  byFilter: Record<FilmLinesFilter, number>;
}

export function filmLinesCounts(list: FilmLinesList): FilmLinesCounts {
  const lines = distinctLines(list);
  const unvoiced: { key: string; locale: string }[] = [];
  let needsReview = 0;
  for (const line of lines) {
    for (const locale of list.locales) {
      const state = lineSlotState(line.takes[locale]);
      if (state.unvoiced) unvoiced.push({ key: line.key, locale });
      if (state.waiting?.status === "needs_review") needsReview++;
    }
  }
  const byFilter = {
    all: lines.length,
    needs_review: lines.filter((l) => lineMatches(l, list.locales, "needs_review")).length,
    unvoiced: lines.filter((l) => lineMatches(l, list.locales, "unvoiced")).length,
  };
  return { films: list.films.length, lines: lines.length, unvoiced, needsReview, byFilter };
}

/** Some take is being made: the page reads the list again until it is done. */
export function anyLinePending(list: FilmLinesList | undefined): boolean {
  return !!list && distinctLines(list).some((l) => Object.values(l.takes).some((ts) => ts.some((t) => t.status === "pending")));
}

/**
 * The list with a take route's answer applied (the take it changed, the takes
 * it retired, the take it made), so the page shows the change before it reads
 * the list again. A line said in several films changes everywhere.
 */
export function applyTakeResult(list: FilmLinesList, result: FilmLineTakeResult): FilmLinesList {
  const patch = (takes: FilmLineTake[]): FilmLineTake[] => {
    let next = takes.map((t) =>
      t.id === result.take.id ? result.take : result.rejected.includes(t.id) ? { ...t, status: "rejected" as const } : t,
    );
    if (!next.some((t) => t.id === result.take.id)) next = [result.take, ...next];
    if (result.made && !next.some((t) => t.id === result.made!.id)) next = [result.made, ...next];
    return next;
  };
  return {
    ...list,
    films: list.films.map((film) => ({
      ...film,
      scenes: film.scenes.map((scene) => ({
        ...scene,
        beats: scene.beats.map((beat) => ({
          ...beat,
          lines: beat.lines.map((line) =>
            line.key !== result.key ? line : { ...line, takes: { ...line.takes, [result.locale]: patch(line.takes[result.locale] ?? []) } },
          ),
        })),
      })),
    })),
  };
}

// ---------------------------------------------------------------------------
// Request bodies
// ---------------------------------------------------------------------------

export type LineReviewBody =
  | { decision: "approve" }
  | { decision: "reject"; reason: LineRejectReason; note?: string; regenerate?: boolean };

export type LineRejectResult = { ok: true; body: LineReviewBody } | { ok: false; error: string };

/** The reject body, checked as the backend checks it: `other` needs a note; a note is at most 500 characters. */
export function lineRejectBody(reason: LineRejectReason | "", note: string, regenerate: boolean): LineRejectResult {
  if (!reason) return { ok: false, error: "Pick a reason." };
  const n = note.trim();
  if (n.length > 500) return { ok: false, error: "The note may be at most 500 characters." };
  if (reason === "other" && !n) return { ok: false, error: "Say why in the note when the reason is Other." };
  return {
    ok: true,
    body: { decision: "reject", reason, ...(n ? { note: n } : {}), ...(regenerate ? { regenerate: true } : {}) },
  };
}

// ---------------------------------------------------------------------------
// Flags and refusals
// ---------------------------------------------------------------------------

const LINE_CHECK_LABELS: Record<string, string> = {
  structure: "The timing does not fit the words",
  timing: "A time is out of order or outside the take",
  cue_unplaced: "A cue has no word to sit on",
};

/** One take flag in plain words. */
export function lineFlagText(flag: FilmLineQaFlag): string {
  const label = LINE_CHECK_LABELS[flag.check] ?? "A check failed";
  return flag.message ? `${label}: ${flag.message}.` : `${label}.`;
}

/** The backend's refusal of corrected timing (`400 TAKE_MARKS_INVALID` with its flags), or null for another error. */
export function lineMarksErrorLines(error: { code?: string; details?: unknown; message?: string } | null | undefined): string[] | null {
  if (!error || error.code !== "TAKE_MARKS_INVALID") return null;
  const details = (error.details ?? {}) as { flags?: unknown };
  const flags = Array.isArray(details.flags)
    ? (details.flags as unknown[]).filter((f): f is FilmLineQaFlag => !!f && typeof (f as FilmLineQaFlag).check === "string")
    : [];
  if (flags.length === 0) return [error.message ? `${error.message}.` : "The timing does not pass the checks."];
  return flags.map(lineFlagText);
}

export interface LineErrorView {
  message: string;
  /** Voicing is off for the session: Generate and reject-and-regenerate stay disabled with this message. */
  disableGeneration: boolean;
}

/** A film-line take route's refusal in plain words. */
export function lineErrorView(error: unknown): LineErrorView {
  const e = (error ?? {}) as { code?: string; status?: number; message?: string };
  switch (e.code) {
    case "SPEND_DISABLED":
      return { message: "Voicing is switched off.", disableGeneration: true };
    case "LINE_NOT_TRANSLATED":
      return { message: "This line has no translation in this language yet. Translate first (npm run i18n:translate in the app).", disableGeneration: false };
    case "TAKE_AWAITING_REVIEW":
      return { message: "A take of this line waits for review. Review the waiting take first.", disableGeneration: false };
    case "FILM_LINE_NOT_FOUND":
      return { message: "This line is no longer in the app's films. Reload the list.", disableGeneration: false };
    case "TAKE_GENERATION_FAILED":
      return { message: "The voice service could not make the take. Try again.", disableGeneration: false };
    case "TAKE_STALE":
      return { message: "This take is of older words: the app's line or its translation changed. Reload the list.", disableGeneration: false };
    case "TAKE_INCOMPLETE":
      return { message: "This take has no audio or word timings yet.", disableGeneration: false };
    case "TAKE_NOT_TIMED":
      return { message: "This take is not timed by word.", disableGeneration: false };
    case "TAKE_MARKS_INVALID":
      return { message: "The timing does not pass the checks.", disableGeneration: false };
    case "SPEND_BUDGET_EXCEEDED":
      return { message: "This month's voicing budget is used up.", disableGeneration: true };
    case "PROVIDER_RATE_LIMITED":
      return { message: "The voice service is busy. Wait a moment and try again.", disableGeneration: false };
    case "TAKE_NOT_REVIEWABLE":
      return { message: "This take cannot be changed in its status. Reload the list.", disableGeneration: false };
    case "TAKE_NOT_FOUND":
      return { message: "This take no longer exists. Reload the list.", disableGeneration: false };
  }
  if (e.status === 503) return { message: "Voicing is switched off.", disableGeneration: true };
  if (e.status === 403) return { message: "Only staff can review or voice film lines.", disableGeneration: false };
  if (e.status === 401 || e.message === "NOT_AUTHENTICATED_FOR_ENV") {
    return { message: "You are signed out. Sign in again.", disableGeneration: false };
  }
  if (e.status === 404) return { message: "This backend has no film-line routes yet.", disableGeneration: false };
  if (e.status === 400) {
    return { message: e.message ? `The request was refused: ${e.message}` : "The request was refused.", disableGeneration: false };
  }
  return { message: "Something went wrong. Try again.", disableGeneration: false };
}
