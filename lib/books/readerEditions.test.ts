import { describe, it, expect } from "vitest";
import {
  adaptReaderEditions,
  adaptRegenerateResult,
  type EditionLocale,
  type EditionUnit,
  type WireReaderEditions,
  type WireRegenerateResult,
} from "../api/bookReaderEditions";
import type { ReaderSourceContent } from "@/lib/books/readerSource";
import {
  activeWordId,
  bookPageCounts,
  describeOutcomes,
  describeOutstanding,
  describePlan,
  describeWork,
  editionRows,
  isRetryable,
  isWorking,
  localeProgress,
  outstandingUnits,
  planRequeue,
  planRetry,
  queuedWork,
  renderUnitText,
  scriptClass,
  sourceTextAt,
  sumPlans,
  unitNote,
  wordPieces,
} from "./readerEditions";

const unit = (path: string[], over: Partial<EditionUnit> = {}): EditionUnit => ({
  id: path.join("."),
  path,
  voiced: path.at(-1) === "text" && path[3] !== "illustration",
  status: "ready",
  text: "x",
  error: null,
  attempts: 0,
  audioUrl: null,
  durationMs: null,
  cues: [],
  words: {},
  ...over,
});

const source = {
  edition: {
    schema_version: 1,
    locale: "en",
    revision: "r",
    title: "Shoes",
    reading_direction: "ltr",
    pages: [
      { id: "p1", layout: "text", text: "Hello there", words: [] },
      {
        id: "p2",
        layout: "above",
        text: "Bye",
        words: [],
        illustration: { url: "u", alt: "A camel", aspect_ratio: 1 },
      },
    ],
  },
  assessment: {
    id: "a",
    questions: [
      {
        id: "q",
        prompt: "Who?",
        choices: [
          { id: "c1", text: "Saleh" },
          { id: "c2", text: "Ali" },
        ],
        correct_choice_id: "c1",
      },
    ],
  },
} as ReaderSourceContent;

const locale = (units: EditionUnit[], over: Partial<EditionLocale> = {}): EditionLocale => ({
  code: "ar",
  englishName: "Arabic",
  nativeName: "العربية",
  live: true,
  readingDirection: "rtl",
  status: "pending",
  error: null,
  rejectedText: null,
  attempts: 0,
  publishedRevision: null,
  units,
  ...over,
});

describe("unit paths", () => {
  it("reads the source by path", () => {
    expect(sourceTextAt(source, ["edition", "pages", "1", "illustration", "alt"])).toBe("A camel");
    expect(sourceTextAt(source, ["edition", "pages", "9", "text"])).toBeNull();
  });
});

describe("editionRows", () => {
  it("joins units to the source in reading order", () => {
    const rows = editionRows(
      source,
      locale([
        unit(["edition", "title"]),
        unit(["edition", "pages", "0", "text"]),
        unit(["edition", "pages", "1", "illustration", "alt"]),
        unit(["assessment", "questions", "0", "prompt"]),
        unit(["assessment", "questions", "0", "choices", "1", "text"]),
      ]),
    );
    expect(rows.map((r) => r.label)).toEqual(["Title", "Page 1", "Page 2", "Question 1"]);
    expect(rows[1].main?.voiced).toBe(true);
    expect(rows[1].sourceMain).toBe("Hello there");
    expect(rows[2].main).toBeNull();
    expect(rows[2].alt).not.toBeNull();
    expect(rows[3].choices).toHaveLength(1);
    expect(rows[3].sourceChoices).toEqual(["Saleh", "Ali"]);
  });
});

