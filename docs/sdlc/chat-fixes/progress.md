# Progress: Four small fixes for saved chats

## Done
1. A test for a rename that SQLite refuses. As the spec says, it passes without a fix.
2. Errors stay until the person does something next
3. A new chat opens after its first message, even if another chat was renamed or deleted meanwhile
4. Nothing is sent to a chat that didn't load
5. Checked in a real browser (Chromium) with `node server.js` on a free port and a temporary database. Failed and slow answers were made up in the page. C1 to C4 all worked, C1 both while a chat was loading and while a message was being sent, C2 with a rename and with a delete.

Each page test failed before its fix, except two that guard what already worked: an error goes away when a rename or delete is confirmed, and sending works when only the list of chats fails to load.

## Next
`sdlc verify` passes. Next is the review, then the pull request.

## Small assumptions
- An error about a chat that didn't load follows the same rule as the others. If the page then loads that chat again by itself, because a message or a rename finished, the old error stays until the next action.

## Noticed, not changed
- If the chat and the list both fail when the page is first opened, the list is empty, so "Click it in the list to try again" can't be followed. Reloading the page works.
