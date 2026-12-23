import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

export interface NextBuildInfo {
  /** Concrete page paths, without basePath, sorted. */
  paths: string[]
  basePath: string
  trailingSlash: boolean
  output?: string | null
  i18n?: { locales: string[]; defaultLocale: string } | null
  /** Paths that the app itself serves as sitemap.xml / robots.txt / llms.txt routes. */
  appServes: { sitemap: boolean; robots: boolean; llms: boolean }
  /** Dynamic page templates that had no prerendered paths, e.g. /users/[id]. */
  skippedDynamic: string[]
  /**
   * Sitemaps the app serves from sitemap.ts files other than the root /sitemap.xml:
   * nested ones (/blog/sitemap.xml) and generateSitemaps output (/sitemap/0.xml). Without basePath.
   */
  appSitemaps: string[]
}

const META_FILES = [
  /^\/robots\.txt$/,
  /^\/sitemap(-\d+)?\.xml$/,
  /^\/manifest\.(json|webmanifest)$/,
  /^\/favicon\.ico$/,
]
// icon, apple-icon, opengraph-image, twitter-image, plus numbered and extension forms, at any depth
const META_SEGMENT = /\/(icon|apple-icon|opengraph-image|twitter-image)(\d+)?(\.[a-z0-9]+)?$/i

const INTERNAL_PAGES = new Set([
  '/_app',
  '/_document',
  '/_error',
  '/404',
  '/500',
  '/_not-found',
  '/_global-error',
])

export function isMetadataRoute(path: string): boolean {
  return META_FILES.some((re) => re.test(path)) || META_SEGMENT.test(path)
}

// Intercepting routes, (.)photo, (..)photo, (..)(..)photo, (...)photo, only render inside another page,
// and parallel route slots (@modal) are never part of a URL. Next.js lists both in its manifests.
const INTERCEPT_SEGMENT = /(^|\/)\(\.{1,3}\)/
const SLOT_SEGMENT = /(^|\/)@[^/]+/

export function isInterceptOrSlot(path: string): boolean {
  return INTERCEPT_SEGMENT.test(path) || SLOT_SEGMENT.test(path)
}

export function isDynamic(path: string): boolean {
  return /\[[^\]]+\]/.test(path)
}

function readJson<T>(file: string): T | undefined {
  if (!existsSync(file)) return undefined
  return JSON.parse(readFileSync(file, 'utf8')) as T
}

interface PrerenderManifest {
  routes: Record<string, { srcRoute?: string | null }>
}

interface RequiredServerFiles {
  config?: {
    basePath?: string
    trailingSlash?: boolean
    output?: string | null
    i18n?: { locales: string[]; defaultLocale: string } | null
  }
}

/**
 * Reads the manifests that `next build` writes and returns every page URL path the build knows about.
 * Works for the App Router and the Pages Router (Next.js 13.4+, tested on 15 and 16).
 */
