import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { createApp } from './app.js';

test('serves the Nova page and the health check', async (t) => {
  // Port 0 lets the OS pick a free port, so tests never clash.
  const server = createApp().listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;

  const page = await fetch(base);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /<h1>Nova<\/h1>/);

  const health = await fetch(`${base}/health`);
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { status: 'ok' });
});

const fixedReply = "I can't answer questions yet, but your message arrived.";

async function startApp(t) {
  const server = createApp().listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  return `http://127.0.0.1:${server.address().port}`;
}

function postChat(base, body) {
  return fetch(`${base}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
  });
}

test('answers a chat message with the fixed reply', async (t) => {
  const base = await startApp(t);

  const res = await postChat(base, JSON.stringify({ message: 'Hello' }));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'application/json');
  assert.deepEqual(await res.json(), { reply: fixedReply });
});

test('only accepts POST on the chat route', async (t) => {
  const base = await startApp(t);

  for (const method of ['GET', 'PUT', 'DELETE']) {
    const res = await fetch(`${base}/api/chat`, { method });
    assert.equal(res.status, 405);
    assert.equal(res.headers.get('allow'), 'POST');
    assert.equal(typeof (await res.json()).error, 'string');
  }
});
