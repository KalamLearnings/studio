/**
 * The mark editor's cues mode (TIMED_AUDIO_ASSET_DESIGN.md 10): a take timed
 * by word has one span per word of its text (gaps allowed between them) and
 * named cue marks in ms. A reviewer drags a word's start or end, drags or
 * places a cue pin, and sends only what changed; the backend runs the checks
 * again and refuses timing that fails (`400 TAKE_MARKS_INVALID`). Pure: the
 * component draws, the hook decodes.
 */

export interface WordSpan {
  startMs: number;
  endMs: number;
}

export type CueMarks = Record<string, number>;

/** The shortest word kept while dragging an edge. */
export const MIN_WORD_MS = 20;

/** The words of a take's text, split as the backend splits them (`readerWords`: runs of non-space). */
export function wordLabels(text: string | null | undefined): string[] {
  return text ? Array.from(text.matchAll(/\S+/g), (m) => m[0]) : [];
}

const round = (ms: number) => Math.round(ms);

/**
 * The spans with one edge of word `index` moved to `ms`: a start stays after
 * the word before it ends and before its own end; an end stays after its own
 * start and before the next word starts (or the take ends).
 */
export function moveWordEdge(
  words: readonly WordSpan[],
  index: number,
  edge: "start" | "end",
  ms: number,
  durationMs: number,
): WordSpan[] {
  const next = words.map((w) => ({ ...w }));
  const w = next[index];
  if (!w) return next;
  if (edge === "start") {
    const lo = index > 0 ? next[index - 1].endMs : 0;
    const hi = w.endMs - MIN_WORD_MS;
    if (lo > hi) return next;
    w.startMs = round(Math.min(hi, Math.max(lo, ms)));
  } else {
    const lo = w.startMs + MIN_WORD_MS;
    const hi = index < next.length - 1 ? next[index + 1].startMs : durationMs;
    if (lo > hi) return next;
    w.endMs = round(Math.min(hi, Math.max(lo, ms)));
  }
  return next;
}

/** The marks with `cue` at `ms`, kept inside the take. */
export function moveCue(marks: Readonly<CueMarks>, cue: string, ms: number, durationMs: number): CueMarks {
  return { ...marks, [cue]: round(Math.min(Math.max(0, durationMs), Math.max(0, ms))) };
}

export type WordEdge = { index: number; edge: "start" | "end" };

/** The word edge nearest to `ms` within `toleranceMs`, or null. On a tie the end of the earlier word wins. */
export function nearestWordEdge(words: readonly WordSpan[], ms: number, toleranceMs: number): WordEdge | null {
  let best: WordEdge | null = null;
  let bestDist = Infinity;
  for (let index = 0; index < words.length; index++) {
    for (const edge of ["start", "end"] as const) {
      const d = Math.abs((edge === "start" ? words[index].startMs : words[index].endMs) - ms);
      if (d <= toleranceMs && d < bestDist) {
        best = { index, edge };
        bestDist = d;
      }
    }
  }
  return best;
}

/** The cue pin nearest to `ms` within `toleranceMs`, or null. */
export function nearestCue(marks: Readonly<CueMarks>, ms: number, toleranceMs: number): string | null {
  let best: string | null = null;
  let bestDist = Infinity;
  for (const [cue, at] of Object.entries(marks)) {
    const d = Math.abs(at - ms);
    if (d <= toleranceMs && d < bestDist) {
      best = cue;
      bestDist = d;
    }
  }
  return best;
}

export function wordsEqual(a: readonly WordSpan[] | null | undefined, b: readonly WordSpan[] | null | undefined): boolean {
  if (!a || !b || a.length !== b.length) return false;
  return a.every((w, i) => w.startMs === b[i].startMs && w.endMs === b[i].endMs);
}

export function cueMarksEqual(a: Readonly<CueMarks> | null | undefined, b: Readonly<CueMarks> | null | undefined): boolean {
  const ak = Object.keys(a ?? {}).sort();
  const bk = Object.keys(b ?? {}).sort();
  return ak.length === bk.length && ak.every((k, i) => k === bk[i] && a![k] === b![k]);
}

/** The cues of the line with no time in this take, in name order. */
export function unplacedCues(cues: readonly string[], marks: Readonly<CueMarks> | null | undefined): string[] {
  return cues.filter((c) => typeof marks?.[c] !== "number").sort();
}

/** The word a time falls in (by its span), or null in a gap. */
export function wordAt(words: readonly WordSpan[], ms: number): number | null {
  const i = words.findIndex((w) => w.startMs <= ms && ms < w.endMs);
  return i < 0 ? null : i;
}

/**
 * The marks body of `PUT .../takes/:takeId/marks`: only what the reviewer
 * changed. Words sent without marks make the backend place the cues again
 * from the take's anchors; null when nothing changed.
 */
export function cueCorrection(
  original: { words: readonly WordSpan[]; marks: Readonly<CueMarks> },
  edited: { words: readonly WordSpan[]; marks: Readonly<CueMarks> },
): { words?: WordSpan[]; marks?: CueMarks } | null {
  const body: { words?: WordSpan[]; marks?: CueMarks } = {};
  if (!wordsEqual(original.words, edited.words)) body.words = edited.words.map((w) => ({ startMs: w.startMs, endMs: w.endMs }));
  if (!cueMarksEqual(original.marks, edited.marks)) body.marks = { ...edited.marks };
  return body.words || body.marks ? body : null;
}
