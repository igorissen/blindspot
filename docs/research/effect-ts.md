# Effect for the Session domain core

Research for [#21](https://github.com/igorissen/blindspot/issues/21), raised while grilling [Architecture (#11)](https://github.com/igorissen/blindspot/issues/11). Researched on 2026-12-22.

**Question.** Should the **Session** core (`decide(state, command, now) → { state, effects[] }`) and the thin NestJS adapters around it be written with [Effect](https://effect.website) instead of plain TypeScript?

**Recommendation: plain TypeScript** for the core and the adapters. Validate incoming socket commands at the gateway with a schema library, and import only *types* from `packages/shared` in Angular. Effect Schema is a reasonable choice for that validator, but it is not a reason to adopt Effect anywhere else. Revisit Effect for the adapters only if they grow real concurrency and resource problems (see [When to revisit](#when-to-revisit)).

## Current state of Effect (as of 2026-12-22)

| Fact | Value | Source |
| --- | --- | --- |
| Latest `effect` | **4.2.1**, published 2026-12-06 (`latest` dist-tag) | `npm view effect dist-tags time` |
| 4.0.0 | Published 2026-10-01; the release post was last updated Sep 30, 2026 | npm; [Effect 4.0 release post](https://effect.website/blog/releases/effect/40) |
| 3.x | Still patched: `prev` tag is 3.22.6 (2026-12-02) | npm |
| Support | 4.x is LTS: bug fixes until Sep 2029 or one year after 5.0, whichever is later; security fixes until Sep 2029 or two years after 5.0 | [release post](https://effect.website/blog/releases/effect/40), `effect` README |
| Requirements | TypeScript ≥ 5.9, `strict: true`, Node ≥ 22.19 | `effect@4.2.1` README |
| Module format | ESM only (`"type": "module"`, no `require` condition) | `effect@4.2.1/package.json` |
| Dependencies | None at runtime | [release post](https://effect.website/blog/releases/effect/40) |
| Packaging | One shared version across the ecosystem. `@effect/platform`, `@effect/rpc` and others are merged into `effect` (`effect/http`, `effect/rpc`, `effect/socket`, …). `@effect/vitest@4.2.1` is separate and needs `vitest >=5 <6` | [MIGRATION.md](https://github.com/Effect-TS/effect/blob/main/MIGRATION.md); npm |
| Stability | `Effect`, `Schema`, `Clock`, `Layer`, `Context`, `Fiber`, `Scope` and `testing/TestClock` are tagged `@stability stable`. The `effect/schema`, `effect/socket`, `effect/http`, `effect/rpc` and similar subpaths are `@stability unstable`, so minor releases may break them | `.d.ts` files of `effect@4.2.1`; [MIGRATION.md](https://github.com/Effect-TS/effect/blob/main/MIGRATION.md) |
| Repo | [Effect-TS/effect](https://github.com/Effect-TS/effect), MIT, about 18k stars, active (4.2.1 released 2026-12-06) | GitHub API |

**Maturity verdict:** v4 is about 12 weeks old and stable, with an LTS commitment. Maturity is not a reason to avoid it. It is a reason to avoid v3 for new code.

For comparison, the repo would pair it with `@nestjs/core` 12.7.4 (also ESM-only, `"type": "module"`) and `@angular/core` 22.3.4. Both are current `latest` on npm.

## What Effect would buy here, item by item

The baseline matters. The architecture already makes the core **pure and deterministic**: `now` is passed in, and timers, audio and broadcasts come back as *data* (`scheduleTimeout`, `playTrack`, `pauseAudio`, `broadcast`) for adapters to run. Most of what Effect offers solves problems that this design has already pushed out of the core.

### Typed errors
Effect tracks failures in the type (`Effect<A, E, R>`) ([two error types](https://effect.website/docs/v4/error-management/two-error-types)).

- **Core:** `decide` has no I/O, so its "errors" are rejected commands (a Guess after the Reveal, a second Guess on a locked field). A discriminated union return value (`{ state, effects, rejected?: Reason }`) gives the same exhaustiveness with no new concepts.
- **Adapters:** the failures that matter here are Spotify calls (token expiry, device gone). Typed errors would help, but there are only a handful of them, and they sit behind the one `MusicSource` seam.

**Gain: small.**

### Clock / TestClock for Round timers
`TestClock` is a clock that "does not progress on its own". `TestClock.adjust("1 minute")` runs every effect scheduled up to that point. Tests fork the timed effect, adjust, then join ([TestClock docs](https://effect.website/docs/v4/testing/testclock)).

- **Core:** time already enters `decide` as `now`, and a timeout is a command the adapter feeds back (for example `roundTimedOut`). A test simply calls `decide(state, { type: 'roundTimedOut', round }, now + 30_000)`. No clock needs to be virtualised.
- **Adapter:** one `setTimeout` per scheduled timeout, keyed by Round and cleared when the Round ends. Vitest fake timers or an injected scheduler cover it.

**Gain: none in the core, small in the adapter.**

### Layers / Context for the `MusicSource` seam
Services are declared with `Context.Service` and provided by `Layer.succeed` / `Layer.effect`. Tests swap `…Live` for `…Test` layers ([Layers docs](https://effect.website/docs/v4/requirements-management/layers)).

- NestJS already *is* the DI container. Its custom providers swap implementations with a Symbol token plus `useValue` / `useFactory` ([custom providers](https://docs.nestjs.com/fundamentals/custom-providers)), which is the same seam with the tool the server already uses.
- Running both containers means two composition roots and two lifecycle systems.

**Gain: negative (duplication).**

### Schema for socket commands
`effect/Schema` is stable. It decodes `unknown` input, can emit Standard Schema V1 (`Schema.toStandardSchemaV1`) and generate JSON Schema ([Schema intro](https://effect.website/docs/v4/schema/introduction), [Standard Schema](https://effect.website/docs/v4/schema/standard-schema)).

- It fits a NestJS gateway as a custom pipe. The Nest docs show the pattern with Zod (`PipeTransform` calling `schema.parse()`) ([pipes](https://docs.nestjs.com/pipes)). In a gateway the pipe must throw `WsException` and can be bound per payload with `@MessageBody(pipe)` ([gateway pipes](https://docs.nestjs.com/websockets/pipes)).
- Verified locally: a 3-command `PlayerCommand` union (`joinSession`, `submitGuess`, `pass`) type-checks under TS strict and decodes correctly with `Schema.decodeUnknownExit`. `toStandardSchemaV1` returns a `~standard` object (`version`, `vendor`, `validate`).

**Gain: real, but any schema library gives the same gain** (see bundle numbers below).

### Scope / Fiber for timers
Fibers can be interrupted and Scopes release resources deterministically ([fibers](https://effect.website/docs/v4/concurrency/fibers), [scope](https://effect.website/docs/v4/resource-management/scope)). Effect would let a Round timer be a fiber that is interrupted automatically when the Round's scope closes.

- **What this replaces:** one timer handle per Session, cleared on the next phase change.
- **Why it is not needed:** the server runs one Session for one Host and a handful of Player phones. There is no fan-out of concurrent work to structure.

**Gain: small.**

## Coexistence with NestJS and Socket.IO

- **No official integration.** NestJS documents no Effect support. The only npm package found, `@nestjs-effect/core`, is at 0.1.6 and was last published 2025-04-26, before v4, so treat it as stale.
- **The pattern Effect itself documents** for frameworks that own the entry point is `ManagedRuntime.make(appLayer)`, then `runtime.runPromise(effect)` at each boundary and `runtime.dispose()` on shutdown ([runtime docs](https://effect.website/docs/v4/runtime)). In Nest that means:
  - a `useFactory` provider that returns the runtime;
  - `dispose()` called in a shutdown hook;
  - every `@SubscribeMessage` handler doing `await runtime.runPromise(...)`.
  It works, but every adapter becomes a translation between Nest DI and Effect's Context.
- **Module format.** Effect 4 and Nest 12 are both ESM-only. Node ≥ 22.19 is required by Effect, so the server's Node floor rises to 22.19 (Node 24 was used here).
- **Socket.IO.** Effect's own `effect/socket` is `@stability unstable` and would duplicate the Nest gateway, so it is not useful here.

## Shared contracts in Angular, and the bundle cost on phones

- **Compatibility.** Angular's default `application` builder bundles with esbuild and accepts ESM third-party code ([build system](https://angular.dev/tools/cli/build-system-migration)). Effect Schema therefore *works* in Angular.
- **Cost.** Measured locally with esbuild 0.28.2 (`--bundle --minify --format=esm`), the same bundler Angular uses. Each bundle contains the 3-command union and one decode call:

| Bundle | min | **gzip** |
| --- | ---: | ---: |
| `import { Schema } from "effect"` (barrel) | 314 KB | **102 KB** |
| `import * as Schema from "effect/Schema"` (deep import) | 77 KB | **26 KB** |
| Effect runtime only (`Context.Service` + `Layer` + `Effect.sleep`, deep imports) | 46 KB | **17 KB** |
| `zod` 4.6.7 (classic) | 444 KB | 90 KB |
| `zod/mini` 4.6.7 | 18 KB | 6.3 KB |
| `valibot` 1.6.0 | 5 KB | **1.9 KB** |

- **Barrel vs deep import.** The Effect team's "7.1 kB minimal program" figure ([release post](https://effect.website/blog/releases/effect/40)) is for a minimal program. Importing Schema from the root barrel cost about 4× more than the deep import in this test, so deep imports matter if Effect ever ships to the browser.
- **The bigger point: the phones don't need to run the schemas at all.**
  - The server is authoritative and validates every command. The Player Controller only *sends* commands and *receives* role-filtered snapshots from a trusted server.
  - If `packages/shared` exports schemas plus `type X = Schema.Type<typeof X>` (or the equivalent for any library), Angular should use `import type` only. Validation code then never reaches `/play`, whichever library is chosen.
  - Keep the schema values in a separate entry point (for example `@blindspot/shared/schemas`) so they can't leak into the web bundle by accident.

## Learning cost

- **The docs say so themselves:** "Effect's concepts may be new to you, and might not completely make sense at first", and they recommend a five-step learning path ([Why Effect](https://effect.website/docs/v4/getting-started/why-effect), [docs home](https://effect.website/docs/)).
- **All-in means learning a lot:** `Effect.gen`, the three type parameters, `Context.Service`/`Layer`, fibers and forking, Scope, `Schema`, the `@effect/vitest` test style, and reading `Cause` traces. That is a lot for a game whose core is one reducer.
- **v4 renamed much of v3** (`Context.Tag` → `Context.Service`, `catch*` renames, `Runtime<R>` removed; [MIGRATION.md](https://github.com/Effect-TS/effect/blob/main/MIGRATION.md)). Much of the community material online and in models' training data shows the v3 API. That adds friction for agent-written code too.
- **Schema alone is cheap to learn.** It reads like Zod.

## Testing compared with plain reducer tests

| | Plain `decide` | Effect core |
| --- | --- | --- |
| A test is | `expect(decide(s, cmd, t)).toEqual({ state, effects })` | `it.effect(() => Effect.gen(function* () { … }))` with layers provided |
| Time | pass `now` explicitly | `TestClock.adjust`, fork-then-join choreography |
| Effects | asserted as plain data (`effects[]`) | asserted via test layers or recorded calls |
| Runner | Vitest only | Vitest 5 + `@effect/vitest` |

The effects-as-data design is already the strongest testing story: every rule is a synchronous, deterministic function call, and the full Session (Setup → Lobby → Round → Reveal → … → Final) can be replayed as a list of commands. Effect adds ceremony there and no extra determinism.

## Options compared

| Option | Buys | Costs |
| --- | --- | --- |
| **All-in Effect** | Typed errors, Scope/Fiber timers, TestClock, one idiom throughout | Two DI systems in Nest, a `ManagedRuntime` bridge in every handler, steep learning, tests become effectful, and the core loses its plain-function simplicity |
| **Effect only at the edges** (Schema, maybe adapters) | Stable, Standard-Schema-compatible validation, a door left open to more Effect later | 26 KB gzip if it ever reaches the browser, a dependency on a large framework for one feature, Node ≥ 22.19 |
| **Plain TypeScript** | Simplest; fits the pure reducer and Nest DI as they are; no new runtime | Typed adapter errors and timer cleanup are hand-written, but they are small |

## Recommendation

**Plain TypeScript** for the Session core and its Nest adapters.

1. Keep `decide(state, command, now)` pure, with effects as data and timeouts fed back as commands. Test it with plain Vitest.
2. Validate inbound socket commands at the gateway with a schema pipe that throws `WsException`.
   - Define the schemas in `packages/shared` behind a server-only entry point, and have Angular `import type` from it.
   - Any Standard Schema library works. Valibot (1.9 KB gzip) or `zod/mini` are the light choices. Effect Schema is fine if the team prefers it, but by itself it doesn't justify Effect.
3. Use Nest custom providers (a Symbol token plus `useValue`/`useFactory`) for the `MusicSource` seam, with a fake implementation in tests.

### When to revisit
Reconsider **Effect in the adapters only** (never the reducer) if the Spotify adapter grows into something with real concurrency and resource handling:

- token refresh;
- retries with backoff;
- playback-state polling;
- several resources whose cleanup order matters.

That is where `Schedule`, `Scope` and typed errors earn their cost. If that happens, use v4 with deep imports (`effect/Effect`, `effect/Schema`) and wrap it behind the existing Nest provider with a `ManagedRuntime`.

## Method notes

- Versions come from `npm view` on 2026-12-22. Stability tags come from the shipped `.d.ts` files of `effect@4.2.1`.
- Bundle sizes come from a scratch project (`effect@4.2.1`, `zod@4.6.7`, `valibot@1.6.0`, `esbuild@0.28.2`, `typescript` strict). All sources type-checked before bundling. Sizes are `wc -c` of the minified output and of `gzip -9`. Angular's production build may differ slightly but uses the same bundler.
- Some secondary coverage (InfoQ, blogs) was skipped in favour of the official release post and repo.
