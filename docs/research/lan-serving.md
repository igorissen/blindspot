# Serving Angular + NestJS to phones over the LAN

Research for [#7](https://github.com/igorissen/blindspot/issues/7) (map [#4](https://github.com/igorissen/blindspot/issues/4)). Checked 2026-12-22.

**Question:** How should one NestJS server serve the built Angular app and a WebSocket channel to phones on the same Wi-Fi? This covers what plain HTTP on a LAN IP costs us, how to find the LAN IP for the join QR code, Socket.IO versus raw `ws`, and how to restore a client's identity after a disconnect.

## Versions in play (npm registry, 2026-12-22)

| Package | Latest |
|---|---|
| `@nestjs/core`, `@nestjs/websockets`, `@nestjs/platform-socket.io`, `@nestjs/platform-ws` | 12.7.4 |
| `@nestjs/serve-static` | 12.1.1 |
| `socket.io` / `socket.io-client` | 4.8.4 |
| `ws` | 8.23.4 |
| `@angular/core` / `@angular/cli` | 22.3.4 / 22.3.2 |
| Node.js docs consulted | v26.15.1 (v26 is LTS) |

## 1. One process serves the app and the socket

- `@nestjs/serve-static` serves a built frontend from `rootPath` through `ServeStaticModule.forRoot()`. With the default `renderPath`, any unmatched request gets `index.html`, which makes Angular client-side routes (`/board`, `/play`, `/host`) work. Controller routes still take precedence. Options also include `exclude`, `serveRoot` and `serveStaticOptions`. ([docs.nestjs.com/recipes/serve-static](https://docs.nestjs.com/recipes/serve-static))
- Angular's `application` builder writes its bundle to `dist/<project>/browser`, not `dist/<project>`. Point `rootPath` at the `browser` folder. ([angular.dev build-system migration](https://angular.dev/tools/cli/build-system-migration), [angular.dev/tools/cli/build](https://angular.dev/tools/cli/build), v22.3.4)
- A gateway listens on the same port as the HTTP server by default. A port is only needed as the first argument to `@WebSocketGateway()` if you want a separate one. ([docs.nestjs.com/websockets/gateways](https://docs.nestjs.com/websockets/gateways)) The result is one origin, one port and no CORS: the SPA and the socket share `http://<lan-ip>:<port>`.
- Phones can only reach the server if it listens on all interfaces. If you omit the host, Node's `server.listen()` binds to the unspecified address (`::` when IPv6 is available, otherwise `0.0.0.0`). ([nodejs.org/api/net.html#serverlisten](https://nodejs.org/api/net.html#serverlisten)) Nest's `app.listen(port)` passes this through, so the default already works. If the code passes `'localhost'`, phones cannot connect. The Nest HTTP-adapter FAQ does not cover the host argument.
- *Inference:* on first run, macOS's application firewall may ask whether to allow incoming connections to `node`. The README should tell the Host to click Allow. Guest or "client isolation" Wi-Fi blocks phone-to-laptop traffic altogether, which is worth a troubleshooting line.

## 2. Plain HTTP on a LAN IP is not a secure context

MDN's definition: an origin is potentially trustworthy if its scheme is `https`, `wss` or `file`, or its host is in `127.0.0.0/8`, `::1/128`, `localhost` or `*.localhost`. A LAN IP over `http://` (for example `192.168.1.20`) is none of these, so phones get **no secure context**. ([MDN Secure contexts](https://developer.mozilla.org/en-US/docs/Web/Security/Secure_Contexts))

Features we lose on phones ([MDN features restricted to secure contexts](https://developer.mozilla.org/en-US/docs/Web/Security/Secure_Contexts/features_restricted_to_secure_contexts)):

| Lost on the Player Controller | Impact for Blindspot |
|---|---|
| Screen Wake Lock API | We cannot keep the phone screen awake. Phones will lock, so reconnect handling is mandatory (already a constraint). |
| Service Workers (so no PWA or offline install) | Not needed |
| Async Clipboard API | Not needed |
| Notifications, Web Share | Not needed |
| `MediaDevices.getUserMedia()` | Not needed (no mic answers in v1) |
| `crypto.randomUUID()` ([MDN](https://developer.mozilla.org/en-US/docs/Web/API/Crypto/randomUUID)) | **Don't call it in the browser.** Generate IDs on the server, or use `crypto.getRandomValues()`. |

What still works over plain HTTP: plain `ws://` WebSockets, Socket.IO long-polling, `localStorage`/`sessionStorage`, and ordinary Angular rendering. None of these appear in MDN's restricted list.

**The Host Console must stay in a secure context.** It runs on the laptop, so open it at `http://127.0.0.1:<port>`, which is potentially trustworthy. The Spotify redirect URI must also use loopback. Spotify rejects `localhost`, and the only plain-HTTP redirect URI it accepts is a loopback IP with an explicit port, such as `http://127.0.0.1:8000/callback`. Any non-loopback URI needs HTTPS. ([developer.spotify.com redirect URI](https://developer.spotify.com/documentation/web-api/concepts/redirect_uri)) The Host Console therefore cannot be used from the LAN IP. *Inference:* the Web Playback SDK depends on EME, which browsers gate behind secure contexts, and loopback satisfies that.

The Board needs no secure-context feature. It can run on the laptop over loopback or on another device over the LAN IP.

## 3. Detecting the LAN IP for the QR code

`os.networkInterfaces()` returns `{ [ifaceName]: Array<{ address, netmask, family: 'IPv4'|'IPv6', mac, internal, cidr, scopeid? }> }`. `family` has been a string again since Node v18.4.0; it was briefly a number in v18.0–18.3. `internal: true` marks loopback. ([nodejs.org/api/os.html](https://nodejs.org/api/os.html), v26.15.1)

Recommended heuristic (*our design, not from a source*):

1. Keep entries with `family === 'IPv4'` and `!internal`. Phones type and scan IPv4 more reliably, and IPv6 link-local addresses need a scope ID that cannot go in a URL.
2. Drop link-local `169.254.0.0/16` addresses and the usual virtual adapters (Docker `docker0`/`br-*`, `utun*`/VPN tunnels, `vboxnet*`, `vmnet*`, `bridge*`).
3. Prefer RFC 1918 private ranges (`192.168/16`, `10/8`, `172.16/12`), with `en*`/`wlan*`/`eth*` names first.
4. Let a `PUBLIC_HOST` (or `LAN_IP`) `.env` override win, and log every candidate at startup so the Host can fix a wrong guess.
5. Build the join URL on the server, expose it through the Session state or an endpoint, and have the Board render the QR code. The Board should never compute it from `location.host`, because a Board on loopback would encode `127.0.0.1`.

## 4. Socket.IO vs raw `ws` in NestJS

| | Socket.IO (`@nestjs/platform-socket.io`) | `ws` (`@nestjs/platform-ws` `WsAdapter`) |
|---|---|---|
| Rooms / broadcast to a group | Built in. Rooms are server-only, and sockets leave them automatically on disconnect ([rooms](https://socket.io/docs/v4/rooms/)). | Not provided. "Significantly fewer features out of the box" ([adapter](https://docs.nestjs.com/websockets/adapter)). Track client sets yourself. |
| Namespaces | Yes | No. `WsAdapter` throws if `namespace` is set; use separate `path`s instead. |
| Client auto-reconnect | Yes, on by default: `reconnectionAttempts: Infinity`, 1 s delay doubling up to a 5 s cap, 0.5 jitter ([client options](https://socket.io/docs/v4/client-options/)) | None. The browser `WebSocket` does not reconnect, so we would hand-roll backoff. |
| Fallback transport | HTTP long-polling, then upgrade (`["polling","websocket","webtransport"]`) | WebSocket only |
| Handshake auth payload | `auth` option, read as `socket.handshake.auth` | Query string or `verifyClient` |
| Missed-message recovery | `connectionStateRecovery` (in-memory adapter supported) | None |
| Wire format | Socket.IO protocol; needs `socket.io-client` | `{ event, data }` JSON by default, configurable `messageParser` |
| Angular client | `socket.io-client` 4.8.4 used directly in a service (framework-agnostic). `ngx-socket-io` 4.11.1 is an optional wrapper. | Native `WebSocket`, or RxJS `webSocket()` |

Nest gateway notes ([gateways](https://docs.nestjs.com/websockets/gateways)):

- `OnGatewayConnection.handleConnection()` and `OnGatewayDisconnect.handleDisconnect()` receive the client socket.
- Nest does **not** await an async `handleConnection()`, so messages can arrive before it finishes. Resolve identity in Socket.IO middleware (`server.use()` in `afterInit()`) instead.

For about 20 phones on one LAN, `ws`'s raw speed advantage does not matter. Socket.IO gives us reconnection, rooms (`board`, `host`, `players`) and handshake auth for free.

## 5. Resuming a client's identity after disconnect

- `socket.id` is ephemeral. It is regenerated on every reconnect and differs per tab, and the docs say not to use it as identity. Use your own session ID sent in `auth` or a cookie. ([server socket instance](https://socket.io/docs/v4/server-socket-instance/))
- Socket.IO's documented pattern ([private messaging part 2](https://socket.io/get-started/private-messaging-part-2/)):
  1. The server's `io.use` middleware reads `socket.handshake.auth.sessionID` and looks it up in an in-memory store.
  2. If it finds a match, it restores the same `userID` and username. If not, it requires a username and creates new random IDs.
  3. The server emits `session { sessionID, userID }`.
  4. The client saves `sessionID` in `localStorage` and sets `socket.auth = { sessionID }` before connecting.
  5. Each socket joins a room keyed by `userID`, so several sockets per user work.
- `connectionStateRecovery` restores `id`, rooms, `socket.data` and missed packets after *brief* unexpected drops, and sets `socket.recovered`. It works with the default in-memory adapter. It "will not always be successful", so apps must still resync state ([connection state recovery](https://socket.io/docs/v4/connection-state-recovery)). *Inference:* its private session ID lives in the client's memory, so it does not survive a page refresh. Treat it as an optimisation, not the identity mechanism.

Applied to Blindspot (*recommendation*):

- On join (nickname), the server creates a Player with an unguessable `playerToken` (server-side `crypto.randomUUID()`, Node) and returns it. The phone stores it in `localStorage`, keyed per Session ID so a new Session does not reuse an old token.
- Every connection sends `auth: { playerToken }` (Player) or `auth: { role: 'board' }`. Middleware attaches the Player to `socket.data`, and the socket joins `player:<id>` and `players`.
- On every (re)connect, the server pushes a full state snapshot (Session phase, current Round, this Player's score and answer status) instead of relying on missed-event replay. That makes refresh, lock/unlock and a server-side `recovered === false` all go through one code path.
- Disconnect marks the Player as `connected: false` (shown on the Board) but never removes them. Only the Host can remove a Player.
- An unknown token (for example, the server was restarted and the in-memory Session is gone) clears storage and shows the join screen.

## Recommendation

1. One NestJS 12 process on one port, listening on all interfaces: `ServeStaticModule` serves `dist/<app>/browser` with SPA fallback, and a Socket.IO gateway runs on the same port.
2. Accept plain HTTP for phones. Avoid secure-context APIs in the Player Controller (no Wake Lock, no `crypto.randomUUID()`, no service worker). Open the Host Console on `http://127.0.0.1:<port>`, which is also the required Spotify redirect host.
3. Pick the LAN IP with an `os.networkInterfaces()` heuristic plus a `.env` override, log the candidates, and have the server own the join URL the Board turns into a QR code.
4. Use Socket.IO rather than `ws`, for reconnection, rooms and handshake `auth`. Use `socket.io-client` directly in an Angular service.
5. Identity is a server-issued `playerToken` in `localStorage`, sent as handshake `auth`, plus a full state snapshot on every connect. `connectionStateRecovery` is optional on top.
