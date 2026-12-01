"use client";

import * as React from "react";
import type { StatusChip } from "@/lib/blendWord/takes";
import { StatusPill } from "@/components/audio/takes/StatusPill";

/** The audio status of one form: a chip for the natural take and one for the stretched take. */
export function TakeStatusChips({ chips }: { chips: StatusChip[] }) {
  return (
    <div className="flex flex-col gap-1">
      <div className="flex flex-wrap gap-2">
        {chips.map((chip) => (
          <StatusPill key={chip.kind} tone={chip.tone} title={chip.detail ?? undefined}>
            <span className="font-medium">{chip.kindLabel}:</span> {chip.label}
          </StatusPill>
        ))}
      </div>
      {chips
        .filter((c) => c.detail)
        .map((c) => (
          <p key={c.kind} className="text-xs text-destructive">
            {c.kindLabel}: {c.detail}
          </p>
        ))}
    </div>
  );
}
