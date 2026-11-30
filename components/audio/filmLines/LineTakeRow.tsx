"use client";

import * as React from "react";
import { AudioWaveform, Check, Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { StatusPill } from "@/components/audio/takes/StatusPill";
import { PlayTakeButton } from "@/components/audio/takes/PlayTakeButton";
import { ReasonRejectForm } from "@/components/audio/takes/ReasonRejectForm";
import { WaveformMarkEditor } from "@/components/audio/takes/WaveformMarkEditor";
import { statusLabel, statusTone } from "@/lib/audio/takes";
import { wordLabels, type CueMarks, type WordSpan } from "@/lib/audio/cueMarks";
import {
  LINE_REJECT_REASONS,
  LINE_REJECT_REASON_LABELS,
  lineFlagText,
  lineRejectBody,
  lineTakeActions,
  lineTakeErrorText,
  type FilmLineTake,
  type LineRejectReason,
  type LineReviewBody,
} from "@/lib/audio/filmLines";
import type { ActionResult } from "@/lib/hooks/useFilmLines";

interface LineTakeRowProps {
  take: FilmLineTake;
  /** The line's cue ids. */
  cues: readonly string[];
  /** The take the app plays now. */
  served: boolean;
  generationOff: string | null;
  onReview: (body: LineReviewBody) => Promise<ActionResult>;
  onSaveTiming: (body: { words?: WordSpan[]; marks?: CueMarks }) => Promise<ActionResult>;
}

function when(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString();
}

/** One take of a line in one language: play, approve, reject (and regenerate), and its word and cue timing. */
export function LineTakeRow({ take, cues, served, generationOff, onReview, onSaveTiming }: LineTakeRowProps) {
  const actions = lineTakeActions(take);
  const [rejecting, setRejecting] = React.useState(false);
  const [timingOpen, setTimingOpen] = React.useState(() => actions.editMarks && take.qaFlags.length > 0);
  const [approving, setApproving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const reason = lineTakeErrorText(take.error);
  const labels = React.useMemo(() => wordLabels(take.text), [take.text]);
  const placed = Object.keys(take.marks ?? {}).length;

  const approve = async () => {
    setError(null);
    setApproving(true);
    const res = await onReview({ decision: "approve" });
    setApproving(false);
    if (!res.ok) setError(res.message);
  };

  return (
    <div data-take-id={take.id} className="space-y-2 rounded-md border bg-background p-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <StatusPill tone={statusTone(take.status)}>{statusLabel(take.status)}</StatusPill>
          {served && <StatusPill tone="success">Served to the app</StatusPill>}
          {!take.current && <StatusPill tone="neutral">Older English</StatusPill>}
          <span className="text-xs text-muted-foreground">
            {take.durationMs ? `${(take.durationMs / 1000).toFixed(1)} s, ` : ""}
            made {when(take.createdAt)}
            {take.words ? `, ${take.words.length} timed words` : ", not timed by word"}
            {take.words && cues.length > 0 ? `, ${placed} of ${cues.length} cues placed` : ""}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <PlayTakeButton url={take.url} />
          {actions.editMarks && (
            <Button type="button" variant="ghost" size="sm" onClick={() => setTimingOpen(!timingOpen)}>
              <AudioWaveform className="mr-1 h-3.5 w-3.5" /> {timingOpen ? "Hide timing" : "Timing"}
            </Button>
          )}
          {actions.approve && (
            <Button type="button" size="sm" onClick={approve} disabled={approving}>
              {approving ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <Check className="mr-1 h-3.5 w-3.5" />}
              Approve
            </Button>
          )}
          {actions.reject && !rejecting && (
            <Button type="button" variant="outline" size="sm" onClick={() => setRejecting(true)}>
              <X className="mr-1 h-3.5 w-3.5" /> Reject
            </Button>
          )}
        </div>
      </div>

      {take.text && (
        <p className="text-sm">
          <span className="text-xs text-muted-foreground">Says: </span>
          <bdi dir="auto">{take.text}</bdi>
        </p>
      )}
      {take.marks && Object.keys(take.marks).length > 0 && (
        <p className="text-xs text-muted-foreground" dir="ltr">
          Cue marks:{" "}
          {Object.entries(take.marks)
            .map(([cue, ms]) => `${cue} ${ms} ms${take.anchors?.[cue] ? ` (on "${take.anchors[cue]}")` : ""}`)
            .join(", ")}
        </p>
      )}
      {reason && ["failed", "not_voiceable", "rejected"].includes(take.status) && (
        <p className={take.status === "rejected" ? "text-xs text-muted-foreground" : "text-xs text-destructive"}>{reason}</p>
      )}
      {take.qaFlags.length > 0 && !timingOpen && (
        <ul className="space-y-0.5 text-xs text-amber-700 dark:text-amber-400">
          {take.qaFlags.map((f, i) => (
            <li key={i}>{lineFlagText(f)}</li>
          ))}
        </ul>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}

      {rejecting && (
        <ReasonRejectForm<LineRejectReason>
          reasons={LINE_REJECT_REASONS}
          labels={LINE_REJECT_REASON_LABELS}
          noteRequiredFor="other"
          generationOff={generationOff}
          onCancel={() => setRejecting(false)}
          onSubmit={async ({ reason: r, note, regenerate }) => {
            const body = lineRejectBody(r, note, regenerate);
            if (!body.ok) return { ok: false, message: body.error };
            const res = await onReview(body.body);
            if (res.ok) setRejecting(false);
            return res;
          }}
        />
      )}

      {timingOpen && actions.editMarks && take.words && (
        <WaveformMarkEditor
          mode="cues"
          take={{ url: take.url, durationMs: take.durationMs, words: take.words, marks: take.marks, qaFlags: take.qaFlags }}
          labels={labels}
          cues={cues}
          anchors={take.anchors}
          flagText={lineFlagText}
          onSave={onSaveTiming}
        />
      )}
    </div>
  );
}
