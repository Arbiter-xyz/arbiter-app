// i18n key gate (issue #644). `t()` falls back to the raw key when a
// translation is missing, so every statically-referenced key must exist in
// the English catalog (src/i18n/en.js), or English users see strings like
// `connect.note`. Checks:
//   - HTML in app/*.html: data-i18n, data-i18n-attr ("attr:key" pairs) and
//     data-i18n-doc-title
//   - JS in app/src/*.js: literal t('key') / t("key") calls
// Dynamic keys (template literals, variables) can't be checked statically and
// are skipped. Exits 1 (listing file:line for each miss) if any key is missing.
// The en↔ar parity test (src/i18n/i18n.test.js) covers the rest of the chain.
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import en from '../src/i18n/en.js';

const root = resolve(fileURLToPath(import.meta.url), '..', '..');

const lineOf = (text, index) => text.slice(0, index).split('\n').length;

// [file, line, key] for every static key reference in one file.
function refsFromHtml(file, text) {
  const refs = [];
  const attr = /\s(data-i18n(?:-doc-title)?|data-i18n-attr)="([^"]*)"/g;
  for (const m of text.matchAll(attr)) {
    const line = lineOf(text, m.index);
    if (m[1] === 'data-i18n-attr') {
      for (const pair of m[2].split(',')) {
        const key = pair.split(':')[1]?.trim();
        if (key) refs.push([file, line, key]);
      }
    } else if (m[2].trim()) {
      refs.push([file, line, m[2].trim()]);
    }
  }
  return refs;
}

function refsFromJs(file, text) {
  const refs = [];
  for (const m of text.matchAll(/\bt\(\s*(['"])([^'"\n]+)\1/g)) {
    refs.push([file, lineOf(text, m.index), m[2]]);
  }
  return refs;
}

const htmlFiles = readdirSync(root).filter((f) => f.endsWith('.html'));
const srcDir = join(root, 'src');
// src/i18n.js is the t() implementation: its doc comment shows t('key') as an
// example, so it's excluded.
const jsFiles = readdirSync(srcDir).filter(
  (f) => f.endsWith('.js') && !f.endsWith('.test.js') && f !== 'i18n.js',
);

const refs = [
  ...htmlFiles.flatMap((f) => refsFromHtml(f, readFileSync(join(root, f), 'utf8'))),
  ...jsFiles.flatMap((f) => refsFromJs(join('src', f), readFileSync(join(srcDir, f), 'utf8'))),
];

const missing = refs.filter(([, , key]) => !Object.hasOwn(en, key));
for (const [file, line, key] of missing) {
  console.error(`missing key "${key}" at ${file}:${line}`);
}

if (missing.length) {
  console.error(`\n${missing.length} i18n key reference(s) missing from src/i18n/en.js.`);
  process.exit(1);
}
console.log(`i18n keys OK: ${refs.length} static references all exist in src/i18n/en.js.`);
