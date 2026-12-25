import { createCategoryDemand } from '../categoryDemand.js';
import { t } from '../i18n.js';

// Issue #314 / #625: the per-category demand bars now come from the real
// createCategoryDemand() in src/categoryDemand.js. These stories build the
// same label[data-category] markup as index.html and paint it through the
// module's render(), so the stories exercise the production code path.
//
// Scarcity is relative to the busiest category in the map, so each story
// includes a `ceiling` count (not a category label, so it is never painted)
// to pin the tier it wants.
export default { title: 'Shared/DemandBar' };

const CEILING = 10;

function demandPicker(categories) {
  const picker = document.createElement('div');
  picker.innerHTML = categories
    .map(
      (label) => `
  <label data-category="${label}" style="display:block; width: 220px; margin-bottom: 8px;">
    <input type="checkbox" value="${label}" />
    <span>${label}</span>
    <span class="demand-level" hidden></span>
    <span class="category-demand-bar" aria-hidden="true" style="display:block; height: 6px; background: currentColor;"></span>
  </label>`,
    )
    .join('');
  return picker;
}

function storyFor(category, count) {
  const picker = demandPicker([category]);
  const demand = createCategoryDemand({ picker, backendUrl: '', t });
  demand.render({ [category]: count, ceiling: CEILING });
  return picker;
}

// Scarcity = 1 - count / max: 10 of 10 online is low demand, 0 is high.
export const Low = { render: () => storyFor('design', CEILING) };
export const Medium = { render: () => storyFor('writing', 5) };
export const High = { render: () => storyFor('engineering', 0) };
