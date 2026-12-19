"use client";

import * as React from "react";

/**
 * One audio element for the whole Languages view, so a second play stops the
 * first. `positionMs` follows the clip on every animation frame while it plays
 * (the word highlight reads it).
 */
export function useNarrationPlayer() {
  const audio = React.useRef<HTMLAudioElement | null>(null);
  const frame = React.useRef<number | null>(null);
  const [playingKey, setPlayingKey] = React.useState<string | null>(null);
  const [positionMs, setPositionMs] = React.useState(0);
  const [failedKey, setFailedKey] = React.useState<string | null>(null);

  const stopFrame = () => {
    if (frame.current != null) cancelAnimationFrame(frame.current);
    frame.current = null;
  };

  const stop = React.useCallback(() => {
    stopFrame();
    audio.current?.pause();
    setPlayingKey(null);
    setPositionMs(0);
  }, []);

  React.useEffect(() => stop, [stop]);

  const toggle = React.useCallback(
    (key: string, url: string) => {
      if (playingKey === key) {
        stop();
        return;
      }
      stop();
      setFailedKey(null);
      const el = audio.current ?? new Audio();
      audio.current = el;
      el.src = url;
      el.onended = stop;
      el.onerror = () => {
        stop();
        setFailedKey(key);
      };
      const tick = () => {
        setPositionMs(el.currentTime * 1000);
        frame.current = requestAnimationFrame(tick);
      };
      el.play().then(
        () => {
          setPlayingKey(key);
          tick();
        },
        () => {
          stop();
          setFailedKey(key);
        },
      );
    },
    [playingKey, stop],
  );

  return { playingKey, positionMs, failedKey, toggle, stop };
}

export type NarrationPlayer = ReturnType<typeof useNarrationPlayer>;
