"use client";

import * as React from "react";
import { MapPin } from "lucide-react";
import type { FilmLine } from "@/lib/audio/filmLines";
import type { FilmLineActions } from "@/lib/hooks/useFilmLines";
import { LineSlotPanel } from "./LineSlotPanel";

interface FilmLinePanelProps {
  line: FilmLine;
  locales: readonly string[];
  /** Where else the app says this line ("film / scene / beat"). */
  alsoIn: string[];
  actions: FilmLineActions;
}

/**
 * One film line (the design's `OwnerAudioPanel` for owner `app_line`): its
 * key and English as the app's code says them, read-only, its cues, and one
 * slot panel per live language.
 */
export function FilmLinePanel({ line, locales, alsoIn, actions }: FilmLinePanelProps) {
  const cues = React.useMemo(() => Object.keys(line.cues).sort(), [line.cues]);
  const shownLocales = React.useMemo(
    () => [...locales, ...Object.keys(line.takes).filter((l) => !locales.includes(l))],
    [locales, line.takes],
  );

  return (
    <div className="space-y-3 rounded-lg border bg-card p-4" data-line-key={line.key}>
      <div className="space-y-1">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className="text-base font-medium">&ldquo;{line.text}&rdquo;</p>
          <code className="text-xs text-muted-foreground">{line.key}</code>
        </div>
        {cues.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
            <span>Cues:</span>
            {cues.map((cue) => (
              <span key={cue} className="inline-flex items-center gap-1 rounded-full border border-purple-300 px-2 py-0.5 text-purple-800 dark:text-purple-300">
                <MapPin className="h-3 w-3" /> {cue} on &ldquo;{line.cues[cue]}&rdquo;
              </span>
            ))}
          </div>
        )}
        {alsoIn.length > 0 && <p className="text-xs text-muted-foreground">Also said in: {alsoIn.join("; ")}. One voice serves every place.</p>}
      </div>
      <div className="grid gap-3 lg:grid-cols-2">
        {shownLocales.map((locale) => (
          <LineSlotPanel
            key={locale}
            lineKey={line.key}
            english={line.text}
            locale={locale}
            takes={line.takes[locale] ?? []}
            cues={cues}
            actions={actions}
          />
        ))}
      </div>
    </div>
  );
}
