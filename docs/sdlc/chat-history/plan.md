# Plan: Saved chats with a sidebar

Approved together with the intent and spec. Changing any of the three cancels the approval, so progress goes in `progress.md`.

## Steps
1. **Add the store.** `store.js` exports `openStore(path)`, which creates the folder and the two tables (`chats`, `messages`) if they are missing, and offers list, get, add messages, rename, delete and close. A message and its reply are written in one transaction. The order comes from the newest message id, so no clock is involved. Add `store.js` to the `COPY` line in `Dockerfile`. Tests in `store.test.js` with an in-memory database: titles, order, rename, delete, ids not reused, and nothing saved when a write fails halfway. Covers C1, C2, E8.
2. **Add the routes.** `createApp(store)` uses an in-memory store when none is given, so existing tests keep working. `POST /api/chat` saves and returns the chat, and `/api/chats` and `/api/chats/<id>` are new. Check the `Host` and `Origin` headers on every `/api/` route. Tests: each route, and each refusal. Covers C1, C7, C8, E1 to E4, E7, E9.
3. **Keep the data.** `server.js` opens the store at `DB_PATH`, logs the real port, and closes the store on shutdown. The image gets a `/data` folder owned by `node`, and `compose.yaml` mounts the named volume `data` there. Tests: start `server.js` twice with port 0 and the same temporary file, and start it with a path that can't be opened. In `scripts/verify`, a new `history` check saves a chat in one container and reads it in the next. Covers C9, C10, E7.
4. **Keep the database files out of Git and the image.** Add `data/`, `*.db` and `*.db-*` to `.gitignore`, and the same for every folder to `.dockerignore`. In `scripts/verify`, make `verify-decoy.db` with its `-wal`, `-shm` and `-journal` files, in the project folder and in `data/`, before the build. A new `private-files` check then asks Git and searches the built image, without the volume. Clean up by exact name, so a real `data/nova.db` is never touched. See the check fail once with the ignore rules taken out and the `Dockerfile` copying everything, then put both back. Covers C13.
5. **Add the sidebar.** List the chats as links to `#<id>`, add the New chat button, open the chat named in the address, and ignore answers that arrive after another chat was opened. On narrow screens the sidebar sits above the messages. Tests with the page stand-in: list order, opening, New chat, reload, unknown chat, switching while waiting, HTML in a title. Covers C3 to C6, E1, E5, E6.
6. **Rename and delete from the sidebar.** A Rename and a Delete button beside each chat, using the browser's own `prompt` and `confirm` boxes. Tests: both actions, cancelling each, deleting the open chat, and a refused title. Covers C7, C8, E3.
7. **Fix the held Enter.** Ignore repeated Enter key events, and still stop them from adding a line break. Test: a held Enter sends once and shows no error. Covers C11.
8. **Update `CLAUDE.md`.** Describe the chat page, the history, `store.js`, `store.test.js`, `DB_PATH` and the volume, and warn that `docker compose down --volumes` deletes all chats. Covers C12.
9. **Check it in a real browser with Docker.** Go through C3 to C8 and C11, also in a narrow window. Then rebuild the container and check that the chats are still there. Note the result in `progress.md`.

## Files
- `store.js`: new, all the SQLite code
- `store.test.js`: new, its tests
- `app.js`: the routes, the sidebar and the Enter fix
- `app.test.js`: new tests, and the changes listed in the spec
- `server.js`: opens and closes the store
- `Dockerfile`: `store.js` in `COPY`, the `/data` folder and `DB_PATH`
- `compose.yaml`: the `data` volume
- `scripts/verify`: the `history` and `private-files` checks
- `.gitignore`, `.dockerignore`: the `data/` folder and the database files
- `CLAUDE.md`: the chat page and the history
- `docs/sdlc/chat-history/progress.md`: progress notes during the build

## Assumptions
- "Newest first" means the latest message, not when the chat was started.
- A new chat is saved with its first message, so pressing New chat never leaves empty chats behind.
- Deleting is permanent, so it asks first.
- Rename and delete use the browser's own dialog boxes. They are plain, but they work with a keyboard and a screen reader and need very little code.
- Automatic titles are at most 60 characters, and renamed ones at most 100.
- Blocking requests from other websites wasn't asked for. The chat-page plan left it for the AI feature, but it is needed now that private chats are stored.
- `npm start` and Docker keep separate databases.

## Risks
- `docker compose down --volumes` deletes every chat, and there is no backup. `CLAUDE.md` will say so.
- The database file isn't encrypted. Anyone who can read this computer's files or its Docker volumes can read the chats.
- The page tests use a stand-in, not a real browser. Step 9 is there to catch what they miss.
- The sidebar loads every chat title at once. That is fine for thousands of chats, but not for far more.
- Opening Nova through another host name, such as a proxy, will be refused by the new check on `/api/`.
