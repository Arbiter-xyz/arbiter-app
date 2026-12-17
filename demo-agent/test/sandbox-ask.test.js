import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { after, before, test } from 'node:test';

// Config is read at module load, so set it before importing sandbox-ask.js.
const jobs = new Map();
let server;
let handleAsk;
before(async () => {
  server = createServer((req, res) => {
    if (req.method === 'POST' && req.url === '/oracle/sandbox') {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        const { question } = JSON.parse(body);
        const jobId = `job-${question}`;
        res.writeHead(202, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ questionId: '7', priceUsdc: '0.25', jobId, statusUrl: `/oracle/${jobId}` }));
      });
      return;
    }
    const jobId = req.url.replace('/oracle/', '');
    const job = jobs.get(jobId) ?? { status: 'pending' };
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(job));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  process.env.BACKEND_URL = `http://127.0.0.1:${server.address().port}`;
  process.env.POLL_INTERVAL_MS = '10';
  process.env.POLL_TIMEOUT_MS = '200';
  ({ handleAsk } = await import('../sandbox-ask.js'));
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

test('prints the settled answer after polling the 202 job', async () => {
  jobs.set('job-capital', { status: 'settled', outcome: 'resolved', answer: 'Paris' });
  const reply = await handleAsk('u-resolved', 'capital');
  assert.equal(reply, 'Paris');
});

test('reports a refunded outcome clearly', async () => {
  jobs.set('job-refund', { status: 'settled', outcome: 'refunded', reason: 'no quorum' });
  const reply = await handleAsk('u-refund', 'refund');
  assert.equal(reply, 'Question refunded: no quorum.');
});

test('reports a timeout clearly when the job never settles', async () => {
  const reply = await handleAsk('u-timeout', 'stuck');
  assert.match(reply, /^Sorry, I couldn't get an answer for job job-stuck: /);
  assert.match(reply, /did not settle within 200ms/);
});
