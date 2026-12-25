import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createGitLastmodResolver } from '../src/gitLastmod.js'

const temps: string[] = []

afterEach(() => {
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function git(cwd: string, args: string[], env: NodeJS.ProcessEnv = {}) {
  execFileSync('git', args, { cwd, env: { ...process.env, ...env }, stdio: 'ignore' })
}

describe('createGitLastmodResolver', () => {
  it('resolves distinct git commit dates for static, grouped, and dynamic routes', () => {
    const cwd = mkdtempSync(join(tmpdir(), 'nas-git-lastmod-'))
    temps.push(cwd)
    git(cwd, ['init'])
    git(cwd, ['config', 'user.email', 'test@example.com'])
    git(cwd, ['config', 'user.name', 'Test User'])

    mkdirSync(join(cwd, 'app', '(marketing)', 'about'), { recursive: true })
    mkdirSync(join(cwd, 'app', 'blog', '[slug]'), { recursive: true })
    writeFileSync(join(cwd, 'app', '(marketing)', 'about', 'page.tsx'), 'export default () => null\n')
    git(cwd, ['add', '.'])
    git(cwd, ['commit', '-m', 'about'], {
      GIT_AUTHOR_DATE: '2025-01-15T10:00:00Z',
      GIT_COMMITTER_DATE: '2025-01-15T10:00:00Z',
    })

    writeFileSync(join(cwd, 'app', 'blog', '[slug]', 'page.tsx'), 'export default () => null\n')
    git(cwd, ['add', '.'])
    git(cwd, ['commit', '-m', 'blog'], {
      GIT_AUTHOR_DATE: '2025-06-20T12:30:00Z',
      GIT_COMMITTER_DATE: '2025-06-20T12:30:00Z',
    })

    // Uncommitted page falls back cleanly.
    mkdirSync(join(cwd, 'pages', 'legacy'), { recursive: true })
    writeFileSync(join(cwd, 'pages', 'legacy', 'index.tsx'), 'export default () => null\n')

    const fallback = '2026-01-01T00:00:00.000Z'
    const resolver = createGitLastmodResolver(cwd, fallback)
    expect(resolver.get('/about')).toBe('2025-01-15T10:00:00.000Z')
    expect(resolver.get('/blog/hello-world')).toBe('2025-06-20T12:30:00.000Z')
    expect(resolver.get('/legacy')).toBe(fallback)
    expect(resolver.get('/no-matching-file')).toBe(fallback)
  })
})
