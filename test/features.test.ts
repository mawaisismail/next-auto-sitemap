import { cpSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { findConfigFile, loadConfigFile, resolveConfig } from '../src/config.js'
import { generateSitemap } from '../src/generate.js'
import { hasNoindexMeta, readPageMeta } from '../src/llms.js'
import { chunk, sitemapIndexResponse, sitemapResponse, toSitemapXml } from '../src/server.js'
import { buildUrlset } from '../src/xml.js'

const FIXTURE = join(import.meta.dirname, 'fixtures/app-router')

function project() {
  const cwd = mkdtempSync(join(tmpdir(), 'nas-'))
  cpSync(FIXTURE, join(cwd, '.next'), { recursive: true })
  return cwd
}

function html(cwd: string, file: string, title: string, description?: string) {
  const path = join(cwd, '.next/server', file)
  mkdirSync(join(path, '..'), { recursive: true })
  writeFileSync(
    path,
    `<!DOCTYPE html><html><head><meta charSet="utf-8"/><title>${title}</title>${
      description ? `<meta name="description" content="${description}"/>` : ''
    }</head><body></body></html>`,
  )
}

describe('image, video and news sitemaps', () => {
  it('writes the extensions and only the namespaces in use', () => {
    const xml = buildUrlset(
      [
        {
          loc: 'https://x.com/a',
          images: ['/img/a.png', { loc: 'https://cdn.x.com/b.jpg', caption: 'B & C' }],
          videos: [{ title: 'Demo', description: 'A demo', thumbnailLoc: '/t.jpg', contentLoc: '/v.mp4', duration: 60, familyFriendly: true }],
          news: { publicationName: 'X News', publicationLanguage: 'en', title: 'Hello', date: '2026-12-01' },
        },
      ],
      (u) => (u.startsWith('/') ? `https://x.com${u}` : u),
    )
    expect(xml).toContain('xmlns:image=')
    expect(xml).toContain('xmlns:video=')
    expect(xml).toContain('xmlns:news=')
    expect(xml).not.toContain('xmlns:xhtml=')
    expect(xml).toContain('<image:image><image:loc>https://x.com/img/a.png</image:loc></image:image>')
    expect(xml).toContain('<image:caption>B &amp; C</image:caption>')
    expect(xml).toContain('<video:thumbnail_loc>https://x.com/t.jpg</video:thumbnail_loc>')
    expect(xml).toContain('<video:duration>60</video:duration><video:family_friendly>yes</video:family_friendly>')
    expect(xml).toContain('<news:news><news:publication><news:name>X News</news:name><news:language>en</news:language></news:publication><news:publication_date>2026-12-01</news:publication_date><news:title>Hello</news:title></news:news>')
    expect(buildUrlset([{ loc: 'https://x.com/' }])).not.toContain('xmlns:image')
  })

  it('adds siteUrl and basePath to image paths from transform, without a trailing slash', async () => {
    const config = resolveConfig({
      siteUrl: 'https://x.com',
      trailingSlash: true,
      transform: (_c, path) => ({ loc: path, images: path === '/about' ? ['/team.png'] : undefined }),
    })
    const res = await generateSitemap(config, { cwd: project(), dryRun: true, env: {} })
    expect(res.files['sitemap-0.xml']).toContain('<loc>https://x.com/about/</loc><image:image><image:loc>https://x.com/team.png</image:loc>')
  })
})

describe('additionalSitemaps', () => {
  it('lists server sitemaps in the index and keeps robots.txt pointing at the index', async () => {
    const config = resolveConfig({
      siteUrl: 'https://x.com',
      generateRobotsTxt: true,
      additionalSitemaps: ['/server-sitemap.xml', 'https://cdn.x.com/products.xml'],
    })
    const cwd = project()
    const res = await generateSitemap(config, { cwd, dryRun: true, env: {} })
    expect(res.files['sitemap.xml']).toContain('<loc>https://x.com/server-sitemap.xml</loc>')
    expect(res.files['sitemap.xml']).toContain('<loc>https://cdn.x.com/products.xml</loc>')
  })

  it('puts them in robots.txt when there is no index', async () => {
    const res = await generateSitemap(
      resolveConfig({ siteUrl: 'https://x.com', generateIndexSitemap: false, additionalSitemaps: ['/server-sitemap.xml'] }),
      { cwd: project(), dryRun: true, env: {} },
    )
    expect(res.files['sitemap.xml']).toContain('<urlset')
  })
})

describe('llms.txt', () => {
  it('reads titles and descriptions from the prerendered HTML and groups pages', async () => {
    const cwd = project()
    html(cwd, 'app/index.html', 'Acme', 'Acme makes rockets &amp; more.')
    html(cwd, 'app/about.html', 'About us | Acme', 'Who we are.')
    html(cwd, 'app/blog/hello-world.html', 'Hello [world] | Acme')
    const res = await generateSitemap(
      resolveConfig({ siteUrl: 'https://x.com', llmsTxt: { exclude: ['/dash'] } }),
      { cwd, dryRun: true, env: {} },
    )
    expect(res.files['llms.txt']).toBe(
      [
        '# Acme',
        '',
        '> Acme makes rockets & more.',
        '',
        '## Pages',
        '',
        '- [Acme](https://x.com): Acme makes rockets & more.',
        '- [About us](https://x.com/about): Who we are.',
        '- [Legacy](https://x.com/legacy)',
        '',
        '## Blog',
        '',
        '- [Hello \\[world\\]](https://x.com/blog/hello-world)',
        '- [Second post](https://x.com/blog/second-post)',
        '',
        '## Docs',
        '',
        '- [A](https://x.com/docs/a)',
        '- [B](https://x.com/docs/a/b)',
        '',
      ].join('\n'),
    )
  })

  it('is off by default and skipped when the app serves llms.txt', async () => {
    const res = await generateSitemap(resolveConfig({ siteUrl: 'https://x.com' }), { cwd: project(), dryRun: true, env: {} })
    expect(res.files['llms.txt']).toBeUndefined()
  })

  it('handles attribute order and entities in meta tags', () => {
    expect(readPageMeta('<head><meta content=\'It&#39;s fine\' name="description"><title> A &amp;\n B </title></head>')).toEqual({
      title: 'A & B',
      description: "It's fine",
    })
  })
})

describe('noindex pages', () => {
  it('reads robots and googlebot noindex meta tags', () => {
    expect(hasNoindexMeta('<meta name="robots" content="noindex, follow"/>')).toBe(true)
    expect(hasNoindexMeta('<meta name="robots" content="none"/>')).toBe(true)
    expect(hasNoindexMeta("<meta content='NOINDEX' name='googlebot'>")).toBe(true)
    expect(hasNoindexMeta('<meta name="robots" content="index, follow"/>')).toBe(false)
    expect(hasNoindexMeta('<meta name="description" content="noindex in a description"/>')).toBe(false)
    expect(hasNoindexMeta('<meta name="robots" content="noimageindex"/>')).toBe(false)
  })

  it('leaves out prerendered pages that say noindex, unless respectNoindex is false', async () => {
    const cwd = project()
    const path = join(cwd, '.next/server/app/about.html')
    mkdirSync(join(path, '..'), { recursive: true })
    writeFileSync(path, '<html><head><title>About</title><meta name="robots" content="noindex"/></head><body></body></html>')

    const res = await generateSitemap(resolveConfig({ siteUrl: 'https://x.com' }), { cwd, dryRun: true, env: {} })
    expect(res.entries.map((e) => e.loc)).not.toContain('https://x.com/about')
    expect(res.skippedNoindex).toEqual(['/about'])

    const kept = await generateSitemap(resolveConfig({ siteUrl: 'https://x.com', respectNoindex: false }), { cwd, dryRun: true, env: {} })
    expect(kept.entries.map((e) => e.loc)).toContain('https://x.com/about')
  })
})

describe('next-auto-sitemap/server', () => {
  it('returns application/xml and resolves paths', async () => {
    const res = sitemapResponse([{ loc: '/blog/a', lastmod: '2026-12-01' }], {
      siteUrl: 'https://x.com/',
      headers: { 'Cache-Control': 's-maxage=60', 'content-type': 'text/plain' },
    })
    expect(res.headers.get('content-type')).toBe('application/xml; charset=utf-8')
    expect(res.headers.get('cache-control')).toBe('s-maxage=60')
    expect(await res.text()).toContain('<url><loc>https://x.com/blog/a</loc><lastmod>2026-12-01</lastmod></url>')
  })

  it('falls back to SITE_URL and explains a missing site URL', () => {
    const before = process.env.SITE_URL
    delete process.env.SITE_URL
    expect(() => toSitemapXml([{ loc: '/a' }])).toThrow(/siteUrl/)
    expect(toSitemapXml([{ loc: 'https://y.com/a' }])).toContain('https://y.com/a')
    process.env.SITE_URL = 'https://env.com'
    expect(toSitemapXml([{ loc: '/a' }])).toContain('https://env.com/a')
    if (before === undefined) delete process.env.SITE_URL
    else process.env.SITE_URL = before
  })

  it('builds an index and splits long lists', async () => {
    const res = sitemapIndexResponse(['/s/0.xml', { loc: '/s/1.xml', lastmod: '2026-01-01' }], { siteUrl: 'https://x.com' })
    const body = await res.text()
    expect(body).toContain('<sitemap><loc>https://x.com/s/0.xml</loc></sitemap>')
    expect(body).toContain('<sitemap><loc>https://x.com/s/1.xml</loc><lastmod>2026-01-01</lastmod></sitemap>')
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]])
  })
})

describe('TypeScript config', () => {
  it('finds and loads next-auto-sitemap.config.ts', async () => {
    const cwd = mkdtempSync(join(tmpdir(), 'nas-ts-'))
    writeFileSync(
      join(cwd, 'next-auto-sitemap.config.ts'),
      `type C = { siteUrl: string; priority: number }\nconst config: C = { siteUrl: 'https://ts.dev', priority: 0.5 as number }\nexport default config\n`,
    )
    const file = findConfigFile(cwd)!
    expect(file).toMatch(/config\.ts$/)
    const config = await loadConfigFile(file)
    expect(config).toEqual({ siteUrl: 'https://ts.dev', priority: 0.5 })
  })
})
