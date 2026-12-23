import { cpSync, existsSync, mkdtempSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { discoverRoutes } from '../src/discover.js'
import { generateSitemap } from '../src/generate.js'
import { matchesPattern } from '../src/match.js'
import { resolveConfig } from '../src/config.js'
import { init } from '../src/init.js'

const FIXTURE = join(import.meta.dirname, 'fixtures/app-router')

function project(mutate?: (nextDir: string) => void) {
  const cwd = mkdtempSync(join(tmpdir(), 'nas-'))
  cpSync(FIXTURE, join(cwd, '.next'), { recursive: true })
  mutate?.(join(cwd, '.next'))
  return cwd
}

const editJson = (file: string, fn: (j: any) => void) => {
  const j = JSON.parse(readFileSync(file, 'utf8'))
  fn(j)
  writeFileSync(file, JSON.stringify(j))
}

describe('discoverRoutes (Next.js 16.5 App Router build)', () => {
  it('leaves out intercepting routes and parallel route slots', () => {
    const cwd = project((next) => {
      editJson(join(next, 'app-path-routes-manifest.json'), (m) => {
        m['/@modal/(.)login/page'] = '/(.)login'
        m['/@modal/(.)photos/[id]/page'] = '/(.)photos/[id]'
        m['/feed/@modal/(..)(..)share/page'] = '/feed/(..)(..)share'
        m['/@modal/(...)settings/page'] = '/(...)settings'
        m['/@analytics/views/page'] = '/@analytics/views'
      })
      editJson(join(next, 'prerender-manifest.json'), (m) => {
        m.routes['/(.)login'] = { srcRoute: '/(.)login' }
        m.routes['/(.)photos/1'] = { srcRoute: '/(.)photos/[id]' }
      })
    })
    const info = discoverRoutes(join(cwd, '.next'))
    expect(info.paths.filter((p) => p.includes('(') || p.includes('@'))).toEqual([])
    expect(info.skippedDynamic).not.toContain('/(.)photos/[id]')
  })

  it('finds static pages, route groups, generateStaticParams output and on-demand pages', () => {
    const info = discoverRoutes(join(FIXTURE))
    expect(info.paths).toEqual([
      '/',
      '/about', // app/(marketing)/about: route group removed
      '/blog/hello-world',
      '/blog/second-post',
      '/dash', // uses cookies(), rendered on demand, still a page
      '/docs/a',
      '/docs/a/b',
      '/legacy', // pages router
    ])
  })

  it('leaves out route handlers, metadata routes and internal pages', () => {
    const { paths } = discoverRoutes(join(FIXTURE))
    for (const p of ['/api/hello', '/icon', '/robots.txt', '/_not-found', '/404', '/_app']) {
      expect(paths).not.toContain(p)
    }
  })

  it('reports dynamic routes it cannot expand', () => {
    expect(discoverRoutes(FIXTURE).skippedDynamic).toEqual(['/users/[id]'])
  })

  it('notices when the app serves its own robots.txt', () => {
    expect(discoverRoutes(FIXTURE).appServes).toEqual({ sitemap: false, robots: true, llms: false })
  })

  it('throws a clear error without a build', () => {
    expect(() => discoverRoutes('/nope')).toThrow(/next build/)
  })
})

describe('generateSitemap', () => {
  const config = (extra = {}) => resolveConfig({ siteUrl: 'https://example.com/', autoLastmod: false, ...extra })

  it('writes an index and a sitemap with absolute URLs', async () => {
    const cwd = project()
    const res = await generateSitemap(config(), { cwd, env: {} })
    expect(Object.keys(res.files).sort()).toEqual(['sitemap-0.xml', 'sitemap.xml'])
    const xml = readFileSync(join(cwd, 'public/sitemap-0.xml'), 'utf8')
    expect(xml).toContain('<loc>https://example.com</loc>')
    expect(xml).toContain('<loc>https://example.com/blog/hello-world</loc>')
    expect(xml).not.toContain('/api/hello')
    expect(readFileSync(join(cwd, 'public/sitemap.xml'), 'utf8')).toContain(
      '<loc>https://example.com/sitemap-0.xml</loc>',
    )
    expect(res.warnings.join('\n')).toContain('/users/[id]')
  })

  it('applies exclude, additionalPaths and transform', async () => {
    const cwd = project()
    const res = await generateSitemap(
      config({
        exclude: ['/dash', '/docs/*'],
        additionalPaths: () => ['/users/1', { loc: '/users/2', priority: 0.3 }],
        transform: (_c: unknown, path: string) =>
          path === '/legacy' ? null : { loc: path, priority: path === '/' ? 1 : 0.5 },
      }),
      { cwd, dryRun: true, env: {} },
    )
    const locs = res.entries.map((e) => e.loc)
    expect(locs).toEqual([
      'https://example.com',
      'https://example.com/about',
      'https://example.com/blog/hello-world',
      'https://example.com/blog/second-post',
      'https://example.com/users/1',
      'https://example.com/users/2',
    ])
    expect(res.entries[0].priority).toBe(1)
    expect(res.entries.at(-1)!.priority).toBe(0.3)
    expect(existsSync(join(cwd, 'public'))).toBe(false) // dry run
  })

  it('splits large sitemaps', async () => {
    const cwd = project()
    const res = await generateSitemap(config({ sitemapSize: 3 }), { cwd, dryRun: true, env: {} })
    expect(Object.keys(res.files).sort()).toEqual(['sitemap-0.xml', 'sitemap-1.xml', 'sitemap-2.xml', 'sitemap.xml'])
  })

  it('honours basePath and trailingSlash from the Next build', async () => {
    const cwd = project((dir) => {
      editJson(join(dir, 'routes-manifest.json'), (j) => (j.basePath = '/docs-site'))
      editJson(join(dir, 'required-server-files.json'), (j) => (j.config.trailingSlash = true))
    })
    const res = await generateSitemap(config(), { cwd, dryRun: true, env: {} })
    expect(res.entries[0].loc).toBe('https://example.com/docs-site/')
    expect(res.entries.map((e) => e.loc)).toContain('https://example.com/docs-site/about/')
    expect(res.files['sitemap.xml']).toContain('https://example.com/docs-site/sitemap-0.xml')
  })

  it('skips robots.txt when the app serves one, writes it otherwise', async () => {
    const cwd = project()
    const res = await generateSitemap(config({ generateRobotsTxt: true }), { cwd, dryRun: true, env: {} })
    expect(res.files['robots.txt']).toBeUndefined()

    const cwd2 = project((dir) =>
      editJson(join(dir, 'app-path-routes-manifest.json'), (j) => delete j['/robots.txt/route']),
    )
    const res2 = await generateSitemap(
      config({ generateRobotsTxt: true, robotsTxtOptions: { policies: [{ userAgent: '*', disallow: '/dash' }] } }),
      { cwd: cwd2, dryRun: true, env: {} },
    )
    expect(res2.files['robots.txt']).toBe('User-agent: *\nDisallow: /dash\n\nSitemap: https://example.com/sitemap.xml\n')
  })

  it('also writes into the Vercel build output and static export folders', async () => {
    const cwd = project((dir) => editJson(join(dir, 'required-server-files.json'), (j) => (j.config.output = 'export')))
    mkdirSync(join(cwd, 'out'))
    mkdirSync(join(cwd, '.vercel/output/static'), { recursive: true })
    const res = await generateSitemap(config(), { cwd, env: {} })
    expect(res.outDirs.map((d) => d.slice(cwd.length))).toEqual(['/public', '/out', '/.vercel/output/static'])
    expect(existsSync(join(cwd, 'out/sitemap.xml'))).toBe(true)
    expect(existsSync(join(cwd, '.vercel/output/static/sitemap-0.xml'))).toBe(true)
  })

  it('finds Build Output API v3 folders, including .vercel/build-output and basePath', async () => {
    const cwd = project((dir) => editJson(join(dir, 'routes-manifest.json'), (j) => (j.basePath = '/docs')))
    for (const d of ['.vercel/build-output', '.next/output']) {
      mkdirSync(join(cwd, d), { recursive: true })
      writeFileSync(join(cwd, d, 'config.json'), JSON.stringify({ version: 3 }))
    }
    // a folder without a v3 config.json or static/ is left alone
    mkdirSync(join(cwd, '.vercel/output'), { recursive: true })
    const res = await generateSitemap(config(), { cwd, env: {} })
    expect(res.outDirs.map((d) => d.slice(cwd.length))).toEqual([
      '/public',
      '/.vercel/build-output/static/docs',
      '/.next/output/static/docs',
    ])
    expect(existsSync(join(cwd, '.vercel/build-output/static/docs/sitemap.xml'))).toBe(true)
  })

  it('lists sitemaps served by sitemap.ts files (generateSitemaps, nested) in the index', async () => {
    const withAppSitemaps = () =>
      project((next) => {
        editJson(join(next, 'app-path-routes-manifest.json'), (m) => {
          m['/sitemap/[__metadata_id__]/route'] = '/sitemap/[__metadata_id__]'
          m['/blog/sitemap.xml/route'] = '/blog/sitemap.xml'
          m['/[lang]/sitemap.xml/route'] = '/[lang]/sitemap.xml'
        })
        editJson(join(next, 'routes-manifest.json'), (j) => (j.basePath = '/docs-site'))
        editJson(join(next, 'prerender-manifest.json'), (m) => {
          m.routes['/sitemap/0.xml'] = { srcRoute: '/sitemap/[__metadata_id__]' }
          m.routes['/sitemap/1.xml'] = { srcRoute: '/sitemap/[__metadata_id__]' }
        })
      })
    const build = discoverRoutes(join(withAppSitemaps(), '.next'))
    expect(build.appSitemaps).toEqual(['/blog/sitemap.xml', '/sitemap/0.xml', '/sitemap/1.xml'])
    expect(build.appServes.sitemap).toBe(false)

    const res = await generateSitemap(config(), { cwd: withAppSitemaps(), dryRun: true, env: {} })
    const index = res.files['sitemap.xml']
    expect(index).toContain('<loc>https://example.com/docs-site/sitemap/0.xml</loc>')
    expect(index).toContain('<loc>https://example.com/docs-site/sitemap/1.xml</loc>')
    expect(index).toContain('<loc>https://example.com/docs-site/blog/sitemap.xml</loc>')
    expect(res.entries.map((e) => e.loc).join()).not.toContain('sitemap')

    const off = await generateSitemap(config({ includeAppSitemaps: false }), {
      cwd: withAppSitemaps(),
      dryRun: true,
      env: {},
    })
    expect(off.files['sitemap.xml']).not.toContain('/sitemap/0.xml')
  })

  it('adds hreflang alternates', async () => {
    const cwd = project()
    const res = await generateSitemap(
      config({ alternateRefs: [{ href: 'https://example.com/de', hreflang: 'de' }] }),
      { cwd, dryRun: true, env: {} },
    )
    expect(res.files['sitemap-0.xml']).toContain(
      '<xhtml:link rel="alternate" hreflang="de" href="https://example.com/de/about"/>',
    )
  })
})

describe('resolveConfig', () => {
  it('reads SITE_URL and validates it', () => {
    expect(resolveConfig({}, { SITE_URL: 'https://a.dev' }).siteUrl).toBe('https://a.dev')
    expect(() => resolveConfig({}, {})).toThrow(/siteUrl/)
    expect(() => resolveConfig({ siteUrl: 'example.com' }, {})).toThrow(/http/)
  })
})

describe('matchesPattern', () => {
  it('supports * wildcards', () => {
    expect(matchesPattern('/admin/users', '/admin/*')).toBe(true)
    expect(matchesPattern('/admin', '/admin/*')).toBe(false)
    expect(matchesPattern('/a.b', '/a.b')).toBe(true)
    expect(matchesPattern('/axb', '/a.b')).toBe(false)
  })
})

describe('Pages Router with i18n (Next.js 16.5 build)', () => {
  it('lists each locale once, default locale without prefix', () => {
    const info = discoverRoutes(join(import.meta.dirname, 'fixtures/pages-i18n'))
    expect(info.paths).toEqual([
      '/',
      '/about',
      '/account',
      '/blog/one',
      '/de',
      '/de/about',
      '/de/account',
      '/de/blog/one',
    ])
  })
})

describe('init', () => {
  const setup = (pkg: object, files: Record<string, string> = {}) => {
    const cwd = mkdtempSync(join(tmpdir(), 'nas-init-'))
    writeFileSync(join(cwd, 'package.json'), JSON.stringify(pkg, null, 2) + '\n')
    for (const [f, c] of Object.entries(files)) writeFileSync(join(cwd, f), c)
    return cwd
  }
  const readPkg = (cwd: string) => JSON.parse(readFileSync(join(cwd, 'package.json'), 'utf8'))

  it('switches a next-sitemap project in place and keeps its config', () => {
    const cwd = setup(
      { scripts: { build: 'next build', postbuild: 'next-sitemap --config sitemap.config.js' }, devDependencies: { 'next-sitemap': '^4' } },
      { 'next-sitemap.config.js': 'module.exports = {}' },
    )
    const res = init(cwd)
    expect(readPkg(cwd).scripts.postbuild).toBe('next-auto-sitemap --config sitemap.config.js')
    expect(existsSync(join(cwd, 'next-auto-sitemap.config.mjs'))).toBe(false)
    expect(res.notes.join('\n')).toContain('npm rm next-sitemap')
  })

  it('adds postbuild and a config to a fresh project, and is safe to run twice', () => {
    const cwd = setup({ scripts: { build: 'next build', postbuild: 'echo done' } })
    init(cwd, 'https://my.site')
    expect(readPkg(cwd).scripts.postbuild).toBe('echo done && next-auto-sitemap')
    expect(readFileSync(join(cwd, 'next-auto-sitemap.config.mjs'), 'utf8')).toContain('"https://my.site"')
    const again = init(cwd)
    expect(again.changes).toEqual([])
    expect(readPkg(cwd).scripts.postbuild).toBe('echo done && next-auto-sitemap')
  })

  it('does not touch scripts that only mention next-sitemap as part of another word', () => {
    const cwd = setup({ scripts: { lint: 'eslint my-next-sitemap-thing' } })
    init(cwd)
    expect(readPkg(cwd).scripts.lint).toBe('eslint my-next-sitemap-thing')
  })
})

describe('warnings', () => {
  it('warns about a localhost siteUrl', async () => {
    const res = await generateSitemap(resolveConfig({ siteUrl: 'http://localhost:3000' }), {
      cwd: project(),
      dryRun: true,
      env: {},
    })
    expect(res.warnings[0]).toMatch(/local URLs/)
  })
})
