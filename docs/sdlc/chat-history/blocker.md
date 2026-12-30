# Blocked: chat-history

Saved 2026-12-30 11:11.

## Why
The feature is built and the project checks pass, but the second review is recorded as failed for a reason the code can not fix. The reviewer found nothing that blocks the merge and wrote PASS. It also said the changes to existing tests are allowed by the spec section Existing tests, which lists them. The step of the sdlc plugin that saves the verdict accepts that only as a criterion number or as one exact quote from the spec. The reviewer joined three quotes, so the text did not match and the pass was recorded as a fail. Tried so far: the first review found one real bug, that clicking a chat again after it failed to load did nothing. It is fixed, with a test. The changed test lines were compared with the spec, and it lists all of them, so undoing them would go against the spec. The review was not repeated in the hope of better wording. To decide: either continue as it is, which allows a new review that may stop the same way, or first change the plugin so that it accepts several exact quotes or tells the reviewer to give only one.

## Where it stands
- Branch `feature/chat-history`, last commit: 90828f3 Save the second review of chat-history
- Code failures so far: 0
- Everything is committed on the branch

## To continue
Decide what should change, then type:

    /sdlc:build chat-history
