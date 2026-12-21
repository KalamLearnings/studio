/**
 * The storybook cover picture (the approved cover design): one dedicated
 * picture per book that the app's reader draws across the whole front face,
 * with the title as live text over it. This file holds the shape rule, the
 * guides Studio draws over the preview, the focal point and the save body.
 * Mirrors `kalam-readers-backend` `core/domain/books/cover.ts`; the backend
 * checks every picture again on save.
 */

/** Width over height of every cover picture. */
export const COVER_ASPECT_RATIO = 5 / 6;
/** How far a picture's shape may be from 5:6, as a share of 5:6. */
export const COVER_ASPECT_TOLERANCE = 0.01;
export const COVER_MIME = "image/webp";
/** The largest picture the asset library takes. */
export const COVER_MAX_BYTES = 10 * 1024 * 1024;

export const COVER_SLOTS = ["paper", "paper_compact", "night", "night_compact"] as const;
export type CoverSlot = (typeof COVER_SLOTS)[number];

export const COVER_SLOT_INFO: Record<CoverSlot, { label: string; size: string; required: boolean }> = {
  paper: { label: "Paper", size: "1707 x 2048", required: true },
  paper_compact: { label: "Paper, compact", size: "1067 x 1280", required: false },
  night: { label: "Night", size: "1707 x 2048", required: false },
  night_compact: { label: "Night, compact", size: "1067 x 1280", required: false },
};

/** A box over the cover in percent of its width and height. */
export interface CoverBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

const box = (x0: number, x1: number, y0: number, y1: number): CoverBox => ({
  left: x0,
  top: y0,
  width: x1 - x0,
  height: y1 - y0,
});

/** Where the app sets the live title: x 8 to 92 percent, y 5.3 to 24.2 percent. Keep it calm. */
export const TITLE_BAND: CoverBox = box(8, 92, 5.3, 24.2);
/** Where the subject must sit: x 10 to 90 percent, y 25 to 87 percent. */
export const SAFE_BOX: CoverBox = box(10, 90, 25, 87);

/** The library card's shape (width over height). */
export const LIBRARY_CARD_RATIO = 3 / 4;

export interface CoverFocal {
  x: number;
  y: number;
}

export const DEFAULT_FOCAL: CoverFocal = { x: 0.5, y: 0.5 };

const clamp01 = (v: number) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0.5);
const round3 = (v: number) => Math.round(v * 1000) / 1000;

/** A focal point inside the picture, to three decimals. */
export function clampFocal(focal: CoverFocal): CoverFocal {
  return { x: round3(clamp01(focal.x)), y: round3(clamp01(focal.y)) };
}

/** The focal point under a pointer over the preview. */
export function focalFromPointer(
  rect: { left: number; top: number; width: number; height: number },
  clientX: number,
  clientY: number,
): CoverFocal {
  if (!(rect.width > 0) || !(rect.height > 0)) return DEFAULT_FOCAL;
  return clampFocal({ x: (clientX - rect.left) / rect.width, y: (clientY - rect.top) / rect.height });
}

/**
 * The 3:4 library-card crop of the 5:6 cover: the full height and 90 percent
 * of the width, centred on the focal point and kept inside the picture.
 */
export function libraryCardCrop(focal: CoverFocal): CoverBox {
  const width = (LIBRARY_CARD_RATIO / COVER_ASPECT_RATIO) * 100;
  const left = Math.min(100 - width, Math.max(0, clamp01(focal.x) * 100 - width / 2));
  return { left: round3(left), top: 0, width: round3(width), height: 100 };
}

/** True when width / height is 5:6 within 1 percent. */
export function isCoverShape(width: number, height: number): boolean {
  if (!(width > 0) || !(height > 0)) return false;
  return Math.abs(width / height / COVER_ASPECT_RATIO - 1) <= COVER_ASPECT_TOLERANCE;
}

/**
 * Why this file cannot be the picture of a cover slot, in words for the
 * person uploading; null when it can.
 */
export function coverFileProblem(
  slot: CoverSlot,
  file: { type: string; size: number },
  size: { width: number; height: number } | null,
): string | null {
  const name = `${COVER_SLOT_INFO[slot].label} picture`;
  if (file.type !== COVER_MIME) return `The ${name} must be a WebP file.`;
  if (file.size > COVER_MAX_BYTES) return `The ${name} is too large (the limit is 10 MB).`;
  if (!size) return `The ${name} could not be read as a picture.`;
  if (!isCoverShape(size.width, size.height)) {
    const wanted = Math.round(size.height * COVER_ASPECT_RATIO);
    return `The ${name} must be 5:6 (width to height, for example ${COVER_SLOT_INFO[slot].size}). This file is ${size.width} x ${size.height}; at this height it should be ${wanted} wide.`;
  }
  return null;
}

/** One picture of a saved cover (`GET /books/admin/:bookId/cover`). */
export interface CoverPicture {
  asset_id: string;
  url: string | null;
  width: number | null;
  height: number | null;
}

/** The saved cover as the backend answers it. */
export interface BookCover {
  book_id: string;
  paper: CoverPicture;
  paper_compact: CoverPicture | null;
  night: CoverPicture | null;
  night_compact: CoverPicture | null;
  focal: CoverFocal;
  version: string;
  updated_at: string;
}

/** `PUT /books/admin/:bookId/cover`. */
export interface CoverSaveBody {
  paper_asset_id: string;
  paper_compact_asset_id: string | null;
  night_asset_id: string | null;
  night_compact_asset_id: string | null;
  focal: CoverFocal;
}

/** Why the chosen pictures cannot be saved as a cover; null when they can. */
export function coverDraftProblem(chosen: Record<CoverSlot, boolean>): string | null {
  if (!chosen.paper) return "Add the Paper picture. The other pictures are optional.";
  if (chosen.night_compact && !chosen.night) return "A Night compact picture needs a Night picture.";
  return null;
}

/** The save body from the asset id in each slot. */
export function coverSaveBody(ids: Record<CoverSlot, string | null>, focal: CoverFocal): CoverSaveBody {
  if (!ids.paper) throw new Error("A cover needs its Paper picture");
  return {
    paper_asset_id: ids.paper,
    paper_compact_asset_id: ids.paper_compact,
    night_asset_id: ids.night,
    night_compact_asset_id: ids.night_compact,
    focal: clampFocal(focal),
  };
}

/** The backend's refusal of a picture in words; null when the error is something else. */
export function coverRefusalMessage(error: { code?: string; message: string }): string | null {
  return error.code?.startsWith("COVER_") ? error.message : null;
}
