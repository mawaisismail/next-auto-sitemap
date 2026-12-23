import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { basename, dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { ResolvedConfig, SitemapConfig } from './types.js'

const EXTENSIONS = ['js', 'mjs', 'cjs', 'ts', 'mts', 'cts']

export const CONFIG_FILES = [
  ...EXTENSIONS.map((ext) => `next-auto-sitemap.config.${ext}`),
  // next-sitemap configs work as they are
  ...EXTENSIONS.map((ext) => `next-sitemap.config.${ext}`),
]

export function findConfigFile(cwd: string, explicit?: string): string | undefined {
  if (explicit) {
    const file = resolve(cwd, explicit)
    if (!existsSync(file)) throw new Error(`Config file not found: ${explicit}`)
    return file
  }
  return CONFIG_FILES.map((f) => resolve(cwd, f)).find((f) => existsSync(f))
}

const isTs = (file: string) => /\.[mc]?ts$/.test(file)

/**
 * TypeScript configs are compiled with the project's own `typescript` package (every TypeScript Next.js app
 * has it). Without it, Node.js 22.18+ / 23.6+ load the file on their own.
 */
async function importTs(file: string): Promise<any> {
  let ts: typeof import('typescript')
  try {
    ts = createRequire(join(process.cwd(), 'package.json'))('typescript')
  } catch {
    // Not installed: let Node.js load it (22.18+ and 23.6+ run TypeScript on their own).
    try {
      return await import(pathToFileURL(file).href)
    } catch (error) {
      throw new Error(
        `Can't load ${basename(file)}: ${(error as Error).message}. Install typescript, use Node.js 22.18+, or rename the file to .mjs.`,
      )
    }
  }
  const cjs = file.endsWith('.cts')
  const { outputText } = ts.transpileModule(readFileSync(file, 'utf8'), {
    fileName: file,
    compilerOptions: {
      module: cjs ? ts.ModuleKind.CommonJS : ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  })
  // Written next to the config so its relative imports and packages resolve the same way.
  const tmp = join(dirname(file), `.${basename(file)}.${process.pid}.${cjs ? 'cjs' : 'mjs'}`)
  writeFileSync(tmp, outputText)
  try {
    return await import(pathToFileURL(tmp).href)
  } finally {
    rmSync(tmp, { force: true })
  }
}

export async function loadConfigFile(file: string): Promise<SitemapConfig> {
  const mod = isTs(file) ? await importTs(file) : await import(pathToFileURL(file).href)
  const config = mod.default ?? mod
  return (typeof config === 'function' ? await config() : config) as SitemapConfig
}

export function resolveConfig(config: SitemapConfig, env: NodeJS.ProcessEnv = process.env): ResolvedConfig {
  const siteUrl = (config.siteUrl ?? env.SITE_URL ?? '').trim().replace(/\/+$/, '')
  if (!siteUrl) {
    throw new Error('siteUrl is missing. Set it in your config file or the SITE_URL environment variable.')
  }
  if (!/^https?:\/\//.test(siteUrl)) {
    throw new Error(`siteUrl must start with http:// or https:// (got "${siteUrl}").`)
  }
  return {
    siteUrl,
    changefreq: config.changefreq ?? 'daily',
    priority: config.priority ?? 0.7,
    autoLastmod: config.autoLastmod ?? true,
    sitemapSize: Math.min(config.sitemapSize ?? 5000, 50000),
    generateIndexSitemap: config.generateIndexSitemap ?? true,
    includeAppSitemaps: config.includeAppSitemaps ?? true,
    sitemapBaseFileName: config.sitemapBaseFileName ?? 'sitemap',
    generateRobotsTxt: config.generateRobotsTxt ?? false,
    robotsTxtOptions: config.robotsTxtOptions ?? {},
    exclude: config.exclude ?? [],
    respectNoindex: config.respectNoindex ?? true,
    outDir: config.outDir ?? 'public',
    sourceDir: config.sourceDir ?? '.next',
    trailingSlash: config.trailingSlash,
    alternateRefs: config.alternateRefs ?? [],
    transform: config.transform,
    additionalPaths: config.additionalPaths,
    autoOutDirs: config.autoOutDirs ?? true,
    additionalSitemaps: config.additionalSitemaps ?? [],
    llmsTxt: config.llmsTxt ? (config.llmsTxt === true ? {} : config.llmsTxt) : false,
  }
}
