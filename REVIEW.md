# Review guide

The reviewer reads this file, the feature's spec and the diff. Nothing else.

## Major: blocks the merge
- An acceptance criterion in the spec is missing or wrong
- A bug a user would meet, or lost or corrupted data
- A security problem, or a secret in the code
- Work outside the approved plan
- New behaviour without a test, or a test weakened to make it pass

## Minor: noted, doesn't block
- Naming, duplication or structure that makes the code harder to follow

## Always flag as sensitive
Login, permissions, payments, personal data and database changes, even when they look correct.

## This project
Major:
- A new runtime file that the `COPY` line in `Dockerfile` leaves out. Tests can pass while the image is broken.
- The app reachable from other machines by default. `server.js` listens on `127.0.0.1`, and `compose.yaml` publishes on `127.0.0.1` only.
- `/health` removed or changed without updating the `HEALTHCHECK` in `Dockerfile` and `scripts/verify`.
- A new npm dependency that the approved plan doesn't name. The project has none today.

Minor:
- A test that listens on a fixed port. Tests use port 0, so they never clash.
