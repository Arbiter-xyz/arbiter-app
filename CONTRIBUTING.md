# Contributing to arbiter-app

This guide takes you from a fresh clone to an open pull request. For the
product overview and the full list of entry points, see the
[README](README.md).

Security problems: **do not** open a public issue. Follow
[SECURITY.md](SECURITY.md) instead.

## 1. Prerequisites

- **Node.js 22** (CI runs on Node 22; other versions may work but aren't
  tested).
- **npm** (ships with Node).
- **Docker** (optional): only needed to run the backend locally with
  `docker compose up`.
- **Playwright browsers** (only for e2e and visual tests; see step 4).

## 2. Clone and install

```sh
git clone https://github.com/Arbiter-xyz/arbiter-app.git
cd arbiter-app/app
npm install
cp .env.example .env
```

Use `npm install`, not `npm ci`. CI uses `npm install` too: the wallet-kit
dependency tree has platform-conditional lockfile entries that `npm ci`
rejects on the Linux runner (see the comment in `.github/workflows/ci.yml`).

## 3. Environment variables

The app reads its configuration from `app/.env` at build and dev time.
Every variable is documented, with defaults, in
[`app/.env.example`](app/.env.example).

- All `VITE_*` values are **public**: Vite inlines them into the browser
  bundle. Never put a secret, private key, bearer token or API key in `.env`
  or in `.env.example`.
- `app/.env` is git-ignored. Keep local overrides there, not in tracked files.
- The defaults point at a backend on `http://localhost:4000` and the Stellar
  testnet, so a fresh `.env` works with a local backend.

## 4. Run a local backend (optional)

The app talks to [arbiter-backend](https://github.com/Arbiter-xyz/arbiter-backend),
which lives in its own repository. Two ways to run it locally:

- **Full stack with Docker Compose** from the repo root:
  `docker compose up --build`. This starts the backend on port 4000 plus
  worker simulators. Compose expects the backend checkout at
  `../arbiter-backend` (override with `BACKEND_CONTEXT`).
- **Backend on its own**: run arbiter-backend on port 4000, or change
  `VITE_BACKEND_URL` in `app/.env` to wherever it is listening.

The landing page has its own local config; see `landing/config.example.js`.

## 5. Day-to-day commands

Run these from `app/`:

| Task | Command |
| --- | --- |
| Dev server (worker console, dashboard, etc.) | `npm run dev` |
| Production build | `npm run build` |
| Preview the built app | `npm run preview` |
| Lint (ESLint, `no-undef` gate) | `npm run lint` |
| Unit tests (Vitest) | `npm test` |
| End-to-end tests (Playwright) | `npm run e2e` |
| Visual regression (Playwright screenshots) | `npm run visual` |

The e2e and visual suites need the Chromium browser once:

```sh
npx playwright install chromium
```

E2E tests stub every backend call, so they run without a backend or testnet
access.

## 6. Checks CI enforces

CI (`.github/workflows/ci.yml`) runs these on every pull request to `main`.
Run them locally before you push so the PR doesn't fail on a check you could
have run yourself:

1. `npm run lint`
2. `npm run build`
3. `node scripts/check-bundle-budget.mjs`: fails if any built chunk exceeds
   the size budget.
4. `npm test`
5. `npm audit --omit=dev --audit-level=high`
6. The accessibility (axe-core) job, the e2e job and the visual regression
   job also run in CI. Run `npm run e2e` and `npm run visual` locally when
   your change touches pages or UI.

The `demo-agent/` package has its own checks: `cd demo-agent && npm ci && npm run check`.

Note: `npm run check` only syntax-checks `app/src/main.js`. It is not a
project-wide syntax check; lint and build cover the rest.

## 7. Branches and commits

- Branch from `main`. Use a short, descriptive branch name that includes the
  issue number, for example `fix/655-robots-txt`.
- Keep commits focused. Write the subject in the imperative mood and
  reference the issue, following the existing history, for example:
  - `Fix #655: Add app/public/robots.txt so admin pages aren't indexed`
  - `fix(app): request timeout on session calls (#553)`

## 8. Opening a pull request

1. Link the issue in the PR description with `Closes #NNN` (or `Refs #NNN`
   if it doesn't close the issue).
2. Describe what changed and why, and how you verified it. List the commands
   you ran.
3. Include screenshots for visible UI changes.
4. Make sure the CI checks in section 6 pass. Rebase onto `main` if the PR
   shows conflicts.
5. Keep each PR to one concern. Split unrelated changes into separate PRs.

## Reporting security issues

See [SECURITY.md](SECURITY.md). Report privately through GitHub Security
Advisories or by email. Never include real secrets in an issue, PR, or
`.env.example`.
