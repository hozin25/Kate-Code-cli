// The core agent layer emits diagnostic console.log/error lines prefixed with
// [agent] or [mcp] (e.g. "[agent] step 1: HumanMessage..."). In the desktop app
// those land in the Electron main-process console where the user never sees
// them; in the CLI they'd be noise on the user's terminal. We keep the core
// layer untouched and install a filter here instead. /verbose toggles them on.

let verbose = false

const origLog = console.log
const origErr = console.error

function isAgentNoise(args: unknown[]): boolean {
  const first = args[0]
  return typeof first === 'string' && (first.startsWith('[agent]') || first.startsWith('[mcp]'))
}

export function installLogFilter(): void {
  console.log = (...args: unknown[]): void => {
    if (!verbose && isAgentNoise(args)) return
    origLog(...args)
  }
  console.error = (...args: unknown[]): void => {
    if (!verbose && isAgentNoise(args)) return
    origErr(...args)
  }
}

export function setVerbose(v: boolean): void {
  verbose = v
}
