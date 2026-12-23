// Backend API version check (issue #150, extracted for #628).
//
// arbiter-backend and this app are independently deployed, so a backend API
// change would otherwise only surface as a broken request mid-flow. We read the
// version the backend reports at GET /health and compare it to the version this
// app expects. Comparison is by semver major (and minor for 0.x), so routine
// patch/minor backend bumps stay quiet. Non-semver strings fall back to equality.
//
// DOM-free on purpose so dashboard.js and other entry points can share it.

const SEMVER = /^(\d+)\.(\d+)\.(\d+)$/;

function parseSemver(version) {
  const m = SEMVER.exec(String(version));
  return m ? { major: Number(m[1]), minor: Number(m[2]) } : null;
}

/**
 * Whether a backend reporting `reported` is compatible with an app expecting
 * `expected`. Same major → compatible; for `0.x` the minor must also match,
 * since 0.x minor bumps are treated as breaking. Non-semver input must match exactly.
 */
export function isCompatible(expected, reported) {
  const e = parseSemver(expected);
  const r = parseSemver(reported);
  if (!e || !r) return String(expected) === String(reported);
  if (e.major !== r.major) return false;
  if (e.major === 0) return e.minor === r.minor;
  return true;
}

/**
 * Fetches `${backendUrl}/health` and calls `onMismatch({ expected, reported })`
 * when the reported version is incompatible. Best-effort: never throws, and a
 * backend that is unreachable or predates the version field is silently ignored.
 */
export async function checkBackendVersion({ backendUrl, expected, onMismatch }) {
  try {
    const res = await fetch(`${backendUrl}/health`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const reported = data.apiVersion ?? data.version;
    if (reported == null) return;
    if (!isCompatible(expected, reported)) {
      onMismatch({ expected, reported });
    }
  } catch {
    // Backend unreachable or malformed: don't block or alarm the user here;
    // the existing request paths already surface connectivity problems.
  }
}
