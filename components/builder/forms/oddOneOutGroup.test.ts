import { describe, it, expect } from 'vitest';
import { oddOneOutGroup, oddOneOutGroupPatch } from './oddOneOutGroup';
import { prepareActivitySave } from '../../../lib/backend/legacyShapes';
import { openForEdit } from '../../../lib/activityConfig/canonical';
import { backendCapabilitiesFor } from '../../../lib/backend/capabilities';
import type { BreakContentItem } from './types';

const image = (name: string): BreakContentItem => ({
  id: name,
  kind: 'image',
  image: { url: `https://cdn.test/${name}.png` },
});

const chicken = image('chicken');
const cow = image('cow');

describe('odd one out group', () => {
  it('opens a row with only groupItem as a group of one', () => {
    expect(oddOneOutGroup({ groupItem: chicken, groupCount: 4 }, cow)).toEqual([chicken]);
  });

  it('writes the old fields beside several items', () => {
    expect(oddOneOutGroupPatch([chicken, cow])).toEqual({
      groupItems: [chicken, cow],
      groupItem: chicken,
      groupCount: 2,
    });
  });

  it('saves the old shape with one item', () => {
    const saved = { variant: 'odd_one_out', groupCount: 2, ...oddOneOutGroupPatch([chicken]) };
    expect(JSON.parse(JSON.stringify(saved))).toEqual({ variant: 'odd_one_out', groupCount: 2, groupItem: chicken });
  });

  it.each(['dev', 'prod'])('keeps groupItems through open and save on %s', (env) => {
    const caps = backendCapabilitiesFor(env);
    const stored = { variant: 'odd_one_out', oddItem: image('square'), ...oddOneOutGroupPatch([chicken, cow]) };
    const opened = openForEdit('break_time_minigame', stored, { canonical: caps.canonicalConfigs });
    const saved = prepareActivitySave('break_time_minigame', opened.config, { canonical: opened.canonical, caps });
    expect(saved.config).toEqual(stored);
  });
});
