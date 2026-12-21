/**
 * The fake 1Password CLI of the tests of lockodile.
 *
 * The fake answers the calls that lockodile makes - the version, the account and the read of a
 * secret - and fails the way the real CLI fails, so that the refusals of lockodile are exercised
 * without a 1Password account and without a secret value in the repository.
 */
import type { OpRunner } from "../src/index.js"

export interface FakeOpHandlers {
  /** The binaries that the fake holds. Every other binary is not installed. */
  readonly binaries: readonly string[]
  /** The value that every reference resolves to. */
  readonly secrets?: Readonly<Record<string, string>>
  /** The answer of `op account get`. */
  readonly accountJson?: string
  /** The failure of every call of the CLI. */
  readonly authError?: string
  /** The failure of a read: the error output of the CLI, and the value it wrote before it failed. */
  readonly readFailure?: { readonly stderr: string; readonly stdout?: string }
}

export interface FakeOp {
  readonly run: OpRunner
  readonly calls: Array<{ binary: string; args: readonly string[] }>
}

export function makeFakeOpRunner(handlers: FakeOpHandlers): FakeOp {
  const calls: Array<{ binary: string; args: readonly string[] }> = []
  const run: OpRunner = (binary, args) => {
    calls.push({ binary, args })
    if (!handlers.binaries.includes(binary)) {
      throw new Error(`ENOENT ${binary}`)
    }
    if (args[0] === "--version") return "2.30.0\n"
    if (args[0] === "account" && args[1] === "get") {
      if (handlers.authError) throw Object.assign(new Error("auth"), { stderr: handlers.authError })
      return handlers.accountJson ?? JSON.stringify({ email: "dev@localhost" })
    }
    if (args[0] === "read") {
      if (handlers.authError) throw Object.assign(new Error("auth"), { stderr: handlers.authError })
      if (handlers.readFailure) {
        throw Object.assign(new Error("read"), {
          stderr: handlers.readFailure.stderr,
          stdout: handlers.readFailure.stdout,
        })
      }
      const val = handlers.secrets?.[args[1]]
      if (val === undefined) throw Object.assign(new Error("missing"), { stderr: "item not found" })
      return `${val}\n`
    }
    throw new Error(`unexpected op call: ${args.join(" ")}`)
  }
  return { run, calls }
}
