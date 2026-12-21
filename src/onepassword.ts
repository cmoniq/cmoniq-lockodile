/**
 * 1Password CLI (`op` / `op.exe`) integration for lockodile.
 *
 * Uses `execFileSync` directly (never a shell) so secret references cannot trigger shell
 * expansion. On WSL, prefers `op.exe` when present so Windows Hello biometric prompts work
 * without socket bridges; headless servers with `OP_SERVICE_ACCOUNT_TOKEN` work through the
 * exact same `op read` path.
 */
import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { LockodileError } from "./errors.js"
import {
  invalidOpReferenceRefusal,
  opAuthRequiredRefusal,
  opReadFailedRefusal,
  opUnavailableRefusal,
} from "./resolver-refusals.js"

/** Pluggable subprocess runner for deterministic unit tests. */
export type OpRunner = (
  binary: string,
  args: readonly string[],
  env: NodeJS.ProcessEnv,
) => string

export interface OnePasswordOptions {
  /** Override the `op` binary path or name (also reads `LOCKODILE_OP_BIN`). */
  readonly opBin?: string
  /** Environment variables passed to the `op` process. */
  readonly env?: NodeJS.ProcessEnv
  /** Override WSL detection (useful in unit tests). */
  readonly wsl?: boolean
  /** Override subprocess execution (useful in unit tests). */
  readonly run?: OpRunner
}

export interface OnePasswordStatus {
  readonly available: boolean
  readonly binary: string | null
  readonly wsl: boolean
  readonly authMode: "service-account" | "desktop-or-cli" | "unauthenticated" | "unavailable"
  readonly account?: string
  readonly error?: string
}

const OP_REF_PATTERN = /^op:\/\/[^/\s]+\/[^/\s]+\/.+$/

function defaultRun(binary: string, args: readonly string[], env: NodeJS.ProcessEnv): string {
  return execFileSync(binary, [...args], {
    encoding: "utf8",
    env,
    stdio: ["ignore", "pipe", "pipe"],
  })
}

/** Detect whether this process is running inside Windows Subsystem for Linux. */
export function isWsl(env: NodeJS.ProcessEnv = process.env, procVersion?: string): boolean {
  if (env.WSL_DISTRO_NAME || env.WSL_INTEROP) return true
  if (procVersion !== undefined) return procVersion.toLowerCase().includes("microsoft")
  if (process.platform !== "linux") return false
  try {
    return readFileSync("/proc/version", "utf8").toLowerCase().includes("microsoft")
  } catch {
    return false
  }
}

function canExecute(binary: string, run: OpRunner, env: NodeJS.ProcessEnv): boolean {
  try {
    run(binary, ["--version"], env)
    return true
  } catch {
    return false
  }
}

/**
 * Find the best available 1Password CLI binary.
 *
 * Explicit override wins; on WSL, `op.exe` is preferred before native `op` so biometric
 * authentication reaches the Windows 1Password Desktop app.
 */
export function resolveOpBinary(options: OnePasswordOptions = {}): string | null {
  const env = options.env ?? process.env
  const run = options.run ?? defaultRun
  const explicit = options.opBin?.trim() || env.LOCKODILE_OP_BIN?.trim()
  if (explicit) return canExecute(explicit, run, env) ? explicit : null

  const wsl = options.wsl ?? isWsl(env)
  const candidates = wsl ? ["op.exe", "op"] : ["op"]
  for (const candidate of candidates) {
    if (canExecute(candidate, run, env)) return candidate
  }
  return null
}

/** Check whether 1Password CLI is installed and ready to answer `op read`. */
export function check1Password(options: OnePasswordOptions = {}): OnePasswordStatus {
  const env = options.env ?? process.env
  const run = options.run ?? defaultRun
  const wsl = options.wsl ?? isWsl(env)
  const binary = resolveOpBinary({ ...options, env, run, wsl })

  if (!binary) {
    return {
      available: false,
      binary: null,
      wsl,
      authMode: "unavailable",
      error: wsl
        ? "The 1Password CLI (op.exe or op) is not installed. Install it, then: lockodile doctor --json"
        : "The 1Password CLI (op) is not installed on PATH. Install it, then: lockodile doctor --json",
    }
  }

  if (env.OP_SERVICE_ACCOUNT_TOKEN?.trim()) {
    return {
      available: true,
      binary,
      wsl,
      authMode: "service-account",
    }
  }

  try {
    const raw = run(binary, ["account", "get", "--format", "json"], env)
    let account: string | undefined
    try {
      const parsed = JSON.parse(raw) as { email?: string; domain?: string; name?: string }
      account = parsed.email || parsed.domain || parsed.name
    } catch {
      // Non-JSON output still indicates an authenticated session.
    }
    return {
      available: true,
      binary,
      wsl,
      authMode: "desktop-or-cli",
      ...(account ? { account } : {}),
    }
  } catch (err) {
    const detail = extractErrorMessage(err)
    return {
      available: true,
      binary,
      wsl,
      authMode: "unauthenticated",
      error: `The 1Password CLI (${binary}) is not signed in. Unlock 1Password Desktop App or run: ${binary} signin. (${detail})`,
    }
  }
}

/** Read a single `op://Vault/Item/field` reference via the 1Password CLI. */
export function read1PasswordRef(ref: string, options: OnePasswordOptions = {}): string {
  if (!OP_REF_PATTERN.test(ref)) {
    throw new LockodileError("INVALID_REFERENCE", invalidOpReferenceRefusal(ref))
  }

  const env = options.env ?? process.env
  const run = options.run ?? defaultRun
  const binary = resolveOpBinary({ ...options, env, run })
  if (!binary) {
    throw new LockodileError(
      "OP_UNAVAILABLE",
      opUnavailableRefusal(ref, (options.wsl ?? isWsl(env)) ? "op.exe or op" : "op"),
    )
  }

  try {
    return run(binary, ["read", ref], env).replace(/\r?\n$/, "")
  } catch (err) {
    const detail = extractErrorMessage(err)
    const lower = detail.toLowerCase()
    if (lower.includes("not signed in") || lower.includes("sign in") || lower.includes("account is not")) {
      throw new LockodileError("OP_AUTH_REQUIRED", opAuthRequiredRefusal(ref, binary))
    }
    throw new LockodileError(
      "OP_READ_FAILED",
      opReadFailedRefusal(ref, binary, vaultOf(ref), detail),
    )
  }
}

/** The vault of an `op://Vault/Item/field` reference. */
function vaultOf(ref: string): string {
  return ref.slice("op://".length).split("/")[0] ?? ""
}

/**
 * The reason of a failed call of the 1Password CLI.
 *
 * Only the error output of that CLI is read. Its normal output holds the value of a secret, and
 * it is never part of a refusal (SRQ-LKD-002).
 */
function extractErrorMessage(err: unknown): string {
  if (err && typeof err === "object") {
    const stderr = (err as { stderr?: unknown }).stderr
    if (typeof stderr === "string" && stderr.trim()) return stderr.trim()
    if (Buffer.isBuffer(stderr) && stderr.toString("utf8").trim()) return stderr.toString("utf8").trim()
    if (err instanceof Error && err.message) return err.message
  }
  return String(err)
}
