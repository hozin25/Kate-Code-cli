import { c, sym } from './colors'
import { printStderrLine } from '../util/out'

export interface SelectOption {
  label: string
  // Shown dim after the label; optional one-line description.
  hint?: string
}

// Renders a numbered menu on stderr, then awaits one line of input from the
// caller-supplied `read` callback. Accepts the 1-based number OR the label
// (case-insensitive). Empty input or anything outside the list cancels and
// resolves to null.
//
// `read` is provided by the REPL (not a fresh readline interface) so the
// menu's answer line is consumed by the menu itself and never leaks back
// into the main input stream as a follow-up command.
export async function selectOption(
  title: string,
  options: SelectOption[],
  read: () => Promise<string>,
  currentLabel?: string
): Promise<number | null> {
  printStderrLine(`\n${c.warn(`${sym.warn} ${title}`)}`)
  if (currentLabel !== undefined) {
    printStderrLine(c.dim(`当前: ${currentLabel}`))
  }
  options.forEach((o, i) => {
    const num = c.tool(`[${i + 1}]`)
    const hint = o.hint ? `  ${c.dim(o.hint)}` : ''
    printStderrLine(`  ${num} ${o.label}${hint}`)
  })

  const answer = (await read()).trim()
  if (answer === '') return null
  const asNum = Number(answer)
  if (Number.isInteger(asNum) && asNum >= 1 && asNum <= options.length) {
    return asNum - 1
  }
  const lower = answer.toLowerCase()
  const idx = options.findIndex(o => o.label.toLowerCase() === lower)
  return idx >= 0 ? idx : null
}