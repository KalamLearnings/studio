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
import { useBackendCapabilities } from "@/lib/backend/useBackendCapabilities";
import { ArcadeGameCard } from "./_components/ArcadeGameCard";

export default function ArcadeCataloguePage() {
  const { arcadeCatalogue } = useBackendCapabilities();
  const { data: entries, isLoading, error } = useArcadeCatalogue(arcadeCatalogue);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Arcade catalogue</h1>
        <p className="text-muted-foreground">
          Prices, unlocks and star thresholds of the arcade games. Changes apply to the next run a
          child plays.
        </p>
      </div>

      {!arcadeCatalogue && (
        <div className="flex flex-col items-center justify-center rounded-lg border border-dashed p-12 text-center">
          <Joystick className="h-12 w-12 text-muted-foreground/50" />
          <h3 className="mt-4 text-lg font-medium">Not on this environment yet</h3>
          <p className="mt-2 max-w-md text-sm text-muted-foreground">
            This environment&apos;s backend has no arcade catalogue. It arrives with the backend
            release that stores star thresholds; until then prices and unlock rules are edited on
            the Games page.
          </p>
        </div>
      )}

      {arcadeCatalogue && isLoading && (
        <div className="flex items-center justify-center py-12">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      )}

      {arcadeCatalogue && error && (
        <div className="flex flex-col items-center justify-center rounded-lg border border-destructive/50 p-12 text-center">
          <p className="text-destructive">Failed to load the arcade catalogue</p>
          <p className="mt-2 text-sm text-muted-foreground">{(error as Error).message}</p>
        </div>
      )}

      {arcadeCatalogue && entries && (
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
