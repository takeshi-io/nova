# Plan: Simple chat page

Approved together with the intent and spec. Changing any of the three cancels the approval, so progress goes in `progress.md`.

## Steps
1. **Add the route with the fixed reply.** Add `reply(message)` and `POST /api/chat` to `app.js`, waiting for `reply` with `await`. Test: a valid message gets status 200 and the fixed reply, and other methods get 405. Covers C2, C8, E3.
2. **Refuse bad messages.** Check the JSON, the blank message, the 4,000-character limit and the 64 KB body limit. Past 64 KB, keep reading but throw the data away, then answer: stopping early would cut the connection before the sender sees the error. If reading fails, close only that connection. Tests: one for each refusal, exactly 4,000 characters accepted, and a sender that disconnects halfway. Covers C3, C4, E1, E2, E4.
3. **Build the chat page.** Replace the page in `app.js` with the heading, list, error line, labelled message box and Send button, plus a small amount of CSS. Test: the served page contains each part. Covers C1.
4. **Make the page send messages.** Add the script to the page. It writes text with `textContent` only. All refusals come from the server, so the rules live in one place. Tests: take the script from the served page and run it with `node:vm`, using a small stand-in for the browser's page objects. Cover a successful send, a refusal, an unreachable server, HTML in a message, a second send while waiting, and the Enter keys. Covers C5, C6, C7, E5, E6.
5. **Check it in a real browser.** Send a message, send a blank one, send one that is too long and send one with HTML. Note the result in `progress.md`.

## Files
- `app.js`: the reply function, the route and the chat page
- `app.test.js`: new tests. The existing test stays as it is
- `docs/sdlc/chat-page/progress.md`: progress notes during the build

## Assumptions
- "Very long" means more than 4,000 characters.
- The reply function stays in `app.js` instead of a new file. This is the smallest change, and it leaves the `Dockerfile` alone.
- The message appears in the list once the server accepts it, together with the reply.
- A message that is too long is refused with an error. It isn't cut short, so nobody loses text without noticing.
- Enter sends, and Shift+Enter adds a new line.
- The wording of the fixed reply can be anything short that makes clear there is no AI yet.

## Risks
- The page tests use a stand-in, not a real browser, so a browser-only problem could slip through. Step 5 is there to catch it.
- Other websites open in the same browser could send requests to `/api/chat`. That is harmless with a fixed reply, but the AI feature should block it before replies cost money or use private documents.
