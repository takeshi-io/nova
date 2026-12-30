import assert from 'node:assert/strict';
import { once } from 'node:events';
import { connect } from 'node:net';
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
  t.after(() => {
    server.close();
    // Without this, a request that never gets an answer would hang the test run.
    server.closeAllConnections();
  });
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

async function assertRefused(res, status, error) {
  assert.equal(res.status, status);
  assert.match((await res.json()).error, error);
}

test('refuses a blank chat message', async (t) => {
  const base = await startApp(t);

  for (const message of ['', '   ', ' \n\t\r\n ']) {
    await assertRefused(await postChat(base, JSON.stringify({ message })), 400, /./);
  }
});

test('refuses a chat message over 4,000 characters', async (t) => {
  const base = await startApp(t);

  const longest = await postChat(base, JSON.stringify({ message: 'a'.repeat(4000) }));
  assert.equal(longest.status, 200);
  // Three bytes per character: the limit counts characters, not bytes.
  const wide = await postChat(base, JSON.stringify({ message: '語'.repeat(4000) }));
  assert.equal(wide.status, 200);

  const tooLong = await postChat(base, JSON.stringify({ message: 'a'.repeat(4001) }));
  await assertRefused(tooLong, 413, /4,000/);
  // Counted before trimming.
  const padded = await postChat(base, JSON.stringify({ message: `a${' '.repeat(4000)}` }));
  await assertRefused(padded, 413, /4,000/);
});

test('refuses a chat request that is not a JSON message', async (t) => {
  const base = await startApp(t);

  for (const body of ['', 'hello', '{"message":', 'null', '[]', '{}', '{"message":5}', '{"message":null}']) {
    await assertRefused(await postChat(base, body), 400, /./);
  }
});

test('refuses a chat request over 64 KB', async (t) => {
  const base = await startApp(t);

  // The message itself is short, so only the size of the whole body can refuse it.
  const body = (size) => {
    const start = '{"message":"Hello","extra":"';
    return `${start}${'a'.repeat(size - start.length - 2)}"}`;
  };
  assert.equal((await postChat(base, body(65_536))).status, 200);
  await assertRefused(await postChat(base, body(65_537)), 413, /4,000/);
  await assertRefused(await postChat(base, body(5_000_000)), 413, /4,000/);
});

test('keeps running when a sender disconnects halfway', async (t) => {
  const base = await startApp(t);

  const socket = connect(new URL(base).port, '127.0.0.1');
  await once(socket, 'connect');
  socket.write('POST /api/chat HTTP/1.1\r\nHost: nova\r\nContent-Length: 100\r\n\r\n{"mess');
  // Give the server time to start reading before the connection drops.
  await new Promise((resolve) => setTimeout(resolve, 50));
  socket.destroy();
  await once(socket, 'close');
  await new Promise((resolve) => setTimeout(resolve, 50));

  const res = await postChat(base, JSON.stringify({ message: 'Hello' }));
  assert.equal(res.status, 200);
});

test('serves the chat page', async (t) => {
  const base = await startApp(t);

  const html = await (await fetch(base)).text();
  assert.match(html, /<h1>Nova<\/h1>/);
  assert.match(html, /<ul id="messages"[^>]*><\/ul>/);
  assert.match(html, /<label for="message">[^<]+<\/label>/);
  assert.match(html, /<textarea id="message"[^>]*><\/textarea>/);
  assert.match(html, /<button id="send"[^>]*>Send<\/button>/);
});
