"use client";

import * as React from "react";
import { cn } from "@/lib/utils";
import type { ChipTone } from "@/lib/audio/takes";

const TONE_CLASSES: Record<ChipTone, string> = {
  neutral: "border-border bg-muted text-muted-foreground",
  info: "border-blue-300 bg-blue-50 text-blue-800 dark:border-blue-500/50 dark:bg-blue-500/10 dark:text-blue-200",
  warning: "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-500/50 dark:bg-amber-500/10 dark:text-amber-200",
  success: "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-500/50 dark:bg-emerald-500/10 dark:text-emerald-200",
  danger: "border-red-300 bg-red-50 text-red-800 dark:border-red-500/50 dark:bg-red-500/10 dark:text-red-200",
};

/** A take's status (or any short state) as a coloured pill. */
export function StatusPill({ tone, children, title }: { tone: ChipTone; children: React.ReactNode; title?: string }) {
  return (
    <span title={title} className={cn("inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs", TONE_CLASSES[tone])}>
      {children}
    </span>
  );
}
