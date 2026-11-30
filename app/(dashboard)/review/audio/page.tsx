"use client";

/**
 * Owner audio review (TIMED_AUDIO_ASSET_DESIGN.md 10: `/review/audio` with a
 * filter by owner type). So far one owner: film lines (`?owner=app_line`,
 * GM-730), the voices of the lines the app's films say.
 */

import * as React from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Loader2 } from "lucide-react";
import { FilmLinesHeader } from "@/components/audio/filmLines/FilmLinesHeader";
import { FilmLinesView } from "@/components/audio/filmLines/FilmLinesView";
import { filmLinesCounts, filterFilms, lineErrorView, type FilmLinesFilter } from "@/lib/audio/filmLines";
import { useFilmLineActions, useFilmLines } from "@/lib/hooks/useFilmLines";
import { useBackendCapabilities } from "@/lib/backend/useBackendCapabilities";

const FILTERS: readonly FilmLinesFilter[] = ["all", "needs_review", "unvoiced"];

function FilmLinesPage() {
  const router = useRouter();
  const params = useSearchParams();
  const capabilities = useBackendCapabilities();
  const query = useFilmLines(capabilities.filmLineTakes);
  const actions = useFilmLineActions();
  const fromUrl = params.get("filter") as FilmLinesFilter | null;
  const filter: FilmLinesFilter = fromUrl && FILTERS.includes(fromUrl) ? fromUrl : "all";

  const setFilter = (next: FilmLinesFilter) => {
    const search = new URLSearchParams(params.toString());
    search.set("owner", "app_line");
    if (next === "all") search.delete("filter");
    else search.set("filter", next);
    router.replace(`/review/audio?${search.toString()}`);
  };

  const list = query.data;
  const counts = React.useMemo(() => (list ? filmLinesCounts(list) : null), [list]);
  const films = React.useMemo(() => (list ? filterFilms(list, filter) : []), [list, filter]);

  if (!capabilities.filmLineTakes) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold">Film lines</h1>
        <p className="rounded-md border p-3 text-sm text-muted-foreground">
          This environment&apos;s backend has no film lines yet. Switch to the development environment to review film voices.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <FilmLinesHeader
        list={list}
        counts={counts}
        filter={filter}
        onFilter={setFilter}
        refreshing={query.isFetching}
        onRefresh={() => void query.refetch()}
      />

      {actions.generationOff && (
        <p className="rounded-md border p-2 text-sm text-muted-foreground">
          {actions.generationOff} Generate and regenerate are off; you can still listen, approve, reject and fix timing.
        </p>
      )}

      {query.isLoading && (
        <div className="flex items-center justify-center py-12 text-muted-foreground">
          <Loader2 className="mr-2 h-5 w-5 animate-spin" /> Loading the film lines...
        </div>
      )}
      {query.error && (
        <p className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">
          The film lines could not be loaded: {lineErrorView(query.error).message}
        </p>
      )}
      {list && films.length === 0 && (
        <p className="py-12 text-center text-muted-foreground">
          {list.films.length === 0 ? "No film lines yet." : filter === "unvoiced" ? "Every line is voiced in every language." : "Nothing waits for review."}
        </p>
      )}
      {list && films.length > 0 && <FilmLinesView list={list} films={films} actions={actions} />}
    </div>
  );
}

function OwnerAudioReview() {
  const params = useSearchParams();
  const owner = params.get("owner") ?? "app_line";
  if (owner !== "app_line") {
    return (
      <p className="rounded-md border p-3 text-sm text-muted-foreground">
        Only film lines (<code>owner=app_line</code>) are reviewed here so far. Word audio is in Review.
      </p>
    );
  }
  return <FilmLinesPage />;
}

export default function OwnerAudioReviewPage() {
  return (
    <React.Suspense fallback={null}>
      <OwnerAudioReview />
    </React.Suspense>
  );
}
