# Spotify Web API fixtures

Responses from Spotify's token endpoint and Web API as Spotify sends them, with each token, id and name replaced by a placeholder of the same shape, and each page cut down to a few items. Tests replay them through `FakeSpotifyFetch` so the tests never call real Spotify.

- `token-authorization-code.json`: `200` to `grant_type=authorization_code` with a PKCE `code_verifier`.
- `token-refresh.json`: `200` to `grant_type=refresh_token`. Spotify may rotate the refresh token, as here.
- `token-refresh-without-rotation.json`: `200` to `grant_type=refresh_token`, keeping the old refresh token.
- `token-invalid-grant.json`: `400` to either grant once the code or refresh token is spent, revoked or expired.

Web API (`https://api.spotify.com/v1`), in the shape the February 2026 changes gave it (`items` and `item` where it used to say `tracks` and `track`):

- `me-playlists.json`, `me-playlists-page-2.json`: `200` to `GET /me/playlists?limit=50` and its `next` page: an own Playlist, a followed one and a Spotify-owned one, whose `items` is `null`.
- `playlist.json`, `playlist-spotify-owned.json`: `200` to `GET /playlists/{id}?fields=id,name,owner(id)` for a user's Playlist and one Spotify owns.
- `playlist-items.json`, `playlist-items-page-2.json`: `200` to `GET /playlists/{id}/items?market=from_token&additional_types=episode&limit=50` and its `next` page: a playable track, one with `is_playable: false`, an episode, a local file, an item Spotify removed (`item: null`) and another playable track.
- `error-premium-required.json`: `403` with `reason: PREMIUM_REQUIRED`, for an account without Premium.
- `error-not-found.json`: `404` for a Playlist Spotify can't find or won't show.
- `error-device-not-found.json`: `404` to `PUT /me/player/play` or `/me/player/pause` with a `device_id` Spotify no longer knows, such as one from before a Host Console reload.

Playback commands (`PUT /me/player/play?device_id=…`, `PUT /me/player/pause?device_id=…`) answer `204` with no body once carried out, so they have no fixture: tests answer them with `FakeSpotifyFetch.respondEmpty`.
