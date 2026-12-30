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

Added after the second review. Steps 1 to 9 are built and stay as they are.

10. **Treat an empty `DB_PATH` as not set.** In `server.js`, use the default location for an empty value too. Test in `app.test.js`: copy `package.json`, `app.js`, `server.js` and `store.js` to a temporary folder, start that `server.js` with an empty `DB_PATH`, save a chat, and check that `data/nova.db` appears there and the chat survives a restart. The copy is needed because the default is next to `server.js`, and a test must never open the real database. Covers C14.
11. **Refuse other project names in `scripts/verify`.** One small function checks that the name ends in `-verify`. Call it before the clean-up is switched on and before any made-up file or `docker` command, and again in the clean-up, right before `docker compose down --volumes`. A refused clean-up still removes the made-up files, and makes the run fail even if every check passed. Covers C15.
12. **Refuse a fixed name for the chat volume.** Also before the clean-up is switched on, read the volume's name from `docker compose config`, once for the checks' project and once without `COMPOSE_PROJECT_NAME`, which gives the real one. Stop unless each is the project's name followed by `_data`, or if there is no `data` volume. `docker compose config` only reads the file. Add a comment in `compose.yaml` that says why the volume has no `name:`. Covers C16.
13. **Prove steps 11 and 12.** Add a `clean-up` check to `scripts/verify`, before the others. It runs copies of the script and `compose.yaml` in a temporary folder. The stand-in for `docker` passes only `config` on to the real one, writes down every other command and answers it with a failure. The copies' output is kept back, so their `::sdlc::` lines don't confuse the plugin. The cases:
    - The name `nova`: it fails with no `docker` command and no made-up files.
    - A copy changed so that the name becomes `nova` after the checks start: it fails, never runs `down`, and removes the made-up files.
    - The volume named `nova_data`, then `nova-verify_data`, then marked `external`: each fails, and only `config` was run.
    - The name `nova-verify` and no changes: it does reach `down`, which shows that the other cases would notice one.

    It is in `scripts/verify` and not in `npm test` because the tests run inside the image, which has no Bash, Git or Docker. Covers C15, C16.
14. **Update `CLAUDE.md`.** Say that an empty `DB_PATH` uses the default, that `scripts/verify` only accepts project names ending in `-verify`, and that the chat volume must not get a fixed `name:`. Covers C12.

## Files
- `store.js`: new, all the SQLite code
- `store.test.js`: new, its tests
- `app.js`: the routes, the sidebar and the Enter fix
- `app.test.js`: new tests, and the changes listed in the spec
- `server.js`: opens and closes the store, and the default for an empty `DB_PATH`
- `Dockerfile`: `store.js` in `COPY`, the `/data` folder and `DB_PATH`
- `compose.yaml`: the `data` volume, and a comment on why it has no fixed name
- `scripts/verify`: the `history`, `private-files` and `clean-up` checks, and the refusal of other project names and of a fixed volume name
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
- In Docker the default location can't be written, so an empty `DB_PATH` there stops Nova with an error (E7). `compose.yaml` doesn't set `DB_PATH`, so this takes a change by hand.

## Risks
- `docker compose down --volumes` deletes every chat, and there is no backup. `CLAUDE.md` will say so.
- The database file isn't encrypted. Anyone who can read this computer's files or its Docker volumes can read the chats.
- The page tests use a stand-in, not a real browser. Step 9 is there to catch what they miss.
- The sidebar loads every chat title at once. That is fine for thousands of chats, but not for far more.
- Opening Nova through another host name, such as a proxy, will be refused by the new check on `/api/`.
