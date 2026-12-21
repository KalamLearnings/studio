import { describe, it, expect } from "vitest";
import {
  SAFE_BOX,
  TITLE_BAND,
  clampFocal,
  coverDraftProblem,
  coverFileProblem,
  coverRefusalMessage,
  coverSaveBody,
  focalFromPointer,
  isCoverShape,
  libraryCardCrop,
} from "./cover";

const webp = { type: "image/webp", size: 200_000 };

describe("isCoverShape", () => {
  it("takes 5:6 within 1 percent", () => {
    expect(isCoverShape(1707, 2048)).toBe(true);
    expect(isCoverShape(1067, 1280)).toBe(true);
    expect(isCoverShape(1690, 2048)).toBe(true);
    expect(isCoverShape(1723, 2048)).toBe(true);
  });

  it("refuses anything further off, and empty sizes", () => {
    expect(isCoverShape(1689, 2048)).toBe(false);
    expect(isCoverShape(1724, 2048)).toBe(false);
    expect(isCoverShape(1969, 2048)).toBe(false); // a page picture
    expect(isCoverShape(1536, 2048)).toBe(false); // 3:4
    expect(isCoverShape(2048, 1707)).toBe(false); // on its side
    expect(isCoverShape(0, 0)).toBe(false);
  });
});

describe("coverFileProblem", () => {
  it("passes a 5:6 WebP", () => {
    expect(coverFileProblem("paper", webp, { width: 1707, height: 2048 })).toBeNull();
    expect(coverFileProblem("night_compact", webp, { width: 1067, height: 1280 })).toBeNull();
  });

  it("says what is wrong with the shape and what it should be", () => {
    expect(coverFileProblem("paper", webp, { width: 1969, height: 2048 })).toBe(
      "The Paper picture must be 5:6 (width to height, for example 1707 x 2048). This file is 1969 x 2048; at this height it should be 1707 wide.",
    );
    expect(coverFileProblem("paper_compact", webp, { width: 1231, height: 1280 })).toBe(
      "The Paper, compact picture must be 5:6 (width to height, for example 1067 x 1280). This file is 1231 x 1280; at this height it should be 1067 wide.",
    );
  });

  it("refuses another file type, a file that is too large and one that is not a picture", () => {
    expect(coverFileProblem("night", { type: "image/png", size: 1 }, { width: 1707, height: 2048 })).toBe(
      "The Night picture must be a WebP file.",
    );
    expect(coverFileProblem("paper", { type: "image/webp", size: 11 * 1024 * 1024 }, { width: 1707, height: 2048 })).toBe(
      "The Paper picture is too large (the limit is 10 MB).",
    );
    expect(coverFileProblem("paper", webp, null)).toBe("The Paper picture could not be read as a picture.");
  });
});

describe("guides", () => {
  it("draws the title band and the safe box where the app expects them", () => {
    expect(TITLE_BAND.left).toBe(8);
    expect(TITLE_BAND.left + TITLE_BAND.width).toBe(92);
    expect(TITLE_BAND.top).toBe(5.3);
    expect(TITLE_BAND.top + TITLE_BAND.height).toBeCloseTo(24.2, 6);
    expect(SAFE_BOX).toEqual({ left: 10, top: 25, width: 80, height: 62 });
  });

  it("crops the library card to 3:4: full height, 90 percent of the width, following the focal point", () => {
    expect(libraryCardCrop({ x: 0.5, y: 0.5 })).toEqual({ left: 5, top: 0, width: 90, height: 100 });
    expect(libraryCardCrop({ x: 0.52, y: 0.1 })).toEqual({ left: 7, top: 0, width: 90, height: 100 });
  });

  it("keeps the card crop inside the picture", () => {
    expect(libraryCardCrop({ x: 0, y: 0.5 }).left).toBe(0);
    expect(libraryCardCrop({ x: 1, y: 0.5 }).left).toBe(10);
  });
});

describe("focal point", () => {
  const rect = { left: 100, top: 50, width: 250, height: 300 };

  it("reads the point under the pointer as shares of the preview", () => {
    expect(focalFromPointer(rect, 225, 200)).toEqual({ x: 0.5, y: 0.5 });
    expect(focalFromPointer(rect, 150, 110)).toEqual({ x: 0.2, y: 0.2 });
  });

  it("stays inside the picture", () => {
    expect(focalFromPointer(rect, 0, 0)).toEqual({ x: 0, y: 0 });
    expect(focalFromPointer(rect, 9999, 9999)).toEqual({ x: 1, y: 1 });
    expect(focalFromPointer({ ...rect, width: 0 }, 150, 110)).toEqual({ x: 0.5, y: 0.5 });
    expect(clampFocal({ x: Number.NaN, y: 1.4 })).toEqual({ x: 0.5, y: 1 });
    expect(clampFocal({ x: 0.33333, y: 0.66666 })).toEqual({ x: 0.333, y: 0.667 });
  });
});

describe("saving", () => {
  const none = { paper: false, paper_compact: false, night: false, night_compact: false };

  it("needs the Paper picture, and a Night picture beside a Night compact one", () => {
    expect(coverDraftProblem(none)).toBe("Add the Paper picture. The other pictures are optional.");
    expect(coverDraftProblem({ ...none, paper: true, night_compact: true })).toBe(
      "A Night compact picture needs a Night picture.",
    );
    expect(coverDraftProblem({ ...none, paper: true })).toBeNull();
    expect(coverDraftProblem({ paper: true, paper_compact: true, night: true, night_compact: true })).toBeNull();
  });

  it("builds the body the backend takes", () => {
    expect(
      coverSaveBody({ paper: "a", paper_compact: null, night: "n", night_compact: null }, { x: 0.41234, y: 2 }),
    ).toEqual({
      paper_asset_id: "a",
      paper_compact_asset_id: null,
      night_asset_id: "n",
      night_compact_asset_id: null,
      focal: { x: 0.412, y: 1 },
    });
    expect(() =>
      coverSaveBody({ paper: null, paper_compact: null, night: null, night_compact: null }, { x: 0.5, y: 0.5 }),
    ).toThrow();
  });

  it("shows the backend's own words for a refused picture only", () => {
    expect(coverRefusalMessage({ code: "COVER_WRONG_SHAPE", message: "The Paper picture must be 5:6" })).toBe(
      "The Paper picture must be 5:6",
    );
    expect(coverRefusalMessage({ code: "FORBIDDEN", message: "Staff access required" })).toBeNull();
    expect(coverRefusalMessage({ message: "Network error" })).toBeNull();
  });
});
