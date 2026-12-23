# Testing the app

This guide covers the four test layers in `app/`. All commands are run from
the `app/` directory after `npm install` (CI uses `npm install` and Node 22).

| Layer  | Tool                     | Config                        | Runs                                  | Use it for                                     |
| ------ | ------------------------ | ----------------------------- | ------------------------------------- | ---------------------------------------------- |
| Unit   | Vitest                   | `vitest.config.js`            | `src/**/*.test.js`                    | Pure logic and small DOM helpers               |
| E2E    | Playwright               | `playwright.config.js`        | `e2e/*.spec.js`                       | User flows across pages, with backend stubbed  |
| Visual | Playwright screenshots   | `playwright.visual.config.js` | `visual/**/*.visual.spec.js`          | Pixel regressions on each page                 |
| a11y   | axe-core via Playwright  | `scripts/a11y-check.mjs`      | Every built page, in `en` and `ar`    | WCAG 2.1 A/AA violations                       |

## Commands

```sh
# Unit tests (one run)
npm test

# Unit tests in watch mode, or a single file
npx vitest
npx vitest run src/storage.test.js

# E2E tests (builds the app and starts `vite preview` on port 4173)
npm run e2e
npm run e2e:headed                             # same, with a visible browser
npx playwright test e2e/checkout-flows.spec.js  # a single spec
npm run e2e:report                             # open the last HTML report

# Visual regression tests
npm run visual
npm run visual:update                          # regenerate baselines (see below)

# Accessibility scan
npm run a11y                                   # defaults to http://localhost:4173 and :4174
npm run a11y -- <appUrl> <landingUrl>          # explicit URLs
```

The first time on a machine, install the Chromium browser used by Playwright:

```sh
npx playwright install chromium
```

### Running the a11y scan locally

`npm run a11y` does not start servers. Serve the built app and the landing
page first, then run the scan from a second terminal:

```sh
npm run build
npx vite preview --port 4173 --strictPort
npx vite ../landing --port 4174 --strictPort
npm run a11y
```

The scan fails on any new WCAG 2.1 A/AA violation, and on a missing
`.pricing-grid` container on the landing page. Edit the `pages` list in
`scripts/a11y-check.mjs` when you add a new HTML entry point.

## Unit tests (Vitest)

- Files must match `src/**/*.test.js`. Vitest ignores Playwright specs.
- The default environment is `node`. For a test that needs the DOM, add a
  comment at the top of the file:

  ```js
  // @vitest-environment happy-dom
  ```

  See `src/notifications.test.js` and `src/codeBlocks.test.js` for examples.

## E2E tests (Playwright)

- Specs live in `e2e/` and end in `.spec.js`.
- When `E2E_BASE_URL` is set, Playwright skips its web server and runs against
  that URL. Otherwise it builds the app and serves it on port 4173.
- Backend calls are never made for real. Stub them with `page.route`, as the
  existing specs do:
  - `e2e/checkout-flows.spec.js` stubs a backend URL with a regex
    (`/localhost:4000\/billing\/checkout$/`), reads the request body with
    `route.request().postDataJSON()`, and serves a page for a glob
    (`**/__paid.html`).
  - `e2e/admin-session.spec.js` uses the same regex pattern for `localhost:4000/admin/`.
- Do not call a live RPC or testnet from a spec. Specs must pass in CI with no
  network access beyond localhost.

## Visual regression tests (Playwright)

- Specs must end in `.visual.spec.js` to be picked up. The config's
  `testMatch` ignores other names.
- `visual/app.visual.spec.js` captures the worker, dashboard, leaderboard, and
  admin pages in light and dark mode, with fixed sample data and animations
  disabled. Each test runs on the `desktop` (1280×800) and `mobile` (Pixel 7,
  375×812) projects. The visual config also starts the landing page on port 4174.
- `visual/visual.spec.js` is not run by this config, because its name does not
  match `*.visual.spec.js`. Do not add new specs there.
- Baselines are stored in `visual/__screenshots__/{projectName}/` and must be
  committed. If a baseline is missing, the test fails on the first run.

### Updating visual baselines

Regenerate baselines in the same container CI uses, so fonts and rendering
match. The `mcr.microsoft.com/playwright` image tag must match the
`@playwright/test` version in `package.json`:

```sh
docker run --rm -v "$PWD:/work" -w /work \
  mcr.microsoft.com/playwright:v<version>-noble \
  bash -lc "npm ci && npm run visual:update"
```

Review the PNGs under `visual/__screenshots__/` before you commit them. For
more detail, see `app/visual/README.md`.

When a visual test fails, Playwright keeps the actual, expected, and diff
images. Open them with the HTML report in `playwright-report-visual/`.

## Accessibility scan (axe-core)

- `scripts/a11y-check.mjs` runs axe-core with the `wcag2a`, `wcag2aa`,
  `wcag21a`, and `wcag21aa` rule sets. It checks every page in both `en` and
  `ar` locales (`ar` tests RTL layout).
- CI runs `npm run a11y` after serving the built app and the landing page. See
  the `a11y` job in `.github/workflows/ci.yml`.
- For the audit background, see `docs/accessibility/wcag-2.1-aa-audit.md`.

## Where reports go

| Layer  | Output                                                |
| ------ | ----------------------------------------------------- |
| E2E    | `app/playwright-report/` (`npm run e2e:report`)       |
| Visual | `app/playwright-report-visual/` and `test-results/`   |

Both paths are gitignored.
