import assert from 'node:assert/strict';
import { test } from 'node:test';
import { end, fakeText, piece, refuse, startFakeOllama } from './fake-ollama.js';
import { createAnswerer, readSettings } from './ollama.js';

test('uses the default settings when they are missing or empty', () => {
  const defaults = { url: 'http://localhost:11434', model: 'qwen3.5:4b', contextLength: 8192 };
  assert.deepEqual(readSettings({}), defaults);
  assert.deepEqual(readSettings({ OLLAMA_URL: '', OLLAMA_MODEL: '', OLLAMA_NUM_CTX: '' }), defaults);
  assert.deepEqual(
    readSettings({ OLLAMA_URL: 'https://ai.example/', OLLAMA_MODEL: 'other', OLLAMA_NUM_CTX: '2048' }),
    { url: 'https://ai.example/', model: 'other', contextLength: 2048 },
  );
});

test('names the setting that is wrong', () => {
  for (const OLLAMA_URL of ['localhost:11434', 'hello', 'ftp://localhost', '/']) {
    assert.throws(() => readSettings({ OLLAMA_URL }), /OLLAMA_URL/, OLLAMA_URL);
  }
  for (const OLLAMA_NUM_CTX of ['2047', '0', '-8192', '8192.5', '8k', '0x2000', '1e4', ' ', '9'.repeat(20)]) {
    assert.throws(() => readSettings({ OLLAMA_NUM_CTX }), /OLLAMA_NUM_CTX/, OLLAMA_NUM_CTX);
  }
});

async function start(t, respond, settings = {}) {
  const ollama = await startFakeOllama({ respond });
  t.after(() => ollama.close());
  return { ollama, answer: createAnswerer({ url: ollama.url, model: 'some-model', contextLength: 8192, ...settings }) };
}

const you = (text) => ({ sender: 'you', text });
const nova = (text) => ({ sender: 'nova', text });

async function collect(parts) {
  const all = [];
  for await (const part of parts) all.push(part);
  return all;
}

// The whole text and how it ended.
async function read(answer, messages = [you('Hello')], signal = new AbortController().signal) {
  const parts = await collect(answer(messages, signal));
  assert.ok(parts.slice(0, -1).every(({ text }) => text), 'every part but the last has text');
  return [parts.slice(0, -1).map(({ text }) => text).join(''), parts.at(-1).end];
}

test('asks the set model, without thinking and with a maximum length', async (t) => {
  const { ollama, answer } = await start(t);

  assert.deepEqual(await collect(answer([you('Hello')], new AbortController().signal)), [
    { text: 'This ' }, { text: 'answer is made up.' }, { end: 'done' },
  ]);
  assert.deepEqual(ollama.requests, [{
    model: 'some-model',
    messages: [{ role: 'user', content: 'Hello' }],
    think: false,
    truncate: false,
    options: { num_ctx: 8192, num_predict: 2048 },
  }]);
});

test('the maximum is a quarter of the context length, but at most 2048', async (t) => {
  for (const [contextLength, maximum] of [[2048, 512], [4099, 1024], [100_000, 2048]]) {
    const { ollama, answer } = await start(t, undefined, { contextLength });
    await read(answer);
    assert.deepEqual(ollama.requests[0].options, { num_ctx: contextLength, num_predict: maximum });
  }
});

test('works with an address that ends in a slash', async (t) => {
  const { ollama } = await start(t);
  const answer = createAnswerer({ url: `${ollama.url}/`, model: 'some-model', contextLength: 8192 });
  assert.deepEqual(await read(answer), [fakeText, 'done']);
});

test('says when the answer reached its maximum length', async (t) => {
  const { answer } = await start(t, (body, res) => res.end(piece('Once upon') + end('length')));
  assert.deepEqual(await read(answer), ['Once upon', 'length']);
});

test('sends the earlier messages in order', async (t) => {
  const { ollama, answer } = await start(t);
  await read(answer, [you('My name is Kim.'), nova('Hello Kim.'), you('What is my name?')]);
  assert.deepEqual(ollama.requests[0].messages, [
    { role: 'user', content: 'My name is Kim.' },
    { role: 'assistant', content: 'Hello Kim.' },
    { role: 'user', content: 'What is my name?' },
  ]);
});

const contents = ({ messages }) => messages.map(({ content }) => content);

