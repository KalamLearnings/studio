import { describe, it, expect } from 'vitest';
import {
  anyLinePending,
  applyTakeResult,
  filmLinesCounts,
  filterFilms,
  generateState,
  lineErrorView,
  lineMarksErrorLines,
  lineRejectBody,
  lineSlotState,
  lineTakeActions,
  lineTakeErrorText,
  localeName,
  type FilmLine,
  type FilmLinesList,
  type FilmLineTake,
} from './filmLines';

function take(over: Partial<FilmLineTake> = {}): FilmLineTake {
  return {
    id: 't1',
    status: 'ready',
    current: true,
    url: 'https://example.test/a.mp3',
    durationMs: 1200,
    text: 'Wake up, map!',
    words: null,
    marks: null,
    anchors: null,
    qaFlags: [],
    error: null,
    createdAt: '2026-11-30T05:55:37Z',
    ...over,
  };
}

function line(key: string, takes: Record<string, FilmLineTake[]>): FilmLine {
  return { key, text: key, hash: 'h', audience: 'child', cues: {}, takes };
}

function list(lines: FilmLine[]): FilmLinesList {
  return {
    appBuild: 'abc',
    syncedAt: '2026-11-30T21:21:52Z',
    locales: ['en', 'ar'],
    films: [
      { film: 'sample', scenes: [{ scene: 'meadow', beats: [{ beat: 'opening', lines }] }] },
      { film: 'level-intro-1', scenes: [{ scene: 'wake', beats: [{ beat: 'asleep', lines: [lines[0]] }] }] },
    ],
  };
}

describe('lineSlotState', () => {
  it('serves the ready take of the current English', () => {
    const s = lineSlotState([take({ id: 'new', status: 'needs_review' }), take({ id: 'old' })]);
    expect(s.served?.id).toBe('old');
    expect(s.waiting?.id).toBe('new');
    expect(s.unvoiced).toBe(false);
  });
  it('is unvoiced with no take, or only a ready take of older English', () => {
    expect(lineSlotState(undefined).unvoiced).toBe(true);
    const s = lineSlotState([take({ current: false })]);
    expect(s.unvoiced).toBe(true);
    expect(s.outdated?.id).toBe('t1');
  });
});

describe('lineTakeActions', () => {
  it('approves and edits timing only for a current take waiting for review', () => {
    const waiting = take({ status: 'needs_review', words: [{ startMs: 0, endMs: 300 }] });
    expect(lineTakeActions(waiting)).toEqual({ approve: true, reject: true, editMarks: true });
    expect(lineTakeActions(take())).toEqual({ approve: false, reject: false, editMarks: false });
    expect(lineTakeActions(take({ status: 'needs_review', current: false })).approve).toBe(false);
    expect(lineTakeActions(take({ status: 'needs_review' })).editMarks).toBe(false);
  });
});

describe('generateState', () => {
  it('says Generate with no take and Regenerate with one', () => {
    expect(generateState([])).toEqual({ label: 'Generate', disabledReason: null });
    expect(generateState([take()])).toEqual({ label: 'Regenerate', disabledReason: null });
  });
  it('is refused while a take waits', () => {
    expect(generateState([take({ status: 'needs_review' })]).disabledReason).toBe('Review the waiting take first.');
    expect(generateState([take({ status: 'pending' })]).disabledReason).toBe('A take is being made.');
  });
});

describe('filters and counts', () => {
  const voiced = line('voice.intro.wake', { en: [take()], ar: [take({ id: 'a' })] });
  const waiting = line('voice.intro.go', { en: [take({ id: 'w', status: 'needs_review' }), take({ id: 'g' })], ar: [] });
  const l = list([voiced, waiting]);

  it('counts distinct lines once, the unvoiced slots and the waiting takes', () => {
    const c = filmLinesCounts(l);
    expect(c.films).toBe(2);
    expect(c.lines).toBe(2);
    expect(c.unvoiced).toEqual([{ key: 'voice.intro.go', locale: 'ar' }]);
    expect(c.needsReview).toBe(1);
    expect(c.byFilter).toEqual({ all: 2, needs_review: 1, unvoiced: 1 });
  });
  it('keeps only matching lines and drops empty films, scenes and beats', () => {
    const shown = filterFilms(l, 'unvoiced');
    expect(shown.map((f) => f.film)).toEqual(['sample']);
    expect(shown[0].scenes[0].beats[0].lines.map((x) => x.key)).toEqual(['voice.intro.go']);
    expect(filterFilms(l, 'all')).toHaveLength(2);
  });
  it('polls only while a take is being made', () => {
    expect(anyLinePending(l)).toBe(false);
    expect(anyLinePending(list([line('k', { en: [take({ status: 'pending' })] })]))).toBe(true);
    expect(anyLinePending(undefined)).toBe(false);
  });
});

