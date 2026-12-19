# How Backup Atlas is built

Most of Backup Atlas, its code, tests, documentation and website, was written by AI coding agents (Claude Code). One
person owns the project and acts as its product owner. This page says who does what, so you can judge it for yourself.

## What the owner does

- **Sets the direction**: what Backup Atlas is for, which features come next and which don't ([docs/PLAN.md](docs/PLAN.md)).
- **Decides how it works and looks**: features are agreed as written designs in [docs/design/](docs/design/README.md)
  before they are built, and the brand in [docs/brand/](docs/brand/README.md).
- **Reviews every change**: reads each pull request, asks for fixes, and merges it or doesn't.
- **Decides releases**: when a version is tagged and when an image is published.

## What the agents do

- Write the code, the tests and the docs from those designs, on their own branches.
- Open a pull request for each piece of work and fix what the review finds.
- Keep [CLAUDE.md](CLAUDE.md), which describes the parts and the conventions, up to date as they go.

## How a change gets in

1. **Design first.** A new feature, or a change to how one works, starts in `docs/design/` (or `docs/PLAN.md`), itself
   reviewed as a pull request.
2. **An agent builds it** on a branch, with tests next to the code (Node's test runner for the server, Vitest for the web
   app, `site/site.test.mjs` for the website).
3. **A pull request** shows the change. The agent runs the tests, type checks and lint before opening it, and GitHub
   Actions runs them again on every pull request ([docs/ci.md](docs/ci.md)).
4. **The owner reviews it** and merges it, or sends it back. Nothing reaches the main branch without that.

## Where you can see it

- Commits made with an agent end with a `Co-Authored-By: Claude` line.
- Pull requests an agent opened end with "Generated with Claude Code".
- The designs the work was built from are in `docs/design/`, and the history of each one is in git.

## What it means for you

AI-written code can be wrong in ways that look right, like any code. What stands behind this one is the review of every
change, the tests and the fact that the code is open to read. It doesn't mean more than that: there has been no outside
security audit. The app only reads your discs and drives, never writes to them, and keeps its catalog on your own server.
Back up your catalog (`./data`) before each update, as the README says.

## Contributing

The same rules apply to every change, whoever or whatever wrote it: an agreed design for anything new, tests, and the
owner's review. Using an AI coding agent is fine. Say so in the pull request, and make sure you understand and have checked
what you send.
