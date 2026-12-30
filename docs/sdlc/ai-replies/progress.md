# Progress: Real answers from Ollama

## Done
1. The fake Ollama
2. `ollama.js` with the settings, the request and every problem
3. The route sends the answer piece by piece, and `/api/chat/stop` stops it
4. `server.js` uses the settings and saves running answers when it stops
5. The page shows the growing answer, with Stop
6. Docker passes the settings on, and `scripts/verify` uses the fake Ollama
7. `CLAUDE.md` and `README.md`

## Next
The check by hand with the real Ollama, then `sdlc verify`.

## Small assumptions
- Dots are shown until the first text of an answer arrives.
- When Nova stops, connections that never end are closed after 2 seconds. Without this, half a request could keep Nova running.
- A second Ctrl+C no longer ends Nova at once, because `npm start` can pass it on twice and that would cut off the saving.
