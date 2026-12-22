import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { isExcluded } from './match.js'
import type { LlmsTxtOptions } from './types.js'

export interface PageMeta {
  title?: string
  description?: string
  /** The page has a robots or googlebot meta tag with noindex (or none). */
  noindex?: boolean
}

/** True when the HTML has <meta name="robots|googlebot" content="...noindex..."> (or "none"). */
export function hasNoindexMeta(html: string): boolean {
  for (const meta of html.match(/<meta\b[^>]*>/gi) ?? []) {
    if (!/\bname\s*=\s*["']?(robots|googlebot)["']?/i.test(meta)) continue
    const content = meta.match(/\bcontent\s*=\s*"([^"]*)"/i)?.[1] ?? meta.match(/\bcontent\s*=\s*'([^']*)'/i)?.[1] ?? ''
    if (content.split(',').some((d) => ['noindex', 'none'].includes(d.trim().toLowerCase()))) return true
  }
  return false
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'", nbsp: ' ' }

function decode(text: string): string {
  return text
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z0-9]+);/gi, (m, code: string) => {
      if (code[0] === '#') {
        const n = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10)
        return Number.isFinite(n) ? String.fromCodePoint(n) : m
      }
      return ENTITIES[code.toLowerCase()] ?? m
    })
    .replace(/\s+/g, ' ')
    .trim()
}

/** Reads <title> and the meta description from a page's HTML. */
export function readPageMeta(html: string): PageMeta {
  const head = html.slice(0, html.search(/<\/head>/i) + 1 || 200_000)
  const title = head.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]
  let description: string | undefined
  for (const meta of head.match(/<meta\b[^>]*>/gi) ?? []) {
    if (!/\bname\s*=\s*["']description["']/i.test(meta)) continue
    description = meta.match(/\bcontent\s*=\s*"([^"]*)"/i)?.[1] ?? meta.match(/\bcontent\s*=\s*'([^']*)'/i)?.[1]
    break
  }
  return {
    title: title ? decode(title) || undefined : undefined,
    description: description ? decode(description) || undefined : undefined,
    noindex: hasNoindexMeta(html) || undefined,
  }
}

/**
 * Finds the prerendered HTML file `next build` wrote for a public path, if there is one.
 * App Router: .next/server/app/<path>.html. Pages Router: .next/server/pages/[<locale>/]<path>.html.
 */
export function findPageHtml(sourceDir: string, path: string, defaultLocale?: string): string | undefined {
  const server = join(sourceDir, 'server')
  const name = path === '/' ? 'index' : path.replace(/^\/+|\/+$/g, '')
  const candidates = [join(server, 'app', `${name}.html`), join(server, 'pages', `${name}.html`)]
  if (defaultLocale) {
    candidates.push(join(server, 'pages', path === '/' ? `${defaultLocale}.html` : `${defaultLocale}/${name}.html`))
  }
  return candidates.find((f) => existsSync(f))
}

function defaultSection(path: string): string {
  const first = path.split('/').filter(Boolean)[0]
  if (!first || path.split('/').filter(Boolean).length === 1) return 'Pages'
  return first
    .split(/[-_]/)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ')
}

function labelFromPath(path: string): string {
  if (path === '/') return 'Home'
  const last = path.split('/').filter(Boolean).pop() ?? path
  const words = decodeURIComponent(last).replace(/[-_]+/g, ' ').trim()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

export interface LlmsPage {
  /** Public path, without basePath. */
  path: string
  /** Absolute URL. */
  url: string
  meta: PageMeta
}

const md = (s: string) => s.replace(/([[\]])/g, '\\$1')

/** Builds llms.txt (https://llmstxt.org): a title, a summary and the pages grouped under headings. */
export function buildLlmsTxt(pages: LlmsPage[], options: LlmsTxtOptions, fallbackTitle: string): string {
  const home = pages.find((p) => p.path === '/')
  // Titles often end in " | Site name"; strip the shared suffix from page titles.
  const siteTitle = options.title ?? home?.meta.title ?? fallbackTitle
  const description = options.description ?? home?.meta.description

  const section = options.section ?? defaultSection
  const groups = new Map<string, string[]>()
  for (const page of pages) {
    if (options.exclude && isExcluded(page.path, options.exclude)) continue
    // Pages without their own metadata inherit the home page's; fall back to a label from the path then.
    const inherited = page.path !== '/' && home
    let title =
      page.meta.title && !(inherited && page.meta.title === home.meta.title) ? page.meta.title : labelFromPath(page.path)
    const pageDescription =
      page.meta.description && !(inherited && page.meta.description === home.meta.description)
        ? page.meta.description
        : undefined
    for (const sep of [' | ', ' - ', ' – ', ' — ', ' · ']) {
      const suffix = `${sep}${siteTitle}`
      if (title.endsWith(suffix) && title.length > suffix.length) title = title.slice(0, -suffix.length)
    }
    const line = `- [${md(title)}](${page.url})${pageDescription ? `: ${pageDescription}` : ''}`
    const heading = section(page.path)
    groups.set(heading, [...(groups.get(heading) ?? []), line])
  }

  const out = [`# ${siteTitle}`, '']
  if (description) out.push(`> ${description}`, '')
  if (options.details) out.push(options.details.trim(), '')
  const headings = [...groups.keys()].sort((a, b) => (a === 'Pages' ? -1 : b === 'Pages' ? 1 : a.localeCompare(b)))
  for (const heading of headings) out.push(`## ${heading}`, '', ...groups.get(heading)!, '')
  return out.join('\n').trimEnd() + '\n'
}

export function loadPageMeta(sourceDir: string, path: string, defaultLocale?: string): PageMeta {
  const file = findPageHtml(sourceDir, path, defaultLocale)
  if (!file) return {}
  try {
    return readPageMeta(readFileSync(file, 'utf8'))
  } catch {
    return {}
  }
}
