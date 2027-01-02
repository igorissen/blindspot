# blindspot

A blind test for one room of friends: the Host plays tracks from their own Playlists on a laptop hooked up to the TV, and the Players guess on their phones.

## Before you use it

Blindspot plays music from Spotify, and Spotify's [Developer Policy](https://developer.spotify.com/policy) forbids games and trivia quizzes built on its platform. Blindspot is a game. It is not made, endorsed or supported by Spotify, and using it may break those terms. Spotify may then revoke the developer app you run it with. That risk falls on you and your own developer app, which is why each Host registers their own (see below). See [ADR 0001](docs/adr/0001-proceed-with-spotify-despite-games-clause.md).

So you may run Blindspot only within these limits:

- **Personal use only.** Play with friends and family at home.
- **Never commercial.** Don't charge for it, sell it or run ads around it.
- **Never in a venue.** No bars, restaurants, shops, events or other public places.

## Setting up Spotify

You need Spotify Premium and Node 26 (see `.nvmrc`). Blindspot signs in with your own Spotify developer app, on the free Personal tier, and never with anyone else's.

1. Sign in to the [Spotify developer dashboard](https://developer.spotify.com/dashboard) with your Premium account and create an app. Give it any name you like.
2. Add the redirect URI `http://127.0.0.1:8888/callback`. It must be `127.0.0.1`, not `localhost`: Spotify allows plain HTTP only on a loopback IP.
3. Tick **Web API** and **Web Playback SDK** as the APIs the app uses.
4. Copy `.env.example` to `.env` at the repo root, and set `SPOTIFY_CLIENT_ID` to your app's Client ID. Blindspot signs in with PKCE, so it never needs the client secret: keep the secret out of `.env`.
5. Run `npm install && npm start`, open the Host Console at `http://127.0.0.1:8888/host` and click **Sign in to Spotify**.

Blindspot asks for these scopes: `streaming`, `user-read-playback-state`, `user-modify-playback-state`, `playlist-read-private` and `playlist-read-collaborative`. Your tokens stay in the server's memory and are never written to disk, so you sign in again each time the server starts.

Pick one of your own or followed Playlists, or paste a Playlist link from **Share › Copy link to playlist**. Spotify doesn't let apps read the Playlists it owns, such as Today's Top Hits or Discover Weekly: they show greyed out, so copy their tracks into a Playlist of your own. When a Playlist loads, Blindspot drops the tracks Spotify can't play in your country, podcast episodes and local files, and shows how many it skipped.

`.env` holds:

- `MUSIC_SOURCE`: `spotify`, or `fake` to try Blindspot without Spotify.
- `SPOTIFY_CLIENT_ID`: your app's Client ID.
- `SPOTIFY_REDIRECT_URI`: the redirect URI you registered, `http://127.0.0.1:8888/callback`. Spotify matches it exactly.

A variable set in the shell wins over `.env`, for example `MUSIC_SOURCE=fake npm start`.

## Running

Set `MUSIC_SOURCE=fake` to run Blindspot with its in-memory music source: made-up Playlists whose Rounds play no sound, and the Themes from their shipped files, so no Spotify account is needed. The server refuses to start without `MUSIC_SOURCE`.

- `npm install && npm start` builds everything and serves Blindspot on port 8888: the Host Console at `http://127.0.0.1:8888/host`, the Board at `http://127.0.0.1:8888/board`, and the Player Controller at `/play` on the laptop's LAN IP.
- Keep the laptop plugged in during a Session. The Host Console and the Board keep the screen awake while they're open, which also stops the laptop from sleeping while idle.
- `npm run dev` runs the Angular dev server with live reload at `http://127.0.0.1:4200`, proxying `/api`, `/login` and `/socket.io` to the server on port 8888. Spotify sends you back to the redirect URI on port 8888 after you sign in, so go back to port 4200 afterwards: the server keeps the sign-in.
- `npm test`, `npm run typecheck`, `npm run lint` and `npm run format:check` run from the root.
- `npm run test:coverage` runs the unit tests with a coverage report, one of the checks to run before pushing (see `AGENTS.md`).
- `npm run build && npm run e2e` runs the Playwright tests against a server it starts on the built app. Each worktree gets its own port, saved in `e2e/.port`, so e2e runs in different worktrees don't collide (ADR 0005). `npm run e2e` on its own serves whatever was last built. Install the browsers once with `npx playwright install chromium webkit`. Scenarios that need phones open them with `openPhone` from `e2e/support/phones.ts`: an iPhone in WebKit or a Pixel in Chromium.
- `docs/manual-test.md` is the checklist to run by hand, with real Spotify, real phones and the TV, before tagging a release and after any change to the Spotify adapter or the Host Console's audio.

## Music credits

Between Rounds, the Host Console plays a Theme (ADR 0006): a Spotify track, or one of these shipped files in `apps/web/public/themes/` when Spotify can't play it or under `MUSIC_SOURCE=fake`. Each is trimmed and converted to MP3; `apps/web/public/themes/LICENSES.md` lists them in full.

- Lobby Theme: "Dance the Night Away" by Beat Mekanik (JMHBM), from the [Free Music Archive](https://freemusicarchive.org/music/beat-mekanik/single/dance-the-night-away), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
- Reveal Theme: "Miami Viceroy" Kevin MacLeod (incompetech.com) Licensed under Creative Commons: By Attribution 4.0 License http://creativecommons.org/licenses/by/4.0/
- Results Theme: "Touch of Funk" by Beat Mekanik (JMHBM), from the [Free Music Archive](https://freemusicarchive.org/music/beat-mekanik/single/touch-of-funk), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
- Results Theme drumroll: "drumroll.wav" by adriann, from [Freesound](https://freesound.org/people/adriann/sounds/191718/), dedicated to the public domain under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/).
