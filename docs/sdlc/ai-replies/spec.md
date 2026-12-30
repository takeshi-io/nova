# Spec: Real answers from Ollama

Nova asks Ollama's `POST /api/chat` for each answer and passes it on to the page while it is being written. The saved chats and the database tables stay as they are.

## How the page and Nova talk
`POST /api/chat` takes `{ "message", "chatId", "answerId" }`. `answerId` is new and optional: a text of 1 to 100 characters that the page makes up, so that it can stop this answer.

| When | Answer |
|---|---|
| The request is refused, or it goes wrong before the first text | JSON `{ "error": "..." }` with an error status, as before |
| Text arrives | Status 200, `application/x-ndjson`: one JSON object per line. First `{ "text": "..." }` for each new piece |
| The answer is saved | Last line: `{ "reply": "the whole answer", "chat": { "id", "title" }, "end": "done" }`. `end` is `length` when the answer reached its maximum, and `stopped` when it was stopped |
| It goes wrong after the first text | Last line: `{ "error": "..." }` |
| It is stopped before the first text | JSON `{ "stopped": true }` with status 200 |

`POST /api/chat/stop` with `{ "answerId": "..." }` stops that answer and returns `{ "stopped": true }`, or `false` when no such answer is running.

## Settings

| Variable | Default | With Docker |
|---|---|---|
| `OLLAMA_URL` | `http://localhost:11434` | `http://host.docker.internal:11434` |
| `OLLAMA_MODEL` | `qwen3.5:4b` | the same |
| `OLLAMA_NUM_CTX` (context length in tokens) | `8192` | the same |

## Acceptance criteria
Each one can be checked with a test.

- **C1.** When a message is accepted, then Nova sends it to the model at the set address and shows and saves the model's answer. The fixed reply is gone. A message and its answer are still saved together, once the answer has ended, or not at all.
- **C2.** When a setting is missing or empty, then its default from the table is used. `compose.yaml` passes all three settings on to the container. When the address isn't an `http` or `https` address, or the context length isn't a whole number of at least 2048, then Nova doesn't start and the error names the setting.
- **C3.** When Nova asks Ollama, then the request always has `think: false` and the set model and context length.
- **C4.** When Ollama sends thinking text anyway, then it is never sent to the page or saved. This covers Ollama's separate `thinking` field and a `<think>...</think>` block at the start of the answer, also when the tags arrive in pieces.
- **C5.** When an answer is requested, then its maximum length is a quarter of the context length, but at most 2048 tokens (about 1,500 English words). When it reaches the maximum, what was written is saved and the page says that the answer was cut off because it reached the maximum length.
- **C6.** When a chat has earlier messages, then they are sent along in order, before the new one, each marked as the person's or the model's.
- **C7.** When the messages don't fit in the context length minus the maximum answer, then the oldest are left out first, always a message together with its answer. The new message is always sent whole. Nothing is removed from the saved chat. Nova estimates the size as one token per 3 bytes, plus 8 per message.
- **C8.** When Ollama still says that it is too long, then Nova leaves out the older half of the earlier messages and asks again, until it fits. Nova sends `truncate: false`, so Ollama never cuts anything by itself. When the new message alone is too long, then the error says so.
- **C9.** When text arrives from the model, then the page shows it right away, below the person's message, and doesn't wait for the end. The page scrolls along, unless the person has scrolled up.
- **C10.** When an answer is being waited for or written, then a Stop button takes the place of Send. Pressing it ends the answer in Ollama too. What was written is kept and saved. If nothing was written yet, nothing is saved, no error is shown and the text is back in the box.
- **C11.** When there is no answer because of a problem, then the page shows the message below, the person's text is back in the box, the unfinished answer disappears and nothing is saved.

