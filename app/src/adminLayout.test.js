import { describe, it, expect } from 'vitest';
import { parseLayout, sortViews, moveView, toggleHidden } from './adminLayout.js';

const DEFAULT = { order: [], hidden: [] };

describe('parseLayout', () => {
  it('returns the default layout for null, empty, or corrupted input', () => {
    expect(parseLayout(null)).toEqual(DEFAULT);
    expect(parseLayout(undefined)).toEqual(DEFAULT);
    expect(parseLayout('')).toEqual(DEFAULT);
    expect(parseLayout('{not json')).toEqual(DEFAULT);
    expect(parseLayout('"a string"')).toEqual(DEFAULT);
    expect(parseLayout('{"order":"oops","hidden":42}')).toEqual(DEFAULT);
  });

  it('keeps valid saved order and hidden lists', () => {
    const raw = JSON.stringify({ order: ['kyc', 'fees'], hidden: ['treasury'] });
    expect(parseLayout(raw)).toEqual({ order: ['kyc', 'fees'], hidden: ['treasury'] });
  });
});

describe('sortViews', () => {
  it('orders views by the saved order', () => {
    expect(sortViews(['a', 'b', 'c'], ['c', 'a', 'b'])).toEqual(['c', 'a', 'b']);
  });

  it('ignores saved views that are not in the group', () => {
    expect(sortViews(['a', 'b'], ['gone', 'b', 'also-gone', 'a'])).toEqual(['b', 'a']);
  });

  it('appends views missing from the saved order in default order', () => {
    expect(sortViews(['a', 'b', 'c', 'd'], ['c'])).toEqual(['c', 'a', 'b', 'd']);
  });

  it('keeps default order when nothing is saved', () => {
    expect(sortViews(['a', 'b', 'c'], [])).toEqual(['a', 'b', 'c']);
  });
});

describe('moveView', () => {
  it('swaps a view with its neighbour in either direction', () => {
    expect(moveView(['a', 'b', 'c'], 'b', -1)).toEqual(['b', 'a', 'c']);
    expect(moveView(['a', 'b', 'c'], 'b', 1)).toEqual(['a', 'c', 'b']);
  });

  it('is a no-op at the edges', () => {
    expect(moveView(['a', 'b', 'c'], 'a', -1)).toEqual(['a', 'b', 'c']);
    expect(moveView(['a', 'b', 'c'], 'c', 1)).toEqual(['a', 'b', 'c']);
  });

  it('does not mutate its input', () => {
    const siblings = ['a', 'b'];
    moveView(siblings, 'a', 1);
    expect(siblings).toEqual(['a', 'b']);
  });
});

describe('toggleHidden', () => {
  it('hides a view and is idempotent when hiding twice', () => {
    const once = toggleHidden(DEFAULT, 'fees', false);
    const twice = toggleHidden(once, 'fees', false);
    expect(once.hidden).toEqual(['fees']);
    expect(twice.hidden).toEqual(['fees']);
  });

  it('shows a hidden view and is idempotent when showing twice', () => {
    const layout = { order: ['a'], hidden: ['fees'] };
    const once = toggleHidden(layout, 'fees', true);
    const twice = toggleHidden(once, 'fees', true);
    expect(once).toEqual({ order: ['a'], hidden: [] });
    expect(twice).toEqual({ order: ['a'], hidden: [] });
  });

  it('does not mutate the input layout', () => {
    const layout = { order: ['a'], hidden: [] };
    toggleHidden(layout, 'fees', false);
    expect(layout).toEqual({ order: ['a'], hidden: [] });
  });
});
