import picocolors from 'picocolors'

// picocolors auto-disables color when not a TTY, when NO_COLOR is set, or in
// CI. We wrap it behind `c` so the rest of the CLI never touches the lib
// directly, and so we can swap symbols for ASCII on terminals with poor
// Unicode support.

export const poorUnicode =
  process.platform === 'win32' && !process.env['WT_SESSION'] && !process.env['TERM_PROGRAM']

// Symbols used in the event renderer. Falls back to ASCII on legacy Windows
// consoles that can't render box-drawing / emoji reliably.
export const sym = {
  bullet: poorUnicode ? '*' : '⏺',
  result: poorUnicode ? '\\' : '⎿',
  cornerStart: poorUnicode ? '+-' : '┌─',
  cornerEnd: poorUnicode ? '+-' : '└─',
  todoPending: poorUnicode ? '[ ]' : '☐',
  todoActive: poorUnicode ? '[>]' : '▶',
  todoDone: poorUnicode ? '[x]' : '☑',
  retry: poorUnicode ? '#' : '↻',
  stop: poorUnicode ? '=' : '⏹',
  warn: poorUnicode ? '!' : '⚠',
  ok: poorUnicode ? '+' : '✓',
  err: poorUnicode ? 'x' : '✖'
}

export const c = {
  tool: (s: string) => picocolors.cyan(s),
  dim: (s: string) => picocolors.dim(s),
  accent: (s: string) => picocolors.magenta(s),
  err: (s: string) => picocolors.red(s),
  warn: (s: string) => picocolors.yellow(s),
  ok: (s: string) => picocolors.green(s),
  bold: (s: string) => picocolors.bold(s)
}

export const isColorSupported = picocolors.isColorSupported
