# Real answers from Ollama

## What
- Nova answers with a real AI model instead of the fixed reply. The model runs in Ollama on the same Mac.
- The answer appears while it is being written, with a Stop button. Nova follows the conversation, because it also gets the earlier messages in the chat.
- When there is no answer, because Ollama is off, the model is missing or it takes too long, a clear message says so and the person's text stays in the box.

## Why
Nova has a chat page and saved chats, but every message gets the same reply. Real answers make it a chatbot, and they are needed before it can answer questions about documents.

## Limits
- Ollama runs on the Mac, not in Docker. Nova in Docker reaches it at `http://host.docker.internal:11434`, and `npm start` uses `http://localhost:11434`.
- The address, the model and the context length are settings. The defaults for the last two are `qwen3.5:4b` and 8192.
- The model's thinking is always off, because it can loop for minutes on a simple question. Thinking text is never shown in the chat.
- An answer has a maximum length.
- When a chat is too long for the model, the oldest messages are left out first.
- A test proves that the route waits for a slow reply.
- Tests and `scripts/verify` use a fake Ollama, never the real one.
- No documents yet.
- The project rules in `CLAUDE.md` apply.
