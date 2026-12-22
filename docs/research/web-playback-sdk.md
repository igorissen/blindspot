# Research: Web Playback SDK as the Host Console player

Ticket: [#6](https://github.com/igorissen/blindspot/issues/6) (map [#4](https://github.com/igorissen/blindspot/issues/4)). Researched 2026-12-22 against primary sources. Spotify's doc pages carry no "last updated" date (only "© 2026 Spotify AB"), so they're cited as read on 2026-12-22. MDN pages are cited with their last-modified dates.

## Question

Can the Spotify Web Playback SDK, running in the Host Console's browser tab on `127.0.0.1`, play the in-room audio for a blind test? This covers secure context, supported browsers, starting at an offset and stopping after N seconds, autoplay, start latency, metadata leaks, and how the Spotify Connect fallback compares.

## Short answer

Technically, yes. The SDK works in a desktop browser tab on `http://127.0.0.1:<port>`. The Host's Premium token needs the `streaming` scope. The server (or the Console) starts each track at an offset with the Web API `PUT /me/player/play?device_id=<sdk device>` and `position_ms`. The Console stops it with the SDK's local `pause()` after N seconds, timed off `player_state_changed`. Autoplay is unlocked by one Host click that calls `activateElement()`.

**Policy blocker:** the Spotify Developer Policy forbids this kind of app, whichever player is used. See [Policy](#policy-blocker-games-and-trivia-quizzes) below. This has to be raised on the map before more spec work.

## Findings

### Requirements

- **Premium.** "The Web Playback SDK requires a Spotify Premium subscription" ([SDK overview](https://developer.spotify.com/documentation/web-playback-sdk)). The Player endpoints say the same: "This API only works for users who have Spotify Premium" ([Start/Resume Playback](https://developer.spotify.com/documentation/web-api/reference/start-a-users-playback)).
- **Scopes.** The SDK needs `streaming`: "Control playback of a Spotify track. This scope is currently available to the Web Playback SDK. The user must have a Spotify Premium account." Driving the SDK device from the Web API also needs `user-modify-playback-state`. Reading state or devices needs `user-read-playback-state` ([Scopes](https://developer.spotify.com/documentation/web-api/concepts/scopes)).
- **Browsers.** The SDK is "supported by most web browsers (Chrome, Firefox, Safari and Microsoft Edge)" ([SDK overview](https://developer.spotify.com/documentation/web-playback-sdk)). `initialization_error` is "most likely due to the browser not supporting EME protection" ([SDK reference](https://developer.spotify.com/documentation/web-playback-sdk/reference)).
- **Secure context.** The SDK depends on EME, and EME "is available only in secure contexts (HTTPS), in some or all supporting browsers" ([MDN EME](https://developer.mozilla.org/en-US/docs/Web/API/Encrypted_Media_Extensions_API)). `127.0.0.0/8`, `::1` and `localhost` count as potentially trustworthy, so `http://127.0.0.1:<port>` is a secure context. **LAN IPs such as `http://192.168.x.x` are not** ([MDN Secure contexts](https://developer.mozilla.org/en-US/docs/Web/Security/Secure_Contexts), modified 2026-09-14).
  - Consequence: the Host Console must be opened on `127.0.0.1` on the laptop itself, never via the LAN IP. That suits Blindspot, because only the Console plays audio. The Board and Player Controllers on the LAN don't need EME.
- **OAuth redirect.** HTTP is allowed only on loopback with an explicit IP and port, for example `http://127.0.0.1:8000/callback`. "`localhost` is not allowed." For PKCE, any loopback port is accepted if the path matches ([Redirect URIs](https://developer.spotify.com/documentation/web-api/concepts/redirect_uri)).
  - Consequence: the Host signs in from the Console on `127.0.0.1`. The README must tell the Host to register `http://127.0.0.1:<port>/callback`.
- **Iframes.** In a cross-origin iframe, the frame must allow `encrypted-media` and `autoplay` ([SDK overview](https://developer.spotify.com/documentation/web-playback-sdk)). This doesn't apply if the Console is a top-level page.
- **Development Mode (Feb 2026).** New client IDs since 2026-02-11 require the owner to have Premium, allow one Development Mode client ID per developer and up to 5 authorized users, and get a reduced endpoint set. These changes reached existing apps on 2026-03-09, apart from the endpoint reduction ([blog 2026-02-06](https://developer.spotify.com/blog/2026-02-06-update-on-developer-access-and-platform-security)). The Player endpoints (play, pause, seek, transfer, devices, playback state) "remain available". Playlist items moved to `GET /playlists/{id}/items`, which returns items **only for the user's own playlists**; other playlists return metadata only. `available_markets` and `linked_from` were removed from track objects ([Feb 2026 migration guide](https://developer.spotify.com/documentation/web-api/tutorials/february-2026-migration-guide)). This fits the one-Host model but limits the music source (see #10).

### Starting a track at an offset

- The SDK has **no "play this URI" method**. Its controls are `pause`, `resume`, `togglePlay`, `seek`, `previousTrack` and `nextTrack`, all for "local playback" ([SDK reference](https://developer.spotify.com/documentation/web-playback-sdk/reference)).
- To start a track, call `PUT /me/player/play?device_id=<id>` with `uris: ["spotify:track:…"]` and `position_ms`. Alternatively, pass `context_uri` (playlist) plus `offset`, noting that `offset` works only for album or playlist contexts ([Start/Resume Playback](https://developer.spotify.com/documentation/web-api/reference/start-a-users-playback)). The `device_id` comes from the SDK's `ready` event payload `{ device_id }`.
- Prefer `uris: [one track]` per Round. Blindspot shuffles itself, and this way nothing auto-advances to the next track when the clip ends.
- "The order of execution is not guaranteed when you use this API with other Player API endpoints" ([Start/Resume Playback](https://developer.spotify.com/documentation/web-api/reference/start-a-users-playback), [Transfer Playback](https://developer.spotify.com/documentation/web-api/reference/transfer-a-users-playback)). Send Player calls one at a time, and confirm each through state rather than firing play, seek and pause back to back.

### Stopping after N seconds

- `pause()`, `resume()` and `seek(position_ms)` act on local playback and return Promises ([SDK reference](https://developer.spotify.com/documentation/web-playback-sdk/reference)). Because they run in-tab and need no Web API round trip, the SDK can stop more precisely than Connect.
- `WebPlaybackState` exposes `position`, `paused`, `track_window` and `disallows` ([SDK reference](https://developer.spotify.com/documentation/web-playback-sdk/reference)). `player_state_changed` "may be also executed in random intervals", so it isn't a clock.
- Suggested approach: start the Round timer on the first state with `paused === false` and the expected track URI. Then call `pause()` from a local timer after N seconds. This is an inference; Spotify documents no timing guarantees.
- **Start latency is not documented** anywhere in the SDK or Web API docs. It includes the Web API round trip, the device command and buffering. Measure it in a prototype. Don't start the answer clock at the HTTP 204; start it at the SDK's first playing state.

### Autoplay and user gestures

- Chrome allows sound when "the user has interacted with the domain (click, tap, etc.)", or when the Media Engagement Index is above a threshold. Web Audio has been covered since Chrome 71 ([Chrome autoplay policy](https://developer.chrome.com/blog/autoplay)).
- Playback started programmatically "is generally blocked … in a tab which has not yet had any user interaction" ([MDN Autoplay](https://developer.mozilla.org/en-US/docs/Web/Media/Guides/Autoplay), modified 2026-09-10). Firefox's `media.autoplay.block-webaudio` requires sticky activation, and `media.block-autoplay-until-in-foreground` holds playback until the tab is in the foreground (same source).
- The SDK has `activateElement()` for this: "Some browsers prevent autoplay of media by ensuring that all playback is triggered by synchronous event-paths… Otherwise it will be in pause state once it's transferred." The `autoplay_failed` event is "emitted when playback is prohibited by the browser's autoplay rules" ([SDK reference](https://developer.spotify.com/documentation/web-playback-sdk/reference)).
- Consequence: the Console needs one Host click, such as "Open the room" or "Start Session", that synchronously calls `player.activateElement()` (and `connect()`). Listen for `autoplay_failed` and show a "click to enable audio" banner. Keep the Console tab in the foreground (Firefox).

### Metadata leaks

- **Device name.** The `name` option is "the name of the Spotify Connect player. It will be visible in other Spotify apps" ([SDK reference](https://developer.spotify.com/documentation/web-playback-sdk/reference)), and the device appears in the Connect list ([Getting started](https://developer.spotify.com/documentation/web-playback-sdk/tutorials/getting-started)). Use a neutral name such as "Blindspot". The name doesn't reveal the track.
- **Now Playing on the Host's other Spotify apps.** These follow the account, so the Host's phone or desktop app shows the current track. This is an inference from how Connect works; the docs give no explicit quote. The Host isn't a Player, so this only matters if the Host's phone or laptop screen is visible to Players.
- **Media Session.** With `enableMediaSession: true`, "the Media Session API will be set with metadata and action handlers". That would put the title and artist in OS media controls (macOS Now Playing, lock screen). It defaults to `false`; **keep it false** ([SDK reference](https://developer.spotify.com/documentation/web-playback-sdk/reference)).
- **The Console UI itself.** The Developer Policy II.5 says "there shall be no playback of Spotify Content without showing relevant cover art and metadata" ([Developer Policy](https://developer.spotify.com/policy)). This conflicts directly with hiding the answer during a Round.

### Spotify Connect fallback (another of the Host's devices)

- It uses the same Web API calls: `GET /me/player/devices`, then `PUT /me/player` with `device_ids: [one]` and `play`, then play, pause and seek with `device_id` ([Transfer Playback](https://developer.spotify.com/documentation/web-api/reference/transfer-a-users-playback)). It needs `user-modify-playback-state` and `user-read-playback-state`, but not `streaming`.
- Pros:
  - No EME, secure-context or autoplay concerns.
  - Audio can come from a better speaker, or from the Spotify desktop app on the same laptop.
- Cons:
  - Every pause is a Web API round trip, with no ordering guarantee and subject to 429 rate limits.
  - Position comes from polling `GET /me/player`: `progress_ms` plus `timestamp` of the last state change ([Playback state](https://developer.spotify.com/documentation/web-api/reference/get-information-about-the-users-current-playback)).
  - `device.id` "is not guaranteed to be stable", and `is_restricted` devices accept no Web API commands (same source).
  - The target device's own screen shows the track title.

## Policy blocker: games and trivia quizzes

The Spotify Developer Policy, "III. Some prohibited applications", item III.2, says: **"Do not create a game, including trivia quizzes."**

- The page shown on 2026-12-22 is "Effective as of 7 January, 2027" ([Developer Policy](https://developer.spotify.com/policy); the same text is in the [partner](https://developer.spotify.com/partner/documentation/policy) and [personal](https://developer.spotify.com/personal/documentation/policy.md) copies).
- Search results show an earlier version effective 15 May 2025 with the same clause. I couldn't load that version directly.
- The clause has no personal or non-commercial exception.

Other clauses that bear on Blindspot:

- III.10: "Spotify is for personal, non-commercial use which means it can't be broadcast or played publicly from a business". A home party is fine; a bar is not.
- II.5: cover art and metadata must be shown during playback, which conflicts with a hidden answer.
- III.7: no segue or overlap of content.
- The SDK page: no commercial use without Spotify's written approval.

The technical answer doesn't change this. A blind test that uses Spotify playback is a "trivia quiz"/game in the policy's terms, whether the player is the SDK or Connect. The Host uses their own developer credentials in Development Mode, so the Host is the one who agrees to the policy.

## Recommendation

1. **Escalate the policy conflict on map #4 first.** It's a project-level question for the maintainer, not a player choice. Options:
   - Accept the risk for a private, local, Host-run tool under the Host's own credentials, documented in the README.
   - Change the audio source.
   - Stop.
2. If the project goes ahead, **use the Web Playback SDK in the Host Console as the primary player**:
   - Console served on `http://127.0.0.1:<port>`, with an OAuth PKCE redirect to `http://127.0.0.1:<port>/callback`.
   - Scopes: `streaming user-modify-playback-state user-read-playback-state` (plus the playlist-read scopes from #10).
   - Device name "Blindspot", `enableMediaSession: false`.
   - A Host click that calls `activateElement()` before the first Round.
   - Each Round starts with `PUT /me/player/play?device_id=…` and `{uris:[track], position_ms}`. The Console stops it with a local `pause()` after N seconds, measured from the first playing `player_state_changed`.
3. **Keep Connect as a manual fallback, not an automatic failover.** Offer it when `initialization_error` or `account_error` fires, or when the Host prefers a speaker. Expect coarser stop timing.
4. **Prototype to measure** start latency and stop overshoot before fixing clip-length or scoring rules in #12.

## Open / not found in primary sources

- Documented start latency, or any timing accuracy for SDK pause and seek.
- An explicit Spotify statement that Now Playing shows on the account's other devices.
- Whether the 15 May 2025 policy version is still in force before 2027-01-07. The games clause is in both.
