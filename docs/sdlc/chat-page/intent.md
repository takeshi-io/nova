# Simple chat page

## What
The home page becomes a simple chat page with a message box, a Send button and a list of messages. Sending a message calls `POST /api/chat` and shows the reply, which is a fixed text for now. Empty and very long messages are refused.

## Why
Nova is meant to be a chatbot, but its home page only shows a title. This puts the page and the API in place first, so the next feature can add the real AI by replacing only the reply code.

## Limits
- No AI, no database and no saved history yet.
- The code that makes the reply stays in one place, so it is easy to swap later.
- `/health` keeps working as it does now.
- The project rules in `CLAUDE.md` apply, including no npm dependencies and a test for every behaviour change.
