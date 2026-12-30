import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { copyFileSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { createApp } from './app.js';
import { piece, startFakeOllama } from './fake-ollama.js';
import { openStore } from './store.js';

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

const fakeReply = 'This answer is made up.';

async function* fakeAnswer() {
  yield { text: 'This answer ' };
  yield { text: 'is made up.' };
  yield { end: 'done' };
}

async function startApp(t, store, answer = fakeAnswer, stopping) {
  const server = createApp(store, answer, stopping).listen(0, '127.0.0.1');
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

const linesOf = async (res) => (await res.text()).trim().split('\n').map((line) => JSON.parse(line));

test('answers a chat message piece by piece, then says what was saved', async (t) => {
  const base = await startApp(t);

  const res = await postChat(base, JSON.stringify({ message: 'Hello' }));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'application/x-ndjson');
  assert.deepEqual(await linesOf(res), [
    { text: 'This answer ' },
    { text: 'is made up.' },
    { reply: fakeReply, chat: { id: 1, title: 'Hello' }, end: 'done' },
  ]);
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

function send(base, method, path, data) {
  return fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: data === undefined ? undefined : JSON.stringify(data),
  });
}

async function say(base, message, chatId) {
  return (await linesOf(await send(base, 'POST', '/api/chat', { message, chatId }))).at(-1).chat;
}

const listChats = async (base) => (await (await fetch(`${base}/api/chats`)).json()).chats;

test('saves chats, lists them newest first and opens one', async (t) => {
  const base = await startApp(t);
  assert.deepEqual(await listChats(base), []);

  const first = await say(base, 'First');
  const second = await say(base, 'Second', null);
  assert.deepEqual(await listChats(base), [second, first]);

  assert.deepEqual(await say(base, 'More', first.id), first);
  assert.deepEqual(await listChats(base), [first, second]);

  const res = await fetch(`${base}/api/chats/${first.id}`);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), {
    ...first,
    messages: [
      { sender: 'you', text: 'First' },
      { sender: 'nova', text: fakeReply },
      { sender: 'you', text: 'More' },
      { sender: 'nova', text: fakeReply },
    ],
  });
});

test('renames a chat', async (t) => {
  const base = await startApp(t);
  const { id } = await say(base, 'Hello');

  const res = await send(base, 'PATCH', `/api/chats/${id}`, { title: '  Plans  ' });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { id, title: 'Plans' });
  assert.deepEqual(await listChats(base), [{ id, title: 'Plans' }]);
});

test('refuses a bad chat name and keeps the old one', async (t) => {
  const base = await startApp(t);
  const { id } = await say(base, 'Hello');
  const rename = (data) => send(base, 'PATCH', `/api/chats/${id}`, data);

  for (const data of [{ title: '' }, { title: ' \n ' }, { title: 5 }, { title: null }, {}, [], null, undefined]) {
    await assertRefused(await rename(data), 400, /./);
  }
  await assertRefused(await rename({ title: 'a'.repeat(101) }), 413, /100/);
  await assertRefused(await rename({ title: 'a'.repeat(70_000) }), 413, /100/);
  assert.deepEqual(await listChats(base), [{ id, title: 'Hello' }]);

  // Counted after trimming, and an emoji counts as one.
  assert.equal((await rename({ title: ` ${'a'.repeat(100)} ` })).status, 200);
  assert.equal((await rename({ title: '😀'.repeat(100) })).status, 200);
});

test('deletes a chat', async (t) => {
  const base = await startApp(t);
  const kept = await say(base, 'Kept');
  const { id } = await say(base, 'Gone');

  const res = await send(base, 'DELETE', `/api/chats/${id}`);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { id });
  assert.deepEqual(await listChats(base), [kept]);
});

test('says so when a chat does not exist', async (t) => {
  const base = await startApp(t);
  const missing = /no longer exists/;

  for (const id of ['5', '0', '-1', '1.5', 'abc', '', '9'.repeat(400), '1/2']) {
    await assertRefused(await fetch(`${base}/api/chats/${id}`), 404, missing);
  }
  await assertRefused(await send(base, 'PATCH', '/api/chats/5', { title: 'Plans' }), 404, missing);
  await assertRefused(await send(base, 'DELETE', '/api/chats/5'), 404, missing);
  await assertRefused(await send(base, 'POST', '/api/chat', { message: 'Hello', chatId: 5 }), 404, missing);
  assert.deepEqual(await listChats(base), []);
});

test('refuses a chat id that is not a positive whole number', async (t) => {
  const base = await startApp(t);

  for (const chatId of [0, -1, 1.5, '1', '', true, [], {}]) {
    const res = await send(base, 'POST', '/api/chat', { message: 'Hello', chatId });
    await assertRefused(res, 400, /./);
  }
  assert.deepEqual(await listChats(base), []);
});

test('names the allowed methods on the saved chat routes', async (t) => {
  const base = await startApp(t);

  for (const [path, method, allow] of [
    ['/api/chats', 'POST', 'GET'],
    ['/api/chats', 'DELETE', 'GET'],
    ['/api/chats/1', 'POST', 'GET, PATCH, DELETE'],
    ['/api/chats/1', 'PUT', 'GET, PATCH, DELETE'],
  ]) {
    const res = await fetch(base + path, { method });
    assert.equal(res.headers.get('allow'), allow);
    await assertRefused(res, 405, /./);
  }
});

test('answers with an error when the database fails, and keeps running', async (t) => {
  const logged = t.mock.method(console, 'error', () => {});
  const store = openStore(':memory:');
  const base = await startApp(t, store);
  store.close();

  await assertRefused(await fetch(`${base}/api/chats`), 500, /./);
  await assertRefused(await fetch(`${base}/api/chats/1`), 500, /./);
  // A new chat is saved after its answer, so this error comes last.
  const lines = await linesOf(await send(base, 'POST', '/api/chat', { message: 'Hello' }));
  assert.deepEqual(lines.at(-1), { error: "Nova couldn't read or save your chats. Try again." });
  assert.equal(logged.mock.callCount(), 3);
  assert.equal((await fetch(`${base}/health`)).status, 200);
});

// fetch doesn't let a test choose the Host header.
async function statusFor(base, path, headers, method = 'GET') {
  const req = request(base + path, { method, headers });
  req.end();
  const [res] = await once(req, 'response');
  res.resume();
  return res.statusCode;
}

test('refuses requests that come from other websites', async (t) => {
  const base = await startApp(t);
  const { host } = new URL(base);

  for (const headers of [
    { Host: 'evil.example' },
    { Host: `evil.example:${new URL(base).port}` },
    { Host: 'localhost.evil.example' },
    { Host: 'evil.example', Origin: 'http://evil.example' },
    { Host: host, Origin: 'http://evil.example' },
    { Host: host, Origin: 'http://127.0.0.1:1' },
    { Host: host, Origin: 'null' },
  ]) {
    assert.equal(await statusFor(base, '/api/chats', headers), 403);
    assert.equal(await statusFor(base, '/api/chats/1', headers, 'DELETE'), 403);
    assert.equal(await statusFor(base, '/api/chat', headers, 'POST'), 403);
  }
  for (const headers of [
    { Host: host },
    { Host: host, Origin: base },
    { Host: 'localhost' },
    { Host: 'localhost:47820', Origin: 'http://localhost:47820' },
    { Host: '[::1]:47820' },
  ]) {
    assert.equal(await statusFor(base, '/api/chats', headers), 200);
  }
  // The container's health check may use any name.
  assert.equal(await statusFor(base, '/health', { Host: 'evil.example' }), 200);
});

