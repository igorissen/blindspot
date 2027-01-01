# AGENTS.md

## Workflow

- **One worktree per feature.** Start every feature in its own git worktree on its own branch. Never build features directly on `main`.
- **Worktrees live in `~/Developer/worktrees`.** Create every worktree there, never inside or next to the repo, and name its folder `<repo>-<feature>` (for example `git worktree add -b <branch> ~/Developer/worktrees/blindspot-<feature> <base>`).
- **Stacked pull requests.** Every pull request stacks on a parent. Before creating the worktree, list the open pull requests (`gh pr list`) and ask the maintainer which one the new pull request stacks on, or whether it stacks on `main`. That parent's head branch is the feature's **base**: branch the worktree from it and open the pull request against it. When a parent changes or merges, rebase its child onto the updated base (the parent's branch, or `main` once the parent has merged) and retarget the child's pull request to match.
- **Conventional Commits.** Write every commit message in the [Conventional Commits](https://www.conventionalcommits.org/) format: `<type>(<optional scope>): <description>`, for example `feat(auth): add login form` or `docs: update AGENTS.md`. Use `feat`, `fix`, `docs`, `refactor`, `test`, `chore`, `build`, `ci`, `perf` or `style`, and mark breaking changes with `!` or a `BREAKING CHANGE:` footer.
- **Ask before deciding.** When a choice is the maintainer's to make (scope, behaviour, UX, naming, a trade-off the issue leaves open), stop and ask rather than pick one yourself.
- **Checks run locally, before every push.** There is no CI: the checks below are the only gate, so run them all from the repo root and push only when every one passes.
  - `npm run typecheck`
  - `npm run lint`
  - `npm run format:check`
  - `npm run test:coverage`
  - `npm run build && npm run e2e`
  - `npm audit --audit-level=high`
  - every commit subject on the branch, and the PR title, is a Conventional Commit.
- **Ship when the implementation is done.** Once the checks pass, push the branch and open a pull request against the feature's base without waiting to be asked: one pull request per feature. Name the parent pull request in the body.
- **Ask before merging.** After opening the pull request, give its link and ask the maintainer whether to merge it. Merge only on an explicit yes, merge a stack from the bottom up (a parent before its children), and never push straight to `main` or enable auto-merge.

## Agent skills

### Issue tracker

Issues live in GitHub Issues for `igorissen/blindspot`. Read one with `gh issue view <n> --json title,body,labels,comments`: plain `gh issue view` prints nothing off a TTY. More in `docs/agents/issue-tracker.md`.

### Triage labels

Uses the five default triage labels (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Angular

Load the `angular-developer` skill before writing or reviewing code in `apps/web`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.
