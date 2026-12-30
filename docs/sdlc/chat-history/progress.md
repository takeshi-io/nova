# Progress: Saved chats with a sidebar

## Done
1. The store in `store.js`
2. The routes, and the refusal of requests from other websites
3. The database file, the Docker volume and the `history` check
4. Database files stay out of Git and the image, with the `private-files` check. Its commands were run by hand with the protections removed and listed all 8 made-up files, both in Git and in the image. With only `.dockerignore` back, even an image that copies everything had none.
5. The sidebar: list, open, New chat, reload, Back
6. Rename and delete
7. The held Enter
8. `CLAUDE.md`
9. Checked in a real browser (Chromium) with Docker, in a separate Compose project on another port: sending, HTML as plain text, a held Enter, New chat, opening a chat, reload, Back, rename, cancelled and confirmed delete, a long list, a narrow window, light and dark. The chats were still there after the container was rebuilt and replaced.

10. After the first review: clicking the open chat loads it again, for when the last try failed. The stand-in in the page tests now ignores an unchanged address, like a browser. A new test covers a page that disconnects halfway, because the older one uses the host name `nova`, which the new check refuses first.

The blocker is solved: the sdlc plugin now accepts several reasons for changed tests, when each is listed with the changes it covers. After the second review, steps 10 to 14 were added to the plan:

- Step 10: an empty `DB_PATH` uses the default location.
- Steps 11 to 13: `scripts/verify` refuses other project names and a fixed volume name. Its new `clean-up` check failed first without the protections: with the name `nova` it reached `docker compose down --volumes`, on the stand-in for `docker`. That is the one code failure on record.
- Step 14: `CLAUDE.md`.

## Next
`sdlc verify` passes. Next is the review, then the pull request.

## Small assumptions
- The buttons beside each chat are the symbols ✎ and ✕, named "Rename ..." and "Delete ..." for screen readers and on hover.
- The 100-character limit for names counts an emoji as one character, like the automatic names.
- An address whose chat can't be loaded because the server is down keeps the chat, so a later reload works. Only a chat that no longer exists is dropped.

## Not checked
- The look of the browser's own Rename and Delete boxes. The browser used for the check may not show them, so a script gave the answers.
