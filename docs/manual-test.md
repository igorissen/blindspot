# Manual test

The automated tests run against a fake music source and emulated phones. This checklist covers what they can't: real Spotify, real phones, the TV and the Themes.

Run it before tagging v1, and after any change to the Spotify adapter (`apps/server/src/music/spotify/`) or the Host Console's audio (`apps/web/src/app/host/`). Tick every box. Anything that fails is a bug to file, not a box to skip.

## What you need

- The laptop running Blindspot, plugged in, with `MUSIC_SOURCE=spotify` and your developer app set up as the README says.
- A Spotify Premium account, and a free Spotify account for the Premium check.
- A Playlist of your own with at least 6 tracks, one of them a track Spotify can't play in your country if you have one.
- The TV, connected to the laptop as a second screen.
- Two real phones on the laptop's Wi-Fi: one iPhone in Safari, one Android phone in Chrome.
- Chrome on the laptop, and Firefox for the unsupported browser check.

Start with `npm install && npm start`.

## Setup

- [ ] Open the Host Console at `http://127.0.0.1:8888/host`. Click **Sign in to Spotify**, sign in with the Premium account, and you land back on the Host Console signed in.
- [ ] Your Playlists are listed. A Playlist Spotify owns, such as Today's Top Hits, shows greyed out with a reason.
- [ ] Pick your Playlist. It loads with a count of loaded and skipped tracks.
- [ ] Paste the same Playlist's link from **Share › Copy link to playlist**. It loads too.
- [ ] Open the Spotify app on your phone and look at its devices list: it shows a device named **Blindspot**.

## Spotify can't start

- [ ] **Premium**: log out of spotify.com in the laptop's browser, open `http://127.0.0.1:8888/login` and sign in with the free account. Back on the Host Console, it says **Blindspot needs Spotify Premium** and offers **Sign in with a Premium account**. Log out of spotify.com again, click it and sign in with the Premium account: the message goes.
- [ ] **Unsupported browser**: in Firefox, turn off **Settings › General › Play DRM-controlled content**, then open `http://127.0.0.1:8888/host`. Once signed in, the Host Console says **Spotify can’t play in this browser** and names `http://127.0.0.1:8888/host`. Turn DRM back on.
- [ ] **Wrong address**: on the laptop, open the Host Console at the laptop's LAN IP, such as `http://192.168.1.20:8888/host`. It refuses to open and says the Host Console opens only at 127.0.0.1.

## A Session on real phones and the TV

- [ ] Drag a window with the Board, `http://127.0.0.1:8888/board`, onto the TV and make it full screen. It's readable from the sofa.
- [ ] Click **Start Session**. The Board shows the Join URL as a QR code and as text. The Lobby Theme starts on the laptop, and the Host Console's header shows its Spotify track.
- [ ] Reload the Host Console in Joining. It stays silent until you click anywhere on it, then the Lobby Theme plays again.
- [ ] Scan the QR code with the iPhone's camera, and type the Join URL into the Android phone. Both open the Player Controller.
- [ ] Join with a Nickname on each phone. Both appear on the Host Console and on the Board, each with their own neon color.
- [ ] Start Round 1. The Lobby Theme fades out and stops before the track starts: they never play together. The track plays from the laptop's speakers or the TV, and its countdown starts on every display only once it is heard.
- [ ] Neither the Board nor the phones show the track: no title, artist or cover. The laptop's media controls and lock screen don't show it either.
- [ ] Type a Guess on each phone. Send one field and pass the other. The Board's Race shows who sent or passed which field, never what they typed.
- [ ] Lock the iPhone during a Round, then unlock it. The Player Controller is back where it was, with the same Nickname and Points.
- [ ] At the Reveal the music pauses, and every display shows the track and the Guesses. A right Guess scores, with the Speed Bonus for the first. Only once the track has stopped does the Reveal Theme start, on repeat.
- [ ] Tap a Guess on the Host Console to make a Host Call. The Points change on every display, and the Guess is tagged "Host call". The Reveal Theme plays on without restarting.
- [ ] Turn **Music** off in the header. The Theme fades out, and the next Round's track still plays. Reload the Host Console: **Music** is still off. Turn it back on.
- [ ] Move the volume slider while a track plays. The music gets louder or quieter without pausing.
- [ ] Skip the track up next, void a Round, and end a Round early. Each does what it says. No Theme plays after a voided Round.
- [ ] If your Playlist has a track Spotify can't play, a Round reaches it and the Host Console toasts that it was skipped.
- [ ] Reload the Host Console mid-Round. It offers **Click to resume music**, and the track plays on from where it would be by now.

## The music stopping

- [ ] **Sign out everywhere**: during a Round, open your account on spotify.com in another browser or on your phone and click **Sign out everywhere**. Spotify decides how soon it signs out the Host Console's tab: give it two minutes, and note in the run if nothing happens. The Host Console shows the **Music stopped** banner with why, **Sign in again** and **Reconnect**, and the Round runs on to its timer.
- [ ] Click **End Round early**. At the Reveal, **Start Round** is unavailable while the banner shows, and says why.
- [ ] Click **Reconnect**. It says **Reconnecting…**, then either the banner goes, or it stays and says **Still stopped:** with why, and **Reconnect** works again.
- [ ] If the banner stayed, click **Sign in again**, sign in with the Premium account and come back to the Host Console. The banner goes on its own, and **Start Round** works again.

## The Results and the Results Theme

- [ ] Play to the last Round, or **End Session** from the ⋯ menu, then click **Final results**.
- [ ] The Reveal Theme fades out, then after a short silence the drumroll plays, then the celebration loop, at the Host Console's volume. Nothing overlaps.
- [ ] The Board shows a podium for the first three ranks, the Host Console lists the final Standings, and each phone shows the Player's own rank.
- [ ] Click **New Session**. The Results Theme stops, and everything goes back to Setup.
