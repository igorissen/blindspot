# Run e2e on a free port per worktree

This amends ADR 0004's "One port, 8888". The Host's server stays on 8888, because their registered Spotify redirect URI names it. But agents build features in parallel worktrees, and while every e2e run used 8888 they collided: Playwright reused whichever server already held the port, so a run could test another worktree's branch and still pass, and two runs sharing one server's single **Session** failed each other. e2e never signs in to Spotify (it runs with `MUSIC_SOURCE=fake`), so nothing ties it to 8888.

So the server reads its port from `BLINDSPOT_PORT`, falls back to 8888, and refuses anything but a whole number from 1024 to 65535. The name is Blindspot's own rather than the usual `PORT`, which other tools leave in shells and which would silently move a Host off 8888 and break their sign-in. e2e picks a free port the first time it runs in a worktree, saves it in the gitignored `e2e/.port`, and keeps it while it stays free. It always starts its own server, serving the build that `npm run build` made, and never reuses one.

## Considered Options

- **A fresh free port on every run.** Rejected: the port is just as safe but changes every run, so a worktree's URLs never stay the same.
- **A port worked out from the worktree's folder name.** Rejected: two names can land on the same port, so collisions become rare rather than impossible.
- **Keep 8888 and queue runs behind a lock.** Rejected: no collisions, but agents wait on each other, which is the slowdown this fixes.
