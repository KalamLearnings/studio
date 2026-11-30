/**
 * The waveform of a take, shared by both modes of the mark editor
 * (TIMED_AUDIO_ASSET_DESIGN.md 10): its peaks and the time <-> x mapping.
 * Moved from lib/blendWord/marks.ts, which re-exports these. Pure.
 */

export interface Peaks {
  /** Per bucket, the lowest and highest sample (-1 to 1). */
  min: number[];
  max: number[];
}

/** The waveform's peaks: `buckets` columns of min and max over the samples. */
export function computePeaks(samples: ArrayLike<number>, buckets: number): Peaks {
  const n = Math.max(1, Math.floor(buckets));
  const min = new Array<number>(n).fill(0);
  const max = new Array<number>(n).fill(0);
  const len = samples.length;
  if (len === 0) return { min, max };
  for (let b = 0; b < n; b++) {
    const from = Math.floor((b * len) / n);
    const to = Math.max(from + 1, Math.floor(((b + 1) * len) / n));
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = from; i < to && i < len; i++) {
      const v = samples[i];
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    min[b] = lo === Infinity ? 0 : lo;
    max[b] = hi === -Infinity ? 0 : hi;
  }
  return { min, max };
}

export function msToX(ms: number, durationMs: number, width: number): number {
  if (durationMs <= 0) return 0;
  return (ms / durationMs) * width;
}

export function xToMs(x: number, durationMs: number, width: number): number {
  if (width <= 0) return 0;
  return Math.min(durationMs, Math.max(0, (x / width) * durationMs));
}