// An answer that the test writes itself. It stops like the real one.
function controlledAnswer() {
  const asked = [];
  async function* answer(messages, signal) {
    const parts = [];
    let wake = () => {};
    const add = (part) => { parts.push(part); wake(); };
    signal.addEventListener('abort', () => wake());
    asked.push({ messages, signal, write: (text) => add({ text }), end: (how = 'done') => add({ end: how }), fail: add });
    for (;;) {
      if (signal.aborted) throw signal.reason;
      if (parts.length === 0) await new Promise((resolve) => { wake = resolve; });
      else {
        const part = parts.shift();
        if (part instanceof Error) throw part;
        yield part;
        if (part.end) return;
      }
    }
  }
  return { answer, asked };
}

async function until(condition) {
  for (let i = 0; i < 400; i += 1) {
    if (await condition()) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  assert.fail(`waited too long for ${condition}`);
}

const pause = (time) => new Promise((resolve) => setTimeout(resolve, time));

test('waits for a slow reply', async (t) => {
  const { answer, asked } = controlledAnswer();
  const base = await startApp(t, undefined, answer);

  let answered = false;
  const sending = postChat(base, JSON.stringify({ message: 'Hello' })).then((res) => {
    answered = true;
    return res;
  });
  await until(() => asked.length === 1);
  await pause(300);
  assert.equal(answered, false);
  assert.deepEqual(await listChats(base), []);

  asked[0].write('Slow, ');
  const res = await sending;
  await pause(300);
  asked[0].write('but complete.');
  asked[0].end();
  assert.deepEqual((await linesOf(res)).at(-1), {
    reply: 'Slow, but complete.', chat: { id: 1, title: 'Hello' }, end: 'done',
  });
});

test('sends each piece on before the answer ends', async (t) => {
  const { answer, asked } = controlledAnswer();
  const base = await startApp(t, undefined, answer);

  const sending = postChat(base, JSON.stringify({ message: 'Hello' }));
  await until(() => asked.length === 1);
  asked[0].write('One ');
  const reader = (await sending).body.pipeThrough(new TextDecoderStream()).getReader();
  assert.equal((await reader.read()).value, '{"text":"One "}\n');
  asked[0].write('two');
  assert.equal((await reader.read()).value, '{"text":"two"}\n');
  asked[0].end('length');
  assert.deepEqual(JSON.parse((await reader.read()).value), {
    reply: 'One two', chat: { id: 1, title: 'Hello' }, end: 'length',
  });
  assert.equal((await reader.read()).done, true);
});

test('gives the model the saved messages and the new one', async (t) => {
  const seen = [];
  const base = await startApp(t, undefined, (messages) => {
    seen.push(messages);
    return fakeAnswer();
  });
  await say(base, 'Other chat');
  const { id } = await say(base, 'First');
  await say(base, 'More', id);
  assert.deepEqual(seen.map((messages) => messages.map(({ sender, text }) => [sender, text])), [
    [['you', 'Other chat']],
    [['you', 'First']],
    [['you', 'First'], ['nova', fakeReply], ['you', 'More']],
  ]);
});

const problem = (status, message, reason) => Object.assign(new Error(message), { status, reason });

test('passes on why there is no answer, and saves nothing', async (t) => {
  const logged = t.mock.method(console, 'error', () => {});
  const { answer, asked } = controlledAnswer();
  const base = await startApp(t, undefined, answer);

  let sending = postChat(base, JSON.stringify({ message: 'Hello' }));
  await until(() => asked.length === 1);
  asked[0].fail(problem(503, 'Ollama is off.'));
  await assertRefused(await sending, 503, /^Ollama is off\.$/);
  assert.equal(logged.mock.callCount(), 0);

  // After the first text the status is already sent.
  sending = postChat(base, JSON.stringify({ message: 'Hello' }));
  await until(() => asked.length === 2);
  asked[1].write('Half');
  asked[1].fail(problem(502, 'It broke.', 'out of memory'));
  assert.deepEqual(await linesOf(await sending), [{ text: 'Half' }, { error: 'It broke.' }]);
  assert.match(String(logged.mock.calls[0].arguments), /out of memory/);
  assert.deepEqual(await listChats(base), []);
});

test('stops an answer and keeps what was written', async (t) => {
  const { answer, asked } = controlledAnswer();
  const base = await startApp(t, undefined, answer);
  const stop = async (answerId) => (await send(base, 'POST', '/api/chat/stop', { answerId })).json();

  let sending = send(base, 'POST', '/api/chat', { message: 'Hello', answerId: 'a' });
  await until(() => asked.length === 1);
  assert.deepEqual(await stop('b'), { stopped: false });
  asked[0].write('Once upon');
  const res = await sending;
  assert.deepEqual(await stop('a'), { stopped: true });
  const chat = { id: 1, title: 'Hello' };
  assert.deepEqual(await linesOf(res), [{ text: 'Once upon' }, { reply: 'Once upon', chat, end: 'stopped' }]);
  assert.equal(asked[0].signal.aborted, true);
  // It has ended, so there is nothing left to stop, and its id can be used again.
  assert.deepEqual(await stop('a'), { stopped: false });

  // Before the first text there is nothing to save.
  sending = send(base, 'POST', '/api/chat', { message: 'More', chatId: 1, answerId: 'a' });
  await until(() => asked.length === 2);
  await stop('a');
  const early = await sending;
  assert.equal(early.status, 200);
  assert.deepEqual(await early.json(), { stopped: true });
  assert.deepEqual((await (await fetch(`${base}/api/chats/1`)).json()).messages, [
    { sender: 'you', text: 'Hello' }, { sender: 'nova', text: 'Once upon' },
  ]);
});

test('refuses a bad answer id and other requests to stop', async (t) => {
  const { answer, asked } = controlledAnswer();
  const base = await startApp(t, undefined, answer);

  for (const answerId of ['', 'a'.repeat(101), 5, null, {}, []]) {
    await assertRefused(await send(base, 'POST', '/api/chat', { message: 'Hello', answerId }), 400, /answerId/);
    await assertRefused(await send(base, 'POST', '/api/chat/stop', { answerId }), 400, /answerId/);
  }
  for (const data of [undefined, null, {}, { answerId: 'a', extra: 'a'.repeat(70_000) }]) {
    await assertRefused(await send(base, 'POST', '/api/chat/stop', data), 400, /answerId/);
  }
  const get = await fetch(`${base}/api/chat/stop`);
  assert.equal(get.headers.get('allow'), 'POST');
  await assertRefused(get, 405, /./);
  const { host } = new URL(base);
  assert.equal(await statusFor(base, '/api/chat/stop', { Host: host, Origin: 'http://evil.example' }, 'POST'), 403);
  assert.equal(asked.length, 0);

  // The same id twice at once: Stop wouldn't know which one is meant.
  const sending = send(base, 'POST', '/api/chat', { message: 'Hello', answerId: 'a'.repeat(100) });
  await until(() => asked.length === 1);
  await assertRefused(await send(base, 'POST', '/api/chat', { message: 'Hello', answerId: 'a'.repeat(100) }), 400, /answerId/);
  asked[0].write('Hi');
  asked[0].end();
  assert.equal((await linesOf(await sending)).at(-1).reply, 'Hi');
});

test('a page that goes away stops its answer, and what was written is saved', async (t) => {
  const logged = t.mock.method(console, 'error', () => {});
  const { answer, asked } = controlledAnswer();
  const base = await startApp(t, undefined, answer);

  for (const text of ['', 'Once upon']) {
    const page = new AbortController();
    const sending = fetch(`${base}/api/chat`, {
      method: 'POST', body: JSON.stringify({ message: `Then ${text}` }), signal: page.signal,
    });
    sending.catch(() => {});
    await until(() => asked.length === (text ? 2 : 1));
    if (text) {
      asked.at(-1).write(text);
      await sending;
    }
    page.abort();
    await until(() => asked.at(-1).signal.aborted);
  }
  await until(async () => (await listChats(base)).length > 0);
  assert.deepEqual(await listChats(base), [{ id: 1, title: 'Then Once upon' }]);
  const { messages } = await (await fetch(`${base}/api/chats/1`)).json();
  assert.deepEqual(messages.map(({ text }) => text), ['Then Once upon', 'Once upon']);
  assert.equal(logged.mock.callCount(), 0);
});

test('a chat that is gone gets no answer', async (t) => {
  const { answer, asked } = controlledAnswer();
  const base = await startApp(t, undefined, answer);
  await assertRefused(await send(base, 'POST', '/api/chat', { message: 'Hello', chatId: 5 }), 404, /no longer exists/);
  assert.equal(asked.length, 0);

  // Deleted while its answer is being written.
  let sending = send(base, 'POST', '/api/chat', { message: 'Hello' });
  await until(() => asked.length === 1);
  asked[0].write('Hi');
  asked[0].end();
  await linesOf(await sending);
  sending = send(base, 'POST', '/api/chat', { message: 'More', chatId: 1 });
  await until(() => asked.length === 2);
  asked[1].write('Hi');
  await send(base, 'DELETE', '/api/chats/1');
  asked[1].end();
  assert.deepEqual((await linesOf(await sending)).at(-1), { error: 'That chat no longer exists.' });
  assert.deepEqual(await listChats(base), []);
});

test('stopping Nova ends every running answer', async (t) => {
  const { answer, asked } = controlledAnswer();
  const stopping = new AbortController();
  const base = await startApp(t, undefined, answer, stopping.signal);

  const sending = ['One', 'Two'].map((message) => send(base, 'POST', '/api/chat', { message }));
  await until(() => asked.length === 2);
  for (const { write } of asked) write('Once');
  const answers = await Promise.all(sending);
  stopping.abort();
  for (const res of answers) assert.equal((await linesOf(res)).at(-1).end, 'stopped');
  assert.equal((await listChats(base)).length, 2);
});

// Runs the real server.js in its own process. Without an address for Ollama it gets one where
// nothing listens, never the real one.
function startServer(t, dbPath, { folder = import.meta.dirname, ollama, ...settings } = {}) {
  const server = spawn(process.execPath, [join(folder, 'server.js')], {
    env: {
      ...process.env,
      HOST: '127.0.0.1',
      PORT: '0',
      DB_PATH: dbPath,
      OLLAMA_URL: ollama?.url ?? 'http://127.0.0.1:1',
      OLLAMA_MODEL: '',
      OLLAMA_NUM_CTX: '',
      ...settings,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    // So a server that should have stopped fails its test instead of hanging the run.
    timeout: 15_000,
    killSignal: 'SIGKILL',
  });
  t.after(() => server.kill('SIGKILL'));
  return server;
}

async function addressOf(server) {
  const [line] = await once(server.stdout, 'data');
  return String(line).match(/http:\S+/)[0];
}

async function startOllama(t, respond) {
  const ollama = await startFakeOllama({ respond });
  t.after(() => ollama.close());
  return ollama;
}

function temporaryFolder(t) {
  const folder = mkdtempSync(join(tmpdir(), 'nova-'));
  t.after(() => rmSync(folder, { recursive: true }));
  return folder;
}

test('keeps the chats when the server restarts', async (t) => {
  const dbPath = join(temporaryFolder(t), 'data', 'nova.db');
  const ollama = await startOllama(t);
  const start = async () => {
    const server = startServer(t, dbPath, { ollama });
    return { server, base: await addressOf(server) };
  };

  const before = await start();
  const chat = await say(before.base, 'Hello');
  before.server.kill('SIGTERM');
  assert.deepEqual(await once(before.server, 'exit'), [0, null]);

  const after = await start();
  assert.deepEqual(await listChats(after.base), [chat]);
});

test('uses the default database when DB_PATH is empty', async (t) => {
  // The default is next to server.js, so a copy keeps this test away from the real database.
  const folder = temporaryFolder(t);
  for (const file of ['package.json', 'app.js', 'ollama.js', 'server.js', 'store.js']) {
    copyFileSync(join(import.meta.dirname, file), join(folder, file));
  }
  const ollama = await startOllama(t);
  const start = async () => {
    const server = startServer(t, '', { folder, ollama });
    return { server, base: await addressOf(server) };
  };

  const before = await start();
  const chat = await say(before.base, 'Hello');
  assert.ok(existsSync(join(folder, 'data', 'nova.db')));
  before.server.kill('SIGTERM');
  await once(before.server, 'exit');

  const after = await start();
  assert.deepEqual(await listChats(after.base), [chat]);
});

test('asks Ollama with the settings', async (t) => {
  const ollama = await startOllama(t);
  for (const [settings, model, contextLength] of [
    [{}, 'qwen3.5:4b', 8192],
    [{ OLLAMA_MODEL: 'other', OLLAMA_NUM_CTX: '4096' }, 'other', 4096],
  ]) {
    const base = await addressOf(startServer(t, ':memory:', { ollama, ...settings }));
    const lines = await linesOf(await postChat(base, JSON.stringify({ message: 'Hello' })));
    assert.deepEqual(lines.at(-1), { reply: fakeReply, chat: { id: 1, title: 'Hello' }, end: 'done' });
    const request = ollama.requests.at(-1);
    assert.equal(request.model, model);
    assert.equal(request.options.num_ctx, contextLength);
    assert.equal(request.think, false);
  }
});

test('starts without Ollama, and says so when a message is sent', async (t) => {
  const base = await addressOf(startServer(t, ':memory:'));
  assert.equal((await fetch(`${base}/health`)).status, 200);
  await assertRefused(await postChat(base, JSON.stringify({ message: 'Hello' })), 503, /can't reach Ollama/);
});

test('does not start with a wrong setting', async (t) => {
  await Promise.all([['OLLAMA_URL', 'localhost:11434'], ['OLLAMA_NUM_CTX', '100']].map(async ([name, value]) => {
    const folder = temporaryFolder(t);
    const server = startServer(t, join(folder, 'nova.db'), { [name]: value });
    let errors = '';
    server.stderr.on('data', (data) => { errors += data; });
    const [code] = await once(server, 'close');
    assert.equal(code, 1);
    assert.match(errors, new RegExp(name));
    assert.equal(existsSync(join(folder, 'nova.db')), false);
  }));
});

test('saves what was written when Nova is stopped in the middle of an answer', async (t) => {
  // npm passes Ctrl+C on, so Nova can get it twice.
  await Promise.all([['SIGTERM'], ['SIGINT', 'SIGINT']].map(async (signals) => {
    const dbPath = join(temporaryFolder(t), 'nova.db');
    const ollama = await startOllama(t, (body, res) => res.write(piece('Once upon')));
    const server = startServer(t, dbPath, { ollama });
    const base = await addressOf(server);
    // This sender never finishes, which must not keep Nova from stopping.
    const stuck = connect(new URL(base).port, '127.0.0.1');
    stuck.on('error', () => {});
    await once(stuck, 'connect');
    stuck.write(`POST /api/chat HTTP/1.1\r\nHost: ${new URL(base).host}\r\nContent-Length: 100\r\n\r\n{"mess`);

    const res = await postChat(base, JSON.stringify({ message: 'Hello' }));
    const started = Date.now();
    for (const signal of signals) server.kill(signal);
    const chat = { id: 1, title: 'Hello' };
    assert.deepEqual((await linesOf(res)).at(-1), { reply: 'Once upon', chat, end: 'stopped' });
    assert.deepEqual(await once(server, 'exit'), [0, null]);
    assert.ok(Date.now() - started < 5000);
    assert.equal(await ollama.cutOff[0], true);

    const store = openStore(dbPath);
    assert.deepEqual(store.get(1).messages.map(({ text }) => text), ['Hello', 'Once upon']);
    store.close();
  }));
});

test('does not start when the database cannot be opened', async (t) => {
  const dbPath = join(temporaryFolder(t), 'nova.db');
  writeFileSync(dbPath, 'This is not a database. '.repeat(100));

  const server = startServer(t, dbPath);
  let errors = '';
  server.stderr.on('data', (data) => { errors += data; });
  const [code] = await once(server, 'close');
  assert.equal(code, 1);
  assert.match(errors, /not a database/);
});

test('keeps running when the page disconnects halfway through a message', async (t) => {
  const logged = t.mock.method(console, 'error', () => {});
  const base = await startApp(t);
  const { host, port } = new URL(base);

  // With Nova's own host name, so the server is reading the message when the connection drops.
  const socket = connect(port, '127.0.0.1');
  await once(socket, 'connect');
  socket.write(`POST /api/chat HTTP/1.1\r\nHost: ${host}\r\nContent-Length: 100\r\n\r\n{"mess`);
  await new Promise((resolve) => setTimeout(resolve, 50));
  socket.destroy();
  await once(socket, 'close');
  await new Promise((resolve) => setTimeout(resolve, 50));

  assert.equal((await postChat(base, JSON.stringify({ message: 'Hello' }))).status, 200);
  assert.equal((await listChats(base)).length, 1);
  // A dropped connection is not a database error.
  assert.equal(logged.mock.callCount(), 0);
});

test('serves the chat page', async (t) => {
  const base = await startApp(t);

  const html = await (await fetch(base)).text();
  assert.match(html, /<h1>Nova<\/h1>/);
  assert.match(html, /<ul id="messages"[^>]*><\/ul>/);
  assert.match(html, /<label for="message">[^<]+<\/label>/);
  assert.match(html, /<textarea id="message"[^>]*><\/textarea>/);
  assert.match(html, /<button id="send"[^>]*>Send<\/button>/);
  assert.match(html, /<button id="stop" type="button" hidden>Stop<\/button>/);
});

// Runs the served page's script against a small stand-in for the browser's page objects.
// Pass the same base to open a second page on the same server, like a reload or another tab.
async function openPage(t, { base, hash = '' } = {}) {
  base ??= await startApp(t);
  const html = await (await fetch(base)).text();
  const script = html.match(/<script>(.*)<\/script>/s)?.[1];
  assert.ok(script, 'the page has a script');

  const element = () => ({
    textContent: '',
    value: '',
    children: [],
    listeners: {},
    append(...items) {
      for (const item of items) item.remove = () => { this.children = this.children.filter((other) => other !== item); };
      this.children.push(...items);
    },
    replaceChildren(...items) {
      this.children = [];
      this.append(...items);
    },
    setAttribute(name, value) { this[name] = value; },
    addEventListener(type, listener) { this.listeners[type] = listener; },
    focus() {},
  });
  const elements = {};
  for (const [, id] of html.matchAll(/ id="([^"]+)"/g)) elements[id] = element();
  const { chat, message, messages, send, stop, error, note, chats } = elements;
  // The page hides it at first.
  stop.hidden = true;
  const location = { pathname: '/', hash };
  const setAddress = (state, title, url) => { location.hash = url.includes('#') ? url.slice(url.indexOf('#')) : ''; };
  const windowListeners = {};
  chat.requestSubmit = () => { page.sent = chat.listeners.submit({ preventDefault() {} }); };

  const page = {
    base,
    location,
    message,
    send,
    stop,
    error,
    note,
    messages,
    sent: null,
    requests: 0,
    fetch: (path, options) => fetch(base + path, options),
    list: () => messages.children.map((item) => item.textContent),
    get items() { return messages.children; },
    pressStop: () => stop.listeners.click(),
    // The open chat has a star.
    sidebar: () => chats.children.map(({ children: [link] }) => (
      link.textContent + (link['aria-current'] === 'page' ? ' *' : '')
    )),
    chatRow: (title) => chats.children.find(({ children: [link] }) => link.textContent === title).children,
    // Like a browser, this only reports an address that is different.
    async go(address) {
      if (address === location.hash) return;
      location.hash = address;
      await windowListeners.hashchange();
    },
    open(title) {
      const [link] = page.chatRow(title);
      return Promise.all([link.listeners.click?.(), page.go(link.href)]);
    },
    newChat: () => elements.new.listeners.click(),
    // What the person answers in the browser's boxes. null and false mean Cancel.
    typedName: null,
    confirmed: false,
    asked: [],
    rename: (title) => page.chatRow(title)[1].listeners.click(),
    remove: (title) => page.chatRow(title)[2].listeners.click(),
    async submit(text) {
      message.value = text;
      chat.requestSubmit();
      await page.sent;
    },
    press(key, extra = {}) {
      let prevented = false;
      page.sent = null;
      message.listeners.keydown({ key, preventDefault() { prevented = true; }, ...extra });
      return prevented;
    },
  };
  // The script ends by loading the chats, so its result is the promise of that.
  await runInNewContext(script, {
    location,
    history: { pushState: setAddress, replaceState: setAddress },
    addEventListener(type, listener) { windowListeners[type] = listener; },
    prompt(question, value) { page.asked.push(value); return page.typedName; },
    confirm(question) { page.asked.push(question); return page.confirmed; },
    crypto,
    TextDecoder,
    document: { getElementById: (id) => elements[id] ?? null, createElement: element },
    fetch: (...args) => {
      page.requests += 1;
      return page.fetch(...args);
    },
  });
  page.requests = 0;
  return page;
}

test('the page lists each message with its reply', async (t) => {
  const page = await openPage(t);

  await page.submit('Hello');
  await page.submit('Two\nlines');
  assert.deepEqual(page.list(), ['Hello', fakeReply, 'Two\nlines', fakeReply]);
  assert.equal(page.message.value, '');
  assert.equal(page.error.textContent, '');
});

test('the page shows a refusal and keeps the text', async (t) => {
  const page = await openPage(t);

  await page.submit('   ');
  assert.equal(page.error.textContent, 'Write a message first.');
  assert.equal(page.message.value, '   ');

  const long = 'a'.repeat(4001);
  await page.submit(long);
  assert.match(page.error.textContent, /4,000/);
  assert.equal(page.message.value, long);
  assert.deepEqual(page.list(), []);

  await page.submit('Hello');
  assert.equal(page.error.textContent, '');
  assert.deepEqual(page.list(), ['Hello', fakeReply]);
});

test('the page shows an error when the server cannot be reached', async (t) => {
  const page = await openPage(t);
  const realFetch = page.fetch;

  page.fetch = async () => { throw new TypeError('fetch failed'); };
  await page.submit('Hello');
  assert.match(page.error.textContent, /reach/);
  assert.equal(page.message.value, 'Hello');
  assert.deepEqual(page.list(), []);

  // The page still works once the server is back.
  page.fetch = realFetch;
  await page.submit('Hello');
  assert.equal(page.error.textContent, '');
  assert.deepEqual(page.list(), ['Hello', fakeReply]);
});

test('the page shows HTML as plain text', async (t) => {
  const page = await openPage(t);
  const html = '<img src=x onerror="alert(1)">';

  page.fetch = async () => Response.json({ reply: html, chat: { id: 1, title: html } });
  await page.submit(html);
  assert.deepEqual(page.list(), [html, html]);
  for (const item of page.items) assert.equal(item.innerHTML, undefined);
});

test('the page ignores a second send while one is waiting', async (t) => {
  const page = await openPage(t);
  let answer;
  page.fetch = () => new Promise((resolve) => { answer = resolve; });

  const first = page.submit('Hello');
  assert.equal(page.send.disabled, true);
  await page.submit('Hello');
  page.press('Enter');
  await page.sent;
  assert.equal(page.requests, 1);

  answer(Response.json({ reply: 'Hi', chat: { id: 1, title: 'Hello' } }));
  await first;
  assert.deepEqual(page.list(), ['Hello', 'Hi']);
  assert.equal(page.send.disabled, false);
});

test('Enter sends, but not with Shift or while an input method is in use', async (t) => {
  const page = await openPage(t);
  page.message.value = 'Hello';

  assert.equal(page.press('a'), false);
  assert.equal(page.press('Enter', { shiftKey: true }), false);
  assert.equal(page.press('Enter', { isComposing: true }), false);
  // Safari reports the confirming Enter this way.
  assert.equal(page.press('Enter', { keyCode: 229 }), false);
  assert.equal(page.requests, 0);

  assert.equal(page.press('Enter', { keyCode: 13 }), true);
  await page.sent;
  assert.deepEqual(page.list(), ['Hello', fakeReply]);

  // Holding Enter repeats the key. The repeats neither send nor add a line break.
  assert.equal(page.press('Enter', { repeat: true }), true);
  assert.equal(page.sent, null);
  assert.equal(page.error.textContent, '');
  assert.deepEqual(page.list(), ['Hello', fakeReply]);
  assert.equal(page.press('Enter', { repeat: true, shiftKey: true }), false);
});

test('serves the sidebar', async (t) => {
  const base = await startApp(t);

  const html = await (await fetch(base)).text();
  assert.match(html, /<nav [^>]*aria-label="Chats"/);
  assert.match(html, /<button id="new"[^>]*>New chat<\/button>/);
  assert.match(html, /<ul id="chats"[^>]*><\/ul>/);
});

test('the sidebar lists saved chats and moves the latest to the top', async (t) => {
  const base = await startApp(t);
  await say(base, 'First');
  await say(base, 'Second');
  const page = await openPage(t, { base });
  assert.deepEqual(page.sidebar(), ['Second', 'First']);
  assert.deepEqual(page.list(), []);

  await page.open('First');
  await page.submit('More');
  assert.deepEqual(page.sidebar(), ['First *', 'Second']);
});

test('clicking a chat shows its messages, and new ones go there', async (t) => {
  const base = await startApp(t);
  const first = await say(base, 'First');
  await say(base, 'Second');
  const page = await openPage(t, { base });

  await page.open('Second');
  assert.deepEqual(page.list(), ['Second', fakeReply]);
  await page.open('First');
  assert.deepEqual(page.list(), ['First', fakeReply]);
  assert.deepEqual(page.items.map((item) => item.className), ['you', 'nova']);
  assert.deepEqual(page.sidebar(), ['Second', 'First *']);

  await page.submit('More');
  assert.deepEqual(page.list(), ['First', fakeReply, 'More', fakeReply]);
  const saved = await (await fetch(`${base}/api/chats/${first.id}`)).json();
  assert.equal(saved.messages.length, 4);
});

test('New chat starts empty and is saved with its first message', async (t) => {
  const page = await openPage(t);
  await page.submit('First');
  assert.deepEqual(page.sidebar(), ['First *']);

  await page.newChat();
  assert.deepEqual(page.list(), []);
  assert.deepEqual(page.sidebar(), ['First']);
  assert.equal(page.location.hash, '');
  assert.equal((await listChats(page.base)).length, 1);

  await page.submit('Second');
  assert.deepEqual(page.sidebar(), ['Second *', 'First']);
  assert.deepEqual(page.list(), ['Second', fakeReply]);
});

test('reloading the page keeps the open chat', async (t) => {
  const page = await openPage(t);
  await page.submit('First');
  await page.newChat();
  await page.submit('Second');

  for (const { hash } of [page.location, { hash: '#1' }]) {
    const reloaded = await openPage(t, { base: page.base, hash });
    const title = hash === '#1' ? 'First' : 'Second';
    assert.deepEqual(reloaded.list(), [title, fakeReply]);
    assert.ok(reloaded.sidebar().includes(`${title} *`));
  }
  // The Back button changes the address too.
  await page.go('#1');
  assert.deepEqual(page.list(), ['First', fakeReply]);
  await page.go('');
  assert.deepEqual(page.list(), []);
});

test('an address with an unknown chat shows an error and a new chat', async (t) => {
  const base = await startApp(t);
  await say(base, 'First');

  for (const hash of ['#99', '#abc', '#../chats', '#%']) {
    const page = await openPage(t, { base, hash });
    assert.match(page.error.textContent, /./, hash);
    assert.equal(page.location.hash, '');
    assert.deepEqual(page.list(), []);
    assert.ok(page.sidebar().every((title) => !title.endsWith('*')));
  }
  const page = await openPage(t, { base, hash: '#99' });
  await page.submit('Second');
  assert.equal(page.error.textContent, '');
  assert.deepEqual(page.sidebar(), ['Second *', 'First']);
});

test('sending to a chat that another tab deleted keeps the text', async (t) => {
  const page = await openPage(t);
  await page.submit('First');
  await send(page.base, 'DELETE', '/api/chats/1');

  await page.submit('More');
  assert.match(page.error.textContent, /no longer exists/);
  assert.equal(page.message.value, 'More');

  // A new chat keeps the text too, so it can be sent there.
  await page.newChat();
  assert.equal(page.message.value, 'More');
  assert.deepEqual(page.sidebar(), []);
});

test('a chat that cannot be loaded stays in the address', async (t) => {
  const page = await openPage(t);
  await page.submit('First');
  await page.newChat();
  const realFetch = page.fetch;

  page.fetch = async () => { throw new TypeError('fetch failed'); };
  await page.open('First');
  assert.match(page.error.textContent, /reach/);
  assert.equal(page.location.hash, '#1');
  assert.deepEqual(page.sidebar(), ['First *']);

  // Clicking it again tries again, even though the address stays the same.
  page.fetch = realFetch;
  await page.open('First');
  assert.equal(page.error.textContent, '');
  assert.deepEqual(page.list(), ['First', fakeReply]);
});

// Holds back the requests that match, until release is called.
function holdBack(page, matches) {
  const realFetch = page.fetch;
  let release;
  const released = new Promise((resolve) => { release = resolve; });
  page.fetch = async (path, options) => {
    const res = realFetch(path, options);
    if (matches(path, options)) await released;
    return res;
  };
  return release;
}

test('a reply that arrives after opening another chat stays in its own chat', async (t) => {
  const page = await openPage(t);
  await page.submit('First');
  await page.newChat();
  await page.submit('Second');

  let release = holdBack(page, (path) => path === '/api/chat');
  let sending = page.submit('More');
  await page.open('First');
  release();
  await sending;
  assert.deepEqual(page.list(), ['First', fakeReply]);
  assert.deepEqual(page.sidebar(), ['Second', 'First *']);
  assert.equal(page.message.value, '');
  await page.open('Second');
  assert.deepEqual(page.list(), ['Second', fakeReply, 'More', fakeReply]);

  // The same from a chat that isn't saved yet, when New chat is pressed.
  await page.newChat();
  release = holdBack(page, (path) => path === '/api/chat');
  sending = page.submit('Third');
  await page.newChat();
  release();
  await sending;
  assert.deepEqual(page.list(), []);
  assert.equal(page.location.hash, '');
  assert.deepEqual(page.sidebar(), ['Third', 'Second', 'First']);
});

test('the last chat clicked is the one shown', async (t) => {
  const page = await openPage(t);
  await page.submit('First');
  await page.newChat();
  await page.submit('Second');
  await page.newChat();

  const release = holdBack(page, (path) => path === '/api/chats/1');
  const slow = page.open('First');
  // Nothing can be sent until the chat has loaded.
  await page.submit('Too early');
  assert.equal(page.message.value, 'Too early');
  await page.open('Second');
  release();
  await slow;
  assert.deepEqual(page.list(), ['Second', fakeReply]);
  assert.deepEqual(page.sidebar(), ['Second *', 'First']);
});

test('the sidebar shows HTML in a name as plain text', async (t) => {
  const page = await openPage(t);
  const html = '<img src=x onerror="alert(1)">';
  await page.submit(html);

  assert.deepEqual(page.sidebar(), [`${html} *`]);
  for (const part of page.chatRow(html)) assert.equal(part.innerHTML, undefined);
});

async function openPageWithTwoChats(t) {
  const page = await openPage(t);
  await page.submit('First');
  await page.newChat();
  await page.submit('Second');
  page.requests = 0;
  return page;
}

test('renames a chat from the sidebar', async (t) => {
  const page = await openPageWithTwoChats(t);

  page.typedName = '  Plans  ';
  await page.rename('First');
  assert.deepEqual(page.asked, ['First']);
  assert.deepEqual(page.sidebar(), ['Second *', 'Plans']);
  assert.deepEqual((await listChats(page.base)).map((chat) => chat.title), ['Second', 'Plans']);
  assert.deepEqual(page.list(), ['Second', fakeReply]);
});

test('deletes a chat from the sidebar', async (t) => {
  const page = await openPageWithTwoChats(t);

  page.confirmed = true;
  await page.remove('First');
  assert.match(page.asked[0], /First/);
  assert.deepEqual(page.sidebar(), ['Second *']);
  assert.deepEqual(page.list(), ['Second', fakeReply]);
  assert.equal((await listChats(page.base)).length, 1);
});

test('deleting the open chat goes to a new chat', async (t) => {
  const page = await openPageWithTwoChats(t);

  page.confirmed = true;
  await page.remove('Second');
  assert.deepEqual(page.sidebar(), ['First']);
  assert.deepEqual(page.list(), []);
  assert.equal(page.location.hash, '');
  assert.equal(page.error.textContent, '');

  await page.submit('Third');
  assert.deepEqual(page.sidebar(), ['Third *', 'First']);
});

test('cancelling a rename or a delete changes nothing', async (t) => {
  const page = await openPageWithTwoChats(t);

  await page.rename('First');
  await page.remove('First');
  assert.equal(page.asked.length, 2);
  assert.equal(page.requests, 0);
  assert.deepEqual(page.sidebar(), ['Second *', 'First']);
});

test('the page shows why a rename or a delete was refused', async (t) => {
  const page = await openPageWithTwoChats(t);

  page.typedName = '  ';
  await page.rename('First');
  assert.match(page.error.textContent, /name/);
  page.typedName = 'a'.repeat(101);
  await page.rename('First');
  assert.match(page.error.textContent, /100/);
  assert.deepEqual(page.sidebar(), ['Second *', 'First']);

  // Another tab deleted it. The sidebar catches up.
  await send(page.base, 'DELETE', '/api/chats/1');
  page.typedName = 'Plans';
  await page.rename('First');
  assert.match(page.error.textContent, /no longer exists/);
  assert.deepEqual(page.sidebar(), ['Second *']);
});

test('a rename that fails to save shows an error that stays', async (t) => {
  t.mock.method(console, 'error', () => {});
  const store = openStore(':memory:');
  const base = await startApp(t, { ...store, rename() { throw new Error('The disk is full'); } });
  await say(base, 'First');
  await say(base, 'Second');
  const page = await openPage(t, { base });
  page.typedName = 'Plans';

  await page.rename('First');
  assert.match(page.error.textContent, /couldn't read or save/);
  assert.deepEqual(page.sidebar(), ['Second', 'First']);

  // A chat that was already loading finishes after it.
  let release = holdBack(page, (path) => path === '/api/chats/2');
  const opening = page.open('Second');
  assert.equal(page.error.textContent, '');
  await page.rename('First');
  release();
  await opening;
  assert.match(page.error.textContent, /couldn't read or save/);
  assert.deepEqual(page.list(), ['Second', fakeReply]);

  // A message that was already being sent finishes after it.
  release = holdBack(page, (path) => path === '/api/chat');
  const sending = page.submit('More');
  assert.equal(page.error.textContent, '');
  await page.rename('First');
  release();
  await sending;
  assert.match(page.error.textContent, /couldn't read or save/);
  assert.deepEqual(page.list(), ['Second', fakeReply, 'More', fakeReply]);
});

test('a send error stays when another chat finishes loading', async (t) => {
  const page = await openPageWithTwoChats(t);
  const realFetch = page.fetch;
  const long = 'a'.repeat(4001);

  for (const loads of [true, false]) {
    page.fetch = async (path, options) => (path === '/api/chats/1' && !loads
      ? Response.json({ error: 'Broken' }, { status: 500 })
      : realFetch(path, options));
    const releaseSend = holdBack(page, (path) => path === '/api/chat');
    const releaseLoad = holdBack(page, (path) => path === '/api/chats/1');
    const sending = page.submit(long);
    const opening = page.open('First');
    releaseSend();
    await sending;
    assert.match(page.error.textContent, /4,000/);
    releaseLoad();
    await opening;
    assert.match(page.error.textContent, /4,000/);
    assert.equal(page.message.value, long);
    assert.deepEqual(page.list(), loads ? ['First', fakeReply] : []);

    // Opening a chat is the next action, so it clears the error.
    page.fetch = realFetch;
    await page.open('Second');
    assert.equal(page.error.textContent, '');
  }
});

test('an error goes away when a rename or a delete is confirmed', async (t) => {
  const page = await openPageWithTwoChats(t);
  page.typedName = 'Plans';
  page.confirmed = true;

  for (const change of [() => page.rename('First'), () => page.remove('Plans')]) {
    await page.submit(' ');
    assert.match(page.error.textContent, /Write a message/);
    await change();
    assert.equal(page.error.textContent, '');
  }
});

test('a new chat opens even if another chat changes while its first message is sending', async (t) => {
  for (const change of ['rename', 'remove']) {
    const page = await openPageWithTwoChats(t);
    page.typedName = 'Plans';
    page.confirmed = true;
    await page.newChat();

    let release = holdBack(page, (path) => path === '/api/chat');
    let sending = page.submit('Third');
    await page[change]('First');
    release();
    await sending;
    assert.equal(page.location.hash, '#3', change);
    assert.deepEqual(page.list(), ['Third', fakeReply]);
    assert.deepEqual(page.sidebar(), ['Third *', 'Second', ...(change === 'rename' ? ['Plans'] : [])]);
    assert.equal(page.message.value, '');
    assert.equal(page.error.textContent, '');

    // Pressing New chat as well means the person left it, so the page stays there.
    await page.newChat();
    release = holdBack(page, (path) => path === '/api/chat');
    sending = page.submit('Fourth');
    await page.newChat();
    await page[change]('Second');
    release();
    await sending;
    assert.equal(page.location.hash, '', change);
    assert.deepEqual(page.list(), []);
    assert.equal(page.sidebar()[0], 'Fourth');
  }
});

// Makes the requests to one path fail, until the returned function is called.
function breakPath(page, broken) {
  const realFetch = page.fetch;
  page.fetch = async (path, options) => (path === broken
    ? Response.json({ error: 'Broken' }, { status: 500 })
    : realFetch(path, options));
  return () => { page.fetch = realFetch; };
}

test('nothing is sent to a chat that failed to load, until it loads', async (t) => {
  const page = await openPageWithTwoChats(t);
  const repair = breakPath(page, '/api/chats/1');
  await page.open('First');
  assert.equal(page.error.textContent, 'Broken');

  page.requests = 0;
  await page.submit('More');
  assert.equal(page.requests, 0);
  assert.equal(page.message.value, 'More');
  assert.match(page.error.textContent, /didn't load.*try again/);
  assert.deepEqual(page.list(), []);

  // Other chats still work.
  await page.newChat();
  assert.equal(page.error.textContent, '');
  await page.submit('Third');
  assert.deepEqual(page.list(), ['Third', fakeReply]);

  await page.open('First');
  repair();
  await page.open('First');
  assert.equal(page.error.textContent, '');
  await page.submit('More');
  assert.deepEqual(page.list(), ['First', fakeReply, 'More', fakeReply]);
});

test('nothing is sent when the open chat fails to load again after a rename', async (t) => {
  const page = await openPageWithTwoChats(t);
  breakPath(page, '/api/chats/2');
  page.typedName = 'Plans';
  await page.rename('First');
  assert.equal(page.error.textContent, 'Broken');

  await page.submit('More');
  assert.match(page.error.textContent, /didn't load/);
  assert.equal(page.message.value, 'More');
  const saved = await (await fetch(`${page.base}/api/chats/2`)).json();
  assert.equal(saved.messages.length, 2);
});

test('sending still works when only the list of chats fails to load', async (t) => {
  const page = await openPageWithTwoChats(t);
  breakPath(page, '/api/chats');
  await page.open('First');
  assert.equal(page.error.textContent, 'Broken');

  await page.submit('More');
  assert.equal(page.error.textContent, '');
  assert.deepEqual(page.list(), ['First', fakeReply, 'More', fakeReply]);
});

async function openPageWithAnswer(t) {
  const { answer, asked } = controlledAnswer();
  const base = await startApp(t, undefined, answer);
  const page = await openPage(t, { base });
  // Sends a message, and returns the answer once the model was asked.
  page.start = async (text) => {
    const count = asked.length;
    const sending = page.submit(text);
    await until(() => asked.length > count);
    return { ...asked[count], sending };
  };
  page.finish = async (text, reply = `${text}!`) => {
    const { write, end, sending } = await page.start(text);
    write(reply);
    end();
    await sending;
  };
  page.shows = (...texts) => until(() => page.list().join('|') === texts.join('|'));
  return page;
}

test('the page shows an answer while it is being written', async (t) => {
  const page = await openPageWithAnswer(t);

  const { write, end, sending } = await page.start('Hello');
  // The message is there at once, and dots until the first text.
  assert.deepEqual(page.list(), ['Hello', '…']);
  assert.deepEqual(page.items.map((item) => item.className), ['you', 'nova']);
  assert.equal(page.message.value, '');
  assert.equal(page.message.readOnly, true);
  assert.equal(page.messages['aria-busy'], 'true');
  write('Once ');
  await page.shows('Hello', 'Once ');
  write('upon');
  await page.shows('Hello', 'Once upon');
  assert.deepEqual(page.sidebar(), []);

  end();
  await sending;
  assert.deepEqual(page.list(), ['Hello', 'Once upon']);
  assert.deepEqual(page.sidebar(), ['Hello *']);
  assert.equal(page.message.readOnly, false);
  assert.equal(page.messages['aria-busy'], 'false');
  assert.equal(page.error.textContent, '');
  assert.equal(page.note.textContent, '');
});

test('Stop takes the place of Send and keeps what was written', async (t) => {
  const page = await openPageWithAnswer(t);
  const buttons = () => [page.send.hidden, page.stop.hidden];

  const { write, signal, sending } = await page.start('Hello');
  assert.deepEqual(buttons(), [true, false]);
  write('Once');
  await page.shows('Hello', 'Once');
  await page.pressStop();
  await sending;
  assert.equal(signal.aborted, true);
  assert.deepEqual(buttons(), [false, true]);
  assert.deepEqual(page.list(), ['Hello', 'Once']);
  assert.equal(page.error.textContent, '');
  assert.equal(page.message.value, '');
  const { messages } = await (await fetch(`${page.base}/api/chats/1`)).json();
  assert.deepEqual(messages.map(({ text }) => text), ['Hello', 'Once']);
});

test('Stop before the first text gives the message back', async (t) => {
  const page = await openPageWithAnswer(t);

  const { sending } = await page.start(' Hello\n');
  await page.pressStop();
  await sending;
  assert.deepEqual(page.list(), []);
  assert.equal(page.message.value, ' Hello\n');
  assert.equal(page.message.readOnly, false);
  assert.equal(page.error.textContent, '');
  assert.equal(page.location.hash, '');
  assert.deepEqual(await listChats(page.base), []);
});

test('Stop does not hide an error about something else', async (t) => {
  const page = await openPageWithAnswer(t);
  await page.finish('First');
  const { sending } = await page.start('More');
  page.typedName = ' ';
  await page.rename('First');
  await page.pressStop();
  await sending;
  assert.match(page.error.textContent, /Write a name/);
  assert.equal(page.message.value, 'More');
});

test('the page says why there is no answer and gives the message back', async (t) => {
  t.mock.method(console, 'error', () => {});
  const page = await openPageWithAnswer(t);
  await page.finish('First');

  for (const text of ['', 'Half']) {
    const { write, fail, sending } = await page.start('More');
    if (text) write(text);
    if (text) await page.shows('First', 'First!', 'More', text);
    fail(problem(504, 'It took too long.'));
    await sending;
    assert.equal(page.error.textContent, 'It took too long.');
    assert.equal(page.message.value, 'More');
    assert.deepEqual(page.list(), ['First', 'First!']);
    assert.equal(page.send.hidden, false);
  }
  await page.finish('More');
  assert.equal(page.error.textContent, '');
  assert.deepEqual(page.list(), ['First', 'First!', 'More', 'More!']);
});

test('the page gives the message back when the connection breaks', async (t) => {
  const page = await openPage(t);
  const sendParts = (...parts) => async () => new Response(new ReadableStream({
    start(controller) {
      for (const part of parts) controller.enqueue(new TextEncoder().encode(part));
      controller.close();
    },
  }));
  for (const parts of [['{"text":"Half"}\n'], ['{"text":"Half"}\n{"rep'], ['']]) {
    page.fetch = sendParts(...parts);
    await page.submit('Hello');
    assert.match(page.error.textContent, /reach/);
    assert.equal(page.message.value, 'Hello');
    assert.deepEqual(page.list(), []);
  }
});

test('the page keeps text whole that arrives in odd pieces', async (t) => {
  const page = await openPage(t);
  const lines = '{"text":"Grüße 語😀"}\n{"reply":"Grüße 語😀","chat":{"id":1,"title":"Hello"},"end":"done"}\n';
  page.fetch = async () => new Response(new ReadableStream({
    start(controller) {
      for (const byte of new TextEncoder().encode(lines)) controller.enqueue(new Uint8Array([byte]));
      controller.close();
    },
  }));
  await page.submit('Hello');
  assert.deepEqual(page.list(), ['Hello', 'Grüße 語😀']);
});

test('the page says when an answer was cut off', async (t) => {
  const page = await openPageWithAnswer(t);
  let { write, end, sending } = await page.start('First');
  write('Once upon');
  end('length');
  await sending;
  assert.match(page.note.textContent, /cut off.*maximum length/);
  assert.equal(page.error.textContent, '');

  // It goes away with the next message, and with opening a chat.
  ({ write, end, sending } = await page.start('More'));
  assert.equal(page.note.textContent, '');
  write('Once upon');
  end('length');
  await sending;
  assert.match(page.note.textContent, /cut off/);
  await page.newChat();
  assert.equal(page.note.textContent, '');

  // In another chat it would be about the wrong answer.
  ({ write, end, sending } = await page.start('Second'));
  write('Once upon');
  await page.open('First');
  end('length');
  await sending;
  assert.equal(page.note.textContent, '');
});

test('an answer goes on while another chat is open, and is shown again on coming back', async (t) => {
  const page = await openPageWithAnswer(t);
  await page.finish('First');
  await page.newChat();
  await page.finish('Second');

  const { write, end, sending } = await page.start('More');
  write('One');
  await page.shows('Second', 'Second!', 'More', 'One');
  await page.open('First');
  assert.deepEqual(page.list(), ['First', 'First!']);
  write(' two');
  await pause(50);
  assert.deepEqual(page.list(), ['First', 'First!']);
  // One answer at a time, so it can still be stopped from here.
  assert.equal(page.stop.hidden, false);

  await page.open('Second');
  assert.deepEqual(page.list(), ['Second', 'Second!', 'More', 'One two']);
  write(' three');
  await page.shows('Second', 'Second!', 'More', 'One two three');
  // Renaming loads the chat again.
  page.typedName = 'Plans';
  await page.rename('First');
  assert.deepEqual(page.list(), ['Second', 'Second!', 'More', 'One two three']);
  end();
  await sending;
  assert.deepEqual(page.list(), ['Second', 'Second!', 'More', 'One two three']);
  assert.deepEqual(page.sidebar(), ['Second *', 'Plans']);
});

test('the first answer of a new chat stays when another chat is renamed', async (t) => {
  const page = await openPageWithAnswer(t);
  await page.finish('First');
  await page.newChat();

  const { write, end, sending } = await page.start('Second');
  write('One');
  await page.shows('Second', 'One');
  page.typedName = 'Plans';
  await page.rename('First');
  assert.deepEqual(page.list(), ['Second', 'One']);
  write(' two');
  await page.shows('Second', 'One two');

  // Another new chat is not the one that the answer belongs to.
  await page.newChat();
  assert.deepEqual(page.list(), []);
  end();
  await sending;
  assert.deepEqual(page.list(), []);
  assert.deepEqual(page.sidebar(), ['Second', 'Plans']);
});

test('a problem while another chat is open leaves that chat alone', async (t) => {
  const page = await openPageWithAnswer(t);
  await page.finish('First');
  await page.newChat();
  await page.finish('Second');

  const { write, fail, sending } = await page.start('More');
  write('Half');
  await page.open('First');
  fail(problem(504, 'It took too long.'));
  await sending;
  assert.deepEqual(page.list(), ['First', 'First!']);
  assert.equal(page.error.textContent, 'It took too long.');
  assert.equal(page.message.value, 'More');
  await page.open('Second');
  assert.deepEqual(page.list(), ['Second', 'Second!']);
});

test('deleting a chat while its answer is being written gives the message back', async (t) => {
  const page = await openPageWithAnswer(t);
  await page.finish('First');
  const { write, end, sending } = await page.start('More');
  write('Half');
  page.confirmed = true;
  await page.remove('First');
  assert.deepEqual(page.list(), []);
  end();
  await sending;
  assert.match(page.error.textContent, /no longer exists/);
  assert.equal(page.message.value, 'More');
  assert.deepEqual(page.list(), []);
  assert.deepEqual(page.sidebar(), []);
});

test('the page shows HTML as plain text while it is being written', async (t) => {
  const page = await openPageWithAnswer(t);
  const html = '<img src=x onerror="alert(1)">';
  const { write, end, sending } = await page.start('Hello');
  write(html);
  await page.shows('Hello', html);
  for (const item of page.items) assert.equal(item.innerHTML, undefined);
  end();
  await sending;
});

test('the page scrolls along, unless the person has scrolled up', async (t) => {
  const page = await openPageWithAnswer(t);
  const { write, end, sending } = await page.start('Hello');
  Object.assign(page.messages, { scrollHeight: 1000, clientHeight: 300, scrollTop: 690 });
  write('One');
  await page.shows('Hello', 'One');
  assert.equal(page.messages.scrollTop, 1000);

  page.messages.scrollTop = 400;
  write(' two');
  await page.shows('Hello', 'One two');
  end();
  await sending;
  assert.equal(page.messages.scrollTop, 400);
});
