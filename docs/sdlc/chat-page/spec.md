# Spec: Simple chat page

`POST /api/chat` takes JSON, `{ "message": "..." }`. It answers with JSON: `{ "reply": "..." }` when the message is accepted, or `{ "error": "..." }` when it is refused. The error is a short sentence the page can show as it is.

## Acceptance criteria
Each one can be checked with a test.

- **C1.** When someone opens `/`, then the page has the "Nova" heading, a labelled message box, a Send button and an empty list of messages.
- **C2.** When a valid message is sent to `POST /api/chat`, then the answer is status 200 with the fixed reply: "I can't answer questions yet, but your message arrived."
- **C3.** When the message is empty or only spaces and line breaks, then the answer is status 400 with an error.
- **C4.** When the message is longer than 4,000 characters, then the answer is status 413 with an error that names the limit. Exactly 4,000 is accepted. Length is JavaScript's `message.length`, counted before any trimming.
- **C5.** When someone sends a message on the page and it is accepted, then their message and the reply are added to the end of the list, in that order, and the message box is emptied.
- **C6.** When a message is refused or the server can't be reached, then the page shows an error, adds nothing to the list and keeps the text in the box. The error goes away on the next successful send.
- **C7.** When a message or reply contains HTML, then the page shows it as plain text and never runs it.
- **C8.** The reply text is made by one function, `reply(message)` in `app.js`. The route waits for its result, so a slower version can replace it without changing the route or the page.

## Edge cases
- **E1.** The body isn't valid JSON, or `message` is missing or isn't text: status 400 with an error.
- **E2.** The whole request body is over 64 KB (65,536 bytes): status 413 with the same error as C4. The server doesn't keep the extra data in memory.
- **E3.** Any method other than POST on `/api/chat`: status 405 with an `Allow: POST` header and an error.
- **E4.** The sender disconnects halfway through a request: the server keeps running and answers the next request.
- **E5.** Send is pressed again, or Enter is used, while a message is still being sent: the second one is ignored.
- **E6.** Enter sends the message. Shift+Enter adds a new line. Enter that confirms a word in an input method, such as for Japanese, doesn't send.

## Not included
- Real AI answers, or anything that reads documents
- A database or saved history. Reloading the page empties the list
- Sending earlier messages along with a new one
- Login, several chats, streaming replies or text formatting

## Existing tests
No existing test changes. `/health` and the "Nova" heading stay as they are.

## Sensitive
No. It touches no login, permissions, payments, personal data or database, and none of the project's own checks. Messages are not stored or logged.
