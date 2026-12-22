# Spotify Web API fixtures

Responses from `https://accounts.spotify.com/api/token` as Spotify sends them, with each token replaced by a placeholder of the same shape. Tests replay them through `FakeSpotifyFetch` so CI never calls real Spotify.

- `token-authorization-code.json`: `200` to `grant_type=authorization_code` with a PKCE `code_verifier`.
- `token-refresh.json`: `200` to `grant_type=refresh_token`. Spotify may rotate the refresh token, as here.
- `token-refresh-without-rotation.json`: `200` to `grant_type=refresh_token`, keeping the old refresh token.
- `token-invalid-grant.json`: `400` to either grant once the code or refresh token is spent, revoked or expired.
