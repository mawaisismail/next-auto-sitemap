#!/usr/bin/env node
import { relative } from 'node:path'
import { parseArgs } from 'node:util'
import { findConfigFile, loadConfigFile, resolveConfig } from './config.js'
import { generateSitemap } from './generate.js'
import { init } from './init.js'
import type { SitemapConfig } from './types.js'

const HELP = `next-auto-sitemap: sitemap.xml and robots.txt from your Next.js build

Usage
  next-auto-sitemap [options]      run after \`next build\`
  next-auto-sitemap init           set up a project (or switch from next-sitemap)

Options
  -c, --config <file>   config file (default: next-auto-sitemap.config.js or next-sitemap.config.js)
  --site-url <url>      site URL, overrides the config and SITE_URL
  --dry-run             print the URLs, write nothing
  -q, --quiet           only print warnings and errors
  -h, --help            show this help
`

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      config: { type: 'string', short: 'c' },
      'site-url': { type: 'string' },
      'dry-run': { type: 'boolean', default: false },
      quiet: { type: 'boolean', short: 'q', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
  })
  if (values.help) {
    process.stdout.write(HELP)
    return
  }

  const cwd = process.cwd()

  if (positionals[0] === 'init') {
    const { changes, notes } = init(cwd, values['site-url'])
    for (const change of changes) console.log(`✓ ${change}`)
    for (const note of notes) console.log(`  ${note}`)
    console.log('\nRun your build (npm run build) and the sitemap is written after it.')
    return
  }
  if (positionals.length) throw new Error(`Unknown command "${positionals[0]}". Try --help.`)

  const file = findConfigFile(cwd, values.config)
  const userConfig: SitemapConfig = file ? await loadConfigFile(file) : {}
  if (values['site-url']) userConfig.siteUrl = values['site-url']
  const config = resolveConfig(userConfig)

  const result = await generateSitemap(config, { cwd, dryRun: values['dry-run'] })

  for (const warning of result.warnings) console.warn(`⚠ ${warning}`)
  if (result.skippedNoindex.length && !values.quiet) {
    console.log(`Left out ${result.skippedNoindex.length} noindex page(s): ${result.skippedNoindex.join(', ')}`)
  }

  if (values['dry-run']) {
    for (const entry of result.entries) console.log(entry.loc)
    console.log(`\n${result.entries.length} URLs (dry run, nothing written)`)
    return
  }
  if (!values.quiet) {
    const where = result.outDirs.map((d) => relative(cwd, d) || '.').join(', ')
    console.log(
      `✓ ${result.entries.length} URLs → ${Object.keys(result.files).join(', ')} in ${where}`,
    )
  }
}

main().catch((error: unknown) => {
  console.error(`✗ ${error instanceof Error ? error.message : String(error)}`)
  process.exit(1)
})
