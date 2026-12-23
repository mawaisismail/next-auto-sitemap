# Changelog

## Unreleased

- The sitemap index now also lists the sitemaps your app serves from `sitemap.ts` files: `generateSitemaps` output (`/sitemap/0.xml`, `/sitemap/1.xml`...) and nested ones like `app/blog/sitemap.ts`. Next.js doesn't make an index for these itself. Turn it off with `includeAppSitemaps: false`.

## 0.5.0

- New `next-auto-sitemap check` command: checks every sitemap URL (including `additionalSitemaps` and `basePath` builds) returns HTTP 200 without redirects or `noindex`.

## 0.4.0

- Prerendered pages with a robots `noindex` meta tag (for example `metadata.robots: { index: false }`, or `<meta name="robots" content="noindex">` in the Pages Router) are left out of the sitemap and llms.txt. Turn it off with `respectNoindex: false`. Pages rendered on demand have no HTML at build time, so keep listing those in `exclude`.
- The routing e2e test now reports a URL that can't be reached instead of stopping.
- Fix: intercepting routes (`(.)photo`, `(..)photo`, `(...)photo`) and parallel route slots (`@modal`) no longer show up as sitemap URLs.
- New routing e2e test on real Next.js 15 and 16 builds: parallel and intercepting routes, `basePath`, `trailingSlash` and i18n locales, checking that every `<loc>` answers 200 with no redirect.
- Contributing guide, issue and pull request templates, and a PR check for Conventional Commit titles and DCO sign-off.

## 0.3.0

- `next-auto-sitemap/server`: `sitemapResponse`, `sitemapIndexResponse`, `toSitemapXml`, `toSitemapIndexXml` and `chunk` for sitemaps served from route handlers (CMS, database and user content). Replaces next-sitemap's `getServerSideSitemap`. Runs on the Edge runtime too.
- `additionalSitemaps` option: lists your own sitemap routes in the sitemap index.
- Image, video and Google News tags on any entry (`images`, `videos`, `news`).
- `llmsTxt` option: writes `llms.txt` for AI assistants, with each page's title and description read from the prerendered HTML.
- TypeScript config files (`next-auto-sitemap.config.ts`, `.mts`, `.cts`); `init` creates one in TypeScript projects.
- The end-to-end test now also runs the server helpers in a real route handler on Next.js 15 and 16.

## 0.2.0

- New `next-auto-sitemap init` command: adds the postbuild script and a config, or switches a project from next-sitemap in place.
- Warns when `siteUrl` points at localhost.
- Finds every Vercel Build Output API v3 folder (`.vercel/output`, `.vercel/build-output`, `.next/output`, `/vercel/output`) by its `config.json`, and writes under `basePath` there.

## 0.1.0

- First release: sitemap index, split sitemaps and robots.txt from the Next.js build output.
- App Router and Pages Router, route groups, `generateStaticParams` / `getStaticPaths`, i18n, `basePath`, `trailingSlash`.
- Leaves out route handlers, metadata routes and internal pages; warns about dynamic routes it can't expand.
- Reads `next-sitemap.config.js` as it is.
- Also writes into `out/` (static export) and the Vercel build output folder when they exist.
