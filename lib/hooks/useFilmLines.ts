/**
 * The film lines page's read and its take actions (GM-730). Glue only: the
 * shapes and the plain-word messages live in lib/audio/filmLines.ts.
 *
 * Each action applies the route's answer (the take, the takes it retired, the
 * take it made) to the list at once, then reads the list again.
 */

import { useCallback, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { correctFilmLineTiming, generateFilmLineTake, listFilmLines, reviewFilmLineTake } from '@/lib/api/filmLines';
import type { CueMarks, WordSpan } from '@/lib/audio/cueMarks';
import {
  anyLinePending,
  applyTakeResult,
  lineErrorView,
  lineMarksErrorLines,
  type FilmLinesList,
  type FilmLineTakeResult,
  type LineReviewBody,
} from '@/lib/audio/filmLines';
import { getPersistedEnvironment } from '@/lib/stores/environmentStore';

export const FILM_LINES_KEY = ['film-lines'] as const;

/** How often the list is read again while a take is being made. */
const POLL_MS = 10_000;

export type ActionResult = { ok: true; message?: string } | { ok: false; message: string; lines?: string[] };

export function useFilmLines(enabled = true) {
  const env = getPersistedEnvironment();
  return useQuery({
    queryKey: [...FILM_LINES_KEY, env],
    queryFn: listFilmLines,
    enabled,
    refetchInterval: (query) => (anyLinePending(query.state.data) ? POLL_MS : false),
  });
}

export interface FilmLineActions {
  /** Set once the backend says voicing is off: Generate and regenerate stay disabled with this reason. */
  generationOff: string | null;
  generate: (key: string, locale: string) => Promise<ActionResult>;
  review: (key: string, takeId: string, body: LineReviewBody) => Promise<ActionResult>;
  correctTiming: (key: string, takeId: string, body: { words?: WordSpan[]; marks?: CueMarks }) => Promise<ActionResult>;
}

export function useFilmLineActions(): FilmLineActions {
  const queryClient = useQueryClient();
  const [generationOff, setGenerationOff] = useState<string | null>(null);

  const run = useCallback(
    async (call: () => Promise<FilmLineTakeResult>, onError?: (e: unknown) => ActionResult | null): Promise<ActionResult> => {
      try {
        const result = await call();
        queryClient.setQueriesData<FilmLinesList>({ queryKey: FILM_LINES_KEY }, (list) => (list ? applyTakeResult(list, result) : list));
        await queryClient.invalidateQueries({ queryKey: FILM_LINES_KEY });
        return { ok: true };
      } catch (e) {
        const special = onError?.(e);
        if (special) return special;
        const view = lineErrorView(e);
        if (view.disableGeneration) setGenerationOff(view.message);
        return { ok: false, message: view.message };
      }
    },
    [queryClient],
  );

  return {
    generationOff,
    generate: useCallback((key, locale) => run(() => generateFilmLineTake(key, locale)), [run]),
    review: useCallback((key, takeId, body) => run(() => reviewFilmLineTake(key, takeId, body)), [run]),
    correctTiming: useCallback(
      (key, takeId, body) =>
        run(
          () => correctFilmLineTiming(key, takeId, body),
          (e) => {
            const lines = lineMarksErrorLines(e as { code?: string; details?: unknown; message?: string });
            return lines ? { ok: false, message: 'The timing was not saved:', lines } : null;
          },
        ),
      [run],
    ),
  };
}
