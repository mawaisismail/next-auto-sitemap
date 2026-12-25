# next-auto-sitemap

[![npm version](https://img.shields.io/npm/v/next-auto-sitemap.svg)](https://www.npmjs.com/package/next-auto-sitemap)
[![npm downloads](https://img.shields.io/npm/dm/next-auto-sitemap.svg)](https://www.npmjs.com/package/next-auto-sitemap)
[![CI](https://github.com/mawaisismail/next-auto-sitemap/actions/workflows/ci.yml/badge.svg)](https://github.com/mawaisismail/next-auto-sitemap/actions/workflows/ci.yml)
[![license](https://img.shields.io/npm/l/next-auto-sitemap.svg)](./LICENSE)

Sitemap, `robots.txt` and `llms.txt` for Next.js 15 and 16, generated from your build output. A maintained alternative to `next-sitemap`.

It finds every page on its own: App Router and Pages Router, route groups, pages from `generateStaticParams` / `getStaticPaths`, i18n locales and `basePath`. It reads your existing `next-sitemap.config.js` as it is, so switching takes one line.

- **Every page from the build**, with route handlers and metadata routes (`/icon`, `opengraph-image`) left out
- **Server sitemaps** for CMS and database content, from a route handler: [`next-auto-sitemap/server`](#sitemaps-for-cms-and-database-content)
- **Image, video and Google News** sitemap tags
- **`llms.txt`** for AI assistants, with each page's title and description read from the built HTML
- **TypeScript config**, no runtime dependencies, works on Vercel, static export and Docker

```bash
npm i -D next-auto-sitemap
npx next-auto-sitemap init --site-url https://your-domain.com
```

`init` adds the `postbuild` script and a config file. If you already use `next-sitemap`, it swaps the script and keeps your config. Or do it by hand:

```jsonc
// package.json
{
  "scripts": {
    "build": "next build",
    "postbuild": "next-auto-sitemap"
  }
}
```

That's it. After `npm run build` you get `public/sitemap.xml`, `public/sitemap-0.xml` and, if you want it, `public/robots.txt`.

## Why another sitemap package?

[`next-sitemap`](https://github.com/iamvishnusankar/next-sitemap) is used by a huge number of projects, but it hasn't had a release since September 2023, and newer Next.js versions have moved on:

- On Next.js 16 with Vercel, sitemaps written to `public/` after the build no longer reach the deployed site ([#1048](https://github.com/iamvishnusankar/next-sitemap/issues/1048)). `next-auto-sitemap` also writes into the deploy output folders it finds (see [Deploying](#deploying)).
- Metadata routes end up in the sitemap as if they were pages. On a Next.js 16.5 build with `app/icon.tsx` and `app/robots.ts`, `next-sitemap` 4.2.3 listed `/icon` and `/robots.txt` as URLs, and wrote a `public/robots.txt` that clashes with the app's own. `next-auto-sitemap` leaves out route handlers and metadata routes (`icon`, `apple-icon`, `opengraph-image`, `twitter-image`, `robots.txt`, `sitemap.xml`, `manifest`), and won't write a `robots.txt` when your app already serves one.
- Dynamic routes that weren't prerendered (no `generateStaticParams`) are silently missing. `next-auto-sitemap` tells you which ones, so you can add them with `additionalPaths`.

```
$ next-auto-sitemap
⚠ These dynamic routes have no prerendered pages, so their URLs are unknown at build time: /users/[id].
  Add generateStaticParams, or return their URLs from additionalPaths in your config.
✓ 7 URLs → sitemap-0.xml, sitemap.xml in public
```

## Sitemaps for CMS and database content

Pages that only exist in your CMS or database (blog posts, products, user profiles) can't be found in the build. Serve them from a route handler with `next-auto-sitemap/server`, and list that route in your main sitemap:

```ts
// app/server-sitemap.xml/route.ts
import { sitemapResponse } from 'next-auto-sitemap/server'

export const revalidate = 3600 // rebuild at most once an hour

export async function GET() {
  const posts = await getPosts() // your CMS or database
  return sitemapResponse(
    posts.map((post) => ({
      loc: `/blog/${post.slug}`,
      lastmod: post.updatedAt,
      images: post.cover ? [post.cover] : undefined,
    })),
  )
}
```

```js
// next-auto-sitemap.config.mjs
export default { siteUrl: 'https://example.com', additionalSitemaps: ['/server-sitemap.xml'] }
```

Paths get your site URL from `SITE_URL` (or pass `{ siteUrl }`). The response is `application/xml; charset=utf-8`. Also exported: `sitemapIndexResponse(urls)` for an index, `toSitemapXml(entries)` / `toSitemapIndexXml(urls)` for the plain string, and `chunk(entries, 50000)` to split huge lists across `[page]` routes. These helpers use no Node.js APIs, so they run on the Edge runtime too.

This replaces `getServerSideSitemap` and `getServerSideSitemapIndex` from `next-sitemap`.

## Images, videos and Google News

Any entry, from `transform`, `additionalPaths` or the server helpers, can carry image, video and news tags. Paths get your site URL and `basePath`.

```js
transform: async (config, path) => ({
  loc: path,
  images: path === '/' ? ['/hero.png', { loc: '/team.jpg', caption: 'Our team' }] : undefined,
  videos: path === '/demo' ? [{ title: 'Demo', description: 'A two minute tour', thumbnailLoc: '/demo.jpg', contentLoc: '/demo.mp4', duration: 120 }] : undefined,
  news: path.startsWith('/news/')
    ? { publicationName: 'Example News', publicationLanguage: 'en', title: 'Headline', date: '2026-12-01' }
    : undefined,
}),
```

Only the XML namespaces you use are added to the file.

## llms.txt for AI assistants

[`llms.txt`](https://llmstxt.org) is a short Markdown file that tells AI assistants and agents what your site is and where its pages are. Turn it on and it's written next to your sitemap:

```js
export default { siteUrl: 'https://example.com', llmsTxt: true }
```

Titles and descriptions come from each page's `<title>` and meta description in the prerendered HTML, so the `metadata` you already set in Next.js is reused. Pages are grouped by their first path segment:

```md
# Acme

> Acme makes rockets & more.

## Pages

- [Acme](https://example.com): Acme makes rockets & more.
- [About](https://example.com/about)

## Blog

- [Hello world](https://example.com/blog/hello-world): Our first post.
```

Options: `llmsTxt: { title, description, details, section: (path) => heading, exclude, fileName }`. If your app already serves `app/llms.txt`, the file is skipped with a warning.

## Switching from next-sitemap

```bash
npm rm next-sitemap
npm i -D next-auto-sitemap
npx next-auto-sitemap init
```

`init` replaces `next-sitemap` with `next-auto-sitemap` in your scripts and leaves everything else alone.

Your `next-sitemap.config.js` keeps working, and `getServerSideSitemap` becomes [`sitemapResponse`](#sitemaps-for-cms-and-database-content). These options are supported: `siteUrl`, `changefreq`, `priority`, `autoLastmod`, `sitemapSize`, `generateIndexSitemap`, `sitemapBaseFileName`, `generateRobotsTxt`, `robotsTxtOptions` (`policies`, `additionalSitemaps`, `includeNonIndexSitemaps`, `transformRobotsTxt`), `exclude`, `outDir`, `sourceDir`, `trailingSlash`, `alternateRefs`, `transform`, `additionalPaths`.

## Config

Create `next-auto-sitemap.config.ts` (or `.js`, `.mjs`, `.cjs`), or keep `next-sitemap.config.js`. TypeScript configs are compiled with your project's own `typescript`, so they work on every supported Node.js version.

```ts
// next-auto-sitemap.config.ts
import { defineConfig } from 'next-auto-sitemap'

export default defineConfig({
  siteUrl: process.env.SITE_URL || 'https://example.com',
  generateRobotsTxt: true,
  exclude: ['/admin/*', '/account'],

  // Pages the build can't know about, e.g. /users/[id] with no generateStaticParams
  additionalPaths: async () => {
    const users = await fetch('https://api.example.com/users').then((r) => r.json())
    return users.map((u) => `/users/${u.id}`)
  },

  // Change or drop entries
  transform: async (config, path) => {
    if (path.startsWith('/drafts')) return null
    return { loc: path, priority: path === '/' ? 1 : config.priority, changefreq: config.changefreq }
  },
})
```

| Option | Default | |
| --- | --- | --- |
| `siteUrl` | `SITE_URL` env | Public URL of the site. Required. |
| `changefreq` | `'daily'` | Default for every URL. |
| `priority` | `0.7` | Default for every URL. |
| `autoLastmod` | `true` | Set `lastmod` to the build time. |
| `exclude` | `[]` | Paths to leave out. `*` matches anything. Functions get the path. |
| `respectNoindex` | `true` | Leave out prerendered pages whose HTML has a robots `noindex` meta tag, e.g. from `metadata.robots: { index: false }`. Pages rendered on demand (cookies, headers, auth) have no HTML at build time, so add those to `exclude`. |
| `additionalPaths` | | `(config) => Array<string \| entry>` for URLs the build can't see. |
| `transform` | | `(config, path) => entry \| null` to change or drop an entry. |
| `additionalSitemaps` | `[]` | Sitemaps you serve yourself, e.g. `['/server-sitemap.xml']`. Added to the index (or `robots.txt`). |
| `llmsTxt` | `false` | Write `llms.txt`. `true` or [options](#llmstxt-for-ai-assistants). |
| `sitemapSize` | `5000` | URLs per file before splitting (max 50,000). |
| `generateIndexSitemap` | `true` | `sitemap.xml` is an index pointing to `sitemap-0.xml`, `sitemap-1.xml`... |
| `includeAppSitemaps` | `true` | Also list the sitemaps your `sitemap.ts` files serve in the index: `generateSitemaps` output (`/sitemap/0.xml`...) and nested ones (`/blog/sitemap.xml`) |
| `sitemapBaseFileName` | `'sitemap'` | |
| `generateRobotsTxt` | `false` | Skipped, with a warning, if your app has `app/robots.ts`. |
| `robotsTxtOptions` | | `policies`, `additionalSitemaps`, `includeNonIndexSitemaps`, `transformRobotsTxt`. |
| `alternateRefs` | `[]` | hreflang links added to every URL, e.g. `{ href: 'https://example.com/de', hreflang: 'de' }`. |
| `trailingSlash` | from `next.config` | |
| `outDir` | `'public'` | |
| `sourceDir` | `'.next'` | Set it if you changed `distDir`. |
| `autoOutDirs` | `true` | Also write into deploy output folders that exist (below). |

`basePath`, `trailingSlash` and `i18n` are read from your build, so there's nothing to repeat.

## Deploying

The files always go to `outDir` (`public/` by default). With `autoOutDirs` on, they're also written to:

- `out/` when you use `output: 'export'`, because `next build` copies `public/` into `out/` before `postbuild` runs.
- the `static/` folder of every [Vercel Build Output API](https://vercel.com/docs/build-output-api) tree it finds: `.vercel/output`, `.vercel/build-output`, `.next/output`, and `/vercel/output` on Vercel's build machines. A folder counts when its `config.json` says `"version": 3` or it already has `static/`, and files go under your `basePath`. People on Next.js 16 report that files added to `public/` after `next build` don't reach their Vercel deployment, and that the output folder has moved more than once ([#1048](https://github.com/iamvishnusankar/next-sitemap/issues/1048)), so the files go to every one of these places.

With `output: 'standalone'` in Docker, copy `public/` into the image after the build step, as the Next.js Docker example already does.

## next-sitemap vs next-auto-sitemap

| | next-sitemap 4.2.3 | next-auto-sitemap |
| --- | --- | --- |
| Last release | Sep 2023 | active |
| Next.js 16 + Vercel | files in `public/` reported missing ([#1048](https://github.com/iamvishnusankar/next-sitemap/issues/1048)) | also writes to the Vercel output folder |
| Metadata routes (`/icon`, `/robots.txt`, `opengraph-image`) | listed as pages | left out |
| App `robots.ts` already present | writes a second `robots.txt` | skips it and tells you |
| Dynamic routes with no prerendered pages | silently missing | warns with the route names |
| Config | `next-sitemap.config.js` | same file works, or `defineConfig` with types |
| Server sitemaps | `getServerSideSitemap` | `sitemapResponse`, also on the Edge runtime |
| `llms.txt` | no ([#990](https://github.com/iamvishnusankar/next-sitemap/issues/990)) | yes, with titles from your pages |
| TypeScript config | no ([#590](https://github.com/iamvishnusankar/next-sitemap/issues/590)) | yes |
| Dependencies | several | none |

## CLI

```
next-auto-sitemap init [--site-url <url>]   set up a project, or switch from next-sitemap
next-auto-sitemap check [options]           verify every sitemap URL returns 200 (no redirect or noindex)
next-auto-sitemap [options]

  -c, --config <file>   config file
  --site-url <url>      overrides the config and SITE_URL
  --dry-run             print the URLs, write nothing
  -q, --quiet           only print warnings and errors

check options:
  --sitemap <file|url>  sitemap file or URL (default: <outDir>/<sitemapBaseFileName>.xml)
  --base-url <url>      rewrite siteUrl URLs to this origin (e.g. http://localhost:3000)
  --concurrency <n>     max concurrent requests (default: 8)
```

## Programmatic use

```ts
import { generateSitemap, resolveConfig } from 'next-auto-sitemap'

const result = await generateSitemap(resolveConfig({ siteUrl: 'https://example.com' }), { dryRun: true })
console.log(result.entries.map((e) => e.loc))
```

## How it works

`next build` writes manifests to `.next/` that describe every route: `app-path-routes-manifest.json` (App Router pages and route handlers), `server/pages-manifest.json` (Pages Router), `prerender-manifest.json` (every prerendered path, including `generateStaticParams` output) and `routes-manifest.json` / `required-server-files.json` (`basePath`, `trailingSlash`, `i18n`). `next-auto-sitemap` combines them: prerendered paths of real pages, plus static pages that render on demand (for example, pages that read `cookies()`), minus route handlers, metadata routes and internal pages.

Tested against real builds of Next.js 15.5 and 16.5 (App Router, Pages Router and i18n).

### Why `postbuild` instead of a `next.config` wrapper?

None of the Next.js 15/16 config hooks are both bundler-agnostic, late enough, and conflict-free for running the generator:

- **`webpack()` plugins** do not run under Turbopack (the default in Next.js 16) and fire before static page generation writes `prerender-manifest.json`, prerendered HTML, or `out/`.
- **`compiler.runAfterProductionCompile`** runs for both Webpack and Turbopack, but it executes right after compilation—*before* type checking, static page generation, and manifest/HTML output (`prerender-manifest.json`, `respectNoindex` / `llms.txt` HTML reads, and `output: 'export'`).
- **Deployment Adapters (`adapterPath` / `onBuildComplete`)** do run after `next build` finishes in Next.js 16, but `adapterPath` is a single slot owned by the hosting platform (for example via `NEXT_ADAPTER_PATH`), so a sitemap wrapper setting it would conflict with deployment adapters—and it isn't available as a stable API on Next.js 15.

Running via `postbuild` avoids all three issues and works identically across Next.js 15 and 16, Webpack and Turbopack, and every hosting provider.

## Using it with AI coding assistants

The package ships an [`llms.txt`](./llms.txt) with the setup steps and every option, so Claude Code, Cursor, Copilot and other agents can set it up correctly. To ask one, try: *"Add next-auto-sitemap to this Next.js app, with robots.txt, and a server sitemap for the blog posts in the database."*

## FAQ

**How do I generate a sitemap in Next.js 16?**
Install `next-auto-sitemap`, run `npx next-auto-sitemap init --site-url https://your-domain.com`, then `npm run build`. The sitemap lists every page from the build, including App Router pages created with `generateStaticParams`.

**Should I use `app/sitemap.ts` or this package?**
`app/sitemap.ts` is built into Next.js and works well when you list the URLs yourself. Use `next-auto-sitemap` when you want every route found for you, sitemaps split past 5,000 or 50,000 URLs, `robots.txt`, or an easy move from `next-sitemap`. Don't use both: the app route wins over the file in `public/`, and the CLI warns you if it sees both.

**Why is a dynamic page missing from my sitemap?**
A route like `/blog/[slug]` only has known URLs if it's prerendered with `generateStaticParams` (App Router) or `getStaticPaths` (Pages Router). For pages rendered on demand, return their URLs from `additionalPaths`. The CLI prints which routes it couldn't expand.

**Does it work with the Pages Router, i18n and `basePath`?**
Yes. Locales come from your `i18n` config (the default locale without a prefix), and `basePath` and `trailingSlash` are read from the build.

**Does it work with `output: 'export'` and Docker?**
Yes. With static export the files are also written to `out/`. With `output: 'standalone'`, copy `public/` into your image after the build, as the official Next.js Dockerfile does.

**How do I add CMS or database pages to the sitemap?**
For a few hundred URLs known at build time, return them from `additionalPaths`. For content that changes between deploys, serve a route handler with [`sitemapResponse`](#sitemaps-for-cms-and-database-content) and list it in `additionalSitemaps`.

**How do I make an image sitemap or a Google News sitemap?**
Add `images`, `videos` or `news` to entries, see [Images, videos and Google News](#images-videos-and-google-news).

**How do I generate llms.txt for a Next.js site?**
Set `llmsTxt: true`. See [llms.txt for AI assistants](#llmstxt-for-ai-assistants).

**Is `next-sitemap` still maintained?**
Its last npm release is 4.2.3, from September 2023. `next-auto-sitemap` reads the same config file, so you can switch without rewriting it.

## Contributing

Issues and pull requests are welcome, see [CONTRIBUTING.md](./CONTRIBUTING.md). `npm test` runs the unit tests against real Next.js build manifests, and `npm run e2e` builds a real Next.js app and checks the URLs. Pull requests are squash merged, titles follow Conventional Commits, and commits need a DCO sign-off (`git commit -s`).

## License

MIT
