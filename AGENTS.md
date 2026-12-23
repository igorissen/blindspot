# AGENTS.md

## Workflow

- **One worktree per feature.** Start every feature in its own git worktree on its own branch. Never build features directly on `main`.
- **Worktrees live in `~/Developer/worktrees`.** Create every worktree there, never inside or next to the repo, and name its folder `<repo>-<feature>` (for example `git worktree add -b <branch> ~/Developer/worktrees/blindspot-<feature> main`).
- **Conventional Commits.** Write every commit message in the [Conventional Commits](https://www.conventionalcommits.org/) format: `<type>(<optional scope>): <description>`, for example `feat(auth): add login form` or `docs: update AGENTS.md`. Use `feat`, `fix`, `docs`, `refactor`, `test`, `chore`, `build`, `ci`, `perf` or `style`, and mark breaking changes with `!` or a `BREAKING CHANGE:` footer.
- **One pull request per feature.** When a feature is done, push its branch and open a pull request against `main`.
- **Never merge pull requests.** The maintainer reviews and merges them. Don't merge automatically, enable auto-merge, or push straight to `main`.

## Agent skills

### Issue tracker

Issues live in GitHub Issues for `igorissen/blindspot`. Read one with `gh issue view <n> --json title,body,labels,comments`: plain `gh issue view` prints nothing off a TTY. More in `docs/agents/issue-tracker.md`.

### Triage labels

Uses the five default triage labels (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Angular

Load the `angular-developer` skill before writing or reviewing code in `apps/web`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.
