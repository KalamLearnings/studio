/**
 * Pure helpers for the Reader (v2) "Languages" view: how a book's language
 * editions are grouped, summarised and costed. No React, no fetching.
 */

import type {
  EditionLocale,
  EditionStatus,
  EditionUnit,
  RegenerateResult,
  ServiceName,
  ServiceStatus,
} from "@/lib/api/bookReaderEditions";
import type { ReaderSourceContent } from "./readerSource";
import { displayStoryText } from "./storyWords";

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
  /** Not ready and not failed: waiting, never started or out of date. */
  unfinished: number;
}

export function localeProgress(locale: EditionLocale): LocaleProgress {
  const count = (s: EditionStatus) => locale.units.filter((u) => u.status === s).length;
  const ready = count("ready");
  const failed = count("failed");
  return { total: locale.units.length, ready, failed, unfinished: locale.units.length - ready - failed };
}

/**
 * Whether the language is queued for the backend worker. A queued language
 * cannot be regenerated (that would pay for the same work twice), but it is
 * not always being worked on: see `isStopped`. A failed language is at rest,
 * whatever its units say: the worker stops at the first unit that fails and
 * leaves the rest pending.
 */
export function isQueued(locale: Pick<EditionLocale, "status">): boolean {
  return locale.status === "pending";
}

type Queued = Pick<EditionLocale, "status" | "work">;

/**
 * A queued language nobody is working on: the worker stopped or never started
 * (`stalled`), or a service it needs is refusing us (`blocked`). It stays that
 * way until someone starts it again.
 */
export function isStopped(locale: Queued): boolean {
  return isQueued(locale) && (locale.work?.state === "stalled" || locale.work?.state === "blocked");
}

/** Whether a retry has something to pick up. Never while the language is queued. */
export function isRetryable(locale: EditionLocale): boolean {
  if (isQueued(locale)) return false;
  return locale.status === "failed" || locale.status === "stale" || localeProgress(locale).failed > 0;
}

/** A language a person has to do something about: it failed, or it is queued and stopped. */
export function needsAttention(locale: EditionLocale): boolean {
  return isRetryable(locale) || isStopped(locale);
}

/** The badge of a language: its status, and for a queued one what it is doing. */
export function localeBadge(locale: Queued): { label: string; tone: "ok" | "busy" | "bad" | "quiet" } {
  if (locale.status === "ready") return { label: "Ready", tone: "ok" };
  if (locale.status === "failed") return { label: "Failed", tone: "bad" };
  if (locale.status === "stale") return { label: "Out of date", tone: "quiet" };
  if (locale.status === "missing") return { label: "Not queued", tone: "quiet" };
  if (locale.work?.state === "stalled") return { label: "Stopped", tone: "bad" };
  if (locale.work?.state === "blocked") return { label: "On hold", tone: "bad" };
  if (locale.work?.state === "queued") return { label: "Queued", tone: "busy" };
  return { label: "Working", tone: "busy" };
}

/**
 * How often the list refreshes by itself, in milliseconds; false when nothing
 * is queued. A stopped language changes only when someone starts it again (or
 * the backend's own sweep does), so it is checked less often.
 */
export function refreshEvery(locales: readonly Queued[]): number | false {
  const queued = locales.filter(isQueued);
  if (!queued.length) return false;
  return queued.every(isStopped) ? 30_000 : 8_000;
}

const SERVICE_WORDS: Record<ServiceName, { name: string; provider: string; work: string }> = {
  translator: { name: "translation service", provider: "OpenRouter", work: "Translations" },
  voice: { name: "voice service", provider: "ElevenLabs", work: "Narration" },
};

/** A failing service in plain words: what is wrong, and what to do. */
export function describeServiceFailure(service: ServiceStatus): { title: string; action: string } | null {
  if (!service.failing || !service.error) return null;
  const { name, provider, work } = SERVICE_WORDS[service.service];
  const hold = `${work} for every book ${service.service === "voice" ? "is" : "are"} on hold.`;
  switch (service.error.code) {
    case "no_credit":
      return {
        title: `The ${name} (${provider}) is out of credit. ${hold}`,
        action: `Top up ${provider}, then press Try again on a language.`,
      };
    case "auth":
      return {
        title: `The ${name} (${provider}) is rejecting our key. ${hold}`,
        action: "The key on this environment needs fixing. Then press Try again on a language.",
      };
    case "not_configured":
      return {
        title: `The ${name} (${provider}) has no key on this environment. ${hold}`,
        action: "A key has to be set on the backend. Then press Try again on a language.",
      };
    case "rate_limited":
      return {
        title: `The ${name} (${provider}) says we are sending too much. ${hold}`,
        action: "Wait a few minutes, then press Try again on a language.",
      };
    case "unavailable":
      return {
        title: `The ${name} (${provider}) is not answering. ${hold}`,
        action: "Wait a few minutes, then press Try again on a language.",
      };
  }
}

