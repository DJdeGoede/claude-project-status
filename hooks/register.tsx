import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Check, Report } from '../types'

const report = atom({ plugin: 'project-status', key: 'report' } as const, null, { shape: 'report-1' })
const override = atom({ plugin: 'project-status', key: 'override' } as const, null)
let home: string | null = null

async function exists($: EngineInterface, path: string): Promise<boolean> {
  try {
    await $.fs.stat(path)
    return true
  } catch {
    return false
  }
}

async function readText($: EngineInterface, path: string): Promise<string | null> {
  try {
    return await $.fs.read(path)
  } catch {
    return null
  }
}

export function parseStatus(porcelain: string): Pick<Report, 'branch' | 'dirty' | 'ahead' | 'behind'> {
  const [head = '', ...files] = porcelain.split('\n').filter(Boolean)
  const branch =
    /^## No commits yet on (\S+)/.exec(head)?.[1] ??
    (/^## HEAD \(no branch\)/.test(head) ? null : /^## ([^.\s]+(?:\.(?!\.)[^.\s]*)*)/.exec(head)?.[1] ?? null)
  return {
    branch,
    dirty: files.length,
    ahead: Number(/ahead (\d+)/.exec(head)?.[1] ?? 0),
    behind: Number(/behind (\d+)/.exec(head)?.[1] ?? 0),
  }
}

export function pythonVersionOk(pyproject: string): boolean {
  const spec = /requires-python\s*=\s*["']([^"']+)["']/.exec(pyproject)?.[1]
  const minor = spec ? /(?:>=|~=|==)\s*3\.(\d+)/.exec(spec)?.[1] : undefined
  return minor !== undefined && Number(minor) >= 12
}

export function envrcOk(envrc: string): boolean {
  return /VIRTUAL_ENV=/.test(envrc) && /PATH_add/.test(envrc) && !/source\s+\S*\.venv\/bin\/activate/.test(envrc)
}

export function inProjectsSubfolder(cwd: string, home: string): boolean {
  const projects = `${home.replace(/\/+$/, '')}/projects/`
  return cwd.startsWith(projects) && cwd.length > projects.length
}

async function homeDir($: EngineInterface): Promise<string | null> {
  const run = await $.process.run(['printenv', 'HOME'], { timeoutMs: 3000 }).catch(() => null)
  const home = run?.exitCode === 0 ? run.stdout.trim() : ''
  return home || null
}

export function needsWork(r: Report): boolean {
  return r.checks.some(c => !c.ok) || r.dirty > 0 || r.ahead > 0 || r.behind > 0
}

export function cardVisible(r: Report, pinned: boolean | null, homePath: string | null): boolean {
  return pinned ?? (homePath !== null && inProjectsSubfolder(r.cwd, homePath) && needsWork(r))
}

async function buildReport($: EngineInterface): Promise<Report> {
  const cwd = await $.session.cwd()
  const at = (name: string) => `${cwd}/${name}`
  const checks: Check[] = []

  const status = await $.process
    .run(['git', 'status', '--porcelain=v1', '-b'], { cwd, timeoutMs: 3000 })
    .catch(() => null)
  const isRepo = status?.exitCode === 0
  const git = isRepo && status ? parseStatus(status.stdout) : { branch: null, dirty: 0, ahead: 0, behind: 0 }

  checks.push({ label: 'README.md', ok: await exists($, at('README.md')) })
  checks.push({ label: 'git repository', ok: isRepo, hint: 'git init' })

  const hasEnv = await exists($, at('.env'))
  if (hasEnv) {
    checks.push({ label: '.env.example', ok: await exists($, at('.env.example')), hint: 'commit an .env.example' })
  }
  if (isRepo) {
    const ignored = await $.process.run(['git', 'check-ignore', '-q', '.env'], { cwd, timeoutMs: 3000 }).catch(() => null)
    checks.push({ label: '.env in .gitignore', ok: ignored?.exitCode === 0, hint: 'add .env to .gitignore' })
  }

  const pyproject = await readText($, at('pyproject.toml'))
  const entries = await $.fs.list(cwd).catch(() => [])
  const hasPy = entries.some(e => e.name.endsWith('.py'))
  if (pyproject !== null || hasPy) {
    checks.push({ label: 'pyproject.toml', ok: pyproject !== null, hint: 'uv init' })
    if (pyproject !== null) {
      checks.push({ label: 'Python 3.12+', ok: pythonVersionOk(pyproject), hint: 'requires-python = ">=3.12"' })
      checks.push({ label: 'uv.lock', ok: await exists($, at('uv.lock')), hint: 'uv lock' })
    }
    checks.push({ label: '.venv', ok: await exists($, at('.venv')), hint: 'uv sync' })
    const envrc = await readText($, at('.envrc'))
    checks.push({
      label: '.envrc (direnv)',
      ok: envrc !== null && envrcOk(envrc),
      hint: envrc === null ? 'add .envrc' : 'use export VIRTUAL_ENV + PATH_add',
    })
  }

  return { name: cwd.split('/').pop() || cwd, cwd, isRepo, ...git, checks }
}

async function refresh($: EngineInterface): Promise<void> {
  const next = await buildReport($).catch(() => null)
  const current = await read($, report)
  if (JSON.stringify(current) !== JSON.stringify(next)) {
    await update($, report, () => next)
  }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const result = await next(e)
    await $.command.register({ name: 'project-status', description: 'Show or hide the project status card' })
    home = await homeDir($)
    await refresh($)
    $.clock.every(15000, () => void refresh($))
    return result
  })

  on('command.run', { command: 'project-status' }, async $ => {
    await refresh($)
    const r = await read($, report)
    const shown = r !== null && cardVisible(r, await read($, override), home)
    await update($, override, () => !shown)
    return { text: shown ? 'Project status card hidden.' : 'Project status card shown.' }
  })

  on('tool.call', async ($, e, next) => {
    const ran = await next(e)
    if (e.tool === 'Bash' || e.tool === 'Write' || e.tool === 'Edit') {
      await refresh($)
    }
    return ran
  })

  on('turn.complete', async ($, e, next) => {
    await refresh($)
    return next(e)
  })

  on('ui.render', { component: 'BesidePrompt' }, async ($, e, next) => {
    const { Box, Text } = $.ui.resolve(e)
    const r = await read($, report)
    if (r === null || !cardVisible(r, await read($, override), home) || e.props.floatColumns < 24) {
      return next(e)
    }

    const failing = r.checks.filter(c => !c.ok)
    const sync = [r.ahead > 0 ? `↑${r.ahead}` : '', r.behind > 0 ? `↓${r.behind}` : ''].filter(Boolean).join(' ')

    return (
      <Box width={0}>
        <Box position="absolute" anchor="above" right={0} borderStyle="round" flexDirection="column" paddingX={1}>
          <Text bold>{r.name}</Text>
          {r.isRepo && (
            <Text color={r.branch === 'main' || r.branch === 'master' ? 'error' : 'success'}>
              ⎇ {r.branch ?? 'detached'}
              {r.dirty > 0 ? `  ${r.dirty} changed` : '  clean'}
              {sync ? `  ${sync}` : ''}
            </Text>
          )}
          {failing.map(c => (
            <Text>
              <Text color="error">✗</Text> {c.label}
              {c.hint ? <Text dimColor>  {c.hint}</Text> : null}
            </Text>
          ))}
        </Box>
      </Box>
    )
  })
}
