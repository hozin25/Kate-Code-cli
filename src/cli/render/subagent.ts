import { c, sym } from './colors'
import { printStderrLine } from '../util/out'

export function renderSubagentStart(roleName: string, task: string): void {
  printStderrLine(c.accent(`${sym.cornerStart} ${c.bold(roleName)} ▸ ${clip(task, 80)}`))
}

export function renderSubagentEnd(roleName: string, summary: string, ok: boolean): void {
  const mark = ok ? c.ok(sym.ok) : c.err(sym.err)
  printStderrLine(c.accent(`${sym.cornerEnd} ${mark} ${c.bold(roleName)}`))
  if (summary) printStderrLine(c.dim(`  ${clip(summary, 300)}`))
}

function clip(s: string, max: number): string {
  const collapsed = s.replace(/\s+/g, ' ').trim()
  return collapsed.length > max ? `${collapsed.slice(0, max)}…` : collapsed
}
