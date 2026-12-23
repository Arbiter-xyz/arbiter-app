// Duplicate element id gate (issue #642). Merge concatenations have duplicated
// whole blocks of index.html before (#472), and `getElementById` silently
// returns the first match, so handlers attach to the hidden copy. This script
// fails CI if any id appears more than once within the same page.
//   - Scans app/*.html (top-level pages only).
//   - Strips HTML comments first (keeping newlines so line numbers stay true),
//     so commented-out markup doesn't count.
// Exits 1, listing `file: id (n occurrences, lines a,b)` for each duplicate.
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(import.meta.url), '..', '..');

const lineOf = (text, index) => text.slice(0, index).split('\n').length;

// Map of id -> [line, ...] for one HTML file.
function idsFromHtml(text) {
  const stripped = text.replace(/<!--[\s\S]*?-->/g, (c) => c.replace(/[^\n]/g, ''));
  const ids = new Map();
  for (const m of stripped.matchAll(/\sid\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
    const id = m[1] ?? m[2];
    if (!id) continue;
    const line = lineOf(stripped, m.index);
    ids.set(id, [...(ids.get(id) ?? []), line]);
  }
  return ids;
}

const htmlFiles = readdirSync(root).filter((f) => f.endsWith('.html')).sort();

const problems = [];
for (const file of htmlFiles) {
  const ids = idsFromHtml(readFileSync(join(root, file), 'utf8'));
  for (const [id, lines] of ids) {
    if (lines.length > 1) {
      problems.push(`${file}: ${id} (${lines.length} occurrences, lines ${lines.join(',')})`);
    }
  }
}

if (problems.length) {
  for (const p of problems) console.error(`duplicate id ${p}`);
  console.error(`\n${problems.length} duplicate id(s) found. getElementById returns only the first match.`);
  process.exit(1);
}
console.log(`html ids OK: no duplicate ids in ${htmlFiles.length} page(s).`);
