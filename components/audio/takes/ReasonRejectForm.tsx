"use client";

import * as React from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

export interface ReasonRejectInput<R extends string> {
  reason: R | "";
  note: string;
  regenerate: boolean;
}

interface ReasonRejectFormProps<R extends string> {
  /** The owner's reasons, in the order shown (TIMED_AUDIO_ASSET_DESIGN.md 10: the list comes from the role). */
  reasons: readonly R[];
  labels: Record<R, string>;
  /** Voicing is off: the regenerate box is disabled with this reason. */
  generationOff: string | null;
  /** The note is required for this reason. */
  noteRequiredFor?: R;
  onSubmit: (input: ReasonRejectInput<R>) => Promise<{ ok: boolean; message?: string }>;
  onCancel: () => void;
}

/** Reject a take with a reason and an optional note, and optionally make a new take of the same slot. */
export function ReasonRejectForm<R extends string>({
  reasons,
  labels,
  generationOff,
  noteRequiredFor,
  onSubmit,
  onCancel,
}: ReasonRejectFormProps<R>) {
  const [reason, setReason] = React.useState<R | "">("");
  const [note, setNote] = React.useState("");
  const [regenerate, setRegenerate] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);

  const submit = async () => {
    setError(null);
    setPending(true);
    const res = await onSubmit({ reason, note, regenerate: regenerate && !generationOff });
    setPending(false);
    if (!res.ok) setError(res.message ?? "The take was not rejected.");
  };

  return (
    <div className="space-y-2 rounded-md border border-destructive/30 bg-destructive/5 p-3">
      <label className="flex flex-col gap-1 text-xs">
        <span className="text-muted-foreground">Reason</span>
        <select
          value={reason}
          onChange={(e) => setReason(e.target.value as R | "")}
          className="h-9 rounded-md border bg-background px-2 text-sm"
        >
          <option value="">Pick a reason</option>
          {reasons.map((r) => (
            <option key={r} value={r}>
              {labels[r]}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-xs">
        <span className="text-muted-foreground">Note {reason !== "" && reason === noteRequiredFor ? "(needed)" : "(optional)"}</span>
        <Textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={500} />
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={regenerate && !generationOff}
          disabled={!!generationOff}
          onChange={(e) => setRegenerate(e.target.checked)}
        />
        Regenerate: make a new take after rejecting
        {generationOff && <span className="text-xs text-muted-foreground">({generationOff})</span>}
      </label>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={onCancel} disabled={pending}>
          Cancel
        </Button>
        <Button type="button" variant="destructive" size="sm" onClick={submit} disabled={pending}>
          {pending && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />}
          Reject take
        </Button>
      </div>
    </div>
  );
}
