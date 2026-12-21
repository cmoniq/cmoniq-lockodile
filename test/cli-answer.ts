/**
 * The answer of a run of the command line of lockodile: the exit code and the streams it wrote.
 *
 * The answer is the observable contract of the command line: a test reads the exit code and the
 * two streams, never the internals of the command.
 */
import { runCli, type ResolverOptions } from "../src/index.js"

export interface CliAnswer {
  /** The exit code that the command left with. */
  readonly code: number
  /** Everything that the command wrote to `stdout`. */
  readonly out: string
  /** Everything that the command wrote to `stderr`. */
  readonly err: string
}

/** The answer of a run of the command line of lockodile. */
export function runCliAnswer(argv: readonly string[], resolverOptions: ResolverOptions): CliAnswer {
  let out = ""
  let err = ""
  const code = runCli(argv, {
    stdout: (s) => { out += s },
    stderr: (s) => { err += s },
    resolverOptions,
  })
  return { code, out, err }
}
