/**
 * What every owner's audio take has in common (TIMED_AUDIO_ASSET_DESIGN.md
 * 3.4 and 10): its status in plain words and tones, and its stored `error`
 * in plain words. Generalised from lib/blendWord/takes.ts, which re-exports
 * these for the blend word panels. Pure: no React, no fetch.
 */

export type TakeStatus = "pending" | "needs_review" | "ready" | "rejected" | "failed" | "not_voiceable";

export type ChipTone = "neutral" | "info" | "warning" | "success" | "danger";

export const STATUS_LABELS: Record<TakeStatus, string> = {
  pending: "Pending",
  needs_review: "Needs review",
  ready: "Ready",
  rejected: "Rejected",
  failed: "Failed",
  not_voiceable: "Not voiceable",
};

export const STATUS_TONES: Record<TakeStatus, ChipTone> = {
  pending: "info",
  needs_review: "warning",
  ready: "success",
  rejected: "neutral",
  failed: "danger",
  not_voiceable: "danger",
};

/** A status the backend may add later still gets a label and a tone. */
export function statusLabel(status: string): string {
  return STATUS_LABELS[status as TakeStatus] ?? status.replace(/_/g, " ");
}

export function statusTone(status: string): ChipTone {
  return STATUS_TONES[status as TakeStatus] ?? "neutral";
}

const KNOWN_ERRORS: { test: RegExp; text: string }[] = [
  { test: /spend_disabled|SPEND_DISABLED/, text: "Audio generation was turned off." },
  { test: /spend_budget_exceeded|SPEND_BUDGET_EXCEEDED|budget/i, text: "This month's audio budget was used up." },
  { test: /alignment_text_mismatch/, text: "The voice said a different word." },
  { test: /rate.?limit|429/i, text: "The voice service was busy." },
];

/**
 * A take's `error` in plain words. Reviewer rejections are stored as
 * `rejected (<reason>): <note>` (the backend's `rejectionText`); the reason
 * gets its label from `reasonLabels`, the owner's reason list.
 */
export function takeErrorText(error: string | null | undefined, reasonLabels: Readonly<Record<string, string>> = {}): string | null {
  const raw = error?.trim();
  if (!raw) return null;
  const rejected = /^rejected \(([a-z_]+)\)(?::\s*([\s\S]*))?$/.exec(raw);
  if (rejected) {
    const label = reasonLabels[rejected[1]] ?? rejected[1].replace(/_/g, " ");
    return rejected[2] ? `Rejected: ${label}. ${rejected[2]}` : `Rejected: ${label}.`;
  }
  const known = KNOWN_ERRORS.find((k) => k.test.test(raw));
  return known ? known.text : raw.charAt(0).toUpperCase() + raw.slice(1);
}
