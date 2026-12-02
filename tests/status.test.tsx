import { expect, test } from 'claude-code/testing'

import { envrcOk, needsWork, parseStatus, pythonVersionOk } from '../hooks/register'

test('git status header is parsed', () => {
  expect(parseStatus('## main...origin/main [ahead 2, behind 1]\n M a.py\n?? b.py\n')).toEqual({
    branch: 'main', dirty: 2, ahead: 2, behind: 1,
  })
  expect(parseStatus('## feat/x.y\n')).toEqual({ branch: 'feat/x.y', dirty: 0, ahead: 0, behind: 0 })
  expect(parseStatus('## No commits yet on main\n')).toEqual({ branch: 'main', dirty: 0, ahead: 0, behind: 0 })
  expect(parseStatus('## HEAD (no branch)\n')).toEqual({ branch: null, dirty: 0, ahead: 0, behind: 0 })
})

test('python version and envrc conventions', () => {
  expect(pythonVersionOk('requires-python = ">=3.12"')).toBe(true)
  expect(pythonVersionOk("requires-python = '>=3.13,<4'")).toBe(true)
  expect(pythonVersionOk('requires-python = ">=3.10"')).toBe(false)
  expect(pythonVersionOk('[project]\nname = "x"')).toBe(false)
  expect(envrcOk('export VIRTUAL_ENV="$PWD/.venv"\nPATH_add "$VIRTUAL_ENV/bin"\n')).toBe(true)
  expect(envrcOk('source .venv/bin/activate\n')).toBe(false)
})

test('the pane only opens by itself when there is work', () => {
  const clean = {
    name: 'p', cwd: '/p', isRepo: true, branch: 'main', dirty: 0, ahead: 0, behind: 0,
    checks: [{ label: 'README.md', ok: true }],
  }
  expect(needsWork(clean)).toBe(false)
  expect(needsWork({ ...clean, dirty: 1 })).toBe(true)
  expect(needsWork({ ...clean, ahead: 1 })).toBe(true)
  expect(needsWork({ ...clean, behind: 1 })).toBe(true)
  expect(needsWork({ ...clean, checks: [{ label: '.venv', ok: false }] })).toBe(true)
})

const PANE = {
  plugin: 'project-status',
  component: 'Pane',
  requestId: 'project-status',
  props: {
    title: 'Project',
    isFocused: false,
    bodyColumns: 40,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 20 },
    view: {},
  },
} as const

const FILES: Record<string, string> = {
  '/p/bookcli/README.md': '# bookcli',
  '/p/bookcli/pyproject.toml': '[project]\nrequires-python = ">=3.12"\n',
  '/p/bookcli/uv.lock': '',
  '/p/bookcli/.venv': '',
}

test('the pane shows the project and what is left to fix', async ($, on) => {
  on('session.cwd', () => ({ value: '/p/bookcli' }))
  on('process.run', (_, e) => ({
    value: {
      exitCode: 0,
      stdout: e.argv.includes('status') ? '## main...origin/main\n M a.py\n' : '',
      stderr: '', isStdoutTruncated: false, isStderrTruncated: false,
    },
  }))
  on('fs.stat', (_, e) => {
    if (!(e.path in FILES)) throw new Error('ENOENT')
    return { value: { kind: 'file', size: 0, mtimeMs: 0, isLink: false } }
  })
  on('fs.read', (_, e) => {
    const text = FILES[e.path]
    if (text === undefined) throw new Error('ENOENT')
    return { value: text }
  })
  on('fs.list', () => ({ value: [] }))
  on('tool.call', () => ({ result: {} }))

  await $.tool.call({ tool: 'Bash', command: 'ls' })

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect((await ui.find({ type: 'Text', text: /^bookcli$/ }))?.text).toBe('bookcli')
    expect((await ui.find({ type: 'Text', text: /changed/ }))?.text).toBe('⎇ main  1 changed')
    expect((await ui.find({ type: 'Text', text: /to fix/ }))?.text).toBe('1 to fix')
    await ui.unmount()
  }
})
