// DOM-reference gate (issue #643). Run from app/: `node scripts/check-dom-refs.mjs`.
// Fails (exit 1) if app/src/*.js looks up an element id that no app/*.html page defines.
// Such lookups return null at runtime and cause dead features or null dereferences.
//
// What is scanned:
//   - Lookups: getElementById('id') and querySelector('#id') / querySelectorAll('#id')
//     with a plain string literal (template literals with ${...} are dynamic and skipped),
//     in app/src/*.js (not *.test.js).
//   - Definitions: id="..." / id='...' attributes in app/*.html.
//
// Allowlist for ids that JS creates at runtime (not present in any HTML file).
// Put this comment anywhere in an app/src/*.js file:
//   // dom-refs-allow: some-id — reason it is created at runtime
// Allowlisted ids are treated as defined everywhere. Keep the reason specific.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const appRoot = resolve(fileURLToPath(import.meta.url), '..', '..');
const srcDir = join(appRoot, 'src');

const sourceFiles = readdirSync(srcDir)
  .filter((name) => name.endsWith('.js') && !name.endsWith('.test.js'))
  .sort()
  .map((name) => join(srcDir, name));

const htmlFiles = readdirSync(appRoot)
  .filter((name) => name.endsWith('.html'))
  .sort()
  .map((name) => join(appRoot, name));

const lookupPatterns = [
  /getElementById\(\s*(['"])([^'"]+)\1\s*\)/g,
  /querySelector(?:All)?\(\s*(['"])#([A-Za-z][\w-]*)\1\s*\)/g,
];
const definedPattern = /\sid\s*=\s*["']([^"']+)["']/g;
const allowPattern = /dom-refs-allow:\s*([A-Za-z][\w-]*)/g;

const lineOf = (text, index) => text.slice(0, index).split('\n').length;
const rel = (file) => relative(appRoot, file);

const defined = new Set();
for (const file of htmlFiles) {
  for (const match of readFileSync(file, 'utf8').matchAll(definedPattern)) {
    defined.add(match[1]);
  }
}

const allowed = new Set();
const lookups = [];
for (const file of sourceFiles) {
  const text = readFileSync(file, 'utf8');
  for (const match of text.matchAll(allowPattern)) allowed.add(match[1]);
  for (const pattern of lookupPatterns) {
    for (const match of text.matchAll(pattern)) {
      const id = match[2];
      lookups.push({ id, where: `${rel(file)}:${lineOf(text, match.index)}` });
    }
  }
}

const missing = new Map();
for (const { id, where } of lookups) {
  if (defined.has(id) || allowed.has(id)) continue;
  if (!missing.has(id)) missing.set(id, []);
  missing.get(id).push(where);
}

if (missing.size > 0) {
  for (const id of [...missing.keys()].sort()) {
    console.error(`FAIL #${id}  looked up at ${missing.get(id).join(', ')}`);
  }
  console.error(
    `\n${missing.size} id(s) looked up in app/src but not defined in any app/*.html. ` +
      'Add the element to the page, fix the lookup, or allowlist a runtime-created id with ' +
      '"// dom-refs-allow: <id> — <reason>" in the source file.',
  );
  process.exit(1);
}

console.log(
  `ok: ${lookups.length} id lookups in ${sourceFiles.length} source files all resolve ` +
    `(${defined.size} ids in ${htmlFiles.length} HTML pages, ${allowed.size} allowlisted).`,
);
