# Play Themes between Rounds, from Spotify, never mixed with other audio

ADR 0001 allowed one sound effect, a winner sound at the end of the **Session**, because Spotify's Developer Policy forbids mixing its content with other audio. This replaces that clause: the **Host Console** plays a **Theme** whenever no **Round**'s track is playing. There are three: a **Lobby Theme** while **Players** join, a **Reveal Theme** at each **Reveal**, and a **Results Theme** at the **Results**. Under Spotify, each Theme is a Spotify track, fixed in the code, played on the same "Blindspot" device as the Rounds. A shipped, free-to-use audio file stands in whenever Spotify can't play it. Nothing plays over anything else: a Spotify track is never mixed with another sound. The rest of ADR 0001 still holds.

## Consequences

- **One sound at a time.** The Lobby Theme and the Reveal Theme fade out on the Host's _Start Round_ click, before the server starts the Round's track. The Reveal Theme starts only once the Host Console has seen the Round's track pause. At _Final results_, the Results Theme's drumroll, a shipped file, waits until the Reveal Theme has faded out and paused.
- **A Theme is never a Round.** Starting a Theme never starts a Round's timer, a Theme that fails never counts towards the failures that stop the music, and _Start Round_ always replaces it.
- **A few tracks per Theme, one per Session.** Each Theme has a few Spotify tracks, one picked at random when the Session is created. It plays whole, from the start, on repeat: Spotify can't loop a section without a gap.
- **Files as the fallback.** Each Theme also has one shipped MP3 loop, under 1 MB, CC0 or CC-BY, credited in `LICENSES.md` and the README. It plays under the fake music source, and whenever Spotify can't play the Theme. The synthesized winner fanfare is deleted.
- **The Host can turn them off.** A remembered **Music** toggle, next to the volume slider, silences every Theme without muting the Rounds' tracks. Themes follow the same volume.
- **The Host Console shows the Theme's track**, as it does any Spotify track (ADR 0001). The **Board** and the **Player Controllers** show nothing of it.

## Considered Options

- **Keep only the winner sound.** Rejected: the lobby and the Reveals are silent, and the room loses the game-show energy that Themes add.
- **Only shipped files.** Rejected as the main source: the free-to-use tracks found sound less polished than the Spotify tracks the maintainer chose. Kept as the fallback.
- **Free To Use or Bensound files.** Rejected: their free licences cover only videos on social platforms, and even their paid licences forbid making the files available to others, which a public repo does. Their tracks are played from Spotify instead, under the Host's own account.
- **Synthesize the Themes with Web Audio**, like the old fanfare. Rejected: it sounds like a chiptune.
- **The Host's own audio files, or Themes the Host picks at Setup.** Rejected for now: more setup for every Host.
- **Loop a section of a Spotify track.** Rejected: jumping back leaves a gap each loop.