test('leaves out the oldest messages first when a chat is too long', async (t) => {
  // Room for messages: 2048 - 512 = 1536. Each of these counts as 300 / 3 + 8 = 108.
  const { ollama, answer } = await start(t, undefined, { contextLength: 2048 });
  const text = (name) => name.padEnd(300, '.');
  const chat = Array.from({ length: 20 }, (_, i) => [you(text(`q${i}`)), nova(text(`a${i}`))]).flat();

  await read(answer, [...chat, you(text('new'))]);
  // 1536 / 108 is 14.2, and an answer is never sent without its question.
  const sent = [...chat.slice(-12).map((message) => message.text), text('new')];
  assert.deepEqual(contents(ollama.requests[0]), sent);

  // 13 of them count as 1404. That leaves 132, so the new one can be 396 bytes longer.
  await read(answer, [...chat, you('n'.repeat(300 + 396))]);
  assert.equal(ollama.requests[1].messages.length, 13);
  await read(answer, [...chat, you('n'.repeat(300 + 397))]);
  assert.equal(ollama.requests[2].messages.length, 11);
  // Three bytes per character: the size counts bytes.
  await read(answer, [...chat, you('語'.repeat(1528))]);
  assert.equal(ollama.requests[3].messages.length, 1);
});

test('a huge old message is left out with everything before it', async (t) => {
  const { ollama, answer } = await start(t, undefined, { contextLength: 2048 });
  await read(answer, [you('a'), nova('b'), you('c'), nova('d'.repeat(6000)), you('e'), nova('f'), you('g')]);
  assert.deepEqual(contents(ollama.requests[0]), ['e', 'f', 'g']);
});

const tooLong = (res) => refuse(res, 400, {
  code: 400,
  message: 'request (9785 tokens) exceeds the available context size (8192 tokens), try increasing it',
  type: 'exceed_context_size_error',
});

test('leaves out more when Ollama says that it is still too long', async (t) => {
  const { ollama, answer } = await start(t, (body, res) => (
    body.messages.length > 3 ? tooLong(res) : res.end(piece('Yes.') + end())
  ));
  const chat = Array.from({ length: 5 }, (_, i) => [you(`q${i}`), nova(`a${i}`)]).flat();

  assert.deepEqual(await read(answer, [...chat, you('new')]), ['Yes.', 'done']);
  assert.deepEqual(ollama.requests.map(contents), [
    ['q0', 'a0', 'q1', 'a1', 'q2', 'a2', 'q3', 'a3', 'q4', 'a4', 'new'],
    ['q3', 'a3', 'q4', 'a4', 'new'],
    ['q4', 'a4', 'new'],
  ]);
});

async function assertFails(answer, status, message, reason, messages) {
  await assert.rejects(read(answer, messages), (error) => {
    assert.equal(error.status, status);
    assert.match(error.message, message);
    if (reason) assert.match(error.reason, reason);
    else assert.equal(error.reason, undefined);
    return true;
  });
}

test('says so when the new message alone is too long', async (t) => {
  for (const respond of [
    (body, res) => tooLong(res),
    // How other versions of Ollama say it.
    (body, res) => refuse(res, 400, 'the input length exceeds the context length'),
  ]) {
    const { ollama, answer } = await start(t, respond);
    await assertFails(answer, 413, /too long for the model/, null, [you('a'), nova('b'), you('new')]);
    assert.deepEqual(ollama.requests.map(contents), [['a', 'b', 'new'], ['new']]);
  }
});

test('never passes on thinking text', async (t) => {
  for (const [pieces, expected] of [
    [[piece('', { thinking: 'Hmm. ' }), piece('Yes.', { thinking: 'Hmm. ' })], 'Yes.'],
    [[piece('<think>Hmm.</think>\n\nYes.')], 'Yes.'],
    [[...'\n<think>Hmm. </thin </think>\n\nYes.'].map((letter) => piece(letter)), 'Yes.'],
    [[piece('<think>\n\n</think>\n\n'), piece('<think>Hmm.</think>Yes.')], 'Yes.'],
    // These only look like it.
    [[piece('<'), piece('thin'), piece(' ice')], '<thin ice'],
    [[piece('<thi')], '<thi'],
    [[piece('Models write <think>...</think> first.')], 'Models write <think>...</think> first.'],
  ]) {
    const { answer } = await start(t, (body, res) => res.end(pieces.join('') + end()));
    assert.deepEqual(await read(answer), [expected, 'done']);
  }
});

