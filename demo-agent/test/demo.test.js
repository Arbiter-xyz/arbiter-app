import assert from 'node:assert/strict';
import { test } from 'node:test';
import { askAndSettle } from '../lib/demo.js';

test('askAndSettle reports the unexpected status and backend reason before payment', async (t) => {
  const body = { error: 'unsupported category', category: 'retired' };
  const request = t.mock.method(globalThis, 'fetch', async () => Response.json(body, { status: 422 }));
  await assert.rejects(
    askAndSettle(null, { question: 'Example?', category: 'retired' }),
    { message: 'expected 402, got 422: ' + JSON.stringify(body) },
  );
  assert.equal(request.mock.callCount(), 1);
});
