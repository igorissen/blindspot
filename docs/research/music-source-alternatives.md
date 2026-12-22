# Music source alternatives to Spotify

Research date: 2026-12-22. Sources were read on that date unless noted.

## Question

Blindspot is a private, in-person blind test: one Angular + NestJS app on the Host's laptop, audio played once in the room from the Host Console browser tab, Players answering on their phones over the LAN, and the track's identity hidden until each Round's reveal. Only the Host has an account. It is personal and non-commercial, and never used in venues.

The current plan is Spotify, whose Developer Policy bans games, "including trivia quizzes" (§III.2), and requires cover art and metadata to be shown during playback (§II). The maintainer is going ahead with Spotify anyway. This note lists the alternatives and, for each one, what its own terms say about a game that hides the track until a reveal.

## Summary

| Source | Full tracks? | Game / quiz allowed? | Plays in a browser tab | Notes |
|---|---|---|---|---|
| Apple Music (MusicKit JS) | Yes, if the Host subscribes to Apple Music | No explicit ban in the DPLA. The App Store guideline bans previews as game soundtracks | Yes (MusicKit JS) | $99/yr developer membership. Metadata may only be used "in connection with" playback. Library playlists readable |
| Deezer API | No: 30 s previews through the public API. Terms allow sound only through the Deezer Widget | §III.6 bans games that "constitute or support a separate business". A private game isn't banned outright, but §III.3 (widget only) blocks raw preview playback | Widget only | Access is "selective" (by application). Public playlists readable without auth |
| YouTube (IFrame API) | Yes | No games clause, but the player can't be hidden, overlaid or audio-only | Yes, as a visible ≥200×200 player | Hiding the video (and its title) breaks III.I.6–7 and the RMF overlay rule |
| YouTube Music | No public API found | n/a | n/a | Its content is reachable only as YouTube videos |
| SoundCloud API | Yes, for `playable` tracks. Some tracks are `preview` or `blocked` | Bans using clips "to create games … to create a separate business". Needs sync licences for a game. Uploader credit and backlink required while streaming | Yes | Registering an app needs Artist Pro. Catalogue is mostly independent music |
| TIDAL Developer Platform | No: third parties get previews only | **Explicitly banned**: "Creation or inclusion of a game or quiz" | Yes (Player SDK) | Non-commercial only |
| Amazon Music Web API | Unclear (closed beta) | **Explicitly banned**: "game experience, including trivia quizzes" | Unclear | Closed beta, approved developers only. Must not obscure attributions |
| Host's local files (MP3/FLAC) | Yes | No platform terms apply | Yes (`<audio>`, Web Audio) | Host must own the files. Metadata is read from tags. Import from folders or M3U |
| Jamendo API | Yes (CC-licensed independent music) | No games clause. Free for non-commercial use | Yes (MP3 stream URL) | Must credit artists and backlink. Terms dated 2013 |
| Audius API | Yes | No games clause. Open Music License grants streaming rights | Yes | Attribution only required for commercial use. Catalogue is independent music |
| Free Music Archive | n/a | n/a | n/a | No current public API found |

**Recommended fallback: the Host's own local audio files.** It is the only option that plays full, recognisable commercial tracks with no platform terms to break. Hiding metadata until the reveal is trivial (the server reads the tags and the browser never needs them). It works offline on the LAN, and it fits the "audio plays once, in the room, from the Host Console" model. Its cost is curation: the Host has to own or rip the music, so there is no one-click playlist import from a streaming service. For a zero-cost legal catalogue, Jamendo or Audius work, but they hold independent music that guests won't recognise, which defeats a blind test. Apple Music is the only big streaming service without an explicit game ban, but it is a grey zone (see below).

## Findings by source

### Apple Music: MusicKit JS and the Apple Music API