describe("progress and retry", () => {
  const units = [
    unit(["edition", "title"]),
    unit(["edition", "pages", "0", "text"], { status: "failed", text: null }),
    unit(["edition", "pages", "1", "text"], { status: "pending", text: null }),
    unit(["edition", "pages", "2", "text"], { status: "missing", text: null }),
  ];
  it("counts units", () => {
    expect(localeProgress(locale(units))).toEqual({ total: 4, ready: 1, failed: 1, unfinished: 2 });
  });
  it("is working only while the coordinator is queued or running", () => {
    expect(isWorking(locale(units, { status: "pending" }))).toBe(true);
    // A failed language is at rest though its units are still pending.
    expect(isWorking(locale(units, { status: "failed" }))).toBe(false);
    expect(isWorking(locale(units, { status: "ready" }))).toBe(false);
  });
  it("is retryable when the language or a unit failed, never while it is working", () => {
    expect(isRetryable(locale(units, { status: "failed" }))).toBe(true);
    expect(isRetryable(locale(units, { status: "stale" }))).toBe(true);
    expect(isRetryable(locale(units, { status: "pending" }))).toBe(false);
    expect(isRetryable(locale([unit(["edition", "title"])], { status: "ready" }))).toBe(false);
    expect(isRetryable(locale([], { status: "failed" }))).toBe(true);
  });
  it("says what a unit that is not ready is doing", () => {
    const pending = unit(["edition", "pages", "1", "text"], { status: "pending", text: null });
    const redone = unit(["edition", "pages", "1", "text"], { status: "pending", text: "old" });
    const retried = unit(["edition", "pages", "1", "text"], { status: "pending", text: null, attempts: 2 });
    expect(unitNote({ status: "pending" }, pending)).toBe("Waiting");
    expect(unitNote({ status: "pending" }, redone)).toBe("Being redone");
    expect(unitNote({ status: "failed" }, pending)).toBe("Not started (language failed)");
    expect(unitNote({ status: "failed" }, retried)).toBe("Not finished (language failed)");
    expect(unitNote({ status: "failed" }, redone)).toBe("Not finished (language failed)");
    expect(unitNote({ status: "missing" }, unit(["edition", "title"], { status: "missing", text: null }))).toBe(
      "Not queued",
    );
    expect(unitNote({ status: "failed" }, unit(["edition", "title"], { status: "stale" }))).toBe("Out of date");
    expect(unitNote({ status: "failed" }, unit(["edition", "title"]))).toBeNull();
    expect(unitNote({ status: "failed" }, unit(["edition", "title"], { status: "failed" }))).toBeNull();
  });
});