test('says so when Ollama cannot be reached', async (t) => {
  const { ollama, answer } = await start(t);
  ollama.close();
  await assertFails(answer, 503, /can't reach Ollama/);

  // Docker accepts the connection first, and closes it when nothing listens on the Mac.
  const closing = await start(t, (body, res) => res.destroy());
  await assertFails(closing.answer, 503, /can't reach Ollama/);
});

test('says how to get a missing model', async (t) => {
  const { answer } = await start(t, (body, res) => refuse(res, 404, "model 'some-model' not found"));
  await assertFails(answer, 503, /doesn't have the model "some-model"\. Run "ollama pull some-model"/);
});

test('gives up when no answer text comes for too long', async (t) => {
  const thinkForever = (body, res) => {
    const timer = setInterval(() => res.write(piece('', { thinking: 'Hmm. ' })), 10);
    res.on('close', () => clearInterval(timer));
  };
  for (const respond of [
    () => {},
    (body, res) => res.write(piece('Once')),
    thinkForever,
    (body, res) => { res.write(piece('<think>')); thinkForever(body, res); },
  ]) {
    const { ollama, answer } = await start(t, respond, { timeLimit: 100 });
    await assertFails(answer, 504, /took too long/);
    assert.equal(await ollama.cutOff[0], true);
  }
});

test('waits as long as new text keeps coming', async (t) => {
  // Longer in all than the limit, with much shorter breaks.
  const { answer } = await start(t, async (body, res) => {
    for (let i = 0; i < 12; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 50));
      res.write(piece('a'));
    }
    res.end(end());
  }, { timeLimit: 400 });
  assert.deepEqual(await read(answer), ['a'.repeat(12), 'done']);
});

test('says so when Ollama fails, and gives the reason for the log', async (t) => {
  for (const [respond, reason] of [
    [(body, res) => refuse(res, 500, 'llama runner has crashed'), /500.*runner has crashed/],
    [(body, res) => refuse(res, 500, { message: 'llama runner has crashed' }), /runner has crashed/],
    [(body, res) => { res.writeHead(404); res.end('404 page not found'); }, /404/],
    [(body, res) => res.end(piece('Secret') + '{"error":"out of memory"}\n'), /out of memory/],
    [(body, res) => res.end(piece('Secret')), /broke off/],
    [(body, res) => { res.write(piece('Secret')); setTimeout(() => res.destroy(), 20); }, /broke off/],
    [(body, res) => res.end('Secret\n'), /not JSON/],
    [(body, res) => res.end('null\n'), /broke off/],
    [(body, res) => res.end(end()), /empty/],
    [(body, res) => res.end(piece(' \n') + end()), /empty/],
    [(body, res) => res.end(piece('<think>Secret') + end('length')), /empty/],
  ]) {
    const { answer } = await start(t, respond);
    await assertFails(answer, 502, /couldn't finish the answer/, reason);
    // The log must not get the chat's text.
    await assert.rejects(read(answer), (error) => !error.reason.includes('Secret'));
  }
});

test('keeps text whole that arrives in odd pieces', async (t) => {
  const { answer } = await start(t, async (body, res) => {
    for (const byte of Buffer.from(`${piece('Grüße 語😀')}\n${end().trim()}`)) {
      res.write(Buffer.from([byte]));
      await new Promise((resolve) => setImmediate(resolve));
    }
    res.end();
  });
  assert.deepEqual(await read(answer), ['Grüße 語😀', 'done']);
});

test('stopping closes the connection to Ollama', async (t) => {
  // Before the first text.
  let asked;
  const waiting = new Promise((resolve) => { asked = resolve; });
  const silent = await start(t, () => asked());
  const first = new AbortController();
  const reading = read(silent.answer, undefined, first.signal);
  await waiting;
  first.abort();
  await assert.rejects(reading, { name: 'AbortError' });
  assert.equal(await silent.ollama.cutOff[0], true);

  // In the middle.
  const talking = await start(t, (body, res) => res.write(piece('Once')));
  const second = new AbortController();
  await assert.rejects(async () => {
    for await (const { text } of talking.answer([you('Hello')], second.signal)) {
      assert.equal(text, 'Once');
      second.abort();
    }
  }, { name: 'AbortError' });
  assert.equal(await talking.ollama.cutOff[0], true);

  // By no longer reading.
  const left = await start(t, (body, res) => res.write(piece('Once')));
  for await (const part of left.answer([you('Hello')], new AbortController().signal)) break;
  assert.equal(await left.ollama.cutOff[0], true);
});