- **Full tracks:** yes, for users with an Apple Music subscription. "With MusicKit on the Web, users can stream songs, music videos, and radio from Apple Music on your website" and, once users grant permission, they can "play any of the millions of songs in the Apple Music catalog" ([MusicKit overview](https://developer.apple.com/musickit/)). The DPLA requires that "full songs must be enabled for playback" whenever MusicKit offers playback ([Apple DPLA §3.3.6(D)](https://developer.apple.com/support/terms/apple-developer-program-license-agreement/)).
- **Accounts:** the Host needs an Apple Developer Program membership to sign developer tokens ("create a media identifier and private key to sign your developer tokens", [MusicKit](https://developer.apple.com/musickit/)). The membership is "99 USD per membership year" ([What's included](https://developer.apple.com/programs/whats-included/)). The Host also needs an Apple Music subscription. Players need nothing.
- **Browser playback:** yes, through MusicKit JS / MusicKit Web Components.
- **Playlist import:** yes. With user authorization the API can "create or modify playlists" and read the library ([MusicKit](https://developer.apple.com/musickit/)).
- **Games, hiding metadata, commercial use** (DPLA §3.3.6(D), read 2026-12-22; the page shows no revision date):
  - The API may only be used for "purposes … facilitating access to Your end users' Apple Music subscriptions".
  - "users must initiate playback and be able to navigate playback using standard media controls such as 'play,' 'pause,' and 'skip'". In a blind test the Host presses play, so this is plausibly met.
  - "You may play MusicKit Content only as rendered by the MusicKit APIs or MusicKit JS … (e.g., album art and music-related text from the MusicKit API may not be used separately from music playback or managing playlists)". This limits how metadata can be used. It does **not** require metadata to be shown during playback.
  - "You agree not to require payment for or indirectly monetize access to the Apple Music service".
  - The DPLA has **no explicit game or quiz ban**.
- **Related App Store rule:** App Review Guideline 5.2.5 says "Music from iTunes and Apple Music previews may not be used for their entertainment value (such as … the soundtrack to a game)" ([App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/)). It governs App Store apps and previews, not a self-hosted web app. Still, it signals that Apple dislikes catalogue music used as game content. Guideline 4.5.2(ii) adds: "if you want your app to play a specific song at a particular moment … you'll need to contact rights-holders directly".
- **Verdict:** a grey zone. The terms have no explicit ban, and the Host-initiated, full-song, subscriber-only setup matches the DPLA's wording. The spirit of 5.2.5 and 4.5.2(ii) points the other way. Developer forum threads asking exactly this question (for example [thread 850156](https://developer.apple.com/forums/thread/850156) and [thread 848839](https://developer.apple.com/forums/thread/848839)) show no official answer in search results.

### Deezer

- **Terms:** [Deezer for Developers Terms of Use](https://developers.deezer.com/termsofuse), "Last updated: 27 October 2026".
  - **Access:** "Access to the Services is granted on a selective basis", and Deezer "may approve, reject, or conditionally approve any application" (§II a–b).
  - **Use:** limited to "the private, personal and non-commercial purpose(s) described and approved in its application" (§III.1). Blindspot fits that.
  - §III.3: "Access by users to sound recordings (whether excerpts or full-length sound recordings) … is only authorised through the Deezer Widget, to the exclusion of any other use or access." Playing the API's raw `preview` MP3 in an `<audio>` element would breach this.
  - §III.6: "The Developer is not authorised to use the sound recordings … to create games or other applications that constitute or support a separate business." The best reading is that it targets games run as a business, not a private party game. That reading is an inference, not something Deezer states.
  - §III.2: "The Developer shall not combine any Content with visual or audiovisual images."
  - The terms say nothing about hiding metadata.
- **Full tracks:** no. The public API returns a ~30 s `preview` URL. Checked live: `GET https://api.deezer.com/track/3135556` returned `duration: 226` and a `preview` MP3 URL on `cdnt-preview.dzcdn.net`. Full-length playback would need the widget and a Deezer account.
- **Playlist import:** public playlists are readable without auth (`GET https://api.deezer.com/playlist/{id}/tracks` returned tracks with ISRCs, checked live).
- **Browser:** only through the Deezer Widget (an iframe that shows the track). Hiding it to hide the identity would conflict with the widget-only rule.
- **Verdict:** it doesn't fit as written. The only allowed playback path (the widget) shows the track, and raw previews are outside the terms.

### YouTube / YouTube Music

- **Policies:** [YouTube API Services Developer Policies](https://developers.google.com/youtube/terms/developer-policies). The page shows no revision date and points to the ToS revision history.
  - III.I.6: you must not "modify, build upon, or block any portion or functionality of a YouTube player".
  - III.I.7: you must not "separate, isolate, or modify the audio or video components of any YouTube audiovisual content".
  - III.I.9: you must not "play content, including audio or video components, from a background player".
  - III.F.2.c: you must not "interfere with or obscure any attribution provided by YouTube".
  - There is no game or quiz clause.
- **Required Minimum Functionality:** "Embedded players must have a viewport that is at least 200px by 200px", and "You must not display overlays, frames, or other visual elements in front of any part of a YouTube embedded player". Autoplay may not start "until the player is visible" ([RMF](https://developers.google.com/youtube/terms/required-minimum-functionality)).
- **Full tracks:** yes, as videos. No account is needed to play them. API keys come from a Google Cloud project, which the Host can create. Playlist import works through the Data API (playlistItems).
- **Hiding the track identity:** not allowed. The video and its title show in the player, and hiding, covering or shrinking the player, or playing audio only, breaks III.I.6, III.I.7 and the RMF. It would only comply if the Host Console screen is out of the Players' sight, and that is a design constraint, not a loophole.
- **YouTube Music:** no separate official developer API was found. YouTube Music content is reachable only as ordinary YouTube videos under the same policies.

### SoundCloud

- **Terms:** [SoundCloud API Terms of Use](https://developers.soundcloud.com/docs/api/terms-of-use), "Effective Date: 30 March 2024".
  - Prohibited: "to incorporate, synchronize or use User Content with or into any advertisement, game, video, film or other audiovisual work, or any other application, unless you've obtained all relevant licenses, including synchronization licenses".
  - Also: "You must not use clips of User Content to create games or other applications to create a separate business."
  - Attribution "when displaying or streaming User Content": the app must credit the Uploader and SoundCloud and include "clearly visible backlinks". That conflicts with hiding the identity during playback.
  - "Use of the SoundCloud API is permitted for some commercial purposes".
- **Access:** "You need a SoundCloud Artist Pro subscription to register API applications and receive credentials" ([Register an app](https://developers.soundcloud.com/docs/api/register-app)).
- **Full tracks:** tracks are `playable` ("fully streamable"), `preview` or `blocked`. "Public tracks can be streamed without a user session." Playlists can be read ([API guide](https://developers.soundcloud.com/docs/api/guide)).
- **Verdict:** doesn't fit. The game clause needs sync licences, attribution has to be visible while streaming, and the catalogue is patchy for mainstream hits.

### TIDAL

- **[Developer Guidelines v3.0](https://developer.tidal.com/documentation/guidelines/guidelines-developer-guidelines)**, "Version 3.0 as of May 6, 2024" (text read from the portal's bundled page source):
  - §III Prohibited Offerings, without TIDAL's express written approval: "Creation or inclusion of a game or quiz in or as Your Offering".
  - Also prohibited: "Offering products or services targeted for use by businesses (it being understood that the TIDAL Service is for private use only, and use in commercial or public settings is not permitted)".
  - Playback: "Playbacks will only be available through our SDKs, namely, an official, unmodified version of the TIDAL Player module".
  - Branding: "Your Offering must include TIDAL branding together with a link back to the TIDAL Service."
- **[Developer Terms v3.0](https://developer.tidal.com/documentation/guidelines/guidelines-developer-terms)** (May 6, 2024): the tools may be used "for the sole purpose of developing and distributing non-commercial applications, websites or services".
- **Full tracks:** no. "By using an official, unmodified version of the Player module, third-party applications can include playback of TIDAL previews" ([API/SDK overview](https://developer.tidal.com/documentation/api-sdk/api-sdk-overview)). The web Player is `@tidal-music/player` ([tidal-sdk-web](https://github.com/tidal-music/tidal-sdk-web)).
- **Verdict:** explicitly banned, and previews only.

### Amazon Music

- **Availability:** "The APIs are currently in closed Beta status and access is limited to already approved developers" ([Web API overview](https://developer.amazon.com/docs/music/API_web_overview.html)). Playlist endpoints exist, but whether playback means full tracks or previews isn't stated publicly.
- **[Amazon Music Program Requirements](https://developer.amazon.com/docs/music/requ_AM-Program-Requirements.html)**, "Updated October 29, 2024":
  - §2.7: you may not "incorporate Amazon Music Service content into a game experience, including trivia quizzes".
  - §3.2: you must not "remove, modify or obscure, any attributions".
  - §3.9: content must be DRM-protected.
- **Verdict:** explicitly banned, and closed anyway.

### The Host's own local audio files

- **Full tracks:** yes. No developer account or subscription is involved, and only the Host handles files.
- **Browser playback:** `<audio>` and Web Audio play MP3 in every major browser. FLAC plays in Chrome, Edge, Firefox (51+ desktop) and Safari (11+) ([MDN audio codecs](https://developer.mozilla.org/en-US/docs/Web/Media/Guides/Formats/Audio_codecs)). The NestJS server can serve files from a Host-chosen folder over the LAN. Only the Host Console needs them.
- **Hiding metadata:** fully under Blindspot's control. The server reads tags (title, artist, ISRC, cover art) and sends them only at the reveal.
- **Playlist import:** from folders or M3U/M3U8 files. There is no streaming-service import, though a Host could match a Spotify playlist against the local library by artist/title or ISRC.
- **Terms:** no platform terms apply. The only remaining question is copyright law on performing owned recordings at a private gathering, which varies by jurisdiction and is out of scope here.
- **Verdict:** the best fallback.

### Open and purpose-built catalogues

- **Jamendo:** the [API Terms of Use](https://devportal.jamendo.com/api_terms_of_use) say "The API may be used freely for non-commercial uses". Apps must credit "the JAMENDO Members as the creators of the Content" and provide "a direct backlink from each Content", which can be done at the reveal. There is no games clause. The terms were "last modified on September 17, 2013". The track `audio` field is a stream URL (default "low bitrate mp3"; `audioformat` can request mp32, ogg or flac), and a `client_id` is required ([tracks endpoint](https://developer.jamendo.com/v3.0/tracks)). Every track is Creative Commons, and CC licences need attribution. The music is legal but unknown to most guests.
- **Audius:** the [Open Music License](https://openaudiofoundation.org/open-music-license.pdf) ("Last Updated: 2 July, 2025") grants Music Players the right to "reproduce, publicly perform, distribute, electronically or digitally transmit, stream" licensed material (§1.2). Attribution is required only "If a Licensee licenses the Licensed Material for commercial purposes" (§1.5). There is no games clause. The API is described as "a free, open, Spotify-alternative API" ([REST API guide](https://docs.audius.co/developers/guides/rest-api)). The catalogue is independent and user-uploaded.
- **Free Music Archive:** no current public API was found. Secondary sources report that the API was shut down. FMA's own pages had no dated notice, so this is unconfirmed.

## Open questions

- **Apple:** only Apple Developer Relations can give a binding answer on whether a Host-run, non-monetised blind test complies with DPLA §3.3.6(D). Nothing public settles it.
- **Deezer:** how Deezer reads §III.6 for a private, non-business game, and whether the widget can play while visually hidden, would need a written answer from Deezer.
- **Amazon:** what the Amazon Music beta allows for playback isn't public.
