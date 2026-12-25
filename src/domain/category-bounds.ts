// Worst-case picker cost is rendering, not searching: filtering is O(n) and
// cheap, but rendering a <select> option, a listbox button with an icon tile,
// and (in the draft) an icon lookup for every row blocks input. Bound what
// is rendered; search still runs over every row. No imports so both the web
// and mobile typeconfigs can use this without web DOM types.
export const MAX_RENDERED_CATEGORIES = 50;

export function boundedRows<T>(rows: readonly T[], keep?: (row: T) => boolean): T[] {
 if (rows.length <= MAX_RENDERED_CATEGORIES) return [...rows];
 const bound = rows.slice(0, MAX_RENDERED_CATEGORIES);
 const extra = keep ? rows.find(row => keep(row) && !bound.includes(row)) : undefined;
 // Swap the kept row into the last slot so the rendered count stays at the cap.
 if (extra) bound[MAX_RENDERED_CATEGORIES - 1] = extra;
 return bound;
}
