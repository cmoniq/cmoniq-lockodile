/**
 * SOPS CLI (`sops`) integration for lockodile (`sops://<path>` and `sops://<path>#<key>`).
 *
 * Uses `execFileSync` directly (never a shell) so secret references cannot trigger shell
 * expansion. Only stderr is read when `sops` fails, so decrypted stdout is never leaked.
 */
import { execFileSync } from "node:child_process"
import { existsSync } from "node:fs"
import { homedir } from "node:os"
import { isAbsolute, join, resolve } from "node:path"
import { LockodileError } from "./errors.js"
import { fileMissingRefusal, invalidSchemeRefusal } from "./resolver-refusals.js"
import {
  invalidSopsReferenceRefusal,
  sopsKeyMissingRefusal,
  sopsReadFailedRefusal,
  sopsUnavailableRefusal,
} from "./sops-refusals.js"
import { extractStderr } from "./sops-stderr.js"

/** Subprocess runner invoked without a shell (injectable in unit tests). */
export type CommandRunner = (binary: string, args: readonly string[], env: NodeJS.ProcessEnv) => string

export interface SopsOptions {
  /** Override the `sops` binary path or name (also reads `LOCKODILE_SOPS_BIN`). */
  readonly sopsBin?: string
  /** Base directory for relative `sops://` file paths (defaults to `process.cwd()`). */
  readonly baseDir?: string
  /** Environment variables passed to the `sops` process. */
  readonly env?: NodeJS.ProcessEnv
  /** Override subprocess execution (useful in unit tests). */
  readonly run?: CommandRunner
}

export interface SopsStatus {
  /** Whether the SOPS CLI binary answered `--version`. */
  readonly available: boolean
  /** Resolved binary path or name, or `null` when unavailable. */
  readonly binary: string | null
  /** Parsed SOPS version string when available. */
  readonly version?: string
  /** Typed refusal code when unavailable (`SOPS_UNAVAILABLE` for ENOENT, `SOPS_READ_FAILED` otherwise). */
  readonly code?: "SOPS_UNAVAILABLE" | "SOPS_READ_FAILED"
  /** Human-readable diagnostic when SOPS is unavailable. */
  readonly error?: string
}

export interface ParsedSopsRef {
  readonly rawPath: string
  readonly key?: string
}

const KEY_MISSING_PATTERNS = [
  "failed to get the data key",
  "no master key was able to decrypt",
  "failed to create reader for decrypting",
  "no age identities",
  "could not decrypt data key",
  "error loading age identities",
]

function isMissingBinaryError(err: unknown): boolean {
  if (err && typeof err === "object") {
    if ((err as { code?: unknown }).code === "ENOENT") return true
    if (err instanceof Error && /\bENOENT\b/.test(err.message)) return true
  }
  return false
}

function defaultRun(binary: string, args: readonly string[], env: NodeJS.ProcessEnv): string {
  // connection: outside — sops
  return execFileSync(binary, [...args], {
    encoding: "utf8",
    env,
    stdio: ["ignore", "pipe", "pipe"],
  })
}

function parseSopsVersion(output: string): string | undefined {
  const firstLine = output.split(/\r?\n/, 1)[0]?.trim() ?? ""
  if (!firstLine) return undefined
  const semver = firstLine.match(/\b(\d+\.\d+\.\d+(?:-[^\s]+)?)\b/)
  return semver ? semver[1] : firstLine
}

function sopsBinaryCandidate(options: SopsOptions, env: NodeJS.ProcessEnv): string {
  return options.sopsBin?.trim() || env.LOCKODILE_SOPS_BIN?.trim() || "sops"
}

function resolveSopsEnv(customEnv: NodeJS.ProcessEnv | undefined): NodeJS.ProcessEnv {
  if (customEnv === undefined) return process.env
  // Preserve host PATH when caller supplies a partial env without an explicit PATH key.
  if (!("PATH" in customEnv) && process.env.PATH !== undefined) {
    return { ...customEnv, PATH: process.env.PATH }
  }
  return customEnv
}

