# Review: chat-history

Failed on 2026-12-30 11:08, for commit 09c588b.

## Major: blocks the merge
- app.js:205 - Clicking a chat again after it failed to load does nothing, which breaks C4. Chats load only on hashchange, and the sidebar entry is a plain #id link (app.js:96). After a failed load (server unreachable, or a 500 from the database) the address stays #1, the chat is marked open and the message list is empty. The error says "Try again", but a click on that chat leaves the address unchanged, so the browser fires no hashchange and sends no request. The user sees a saved chat as empty until they reload the page or open another chat first. A message sent in that state is added to the chat but shown without the earlier messages. The test for this case hides the bug: app.test.js:660 retries with page.go('#1'), and that stand-in always calls the hashchange listener, even when the address is the same. Fix: load again when the link of the already open chat is clicked, and make the stand-in fire hashchange only when the address changes.

## Minor: noted
- server.js:7 - ?? lets an empty DB_PATH through. SQLite treats an empty file name as a private temporary database, so the server would start normally and lose every chat when it stops. E7 wants it to stop rather than run without saving. Use the default or refuse an empty value. I worked this out from SQLite's documented behaviour and did not run it.
- app.js:186 - view also goes up when a chat is renamed or deleted, because both call load(). If someone sends the first message of a new chat and renames or deletes another chat before the reply arrives, the new chat is saved and listed but not opened, and the page stays empty. This is unlikely while the reply is instant, but will matter with slow replies.
- app.js:141 - If a send fails while another chat is still loading, the end of that load clears the send error. The text stays in the box, but the reason disappears.
- app.test.js:134 - The older test "keeps running when a sender disconnects halfway" sits just above this line, and the diff doesn't show the Host it sends. If it isn't a local name, the new 403 check answers before the body is read, and the test no longer covers a disconnect while reading. Worth checking.
- store.test.js:1 - The diff doesn't show the npm test script or the test step in scripts/verify. Check that both run this new file and not only app.test.js.
- server.js:7 - No test covers the default data/nova.db path from C9. The restart test always sets DB_PATH.

## Sensitive
it adds a database that stores what people write (possibly personal data), adds the access check on /api/, and changes scripts/verify, Dockerfile, compose.yaml, .dockerignore and CLAUDE.md

## Changes to existing tests
- app.test.js: removed or changed: async function startApp(t) {
- app.test.js: removed or changed: const server = createApp().listen(0, '127.0.0.1');
- app.test.js: removed or changed: assert.deepEqual(await res.json(), { reply: fixedReply });
- app.test.js: removed or changed: async function openPage(t) {
- app.test.js: removed or changed: const { chat, message, messages, send, error } = elements;
- app.test.js: removed or changed: runInNewContext(script, {
- app.test.js: removed or changed: page.fetch = async () => Response.json({ reply: html });
- app.test.js: removed or changed: answer(Response.json({ reply: 'Hi' }));

Reviewer: ALLOWED BY the spec section "Existing tests" (the chat part in the exact comparison and pretend answers, the held Enter check, and the startApp and openPage helpers)
