"use client";

import * as React from "react";
import { Info, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { FILM_LINES_FILTERS, localeName, type FilmLinesCounts, type FilmLinesFilter, type FilmLinesList } from "@/lib/audio/filmLines";

interface FilmLinesHeaderProps {
  list: FilmLinesList | undefined;
  counts: FilmLinesCounts | null;
  filter: FilmLinesFilter;
  onFilter: (filter: FilmLinesFilter) => void;
  refreshing: boolean;
  onRefresh: () => void;
}

export function FilmLinesHeader({ list, counts, filter, onFilter, refreshing, onRefresh }: FilmLinesHeaderProps) {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">Film lines</h1>
          <p className="text-muted-foreground">
            The voice of every line the app&apos;s films say, by film, scene and beat. Listen, approve, reject, regenerate and fix the timing.
          </p>
        </div>
        <Button type="button" variant="outline" onClick={onRefresh} disabled={refreshing}>
          <RefreshCw className={cn("mr-2 h-4 w-4", refreshing && "animate-spin")} /> Reload
        </Button>
      </div>

      <div className="flex gap-3 rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-950 dark:border-emerald-500/40 dark:bg-emerald-500/10 dark:text-emerald-100">
        <Info className="mt-0.5 h-4 w-4 shrink-0" />
        <div className="space-y-1">
          <p className="font-medium">Changing a take needs no app update.</p>
          <p>
            The app plays each line by its key. Approve a new take and the app plays it from then on, with no new build. Only approved takes are
            served to the app; a new take waits here until you approve it, and the old one keeps playing meanwhile.
          </p>
          <p className="text-xs opacity-80">
            A film&apos;s words, its order and its timing are written in the app&apos;s code, so they are read-only here. Changing a line&apos;s
            words is an app change: the line shows as unvoiced until a take of the new words is approved. After approvals, the app team runs{" "}
            <code>npm run film:catalogue</code> to refresh the app&apos;s voiced-lines snapshot.
          </p>
        </div>
      </div>

      {list && (
        <p className="text-xs text-muted-foreground">
          {list.appBuild ? (
            <>
              Films from app build <code>{list.appBuild.slice(0, 9)}</code>, synced {list.syncedAt ? new Date(list.syncedAt).toLocaleString() : "at an unknown time"}{" "}
              (<code>npm run film:sync</code>). Languages: {list.locales.map(localeName).join(", ")}.
            </>
          ) : (
            <>No film manifest has been synced yet. Run <code>npm run film:sync</code> in the app.</>
          )}
        </p>
      )}

      {counts && (
        <div className="flex flex-wrap items-center gap-2">
          {FILM_LINES_FILTERS.map((f) => {
            const n = counts.byFilter[f.value];
            return (
              <Button
                key={f.value}
                type="button"
                size="sm"
                variant={filter === f.value ? "default" : "outline"}
                aria-pressed={filter === f.value}
                onClick={() => onFilter(f.value)}
              >
                {f.label}
                <span className="ml-1.5 rounded-full bg-background/20 px-1.5 text-xs">{n}</span>
              </Button>
            );
          })}
          <span className="text-xs text-muted-foreground">
            {counts.films} films, {counts.lines} distinct lines.{" "}
            {counts.unvoiced.length === 0
              ? "Every line is voiced in every language."
              : `Unvoiced: ${counts.unvoiced.map((u) => `${u.key} (${localeName(u.locale)})`).join(", ")}.`}
          </span>
        </div>
      )}
    </div>
  );
}