/**
 * What a queued language is doing, in the view's words. `stopped` languages
 * get a notice and a button; the others a quiet status line.
 */
export function describeWork(
  locale: Queued,
): { stopped: true; text: string; action: string } | { stopped: false; text: string } | null {
  if (!isQueued(locale)) return null;
  switch (locale.work?.state) {
    case "stalled":
      return {
        stopped: true,
        text: "Nothing is working on this language. It stopped before it finished.",
        action: "Start again",
      };
    case "blocked": {
      const blockedBy = locale.work.blockedBy;
      return {
        stopped: true,
        text: blockedBy
          ? `On hold: the ${SERVICE_WORDS[blockedBy].name} is refusing us. See the notice above.`
          : "On hold: a service is refusing us. See the notice above.",
        action: "Try again",
      };
    }
    case "queued":
      return { stopped: false, text: "Queued, it starts by itself" };
    default:
      return { stopped: false, text: "Working, this updates by itself" };
  }
}

/** What a unit that is not ready is doing, in the view's words; null for a ready or failed unit. */
export function unitNote(locale: Queued, unit: EditionUnit): string | null {
  if (unit.status === "ready" || unit.status === "failed") return null;
  if (unit.status === "stale") return "Out of date";
  if (isStopped(locale)) {
    if (locale.work?.state === "blocked") return "On hold";
    return unit.text ? "Not finished" : "Not started";
  }
  if (isQueued(locale)) return unit.text ? "Being redone" : "Waiting";
  if (locale.status === "failed") {
    return unit.text || unit.attempts > 0 ? "Not finished (language failed)" : "Not started (language failed)";
  }
  return "Not queued";
}

/** The paid work the worker does for one language. */
export interface RegeneratePlan {
  units: number;
  /** Translation calls (the source language is never translated). */
  translations: number;
  /** Narration (voice) calls. */
  voiceCalls: number;
}

/** Units the worker runs whenever the language is requeued: everything that is not ready. */
export function outstandingUnits(locale: EditionLocale): EditionUnit[] {
  return locale.units.filter((u) => u.status !== "ready");
}

/** A unit the worker cannot reuse the text of: it has none, or it was made from an older source. */
const needsTranslation = (u: EditionUnit) => !u.text || u.status === "stale";

/**
 * Everything the worker runs once `chosen` units of `locale` are reset and the
 * language is requeued. A requeued language runs every unit that is not ready,
 * so the plan is the chosen units plus the rest of the outstanding ones: after
 * a failure that includes the units that never started.
 *
 * Of the chosen units: a narrated unit is always voiced again (narration
 * follows its text); with text off only narrated units are reset and keep a
 * current translation. Of the others: finished text is kept and only the voice
 * runs. The source language is never translated.
 */
export function planRequeue(
  locale: EditionLocale,
  chosen: readonly EditionUnit[],
  what: { text: boolean; audio: boolean } = { text: true, audio: true },
): RegeneratePlan {
  const reset = what.text ? chosen : chosen.filter((u) => u.voiced);
  const others = outstandingUnits(locale).filter((u) => !reset.includes(u));
  const translated = [...(what.text ? reset : reset.filter(needsTranslation)), ...others.filter(needsTranslation)];
  return {
    units: reset.length + others.length,
    translations: locale.code === "en" ? 0 : translated.length,
    voiceCalls: [...reset, ...others].filter((u) => u.voiced).length,
  };
}

/** A retry resets nothing that is ready: it runs what is outstanding. */
export function planRetry(locale: EditionLocale): RegeneratePlan {
  return planRequeue(locale, []);
}

export function sumPlans(plans: readonly RegeneratePlan[]): RegeneratePlan {
  return plans.reduce(
    (a, p) => ({
      units: a.units + p.units,
      translations: a.translations + p.translations,
      voiceCalls: a.voiceCalls + p.voiceCalls,
    }),
    { units: 0, translations: 0, voiceCalls: 0 },
  );
}

/**
 * What a confirmed requeue will run: the plan made from the list, or the
 * route's own count where that is higher. The route may count only the units
 * it reset, which leaves out the ones that never started.
 */
