# Spotify platform rules for a private blind test app

Research for [#5](https://github.com/igorissen/blindspot/issues/5) (map [#4](https://github.com/igorissen/blindspot/issues/4)). Sources read on 2026-12-22. Every claim cites the primary source that owns it.

## TL;DR

- **Hard policy blocker: the Developer Policy forbids games.** Section III ("Some prohibited applications") says: *"Do not create a game, including trivia quizzes."* The clause is in the policy effective 8 May 2023, the one effective 15 May 2025, and the new one effective **7 January 2027**. No tier exemption exists. A blind test is a music trivia game, so Blindspot breaks the letter of the policy. ([Policy, current][policy]; [archived 2025 version][policy-2025]; [archived 2023 version][policy-2023])
- **A second policy conflict: hiding what's playing.** *"If you offer a Streaming SDA … there shall be no playback of Spotify Content without showing relevant cover art and metadata, and relevant Spotify attributions, in your SDA."* Hiding the title and artist during a Round is what a blind test does. ([Policy §II][policy])
- **Technically, the Personal tier supports everything Blindspot needs.** Only the Host signs in. The app owner needs Premium. Playback control and the Web Playback SDK work. The Host's playlists and pasted public user playlists can be read. Spotify-owned editorial and algorithmic playlists can't.
- **New apps can be registered.** On 8 Dec 2026 Spotify said Personal-tier developers *"can sign up and start building immediately"*. I couldn't check the Dashboard itself because it needs a login.

Verdict: Blindspot can be built on the Personal tier, but it breaks two clauses of the Developer Policy (games, and hiding metadata during playback). Enforcement risk for an unpublished app with five users or fewer is probably low but not zero: Spotify can terminate API access without notice ([Developer Terms][terms]). The maintainer has to accept that risk explicitly or change the product. Engineering can't remove it.

## 1. Is a guessing or quiz game allowed?

No, not by the letter of the policy.

| Clause (Developer Policy, effective 7 Jan 2027) | Relevance to Blindspot |
|---|---|
| III.2 *"Do not create a game, including trivia quizzes."* | **Direct conflict.** The clause has been unchanged since at least the 8 May 2023 version. |
| II *"Display metadata and cover art when streaming … there shall be no playback of Spotify Content without showing relevant cover art and metadata, and relevant Spotify attributions"* | **Conflict.** Hiding the track during a Round breaks it. Showing it on the Host Console (the device that plays) only partly mitigates this, because the Host doesn't play. |
| III.4 *"non-interactive internet webcasting … you can't create an application which plays content from a single source to several simultaneous listeners."* | Low risk if audio plays from **one device in the room** and is never streamed to the Players' phones. Keep it that way. |
| III.7 *"Do not permit any device or system to segue, mix, re-mix, or overlap any Spotify Content with any other audio content"* | **Design constraint:** no buzzer or jingle sounds over a playing track, and no crossfades. Pause or stop first. |
| III.10 No products *"targeted for use by businesses"*. Spotify *"can't be broadcast or played publicly from a business, such as radio stations, bars, restaurants…"* | Private parties only. No pub-quiz use. |
| III.8 Not targeted to children. | Avoid kid-oriented framing. |
| III.14 No using Spotify Content to *"train a machine learning or AI model or otherwise ingest Spotify Content into a machine learning or AI model"* | **Constraint for answer judging:** don't send track titles or artists to an LLM for fuzzy matching. Use deterministic string matching. |
| I. Users must be able to disconnect their Spotify account, and a privacy policy is required | Trivial here: only the Host signs in and nothing persists. Still, offer a sign-out. |
| VI. The name must not start with "Spot" or be confusable with Spotify. The app must look visually distinct and must not use Spotify typefaces. | "Blindspot" doesn't *begin* with "Spot". Keep the UI visually distinct. |

Source: [Developer Policy][policy] (effective 7 January 2027; existing developers accept it by continuing to use the platform, and new developers must comply from sign-up, per the [8 Dec 2026 announcement][blog-2026-12]).

## 2. Development mode, now the "Personal tier"

- **Renamed 8 Dec 2026:** Development Mode → **Personal tier**, Extended Quota → **Business tier** (a new **Partner** tier also exists). *"New apps start on Personal."* ([Dec 2026 changelog][ch-dec]; [blog 2026-12-08][blog-2026-12])
- **Users:** *"The app owner and up to five other Spotify users you add in User Management."* ([Access tiers][tiers]) Blindspot only needs the Host, who is also the app owner.
- **Premium:** *"The app owner needs Spotify Premium."* ([Access tiers][tiers]) This has been enforced for new apps since 11 Feb 2026 and for existing apps since 9 Mar 2026 ([blog 2026-02-06][blog-2026-02]).
- **Apps per developer:** went from 1 (Feb 2026) to **25** (Jul 2026) ([Jul 2026 changelog][ch-jul]; [blog 2026-07-23][blog-2026-07]).
- **Quotas:** quotas are *"Account-level … shared across your Personal apps, plus rate limits."* *"The specific bucket groupings and their limits are not published."* Multi-ID catalog endpoints count one unit per item. Exceeding a quota returns `429` with `"reason": "QUOTA_EXCEEDED"`. ([Quotas][quotas]; [Jul 2026 changelog][ch-jul])
- **Use case:** *"Build for yourself. Add Spotify to a personal, non-commercial project."* ([Access tiers][tiers]) That fits the clone-and-use-your-own-credentials model. Each Host registers their own app.
- **Business tier** needs a registered business and KYB verification. The 250k MAU requirement was dropped (Dec 2026). Not relevant to v1.
- **Refresh tokens** expire 6 months after the user authorized, as of June 2026 ([blog 2026-06-18][blog-refresh]). This doesn't matter for an in-memory Session.

## 3. Is Premium required for playback control?

Yes, twice over.

- Player endpoints (`PUT /me/player/play`, `/pause`, `/next`, …): *"This API only works for users who have Spotify Premium."* ([Personal OpenAPI spec][openapi])
- Web Playback SDK: *"needs an access token from your personal Spotify Premium account"* ([WPS getting started][wps-start]). Its legal note says it *"must not be used in commercial projects without Spotify's prior written approval"* ([WPS overview][wps]).
- Policy IV.1: music streaming *"shall only be made available to subscribers to the Premium Spotify Service."* ([Policy][policy])
- Player calls need an active device. Without one they return `404`. `403` means the account isn't Premium, a scope is missing, or the user isn't on the allowlist ([Control Playback guide][control]).
- Possible new fallback: **Spotify Soloist** (Aug 2026, on desktop since Oct 2026) is an official headless Spotify Connect client "for personal use". It has a local WebSocket API for play, pause, seek and queue ([blog 2026-08-13][soloist]). It's worth considering as the Connect fallback in #10.

## 4. Redirect URI rules

From [Redirect URIs][redirect]:

- *"Use HTTPS"*, except that *"On a loopback address, HTTP is allowed. Use the explicit IP and a port, like `http://127.0.0.1:8000/callback` or `http://[::1]:8000/callback`."*
- *"`localhost` is not allowed."*
- *"The Dashboard doesn't accept a loopback address without a port."*
- *"Spotify accepts any port on a loopback address, as long as the path matches a registered loopback URI"* (PKCE). *"Other redirect URIs, and Authorization Code requests without PKCE, must match exactly, including the port."*
- HTTP redirect URIs other than loopback have been rejected for clients created since 9 Apr 2025. Existing clients had to migrate by Nov 2025. The implicit grant is deprecated, so use Authorization Code with PKCE ([blog 2025-02-12][blog-2025-02]).

**What this means for Blindspot:** the Host must sign in from the laptop at `http://127.0.0.1:<port>`. A LAN address such as `http://192.168.x.x` can't be a redirect URI over HTTP. That's fine, because Players never authenticate. Open the Host Console itself on `127.0.0.1` so the OAuth origin matches. Loopback is also a browser secure context, which the Web Playback SDK's encrypted-media playback needs.

## 5. Which playlist and track endpoints a Personal app can use

| Need | Status (Personal tier, Dec 2026) |
|---|---|
| Host's own playlists: `GET /me/playlists` | Available ([Feb 2026 changelog, "still available"][ch-feb]) |
| Playlist contents: `GET /playlists/{id}/items` (the old `/tracks` path was removed in Feb 2026) | Available. The Feb 2026 "owner/collaborator only" restriction was **corrected in Dec 2026**: *"Accessible user-owned playlists can be read without ownership or collaboration, subject to playlist visibility and authorization."* ([Dec 2026 changelog][ch-dec]) |
| A pasted **public user-owned** playlist URL | Readable via the row above |
| **Spotify-owned editorial or algorithmic playlists** (Today's Top Hits, Discover Weekly…) | **Not usable.** *"Playlists owned by Spotify return 404 for their items, and Get Playlist returns only their details."* ([Playlists concept][playlists]) Blocked for new apps since 27 Nov 2024 ([blog 2024-11-27][blog-2024-11]). |
| Featured, category, browse and new-release endpoints; recommendations; related artists; audio features | Removed for new apps (Nov 2024 and Feb 2026) |
| `GET /tracks?ids=` (several tracks) | Removed in Feb 2026, **restored for Personal in Dec 2026** |
| `GET /search` | Available. Max `limit` is **10** (default 5) since Feb 2026. `best_match` was added in Dec 2026. |
| Track `popularity`, `linked_from`, `preview_url` | **Gone** (popularity and linked_from in Feb 2026; preview URLs in Nov 2024). Don't design difficulty around popularity or 30-second previews. |
| Track `available_markets`, `is_playable`, `restrictions` | `available_markets` restored for Personal in Dec 2026. `is_playable` and `restrictions` are in the Personal spec. Useful for skipping unplayable tracks. |

Sources: [Feb 2026 changelog][ch-feb], [Mar 2026][ch-mar], [Dec 2026][ch-dec], [Personal OpenAPI spec][openapi].

## 6. Can new apps be registered?

- **Yes, according to the newest primary source.** The 8 Dec 2026 announcement says of the Personal tier: *"You can sign up and start building immediately … Your apps can serve up to 5 users."* ([blog 2026-12-08][blog-2026-12])
- History: around early 2026 the Dashboard's "Create app" was disabled (*"new integrations are currently on hold"*, according to a moderator in a [community thread][community-hold]). New Development Mode client IDs resumed under the stricter rules from 11 Feb 2026 ([blog 2026-02-06][blog-2026-02]). The app limit then rose to 25 in Jul 2026.
- **Unverified:** I couldn't check the Dashboard live because it needs a login. #9 should confirm it on first registration.

## Impact on other tickets

- **#9 Register app:** Personal tier. The owner (Host) needs Premium. Use the redirect URI `http://127.0.0.1:<port>/callback` (never `localhost`) and Authorization Code with PKCE. No users need adding to User Management because the Host is the owner. Document the Premium requirement in the README.
- **#10 Spotify integration:** read the Host's playlists through `GET /me/playlists` and pasted public user-owned playlists through `GET /playlists/{id}/items`. Reject Spotify-owned playlists cleanly, since they return 404. Filter with `is_playable` and `market`. Spotify Soloist is a candidate for the Connect fallback. Never overlay sounds on playback. Keep audio on one device.
- **Answer judging and game rules:** no LLM matching on track metadata (policy III.14).
- **Map #4:** the game prohibition is a product-level decision for the maintainer. The options are: accept the risk for a private, unpublished hobby app; or pivot away from Spotify-streamed audio, for example to local files or another provider.

[policy]: https://developer.spotify.com/policy
[policy-2025]: https://web.archive.org/web/20261110042902/https://developer.spotify.com/policy
[policy-2023]: https://web.archive.org/web/20230601000000/https://developer.spotify.com/policy
[terms]: https://developer.spotify.com/terms
[tiers]: https://developer.spotify.com/personal/documentation/web-api/concepts/access-tiers
[quotas]: https://developer.spotify.com/personal/documentation/web-api/concepts/quota-modes
[redirect]: https://developer.spotify.com/personal/documentation/web-api/concepts/redirect_uri
[playlists]: https://developer.spotify.com/personal/documentation/web-api/concepts/playlists
[control]: https://developer.spotify.com/personal/documentation/web-api/tutorials/control-playback.md
[openapi]: https://developer.spotify.com/reference/web-api/open-api-schema-personal.yaml
[wps]: https://developer.spotify.com/personal/documentation/web-playback-sdk
[wps-start]: https://developer.spotify.com/documentation/web-playback-sdk/tutorials/getting-started
[ch-feb]: https://developer.spotify.com/personal/documentation/web-api/references/changes/february-2026
[ch-mar]: https://developer.spotify.com/personal/documentation/web-api/references/changes/march-2026
[ch-jul]: https://developer.spotify.com/personal/documentation/web-api/references/changes/july-2026
[ch-dec]: https://developer.spotify.com/personal/documentation/web-api/references/changes/december-2026
[blog-2024-11]: https://developer.spotify.com/blog/2024-11-27-changes-to-the-web-api
[blog-2025-02]: https://developer.spotify.com/blog/2025-02-12-increasing-the-security-requirements-for-integrating-with-spotify
[blog-2026-02]: https://developer.spotify.com/blog/2026-02-06-update-on-developer-access-and-platform-security
[blog-refresh]: https://developer.spotify.com/blog/2026-06-18-refresh-token-expiration
[blog-2026-07]: https://developer.spotify.com/blog/2026-07-23-web-api-quota-updates
[soloist]: https://developer.spotify.com/blog/2026-08-13-introducing-spotify-soloist
[blog-2026-12]: https://developer.spotify.com/blog/2026-12-08-updates-to-spotify-for-developers
[community-hold]: https://community.spotify.com/t5/Spotify-for-Developers/Unable-to-create-app/td-p/7283365
