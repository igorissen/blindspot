# Proceed with Spotify despite its ban on games

Spotify's Developer Policy (§III.2) says "Do not create a game, including trivia quizzes", and §II requires cover art and metadata to be shown during playback; a blind test is a game that hides the track until its reveal. We use Spotify anyway: Blindspot is a private, local, non-commercial tool, and each **Host** runs it on their own Personal-tier Spotify developer app, accepting that Spotify may revoke that app. The worst case lands on one Host's developer app, not on their Spotify account or on anyone else.

## Consequences

- **One seam.** Everything Spotify-specific (reading a **Playlist**, playing, pausing) sits behind one interface, so another source can replace Spotify if access is revoked. v1 builds only the Spotify implementation.
- **The playing device shows the track.** The **Host Console**, where audio plays, always shows the current track's cover art and metadata. Only the **Board** and **Player Controllers** hide it until the **Round**'s reveal.
- **Other Spotify policy clauses are hard constraints:**
  - ~~The only sound effect is one winner sound at the end of the **Session**, when no track is playing.~~ Superseded by ADR 0006: Blindspot's own **Themes** play only while no track is playing.
  - Answers are matched as plain strings on the server; Spotify metadata is never sent to an LLM.
  - Blindspot is for personal use only: never commercial, never in a venue.
- **The README says so.** It states the policy risk and the personal-use limits, and "Spotify" stays out of the project's name and branding.

## Considered Options

- **Switch music source.** Rejected for v1 ([research](https://github.com/igorissen/blindspot/blob/research/music-source-alternatives/docs/research/music-source-alternatives.md)):
  - TIDAL and Amazon Music explicitly ban games and quizzes.
  - Deezer offers only 30-second previews, through a widget that shows the track.
  - YouTube's player must stay visible and shows the title.
  - Apple Music has no explicit ban, but the App Store rules lean against game use.
  - Jamendo and Audius are free but carry music guests won't recognise.
  - The Host's own local audio files are the cleanest fallback, with full tracks and no platform terms, but the Host has to own and organise the music. The seam keeps that option open.
- **Stop.** Rejected: the risk falls only on each Host's own developer app.
