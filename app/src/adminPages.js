// #676: the backend pages /admin/workers and /admin/payers (default
// limit 50). Read every page instead of only the first one.
//
// fetchJson(path) -> parsed JSON; `key` is the array field ("workers",
// "payers"). Stops at the first short page, or after maxPages (then
// `truncated` is true so the UI can say so). Makes ceil(N / pageSize)
// requests, plus one if N is an exact multiple of pageSize.
export async function fetchAllPages(fetchJson, path, key, { pageSize = 200, maxPages = 50 } = {}) {
  const items = [];
  const sep = path.includes('?') ? '&' : '?';
  for (let page = 0; page < maxPages; page++) {
    const body = await fetchJson(`${path}${sep}limit=${pageSize}&offset=${page * pageSize}`);
    const batch = Array.isArray(body?.[key]) ? body[key] : [];
    items.push(...batch);
    if (batch.length < pageSize) return { items, truncated: false };
  }
  return { items, truncated: true };
}
