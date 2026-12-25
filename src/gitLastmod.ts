import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'

const PAGE_EXT = /\.(?:[jt]sx?|mdx?)$/i
const APP_PAGE = /^page\.(?:[jt]sx?|mdx?)$/i
const ROUTE_GROUP = /^\(.+\)$/

interface RouteFilePattern {
  file: string
  /** Normalized route template, e.g. `/about` or `/blog/[slug]`. */
  pattern: string
  /** Compiled matcher for concrete paths. */
  match: (path: string) => boolean
  /** Exact routes win over dynamic templates; longer patterns beat shorter catch-alls. */
  specificity: number
}

function walkFiles(dir: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    const st = statSync(full)
    if (st.isDirectory()) {
      if (name === 'node_modules' || name === '.next' || name.startsWith('@')) continue
      walkFiles(full, out)
    } else if (PAGE_EXT.test(name)) {
      out.push(full)
    }
  }
  return out
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function compilePattern(template: string): { match: (path: string) => boolean; specificity: number } {
  if (template === '/') {
    return { match: (p) => p === '/', specificity: 1000 }
  }
  const segs = template.slice(1).split('/')
  let specificity = 0
  const parts = segs.map((seg) => {
    if (/^\[\[\.\.\..+\]\]$/.test(seg)) {
      specificity += 1
      return '(?:/.*)?'
    }
    if (/^\[\.\.\..+\]$/.test(seg)) {
      specificity += 2
      return '/.+'
    }
    if (/^\[.+\]$/.test(seg)) {
      specificity += 10
      return '/[^/]+'
    }
    specificity += 100
    return `/${escapeRe(seg)}`
  })
  const re = new RegExp(`^${parts.join('')}$`)
  return { match: (p) => re.test(p), specificity }
}

function appRouteFromFile(appRoot: string, file: string): string | null {
  const rel = relative(appRoot, file).split(sep)
  const fileName = rel.pop() ?? ''
  if (!APP_PAGE.test(fileName)) return null
  // Drop Next.js route groups `(marketing)` and intercepting prefixes.
  const segs = rel.filter((seg) => seg && !ROUTE_GROUP.test(seg) && !seg.startsWith('@'))
  if (segs.some((seg) => /^\(\.{1,3}\)/.test(seg))) return null
  return segs.length === 0 ? '/' : `/${segs.join('/')}`
}

function pagesRouteFromFile(pagesRoot: string, file: string): string | null {
  const rel = relative(pagesRoot, file).split(sep)
  const fileName = rel.pop() ?? ''
  const stem = fileName.replace(PAGE_EXT, '')
  if (rel[0] === 'api' || stem.startsWith('_')) return null
  const segs = stem === 'index' ? rel : [...rel, stem]
  return segs.length === 0 ? '/' : `/${segs.join('/')}`
}

export function discoverSourceFiles(cwd: string): RouteFilePattern[] {
  const patterns: RouteFilePattern[] = []
  for (const appDir of ['app', join('src', 'app')]) {
    const root = join(cwd, appDir)
    for (const file of walkFiles(root)) {
      const pattern = appRouteFromFile(root, file)
      if (!pattern) continue
      const { match, specificity } = compilePattern(pattern)
      patterns.push({ file, pattern, match, specificity })
    }
  }
  for (const pagesDir of ['pages', join('src', 'pages')]) {
    const root = join(cwd, pagesDir)
    for (const file of walkFiles(root)) {
      const pattern = pagesRouteFromFile(root, file)
      if (!pattern) continue
      const { match, specificity } = compilePattern(pattern)
      patterns.push({ file, pattern, match, specificity })
    }
  }
  patterns.sort((a, b) => b.specificity - a.specificity)
  return patterns
}

function normalizePath(path: string): string {
  if (!path || path === '/') return '/'
  const withLead = path.startsWith('/') ? path : `/${path}`
  return withLead.length > 1 && withLead.endsWith('/') ? withLead.slice(0, -1) : withLead
}

function isShallowRepo(cwd: string): boolean {
  try {
    const out = execFileSync('git', ['rev-parse', '--is-shallow-repository'], {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
    return out === 'true'
  } catch {
    return false
  }
}

export interface GitLastmodResolver {
  get: (routePath: string) => string | undefined
  shallow: boolean
}

export function createGitLastmodResolver(cwd: string, fallback: string): GitLastmodResolver {
  const patterns = discoverSourceFiles(cwd)
  const cache = new Map<string, string | null>()
  const shallow = isShallowRepo(cwd)

  const gitDateForFile = (file: string): string | undefined => {
    if (cache.has(file)) return cache.get(file) ?? undefined
    try {
      const rel = relative(cwd, file)
      const out = execFileSync('git', ['log', '-1', '--format=%cI', '--', rel], {
        cwd,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      }).trim()
      const iso = out ? new Date(out).toISOString() : null
      const valid = iso && iso !== 'Invalid Date' ? iso : null
      cache.set(file, valid)
      return valid ?? undefined
    } catch {
      cache.set(file, null)
      return undefined
    }
  }

  return {
    shallow,
    get(routePath: string): string | undefined {
      const normalized = normalizePath(routePath)
      const hit = patterns.find((p) => p.match(normalized))
      if (!hit) return fallback
      return gitDateForFile(hit.file) ?? fallback
    },
  }
}
