# Plan: Real answers from Ollama

Approved together with the intent and spec. Changing any of the three cancels the approval, so progress goes in `progress.md`.

## Steps
Each test is written first and must fail before its change.

1. **Make a fake Ollama.** `fake-ollama.js` is a small HTTP server that answers `POST /api/chat` like the real one, writes down the requests, and can be told to be slow, fail, think, break off or split its text badly. Started directly, it listens on a given port for `scripts/verify`. The tests of step 2 prove it.
2. **Talk to Ollama.** `ollama.js` has all the Ollama code:
   - `readSettings(env)` checks the three settings and fills in the defaults.
   - `createAnswerer(settings)` returns `answer(messages, signal)`, which gives the text piece by piece, then how it ended. It picks the messages that fit, removes thinking text, keeps the time limit and turns each problem into an error with a status and a message. Tests can set a shorter time limit.

   Tests in `ollama.test.js`: defaults and bad settings, the request that is sent, the order of messages, leaving out the oldest, asking again when it is still too long, both kinds of thinking text, every problem in the C11 table, split text, and that stopping closes the connection to Ollama. Covers C2 to C8, C11, E7, E9.
3. **Stream the route.** `createApp(store, answer, stopping)` replaces `reply(message)`. `POST /api/chat` checks the chat, reads its messages, sends each piece on and saves at the end. Add `POST /api/chat/stop`. A dropped connection ends the answer like Stop does. Tests: the lines, the slow reply, stopping before and after the first text, a dropped connection, a chat deleted meanwhile, a database error, and the refusals. Covers C1, C10, C12, E2 to E6.
4. **Connect `server.js`.** Read the settings, create the real `answer`, and end running answers before closing the store. Add `ollama.js` to `COPY` in `Dockerfile`. Tests start the real `server.js` with the fake Ollama: an answer, a bad setting, and a stop in the middle of an answer. Covers C1, C2, C14.
5. **Show it on the page.** Show the message and the growing answer, swap Send and Stop, put the text back after a problem, show the note about the maximum, and draw the unfinished answer again when its chat is loaded again. Tests with the page stand-in: text before the end, Stop before and after the first text, each way of ending, switching chats and back, a rename meanwhile, HTML, and scrolling. Covers C5, C9 to C11, E1, E8 to E11.
6. **Docker and verify.** `compose.yaml` passes the settings on, with the Docker address as default. `scripts/verify` sets `OLLAMA_URL` to `http://127.0.0.1:11434`, which inside a container is the container itself. The `history` check mounts `fake-ollama.js`, starts it there and also looks for its answer in the saved chat. A new `settings` check reads `docker compose config` without that variable and looks for the Docker address. Covers C2, C13.
7. **Update `CLAUDE.md` and `README.md`.** Covers C15.
8. **Check it for real, by hand.** In a real browser, with a temporary database, a free port and the real Ollama: a long answer, a follow-up question, Stop, a wrong model name, and an address where nothing listens. Then once from a container with its own Compose project name, to prove that it reaches Ollama on the Mac. The person's own Ollama is never stopped. Note the result in `progress.md`. This is not part of the tests or `scripts/verify`.

## Files
- `ollama.js`: new, all the Ollama code and its settings
- `ollama.test.js`: new, its tests
- `fake-ollama.js`: new, only for the tests and `scripts/verify`, so it isn't in the image
- `app.js`: the route, Stop and the page
- `app.test.js`: new tests, and the changes listed in the spec
- `server.js`: the settings and the shutdown
- `Dockerfile`: `ollama.js` in `COPY`
- `compose.yaml`: the three settings
- `scripts/verify`: the fake Ollama and the `settings` check
- `CLAUDE.md`, `README.md`: the answers and the settings
- `docs/sdlc/ai-replies/progress.md`: progress notes during the build

## Assumptions
- Stop keeps what was written. A problem doesn't: the text goes back in the box, so sending again doesn't leave half an answer in the chat.
- "Too long" means 2 minutes without new answer text. Loading the model took about 3 seconds here, but a bigger model or a slower Mac needs more.
- The maximum answer and the 2 minutes are fixed in the code, because only the address, model and context length were asked for.
- The context length setting is called `OLLAMA_NUM_CTX`, after Ollama's own `num_ctx`. `OLLAMA_CONTEXT_LENGTH` is already a setting of Ollama itself.
- Closing the page stops the answer, so that the Mac doesn't keep working for nobody.
- Nova doesn't contact Ollama when it starts, so it also starts when Ollama is off.

## Risks
- The size of a chat is an estimate. Measured with `qwen3.5:4b`, a token was 4.7 bytes of English, 2.7 of code and 3.1 of Sinhala, but 1.0 of digits and 1.6 of emoji. A chat full of digits or emoji can leave less room for the answer, which then ends early with the note about the maximum. C8 catches the rest.
- The fake can differ from the real Ollama, now or after an update. It copies what Ollama 0.34.3 answered on this Mac, and step 8 compares them once more.
- The model can be wrong and sound sure.
- The chats go wherever `OLLAMA_URL` points. With another computer's address they leave this Mac, without encryption for `http`. Ollama's cloud models also send them out. `CLAUDE.md` will say so.
- The page tests use a stand-in, not a real browser. Step 8 is there to catch what they miss.
