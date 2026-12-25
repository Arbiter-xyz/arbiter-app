// Sandbox-only chat bot front-end for asking Arbiter questions from a
// Slack/Discord workspace.
//
// This mirrors the zero-setup pattern of demo-agent/sandbox-ask.js: it proxies
// /oracle/sandbox calls with NO payer secret and NO wallet connect. There is no
// payment identity to answer here, and no real payment is possible from the bot
// until a custody model is explicitly chosen and documented (see issue #90).
//
// Usage:
//   node sandbox-ask.js "What is the capital of France?"
//   node sandbox-ask.js --user U123 "What is the capital of France?"
//
// The --user flag stands in for the Slack/Discord user id so that rate limiting
// is applied per chat user, not per bot process.

import { pathToFileURL } from "node:url";
import { pollJob } from "./lib/stellar.js";

const BACKEND_URL = process.env.BACKEND_URL || "http://localhost:4000";

// /oracle/sandbox answers 202 with a jobId; the answer arrives once the job
// settles, so we poll for it (same defaults as ask.js).
const POLL_INTERVAL_MS = Number(process.env.POLL_INTERVAL_MS || 2000);
const POLL_TIMEOUT_MS = Number(process.env.POLL_TIMEOUT_MS || 120_000);

// Per-user rate limiting. Keyed by chat user id so one user cannot exhaust a
// shared sandbox quota for everyone else in the workspace.
const RATE_LIMIT_WINDOW_MS = Number(process.env.RATE_LIMIT_WINDOW_MS || 60_000);
const RATE_LIMIT_MAX = Number(process.env.RATE_LIMIT_MAX || 5);
const userHits = new Map();

function checkRateLimit(userId) {
  const now = Date.now();
  const hits = (userHits.get(userId) || []).filter(
    (t) => now - t < RATE_LIMIT_WINDOW_MS
  );
  if (hits.length >= RATE_LIMIT_MAX) {
    const retryMs = RATE_LIMIT_WINDOW_MS - (now - hits[0]);
    return { allowed: false, retryMs };
  }
  hits.push(now);
  userHits.set(userId, hits);
  return { allowed: true };
}

async function askSandbox(question) {
  const res = await fetch(`${BACKEND_URL}/oracle/sandbox`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ question }),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`sandbox request failed (${res.status}): ${text}`);
  }
  return res.json();
}

// Formats the real /oracle/sandbox result for posting back in-channel.
function formatReply(result) {
  const answer =
    result && (result.answer ?? result.result ?? result.response ?? result);
  return typeof answer === "string" ? answer : JSON.stringify(answer);
}

// Formats a settled job (from pollJob) for posting back in-channel.
function formatJob(job) {
  if (job.outcome === "resolved") return String(job.answer);
  if (job.outcome === "refunded") {
    return `Question refunded: ${job.reason ?? "no answer was reached"}.`;
  }
  return `The oracle could not settle this question on-chain (${job.outcome ?? "unknown"}): ${job.reason ?? "no reason given"}.`;
}

// Waits for the sandbox job to settle and returns the reply text. A timeout
// or polling failure is reported as a message, not thrown.
async function awaitJobReply(jobId) {
  try {
    const job = await pollJob(BACKEND_URL, jobId, {
      intervalMs: POLL_INTERVAL_MS,
      timeoutMs: POLL_TIMEOUT_MS,
    });
    return formatJob(job);
  } catch (err) {
    return `Sorry, I couldn't get an answer for job ${jobId}: ${err.message}`;
  }
}

async function handleAsk(userId, question) {
  const limit = checkRateLimit(userId);
  if (!limit.allowed) {
    const secs = Math.ceil(limit.retryMs / 1000);
    return `Rate limit reached. Try again in ${secs}s.`;
  }
  try {
    const result = await askSandbox(question);
    if (result && result.jobId) return awaitJobReply(result.jobId);
    return formatReply(result);
  } catch (err) {
    return `Sorry, I couldn't reach the oracle: ${err.message}`;
  }
}

async function main() {
  const args = process.argv.slice(2);
  let userId = "anonymous";
  const rest = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--user" && args[i + 1]) {
      userId = args[++i];
    } else {
      rest.push(args[i]);
    }
  }
  const question = rest.join(" ").trim();
  if (!question) {
    console.error('Usage: node sandbox-ask.js [--user USER_ID] "<question>"');
    process.exit(1);
  }
  const reply = await handleAsk(userId, question);
  console.log(reply);
}

// ESM entrypoint check: `require.main === module` is undefined under
// "type":"module", so compare the invoked script path against this module.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

export { handleAsk, checkRateLimit, askSandbox, formatReply };
