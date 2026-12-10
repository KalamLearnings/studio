"use client";

import {
  BreakContentItemField,
  newBreakContentItem,
  type BreakContentItem,
} from "./BreakContentItemField";

interface BreakContentItemListProps {
  items: BreakContentItem[];
  onChange: (items: BreakContentItem[]) => void;
  itemLabel: (index: number) => string;
  max: number;
  /** When set, an item can be removed while the list holds more than this. */
  min?: number;
}

/** Several different break items, with a button that adds one more. */
export function BreakContentItemList({ items, onChange, itemLabel, max, min }: BreakContentItemListProps) {
  return (
    <>
      {items.map((item, index) => (
        <div key={item.id}>
          <BreakContentItemField
            label={itemLabel(index)}
            item={item}
            onChange={(changed) => onChange(items.map((entry, i) => (i === index ? changed : entry)))}
          />
          {min !== undefined && items.length > min && (
            <button
              type="button"
              className="mt-1 text-xs text-muted-foreground underline"
              onClick={() => onChange(items.filter((_, i) => i !== index))}
            >
              Remove {itemLabel(index).toLowerCase()}
            </button>
          )}
        </div>
      ))}
      {items.length < max && (
        <button
          type="button"
          className="text-sm text-muted-foreground underline"
          onClick={() => onChange([...items, newBreakContentItem()])}
        >
          Add another different item
        </button>
      )}
    </>
  );
}
