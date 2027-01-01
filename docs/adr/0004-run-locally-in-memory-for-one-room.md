# Run on the Host's laptop for one room, with the Session in memory

Blindspot is not a hosted service. The **Host** clones the repo, fills in a `.env` with their own Spotify Client ID and redirect URI, and runs one command on their laptop. **Players** reach the server over the room's Wi-Fi at the laptop's LAN IP, on plain HTTP. One server holds one **Session** at a time, entirely in memory: nothing is written to disk, and a server restart ends the game. Everyone is in one room, so this needs no hosting, no accounts, no database and no TLS. And since every Host runs their own copy, each one carries the Spotify policy risk alone (see ADR 0001).

## Consequences

- **Phones get no secure context.** On `http://<lan-ip>` the **Player Controller** can't use Screen Wake Lock, service workers, the clipboard or `crypto.randomUUID()`. Phones lock mid-Round, and reconnecting is the answer: the server-issued `playerToken` and full snapshots on every connect (ADR 0003).
- **A restart loses the Session.** That's accepted. The server rejects unknown tokens, the phone goes back to the join screen, and the Host signs in to Spotify again. Only the **Host Console** keeps the last Playlist, settings and volume, in its own `localStorage`, as Host preferences rather than Session data.
- **A new Session needs no restart.** After the final results the Host can start a new Session. Old Player tokens stop working, and the Spotify sign-in is kept.
- **The laptop must stay awake.** The Host Console and the **Board** run on `127.0.0.1`, which is a secure context, so each one holds a Screen Wake Lock. The README tells the Host to keep the laptop plugged in.
- **One port, 8888,** because the Host's registered Spotify redirect URI names it. (Amended by ADR 0005: e2e runs on its own port per worktree.)

## Considered Options

- **A hosted, multi-tenant service.** Rejected: it would need Spotify's extended quota, which a game can't get under §III.2, plus accounts and hosting, all for a game played in one room.
- **Remote play** (Players in different places). Rejected: audio plays once, in the room, from the Host Console (ADR 0002), and Spotify forbids streaming it to several devices.
- **Persisting the Session** (SQLite or a JSON file) so it survives a restart. Rejected: a game night lasts an hour on one laptop, and persistence would bring migrations, token expiry and stale-state bugs for a rare failure.
- **Packaging as a desktop app or Docker image.** Rejected for v1: clone plus `.env` plus one command is enough for a developer Host, and Docker networking makes finding the LAN IP and reaching the loopback-only Host Console harder.
