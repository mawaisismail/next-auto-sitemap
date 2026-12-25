import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { discoverRoutes, type NextBuildInfo } from './discover.js'
import { createGitLastmodResolver } from './gitLastmod.js'
import { buildLlmsTxt, loadPageMeta, type LlmsPage } from './llms.js'
import { isExcluded } from './match.js'
import { buildRobotsTxt } from './robots.js'
import type { ResolvedConfig, SitemapEntry } from './types.js'
import { buildIndex, buildUrlset } from './xml.js'

export interface GenerateOptions {
  cwd?: string
  /** Only compute, write nothing. */
  dryRun?: boolean
  env?: NodeJS.ProcessEnv
}

export interface GenerateResult {
  entries: SitemapEntry[]
  /** File name -> contents. */
  files: Record<string, string>
  outDirs: string[]
  warnings: string[]
  /** Pages left out because their HTML says noindex. */
  skippedNoindex: string[]
  build: NextBuildInfo
}

function withSlash(path: string, trailingSlash: boolean): string {
  if (path === '/' || path === '') return trailingSlash ? '/' : ''
  if (trailingSlash) return path.endsWith('/') ? path : `${path}/`
  return path.endsWith('/') ? path.slice(0, -1) : path
}

export function toAbsolute(config: ResolvedConfig, basePath: string, trailingSlash: boolean, loc: string): string {
  if (/^https?:\/\//.test(loc)) return loc
  const path = loc.startsWith('/') ? loc : `/${loc}`
  const url = `${config.siteUrl}${basePath}${withSlash(path, trailingSlash)}`
  return url || config.siteUrl
}

/** Folders the files should be written to: your outDir plus deploy output folders that exist. */
/** Folders that may hold a Vercel Build Output API v3 tree after `next build`. */
const BUILD_OUTPUT_DIRS = ['.vercel/output', '.vercel/build-output']

function isBuildOutputV3(dir: string): boolean {
  try {
    return JSON.parse(readFileSync(join(dir, 'config.json'), 'utf8'))?.version === 3
  } catch {
    return false
  }
}

export function resolveOutDirs(
  config: ResolvedConfig,
  build: Pick<NextBuildInfo, 'output' | 'basePath'>,
  cwd: string,
  env: NodeJS.ProcessEnv,
): string[] {
  const dirs = [resolve(cwd, config.outDir)]
  if (config.autoOutDirs) {
    // `output: 'export'` copies public/ into out/ during next build, so a postbuild step must write there too.
    if (build.output === 'export' && existsSync(resolve(cwd, 'out'))) dirs.push(resolve(cwd, 'out'))
    // Vercel Build Output API v3: on Next.js 16+ static files are collected during next build, so
    // files added to public/ afterwards never reach the deployment. Write into every v3 tree we find.
    const candidates = [
      ...BUILD_OUTPUT_DIRS.map((d) => resolve(cwd, d)),
      resolve(cwd, config.sourceDir, 'output'),
      ...(env.VERCEL ? ['/vercel/output'] : []),
    ]
    const basePath = (build.basePath ?? '').replace(/^\/+|\/+$/g, '')
    for (const dir of candidates) {
      const isV3 = isBuildOutputV3(dir)
      // Older layouts may have static/ without a config.json yet; keep writing there as before.
      if (isV3 || existsSync(join(dir, 'static'))) dirs.push(join(dir, 'static', basePath))
    }
  }
  return [...new Set(dirs)]
}

export async function generateSitemap(config: ResolvedConfig, options: GenerateOptions = {}): Promise<GenerateResult> {
  const cwd = options.cwd ?? process.cwd()
  const env = options.env ?? process.env
  const warnings: string[] = []

  const build = discoverRoutes(resolve(cwd, config.sourceDir))
  const trailingSlash = config.trailingSlash ?? build.trailingSlash
  const buildTime = new Date().toISOString()
  const gitLastmod = config.autoLastmod === 'git' ? createGitLastmodResolver(cwd, buildTime) : undefined
  if (gitLastmod?.shallow) {
    warnings.push('autoLastmod: "git" ran in a shallow clone; pages missing local history fall back to the build time.')
  }
  const lastmod = config.autoLastmod ? buildTime : undefined

  if (/^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0)(:|\/|$)/.test(config.siteUrl)) {
    warnings.push(`siteUrl is ${config.siteUrl}. Search engines can't use local URLs, so set SITE_URL to your real domain for production builds.`)
  }
  if (build.skippedDynamic.length) {
    warnings.push(
      `These dynamic routes have no prerendered pages, so their URLs are unknown at build time: ${build.skippedDynamic.join(', ')}. Add generateStaticParams, or return their URLs from additionalPaths in your config.`,
    )
  }

  const makeDefault = (path: string): SitemapEntry => ({
    loc: path,
    changefreq: config.changefreq,
    priority: config.priority,
    lastmod: gitLastmod ? gitLastmod.get(path) : lastmod,
    alternateRefs: config.alternateRefs.length
      ? config.alternateRefs.map((ref) => ({
          hreflang: ref.hreflang,
          href: `${ref.href.replace(/\/+$/, '')}${withSlash(path, trailingSlash) || '/'}`,
        }))
      : undefined,
  })

  const entries: SitemapEntry[] = []
  const pagePaths: string[] = [] // public path of each entry on this site, for llms.txt
  const seen = new Set<string>()
  const push = (entry: SitemapEntry) => {
    const loc = toAbsolute(config, build.basePath, trailingSlash, entry.loc)
    if (seen.has(loc)) return
    seen.add(loc)
    entries.push({ ...entry, loc })
    const sitePrefix = `${config.siteUrl}${build.basePath}`
    if (!/^https?:\/\//.test(entry.loc)) pagePaths.push(entry.loc.startsWith('/') ? entry.loc : `/${entry.loc}`)
    else if (loc.startsWith(sitePrefix)) pagePaths.push(loc.slice(sitePrefix.length) || '/')
    else pagePaths.push('')
  }
  // Images, videos and alternates: paths get siteUrl and basePath, no trailing slash.
  const assetUrl = (loc: string) =>
    /^https?:\/\//.test(loc) ? loc : `${config.siteUrl}${build.basePath}${loc.startsWith('/') ? loc : `/${loc}`}`

  const sourceDir = resolve(cwd, config.sourceDir)
  const skippedNoindex: string[] = []
  for (const path of build.paths) {
    if (isExcluded(path, config.exclude)) continue
    if (config.respectNoindex && loadPageMeta(sourceDir, path, build.i18n?.defaultLocale).noindex) {
      skippedNoindex.push(path)
      continue
    }
    const entry = config.transform ? await config.transform(config, path) : makeDefault(path)
    if (entry) push(entry)
  }

  for (const extra of (await config.additionalPaths?.(config)) ?? []) {
    const entry = typeof extra === 'string' ? makeDefault(extra) : { ...makeDefault(extra.loc), ...extra }
    if (!/^https?:\/\//.test(entry.loc) && isExcluded(entry.loc, config.exclude)) continue
    push(entry)
  }

  // Files
  const files: Record<string, string> = {}
  const base = config.sitemapBaseFileName
  const publicUrl = (file: string) => `${config.siteUrl}${build.basePath}/${file}`
  const sitemapUrls: string[] = []
  const extraSitemaps = [
    ...new Set([...config.additionalSitemaps, ...(config.includeAppSitemaps ? build.appSitemaps : [])].map(assetUrl)),
  ]

  if (config.generateIndexSitemap) {
    const chunks: SitemapEntry[][] = []
    for (let i = 0; i < entries.length; i += config.sitemapSize) chunks.push(entries.slice(i, i + config.sitemapSize))
    if (!chunks.length) chunks.push([])
    const chunkUrls = chunks.map((chunk, i) => {
      const name = `${base}-${i}.xml`
      files[name] = buildUrlset(chunk, assetUrl)
      return publicUrl(name)
    })
    files[`${base}.xml`] = buildIndex([...chunkUrls, ...extraSitemaps], lastmod)
    sitemapUrls.push(publicUrl(`${base}.xml`))
    if (config.robotsTxtOptions.includeNonIndexSitemaps) sitemapUrls.push(...chunkUrls, ...extraSitemaps)
  } else {
    if (entries.length > 50000) {
      warnings.push(`${entries.length} URLs is more than the 50,000 a single sitemap may hold. Turn on generateIndexSitemap.`)
    }
    files[`${base}.xml`] = buildUrlset(entries, assetUrl)
    sitemapUrls.push(publicUrl(`${base}.xml`), ...extraSitemaps)
  }

  if (build.appServes.sitemap) {
    warnings.push('Your app also has a sitemap route (app/sitemap.ts). The route wins over the file in public/, so remove one of them.')
  }

  if (config.generateRobotsTxt) {
    if (build.appServes.robots) {
      warnings.push('Skipped robots.txt because your app already serves one (app/robots.ts).')
    } else {
      files['robots.txt'] = await buildRobotsTxt(config, sitemapUrls)
    }
  }

  if (config.llmsTxt) {
    const fileName = config.llmsTxt.fileName ?? 'llms.txt'
    if (build.appServes.llms) {
      warnings.push(`Skipped ${fileName} because your app already serves one (app/llms.txt).`)
    } else {
      const pages: LlmsPage[] = []
      entries.forEach((entry, i) => {
        const path = pagePaths[i]
        if (!path) return
        pages.push({ path, url: entry.loc, meta: loadPageMeta(sourceDir, path, build.i18n?.defaultLocale) })
      })
      files[fileName] = buildLlmsTxt(pages, config.llmsTxt, new URL(config.siteUrl).hostname)
    }
  }

  const outDirs = resolveOutDirs(config, build, cwd, env)
  if (!options.dryRun) {
    for (const dir of outDirs) {
      mkdirSync(dir, { recursive: true })
      for (const [name, contents] of Object.entries(files)) writeFileSync(join(dir, name), contents)
    }
  }

  return { entries, files, outDirs, warnings, skippedNoindex, build }
}
