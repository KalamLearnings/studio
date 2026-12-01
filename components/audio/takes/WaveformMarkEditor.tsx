"use client";

import * as React from "react";
import { Loader2, MapPin, Pause, Play, RotateCcw, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useTakeWaveform, type TakeWaveformState } from "@/lib/hooks/useTakeWaveform";
import { computePeaks, msToX, xToMs, type Peaks } from "@/lib/audio/waveform";
import {
  cueCorrection,
  moveCue,
  moveWordEdge,
  nearestCue,
  nearestWordEdge,
  unplacedCues,
  type CueMarks,
  type WordEdge,
  type WordSpan,
} from "@/lib/audio/cueMarks";
import {
  PHASE_COLORS,
  flaggedUnits,
  marksEqual,
  moveMark,
  nearestMovableMark,
  suspectBoundaries,
  takeFlagText,
} from "@/lib/blendWord/marks";
import type { BlendReviewTake } from "@/lib/blendWord/takes";

/** How close (px) the pointer must be to grab a boundary, an edge or a pin. */
const GRAB_PX = 8;

type SaveResult = { ok: boolean; message?: string; lines?: string[] };

// ---------------------------------------------------------------------------
// Shared: the decoded waveform, its width and its drawing
// ---------------------------------------------------------------------------

function useWaveformSurface(url: string | null) {
  const wave = useTakeWaveform(url);
  const [width, setWidth] = React.useState(600);
  const wrap = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setWidth(Math.max(200, Math.floor(entry.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const peaks = React.useMemo(() => (wave.data ? computePeaks(wave.data.samples, width) : null), [wave.data, width]);
  return { wave, width, wrap, peaks };
}

/** Sizes the canvas for the device pixel ratio and clears it. */
function prepareCanvas(c: HTMLCanvasElement | null, width: number, height: number): CanvasRenderingContext2D | null {
  const ctx = c?.getContext("2d");
  if (!c || !ctx) return null;
  const dpr = window.devicePixelRatio || 1;
  c.width = width * dpr;
  c.height = height * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);
  return ctx;
}

function drawPeaks(ctx: CanvasRenderingContext2D, peaks: Peaks | null, top: number, h: number) {
  if (!peaks) return;
  const mid = top + h / 2;
  ctx.fillStyle = "rgb(100, 116, 139)";
  for (let i = 0; i < peaks.max.length; i++) {
    const y1 = mid - peaks.max[i] * (h / 2 - 6);
    const y2 = mid - peaks.min[i] * (h / 2 - 6);
    ctx.fillRect(i, y1, 1, Math.max(1, y2 - y1));
  }
}

function WaveformFrame({
  wrap,
  wave,
  children,
}: {
  wrap: React.RefObject<HTMLDivElement>;
  wave: TakeWaveformState;
  children: React.ReactNode;
}) {
  return (
    <>
      <div ref={wrap} className="relative w-full rounded-md border bg-background">
        {children}
        {wave.loading && (
          <div className="absolute inset-0 flex items-center justify-center text-xs text-muted-foreground">
            <Loader2 className="mr-1 h-4 w-4 animate-spin" /> Loading the audio...
          </div>
        )}
      </div>
      {wave.error && <p className="text-sm text-destructive">{wave.error} The marks are still shown.</p>}
    </>
  );
}

function SaveBar({
  summary,
  changed,
  pending,
  onReset,
  onSave,
  extra,
  saveLabel,
}: {
  summary: React.ReactNode;
  changed: boolean;
  pending: boolean;
  onReset: () => void;
  onSave: () => void;
  extra?: React.ReactNode;
  saveLabel: string;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="text-xs text-muted-foreground" dir="ltr">
        {summary}
      </div>
      <div className="flex flex-wrap gap-2">
        {extra}
        <Button type="button" variant="ghost" size="sm" disabled={!changed || pending} onClick={onReset}>
          <RotateCcw className="mr-1 h-3.5 w-3.5" /> Reset
        </Button>
        <Button type="button" size="sm" disabled={!changed || pending} onClick={onSave}>
          {pending ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <Save className="mr-1 h-3.5 w-3.5" />}
          {saveLabel}
        </Button>
      </div>
    </div>
  );
}

function SaveOutcome({ result }: { result: SaveResult | null }) {
  if (!result) return null;
  if (result.ok) return <p className="text-xs text-emerald-700 dark:text-emerald-400">{result.message}</p>;
  return (
    <div role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 p-2 text-sm text-destructive">
      <p>{result.message}</p>
      {result.lines && (
        <ul className="mt-1 list-disc pl-5 text-xs">
          {result.lines.map((l, i) => (
            <li key={i}>{l}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// The editor: two modes
// ---------------------------------------------------------------------------

interface BoundariesModeProps {
  /** Syllables or segments: the units' boundaries, first and last fixed. */
  mode: "boundaries";
  take: BlendReviewTake;
  /** The units, to label the regions between the marks. */
  units: readonly { text: string }[];
  onSave: (marks: number[]) => Promise<SaveResult>;
}

/** The take of a line or a page timed by word. */
export interface CuesTake {
  url: string | null;
  durationMs: number | null;
  words: readonly WordSpan[];
  marks: Readonly<CueMarks> | null;
  qaFlags: readonly { check: string; message: string }[];
}

interface CuesModeProps {
  /** Words (drag a start or an end, gaps allowed) and named cue pins. */
  mode: "cues";
  take: CuesTake;
  /** The words of the take's text, one per span. */
  labels: readonly string[];
  /** The owner's cue ids (each should have a pin). */
  cues: readonly string[];
  /** Cue id -> the words it sits on, in the take's language, for the legend. */
  anchors?: Readonly<Record<string, string>> | null;
  flagText: (flag: { check: string; message: string }) => string;
  onSave: (body: { words?: WordSpan[]; marks?: CueMarks }) => Promise<SaveResult>;
}

export type WaveformMarkEditorProps = BoundariesModeProps | CuesModeProps;

/**
 * A take's waveform (decoded in the browser) with its marks
 * (TIMED_AUDIO_ASSET_DESIGN.md 10). Boundaries mode: a syllable or segment
 * boundary is dragged. Cues mode: a word's start or end is dragged and named
 * cue pins are dragged or placed. The backend runs the checks again on save
 * and refuses marks that fail; the reasons show under the waveform.
 */
export function WaveformMarkEditor(props: WaveformMarkEditorProps) {
  return props.mode === "cues" ? <CuesEditor {...props} /> : <BoundariesEditor {...props} />;
}

// ---------------------------------------------------------------------------
// Boundaries mode (blend words)
// ---------------------------------------------------------------------------

const B_HEIGHT = 140;
const B_LABEL_BAND = 22;

function BoundariesEditor({ take, units, onSave }: BoundariesModeProps) {
  const { wave, width, wrap, peaks } = useWaveformSurface(take.url);
  // Keyed on the values: the queue's polling returns new arrays with the same marks,
  // which must not reset a boundary the reviewer is moving.
  const originalKey = (take.marks ?? []).join(",");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const original = React.useMemo(() => take.marks ?? [], [originalKey]);
  const [marks, setMarks] = React.useState<number[]>(original);
  const [dragging, setDragging] = React.useState<number | null>(null);
  const [pending, setPending] = React.useState(false);
  const [result, setResult] = React.useState<SaveResult | null>(null);
  const canvas = React.useRef<HTMLCanvasElement>(null);

  React.useEffect(() => setMarks(original), [original]);

  const durationMs = Math.max(wave.data?.durationMs ?? 0, original[original.length - 1] ?? 0, take.durationMs ?? 0);
  const suspects = React.useMemo(() => suspectBoundaries(take.qaFlags, marks.length), [take.qaFlags, marks.length]);
  const shaded = React.useMemo(() => flaggedUnits(take.qaFlags), [take.qaFlags]);
  const changed = !marksEqual(marks, original);

  React.useEffect(() => {
    const ctx = prepareCanvas(canvas.current, width, B_HEIGHT);
    if (!ctx) return;
    const x = (ms: number) => msToX(ms, durationMs, width);
    const top = B_LABEL_BAND;
    const h = B_HEIGHT - B_LABEL_BAND;

    for (const u of shaded) {
      if (marks[u] === undefined || marks[u + 1] === undefined) continue;
      ctx.fillStyle = "rgba(239, 68, 68, 0.10)";
      ctx.fillRect(x(marks[u]), top, x(marks[u + 1]) - x(marks[u]), h);
    }
    // The stored phases fit the stored marks only; the backend refits them on save.
    if (!changed) {
      for (const p of take.phases ?? []) {
        ctx.fillStyle = PHASE_COLORS[p.kind] ?? "transparent";
        ctx.fillRect(x(p.startMs), top + h - 10, x(p.endMs) - x(p.startMs), 10);
      }
    }

    drawPeaks(ctx, peaks, top, h);

    ctx.font = "16px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (let i = 0; i < marks.length - 1; i++) {
      const label = units[i]?.text;
      if (!label) continue;
      ctx.fillStyle = shaded.includes(i) ? "rgb(220, 38, 38)" : "rgb(71, 85, 105)";
      ctx.fillText(label, (x(marks[i]) + x(marks[i + 1])) / 2, B_LABEL_BAND / 2 + 1);
    }

    marks.forEach((m, i) => {
      const fixed = i === 0 || i === marks.length - 1;
      const suspect = suspects.includes(i);
      ctx.strokeStyle = suspect ? "rgb(220, 38, 38)" : fixed ? "rgb(148, 163, 184)" : "rgb(37, 99, 235)";
      ctx.lineWidth = dragging === i ? 3 : suspect ? 2.5 : fixed ? 1 : 2;
      const px = Math.min(width - 1, Math.max(1, x(m)));
      ctx.beginPath();
      ctx.moveTo(px, top);
      ctx.lineTo(px, B_HEIGHT);
      ctx.stroke();
      if (!fixed) {
        ctx.fillStyle = ctx.strokeStyle;
        ctx.fillRect(px - 4, top, 8, 6);
      }
    });
  }, [width, durationMs, peaks, marks, suspects, shaded, dragging, changed, take.phases, units]);

  const msAt = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return xToMs(e.clientX - rect.left, durationMs, rect.width);
  };
  const tolerance = (GRAB_PX / width) * durationMs;

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const index = nearestMovableMark(marks, msAt(e), tolerance);
    if (index === null) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(index);
    setResult(null);
  };
  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const ms = msAt(e);
    if (dragging !== null) setMarks((m) => moveMark(m, dragging, ms));
    else e.currentTarget.style.cursor = nearestMovableMark(marks, ms, tolerance) !== null ? "ew-resize" : "default";
  };
  const onPointerUp = () => setDragging(null);

  const save = async () => {
    setPending(true);
    setResult(null);
    const res = await onSave(marks);
    setPending(false);
    setResult(res.ok ? { ok: true, message: "The marks passed the checks and were saved." } : res);
  };

  return (
    <div className="space-y-2">
      <WaveformFrame wrap={wrap} wave={wave}>
        <canvas
          ref={canvas}
          style={{ width: "100%", height: B_HEIGHT, touchAction: "none" }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          aria-label="Waveform with syllable boundaries. Drag a blue or red line to move a boundary."
        />
      </WaveformFrame>

      {take.qaFlags.length > 0 && (
        <ul className="space-y-0.5 text-xs text-amber-700 dark:text-amber-400">
          {take.qaFlags.map((f, i) => (
            <li key={i}>{takeFlagText(f, units)}</li>
          ))}
        </ul>
      )}

      <SaveBar
        summary={<>Boundaries (ms): {marks.map((m) => Math.round(m)).join(" | ")}</>}
        changed={changed}
        pending={pending}
        onReset={() => {
          setMarks(original);
          setResult(null);
        }}
        onSave={save}
        saveLabel="Save marks"
      />
      <SaveOutcome result={result} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Cues mode (film lines, book pages)
// ---------------------------------------------------------------------------

const C_HEIGHT = 170;
/** The top band holds the cue pins' heads and names: a press there grabs a pin. */
const C_CUE_BAND = 24;
const C_LABEL_BAND = 22;
const CUE_COLOR = "rgb(147, 51, 234)";

type CueDrag = { kind: "edge"; edge: WordEdge } | { kind: "cue"; cue: string };

function CuesEditor({ take, labels, cues, anchors, flagText, onSave }: CuesModeProps) {
  const { wave, width, wrap, peaks } = useWaveformSurface(take.url);
  // Keyed on the values, so a list read again with the same timing does not reset an edit.
  const originalKey = JSON.stringify([take.words, take.marks ?? {}]);
  const original = React.useMemo(
    () => ({ words: take.words.map((w) => ({ startMs: w.startMs, endMs: w.endMs })), marks: { ...(take.marks ?? {}) } }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [originalKey],
  );
  const [words, setWords] = React.useState<WordSpan[]>(original.words);
  const [marks, setMarks] = React.useState<CueMarks>(original.marks);
  const [dragging, setDragging] = React.useState<CueDrag | null>(null);
  const [placing, setPlacing] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);
  const [result, setResult] = React.useState<SaveResult | null>(null);
  const [playheadMs, setPlayheadMs] = React.useState<number | null>(null);
  const canvas = React.useRef<HTMLCanvasElement>(null);
  const audio = React.useRef<HTMLAudioElement | null>(null);
  const frame = React.useRef<number | null>(null);

  React.useEffect(() => {
    setWords(original.words);
    setMarks(original.marks);
  }, [original]);

  React.useEffect(
    () => () => {
      audio.current?.pause();
      if (frame.current !== null) cancelAnimationFrame(frame.current);
    },
    [],
  );

  const lastEnd = words[words.length - 1]?.endMs ?? 0;
  const durationMs = Math.max(wave.data?.durationMs ?? 0, take.durationMs ?? 0, lastEnd);
  const body = cueCorrection(original, { words, marks });
  const changed = body !== null;
  const missing = unplacedCues(cues, marks);

  React.useEffect(() => {
    const ctx = prepareCanvas(canvas.current, width, C_HEIGHT);
    if (!ctx) return;
    const x = (ms: number) => Math.min(width - 1, Math.max(1, msToX(ms, durationMs, width)));
    const top = C_CUE_BAND + C_LABEL_BAND;
    const h = C_HEIGHT - top;

    words.forEach((w, i) => {
      ctx.fillStyle = i % 2 === 0 ? "rgba(37, 99, 235, 0.08)" : "rgba(37, 99, 235, 0.14)";
      ctx.fillRect(x(w.startMs), top, x(w.endMs) - x(w.startMs), h);
    });

    drawPeaks(ctx, peaks, top, h);

    ctx.font = "14px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    words.forEach((w, i) => {
      const label = labels[i];
      if (!label) return;
      ctx.fillStyle = "rgb(71, 85, 105)";
      ctx.fillText(label, (x(w.startMs) + x(w.endMs)) / 2, C_CUE_BAND + C_LABEL_BAND / 2 + 1, Math.max(20, x(w.endMs) - x(w.startMs)));
    });

    words.forEach((w, i) => {
      for (const edge of ["start", "end"] as const) {
        const active = dragging?.kind === "edge" && dragging.edge.index === i && dragging.edge.edge === edge;
        ctx.strokeStyle = "rgb(37, 99, 235)";
        ctx.lineWidth = active ? 3 : 1.5;
        const px = x(edge === "start" ? w.startMs : w.endMs);
        ctx.beginPath();
        ctx.moveTo(px, top);
        ctx.lineTo(px, C_HEIGHT);
        ctx.stroke();
        ctx.fillStyle = ctx.strokeStyle;
        ctx.fillRect(edge === "start" ? px : px - 5, top, 5, 6);
      }
    });

    ctx.font = "11px sans-serif";
    for (const [cue, ms] of Object.entries(marks)) {
      const active = dragging?.kind === "cue" && dragging.cue === cue;
      const px = x(ms);
      ctx.strokeStyle = CUE_COLOR;
      ctx.lineWidth = active ? 3 : 2;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(px, C_CUE_BAND - 6);
      ctx.lineTo(px, C_HEIGHT);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = CUE_COLOR;
      ctx.beginPath();
      ctx.arc(px, C_CUE_BAND - 10, 5, 0, Math.PI * 2);
      ctx.fill();
      const right = px < width - 80;
      ctx.textAlign = right ? "left" : "right";
      ctx.fillText(cue, right ? px + 8 : px - 8, C_CUE_BAND - 10);
    }

    if (playheadMs !== null) {
      ctx.strokeStyle = "rgb(16, 185, 129)";
      ctx.lineWidth = 2;
      const px = x(playheadMs);
      ctx.beginPath();
      ctx.moveTo(px, 0);
      ctx.lineTo(px, C_HEIGHT);
      ctx.stroke();
    }
  }, [width, durationMs, peaks, words, marks, labels, dragging, playheadMs]);

  const msAt = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return xToMs(e.clientX - rect.left, durationMs, rect.width);
  };
  const inCueBand = (e: React.PointerEvent<HTMLCanvasElement>) => e.clientY - e.currentTarget.getBoundingClientRect().top < C_CUE_BAND;
  const tolerance = (GRAB_PX / width) * durationMs;

  const grab = (e: React.PointerEvent<HTMLCanvasElement>): CueDrag | null => {
    const ms = msAt(e);
    const cue = nearestCue(marks, ms, tolerance);
    if (cue && (inCueBand(e) || !nearestWordEdge(words, ms, tolerance))) return { kind: "cue", cue };
    const edge = inCueBand(e) ? null : nearestWordEdge(words, ms, tolerance);
    return edge ? { kind: "edge", edge } : null;
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    setResult(null);
    if (placing) {
      setMarks((m) => moveCue(m, placing, msAt(e), durationMs));
      e.currentTarget.setPointerCapture(e.pointerId);
      setDragging({ kind: "cue", cue: placing });
      setPlacing(null);
      return;
    }
    const target = grab(e);
    if (!target) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(target);
  };
  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const ms = msAt(e);
    if (dragging?.kind === "cue") setMarks((m) => moveCue(m, dragging.cue, ms, durationMs));
    else if (dragging?.kind === "edge") setWords((w) => moveWordEdge(w, dragging.edge.index, dragging.edge.edge, ms, durationMs));
    else e.currentTarget.style.cursor = placing ? "crosshair" : grab(e) ? "ew-resize" : "default";
  };
  const onPointerUp = () => setDragging(null);

  const stopPlayback = () => {
    audio.current?.pause();
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
    setPlayheadMs(null);
  };
  const togglePlay = () => {
    if (!take.url) return;
    if (playheadMs !== null) {
      stopPlayback();
      return;
    }
    const el = audio.current ?? new Audio(take.url);
    audio.current = el;
    el.currentTime = 0;
    el.onended = stopPlayback;
    const tick = () => {
      setPlayheadMs(el.currentTime * 1000);
      frame.current = requestAnimationFrame(tick);
    };
    el.play().then(
      () => {
        frame.current = requestAnimationFrame(tick);
      },
      () => stopPlayback(),
    );
  };

  const save = async () => {
    if (!body) return;
    setPending(true);
    setResult(null);
    const res = await onSave(body);
    setPending(false);
    setResult(res.ok ? { ok: true, message: "The timing passed the checks and was saved." } : res);
  };

  return (
    <div className="space-y-2">
      <WaveformFrame wrap={wrap} wave={wave}>
        <canvas
          ref={canvas}
          style={{ width: "100%", height: C_HEIGHT, touchAction: "none" }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          aria-label="Waveform with word timings and cue pins. Drag a blue edge to move a word's start or end; drag a purple pin to move a cue."
        />
      </WaveformFrame>

      <div className="flex flex-wrap items-center gap-2 text-xs">
        {cues.length === 0 ? (
          <span className="text-muted-foreground">This line has no cues: only its word timings can be corrected.</span>
        ) : (
          cues.map((cue) => (
            <span
              key={cue}
              className={cn(
                "inline-flex items-center gap-1 rounded-full border px-2 py-0.5",
                missing.includes(cue) ? "border-amber-400 text-amber-800 dark:text-amber-300" : "border-purple-300 text-purple-800 dark:text-purple-300",
              )}
            >
              <MapPin className="h-3 w-3" />
              <span className="font-medium">{cue}</span>
              {anchors?.[cue] && <span dir="auto">on &ldquo;{anchors[cue]}&rdquo;</span>}
              {typeof marks[cue] === "number" ? <span dir="ltr">{marks[cue]} ms</span> : <span>not placed</span>}
              {missing.includes(cue) && (
                <button
                  type="button"
                  className="ml-1 underline"
                  aria-pressed={placing === cue}
                  onClick={() => setPlacing(placing === cue ? null : cue)}
                >
                  {placing === cue ? "Click the waveform" : "Place"}
                </button>
              )}
            </span>
          ))
        )}
      </div>

      {take.qaFlags.length > 0 && (
        <ul className="space-y-0.5 text-xs text-amber-700 dark:text-amber-400">
          {take.qaFlags.map((f, i) => (
            <li key={i}>{flagText(f)}</li>
          ))}
        </ul>
      )}

      <SaveBar
        summary={
          <>
            {words.length} words, {Object.keys(marks).length} of {cues.length} cues placed
            {changed ? ". Changed: not saved yet." : "."}
          </>
        }
        changed={changed}
        pending={pending}
        onReset={() => {
          setWords(original.words);
          setMarks(original.marks);
          setPlacing(null);
          setResult(null);
        }}
        onSave={save}
        saveLabel="Save timing"
        extra={
          <Button type="button" variant="outline" size="sm" disabled={!take.url} onClick={togglePlay}>
            {playheadMs !== null ? <Pause className="mr-1 h-3.5 w-3.5" /> : <Play className="mr-1 h-3.5 w-3.5" />}
            {playheadMs !== null ? "Stop" : "Play with cursor"}
          </Button>
        }
      />
      <SaveOutcome result={result} />
    </div>
  );
}