describe("cost", () => {
  const page = (i: number, over: Partial<EditionUnit> = {}) => unit(["edition", "pages", String(i), "text"], over);
  const alt = (i: number, over: Partial<EditionUnit> = {}) =>
    unit(["edition", "pages", String(i), "illustration", "alt"], over);
  const ready = (code: string) => locale([page(0), alt(0)], { code, status: "ready" });

  it("a whole language: one translation per unit, one voice call per narrated unit", () => {
    const l = ready("fr");
    expect(planRequeue(l, l.units)).toEqual({ units: 2, translations: 2, voiceCalls: 1 });
  });
  it("never translates the source language", () => {
    const l = ready("en");
    expect(planRequeue(l, l.units)).toEqual({ units: 2, translations: 0, voiceCalls: 1 });
  });
  it("text-only still voices a narrated unit, because narration follows its text", () => {
    const l = ready("fr");
    expect(planRequeue(l, [l.units[0]], { text: true, audio: false })).toEqual({
      units: 1,
      translations: 1,
      voiceCalls: 1,
    });
  });
  it("audio-only resets narrated units only and keeps their translation", () => {
    const l = ready("fr");
    expect(planRequeue(l, l.units, { text: false, audio: true })).toEqual({
      units: 1,
      translations: 0,
      voiceCalls: 1,
    });
  });

  // The worker stops a language at its first failed unit: the rest stay pending with no attempt.
  const stopped = (code = "fr") =>
    locale(
      [
        unit(["edition", "title"]),
        page(0),
        page(1, { status: "failed", text: "kept", attempts: 3 }),
        ...Array.from({ length: 10 }, (_, i) => page(i + 2, { status: "pending", text: null })),
        ...Array.from({ length: 11 }, (_, i) => alt(i, { status: "pending", text: null })),
      ],
      { code, status: "failed" },
    );

  it("a retry runs every unit that is not ready, the never-started ones included", () => {
    const l = stopped();
    expect(outstandingUnits(l)).toHaveLength(22);
    // 21 never-started units translate; the failed page keeps its text; 11 pages are voiced.
    expect(planRetry(l)).toEqual({ units: 22, translations: 21, voiceCalls: 11 });
    expect(describePlan(planRetry(l))).toBe("21 translations and 11 voice calls");
    expect(describeOutstanding(l)).toBe("22 of 24 units: 1 failed, 21 not finished");
  });
  it("a retry of the source language only voices", () => {
    expect(planRetry(stopped("en"))).toEqual({ units: 22, translations: 0, voiceCalls: 11 });
  });
  it("a retry translates again what is empty or out of date and keeps finished text", () => {
    const l = locale(
      [
        unit(["edition", "title"]),
        page(0, { status: "failed", text: "kept" }),
        page(1, { status: "failed", text: null }),
        page(2, { status: "stale", text: "old" }),
        page(3, { status: "pending", attempts: 2, text: null }),
        page(4, { status: "missing", text: null }),
      ],
      { code: "fr", status: "failed" },
    );
    expect(planRetry(l)).toEqual({ units: 5, translations: 4, voiceCalls: 5 });
  });
  it("a language whose units are all ready has nothing paid to retry", () => {
    const l = locale([unit(["edition", "title"]), page(0)], { status: "failed" });
    expect(planRetry(l)).toEqual({ units: 0, translations: 0, voiceCalls: 0 });
    expect(describePlan(planRetry(l))).toBe("no paid calls");
    expect(describeOutstanding(l)).toBe("the language itself is requeued (every unit is ready)");
  });
  it("one unit of a language that did not finish brings the outstanding units with it", () => {
    const l = stopped();
    // The ready page 0 again, plus the 22 outstanding units.
    expect(planRequeue(l, [l.units[1]])).toEqual({ units: 23, translations: 22, voiceCalls: 12 });
    // The failed page itself: counted once, translated again because text was asked for.
    expect(planRequeue(l, [l.units[2]])).toEqual({ units: 22, translations: 22, voiceCalls: 11 });
    expect(planRequeue(l, [l.units[2]], { text: false, audio: true })).toEqual({
      units: 22,
      translations: 21,
      voiceCalls: 11,
    });
  });
  it("sums and describes", () => {
    const sum = sumPlans([planRequeue(ready("fr"), ready("fr").units), planRetry(stopped())]);
    expect(sum).toEqual({ units: 24, translations: 23, voiceCalls: 12 });
    expect(describeWork(sum)).toBe("24 units (23 translations and 12 voice calls)");
    expect(describePlan({ translations: 1, voiceCalls: 0 })).toBe("1 translation");
    expect(describeWork({ units: 1, translations: 0, voiceCalls: 1 })).toBe("1 unit (1 voice call)");
  });
  it("reports the plan when the route counted only the units it reset", () => {
    const plan = planRetry(stopped());
    const reset = { unitsQueued: 1, translationCalls: 0, voiceCalls: 1, alreadyRunning: false };
    expect(queuedWork(plan, reset)).toEqual(plan);
    // A route that counts everything is taken at its word.
    const all = { unitsQueued: 23, translationCalls: 22, voiceCalls: 12, alreadyRunning: false };
    expect(queuedWork(plan, all)).toEqual({ units: 23, translations: 22, voiceCalls: 12 });
  });
});

describe("requeue outcomes", () => {
  const work = { units: 22, translations: 21, voiceCalls: 11 };
  it("one language queued", () => {
    expect(describeOutcomes([{ name: "French", kind: "queued", work }])).toEqual({
      queued: "Queued 22 units (21 translations and 11 voice calls). Progress updates here.",
      alreadyRunning: null,
      failed: null,
    });
  });
  it("a batch that half worked says what was queued and what was not", () => {
    expect(
      describeOutcomes([
        { name: "French", kind: "queued", work },
        { name: "Urdu", kind: "failed", reason: "HTTP 500" },
        { name: "Spanish", kind: "queued", work: { units: 1, translations: 0, voiceCalls: 1 } },
        { name: "Arabic", kind: "already-running" },
      ]),
    ).toEqual({
      queued: "Queued 23 units (21 translations and 12 voice calls) in French, Spanish. Progress updates here.",
      alreadyRunning: "Arabic: already being worked on, nothing new was queued.",
      failed: "Not queued: Urdu (HTTP 500).",
    });
  });
});

