import type { PropertyDTO } from "@/types/property";

/**
 * Cross-page selection for the listings table.
 *
 * The table only receives the current page/filter's listings, so a selection
 * kept as bare ids loses every listing that is not on screen right now. This
 * cache keeps the full data of every listing the user has ticked, so the
 * chosen list — and everything built from it (copy text, bulk WhatsApp
 * send, per-listing results) — survives page and filter changes.
 *
 * The bulk send itself only needs {_id, localVideo}, but the copy message
 * needs the full listing, so the cache keeps whole PropertyDTOs. Fresh
 * current-page data always wins over a cached copy. A listing that is no
 * longer public drops out of the chosen list: a private listing must never
 * leak into a shared message, and the send endpoint would reject it anyway.
 */
export type SelectionDetailsCache = Record<string, PropertyDTO>;

/** Merge the current page's listings into the cache; fresh data wins. */
export function mergeSelectionCache(cache: SelectionDetailsCache, properties: PropertyDTO[]): SelectionDetailsCache {
  let changed = false;
  const next = { ...cache };
  for (const p of properties) {
    if (next[p._id] !== p) { next[p._id] = p; changed = true; }
  }
  return changed ? next : cache;
}

/**
 * Resolve selected ids to listings, in the order they were ticked.
 * Prefers fresh current-page data, falls back to the cache, and skips ids
 * with no data anywhere and listings that are no longer public.
 */
export function resolveSelected(selectedIds: string[], cache: SelectionDetailsCache, currentProperties: PropertyDTO[]): PropertyDTO[] {
  const current = new Map(currentProperties.map(p => [p._id, p]));
  const out: PropertyDTO[] = [];
  for (const id of selectedIds) {
    const p = current.get(id) ?? cache[id];
    if (p && p.visibility === "public") out.push(p);
  }
  return out;
}

/** Add ids to the selection without dropping the ones already there. */
export function addToSelection(selected: string[], ids: string[]): string[] {
  const set = new Set(selected);
  for (const id of ids) set.add(id);
  return [...set];
}

/**
 * Invert the selection for one page only: page listings that were selected
 * are removed, the rest are added, and selections from other pages/filters
 * are left untouched.
 */
export function invertPageSelection(selected: string[], pageIds: string[]): string[] {
  const page = new Set(pageIds);
  const kept = selected.filter(id => !page.has(id));
  const added = pageIds.filter(id => !selected.includes(id));
  return [...kept, ...added];
}
