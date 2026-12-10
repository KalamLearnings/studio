/**
 * Base types for activity form components
 *
 * Re-exports types from @kalam/curriculum-schemas for consistency
 */

// Import for local use AND re-export
import type {
  LetterReference as LetterReferenceType,
  LetterReferenceArray as LetterReferenceArrayType,
  LetterPosition as LetterPositionType,
  LetterId as LetterIdType,
  HarakaType as HarakaTypeType,
  OptionalHaraka as OptionalHarakaType,
  HamzaPosition as HamzaPositionType,
  ShapeType as ShapeTypeType,
  ActivityType as ActivityTypeType,
} from "@kalam/curriculum-schemas";

// Re-export types for consumers
export type LetterReference = LetterReferenceType;
export type LetterReferenceArray = LetterReferenceArrayType;
export type LetterPosition = LetterPositionType;
export type LetterId = LetterIdType;
export type HarakaType = HarakaTypeType;
export type OptionalHaraka = OptionalHarakaType;
export type HamzaPosition = HamzaPositionType;
export type ShapeType = ShapeTypeType;
export type ActivityType = ActivityTypeType;

// Re-export constants
export { HARAKA_CHARS, HARAKA_META } from "@kalam/curriculum-schemas";

// Re-export utility functions
export {
  isLetterReference,
  isLetterReferenceArray,
  createLetterReference,
  normalizeToLetterReference,
  letterReferencesEqual,
  getLetterReferenceKey,
  parseLetterReferenceKey,
} from "@kalam/curriculum-schemas";

// ============================================================================
// LOCAL TYPES (not in schema package)
// ============================================================================

// Generic activity config type - forms cast to specific types as needed
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type ActivityConfig = Record<string, any>;

// Topic context for auto-populating fields
// Compatible with the Topic type from the API
export interface TopicContext {
  id: string;
  /** Present when the builder passes a full Topic; used for curriculum-order checks. */
  curriculum_id?: string;
  sequence_number?: number;
  title: {
    en: string;
    ar?: string;
    audio_url?: string;
  };
  letter?: {
    id?: string;
    letter: string;
    name_english: string;
    name_arabic?: string;
    letter_sound?: string;
    forms?: {
      isolated?: string;
      initial?: string;
      medial?: string;
      final?: string;
    };
  } | null;
}

// Base props interface for all activity form components
export interface BaseActivityFormProps<T extends ActivityConfig = ActivityConfig> {
  /** The activity configuration object */
  config: T;
  /** Callback when config changes */
  onChange: (config: T) => void;
  /** Optional topic data for auto-populating fields */
  topic?: TopicContext | null;
  /** The last save's refusal (code and details), for forms that show it inline. */
  saveError?: { code?: string; details?: unknown } | null;
  /** The node the activity sits in (phrase forms show its live decodability report). */
  nodeId?: string;
}

// Alias for backward compatibility
export type LetterForm = LetterPosition;

// Break activity variant types
export type BreakVariant =
  | "tracing_lines"
  | "dot_tapping"
  | "coloring"
  | "memory_game"
  | "tap_shapes"
  | "odd_one_out"
  | "attribute_tap"
  | "match_two"
  | "pattern_completion";

export type OddAttribute = "shape" | "color";

export type BreakColorName =
  | "red"
  | "orange"
  | "yellow"
  | "green"
  | "blue"
  | "purple"
  | "pink";

export type BreakContentKind = "letter" | "word" | "image" | "audio";

export interface BreakContentItem {
  id: string;
  kind: BreakContentKind;
  letter?: {
    letterId: string;
    form: "isolated" | "initial" | "medial" | "final";
    haraka?: string;
    display?: string;
  };
  word?: { wordId?: string; text?: string };
  image?: { assetId?: string; url?: string; path?: string };
  audio?: { assetId?: string; url?: string };
}

// Break activity config
export interface BreakTimeMiniGameConfig extends ActivityConfig {
  variant?: BreakVariant;
  duration?: number;
  color?: string;
  linePattern?: string;
  cardCount?: number;
  targetShape?: ShapeType;
  targetCount?: number;
  totalShapes?: number;
  oddAttribute?: OddAttribute;
  commonShape?: ShapeType;
  oddShape?: ShapeType;
  commonColor?: BreakColorName;
  oddColor?: BreakColorName;
  groupCount?: number;
  matchShape?: ShapeType;
  matchColor?: BreakColorName;
  patternColors?: BreakColorName[];
  /** The repeated item in odd_one_out; the first of `groupItems` when those are set. */
  groupItem?: BreakContentItem;
  /** Several different group items, each shown once (2 to 6). */
  groupItems?: BreakContentItem[];
  oddItem?: BreakContentItem;
  matchItem?: BreakContentItem;
  distractors?: BreakContentItem[];
}

// Intro activity config
export interface IntroActivityConfig extends ActivityConfig {
  contentType?: "letter" | "word" | "image";
  targetLetter?: LetterReference | null;
  word?: string;
  /** The library word shown (word mode); the server writes `word` from it (backend CM-D3e). */
  wordRef?: { wordId: string };
  image?: string;
  imageWidth?: number;
  imageHeight?: number;
}

// Animation intro activity config (Rive animation + narration audio)
export interface AnimationIntroConfig extends ActivityConfig {
  /** Public URL of a Rive (.riv) file in the curriculum-animations bucket */
  animationUrl?: string;
  /** Loop the animation while the activity is on screen (default true) */
  loop?: boolean;
  /** ID of the narration audio asset */
  audioId?: string;
  /** URL of the narration audio played over the animation */
  audioUrl?: string;
  /** Animation run time in ms — the auto-advance clock (state-machine .riv files never report an end) */
  animationDurationMs?: number;
}

// Write/Trace activity config
export interface WriteActivityConfig extends ActivityConfig {
  targetLetter?: LetterReference | null;
  mode?: "guided" | "freehand";
  traceCount?: number;
}

// Tap letter in word config
// Matching is position-based: `targetIndices` lists the logical letter positions
// the child must tap (each uniquely pins letter + haraka + form + occurrence).
// `targetLetter` is retained for display/audio; `targetLetterIndex` is a legacy
// single-index hint, superseded by `targetIndices`.
export interface TapActivityConfig extends ActivityConfig {
  targetWord?: string;
  targetLetter?: string | LetterReference;
  targetIndices?: number[];
  /** @deprecated legacy single-index UI hint; use targetIndices */
  targetLetterIndex?: number;
  targetCount?: number;
  wordMeaning?: string;
  /** The library word; the server writes `targetWord` and the letter's form from it (backend CM-D3d). */
  wordRef?: { wordId: string; text?: string };
}

// Target letter with distractors config (used by many activities)
export interface TargetLetterConfig extends ActivityConfig {
  targetLetter?: LetterReference | LetterReference[] | null;
  distractorLetters?: LetterReference[];
  letterPositions?: LetterPosition[];
  targetCount?: number;
  duration?: number;
}
