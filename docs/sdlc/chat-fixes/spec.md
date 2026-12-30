# Spec: Four small fixes for saved chats

All four are in the chat page. The API, its answers and the database stay as they are.

One rule covers the errors: **an error stays until the person does something next** (opens a chat, sends, or confirms a rename or delete). It no longer disappears because something that was already running finishes.

A chat is "opened" when the person clicks it, presses New chat, or changes the address, for example with Back. The page also loads the open chat again by itself after a rename or delete. That doesn't count as opening.

## Acceptance criteria
Each one can be checked with a test.

- **C1.** When a rename can't be saved, then the page shows the error and the sidebar keeps the old name. The error stays when a chat that was loading, or a message that was being sent, finishes after it.
- **C2.** When the first message of a new chat is being sent and another chat is renamed or deleted meanwhile, then the new chat opens once the message is accepted: its message and reply are shown, the sidebar marks it, its id is in the address, and the message box is empty.
- **C3.** When a send fails while another chat is loading, then its error is still shown after that chat has loaded. The text stays in the box.
- **C4.** When a chat failed to load for any reason other than no longer existing, then sending to it sends nothing, keeps the text and shows an error that says the chat didn't load and how to try again. Once the chat loads properly, sending works and the older messages are shown.
- **C5.** When SQLite refuses to save a rename, then `store.rename` throws and the old name stays.

## Edge cases
- **E1.** The person opens another chat, or presses New chat, while the first message of a new chat is being sent: the page stays on what they opened, as it does now, even if they also rename or delete a chat meanwhile.
- **E2.** A send or rename fails while a chat is loading, and that chat then fails to load too: the first error stays, because it is about what the person did. C4 still explains the missing chat when they try to send.
- **E3.** A chat fails to load, and the person presses New chat or opens another chat: sending works there.
- **E4.** The chat loads but the list of chats doesn't: the error is shown, and sending still works, as it does now.
- **E5.** The page loads the open chat again by itself, after a rename or delete, and that fails: C4 applies to it too.

## Not included
- Keeping an error after the person does something next. Opening a chat still clears it, as it does now.
- Showing two errors at once
- Trying again automatically when a chat fails to load
- Any change to `store.js`. The review suspected that a rename could fail and still be reported as saved. That was tried with a refused save, and SQLite's error does come through, so C5 only adds the missing test.

## Existing tests
No existing test changes.

## Sensitive
No. It changes only how the page shows errors and which chat it opens. The database, the API and the project's own checks stay the same.
