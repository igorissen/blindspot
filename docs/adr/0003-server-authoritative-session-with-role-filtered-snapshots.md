# Server-authoritative Session with role-filtered snapshots, and a loopback-only Host Console and Board

The server owns the whole **Session**:

- Its rules are a pure function, `decide(state, command, now) → { state, effects[] }`. The phases run **Setup** → **Joining** → **Round** → **Reveal** → … → **Results**. A **Round** the **Host** voids ends in a `voided` phase instead of its **Reveal**, between Rounds like a Reveal but with nothing shown or scored (#49).
- Clients send commands over Socket.IO. After every change, the server pushes a full snapshot of the Session, filtered for each role, to every display the change can show on. A **Draft** shows only in its own **Player**'s snapshot, so it is pushed only to that Player's Controllers.
- The **Board** and **Player Controller** snapshots never include the track before its **Reveal**. Before the **Reveal**, each **Player**'s snapshot includes only their own **Guess** text; the Reveal shows every Player's Guesses.

So the browser never holds an answer it shouldn't show. Spotify's policy requires the Board and Player Controllers to hide the track, and a curious Player can't find it in the network traffic.

The Host Console and the Board accept connections only from the loopback address, and only one of each at a time. A new connection takes over and the old one is told so. Players reach the same port over the LAN, so these roles are protected by where the connection comes from, not by a password or pairing step.

## Consequences

- **The Board must run on the Host's laptop.** It's a browser window on the laptop, shown on the TV over HDMI or AirPlay. A smart TV's browser or a phone can't be the Board.
- **The Host Console and Board need no login or pairing.** Opening `/host` or `/board` from a phone is refused. Refreshing either one on the laptop simply takes over.
- **Reconnecting is easy.** Every connect gets a full snapshot. Players identify themselves with a server-issued `playerToken`, which is valid for one Session only. Starting a new Session makes old tokens invalid.
- **Time belongs to the server.** `decide` receives `now` instead of reading the clock. A Round timeout comes back in as a command, so the rules can be tested without timers, sockets or Spotify. Clients only display a countdown to `roundEndsAt`.
- **Side effects are data.** Effects such as playing a track, pausing, scheduling a timeout and broadcasting are carried out by thin NestJS adapters. The Spotify seam (`MusicSource`) is one of them.

## Considered Options

- **Clients hide the answer in the UI** (one broadcast for everyone). Rejected: the track would be visible in the browser's devtools, and the policy constraint would depend on UI code.
- **Diffs instead of full snapshots.** Rejected: the state is tiny, and diffs make reconnects harder.
- **A host secret printed at startup, or Spotify sign-in, to identify the Host.** Rejected: checking for loopback can't be faked from the LAN and asks nothing of the Host.
- **Board on any LAN device, first connection holds it.** Rejected: it needs a release or grace-period rule, and a Player could still grab it.
- **Effect for the Session core and its adapters.** Rejected: the pure reducer already takes time as input and returns effects as data, and Effect's Layers would duplicate NestJS's dependency wiring. See the research on the `research/effect-ts` branch.
