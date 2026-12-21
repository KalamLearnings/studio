"use client";

/**
 * The book's cover picture: the dedicated picture the app's reader draws
 * across the whole front face, with the title as live text over it. Paper is
 * required; Night and the compact sizes are optional. The preview draws the
 * guides the picture is composed to (title band, subject box, library card
 * crop) and takes the focal point with a click.
 */

import * as React from "react";
import { ImageIcon, Loader2, Save, Trash2, Upload, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { ApiError } from "@/lib/api/client";
import { cn } from "@/lib/utils";
import {
  COVER_MIME,
  COVER_SLOTS,
  COVER_SLOT_INFO,
  DEFAULT_FOCAL,
  SAFE_BOX,
  TITLE_BAND,
  clampFocal,
  coverDraftProblem,
  coverFileProblem,
  coverRefusalMessage,
  focalFromPointer,
  libraryCardCrop,
  type BookCover,
  type CoverBox,
  type CoverFocal,
  type CoverSlot,
} from "@/lib/books/cover";
import { useBookCover, useRemoveBookCover, useSaveBookCover, type CoverSlotValue } from "@/lib/hooks/useBookCover";

/** A picture in a slot: one already saved in the library, or a new file not uploaded yet. */
type SlotPicture =
  | { kind: "saved"; assetId: string; url: string | null; width: number | null; height: number | null }
  | { kind: "new"; file: File; url: string; width: number; height: number };

type Slots = Record<CoverSlot, SlotPicture | null>;
type SlotErrors = Partial<Record<CoverSlot, string>>;

const EMPTY_SLOTS: Slots = { paper: null, paper_compact: null, night: null, night_compact: null };

function slotsOf(cover: BookCover | null | undefined): Slots {
  if (!cover) return EMPTY_SLOTS;
  const saved = (p: BookCover["paper"] | null): SlotPicture | null =>
    p ? { kind: "saved", assetId: p.asset_id, url: p.url, width: p.width, height: p.height } : null;
  return {
    paper: saved(cover.paper),
    paper_compact: saved(cover.paper_compact),
    night: saved(cover.night),
    night_compact: saved(cover.night_compact),
  };
}

/** The picture's size in pixels, or null when the browser cannot read it. */
async function pictureSize(file: File): Promise<{ width: number; height: number } | null> {
  try {
    const bitmap = await createImageBitmap(file);
    const size = { width: bitmap.width, height: bitmap.height };
    bitmap.close();
    return size;
  } catch {
    return null;
  }
}

const boxStyle = (b: CoverBox): React.CSSProperties => ({
  left: `${b.left}%`,
  top: `${b.top}%`,
  width: `${b.width}%`,
  height: `${b.height}%`,
});

function Guide({ box, label, className }: { box: CoverBox; label: string; className: string }) {
  return (
    <div className={cn("pointer-events-none absolute border-2 border-dashed", className)} style={boxStyle(box)}>
      <span className="absolute left-1 top-1 rounded bg-black/60 px-1 text-[10px] leading-4 text-white">{label}</span>
    </div>
  );
}

interface BookCoverSectionProps {
  bookId: string;
  bookTitle: string;
}

export function BookCoverSection({ bookId, bookTitle }: BookCoverSectionProps) {
  const { data: cover, isLoading, error: loadError } = useBookCover(bookId);
  const save = useSaveBookCover(bookId);
  const remove = useRemoveBookCover(bookId);

  const [slots, setSlots] = React.useState<Slots>(EMPTY_SLOTS);
  const [focal, setFocal] = React.useState<CoverFocal>(DEFAULT_FOCAL);
  const [errors, setErrors] = React.useState<SlotErrors>({});
  const [saveError, setSaveError] = React.useState<string | null>(null);
  const [theme, setTheme] = React.useState<"paper" | "night">("paper");
  const [showGuides, setShowGuides] = React.useState(true);
  const [dirty, setDirty] = React.useState(false);
  const previewRef = React.useRef<HTMLDivElement>(null);
  const dragging = React.useRef(false);

  // The saved cover fills the form; a save or a remove refreshes it.
  React.useEffect(() => {
    setSlots(slotsOf(cover));
    setFocal(cover?.focal ?? DEFAULT_FOCAL);
    setErrors({});
    setSaveError(null);
    setDirty(false);
  }, [cover]);

  // Local previews of new files are released when replaced or on leaving.
  const objectUrls = React.useRef(new Set<string>());
  React.useEffect(() => {
    const urls = objectUrls.current;
    return () => urls.forEach((url) => URL.revokeObjectURL(url));
  }, []);

  const setSlot = (slot: CoverSlot, picture: SlotPicture | null) => {
    setSlots((prev) => ({ ...prev, [slot]: picture }));
    setDirty(true);
    setSaveError(null);
  };

  const chooseFile = async (slot: CoverSlot, file: File | undefined) => {
    if (!file) return;
    const size = await pictureSize(file);
    const problem = coverFileProblem(slot, file, size);
    if (problem || !size) {
      setErrors((prev) => ({ ...prev, [slot]: problem ?? "The picture could not be read." }));
      return;
    }
    const url = URL.createObjectURL(file);
    objectUrls.current.add(url);
    setErrors((prev) => ({ ...prev, [slot]: undefined }));
    setSlot(slot, { kind: "new", file, url, ...size });
  };

  const moveFocal = (clientX: number, clientY: number) => {
    const rect = previewRef.current?.getBoundingClientRect();
    if (!rect) return;
    setFocal(focalFromPointer(rect, clientX, clientY));
    setDirty(true);
  };

  const draftProblem = coverDraftProblem({
    paper: !!slots.paper,
    paper_compact: !!slots.paper_compact,
    night: !!slots.night,
    night_compact: !!slots.night_compact,
  });

  const handleSave = () => {
    if (draftProblem) return;
    const values = Object.fromEntries(
      COVER_SLOTS.map((slot): [CoverSlot, CoverSlotValue] => {
        const picture = slots[slot];
        if (!picture) return [slot, null];
        return [slot, picture.kind === "saved" ? { assetId: picture.assetId } : { file: picture.file }];
      }),
    ) as Record<CoverSlot, CoverSlotValue>;
    setSaveError(null);
    save.mutate(
      { bookTitle, slots: values, focal },
      {
        onError: (err) => {
          const refusal = err instanceof ApiError ? coverRefusalMessage(err) : null;
          const slot = err instanceof ApiError ? (err.details as { slot?: CoverSlot } | undefined)?.slot : undefined;
          if (refusal && slot && COVER_SLOTS.includes(slot)) {
            setErrors((prev) => ({ ...prev, [slot]: refusal }));
          }
          const message = refusal ?? (err instanceof Error ? err.message : "Could not save the cover");
          setSaveError(message);
          toast.error(`Cover not saved: ${message}`);
        },
      },
    );
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (loadError) {
    return (
      <p className="text-sm text-destructive" role="alert">
        The cover could not be loaded: {loadError instanceof Error ? loadError.message : "unknown error"}
      </p>
    );
  }

  const shown = (theme === "night" && slots.night) || slots.paper;
  const card = libraryCardCrop(focal);
  const busy = save.isPending || remove.isPending;

  return (
    <div className="grid gap-8 lg:grid-cols-[22rem_1fr]">
      {/* Preview with guides and the focal point */}
      <div className="space-y-3">
        <div
          ref={previewRef}
          className={cn(
            "relative aspect-[5/6] w-full select-none overflow-hidden rounded-lg border bg-muted",
            shown && "cursor-crosshair",
          )}
          onPointerDown={(e) => {
            if (!shown) return;
            dragging.current = true;
            e.currentTarget.setPointerCapture(e.pointerId);
            moveFocal(e.clientX, e.clientY);
          }}
          onPointerMove={(e) => {
            if (dragging.current) moveFocal(e.clientX, e.clientY);
          }}
          onPointerUp={() => {
            dragging.current = false;
          }}
          onPointerCancel={() => {
            dragging.current = false;
          }}
          aria-label="Cover preview. Click to set the focal point."
        >
          {shown?.url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={shown.url} alt="Cover" draggable={false} className="h-full w-full object-fill" />
          ) : (
            <div className="flex h-full w-full flex-col items-center justify-center text-muted-foreground">
              <ImageIcon className="h-10 w-10" />
              <span className="mt-2 text-sm">No cover picture yet</span>
            </div>
          )}

          {showGuides && (
            <>
              <Guide box={card} label="Library card (3:4)" className="border-sky-400" />
              <Guide box={TITLE_BAND} label="Title" className="border-amber-400" />
              <Guide box={SAFE_BOX} label="Subject" className="border-emerald-400" />
            </>
          )}

          {shown && (
            <div
              className="pointer-events-none absolute h-5 w-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-rose-500/80 shadow"
              style={{ left: `${focal.x * 100}%`, top: `${focal.y * 100}%` }}
              aria-hidden
            />
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
          <div className="flex gap-1">
            <Button
              type="button"
              size="sm"
              variant={theme === "paper" ? "default" : "outline"}
              onClick={() => setTheme("paper")}
            >
              Paper
            </Button>
            <Button
              type="button"
              size="sm"
              variant={theme === "night" ? "default" : "outline"}
              onClick={() => setTheme("night")}
              disabled={!slots.night}
            >
              Night
            </Button>
          </div>
          <label className="flex items-center gap-2">
            <Checkbox checked={showGuides} onCheckedChange={(c) => setShowGuides(!!c)} />
            Show guides
          </label>
        </div>

        <ul className="space-y-1 text-xs text-muted-foreground">
          <li>
            <span className="font-medium text-amber-600">Title</span>: the app sets the title here as text. Keep it
            calm and leave lettering out of the picture.
          </li>
          <li>
            <span className="font-medium text-emerald-600">Subject</span>: keep the character and anything that must
            be seen inside this box.
          </li>
          <li>
            <span className="font-medium text-sky-600">Library card</span>: the part shown on the 3:4 library card. It
            follows the focal point.
          </li>
        </ul>
      </div>

      {/* Pictures, focal point and actions */}
      <div className="space-y-6">
        <div className="space-y-1">
          <h3 className="font-medium">Cover picture</h3>
          <p className="text-sm text-muted-foreground">
            A dedicated picture for the front of the book, separate from page 1. WebP, 5:6 (width to height), opaque,
            with no text in it. Paper is required; Night and the compact sizes are optional (without a Night picture
            the app uses Paper).
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          {COVER_SLOTS.map((slot) => {
            const info = COVER_SLOT_INFO[slot];
            const picture = slots[slot];
            const error = errors[slot];
            const inputId = `cover-${slot}`;
            return (
              <div key={slot} className="space-y-2 rounded-lg border p-3">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor={inputId}>
                    {info.label}
                    {info.required && <span className="ml-1 text-destructive">*</span>}
                  </Label>
                  <span className="text-xs text-muted-foreground">{info.size}</span>
                </div>
                <div className="flex items-center gap-3">
                  <div className="relative aspect-[5/6] w-14 shrink-0 overflow-hidden rounded border bg-muted">
                    {picture?.url && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={picture.url} alt={`${info.label} cover`} className="h-full w-full object-cover" />
                    )}
                  </div>
                  <div className="min-w-0 space-y-1 text-xs text-muted-foreground">
                    {picture ? (
                      <>
                        <p>
                          {picture.width ?? "?"} x {picture.height ?? "?"}
                        </p>
                        <p>{picture.kind === "new" ? "New file, uploaded when you save" : "Saved"}</p>
                      </>
                    ) : (
                      <p>{info.required ? "Required" : "Optional"}</p>
                    )}
                  </div>
                </div>
                <div className="flex gap-2">
                  <Button type="button" variant="outline" size="sm" asChild>
                    <label htmlFor={inputId} className="cursor-pointer">
                      <Upload className="mr-1 h-3.5 w-3.5" />
                      {picture ? "Replace" : "Choose file"}
                    </label>
                  </Button>
                  {picture && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setErrors((prev) => ({ ...prev, [slot]: undefined }));
                        setSlot(slot, null);
                      }}
                    >
                      <X className="mr-1 h-3.5 w-3.5" />
                      Clear
                    </Button>
                  )}
                </div>
                <input
                  id={inputId}
                  type="file"
                  accept={COVER_MIME}
                  className="sr-only"
                  onChange={(e) => {
                    void chooseFile(slot, e.target.files?.[0]);
                    e.target.value = "";
                  }}
                />
                {error && (
                  <p className="text-xs text-destructive" role="alert">
                    {error}
                  </p>
                )}
              </div>
            );
          })}
        </div>

        <div className="space-y-2">
          <Label>Focal point</Label>
          <p className="text-sm text-muted-foreground">
            The middle of what matters most in the picture. Click or drag on the preview, or type the shares (0 to 1).
          </p>
          <div className="grid max-w-xs grid-cols-2 gap-3">
            {(["x", "y"] as const).map((axis) => (
              <div key={axis} className="space-y-1.5">
                <Label htmlFor={`cover-focal-${axis}`} className="text-xs">
                  {axis === "x" ? "Across (x)" : "Down (y)"}
                </Label>
                <Input
                  id={`cover-focal-${axis}`}
                  type="number"
                  min={0}
                  max={1}
                  step={0.01}
                  value={focal[axis]}
                  onChange={(e) => {
                    setFocal(clampFocal({ ...focal, [axis]: Number(e.target.value) }));
                    setDirty(true);
                  }}
                />
              </div>
            ))}
          </div>
        </div>

        {(saveError || (dirty && draftProblem)) && (
          <p className="text-sm text-destructive" role="alert">
            {saveError ?? draftProblem}
          </p>
        )}

        <div className="flex flex-wrap gap-2">
          <Button type="button" onClick={handleSave} disabled={busy || !dirty || !!draftProblem}>
            {save.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
            Save cover
          </Button>
          {cover && (
            <Button
              type="button"
              variant="outline"
              className="text-destructive"
              disabled={busy}
              onClick={() => {
                if (window.confirm("Remove this book's cover? The app goes back to showing page 1's picture.")) {
                  remove.mutate();
                }
              }}
            >
              {remove.isPending ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Trash2 className="mr-2 h-4 w-4" />
              )}
              Remove cover
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
