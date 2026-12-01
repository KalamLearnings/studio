"use client";

/**
 * Arcade catalogue (GM-548, ADR 0130 P3): every arcade game with its price,
 * whether it is free and unlocked, whether it is active, its unlock rule, and
 * its star thresholds per age tier. The server stars every run from these
 * thresholds; the scoring spec's values are only the defaults.
 */

import * as React from "react";
import { Joystick, Loader2 } from "lucide-react";
import { useArcadeCatalogue } from "@/lib/hooks/useGames";
import { GamesApiError } from "@/lib/api/games";
import { ArcadeGameCard } from "./_components/ArcadeGameCard";

export default function ArcadeCataloguePage() {
  const { data: entries, isLoading, error } = useArcadeCatalogue();
  // A backend without the catalogue routes answers 404 for the list.
  const missing = error instanceof GamesApiError && error.status === 404;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Arcade catalogue</h1>
        <p className="text-muted-foreground">
          Prices, unlocks and star thresholds of the arcade games. Changes apply to the next run a
          child plays.
        </p>
      </div>

      {isLoading && (
        <div className="flex items-center justify-center py-12">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      )}

      {missing && (
        <div className="flex flex-col items-center justify-center rounded-lg border border-destructive/50 p-12 text-center">
          <Joystick className="h-12 w-12 text-muted-foreground/50" />
          <h3 className="mt-4 text-lg font-medium">The backend does not have the arcade catalogue yet</h3>
          <p className="mt-2 max-w-md text-sm text-muted-foreground">
            This environment&apos;s backend has no arcade catalogue routes. Prices and unlock rules
            can still be edited on the Games page.
          </p>
        </div>
      )}

      {error && !missing && (
        <div className="flex flex-col items-center justify-center rounded-lg border border-destructive/50 p-12 text-center">
          <p className="text-destructive">Failed to load the arcade catalogue</p>
          <p className="mt-2 text-sm text-muted-foreground">{(error as Error).message}</p>
        </div>
      )}

      {entries && (
        <div className="space-y-4">
          {entries.map((entry) => (
            <ArcadeGameCard key={entry.game_id} entry={entry} />
          ))}
          {entries.length === 0 && (
            <p className="text-sm text-muted-foreground">No games in the catalogue.</p>
          )}
        </div>
      )}
    </div>
  );
}
