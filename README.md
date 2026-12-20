# project-status

A Claude Code mod that floats a small card above the prompt with the current project's git state and the project conventions it still misses, so you can see at a glance what a project needs.

```
╭──────────────────────────────────────────────────────╮
│ bookcli                                              │
│ ⎇ main  1 changed  ↑1                                │
│ ✗ .envrc (direnv)  use export VIRTUAL_ENV + PATH_add │
╰──────────────────────────────────────────────────────╯
```

## What it checks

- Every project: a `README.md` and a git repository
- When a `.env` exists: an `.env.example` beside it, and `.env` ignored by git (the mod only checks that files exist; it never reads `.env`)
- Python projects (a `pyproject.toml` or `.py` files at the top): `pyproject.toml`, `requires-python` of 3.12 or newer, `uv.lock`, `.venv`, and an `.envrc` that uses `export VIRTUAL_ENV` with `PATH_add` rather than `source .venv/bin/activate`

The branch line shows uncommitted changes and commits ahead (↑) or behind (↓) the upstream, in red on `main` or `master`. Each failing check shows a hint for fixing it.

The checks follow one person's conventions (uv, direnv, Python 3.12+). Change `buildReport` in `hooks/register.tsx` to fit your own.

## Using it

The card shows by itself, bottom right above the prompt, while a project under `~/projects/` needs work (a failing check, uncommitted changes, or commits ahead of or behind the upstream), and disappears once it doesn't. It lists only the failing checks, so it is as tall as what needs fixing. `/project-status` shows or hides it for the rest of the session. The card is drawn in the terminal's fullscreen layout only, and hides while Claude Code asks you something. It refreshes after each Bash, Edit or Write call, at the end of each turn, and every 15 seconds.

## Install

At the prompt of a Claude Code terminal session:

```
/plugin install project-status --marketplace DJdeGoede/claude-project-status
```

Answer `y` to add the marketplace, then pick a scope (user scope loads it in every session).

From a shell:

```
claude plugin install project-status --marketplace DJdeGoede/claude-project-status
```

In the desktop app: click + next to the prompt box, then Plugins, Add marketplace with `DJdeGoede/claude-project-status`, then Add plugin.
