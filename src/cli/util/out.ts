// Thin wrappers around stdout/stderr so the rest of the CLI can stay readable.
// `write` appends without a newline; `printLine` adds one. All CLI user-facing
// text goes through here so it's easy to redirect or silence for tests.
export function writeStdout(s: string): void {
  process.stdout.write(s)
}

export function writeStderr(s: string): void {
  process.stderr.write(s)
}

export function printStderrLine(s: string): void {
  process.stderr.write(s.endsWith('\n') ? s : `${s}\n`)
}
