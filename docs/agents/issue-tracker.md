# GitHub Issues

Use `gh` with the repository inferred from the Git remote. If the target is missing or ambiguous, ask for `OWNER/REPO` and pass `-R OWNER/REPO`.

- Publish specs and tickets with `gh issue create --title "..." --body-file -`.
- Fetch a ticket with `gh issue view <n> --comments`.
- Find open work with `gh issue list --state open`. Filter with `--label`.
- Use `gh issue comment`, `gh issue edit --add-label` or `--remove-label`, and `gh issue close` for updates.

**PRs as a request surface: no.**

## Wayfinder

Use a `wayfinder:map` issue for notes, decisions and open questions. Create child issues with `--parent <map>` and a `wayfinder:<type>` label. Use GitHub dependencies for blockers. If unavailable, list blockers as `Blocked by: #<n>` in the child.

Claim the first open, unassigned child in map order with no open blockers using `gh issue edit <n> --add-assignee @me`. Comment with the answer, close the child and link the decision in the map.
