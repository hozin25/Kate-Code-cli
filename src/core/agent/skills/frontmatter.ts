// Minimal frontmatter parser for .kate/{skills,commands,agents}/*.md files.
// Intentionally a YAML *subset*: only the scalar fields we use (name,
// description, systemPrompt, modelId) plus allowedTools (string list). Unknown
// keys and unsupported YAML (nested objects, multi-line scalars) are ignored
// rather than rejected — these are user-authored config files, so we favor
// tolerant parsing over strict validation. No external dependency.

export interface FrontmatterData {
  name?: string
  description?: string
  systemPrompt?: string
  allowedTools?: string[]
  modelId?: string
}

export interface ParsedFrontmatter {
  data: FrontmatterData
  body: string
}

export interface ParseResult {
  ok: boolean
  parsed: ParsedFrontmatter | null
  error?: string
}

const FENCE = /^---\s*$/

// Files without a leading `---` fence (or an unclosed one) parse as
// { data: {}, body: raw } — this is the common case for existing JSON-registered
// skills whose .md is a plain markdown body with no metadata block.
export function parseFrontmatter(raw: string): ParseResult {
  if (typeof raw !== 'string') {
    return { ok: false, parsed: null, error: 'non-string input' }
  }
  const text = raw.replace(/^﻿/, '')
  const lines = text.split(/\r?\n/)

  // Skip leading blank lines before the opening fence.
  let i = 0
  while (i < lines.length && lines[i]!.trim() === '') i++
  if (i >= lines.length || !FENCE.test(lines[i]!)) {
    return { ok: true, parsed: { data: {}, body: text.trim() } }
  }

  // Find the closing fence.
  let end = -1
  for (let j = i + 1; j < lines.length; j++) {
    if (FENCE.test(lines[j]!)) {
      end = j
      break
    }
  }
  if (end === -1) {
    // Unclosed fence — treat the whole file as body rather than guessing.
    return { ok: true, parsed: { data: {}, body: text.trim() } }
  }

  const fmLines = lines.slice(i + 1, end)
  const body = lines.slice(end + 1).join('\n').trim()
  return { ok: true, parsed: { data: parseYamlSubset(fmLines), body } }
}

function parseYamlSubset(fmLines: string[]): FrontmatterData {
  const data: FrontmatterData = {}
  let i = 0
  while (i < fmLines.length) {
    const line = fmLines[i]!
    if (line.trim() === '' || line.trim().startsWith('#')) {
      i++
      continue
    }
    const m = line.match(/^([A-Za-z_][\w-]*)\s*:\s*(.*)$/)
    if (!m) {
      i++
      continue
    }
    const key = m[1]!
    const rest = m[2]!.trim()

    if (rest === '') {
      // Could be a multi-line list (- item) or an empty value.
      const items: string[] = []
      let j = i + 1
      while (j < fmLines.length && /^\s*-\s+/.test(fmLines[j]!)) {
        items.push(stripQuotes(fmLines[j]!.replace(/^\s*-\s+/, '').trim()))
        j++
      }
      if (items.length > 0) {
        assign(data, key, items)
        i = j
      } else {
        assign(data, key, '')
        i++
      }
      continue
    }

    // Inline array: [a, b, c]
    if (rest.startsWith('[') && rest.endsWith(']')) {
      const inner = rest.slice(1, -1)
      const items = inner
        .split(',')
        .map(s => stripQuotes(s.trim()))
        .filter(s => s.length > 0)
      assign(data, key, items)
      i++
      continue
    }

    assign(data, key, stripQuotes(rest))
    i++
  }
  return data
}

function stripQuotes(s: string): string {
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    return s.slice(1, -1)
  }
  return s
}

function assign(data: FrontmatterData, key: string, value: string | string[]): void {
  switch (key) {
    case 'name':
      if (typeof value === 'string') data.name = value
      break
    case 'description':
      if (typeof value === 'string') data.description = value
      break
    case 'systemPrompt':
      if (typeof value === 'string') data.systemPrompt = value
      break
    case 'modelId':
      if (typeof value === 'string') data.modelId = value
      break
    case 'allowedTools':
      if (Array.isArray(value)) data.allowedTools = value.filter(x => typeof x === 'string')
      break
    default:
      // Unknown keys are ignored — forward-compatible.
      break
  }
}
