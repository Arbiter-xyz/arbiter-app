import { describe, expect, it, vi } from 'vitest';
import { fetchAllPages } from './adminPages.js';

function backend(total) {
  const all = Array.from({ length: total }, (_, i) => ({ workerId: `W${i}` }));
  return vi.fn(async (path) => {
    const q = new URLSearchParams(path.split('?')[1]);
    const limit = Number(q.get('limit'));
    const offset = Number(q.get('offset'));
    return { workers: all.slice(offset, offset + limit) };
  });
}

describe('fetchAllPages (#676)', () => {
  it('returns all 120 workers in one request', async () => {
    const fetchJson = backend(120);
    const { items, truncated } = await fetchAllPages(fetchJson, '/admin/workers', 'workers');
    expect(items).toHaveLength(120);
    expect(truncated).toBe(false);
    expect(fetchJson).toHaveBeenCalledTimes(1);
  });

  it('pages through more than one page', async () => {
    const fetchJson = backend(450);
    const { items } = await fetchAllPages(fetchJson, '/admin/workers', 'workers');
    expect(items).toHaveLength(450);
    expect(fetchJson).toHaveBeenCalledTimes(3);
  });

  it('reports truncation at the page cap', async () => {
    const fetchJson = backend(1000);
    const { items, truncated } = await fetchAllPages(fetchJson, '/admin/workers', 'workers', { pageSize: 100, maxPages: 2 });
    expect(items).toHaveLength(200);
    expect(truncated).toBe(true);
  });
});
