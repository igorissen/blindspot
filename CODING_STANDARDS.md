# Coding standards

The judgement calls a reviewer checks a diff against. Anything a tool can check belongs in ESLint, TypeScript or the pre-push checks in `AGENTS.md` instead.

`GLOSSARY.md` and every ADR in `docs/adr/` are binding. When a change contradicts an ADR, cite it by number and treat it as a finding, even if the change looks like an improvement.

## Domain language

- Names in code, tests, UI copy and commits use the `GLOSSARY.md` terms (**Session**, **Round**, **Guess**, **Reveal**, **Host Console**, **Board**, **Player Controller**…), never the synonyms it lists under _Avoid_.

## What each display may know (ADR 0001, ADR 0003)

- The Board and the Player Controllers receive nothing that identifies the current track before its Reveal: no title, artist, cover, album, Spotify id or URI, not even in a field the UI ignores.
- Before the Reveal, each Player's snapshot carries only their own Guess text, and the Board's carries none.
- Only the Host Console shows track details before the Reveal.

## The Session core (ADR 0003)

- Game rules live in `decide(state, command, now)`. Code outside it carries out effects and never decides game outcomes.
- The core reads no clock, starts no timers and does no I/O: time arrives as `now`, and timeouts come back as commands.

## Spotify (ADR 0001)

- Spotify-specific code stays behind the `MusicSource` seam.
- Guesses are matched as plain strings on the server. Track metadata never goes to an LLM.
- Themes play only on the Host Console, only while no Round's track plays, and never mixed with another sound (ADR 0006).

## Running locally (ADR 0004)

- The Session lives in memory only and is never written to disk.
- The Player Controller is served over plain HTTP, so it uses only APIs available outside a secure context: no Screen Wake Lock, service workers, clipboard API or `crypto.randomUUID()`.

## Tests

- Tests drive behaviour through the highest seam: `decide()` for rules, real sockets for the gateway, the router or rendered DOM for Angular. A test that reaches into internals or private state is a finding.
