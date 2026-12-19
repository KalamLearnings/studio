import { describe, it, expect } from "vitest";
import {
  adaptReaderEditions,
  adaptRegenerateResult,
  type EditionLocale,
  type EditionUnit,
  type WireReaderEditions,
} from "../api/bookReaderEditions";
import type { ReaderSourceContent } from "@/lib/books/readerSource";
import {
  activeWordId,
  bookPageCounts,
  describePlan,
  editionRows,
  isRetryable,
  isRtl,
  localeProgress,
  planRegenerate,
  planRetry,
  retryUnits,
  renderUnitText,
  sourceTextAt,
  sumPlans,
  unitKind,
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
  updatedAt: null,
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
  localeStatus: "live",
  live: true,
  readingDirection: "rtl",
  status: "pending",
  error: null,
  rejectedText: null,
  attempts: 0,
  updatedAt: null,
  publishedRevision: null,
  units,
  ...over,
});

describe("unit paths", () => {
  it("classifies units", () => {
    expect(unitKind(["edition", "title"])).toBe("title");
    expect(unitKind(["edition", "pages", "1", "text"])).toBe("page");
    expect(unitKind(["edition", "pages", "1", "illustration", "alt"])).toBe("alt");
    expect(unitKind(["assessment", "questions", "0", "prompt"])).toBe("question");
    expect(unitKind(["assessment", "questions", "0", "choices", "1", "text"])).toBe("choice");
  });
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
  ];
  it("counts units", () => {
    expect(localeProgress(locale(units))).toEqual({
      total: 3,
      ready: 1,
      failed: 1,
      pending: 1,
      stale: 0,
    });
  });
  it("is retryable when the language or a unit failed", () => {
    expect(isRetryable(locale(units))).toBe(true);
    expect(isRetryable(locale([unit(["edition", "title"])], { status: "ready" }))).toBe(false);
    expect(isRetryable(locale([], { status: "failed" }))).toBe(true);
  });
});

describe("cost", () => {
  const two = [{ voiced: true }, { voiced: false }];
  it("one translation per unit, one voice call per narrated unit", () => {
    expect(planRegenerate({ code: "fr" }, two)).toEqual({
      locales: 1,
      translations: 2,
      voiceCalls: 1,
    });
  });
  it("never translates the source language", () => {
    expect(planRegenerate({ code: "en" }, two)).toEqual({
      locales: 1,
      translations: 0,
      voiceCalls: 1,
    });
  });
  it("text-only still voices narrated units, because narration follows its text", () => {
    expect(planRegenerate({ code: "fr" }, two, { text: true, audio: false })).toEqual({
      locales: 1,
      translations: 2,
      voiceCalls: 1,
    });
  });
  it("audio-only queues narrated units only and keeps their translation", () => {
    expect(planRegenerate({ code: "fr" }, two, { text: false, audio: true })).toEqual({
      locales: 1,
      translations: 0,
      voiceCalls: 1,
    });
  });
  it("estimates a retry: finished text is kept, stale and empty units translate again", () => {
    const l = locale(
      [
        unit(["edition", "title"]),
        unit(["edition", "pages", "0", "text"], {
          status: "failed",
          text: "kept",
        }),
        unit(["edition", "pages", "1", "text"], {
          status: "failed",
          text: null,
        }),
        unit(["edition", "pages", "2", "text"], {
          status: "stale",
          text: "old",
        }),
        unit(["edition", "pages", "3", "text"], {
          status: "pending",
          attempts: 2,
          text: null,
        }),
        unit(["edition", "pages", "4", "text"], {
          status: "pending",
          attempts: 0,
          text: null,
        }),
      ],
      { code: "fr" },
    );
    expect(retryUnits(l)).toHaveLength(4);
    expect(planRetry(l)).toEqual({
      locales: 1,
      translations: 3,
      voiceCalls: 4,
    });
  });
  it("sums and describes", () => {
    const sum = sumPlans([planRegenerate({ code: "fr" }, two), planRegenerate({ code: "ur" }, two)]);
    expect(sum).toEqual({ locales: 2, translations: 4, voiceCalls: 2 });
    expect(describePlan(sum)).toBe("4 translations and 2 voice calls");
    expect(describePlan({ translations: 1, voiceCalls: 0 })).toBe("1 translation");
    expect(describePlan({ translations: 0, voiceCalls: 0 })).toBe("no paid calls");
  });
});

describe("narration text", () => {
  it("shows word tokens as the spelling they were voiced with", () => {
    expect(renderUnitText({ text: "to the {{word:w_1}}.", words: { w_1: "شجرة" } })).toBe("to the شجرة.");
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
  it("knows right-to-left languages", () => {
    expect(isRtl("ar")).toBe(true);
    expect(isRtl("ur")).toBe(true);
    expect(isRtl("tr")).toBe(false);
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
    expect(out.bookId).toBe("b");
    expect(out.sourceHash).toBe("h");
    expect(out.locales[0]).toMatchObject({
      englishName: "French",
      nativeName: "Francais",
      localeStatus: "live",
      live: true,
      readingDirection: "ltr",
      rejectedText: "bad",
      publishedRevision: null,
    });
    expect(out.locales[0].units[0]).toMatchObject({
      audioUrl: "https://x/a.mp3",
      durationMs: 1200,
      updatedAt: "t",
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
      }),
    ).toEqual({
      bookId: "b",
      locale: "fr",
      unitsQueued: 3,
      translationCalls: 2,
      voiceCalls: 1,
    });
  });
});
