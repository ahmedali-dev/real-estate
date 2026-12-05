import assert from "node:assert/strict";
import { test } from "node:test";
import { mergeSelectionCache, resolveSelected, addToSelection, invertPageSelection, type SelectionDetailsCache } from "../lib/selection-cache";
import type { PropertyDTO } from "../types/property";

function listing(id: string, title: string, overrides: Partial<PropertyDTO> = {}): PropertyDTO {
  return {
    _id: id, title, category: "apartment", listingType: "sale", description: "A test property description",
    status: "available", visibility: "public", units: [], images: [],
    createdAt: "2026-12-01T00:00:00.000Z", updatedAt: "2026-12-01T00:00:00.000Z", ...overrides,
  };
}

test("selection survives page and filter changes", () => {
  const apartment = listing("a1", "Apartment A");
  const land = listing("l1", "Land L", { category: "land" });
  const build = listing("b1", "Build B", { category: "build" });
  // Tick an apartment on page 1, then move to a page showing only lands.
  let cache: SelectionDetailsCache = mergeSelectionCache({}, [apartment]);
  let chosen = resolveSelected(["a1"], cache, [apartment]);
  assert.deepEqual(chosen.map(p => p._id), ["a1"]);
  // Page changed: the apartment is no longer on screen, but its details
  // stay cached, so it stays chosen alongside the newly ticked land.
  cache = mergeSelectionCache(cache, [land]);
  chosen = resolveSelected(["a1", "l1"], cache, [land]);
  assert.deepEqual(chosen.map(p => p._id), ["a1", "l1"]);
  assert.equal(chosen[0].title, "Apartment A");
  // And a build ticked on a third page joins the same selection.
  cache = mergeSelectionCache(cache, [build]);
  chosen = resolveSelected(["a1", "l1", "b1"], cache, [build]);
  assert.deepEqual(chosen.map(p => p._id), ["a1", "l1", "b1"]);
});

test("fresh current-page data wins over the cache; missing and private listings drop out", () => {
  const stale = listing("a1", "Old title");
  const fresh = listing("a1", "New title");
  const cache: SelectionDetailsCache = { a1: stale };
  assert.equal(resolveSelected(["a1"], cache, [fresh])[0].title, "New title");
  // An id with no data anywhere is skipped, never sent as a bare id.
  assert.deepEqual(resolveSelected(["ghost"], cache, []), []);
  // A listing that became private since it was ticked must not leak into
  // a shared message or a bulk send.
  const gonePrivate = listing("a1", "New title", { visibility: "private" });
  assert.deepEqual(resolveSelected(["a1"], cache, [gonePrivate]), []);
  assert.deepEqual(resolveSelected(["a1"], { a1: gonePrivate }, []), []);
});

test("merge keeps the same cache object when nothing changed", () => {
  const apartment = listing("a1", "Apartment A");
  const cache = mergeSelectionCache({}, [apartment]);
  assert.equal(mergeSelectionCache(cache, [apartment]), cache);
  assert.notEqual(mergeSelectionCache(cache, [listing("a1", "Apartment A")]), cache);
});

test("select-all adds the page without dropping other pages; invert only touches its own page", () => {
  assert.deepEqual(addToSelection(["a1"], ["l1", "a1"]), ["a1", "l1"]);
  assert.deepEqual(addToSelection([], ["a1"]), ["a1"]);
  // Invert the land page: the apartment from another page stays selected,
  // the ticked land is removed, the unticked land is added.
  assert.deepEqual(invertPageSelection(["a1", "l1"], ["l1", "l2"]), ["a1", "l2"]);
  assert.deepEqual(invertPageSelection(["a1"], ["l1"]), ["a1", "l1"]);
  assert.deepEqual(invertPageSelection(["a1", "l1"], ["l1"]), ["a1"]);
});
