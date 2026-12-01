import { describe, it, expect } from 'vitest';
import {
  cueCorrection,
  cueMarksEqual,
  MIN_WORD_MS,
  moveCue,
  moveWordEdge,
  nearestCue,
  nearestWordEdge,
  unplacedCues,
  wordAt,
  wordLabels,
  wordsEqual,
} from './cueMarks';

const words = [
  { startMs: 100, endMs: 400 },
  { startMs: 500, endMs: 900 },
  { startMs: 900, endMs: 1300 },
];

describe('wordLabels', () => {
  it('splits on runs of space, as the backend does', () => {
    expect(wordLabels('Wake up,  map!')).toEqual(['Wake', 'up,', 'map!']);
    expect(wordLabels('اِسْتَيْقِظي يا خَريطة')).toEqual(['اِسْتَيْقِظي', 'يا', 'خَريطة']);
    expect(wordLabels(null)).toEqual([]);
  });
});

describe('moveWordEdge', () => {
  it('moves a start into the gap before it but not over the word before', () => {
    expect(moveWordEdge(words, 1, 'start', 450, 1500)[1].startMs).toBe(450);
    expect(moveWordEdge(words, 1, 'start', 200, 1500)[1].startMs).toBe(400);
  });
  it('keeps a word at least MIN_WORD_MS long', () => {
    expect(moveWordEdge(words, 0, 'end', 0, 1500)[0].endMs).toBe(100 + MIN_WORD_MS);
    expect(moveWordEdge(words, 0, 'start', 999, 1500)[0].startMs).toBe(400 - MIN_WORD_MS);
  });
  it('keeps the last end inside the take and an end before the next start', () => {
    expect(moveWordEdge(words, 2, 'end', 9999, 1500)[2].endMs).toBe(1500);
    expect(moveWordEdge(words, 0, 'end', 480.6, 1500)[0].endMs).toBe(481);
    expect(moveWordEdge(words, 0, 'end', 700, 1500)[0].endMs).toBe(500);
  });
  it('does not change the input', () => {
    moveWordEdge(words, 1, 'start', 450, 1500);
    expect(words[1].startMs).toBe(500);
  });
});

describe('cues', () => {
  it('moves a cue inside the take', () => {
    expect(moveCue({ glow: 10 }, 'glow', 2000, 1500)).toEqual({ glow: 1500 });
    expect(moveCue({}, 'glow', -5, 1500)).toEqual({ glow: 0 });
  });
  it('finds the nearest cue and word edge within the tolerance', () => {
    expect(nearestCue({ a: 100, b: 140 }, 130, 20)).toBe('b');
    expect(nearestCue({ a: 100 }, 300, 20)).toBeNull();
    expect(nearestWordEdge(words, 895, 10)).toEqual({ index: 1, edge: 'end' });
    expect(nearestWordEdge(words, 450, 10)).toBeNull();
  });
  it('lists the cues with no time', () => {
    expect(unplacedCues(['b', 'a', 'c'], { b: 5 })).toEqual(['a', 'c']);
    expect(unplacedCues(['a'], null)).toEqual(['a']);
  });
  it('finds the word a time falls in', () => {
    expect(wordAt(words, 600)).toBe(1);
    expect(wordAt(words, 450)).toBeNull();
  });
});

describe('cueCorrection', () => {
  const original = { words, marks: { glow: 500 } };
  it('sends nothing when nothing changed', () => {
    expect(cueCorrection(original, { words: [...words], marks: { glow: 500 } })).toBeNull();
  });
  it('sends only the words when only the words changed (the backend re-places the cues)', () => {
    const edited = moveWordEdge(words, 1, 'start', 450, 1500);
    expect(cueCorrection(original, { words: edited, marks: { glow: 500 } })).toEqual({ words: edited });
  });
  it('sends only the marks when only a cue moved', () => {
    expect(cueCorrection(original, { words, marks: { glow: 520 } })).toEqual({ marks: { glow: 520 } });
  });
  it('compares by value', () => {
    expect(wordsEqual(words, words.map((w) => ({ ...w })))).toBe(true);
    expect(cueMarksEqual({ a: 1, b: 2 }, { b: 2, a: 1 })).toBe(true);
    expect(cueMarksEqual({ a: 1 }, { a: 1, b: 2 })).toBe(false);
  });
});
