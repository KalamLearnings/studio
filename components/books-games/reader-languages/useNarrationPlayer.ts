"use client";

import * as React from "react";
import { activeWordId } from "@/lib/books/readerEditions";
import type { EditionUnit } from "@/lib/api/bookReader";

/**
 * One audio element for the whole Languages view, so a second play stops the
 * first. `playingKey` is the clip that was asked for (it may still be loading).
 *
 * The playhead moves on every animation frame and is not React state: a
 * component that needs it subscribes (`useActiveWord`), so only the playing
 * page renders as the words go by.
 */
export function useNarrationPlayer() {
  const audio = React.useRef<HTMLAudioElement | null>(null);
  const frame = React.useRef<number | null>(null);
  /** Counts plays and stops: an audio event or play promise from an earlier one is ignored. */
  const request = React.useRef(0);
  const playing = React.useRef<string | null>(null);
  const position = React.useRef(0);
  const listeners = React.useRef(new Set<() => void>());
  const [playingKey, setPlayingKey] = React.useState<string | null>(null);
  const [failedKey, setFailedKey] = React.useState<string | null>(null);

  const moveTo = React.useCallback((ms: number) => {
    position.current = ms;
    listeners.current.forEach((listener) => listener());
  }, []);

  const stop = React.useCallback(() => {
    request.current += 1;
    if (frame.current != null) cancelAnimationFrame(frame.current);
    frame.current = null;
    audio.current?.pause();
    playing.current = null;
    setPlayingKey(null);
    moveTo(0);
  }, [moveTo]);

  React.useEffect(() => stop, [stop]);

  const toggle = React.useCallback(
    (key: string, url: string) => {
      const wasPlaying = playing.current === key;
      stop();
      if (wasPlaying) return;
      const mine = request.current;
      const current = () => request.current === mine;
      const el = audio.current ?? new Audio();
      audio.current = el;
      const fail = () => {
        if (!current()) return;
        stop();
        setFailedKey(key);
      };
      // Handlers first: changing `src` aborts the previous clip, whose events must find the new ones.
      el.onended = () => current() && stop();
      el.onerror = fail;
      el.src = url;
      playing.current = key;
      setPlayingKey(key);
      setFailedKey(null);
      const tick = () => {
        moveTo(el.currentTime * 1000);
        frame.current = requestAnimationFrame(tick);
      };
      // A clip replaced or stopped while it loads rejects its play(): that is not a failure of the new clip.
      el.play().then(() => current() && tick(), fail);
    },
    [moveTo, stop],
  );

  const subscribe = React.useCallback((listener: () => void) => {
    listeners.current.add(listener);
    return () => {
      listeners.current.delete(listener);
    };
  }, []);
  const positionMs = React.useCallback(() => position.current, []);

  return React.useMemo(
    () => ({ playingKey, failedKey, toggle, stop, subscribe, positionMs }),
    [playingKey, failedKey, toggle, stop, subscribe, positionMs],
  );
}

export type NarrationPlayer = ReturnType<typeof useNarrationPlayer>;

/** The word under the playhead while `playing`; re-renders its caller only when the word changes. */
export function useActiveWord(player: NarrationPlayer, playing: boolean, cues: EditionUnit["cues"]): string | null {
  const { subscribe, positionMs } = player;
  return React.useSyncExternalStore(
    subscribe,
    () => (playing ? activeWordId(cues, positionMs()) : null),
    () => null,
  );
}
