import { describe, expect, it } from 'vitest';
import { snapshotViews } from './viewReset.js';

function text(value) {
  return {
    value,
    cloneNode: () => text(value),
    toString: () => value,
  };
}

function view(...children) {
  return {
    childNodes: children,
    replaceChildren(...nodes) {
      this.childNodes = nodes;
    },
    get innerHTML() {
      return this.childNodes.map(String).join('');
    },
  };
}

function root(views) {
  return { querySelectorAll: () => views };
}

describe('snapshotViews (#617)', () => {
  it('restores the original markup repeatedly across multiple views', () => {
    const viewsToRestore = [view(text('Original one')), view(text('Original two'))];
    const restoreViews = snapshotViews(root(viewsToRestore), '.admin-view');

    viewsToRestore[0].childNodes = [text('Changed one')];
    viewsToRestore[1].childNodes = [text('Changed two')];
    restoreViews();
    expect(viewsToRestore.map((item) => item.innerHTML)).toEqual(['Original one', 'Original two']);

    viewsToRestore[0].childNodes = [text('Changed again')];
    restoreViews();
    expect(viewsToRestore[0].innerHTML).toBe('Original one');
  });

  it('removes nodes added after the snapshot', () => {
    const target = view(text('Original row'));
    const restoreViews = snapshotViews(root([target]), '.admin-view');
    target.childNodes.push(text('Added later'));

    restoreViews();

    expect(target.childNodes).toHaveLength(1);
    expect(target.innerHTML).toBe('Original row');
  });

  it('restores clones without mutating the saved snapshot', () => {
    const target = view(text('Original'));
    const restoreViews = snapshotViews(root([target]), '.admin-view');

    restoreViews();
    target.childNodes[0].value = 'Mutated restored clone';
    restoreViews();

    expect(target.innerHTML).toBe('Original');
  });

  it('does nothing when the selector matches no views', () => {
    expect(() => snapshotViews(root([]), '.missing-view')()).not.toThrow();
  });
});
