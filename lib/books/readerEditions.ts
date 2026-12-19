/**
 * Pure helpers for the Reader (v2) "Languages" view: how a book's language
 * editions are grouped, summarised and costed. No React, no fetching.
 */

import type { EditionLocale, EditionStatus, EditionUnit } from "@/lib/api/bookReader";
import type { ReaderSourceContent } from "./readerSource";
import { displayStoryText } from "./storyWords";

const RTL_CODES = new Set(["ar", "ur", "fa", "he", "ps", "sd", "ug", "ckb"]);

export function isRtl(code: string): boolean {
  return RTL_CODES.has(code.split("-")[0]);
}

/** The backend operations the Languages view needs that do not exist yet. */
export const READER_GAPS = {
  list: {
    endpoint: "GET /books/admin/:bookId/reader/editions",
    why: "Per-language status, unit progress, failure reasons, translated text and narration clips are only in content_translations, which Studio cannot read.",
  },
  regenerateLocale: {
    endpoint: "POST /books/admin/:bookId/reader/locales/:locale/regenerate",
    why: "A ready language cannot be redone: saving the same source only requeues languages that are not ready or pending.",
  },
  regenerateUnit: {
    endpoint: "POST /books/admin/:bookId/reader/locales/:locale/units/:unitId/regenerate",
    why: "No route requeues a single text or narration unit. Body would be { text: boolean, audio: boolean }.",
  },
} as const;

export type UnitKind = "title" | "page" | "alt" | "question" | "choice";

export function unitKind(path: readonly string[]): UnitKind {
  if (path[0] === "assessment") return path.includes("choices") ? "choice" : "question";
  if (path[1] === "title") return "title";
  return path[3] === "illustration" ? "alt" : "page";
}

/** The page index (0-based) of a page text or picture-description unit. */
export function unitPageIndex(path: readonly string[]): number | null {
  return path[1] === "pages" ? Number(path[2]) : null;
}

export function sourceTextAt(content: ReaderSourceContent, path: readonly string[]): string | null {
  let at: unknown = content;
  for (const key of path) {
    if (at == null || typeof at !== "object") return null;
    at = (at as Record<string, unknown>)[key];
  }
  return typeof at === "string" ? at : null;
}

export interface EditionRow {
  key: string;
  label: string;
  /** The page's narrated text, or the title / question prompt. */
  main: EditionUnit | null;
  /** A page's picture description. */
  alt: EditionUnit | null;
  /** Question choices, in order. */
  choices: EditionUnit[];
  /** English source text of `main`. */
  sourceMain: string | null;
  sourceAlt: string | null;
  sourceChoices: Array<string | null>;
}

/**
 * One row per title, page and question, in reading order, joining the
 * language's units to the English source by path.
 */
export function editionRows(source: ReaderSourceContent, locale: EditionLocale): EditionRow[] {
  const byPath = new Map(locale.units.map((u) => [u.path.join("/"), u]));
  const unit = (path: string[]) => byPath.get(path.join("/")) ?? null;
  const text = (path: string[]) => sourceTextAt(source, path);
  const rows: EditionRow[] = [];
  rows.push({
    key: "title",
    label: "Title",
    main: unit(["edition", "title"]),
    alt: null,
    choices: [],
    sourceMain: text(["edition", "title"]),
    sourceAlt: null,
    sourceChoices: [],
  });
  source.edition.pages.forEach((_, i) => {
    const page = ["edition", "pages", String(i)];
    rows.push({
      key: `page-${i}`,
      label: `Page ${i + 1}`,
      main: unit([...page, "text"]),
      alt: unit([...page, "illustration", "alt"]),
      choices: [],
      sourceMain: text([...page, "text"]),
      sourceAlt: text([...page, "illustration", "alt"]),
      sourceChoices: [],
    });
  });
  (source.assessment?.questions ?? []).forEach((q, i) => {
    const base = ["assessment", "questions", String(i)];
    rows.push({
      key: `question-${i}`,
      label: `Question ${i + 1}`,
      main: unit([...base, "prompt"]),
      alt: null,
      choices: q.choices
        .map((_, j) => unit([...base, "choices", String(j), "text"]))
        .filter((u): u is EditionUnit => !!u),
      sourceMain: q.prompt,
      sourceAlt: null,
      sourceChoices: q.choices.map((c) => c.text),
    });
  });
  return rows;
}