describe('applyTakeResult', () => {
  it('applies the approved take and the takes it retired, in every film that says the line', () => {
    const l = list([line('voice.intro.wake', { en: [take({ id: 'new', status: 'needs_review' }), take({ id: 'old' })], ar: [] })]);
    const next = applyTakeResult(l, {
      key: 'voice.intro.wake',
      locale: 'en',
      take: take({ id: 'new', status: 'ready' }),
      rejected: ['old'],
      made: null,
    });
    for (const film of next.films) {
      const en = film.scenes[0].beats[0].lines[0].takes.en;
      expect(en.map((t) => [t.id, t.status])).toEqual([
        ['new', 'ready'],
        ['old', 'rejected'],
      ]);
    }
  });
  it('puts a made take first', () => {
    const l = list([line('voice.intro.wake', { en: [take({ id: 'x', status: 'needs_review' })] })]);
    const next = applyTakeResult(l, {
      key: 'voice.intro.wake',
      locale: 'en',
      take: take({ id: 'x', status: 'rejected' }),
      rejected: ['x'],
      made: take({ id: 'y', status: 'needs_review' }),
    });
    expect(next.films[0].scenes[0].beats[0].lines[0].takes.en.map((t) => t.id)).toEqual(['y', 'x']);
  });
});

describe('lineRejectBody', () => {
  it('needs a reason, and a note for Other', () => {
    expect(lineRejectBody('', '', false)).toEqual({ ok: false, error: 'Pick a reason.' });
    expect(lineRejectBody('other', '  ', false).ok).toBe(false);
    expect(lineRejectBody('other', 'echo', true)).toEqual({
      ok: true,
      body: { decision: 'reject', reason: 'other', note: 'echo', regenerate: true },
    });
    expect(lineRejectBody('too_fast', '', false)).toEqual({ ok: true, body: { decision: 'reject', reason: 'too_fast' } });
  });
});

describe('messages', () => {
  it('names the refusals the ticket lists', () => {
    expect(lineErrorView({ code: 'LINE_NOT_TRANSLATED', status: 409 }).message).toMatch(/npm run i18n:translate/);
    expect(lineErrorView({ code: 'TAKE_AWAITING_REVIEW', status: 409 }).message).toMatch(/Review the waiting take/);
    expect(lineErrorView({ code: 'SPEND_DISABLED', status: 503 })).toEqual({ message: 'Voicing is switched off.', disableGeneration: true });
  });
  it('shows the TAKE_MARKS_INVALID flags', () => {
    expect(
      lineMarksErrorLines({
        code: 'TAKE_MARKS_INVALID',
        details: { flags: [{ check: 'timing', message: 'cue glow is outside the take' }] },
      }),
    ).toEqual(['A time is out of order or outside the take: cue glow is outside the take.']);
    expect(lineMarksErrorLines({ code: 'TAKE_STALE' })).toBeNull();
  });
  it('labels a rejection with the line reasons', () => {
    expect(lineTakeErrorText('rejected (too_fast): rushes the end')).toBe('Rejected: Too fast. rushes the end');
    expect(lineTakeErrorText('replaced: another take was approved')).toBe('Replaced: another take was approved');
  });
  it('names languages', () => {
    expect(localeName('ar')).toBe('Arabic');
    expect(localeName('ar-SA')).toBe('Arabic (ar-SA)');
    expect(localeName('xx')).toBe('xx');
  });
});
