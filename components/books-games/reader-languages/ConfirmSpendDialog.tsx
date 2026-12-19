"use client";

import * as React from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

/**
 * Every action that spends translation or voice credit goes through this: it
 * says what will be redone and how many paid calls that is, and nothing runs
 * until the person confirms.
 */
export function ConfirmSpendDialog({
  open,
  onOpenChange,
  title,
  what,
  cost,
  notes,
  confirmLabel,
  pending,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  /** What will be regenerated, one line per item. */
  what: string[];
  /** The paid calls, e.g. "about 3 translations and 3 voice calls". */
  cost: string;
  notes?: string[];
  confirmLabel: string;
  pending: boolean;
  onConfirm: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={(v) => !pending && onOpenChange(v)}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>This spends translation and voice credit.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3 text-sm">
          <ul className="list-disc space-y-1 pl-5">
            {what.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          <p className="rounded-md border bg-muted/40 px-3 py-2 font-medium">Cost: {cost}</p>
          {notes?.map((note) => (
            <p key={note} className="text-xs text-muted-foreground">
              {note}
            </p>
          ))}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" disabled={pending} onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="button" disabled={pending} onClick={onConfirm}>
            {pending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
