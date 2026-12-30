# Review: chat-page

Passed on 2026-12-30 10:50, for commit 4f045e0.

## Major: blocks the merge
None.

## Minor: noted
- app.js:91 - The Enter handler does not check event.repeat. If someone holds Enter past the keyboard's repeat delay, the first press sends and empties the box, then a repeat sends the empty box. "Write a message first." then appears right after a successful send. Nothing is lost and the next send clears it. Ignoring repeated Enter events would avoid it.
- app.js:151 - The route does wait for reply(message), as C8 asks, but no test proves it. reply is synchronous and not exported, so removing the await would leave every test passing (nearest test: app.test.js:45).
- app.test.js:102 - The 64 KB test checks the status and error, but not the E2 rule that extra data is not kept in memory. The code at app.js:122-123 does drop it. A later change that buffers everything would not be caught.

## Sensitive
No.
