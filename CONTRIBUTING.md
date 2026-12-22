# Contributing to next-auto-sitemap

Thanks for helping! Issues labelled [`good first issue`](https://github.com/mawaisismail/next-auto-sitemap/labels/good%20first%20issue) and [`help wanted`](https://github.com/mawaisismail/next-auto-sitemap/labels/help%20wanted) are a good place to start. For anything bigger, open an issue first so we can agree on the approach before you write code.

## Setup

```bash
git clone https://github.com/<you>/next-auto-sitemap
cd next-auto-sitemap
npm ci --legacy-peer-deps
npm test          # unit tests against real Next.js build manifests
npm run typecheck
npm run e2e       # builds a real Next.js 16 app and checks the output (slower)
```

Node.js 20 or newer is needed for development. The package itself supports Node.js 18.18+.

## Pull requests

1. Fork the repo and create a branch from `main`, e.g. `feat/check-command` or `fix/base-path`.
2. Keep the change focused on one thing. Add or update tests for every behaviour change.
3. Add a line to `CHANGELOG.md` under `## Unreleased`.
4. Update the README (and `llms.txt` for new options) when the public API changes.
5. Make sure `npm run typecheck` and `npm test` pass.
6. Open the pull request and fill in the template. Link the issue with `Fixes #123`.

### Pull request titles

Pull requests are **squash merged**, so every pull request becomes one commit on `main`, and its title becomes the commit message. Titles follow [Conventional Commits](https://www.conventionalcommits.org):

```
feat: add check command
fix: respect basePath in additionalSitemaps
docs: explain llms.txt options
```

Allowed types: `feat`, `fix`, `docs`, `test`, `refactor`, `perf`, `build`, `ci`, `chore`, `revert`. A scope is optional, e.g. `feat(check): ...`. Add `!` for breaking changes, e.g. `feat!: ...`.

You don't need to squash your branch yourself; push as many commits as you like.

### Sign off your commits (DCO)

Every commit must carry a `Signed-off-by` line to certify the [Developer Certificate of Origin](https://developercertificate.org): that you wrote the change, or have the right to submit it under the project's MIT license.

```bash
git commit -s -m "fix: respect basePath"
```

Forgot? Add it to every commit on your branch and push again:

```bash
git rebase --signoff main
git push --force-with-lease
```

The `PR checks` workflow fails until every commit is signed off and the title follows the format above.

Commits on `main` are created by GitHub's squash merge and signed by GitHub, so they show as **Verified**.

## Reporting bugs

Use the bug report form. Include your Next.js version, router (App or Pages), relevant `next.config` options (`basePath`, `i18n`, `output`, `trailingSlash`) and where you deploy. A minimal reproduction repository helps the most.

## Security

Please don't open public issues for security problems. Use [private vulnerability reporting](https://github.com/mawaisismail/next-auto-sitemap/security/advisories/new) instead.

## License

By contributing, you agree that your contributions are licensed under the MIT License.
