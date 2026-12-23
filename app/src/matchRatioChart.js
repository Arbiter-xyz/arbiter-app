// Inline-SVG histogram of established workers' match ratios (10 buckets of
// 10%) for the admin Fraud & Trust panel (#630). Colors come only from CSS
// classes backed by the --chart-* custom properties in style.css, so the chart
// follows the light/dark theme.

const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * Counts ratios into 10 buckets: [0, 0.1), [0.1, 0.2), … [0.9, 1.0]. A ratio
 * of exactly 1 falls in the last bucket.
 */
export function bucketRatios(ratios) {
  const buckets = new Array(10).fill(0);
  ratios.forEach((r) => {
    buckets[Math.max(0, Math.min(9, Math.floor(r * 10)))]++;
  });
  return buckets;
}

/**
 * A bucket is flagged when any part of its range lies below `threshold`, so
 * workers at 0.50–0.54 are flagged for a 0.55 threshold. Bucket `i` covers
 * `[i / 10, (i + 1) / 10)`, so the test is `i / 10 < threshold`.
 */
export function isFlaggedBucket(i, threshold) {
  return i / 10 < threshold;
}

function svgEl(tag, attrs) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
}

export function renderMatchRatioChart(container, ratios, threshold = 0.5) {
  const buckets = bucketRatios(ratios);
  const max = Math.max(1, ...buckets);
  const W = 400;
  const H = 140;
  const pad = { top: 10, bottom: 20, left: 24 };
  const plotH = H - pad.top - pad.bottom;
  const bw = (W - pad.left) / 10;

  const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'Worker match-ratio distribution' });
  svg.append(svgEl('line', { class: 'grid', x1: pad.left, x2: W, y1: pad.top + plotH, y2: pad.top + plotH }));
  svg.append(svgEl('line', { class: 'grid', x1: pad.left, x2: W, y1: pad.top, y2: pad.top }));
  const maxLabel = svgEl('text', { x: pad.left - 4, y: pad.top + 4, 'text-anchor': 'end' });
  maxLabel.textContent = max;
  svg.append(maxLabel);

  buckets.forEach((count, i) => {
    const h = (count / max) * plotH;
    const x = pad.left + i * bw + 2;
    const bar = svgEl('rect', {
      class: isFlaggedBucket(i, threshold) ? 'bar flag' : 'bar',
      x,
      y: pad.top + plotH - h,
      width: bw - 4,
      height: h,
    });
    const tip = svgEl('title', {});
    tip.textContent = `${i * 10}–${(i + 1) * 10}%: ${count} worker(s)`;
    bar.append(tip);
    svg.append(bar);
    if (i % 2 === 0) {
      const label = svgEl('text', { x: x + (bw - 4) / 2, y: H - 6, 'text-anchor': 'middle' });
      label.textContent = `${i * 10}%`;
      svg.append(label);
    }
  });
  container.replaceChildren(svg);
}
