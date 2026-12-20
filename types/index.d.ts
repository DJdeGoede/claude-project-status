export type Check = { label: string; ok: boolean; hint?: string }

export type Report = {
  name: string
  cwd: string
  isRepo: boolean
  branch: string | null
  dirty: number
  ahead: number
  behind: number
  checks: Check[]
}

declare module 'claude-code' {
  interface PluginState {
    'project-status': { report: Shaped<Report | null>; override: boolean | null }
  }
}
