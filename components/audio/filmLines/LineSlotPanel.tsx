"use client";

import * as React from "react";
import { Loader2, Mic, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { StatusPill } from "@/components/audio/takes/StatusPill";
import { generateState, lineSlotState, localeName, type FilmLineTake } from "@/lib/audio/filmLines";
import type { FilmLineActions } from "@/lib/hooks/useFilmLines";
import { LineTakeRow } from "./LineTakeRow";

interface LineSlotPanelProps {
  lineKey: string;
  /** The English, to show what Generate voices (in English) and roughly what it costs. */
  english: string;
  locale: string;
  /** Newest first, as the backend lists them. */
  takes: FilmLineTake[];
  cues: readonly string[];
  actions: FilmLineActions;
}

/**
 * One line in one language (the design's `SlotAudioPanel`): whether the app
 * has a voice for it, Generate or Regenerate, the take waiting for review,
 * the take the app plays, and the older takes folded under History.
 */
export function LineSlotPanel({ lineKey, english, locale, takes, cues, actions }: LineSlotPanelProps) {
  const state = lineSlotState(takes);
  const gen = generateState(takes);
  const [confirming, setConfirming] = React.useState(false);
  const [generating, setGenerating] = React.useState(false);
  const [message, setMessage] = React.useState<{ ok: boolean; text: string } | null>(null);
  const disabledReason = actions.generationOff ?? gen.disabledReason;

  const shown = [state.waiting, state.served].filter((t): t is FilmLineTake => !!t);
  const history = takes.filter((t) => !shown.includes(t));

  const generate = async () => {
    setConfirming(false);
    setGenerating(true);
    setMessage(null);
    const res = await actions.generate(lineKey, locale);
    setGenerating(false);
    setMessage(res.ok ? { ok: true, text: "A new take was made. Listen to it and approve or reject it." } : { ok: false, text: res.message });
  };

  const row = (take: FilmLineTake) => (
    <LineTakeRow
      key={take.id}
      take={take}
      cues={cues}
      served={take === state.served}
      generationOff={actions.generationOff}
      onReview={(body) => actions.review(lineKey, take.id, body)}
      onSaveTiming={(body) => actions.correctTiming(lineKey, take.id, body)}
    />
  );

  return (
    <div className="space-y-2 rounded-md border bg-muted/30 p-3" data-locale={locale}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-medium">{localeName(locale)}</span>
          {state.unvoiced ? (
            <StatusPill tone="danger" title="The app has no approved take of this line's current English in this language.">
              Unvoiced
            </StatusPill>
          ) : (
            <StatusPill tone="success">Voiced</StatusPill>
          )}
          {state.waiting?.status === "needs_review" && <StatusPill tone="warning">Needs review</StatusPill>}
          {state.waiting?.status === "pending" && (
            <StatusPill tone="info">
              <Loader2 className="h-3 w-3 animate-spin" /> Being made
            </StatusPill>
          )}
          {state.outdated && (
            <span className="text-xs text-muted-foreground">An approved take of older English exists; the app does not play it for this English.</span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {confirming ? (
            <>
              <span className="text-xs text-muted-foreground">
                Voicing spends credit (about {english.length} characters).
              </span>
              <Button type="button" variant="ghost" size="sm" onClick={() => setConfirming(false)}>
                Cancel
              </Button>
              <Button type="button" size="sm" onClick={generate}>
                Voice it
              </Button>
            </>
          ) : (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!!disabledReason || generating}
              title={disabledReason ?? `Make a new ${localeName(locale)} take. It waits for review; the app keeps the current one until you approve it.`}
              onClick={() => setConfirming(true)}
            >
              {generating ? (
                <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
              ) : gen.label === "Generate" ? (
                <Mic className="mr-1 h-3.5 w-3.5" />
              ) : (
                <RefreshCw className="mr-1 h-3.5 w-3.5" />
              )}
              {gen.label}
            </Button>
          )}
        </div>
      </div>
      {gen.disabledReason && <p className="text-xs text-muted-foreground">{gen.disabledReason}</p>}
      {message && <p className={message.ok ? "text-xs text-emerald-700 dark:text-emerald-400" : "text-sm text-destructive"}>{message.text}</p>}

      {takes.length === 0 && <p className="text-xs text-muted-foreground">No take yet: the app has no voice for this line in {localeName(locale)}.</p>}
      {shown.map(row)}
      {history.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer text-xs text-muted-foreground">History ({history.length} older or rejected takes)</summary>
          <div className="mt-2 space-y-2">{history.map(row)}</div>
        </details>
      )}
    </div>
  );
}
