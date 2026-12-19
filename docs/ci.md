# CI and releases on GitHub

Two workflows in `.github/workflows/`. Neither uses a secret of its own: only the token GitHub gives each run.

## Checks (`ci.yml`)

Runs on every pull request and every push to `main`, and as the first step of a release. Three jobs side by side, on
Node 22 with the npm cache keyed on each `package-lock.json`, the same as by hand (`CLAUDE.md`, Commands):

| Job | Steps |
| --- | --- |
| Server | `npm ci`, `npm test`, `npm run typecheck`, `npm run build` in `server/` |
| Web app | `npm ci`, `npm test`, `npm run build`, `npm run lint` in `web/` |
| Website and scripts | `node --test site/site.test.mjs scripts/site/pack.test.mjs scripts/licence.test.mjs scripts/image/release.test.mjs` |

- It may only read the code (`permissions: contents: read`), and the checkout keeps no token.
- `pull_request`, never `pull_request_target`, so code from a pull request never runs with write access.
- A new push to a pull request cancels the run before it.

To make the checks required before merging: Settings, Rules (or Branches), a rule for `main` that requires the three
jobs *Server*, *Web app* and *Website and scripts* to pass. They can be picked once they have run once.

## Releases (`release.yml`)

Pushing the tag `v<version>` starts it (README, "Make a release"):

1. **Checks**: the three jobs above.
2. **Version**: the tag must match `server/package.json`, that version must not be in the registry yet, and it
   becomes `latest` only when it is the newest tag that isn't a trial such as `v2.0.0-beta.1`.
3. **Image**, twice, each on its own kind of computer: `ubuntu-24.04` for Intel/AMD and `ubuntu-24.04-arm` for ARM
   (native, not emulated: better-sqlite3 compiles from source there). Each builds its image, tries it with
   `scripts/image/check.mjs` the way the install guide says, and uploads exactly that as `<version>-amd64` or
   `<version>-arm64`.
4. **Publish**: joins both under `ghcr.io/<owner>/backup-atlas:<version>`, and `latest` when step 2 said so.

The image goes to the owner's GitHub registry (GHCR) with the run's own token (`packages: write`, only in the jobs
that upload). The image's `org.opencontainers.image.source` label links the package to the repository. A new package
is private until it is made public in its settings.

`npm run image` stays as the dry run on one's own computer, and `--push` as a way to release by hand if GitHub can't.

## Cost

While the repository is private, runs count against the account's Actions minutes; ARM runners have been available
to private repositories since January 2026 and count the same way. The release is the long one (two image builds and
their checks); the checks on a pull request take a few minutes.
