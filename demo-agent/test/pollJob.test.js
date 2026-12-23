import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { after, before, test } from 'node:test';
import { pollJob } from '../lib/stellar.js';

// Mock backend: each request to /oracle/:id pops the next scripted response
// for that id (the last one repeats), so tests can script 5xx-then-settled etc.
const scripts = new Map();
const hits = new Map();
let server;
let baseUrl;

before(async () => {
  server = createServer((req, res) => {
    const id = req.url.split('/').pop();
    hits.set(id, (hits.get(id) ?? 0) + 1);
    const queue = scripts.get(id) ?? [{ status: 404, body: { error: 'not found' } }];
    const step = queue.length > 1 ? queue.shift() : queue[0];
    res.writeHead(step.status, { 'content-type': step.contentType ?? 'application/json' });
    res.end(step.raw ?? JSON.stringify(step.body));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

test('404 for an unknown job fails fast with a clear message', async () => {
  scripts.set('missing', [{ status: 404, body: { error: 'nope' } }]);
  hits.delete('missing');
  const start = Date.now();

  await assert.rejects(
    pollJob(baseUrl, 'missing', { intervalMs: 1000, timeoutMs: 10_000 }),
    /job missing not found/,
  );
  assert.equal(hits.get('missing'), 1);
  assert.ok(Date.now() - start < 1000, 'should not wait for the poll interval or timeout');
});

test('5xx responses are retried until the job settles', async () => {
  scripts.set('flaky', [
    { status: 503, body: { error: 'unavailable' } },
    { status: 500, raw: '<html>boom</html>', contentType: 'text/html' },
    { status: 200, body: { status: 'settled', outcome: 'resolved' } },
  ]);
  hits.delete('flaky');

  const job = await pollJob(baseUrl, 'flaky', { intervalMs: 10, timeoutMs: 5_000 });
  assert.equal(job.outcome, 'resolved');
  assert.equal(hits.get('flaky'), 3);
});

test('non-JSON 200 body fails with an HTTP-status error instead of a SyntaxError', async () => {
  scripts.set('garbled', [{ status: 200, raw: 'not json', contentType: 'text/plain' }]);

  await assert.rejects(
    pollJob(baseUrl, 'garbled', { intervalMs: 10, timeoutMs: 5_000 }),
    /job garbled status request failed: HTTP 200/,
  );
});

test('onTick is called for each non-settled poll and polling continues', async () => {
  scripts.set('pending', [
    { status: 200, body: { status: 'pending', totalAnswers: 1 } },
    { status: 200, body: { status: 'settled', outcome: 'refunded' } },
  ]);
  const ticks = [];

  const job = await pollJob(baseUrl, 'pending', {
    intervalMs: 10,
    timeoutMs: 5_000,
    onTick: (j) => ticks.push(j.status),
  });
  assert.equal(job.outcome, 'refunded');
  assert.deepEqual(ticks, ['pending']);
});
