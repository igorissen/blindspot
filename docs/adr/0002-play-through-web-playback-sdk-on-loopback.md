# Play through the Web Playback SDK in the Host Console, opened on 127.0.0.1

Audio plays from Spotify's Web Playback SDK, running in the **Host Console**'s browser tab. Spotify Connect is not supported. The SDK needs Encrypted Media Extensions, which browsers only allow in a secure context. Plain HTTP on a LAN IP is not a secure context, but `http://127.0.0.1:<port>` is. Spotify also rejects `localhost` as a sign-in redirect and allows plain HTTP only on a loopback IP. So the Host opens the Host Console at `http://127.0.0.1:<port>` on the laptop running the server. The **Player Controllers** use the laptop's LAN IP, because they never play audio. The **Board**, a window on the same laptop, opens at `http://127.0.0.1:<port>` too, because only loopback may connect to it (ADR 0003).

## Consequences

- **The server drives playback.** The Host Console creates the SDK player and reports its device id. The server starts each **Round** with the Web API (`PUT /me/player/play` with the track and `position_ms`). The Round's timer starts when the Host Console reports that the track is playing, and the server tells the Host Console to pause at the end of the Round.
- **The Host must click before audio can play.** Browsers block audio until the user interacts with the page, so the Host Console has a setup step where the Host clicks once to unlock playback.
- **Track details stay inside the Host Console.** The SDK device is named "Blindspot", and `enableMediaSession` is off, so the operating system's media controls don't show the track. The Host's other Spotify apps still show what's playing.
- **Spotify Premium is detected at setup.** Spotify no longer reports the account's plan, so the SDK's `account_error` tells the Host that Blindspot needs Premium.
- **An unsupported browser is a hard stop.** If the SDK can't start, the Host Console says to open it in a supported browser at 127.0.0.1. Nothing falls back to Connect.

## Considered Options

- **Spotify Connect** (play on the Host's phone or speaker through the Web API). Rejected: every pause is a network round trip, playback position has to be polled, device ids change, and the target device shows the track.
- **SDK first, with a manual or automatic switch to Connect.** Rejected: it means building and testing two players for a rare failure.
- **Spotify Soloist** (Spotify's official headless Connect client, run locally). Rejected for the same reasons as Connect, and the Host would have to install it as well.