/** Check whether the SOPS CLI is installed and ready to answer `sops --decrypt`. */
export function checkSops(options: SopsOptions = {}): SopsStatus {
  const env = resolveSopsEnv(options.env)
  const run = options.run ?? defaultRun
  const candidate = sopsBinaryCandidate(options, env)
  try {
    const version = parseSopsVersion(run(candidate, ["--version"], env))
    return {
      available: true,
      binary: candidate,
      ...(version === undefined ? {} : { version }),
    }
  } catch (err) {
    if (isMissingBinaryError(err)) {
      return {
        available: false,
        binary: null,
        code: "SOPS_UNAVAILABLE",
        error: `The SOPS CLI (${candidate}) is not installed on PATH. Install sops, then: lockodile doctor --json`,
      }
    }
    const detail = extractStderr(err)
    return {
      available: false,
      binary: null,
      code: "SOPS_READ_FAILED",
      error: `The SOPS CLI (${candidate}) failed to answer --version: ${detail}`,
    }
  }
}

/**
 * Find the SOPS CLI binary: `sopsBin` option > `LOCKODILE_SOPS_BIN` > `sops`.
 *
 * The binary is named when it answers `--version`; a binary that is not installed (or not ready)
 * yields `null`, so a caller never runs a command that cannot answer.
 */
export function resolveSopsBinary(options: SopsOptions = {}): string | null {
  return checkSops(options).binary
}

/** Parse a `sops://<path>` or `sops://<path>#<key>` reference. */
export function parseSopsReference(ref: string): ParsedSopsRef {
  if (!ref.startsWith("sops://")) {
    throw new LockodileError("INVALID_REFERENCE", invalidSchemeRefusal(ref))
  }
  const target = ref.slice("sops://".length)
  const hashIndex = target.indexOf("#")
  if (hashIndex === -1) {
    if (!target) {
      throw new LockodileError("INVALID_REFERENCE", invalidSopsReferenceRefusal(ref))
    }
    return { rawPath: target }
  }
  const rawPath = target.slice(0, hashIndex)
  const key = target.slice(hashIndex + 1)
  if (!rawPath || !key || key.split(".").some((segment) => segment.length === 0)) {
    throw new LockodileError("INVALID_REFERENCE", invalidSopsReferenceRefusal(ref))
  }
  return { rawPath, key }
}

/** Encode a dot-separated key path as a SOPS `--extract` expression (`["a"]["b"]`). */
export function formatSopsExtract(key: string): string {
  return key
    .split(".")
    .map((segment) => `[${JSON.stringify(segment)}]`)
    .join("")
}

function expandSopsPath(rawPath: string, baseDir: string): string {
  if (rawPath === "~" || rawPath.startsWith("~/")) {
    return join(homedir(), rawPath.slice(2))
  }
  return isAbsolute(rawPath) ? rawPath : resolve(baseDir, rawPath)
}

/** Decrypt a `sops://<path>` or `sops://<path>#<key>` reference via the SOPS CLI. */
export function readSopsRef(ref: string, options: SopsOptions = {}): string {
  const { rawPath, key } = parseSopsReference(ref)
  const fullPath = expandSopsPath(rawPath, options.baseDir ?? process.cwd())

  if (!existsSync(fullPath)) {
    throw new LockodileError("FILE_MISSING", fileMissingRefusal(fullPath, options.baseDir))
  }

  const env = resolveSopsEnv(options.env)
  const run = options.run ?? defaultRun
  const status = checkSops({ ...options, env, run })
  if (!status.available || !status.binary) {
    const expected = sopsBinaryCandidate(options, env)
    if (status.code === "SOPS_READ_FAILED") {
      throw new LockodileError(
        "SOPS_READ_FAILED",
        sopsReadFailedRefusal(ref, expected, status.error ?? "sops --version failed"),
      )
    }
    throw new LockodileError("SOPS_UNAVAILABLE", sopsUnavailableRefusal(ref, expected))
  }
  const binary = status.binary

  const args = key === undefined
    ? ["--decrypt", fullPath]
    : ["--decrypt", "--extract", formatSopsExtract(key), fullPath]

  try {
    return run(binary, args, env).replace(/\r?\n$/, "")
  } catch (err) {
    const detail = extractStderr(err)
    const lower = detail.toLowerCase()
    if (KEY_MISSING_PATTERNS.some((pattern) => lower.includes(pattern))) {
      throw new LockodileError("SOPS_KEY_MISSING", sopsKeyMissingRefusal(ref, binary, detail))
    }
    throw new LockodileError("SOPS_READ_FAILED", sopsReadFailedRefusal(ref, binary, detail))
  }
}
