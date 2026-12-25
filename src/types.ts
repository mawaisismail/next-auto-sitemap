export type Changefreq =
  | 'always'
  | 'hourly'
  | 'daily'
  | 'weekly'
  | 'monthly'
  | 'yearly'
  | 'never'

export interface AlternateRef {
  href: string
  hreflang: string
}

export interface SitemapImage {
  /** Absolute image URL, or a path that starts with `/`. */
  loc: string
  /** Deprecated by Google but still read by some crawlers. */
  title?: string
  caption?: string
}

export interface SitemapVideo {
  title: string
  description: string
  /** Absolute URL, or a path that starts with `/`. */
  thumbnailLoc: string
  /** URL of the video file. Give this or playerLoc. */
  contentLoc?: string
  /** URL of a player for the video. Give this or contentLoc. */
  playerLoc?: string
  /** Length in seconds (1 to 28800). */
  duration?: number
  /** ISO 8601 date. */
  publicationDate?: string
  expirationDate?: string
  familyFriendly?: boolean
  rating?: number
  viewCount?: number
  tags?: string[]
}

export interface SitemapNews {
  /** Name of the publication, as it appears on news.google.com. */
  publicationName: string
  /** ISO 639 language code, e.g. 'en'. */
  publicationLanguage: string
  title: string
  /** ISO 8601 date the article was first published. */
  date: string
}

export interface SitemapEntry {
  /** Absolute URL, or a path that starts with `/` (siteUrl is added for you). */
  loc: string
  lastmod?: string
  changefreq?: Changefreq
  priority?: number
  alternateRefs?: AlternateRef[]
  /** Images on the page (Google image sitemap). Strings are image URLs. */
  images?: Array<string | SitemapImage>
  /** Videos on the page (Google video sitemap). */
  videos?: SitemapVideo[]
  /** Marks the page as a news article (Google News sitemap). */
  news?: SitemapNews
}

export interface RobotsPolicy {
  userAgent: string
  allow?: string | string[]
  disallow?: string | string[]
  crawlDelay?: number
}

export interface RobotsTxtOptions {
  policies?: RobotsPolicy[]
  /** Extra sitemap URLs to list in robots.txt. */
  additionalSitemaps?: string[]
  /** Also list every sitemap-N.xml file, not only the index. Default false. */
  includeNonIndexSitemaps?: boolean
  /** Text appended at the end of robots.txt. */
  transformRobotsTxt?: (config: ResolvedConfig, robotsTxt: string) => string | Promise<string>
}

export interface LlmsTxtOptions {
  /** H1 of the file. Default: the <title> of your home page. */
  title?: string
  /** Summary under the title. Default: the meta description of your home page. */
  description?: string
  /** Free Markdown text added after the summary. */
  details?: string
  /** Group pages under a heading. Return the heading for a path, e.g. '/docs/*' -> 'Docs'. Default: by first path segment. */
  section?: (path: string) => string
  /** Paths to leave out of llms.txt only (on top of exclude). */
  exclude?: Array<string | ((path: string) => boolean)>
  /** File name. Default 'llms.txt'. */
  fileName?: string
}

export interface SitemapConfig {
  /** Public URL of the site, e.g. https://example.com. Falls back to the SITE_URL env var. */
  siteUrl?: string
  /** Default changefreq for every URL. Default 'daily'. */
  changefreq?: Changefreq
  /** Default priority for every URL. Default 0.7. */
  priority?: number
  /** Set lastmod to the build time (`true`), the file's last git commit (`'git'`), or omit (`false`). Default true. */
  autoLastmod?: boolean | 'git'
  /** Max URLs per sitemap file before splitting. Default 5000 (the protocol allows 50000). */
  sitemapSize?: number
  /** Write sitemap.xml as an index that points to sitemap-0.xml, sitemap-1.xml... Default true. */
  generateIndexSitemap?: boolean
  /**
   * List the sitemaps your app serves from sitemap.ts files (nested ones like app/blog/sitemap.ts,
   * and generateSitemaps output like /sitemap/0.xml) in the sitemap index. Default true.
   */
  includeAppSitemaps?: boolean
  /** Base name of the sitemap files. Default 'sitemap'. */
  sitemapBaseFileName?: string
  /**
   * Sitemaps you serve yourself, e.g. a route handler that lists CMS pages ('/server-sitemap.xml').
   * They are added to the sitemap index and to robots.txt. Paths get siteUrl and basePath added.
   */
  additionalSitemaps?: string[]
  /**
   * Write llms.txt, a Markdown list of your pages for AI assistants (https://llmstxt.org).
   * Titles and descriptions are read from the prerendered HTML. Default false.
   */
  llmsTxt?: boolean | LlmsTxtOptions
  /** Write robots.txt. Default false. */
  generateRobotsTxt?: boolean
  robotsTxtOptions?: RobotsTxtOptions
  /**
   * Leave out pages whose prerendered HTML has a robots noindex meta tag, e.g. from
   * `metadata.robots: { index: false }`. Pages rendered on demand have no HTML at build time,
   * so list those in exclude. Default true.
   */
  respectNoindex?: boolean
  /** Paths to leave out. `*` matches anything, e.g. '/admin/*'. Functions get the path. */
  exclude?: Array<string | ((path: string) => boolean)>
  /** Where to write the files. Default 'public'. More folders are added automatically (see docs). */
  outDir?: string
  /** Next.js build folder. Default '.next' (or distDir from your Next config). */
  sourceDir?: string
  /** Add a trailing slash to every URL. Default: the trailingSlash from your Next config. */
  trailingSlash?: boolean
  /** hreflang alternates added to every URL. `href` is prefixed to the path. */
  alternateRefs?: AlternateRef[]
  /** Change or drop (return null) any entry. */
  transform?: (
    config: ResolvedConfig,
    path: string,
  ) => SitemapEntry | null | undefined | Promise<SitemapEntry | null | undefined>
  /** Paths the build cannot know about, e.g. dynamic pages with no generateStaticParams. */
  additionalPaths?: (
    config: ResolvedConfig,
  ) => Array<SitemapEntry | string> | Promise<Array<SitemapEntry | string>>
  /** Also write into the deploy output folders that are found (Vercel, static export). Default true. */
  autoOutDirs?: boolean
}

export interface ResolvedConfig extends Required<
  Pick<
    SitemapConfig,
    | 'changefreq'
    | 'priority'
    | 'autoLastmod'
    | 'sitemapSize'
    | 'generateIndexSitemap'
    | 'sitemapBaseFileName'
    | 'generateRobotsTxt'
    | 'outDir'
    | 'sourceDir'
    | 'autoOutDirs'
    | 'respectNoindex'
    | 'includeAppSitemaps'
  >
> {
  additionalSitemaps: string[]
  llmsTxt: LlmsTxtOptions | false
  siteUrl: string
  robotsTxtOptions: RobotsTxtOptions
  exclude: Array<string | ((path: string) => boolean)>
  trailingSlash: boolean | undefined
  alternateRefs: AlternateRef[]
  transform?: SitemapConfig['transform']
  additionalPaths?: SitemapConfig['additionalPaths']
}

/** Typed helper for your config file. */
export function defineConfig(config: SitemapConfig): SitemapConfig {
  return config
}
