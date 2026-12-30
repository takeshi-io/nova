# Review: ai-replies

Passed on 2026-12-30 12:58, for commit dab10db.

## Major: blocks the merge
None.

## Minor: noted
- app.js:312 - the page ignores { "stopped": false }. If Stop reaches the server before the chat request is registered, nothing happens and the person has to press Stop again. The window is very short.
- app.js:112 - addText also scrolls when the answer belongs to a chat that isn't shown. Someone reading another chat within 40 pixels of its end is moved to the bottom with each new piece.
- ollama.js:23 - an OLLAMA_URL with a user name and password in it passes the check, but fetch refuses such addresses. Every message would then say that Nova can't reach Ollama, which hides the real cause.
- README.md:6 - C15 asks for the answers to be described too. CLAUDE.md does that in full (Stop, the maximum length, the 2-minute limit), but README.md only covers the settings and running Ollama with the model.
- README.md:34 - the minimum of 2048 for OLLAMA_NUM_CTX is only in CLAUDE.md. A lower value keeps Nova from starting, so it is useful here too.

## Sensitive
what people write (the saved chats) is now sent to another program at a configurable address, and scripts/verify, compose.yaml and Dockerfile change, which are part of how the project is checked and run

## Changes to existing tests
- T1 app.test.js: removed or changed: const fixedReply = "I can't answer questions yet, but your message arrived.";
- T2 app.test.js: removed or changed: async function startApp(t, store) {
- T3 app.test.js: removed or changed: const server = createApp(store).listen(0, '127.0.0.1');
- T4 app.test.js: removed or changed: test('answers a chat message with the fixed reply', async (t) => {
- T5 app.test.js: removed or changed: assert.equal(res.headers.get('content-type'), 'application/json');
- T6 app.test.js: removed or changed: assert.deepEqual(await res.json(), { reply: fixedReply, chat: { id: 1, title: 'Hello' } });
- T7 app.test.js: removed or changed: return (await (await send(base, 'POST', '/api/chat', { message, chatId })).json()).chat;
- T8 app.test.js: removed or changed: { sender: 'nova', text: fixedReply },
- T9 app.test.js: removed or changed: { sender: 'nova', text: fixedReply },
- T10 app.test.js: removed or changed: await assertRefused(await send(base, 'POST', '/api/chat', { message: 'Hello' }), 500, /./);
- T11 app.test.js: removed or changed: function startServer(t, dbPath, folder = import.meta.dirname) {
- T12 app.test.js: removed or changed: env: { ...process.env, HOST: '127.0.0.1', PORT: '0', DB_PATH: dbPath },
- T13 app.test.js: removed or changed: const server = startServer(t, dbPath);
- T14 app.test.js: removed or changed: return { server, base: String(line).match(/http:\S+/)[0] };
- T15 app.test.js: removed or changed: for (const file of ['package.json', 'app.js', 'server.js', 'store.js']) {
- T16 app.test.js: removed or changed: const server = startServer(t, '', folder);
- T17 app.test.js: removed or changed: return { server, base: String(line).match(/http:\S+/)[0] };
- T18 app.test.js: removed or changed: append(...items) { this.children.push(...items); },
- T19 app.test.js: removed or changed: replaceChildren(...items) { this.children.splice(0, Infinity, ...items); },
- T20 app.test.js: removed or changed: const { chat, message, messages, send, error, chats } = elements;
- T21 app.test.js: removed or changed: items: messages.children,
- T22 app.test.js: removed or changed: assert.deepEqual(page.list(), ['Hello', fixedReply, 'Two\nlines', fixedReply]);
- T23 app.test.js: removed or changed: assert.deepEqual(page.list(), ['Hello', fixedReply]);
- T24 app.test.js: removed or changed: assert.deepEqual(page.list(), ['Hello', fixedReply]);
- T25 app.test.js: removed or changed: assert.deepEqual(page.list(), ['Hello', fixedReply]);
- T26 app.test.js: removed or changed: assert.deepEqual(page.list(), ['Hello', fixedReply]);
- T27 app.test.js: removed or changed: assert.deepEqual(page.list(), ['Second', fixedReply]);
- T28 app.test.js: removed or changed: assert.deepEqual(page.list(), ['First', fixedReply]);
- T29 app.test.js: removed or changed: assert.deepEqual(page.list(), ['First', fixedReply, 'More', fixedReply]);
- T30 app.test.js: removed or changed: assert.deepEqual(page.list(), ['Second', fixedReply]);
- T31 app.test.js: removed or changed: assert.deepEqual(reloaded.list(), [title, fixedReply]);
- T32 app.test.js: removed or changed: assert.deepEqual(page.list(), ['First', fixedReply]);
- T33 app.test.js: removed or changed: assert.deepEqual(page.list(), ['First', fixedReply]);
- T34 app.test.js: removed or changed: assert.deepEqual(page.list(), ['First', fixedReply]);
- T35 app.test.js: removed or changed: assert.deepEqual(page.list(), ['Second', fixedReply, 'More', fixedReply]);
- T36 app.test.js: removed or changed: assert.deepEqual(page.list(), ['Second', fixedReply]);
- T37 app.test.js: removed or changed: assert.deepEqual(page.list(), ['Second', fixedReply]);
- T38 app.test.js: removed or changed: assert.deepEqual(page.list(), ['Second', fixedReply]);
- T39 app.test.js: removed or changed: assert.deepEqual(page.list(), ['Second', fixedReply]);
- T40 app.test.js: removed or changed: assert.deepEqual(page.list(), ['Second', fixedReply, 'More', fixedReply]);
- T41 app.test.js: 5 more removed or changed lines

Reviewer: ALLOWED BY
- T1, T8, T9, T22-T41: "becomes the text of a fake answer"
- T2, T3, T11-T14, T16, T17: "give Nova a fake Ollama"
- T4-T6: "becomes a test of the lines in the table above"
- T7: "reads the last line of the answer"
- T10: "the error is now the last line instead of status 500"
- T15: "also copies ollama.js, which server.js now needs"
- T18-T21: "gets the extra browser objects the page now uses"
