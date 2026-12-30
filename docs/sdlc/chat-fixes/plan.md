# Plan: Four small fixes for saved chats

Approved together with the intent and spec. Changing any of the three cancels the approval, so progress goes in `progress.md`.

## Steps
Each page test is written first and must fail before its fix. All of them use the existing page stand-in and `holdBack`.

1. **Test a rename that SQLite refuses.** In `store.test.js`, use a temporary file and a second connection that is reading it, so the save is refused. Check that `rename` throws and the old name stays. This passes without a fix. Covers C5.
2. **Keep errors until the next action.** In the page script in `app.js`:
   - Add `openChat()`, which clears the error and calls `load()`. New chat, a click on the open chat and `hashchange` use it.
   - `load()` no longer clears the error at its start. At its end it shows its own error only if none is shown yet.
   - Sending clears the error when it starts, not when it succeeds. Rename and delete clear it once they are confirmed.

   Tests: a rename that fails to save shows the error, with a store whose `rename` throws, and again while a chat is loading and while a message is being sent. A send that fails while another chat is loading keeps its error, also when that chat fails to load. Opening a chat clears it. Covers C1, C3, E2.
3. **Open the new chat after its first message.** `openChat()` also counts how often the person opened a chat. When the answer arrives after the page loaded something else, the message started a new chat and the count hasn't changed, put the new chat's id in the address before loading. Tests: rename and delete another chat while the first message is sending. The same with New chat pressed as well, which stays on the empty chat. Covers C2, E1.
4. **Block sending to a chat that didn't load.** `load()` remembers whether the open chat failed with anything but a 404. The submit handler then shows "This chat didn't load, so nothing was sent. Click it in the list to try again." and stops. Tests: no request is made and the text stays, sending works after the chat loads, New chat still works, a failed reload after a rename blocks too, and a failed list alone doesn't. Covers C4, E3, E4, E5.
5. **Check it in a real browser.** Go through C1 to C4 with a separate server on a free port and a temporary database, never the real one. Note the result in `progress.md`.

## Files
- `app.js`: the page script only
- `app.test.js`: new tests for steps 2 to 4
- `store.test.js`: the new test for step 1
- `docs/sdlc/chat-fixes/progress.md`: progress notes during the build

## Assumptions
- The Send button stays clickable for a chat that didn't load, and explains why nothing was sent. A greyed-out button wouldn't say why.
- Errors now clear when a send, rename or delete starts instead of when it succeeds. Without this, a rename error would still vanish when a reply arrives.
- If the reload after a first message fails, the new chat stays open with that error, and C4 applies.

## Risks
- The page tests use a stand-in, not a real browser. Step 5 is there to catch what they miss.
- The page has one line for errors, so a newer error still replaces an older one.
