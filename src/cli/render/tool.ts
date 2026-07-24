import { c, sym } from './colors'
import { printStderrLine } from '../util/out'

// Summarize a tool's input to one line so the terminal isn't flooded with JSON.
// Pulls the most relevant field (path/command/query/pattern/glob) if present.
export function summarizeInput(input: unknown): string {
  if (input === null || input === undefined) return ''
  if (typeof input === 'string') return clip(input, 80)
  if (typeof input === 'object') {
    const obj = input as Record<string, unknown>
    const priority = ['path', 'file', 'command', 'query', 'pattern', 'glob', 'src', 'dst', 'text']
    for (const key of priority) {
      const v = obj[key]
      if (typeof v === 'string' && v.length > 0) return clip(v, 80)
    }
    try {
      return clip(JSON.stringify(obj), 80)
    } catch {
      return ''
    }
  }
  return ''
}

export function renderToolStart(tool: string, input: unknown, agentName?: string): void {
  const prefix = agentName ? `${c.accent(`[${agentName}]`)} ` : ''
  const summary = summarizeInput(input)
  printStderrLine(c.dim(`  ${prefix}${sym.bullet} ${c.tool(tool)}${summary ? ' ' + c.dim(summary) : ''}`))
}

export function renderToolEnd(tool: string, output: string, durationMs?: number, agentName?: string): void {
  const prefix = agentName ? `${c.accent(`[${agentName}]`)} ` : ''
  const time = durationMs ? ` ${c.dim(`(${(durationMs / 1000).toFixed(1)}s)`)}` : ''
  printStderrLine(c.dim(`  ${prefix}${sym.result} ${clip(output.replace(/\n/g, ' '), 200)}${time}`))
}

function clip(s: string, max: number): string {
  const collapsed = s.replace(/\s+/g, ' ').trim()
  return collapsed.length > max ? `${collapsed.slice(0, max)}…` : collapsed
}
