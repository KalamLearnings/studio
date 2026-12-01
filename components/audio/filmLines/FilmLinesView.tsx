"use client";

import * as React from "react";
import { Clapperboard } from "lucide-react";
import type { Film, FilmLinesList } from "@/lib/audio/filmLines";
import type { FilmLineActions } from "@/lib/hooks/useFilmLines";
import { FilmLinePanel } from "./FilmLinePanel";

/** Every place each line is said, as "film / scene / beat", from the whole list (not only the filtered films). */
function placesByKey(list: FilmLinesList): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const film of list.films)
    for (const scene of film.scenes)
      for (const beat of scene.beats)
        for (const line of beat.lines) out.set(line.key, [...(out.get(line.key) ?? []), `${film.film} / ${scene.scene} / ${beat.beat}`]);
  return out;
}

interface FilmLinesViewProps {
  list: FilmLinesList;
  /** The films to show (filtered), in the app's order. */
  films: Film[];
  actions: FilmLineActions;
}

/** Films, then scenes, then beats, then lines, in the order the app's films say them. */
export function FilmLinesView({ list, films, actions }: FilmLinesViewProps) {
  const places = React.useMemo(() => placesByKey(list), [list]);

  return (
    <div className="space-y-6">
      {films.map((film) => (
        <details key={film.film} open className="group space-y-3 rounded-xl border p-4">
          <summary className="flex cursor-pointer list-none items-center gap-2 text-lg font-semibold">
            <Clapperboard className="h-5 w-5 text-muted-foreground" />
            {film.film}
            <span className="text-sm font-normal text-muted-foreground">
              {film.scenes.length} {film.scenes.length === 1 ? "scene" : "scenes"}
            </span>
          </summary>
          <div className="space-y-5 pt-2">
            {film.scenes.map((scene) => (
              <section key={scene.scene} className="space-y-3">
                <h3 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Scene: {scene.scene}</h3>
                {scene.beats.map((beat) => (
                  <div key={beat.beat} className="space-y-2 border-l-2 pl-4">
                    <h4 className="text-xs font-medium text-muted-foreground">Beat: {beat.beat}</h4>
                    {beat.lines.map((line) => {
                      const here = `${film.film} / ${scene.scene} / ${beat.beat}`;
                      return (
                        <FilmLinePanel
                          key={line.key}
                          line={line}
                          locales={list.locales}
                          alsoIn={(places.get(line.key) ?? []).filter((p) => p !== here)}
                          actions={actions}
                        />
                      );
                    })}
                  </div>
                ))}
              </section>
            ))}
          </div>
        </details>
      ))}
    </div>
  );
}
