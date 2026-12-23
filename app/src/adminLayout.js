// Pure ordering/visibility logic for the admin Customize panel (#631).
// admin.js owns the DOM and localStorage; these helpers never touch either.

const EMPTY_LAYOUT = Object.freeze({ order: [], hidden: [] });

/**
 * Parses the saved layout JSON. Null, malformed, or wrong-typed input yields
 * the default layout (no saved order, nothing hidden).
 */
export function parseLayout(raw) {
  try {
    const saved = JSON.parse(raw);
    return {
      order: Array.isArray(saved?.order) ? saved.order : [],
      hidden: Array.isArray(saved?.hidden) ? saved.hidden : [],
    };
  } catch {
    return { order: [], hidden: [] };
  }
}

/**
 * Sorts views by their saved position. Views missing from `order` keep their
 * relative default order and come after every saved view. Saved entries that
 * are not in `views` are ignored.
 */
export function sortViews(views, order) {
  const rank = (view, index) => {
    const i = order.indexOf(view);
    return i === -1 ? order.length + index : i;
  };
  return views
    .map((view, index) => ({ view, rank: rank(view, index) }))
    .sort((a, b) => a.rank - b.rank)
    .map(({ view }) => view);
}

/**
 * Returns a new sibling list with `view` moved one step (`dir` = -1 up,
 * 1 down). Moving past either edge, or moving an unknown view, leaves the
 * order unchanged. The input array is never mutated.
 */
export function moveView(siblings, view, dir) {
  const next = [...siblings];
  const i = next.indexOf(view);
  const j = i + dir;
  if (i === -1 || j < 0 || j >= next.length) return next;
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}

/**
 * Returns a new layout with `view` shown (`visible` = true) or hidden. Safe to
 * repeat: the hidden list never gains duplicates.
 */
export function toggleHidden(layout = EMPTY_LAYOUT, view, visible) {
  const hidden = layout.hidden.filter((v) => v !== view);
  return {
    order: [...layout.order],
    hidden: visible ? hidden : [...hidden, view],
  };
}
