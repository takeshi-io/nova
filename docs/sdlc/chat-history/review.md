# Review: chat-history

Passed on 2026-12-30 11:54, for commit 902b1cc.

## Major: blocks the merge
None.

## Minor: noted
- store.js:74 - Suspected, the diff can't show it: rename runs UPDATE ... RETURNING through get() outside an explicit transaction, so SQLite commits when the statement is reset. If Node ignores an error at that point (for example a full disk), the API would answer 200 for a name that wasn't saved. An explicit transaction, as in add, would rule this out. No test covers a rename that fails while writing.
- app.js:191 - If someone renames or deletes another chat while the first message of a new chat is being sent, the reload raises view. The answer is then treated as belonging to a chat that is no longer shown, so the page stays on an empty new chat. The message is saved and appears in the sidebar, but isn't opened.
- app.js:146 - If a send fails while another chat is still loading, the end of that load overwrites the send's error. The text stays in the box, but the reason disappears.
- app.js:149 - After a chat fails to load for a reason other than 404, its message list is empty but sending is still allowed. A successful send clears the error and shows only the new message and reply, so the older messages look lost until the chat is opened again.

## Sensitive
it adds a database that stores what people write, adds the host and origin check on the API, and changes scripts/verify, Dockerfile, compose.yaml and CLAUDE.md

## Changes to existing tests
- T1 app.test.js: removed or changed: async function startApp(t) {
- T2 app.test.js: removed or changed: const server = createApp().listen(0, '127.0.0.1');
- T3 app.test.js: removed or changed: assert.deepEqual(await res.json(), { reply: fixedReply });
- T4 app.test.js: removed or changed: async function openPage(t) {
- T5 app.test.js: removed or changed: const { chat, message, messages, send, error } = elements;
- T6 app.test.js: removed or changed: runInNewContext(script, {
- T7 app.test.js: removed or changed: page.fetch = async () => Response.json({ reply: html });
- T8 app.test.js: removed or changed: answer(Response.json({ reply: 'Hi' }));

Reviewer: ALLOWED BY
- T1-T2: "The startApp helper can take a store"
- T3: "the answer now also contains chat, so the exact comparison includes it"
- T4-T6: "The openPage helper gets the extra browser objects the page now uses"
- T7-T8: "their pretend server answers gain the same chat part"
