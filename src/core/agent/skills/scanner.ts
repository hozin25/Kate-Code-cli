// Scans a .kate directory for file-backed skills / commands / agents and
// converts them into the in-memory config shapes the layered stores consume.
// Called on every list()/dispatch — directory IO is cheap for the small file
// counts typical here, and "drop a file in, it shows up immediately" is the
// core UX we want (mirrors Claude Code's .claude/). No caching: every read sees
// fresh files, so editing a .md mid-session takes effect on the next turn.

import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Dirent } from 'node:fs'
import type { AgentRole, SkillConfig } from '../../shared/types'
import { parseFrontmatter } from './frontmatter'
import { DEFAULT_ROLE_IDS } from '../roles/defaults'

export interface SkillFileEntry {
  kind: 'skill' | 'command'
  // What list_skills shows and read_skill matches. For a <name>/SKILL.md folder,
  // this is the frontmatter `name` when present, otherwise the folder name.
  name: string
  // The /name slash-trigger key — the folder name (for <name>/SKILL.md) or the
  // file stem (for flat <name>.md). The slash dispatcher accepts both this and
  // `name`, so `/studying` and `/studying-codebase-for-interviews` both work when
  // a folder is named `studying` but its frontmatter name is the long form.
  triggerKey: string
  description: string
  filePath: string
}

export interface AgentFileEntry {
  name: string
  description: string
  filePath: string
  systemPrompt?: string
  allowedTools?: string[]
  modelId?: string
  body: string
}

export interface ScanResult {
  skills: SkillFileEntry[]
  commands: SkillFileEntry[]
  agents: AgentFileEntry[]
}

const EMPTY_SCAN: ScanResult = { skills: [], commands: [], agents: [] }

// Claude Code convention for the entry file inside a skill folder. Matched
// case-insensitively so SKILL.md / skill.md / Skill.md all resolve.
const SKILL_ENTRY_FILE = 'skill.md'

// Reads frontmatter name + description from a markdown file. `fallbackName` is
// used when the file has no frontmatter or an empty name field.
async function readNameAndDescription(
  filePath: string,
  fallbackName: string
): Promise<{ name: string; description: string }> {
  try {
    const raw = await readFile(filePath, 'utf8')
    const { parsed } = parseFrontmatter(raw)
    const fmName = parsed?.data.name?.trim()
    return {
      name: fmName && fmName.length > 0 ? fmName : fallbackName,
      description: parsed?.data.description ?? ''
    }
  } catch {
    return { name: fallbackName, description: '' }
  }
}

// Locates the entry markdown file inside a skill/command subfolder. Returns its
// absolute path, or null if the folder has no SKILL.md (case-insensitive).
async function findSkillEntryFile(subDir: string): Promise<string | null> {
  let files: string[]
  try {
    files = await readdir(subDir)
  } catch {
    return null
  }
  const found = files.find(f => f.toLowerCase() === SKILL_ENTRY_FILE)
  return found ? join(subDir, found) : null
}

// Scans a skills/ or commands/ directory. Accepts two layouts:
//   - flat:        <dir>/<name>.md
//   - folder form: <dir>/<name>/SKILL.md   (Claude Code skill convention; the
//                                            folder may also hold reference files
//                                            the agent reads via read_file)
async function scanSkillOrCommandDir(dir: string, kind: 'skill' | 'command'): Promise<SkillFileEntry[]> {
  let entries: Dirent[]
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch {
    return []
  }
  const result: SkillFileEntry[] = []
  for (const ent of entries) {
    if (ent.isDirectory()) {
      const entryPath = await findSkillEntryFile(join(dir, ent.name))
      if (!entryPath) continue
      const triggerKey = ent.name.toLowerCase()
      const { name, description } = await readNameAndDescription(entryPath, triggerKey)
      result.push({ kind, name, triggerKey, description, filePath: entryPath })
    } else if (ent.isFile() && ent.name.toLowerCase().endsWith('.md')) {
      const triggerKey = ent.name.toLowerCase().replace(/\.md$/, '')
      const filePath = join(dir, ent.name)
      const { name, description } = await readNameAndDescription(filePath, triggerKey)
      result.push({ kind, name, triggerKey, description, filePath })
    }
  }
  return result
}

