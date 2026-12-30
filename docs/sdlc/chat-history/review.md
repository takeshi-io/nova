# Review: chat-history

Failed on 2026-12-30 11:10, for commit 43e6ec6.

## Major: blocks the merge
- Existing tests were deleted, skipped or changed, and the approved spec does not ask for it. See the list below.

## Minor: noted
- server.js:7 - ?? only covers a missing DB_PATH. If it is set but empty, '' reaches SQLite, which normally opens a temporary database that is deleted on close. Nova would then run without keeping chats, against the intent of E7. Treat empty as unset, or stop with an error. The diff has no test for this.
- store.js:74 - rename runs UPDATE ... RETURNING through .get() outside an explicit transaction. SQLite can report a failed commit only when that statement is reset. If node:sqlite ignores that result, a rare commit failure would answer 200 without saving the name. The diff can't show whether it does. Using .run(), or a transaction as in add, avoids the question.
- app.js:146 - when a chat finishes loading, it overwrites the error text. If a send fails while another chat is still loading, its error disappears. The text stays in the box, but the user no longer sees why it wasn't sent.
- app.js:191 - view also goes up after a rename or delete, not only when another chat is opened. If someone sends the first message of a new chat and renames another chat before the reply arrives, the page stays on an empty new chat. The message is saved and listed in the sidebar, but not opened.
- app.js:177 - a send while a chat is loading is ignored without any sign to the user. The text is kept.
- scripts/verify:17 - the made-up files are only in the top folder and data/. The "in any folder" part of C13 is covered by the ignore patterns, but not proved. One made-up file in another subfolder would do it.
- scripts/verify:25 - cleanup runs docker compose down --volumes on whatever COMPOSE_PROJECT_NAME is already exported. That line isn't new, but the volume now holds chats. If the exported name is the real project's, running the check deletes them all. A name that is always specific to the check is safer.
- store.test.js:1 - the diff shows neither the npm test script nor the test step in scripts/verify. If either names app.test.js explicitly, this new file never runs there. Worth confirming.

## Sensitive
adds a database that stores what people write (possibly personal data), adds the check that refuses requests from other websites, and changes how the project is checked and run (scripts/verify, Dockerfile, .dockerignore, compose.yaml, CLAUDE.md)

## Changes to existing tests
- app.test.js: removed or changed: async function startApp(t) {
- app.test.js: removed or changed: const server = createApp().listen(0, '127.0.0.1');
- app.test.js: removed or changed: assert.deepEqual(await res.json(), { reply: fixedReply });
- app.test.js: removed or changed: async function openPage(t) {
- app.test.js: removed or changed: const { chat, message, messages, send, error } = elements;
- app.test.js: removed or changed: runInNewContext(script, {
- app.test.js: removed or changed: page.fetch = async () => Response.json({ reply: html });
- app.test.js: removed or changed: answer(Response.json({ reply: 'Hi' }));

Reviewer: ALLOWED BY the spec section "Existing tests" ("the answer now also contains chat, so the exact comparison includes it"; "their pretend server answers gain the same chat part"; "The startApp helper can take a store. The openPage helper gets the extra browser objects the page now uses, waits for the first load, and counts requests from then on.")