| Problem | Status | Message |
|---|---|---|
| Ollama can't be reached | 503 | "Nova can't reach Ollama. Check that it is running, then try again." |
| The model is missing | 503 | "Ollama doesn't have the model "NAME". Run "ollama pull NAME" in a terminal, then try again." |
| No new answer text for 2 minutes | 504 | "The answer took too long, so Nova stopped waiting. Try again." |
| The new message alone is too long for the model | 413 | "That message is too long for the model. Make it shorter, then try again." |
| Any other error from Ollama, an empty answer, or one that breaks off | 502 | "Ollama couldn't finish the answer. Try again." The reason goes to the server's log, without the chat's text |

- **C12.** When Ollama is slow, then the route waits. A test holds the reply back and checks that nothing is answered before it comes and that the full answer arrives after it.
- **C13.** When the tests or `scripts/verify` run, then they only use a fake Ollama. `createApp` has no address of its own, so only `server.js` can reach a real one. `scripts/verify` sets `OLLAMA_URL` to an address inside the container, where the fake one runs.
- **C14.** When Nova is told to stop (`SIGTERM` or `SIGINT`) while an answer is being written, then the answer ends as with the Stop button, what was written is saved, and Nova exits within 5 seconds.
- **C15.** `CLAUDE.md` and `README.md` describe the answers, the settings, and that Ollama has to run on the Mac with the model pulled.

## Edge cases
- **E1.** The person opens another chat while an answer is being written: it goes on, and is saved in the chat it belongs to. Its text never shows in another chat. When they come back before it ends, or the page loads the chat again after a rename or delete, the message and the text so far are shown and keep growing. A new chat that isn't saved yet can't be opened again until its answer has ended.
- **E2.** The page is closed or reloaded while an answer is being written: Nova stops it in Ollama and saves what was written. If nothing was written yet, nothing is saved.
- **E3.** The chat doesn't exist: status 404 before the model is asked. The chat is deleted while its answer is being written: the last line is the "no longer exists" error, nothing is saved and the text is back in the box.
- **E4.** The database fails when the answer is saved: the last line is the same database error as before, and the text is back in the box.
- **E5.** Stop is pressed just as the answer ends: the answer is saved as usual, once. An unknown `answerId` is not an error.
- **E6.** An `answerId` that isn't text of 1 to 100 characters, or that belongs to an answer still running: status 400. `/api/chat/stop` refuses other websites with 403, other methods with 405, and a missing or wrong `answerId` with 400.
- **E7.** Only thinking text arrives: it doesn't count as answer text, so the 2-minute limit still ends it.
- **E8.** HTML in an answer is shown as plain text and never runs, also while it is being written.
- **E9.** Text that is split in the middle of a letter or of a JSON line, between Ollama and Nova or between Nova and the page, arrives whole.
- **E10.** The box is empty and read-only while an answer is on its way, so text that comes back never overwrites anything.
- **E11.** Screen readers read an answer once it has ended, not each piece.

The earlier rules for messages stay: 400 for a blank or invalid one, 413 over 4,000 characters or 64 KB. They are checked before the model is asked.

## Not included
- Documents
- Formatting. Answers are plain text, so Markdown from the model shows as it is, for example `**bold**`
- Instructions to the model about its name or style
- Choosing the model or changing settings on the page
- Starting Ollama or pulling a model from Nova
- A "try again" button, changing a sent message, or several answers at once in one tab
- Marking a stopped or cut-off answer in the saved chat. The note about the maximum is gone after a reload

## Existing tests
All in `app.test.js`. The other checks stay. "Fixed reply" there becomes the text of a fake answer.
- "answers a chat message with the fixed reply": becomes a test of the lines in the table above, because the answer is no longer one JSON object.
- "answers with an error when the database fails, and keeps running": a new chat is saved after its answer, so the error is now the last line instead of status 500. Reading chats still gives 500.
- "uses the default database when DB_PATH is empty": also copies `ollama.js`, which `server.js` now needs.
- The helpers `startApp` and `startServer` give Nova a fake Ollama. `say` reads the last line of the answer. `openPage` gets the extra browser objects the page now uses.

## Sensitive
Yes. What people write is now sent to another program, and `scripts/verify`, `compose.yaml` and `Dockerfile` change, which are part of how the project is checked and run. The database tables don't change.
