# Four small fixes for saved chats

## What
- A rename that fails to save shows an error.
- A new chat opens once its first message is saved, even if another chat was renamed or deleted while it was sending.
- A send error stays visible while another chat is loading.
- Nothing can be sent to a chat that failed to load, until it loads properly.

## Why
The review of the saved chats noted these four as minor. In each one the page hides what really happened: an error disappears, a new chat seems lost, or older messages seem to be gone.

## Limits
- Each fix comes with a test.
- Nothing else changes.
- The project rules in `CLAUDE.md` apply.
