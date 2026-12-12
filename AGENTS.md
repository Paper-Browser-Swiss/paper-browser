# Paper project rules

## Give every change a version and a commit

- Treat each requested change as a separate task, including a single button tweak, feature, redesign, debugging fix, performance improvement or documentation edit. Give each task its own version bump and Git commit, even on a development branch. If a request contains several independent changes, finish and commit each one in turn.
- Use the version the user requests. Otherwise increment the patch number (the X in `0.0.X`) for every task. During beta, also increment the beta counter by one. For example, `0.4.0-beta.31` advances to `0.4.1-beta.32`, then `0.4.2-beta.33`. Set the full next version with `npm version <version> --no-git-tag-version`.
- Bump before building. Verify the version matches in `package.json`, the root and application entries of `package-lock.json`, and any build produced for the task.
- Run the relevant checks and review the staged diff. Commit the change, tests, documentation and version files together. Include the version and a description of the change in the commit message. Verify the commit before reporting the task complete.
- When a release is requested, tag the tested commit as `v<version>` and publish its matching builds. Use the version already assigned to the task. [Release guide](docs/PAPER-0.2.md#windows-updates-through-github-releases)