export function discoverRoutes(sourceDir: string): NextBuildInfo {
  const prerender = readJson<PrerenderManifest>(join(sourceDir, 'prerender-manifest.json'))
  const routesManifest = readJson<{ basePath?: string; staticRoutes?: { page: string }[] }>(
    join(sourceDir, 'routes-manifest.json'),
  )
  if (!prerender || !routesManifest) {
    throw new Error(
      `No Next.js build found in "${sourceDir}". Run \`next build\` first, or set sourceDir if you changed distDir.`,
    )
  }

  const appPaths =
    readJson<Record<string, string>>(join(sourceDir, 'app-path-routes-manifest.json')) ?? {}
  const pagesManifest =
    readJson<Record<string, string>>(join(sourceDir, 'server', 'pages-manifest.json')) ?? {}
  const serverConfig = readJson<RequiredServerFiles>(join(sourceDir, 'required-server-files.json'))?.config ?? {}

  const locales = serverConfig.i18n?.locales ?? []
  const defaultLocale = serverConfig.i18n?.defaultLocale
  const stripLocale = (path: string): string => {
    for (const locale of locales) {
      if (path === `/${locale}`) return '/'
      if (path.startsWith(`/${locale}/`)) return path.slice(locale.length + 1)
    }
    return path
  }

  // Page templates (route patterns) that render HTML. Route handlers (route.ts) are not pages.
  const pageTemplates = new Set<string>()
  const handlerPaths = new Set<string>()

  for (const [file, route] of Object.entries(appPaths)) {
    if (file.endsWith('/page')) pageTemplates.add(route)
    else if (file.endsWith('/route')) handlerPaths.add(route)
  }
  for (const route of Object.keys(pagesManifest)) {
    if (route.startsWith('/api/') || route === '/api') continue
    // With i18n, prerendered pages are listed per locale (/en/about, /de/about)
    pageTemplates.add(stripLocale(route))
  }
  for (const route of [...pageTemplates]) {
    if (INTERNAL_PAGES.has(route) || isMetadataRoute(route) || isInterceptOrSlot(route) || handlerPaths.has(route)) {
      pageTemplates.delete(route)
    }
  }

  const paths = new Set<string>()
  const coveredTemplates = new Set<string>()

  // 1. Everything prerendered from a page template: static pages and generateStaticParams / getStaticPaths output.
  for (const [path, info] of Object.entries(prerender.routes)) {
    const src = info.srcRoute ? stripLocale(info.srcRoute) : stripLocale(path)
    if (!pageTemplates.has(src)) continue
    if (isMetadataRoute(path) || isInterceptOrSlot(path)) continue
    // The default locale is served without its prefix: /en/about -> /about
    const publicPath =
      defaultLocale && (path === `/${defaultLocale}` || path.startsWith(`/${defaultLocale}/`))
        ? path.slice(defaultLocale.length + 1) || '/'
        : path
    paths.add(publicPath)
    coveredTemplates.add(src)
  }

  // 2. Static pages that render on demand (cookies(), headers(), no-store fetch...): still real pages.
  for (const template of pageTemplates) {
    if (isDynamic(template) || coveredTemplates.has(template)) continue
    if (locales.length) {
      for (const locale of locales) {
        const prefixed = locale === defaultLocale ? template : `/${locale}${template === '/' ? '' : template}`
        paths.add(prefixed)
      }
    } else {
      paths.add(template)
    }
  }

  const skippedDynamic = [...pageTemplates].filter((t) => isDynamic(t) && !coveredTemplates.has(t)).sort()

  // sitemap.ts files: app/blog/sitemap.ts serves /blog/sitemap.xml, and with generateSitemaps
  // app/sitemap.ts serves /sitemap/[id].xml (listed in the prerender manifest when prerendered).
  // The root /sitemap.xml is left out: it is the file this package writes (see appServes.sitemap).
  const appSitemaps = new Set<string>()
  for (const route of handlerPaths) {
    if (/(^|\/)sitemap\.xml$/.test(route) && route !== '/sitemap.xml' && !isDynamic(route)) appSitemaps.add(route)
  }
  for (const [path, info] of Object.entries(prerender.routes)) {
    if (info.srcRoute && /(^|\/)sitemap\/\[__metadata_id__\]$/.test(info.srcRoute)) appSitemaps.add(path)
  }

  return {
    paths: [...paths].sort(),
    basePath: routesManifest.basePath ?? serverConfig.basePath ?? '',
    trailingSlash: Boolean(serverConfig.trailingSlash),
    output: serverConfig.output ?? null,
    i18n: serverConfig.i18n ?? null,
    appServes: {
      sitemap: [...handlerPaths].some((p) => /^\/sitemap(\.xml)?$/.test(p)) ||
        Object.keys(prerender.routes).some((p) => p === '/sitemap.xml'),
      robots: [...handlerPaths].some((p) => /^\/robots(\.txt)?$/.test(p)),
      llms: [...handlerPaths].some((p) => /^\/llms(\.txt)?$/.test(p)) ||
        Object.keys(prerender.routes).some((p) => p === '/llms.txt'),
    },
    skippedDynamic,
    appSitemaps: [...appSitemaps].sort(),
  }
}