export interface LocaleProgress {
  total: number;
  ready: number;
  failed: number;
  pending: number;
  stale: number;
}

export function localeProgress(locale: EditionLocale): LocaleProgress {
  const count = (s: EditionStatus) => locale.units.filter((u) => u.status === s).length;
  return {
    total: locale.units.length,
    ready: count("ready"),
    failed: count("failed"),
    pending: count("pending"),
    stale: count("stale"),
  };
}

/** Whether the locale has anything a retry would pick up. */
export function isRetryable(locale: EditionLocale): boolean {
  return locale.status === "failed" || locale.status === "stale" || localeProgress(locale).failed > 0;
}

export interface RegeneratePlan {
  locales: number;
  /** Translation calls (the source language is never translated). */
  translations: number;
  /** Narration (voice) calls. */
  voiceCalls: number;
}

/** What regenerating `units` of `locale` calls: one translation per unit, one voice call per narrated unit. */
export function planRegenerate(
  locale: Pick<EditionLocale, "code">,
  units: ReadonlyArray<Pick<EditionUnit, "voiced">>,
  what: { text: boolean; audio: boolean } = { text: true, audio: true },
): RegeneratePlan {
  return {
    locales: 1,
    translations: what.text && locale.code !== "en" ? units.length : 0,
    voiceCalls: what.audio ? units.filter((u) => u.voiced).length : 0,
  };
}

export function sumPlans(plans: readonly RegeneratePlan[]): RegeneratePlan {
  return plans.reduce(
    (a, p) => ({
      locales: a.locales + p.locales,
      translations: a.translations + p.translations,
      voiceCalls: a.voiceCalls + p.voiceCalls,
    }),
    { locales: 0, translations: 0, voiceCalls: 0 },
  );
}

/** The units a "retry failed" on this language redoes: every unit that is not ready. */
export function failedUnits(locale: EditionLocale): EditionUnit[] {
  return locale.units.filter((u) => u.status === "failed" || u.status === "stale");
}

/** `3 translations and 3 voice calls`, `no calls`. */
export function describePlan(plan: Omit<RegeneratePlan, "locales">): string {
  const parts: string[] = [];
  if (plan.translations) parts.push(`${plan.translations} translation${plan.translations === 1 ? "" : "s"}`);
  if (plan.voiceCalls) parts.push(`${plan.voiceCalls} voice call${plan.voiceCalls === 1 ? "" : "s"}`);
  return parts.length ? parts.join(" and ") : "no paid calls";
}

/** A unit's text with each word token shown as the spelling it was voiced with. */
export function renderUnitText(unit: Pick<EditionUnit, "text" | "words">): string {
  return displayStoryText(unit.text ?? "", (id) => unit.words[id]);
}

export interface WordPiece {
  /** `w1`, `w2`, ... the id the narration cues use. */
  id: string;
  text: string;
  /** The whitespace after the word. */
  space: string;
}

/** The rendered text split the way the narration cues count words (`\S+`). */
export function wordPieces(rendered: string): WordPiece[] {
  return Array.from(rendered.matchAll(/(\S+)(\s*)/g), (m, i) => ({ id: `w${i + 1}`, text: m[1], space: m[2] }));
}

/** The cue under `ms`, or null in a gap between words. */
export function activeWordId(cues: EditionUnit["cues"], ms: number): string | null {
  return cues.find((c) => ms >= c.start_ms && ms <= c.end_ms)?.word_id ?? null;
}

/**
 * The page count for a book's header: the reader edition's pages when the book
 * has a reader source, else the legacy v1 page count.
 */
export function bookPageCounts(legacy: number | undefined, source: ReaderSourceContent | null | undefined) {
  const legacyPages = legacy ?? 0;
  const readerPages = source ? source.edition.pages.length : null;
  return { legacy: legacyPages, reader: readerPages, shown: readerPages ?? legacyPages };
}

export function formatDuration(ms: number | null): string {
  if (ms == null) return "";
  return `${(ms / 1000).toFixed(1)}s`;
}
