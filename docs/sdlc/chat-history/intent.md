# Saved chats with a sidebar

## What
Chats are saved, the way Claude does it. A sidebar lists past chats with the newest first and has a New chat button. Clicking a chat opens its messages, and reloading the page keeps the chat that was open. Each chat is named from its first message, and can be renamed or deleted.

Two small things come along:
- Holding Enter no longer shows "Write a message first." after a successful send.
- `CLAUDE.md` describes the chat page and the history.

## Why
Today, reloading the page loses the whole conversation, and there is only ever one. People need to come back to earlier chats and keep separate topics apart.

## Limits
- Everything is stored in SQLite, and the data survives rebuilding the container.
- No login, search or folders.
- Replies stay the fixed text for now. The code that makes them stays in one place.
- `/health` keeps working as it does now, and Nova stays reachable from this computer only.
- The project rules in `CLAUDE.md` apply, including no npm dependencies and a test for every behaviour change.
