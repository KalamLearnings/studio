import type { BreakContentItem, BreakTimeMiniGameConfig } from "./types";

/** The group the odd_one_out form edits: `groupItems`, else the one repeated `groupItem`. */
export function oddOneOutGroup(
  config: BreakTimeMiniGameConfig | undefined,
  blank: BreakContentItem,
): BreakContentItem[] {
  return config?.groupItems?.length ? config.groupItems : [config?.groupItem ?? blank];
}

/**
 * What an edited group stores. Two or more items also write `groupItem` (the
 * first) and `groupCount`, so older apps still show a playable game. One item
 * is the old shape, with the author's own `groupCount`.
 */
export function oddOneOutGroupPatch(items: BreakContentItem[]): Partial<BreakTimeMiniGameConfig> {
  return items.length > 1
    ? { groupItems: items, groupItem: items[0], groupCount: items.length }
    : { groupItems: undefined, groupItem: items[0] };
}
