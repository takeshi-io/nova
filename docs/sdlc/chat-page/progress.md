# Progress: Simple chat page

## Done
1. The `POST /api/chat` route with the fixed reply
2. Refusals: blank, too long, not a JSON message, over 64 KB, and a sender that disconnects
3. The chat page
4. Sending messages from the page
5. Checked in a real browser (Chromium): a normal message with two lines, HTML shown as plain text, a blank message and one with 4,001 characters. Both refusals kept the text and added nothing to the list. A long list scrolls to the newest message.

## Next
`sdlc verify`, the review, then the pull request.

## Small assumptions
- The message box is read-only while a message is being sent, so nothing typed meanwhile is lost when the box is emptied.
- The test helper closes open connections at the end, so a request that never gets an answer fails the test instead of hanging the run.

## Noticed, not changed
- `CLAUDE.md` still describes Nova as "only a web server with a page and a health check".
- The AI feature should block requests to `/api/chat` from other websites, as the plan's risks say.
