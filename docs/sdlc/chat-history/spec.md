# Spec: Saved chats with a sidebar

Chats are stored in one SQLite file, using Node's built-in `node:sqlite`. Every answer below is JSON. A refusal is `{ "error": "..." }`, a short sentence the page can show as it is.

| Request | Answer |
|---|---|
| `POST /api/chat` with `{ "message": "...", "chatId": 12 }` | `{ "reply": "...", "chat": { "id": 12, "title": "..." } }`. Without `chatId`, or with `null`, it starts a new chat |
| `GET /api/chats` | `{ "chats": [{ "id", "title" }] }`, newest first |
| `GET /api/chats/12` | `{ "id", "title", "messages": [{ "sender": "you" or "nova", "text" }] }`, oldest message first |
| `PATCH /api/chats/12` with `{ "title": "..." }` | `{ "id", "title" }` |
| `DELETE /api/chats/12` | `{ "id": 12 }` |

"Newest first" means the chat with the latest message is on top. Renaming a chat doesn't move it.

## Acceptance criteria
Each one can be checked with a test.

- **C1.** When a message is accepted without a `chatId`, then a new chat is saved with that message and its reply. With a `chatId`, both are added to the end of that chat. A message and its reply are saved together or not at all.
- **C2.** When a chat is created, then its title is its first message on one line: spaces and line breaks become single spaces, and anything past 60 characters is cut and ends with "…". A cut never splits an emoji made of one code point.
- **C3.** When the page opens, then a sidebar lists all saved chats, newest first, with a New chat button. After a send, that chat is on top without a reload.
- **C4.** When someone clicks a chat, then its messages replace the ones shown, in order, and the sidebar marks it as the open one. New messages go to that chat.
- **C5.** When someone presses New chat, then the message list is empty and no chat is marked as open. The chat is saved, and appears in the sidebar, once its first message is accepted.
- **C6.** When the page is reloaded, then the chat that was open is open again. The open chat is in the page address as `#12`, so the browser's Back button and two tabs with different chats also work.
- **C7.** When someone renames a chat, then the new title is saved and shown in the sidebar. Spaces around it are removed. Cancelling changes nothing.
- **C8.** When someone deletes a chat and confirms, then the chat and its messages are removed from the database and the sidebar. If it was the open chat, the page goes to an empty new chat. Cancelling changes nothing.
- **C9.** When the server stops and starts again with the same database file, then all chats are still there. `DB_PATH` sets the file, and the default is `data/nova.db` in the project folder.
- **C10.** When the container is replaced by a new one, then all chats are still there, because the file is on a named Docker volume. `scripts/verify` checks this with two containers, one after the other.
- **C11.** When Enter is held down, then only the first press sends. The repeats send nothing, add no line break and show no error. Shift+Enter still adds lines while held.
- **C12.** `CLAUDE.md` describes the chat page, the history, where the data is and how it could be lost.
- **C13.** When there are database files in the project folder, then Git doesn't offer to add them and the Docker image doesn't contain them. This covers the whole `data/` folder, and any file ending in `.db`, `.db-wal`, `.db-shm` or `.db-journal` in any folder. `.gitignore` and `.dockerignore` both list them, and the `Dockerfile` copies only named files. `scripts/verify` proves it with made-up database files: it creates them before the build, fails if Git tracks or would add any database file, fails if the built image contains one, and removes only its own files at the end.
- **C14.** When `DB_PATH` is set but empty, then Nova uses the default location from C9, the same as when it isn't set. Without this, SQLite would use a temporary database and the chats would be lost when Nova stops.
- **C15.** When the Compose project name doesn't end in `-verify`, then `scripts/verify` fails with an error that shows the name, and never runs `docker compose down`. It looks at the name twice: before the checks start, where it stops before it makes any file or runs any container, and again at the clean-up, where it still removes its own made-up files. Without a name it uses `nova-verify`, as before.
- **C16.** When `compose.yaml` gives the chat volume a fixed name, then `scripts/verify` fails before it makes any file, runs any container or cleans up. `compose.yaml` has no such name, so each project has its own volume: `nova_data` for the real one and `nova-verify_data` for the checks. The check asks Compose for the volume's name in both projects, and each must be the project's name followed by `_data`. This also catches a volume marked `external`, and the name `nova-verify_data`, which looks right to the checks but would make the real project use the volume they delete.

`scripts/verify` proves C15 and C16 itself, in a check called `clean-up`. It runs copies of itself in a temporary folder with a stand-in for `docker` that can't delete anything.

## Edge cases
- **E1.** The chat doesn't exist, for example because another tab deleted it: opening, renaming, deleting or sending to it gets status 404 with an error. A refused send keeps the text in the box. An address with an unknown chat shows the error and an empty new chat.
- **E2.** `chatId` is present but isn't a positive whole number or `null`: status 400 with an error.
- **E3.** A new title that is blank, missing or not text gets status 400. One over 100 characters after trimming gets status 413 with an error that names the limit. The old title stays.
- **E4.** Another method on `/api/chats` or `/api/chats/12`: status 405 with an `Allow` header and an error.
- **E5.** Someone opens another chat, or presses New chat, while a message is being sent: the message and reply are saved in the chat they were sent to and don't appear in the one now shown. When two chats are clicked quickly, the last one clicked is shown.
- **E6.** A title or message with HTML is shown as plain text and never runs.
- **E7.** The database can't be read or written while running: status 500 with an error, and the server keeps running. The page shows the error and keeps the text. If the file can't be opened at the start, the server stops with an error instead of running without saving.
- **E8.** Ids of deleted chats are never used again, so an old tab can't write into a different chat.
- **E9.** Requests to `/api/...` from other websites get status 403: the `Host` name must be `localhost`, `127.0.0.1` or `[::1]`, and an `Origin` header, when present, must match that host. Without this, any website open in the browser could add to the saved chats or, with a DNS trick, read them.

The earlier rules for `POST /api/chat` stay: 400 for a blank or invalid message, 413 over 4,000 characters or 64 KB, 405 for other methods.

## Not included
- Login, search or folders
- Real AI answers. The fixed reply stays, made only by `reply(message)` in `app.js`
- Undo for a deleted chat, export or backup
- Live updates between tabs. Another tab shows changes after a reload
- Keeping a database out of Git if `DB_PATH` puts it in the project under another ending, such as `.sqlite`
- Moving chats between `npm start` and Docker. Each has its own database

## Existing tests
All in `app.test.js`. No check is removed or made weaker.
- "answers a chat message with the fixed reply": the answer now also contains `chat`, so the exact comparison includes it.
- "the page shows HTML as plain text" and "the page ignores a second send while one is waiting": their pretend server answers gain the same `chat` part.
- "Enter sends, but not with Shift or while an input method is in use": gains a check for a held Enter.
- The `startApp` helper can take a store. The `openPage` helper gets the extra browser objects the page now uses, waits for the first load, and counts requests from then on.

## Sensitive
Yes. It adds a database and stores what people write, which can be personal. It also changes `CLAUDE.md`, `.dockerignore`, `Dockerfile`, `compose.yaml` and `scripts/verify`, which are part of how the project is checked and run.
