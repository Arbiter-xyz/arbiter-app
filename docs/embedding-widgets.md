# Embedding the Arbiter widgets

Two dependency-free scripts ship from `landing/` and can be dropped into any
host page:

| Script | What it shows | Backend calls |
| --- | --- | --- |
| `widget.js` | A sandbox "Ask Arbiter" question box | `POST /oracle/sandbox`, then `GET /oracle/:jobId` |
| `status-widget.js` | A small "Arbiter: operational" status badge | `GET /stats` |

Both scripts default to the production backend:

```
https://arbiter-backend-production-4e43.up.railway.app
```

Override it per embed with `data-api-base` (ask widget) or `data-api` (status
badge). Changing the hardcoded default is out of scope for this doc.

Both widgets are sandbox-only: no payment, no chain, no signup.

---

## 1. Ask widget (`widget.js`)

### Snippet

```html
<div data-arbiter-widget></div>
<script src="https://<host>/widget.js" data-api-base="https://your-backend"></script>
```

Every element with `data-arbiter-widget` gets its own ask box, so a page can
host several. Place the `<script>` tag anywhere; the widget runs on
`DOMContentLoaded` if the document is still loading, otherwise immediately.

For containers added to the page after load, call the exported helper:

```js
window.ArbiterWidget.mount(containerElement);
```

A container is mounted once; a second `mount` on the same element is a no-op.

### Attributes and defaults

| Attribute | Where | Default | Notes |
| --- | --- | --- | --- |
| `data-arbiter-widget` | container element | — | Marks the mount point. Required. |
| `data-api-base` | container **or** `<script>` | production Railway URL | Resolution order: container, then script tag, then the default. A trailing `/` is stripped. |

### Backend contract

1. On submit, the question is trimmed and sent as
   `POST {apiBase}/oracle/sandbox` with body `{"question": "..."}`. Empty
   questions are not sent. The input is capped at 500 characters.
2. The response must be OK and contain `jobId`.
3. The widget polls `GET {apiBase}/oracle/{jobId}` every 300 ms, up to 30
   times (about 9 seconds plus request time), until `status === "settled"`.
4. A settled job with `outcome === "resolved"` shows `answer`. Any other
   settled outcome shows as refunded, with `reason` or the text
   "No consensus reached."

### What the user sees

| State | Label | Meaning |
| --- | --- | --- |
| loading | Asking… | Request in flight; the submit button is disabled. |
| resolved | Resolved | Job settled with an answer. |
| refunded | Refunded | Job settled without consensus. |
| error | Still working | 30 polls passed without a settled job. The job may still settle; the user can ask again. |
| error | Couldn't reach Arbiter | Non-OK HTTP status or a network error. The message shows the status code or error text. |

All backend text is written with `textContent`, never `innerHTML`.

### Styling hooks

On first mount the widget injects one `<style id="arbiter-widget-css">` into
`<head>`. All rules are scoped under `.arbiter-w`, and the widget does not use
Shadow DOM, so host CSS can override it with equal or higher specificity.

- `.arbiter-w`: outer card (border, radius, max width 420px, white background).
- `.arbiter-w input`, `.arbiter-w button`: the question field and Ask button.
- `.arbiter-w .aw-note`: the "sandbox: no payment…" line.
- `.arbiter-w .aw-result`: result area. Its state class is `is-loading`,
  `is-resolved`, `is-refunded` or `is-error`.
- `.arbiter-w .aw-status`, `.aw-answer`: the status label and the answer text.

### Content Security Policy

For a host page that sets a CSP:

- `script-src` must allow the origin serving `widget.js`.
- `connect-src` must allow the backend origin (`data-api-base`, or the
  default Railway host). Both `fetch` calls go there.
- `style-src` must allow the injected `<style>` element. Either include
  `'unsafe-inline'` or supply a nonce. Without this, the widget loads but
  renders unstyled.

The backend must also send CORS headers that allow the host page's origin;
that is configured in `arbiter-backend`, not in this repo.

### Failure behaviour

- If the backend is unreachable or returns a non-OK status, the result area
  shows "Couldn't reach Arbiter" and the Ask button re-enables.
- If the job never settles within the poll budget, the result area shows
  "Still working".
- If there are no `[data-arbiter-widget]` containers, the script does nothing.

---

## 2. Status badge (`status-widget.js`)

### Snippet

```html
<div id="arbiter-status"></div>
<script src="https://<host>/status-widget.js" data-target="arbiter-status"
        data-api="https://arbiter-backend-production-4e43.up.railway.app"></script>
```

The script looks up the mount element once, when it loads. If the element is
missing, the script does nothing.

### Attributes and defaults

| Attribute | Default | Notes |
| --- | --- | --- |
| `data-target` | `arbiter-status` | `id` of the element the badge renders into. |
| `data-api` | production Railway URL | Backend base URL. |
| `data-interval` | `60000` | Poll interval in milliseconds. Use a positive number. A non-numeric or zero value makes the browser run the timer with no delay, which hammers `/stats`. |

### Backend contract

- Polls `GET {api}/stats` with `cache: "no-store"` on load and then every
  `data-interval` ms.
- Reads `onlineWorkers` from the JSON response. It must be a number, or the
  check counts as a failure.
- Only reachability and the online worker count are used. Resolved and
  refunded business numbers are deliberately not shown.

### What the badge shows

| Condition | Label | Dot colour |
| --- | --- | --- |
| Before the first response | Arbiter: checking… | grey |
| `/stats` OK and `onlineWorkers > 0` | Arbiter: operational | green |
| `/stats` OK and `onlineWorkers === 0` | Arbiter: no workers online | amber |
| Non-OK status, network error, or bad payload | Arbiter: status unavailable | grey |

"Operational" means only that `/stats` responded with at least one online
worker. The badge never reports operational when the backend is unreachable.

The mount element gets `role="status"` and `aria-live="polite"`. Each update
replaces the element's contents, so don't put other content inside it.

### Styling hooks

The badge has no class names. It is a `<span>` with inline styles set through
the DOM `style` property, and the colours are fixed in the script. To restyle
it, target the mount element's descendants from the host stylesheet and use
`!important`. Alternatively, put the badge in a wrapper and style that.

### Content Security Policy

- `script-src` must allow the origin serving `status-widget.js`.
- `connect-src` must allow the `data-api` origin.
- No `style-src` change is needed. The badge sets its styles through the DOM
  `style` property, not a `<style>` element or a `style` attribute in markup.

The same CORS requirement applies: the backend must allow the host origin to
read `/stats`.

### Failure behaviour

- Unreachable backend, non-OK response, or a payload without a numeric
  `onlineWorkers` shows "status unavailable". It never shows a fake
  "operational".
- Polling continues on the interval after a failure, so the badge recovers
  on its own.
- The timer has no stop or cleanup API. Polling runs until the page unloads;
  removing the element or the `<script>` tag does not stop it.
