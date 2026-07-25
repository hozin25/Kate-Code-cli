import type { TodoItem } from '../../core/shared/types'
import { c, sym } from './colors'
import { writeStderr } from '../util/out'

// Overwriting checklist redraw: on a TTY, move the cursor up and clear the
// previous frame before printing the new one. On non-TTY (piped), just append
// so ANSI escapes don't leak into files.
let lastFrameLines = 0
const isTty = process.stderr.isTTY === true

export function renderTodos(todos: TodoItem[]): void {
  if (todos.length === 0) return

  if (isTty && lastFrameLines > 0) {
    // Move up N lines and clear each.
    for (let i = 0; i < lastFrameLines; i++) {
      writeStderr('\x1b[1A\x1b[2K')
    }
  }

  const lines = todos.map(t => {
    const mark =
      t.status === 'completed' ? c.ok(sym.todoDone) : t.status === 'in_progress' ? c.warn(sym.todoActive) : sym.todoPending
    const text = t.status === 'in_progress' ? c.bold(t.content) : t.status === 'completed' ? c.dim(t.content) : t.content
    return `  ${mark} ${text}`
  })
  writeStderr(`${lines.join('\n')}\n`)
  lastFrameLines = isTty ? lines.length : 0
}

export function resetTodoFrame(): void {
  lastFrameLines = 0
}