export function queuedWork(plan: RegeneratePlan, result: RegenerateResult): RegeneratePlan {
  return {
    units: Math.max(plan.units, result.unitsQueued),
    translations: Math.max(plan.translations, result.translationCalls),
    voiceCalls: Math.max(plan.voiceCalls, result.voiceCalls),
  };
}

/** `3 translations and 3 voice calls`, `no paid calls`. */
export function describePlan(plan: Pick<RegeneratePlan, "translations" | "voiceCalls">): string {
  const parts: string[] = [];
  if (plan.translations) parts.push(`${plan.translations} translation${plan.translations === 1 ? "" : "s"}`);
  if (plan.voiceCalls) parts.push(`${plan.voiceCalls} voice call${plan.voiceCalls === 1 ? "" : "s"}`);
  return parts.length ? parts.join(" and ") : "no paid calls";
}

/** `5 units (3 translations and 2 voice calls)`. */
export function describeUnits(plan: RegeneratePlan): string {
  return `${plan.units} unit${plan.units === 1 ? "" : "s"} (${describePlan(plan)})`;
}

/** What a retry will run in one language: `33 of 40 units: 1 failed, 32 not finished`. */
export function describeOutstanding(locale: EditionLocale): string {
  const p = localeProgress(locale);
  const outstanding = p.failed + p.unfinished;
  if (!outstanding) return "the language itself is requeued (every unit is ready)";
  const parts: string[] = [];
  if (p.failed) parts.push(`${p.failed} failed`);
  if (p.unfinished) parts.push(`${p.unfinished} not finished`);
  return `${outstanding} of ${p.total} units: ${parts.join(", ")}`;
}

/** How one language's requeue went. */
export type RequeueOutcome =
  | { name: string; kind: "queued"; work: RegeneratePlan }
  | { name: string; kind: "already-running" }
  | { name: string; kind: "failed"; reason: string };

/**
 * The messages for a batch of requeues, one per kind of outcome, so a batch
 * that half worked says what was queued as well as what was not.
 */
export function describeOutcomes(outcomes: readonly RequeueOutcome[]): {
  queued: string | null;
  alreadyRunning: string | null;
  failed: string | null;
} {
  const queued = outcomes.filter((o) => o.kind === "queued");
  const running = outcomes.filter((o) => o.kind === "already-running");
  const failed = outcomes.filter((o) => o.kind === "failed");
  const names = (list: readonly RequeueOutcome[]) => list.map((o) => o.name).join(", ");
  const single = outcomes.length === 1;
  return {
    queued: queued.length
      ? `Queued ${describeUnits(sumPlans(queued.map((o) => o.work)))}${single ? "" : ` in ${names(queued)}`}. Progress updates here.`
      : null,
    alreadyRunning: running.length
      ? `${names(running)}: already being worked on, nothing new was queued.`
      : null,
    failed: failed.length
      ? `Not queued: ${failed.map((o) => `${o.name} (${o.reason})`).join("; ")}.`
      : null,
  };
}

/** Shown for a word token whose word is not in the library (or the library has not loaded). */
const UNKNOWN_WORD = "[word]";

/**
 * A text with each `{{word:<id>}}` token written as its word. A narrated unit
 * records the spelling it was voiced with; every other text (the English
 * source, a picture description, a question, a choice) takes the word
 * library's spelling.
 */
export function renderUnitText(
  text: string | null,
  voicedAs: Readonly<Record<string, string>>,
  librarySpelling: ReadonlyMap<string, string>,
): string {
  return displayStoryText(text ?? "", (id) => voicedAs[id] ?? librarySpelling.get(id) ?? UNKNOWN_WORD);
}

/** Urdu is set in Nastaliq, the other right-to-left languages in Naskh (the vowelled face Review uses). */
export function scriptClass(locale: Pick<EditionLocale, "code" | "readingDirection">): string {
  if (locale.code.toLowerCase().split("-")[0] === "ur") return "font-nastaliq leading-[2.1]";
  return locale.readingDirection === "rtl" ? "font-naskh leading-loose" : "";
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
  return Array.from(rendered.matchAll(/(\S+)(\s*)/g), (m, i) => ({
    id: `w${i + 1}`,
    text: m[1],
    space: m[2],
  }));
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
  return {
    legacy: legacyPages,
    reader: readerPages,
    shown: readerPages ?? legacyPages,
  };
}

export function formatDuration(ms: number | null): string {
  if (ms == null) return "";
  return `${(ms / 1000).toFixed(1)}s`;
}
