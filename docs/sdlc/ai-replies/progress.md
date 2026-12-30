# Progress: Real answers from Ollama

## Done
1. The fake Ollama
2. `ollama.js` with the settings, the request and every problem
3. The route sends the answer piece by piece, and `/api/chat/stop` stops it
4. `server.js` uses the settings and saves running answers when it stops
5. The page shows the growing answer, with Stop
6. Docker passes the settings on, and `scripts/verify` uses the fake Ollama
7. `CLAUDE.md` and `README.md`
8. Checked by hand with Ollama 0.34.3 and `qwen3.5:4b`, in Chromium, with `node server.js` on free ports and temporary databases:
   - a 2,700-letter answer that grew on the page, and a follow-up question that needed the earlier message
   - Stop with a click, Stop from another chat, and a reload in the middle. Each kept what was written.
   - a missing model, in the browser. An address where nothing listens, only with a request to the route.
   - with `ollama.js` alone: a chat full of digits, where Nova had to ask again with fewer messages. One message that is too long. An answer that reached its maximum.

## Not done
- **The check from a container with the real Ollama** (the last part of step 8). The Docker guard refused `docker compose -p nova-byhand-verify build`, because it only allows the project `nova`. That one has the real chats, so it wasn't used instead. What is known: `compose.yaml` gives the container the Docker address, and Ollama accepts requests under that name. To check it before the merge, start Nova with Docker from this branch and send a message.

## Next
`sdlc verify`, the review and the pull request.

## Small assumptions
- Dots are shown until the first text of an answer arrives.
- When Nova stops, connections that never end are closed after 2 seconds. Without this, half a request could keep Nova running.
- A second Ctrl+C no longer ends Nova at once, because `npm start` can pass it on twice and that would cut off the saving.
