/**
 * Fake SOPS CLI subprocess runner for lockodile unit tests.
 *
 * Replaces `execFileSync` so every branch of SOPS resolution and `lockodile doctor` can be
 * tested deterministically without requiring a real SOPS binary or age key on disk.
 */
import type { CommandRunner } from "../src/index.js"

export interface FakeSopsConfig {
  readonly binaries?: readonly string[]
  readonly versionOutput?: string
  readonly versionError?: { readonly code?: string; readonly stderr?: string; readonly message?: string }
  readonly outputs?: Readonly<Record<string, string>>
  readonly error?: { readonly stderr?: string; readonly stdout?: string; readonly message?: string }
}

export interface FakeSopsRunner {
  readonly calls: Array<{ readonly binary: string; readonly args: readonly string[] }>
  readonly run: CommandRunner
}

export function makeFakeSopsRunner(config: FakeSopsConfig = {}): FakeSopsRunner {
  const binaries = new Set(config.binaries ?? ["sops"])
  const calls: Array<{ readonly binary: string; readonly args: readonly string[] }> = []
  const run: CommandRunner = (binary, args) => {
    calls.push({ binary, args })
    if (!binaries.has(binary)) {
      throw Object.assign(new Error(`spawn ${binary} ENOENT`), { code: "ENOENT", stderr: "" })
    }
    if (args[0] === "--version") {
      if (config.versionError) {
        throw Object.assign(new Error(config.versionError.message ?? "sops --version failed"), {
          ...(config.versionError.code === undefined ? {} : { code: config.versionError.code }),
          stderr: config.versionError.stderr ?? "",
        })
      }
      return config.versionOutput ?? "sops 3.13.3"
    }
    if (config.error) {
      throw Object.assign(new Error(config.error.message ?? "sops failed"), {
        stderr: config.error.stderr ?? "",
        stdout: config.error.stdout ?? "",
      })
    }
    const key = args.join(" ")
    if (config.outputs && key in config.outputs) return config.outputs[key]!
    return "decrypted-value\n"
  }
  return { calls, run }
}
