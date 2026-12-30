# Review: chat-fixes

Passed on 2026-12-30 12:05, for commit a494d30.

## Major: blocks the merge
None.

## Minor: noted
- app.js:195 - The error always says "Click it in the list to try again". If the page is first opened on a chat's address and both the chat and the list of chats fail to load, the sidebar has nothing to click (chats = saved.chats ?? chats, app.js:160). The person must reload the page, and the message doesn't say so. Wording that also mentions reloading would cover this.
- app.test.js:891 - E2 is tested only for a failed send. No test covers a failed rename while a chat is loading that then fails to load too. No test tries to send after E2 to confirm that the C4 message appears. From the diff, the code should handle both, but finishChange is not shown, so I could not follow the rename case all the way.

## Sensitive
No.