async function scanAgentsDir(dir: string): Promise<AgentFileEntry[]> {
  let files: string[]
  try {
    files = await readdir(dir)
  } catch {
    return []
  }
  const entries: AgentFileEntry[] = []
  for (const f of files) {
    if (!f.toLowerCase().endsWith('.md')) continue
    const filePath = join(dir, f)
    const fallbackName = f.toLowerCase().replace(/\.md$/, '')
    let raw = ''
    try {
      raw = await readFile(filePath, 'utf8')
    } catch {
      continue
    }
    const { parsed } = parseFrontmatter(raw)
    const data = parsed?.data ?? {}
    const body = parsed?.body ?? raw
    entries.push({
      name: data.name ?? fallbackName,
      description: data.description ?? '',
      filePath,
      systemPrompt: data.systemPrompt,
      allowedTools: data.allowedTools,
      modelId: data.modelId,
      body
    })
  }
  return entries
}

// Scans <dir>/skills, <dir>/commands, <dir>/agents. Returns empty buckets if
// <dir> or any subdirectory is missing — never throws.
export async function scanKateDir(dir: string | undefined | null): Promise<ScanResult> {
  if (!dir) return EMPTY_SCAN
  const [skills, commands, agents] = await Promise.all([
    scanSkillOrCommandDir(join(dir, 'skills'), 'skill'),
    scanSkillOrCommandDir(join(dir, 'commands'), 'command'),
    scanAgentsDir(join(dir, 'agents'))
  ])
  return { skills, commands, agents }
}

// Resolve a `/name` invocation to a file-backed skill or command. Searches each
// directory in order; within a directory, commands take precedence over skills
// (a same-named command owns the slash trigger, the skill stays readable by the
// agent via read_skill). A entry matches if either its `name` (frontmatter name)
// or its `triggerKey` (folder/file name) equals the requested key. Accepts dirs
// explicitly so this module has no core→cli dependency on SessionContext.
export async function resolveFileCommand(
  name: string,
  dirs: string[]
): Promise<SkillFileEntry | null> {
  for (const dir of dirs) {
    const scanned = await scanKateDir(dir)
    const matchKey = (e: SkillFileEntry) => e.name === name || e.triggerKey === name
    const found = scanned.commands.find(matchKey) ?? scanned.skills.find(matchKey)
    if (found) return found
  }
  return null
}

// Substitutes $ARGUMENTS (all args joined) and $1/$2/... (positional, 1-indexed)
// into a markdown body. If the body has no placeholder at all, args are appended
// to the end so placeholder-free commands still receive their input.
export function applyArguments(md: string, args: string[]): string {
  const joined = args.join(' ')
  const hasPlaceholder = /\$ARGUMENTS\b|\$\d+\b/.test(md)
  const replaced = md
    .replace(/\$ARGUMENTS\b/g, joined)
    .replace(/\$(\d+)\b/g, (_m, n: string) => {
      const i = Number(n) - 1
      return i >= 0 && i < args.length ? (args[i] ?? '') : ''
    })
  if (!hasPlaceholder && joined.length > 0) {
    return `${md}\n\n${joined}`
  }
  return replaced
}

// Default tool set for a file-backed agent that doesn't specify allowedTools —
// mirrors the built-in `coder` role's capabilities.
const DEFAULT_AGENT_ALLOWED_TOOLS: string[] = [
  'read_file',
  'write_file',
  'edit_file',
  'create_directory',
  'move_file',
  'list_directory',
  'glob',
  'grep',
  'run_shell_command',
  'todo_write'
]

// Converts a scanned agent file into a delegatable AgentRole. Returns null if
// the file's name collides with a built-in role id — built-ins are managed via
// `kate roles` overrides, so a file cannot override them by name.
export function fileAgentToRole(a: AgentFileEntry): AgentRole | null {
  if (DEFAULT_ROLE_IDS.has(a.name)) return null
  return {
    id: a.name,
    name: a.name,
    description: a.description,
    systemPrompt: a.systemPrompt && a.systemPrompt.trim().length > 0 ? a.systemPrompt : a.body,
    allowedTools: a.allowedTools && a.allowedTools.length > 0 ? a.allowedTools : DEFAULT_AGENT_ALLOWED_TOOLS,
    modelId: a.modelId,
    builtin: false
  }
}

// File-backed skills use a stable `file:<name>` id so layered stores can tell
// them apart from JSON-registered (uuid-id) entries and refuse update/remove.
export function fileSkillToConfig(e: SkillFileEntry): SkillConfig {
  return {
    id: `file:${e.name}`,
    name: e.name,
    description: e.description,
    filePath: e.filePath,
    enabled: true
  }
}