describe("narration text", () => {
  const library = new Map([
    ["w_1", "شَجَرة"],
    ["w_2", "جمل"],
  ]);
  it("shows a narrated unit's word tokens as the spelling they were voiced with", () => {
    expect(renderUnitText("to the {{word:w_1}}.", { w_1: "شجرة" }, library)).toBe("to the شجرة.");
  });
  it("shows the tokens of a unit that is not narrated as the word library spells them", () => {
    expect(renderUnitText("A {{word:w_2}} by the {{word:w_1}}", {}, library)).toBe("A جمل by the شَجَرة");
  });
  it("never shows a raw token", () => {
    expect(renderUnitText("A {{word:gone}}", {}, library)).toBe("A [word]");
    expect(renderUnitText(null, {}, library)).toBe("");
  });
  it("splits words the way the cues count them", () => {
    expect(wordPieces("a  bb c").map((w) => [w.id, w.text, w.space])).toEqual([
      ["w1", "a", "  "],
      ["w2", "bb", " "],
      ["w3", "c", ""],
    ]);
  });
  it("finds the word under the playhead", () => {
    const cues = [
      { word_id: "w1", start_ms: 0, end_ms: 400 },
      { word_id: "w2", start_ms: 500, end_ms: 900 },
    ];
    expect(activeWordId(cues, 100)).toBe("w1");
    expect(activeWordId(cues, 450)).toBeNull();
    expect(activeWordId(cues, 700)).toBe("w2");
  });
  it("sets Urdu in Nastaliq whatever its region, other right-to-left languages in Naskh", () => {
    expect(scriptClass({ code: "ur", readingDirection: "rtl" })).toContain("font-nastaliq");
    expect(scriptClass({ code: "ur-PK", readingDirection: "rtl" })).toContain("font-nastaliq");
    expect(scriptClass({ code: "ar", readingDirection: "rtl" })).toContain("font-naskh");
    expect(scriptClass({ code: "tr", readingDirection: "ltr" })).toBe("");
  });
});

describe("bookPageCounts", () => {
  it("shows the reader edition's pages when there is a source", () => {
    expect(bookPageCounts(0, source)).toEqual({
      legacy: 0,
      reader: 2,
      shown: 2,
    });
  });
  it("falls back to the legacy count", () => {
    expect(bookPageCounts(7, null)).toEqual({
      legacy: 7,
      reader: null,
      shown: 7,
    });
    expect(bookPageCounts(undefined, undefined).shown).toBe(0);
  });
});

describe("editions adapter", () => {
  const wire: WireReaderEditions = {
    book_id: "b",
    source_hash: "h",
    locales: [
      {
        code: "fr",
        english_name: "French",
        native_name: "Francais",
        locale_status: "live",
        live: true,
        reading_direction: "ltr",
        status: "failed",
        error: "boom",
        rejected_text: "bad",
        attempts: 2,
        updated_at: "t",
        progress: { ready: 0, total: 1 },
        published_revision: null,
        edition: null,
        units: [
          {
            id: "u",
            path: ["edition", "pages", "0", "text"],
            voiced: true,
            status: "ready",
            text: "Bonjour",
            error: null,
            attempts: 1,
            audio_url: "https://x/a.mp3",
            duration_ms: 1200,
            cues: [{ word_id: "w1", start_ms: 0, end_ms: 500 }],
            words: {},
            updated_at: "t",
          },
        ],
      },
    ],
  };
  it("maps the route's snake_case to the view's camelCase", () => {
    const out = adaptReaderEditions(wire);
    expect(out.locales[0]).toMatchObject({
      englishName: "French",
      nativeName: "Francais",
      live: true,
      readingDirection: "ltr",
      rejectedText: "bad",
      publishedRevision: null,
    });
    expect(out.locales[0].units[0]).toMatchObject({
      audioUrl: "https://x/a.mp3",
      durationMs: 1200,
    });
  });
  it("maps a requeue answer", () => {
    expect(
      adaptRegenerateResult({
        book_id: "b",
        locale: "fr",
        source_hash: "h",
        units_queued: 3,
        translation_calls: 2,
        voice_calls: 1,
      } as WireRegenerateResult),
    ).toEqual({ unitsQueued: 3, translationCalls: 2, voiceCalls: 1, alreadyRunning: false });
  });
  it("reads an answer that the language is already running, with or without counts", () => {
    expect(adaptRegenerateResult({ already_running: true })).toEqual({
      unitsQueued: 0,
      translationCalls: 0,
      voiceCalls: 0,
      alreadyRunning: true,
    });
    expect(adaptRegenerateResult({ state: "already_running", units_queued: 0 }).alreadyRunning).toBe(true);
    expect(adaptRegenerateResult({ state: "queued", units_queued: 4 }).alreadyRunning).toBe(false);
  });
});
