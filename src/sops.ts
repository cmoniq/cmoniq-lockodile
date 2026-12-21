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
import type { OpRunner } from "./onepassword.js"
import { fileMissingRefusal } from "./resolver-refusals.js"
import {
  invalidSopsReferenceRefusal,
  sopsKeyMissingRefusal,
  sopsReadFailedRefusal,
  sopsUnavailableRefusal,
} from "./sops-refusals.js"

export interface SopsOptions {
  /** Override the `sops` binary path or name (also reads `LOCKODILE_SOPS_BIN`). */
  readonly sopsBin?: string
  /** Base directory for relative `sops://` file paths (defaults to `process.cwd()`). */
  readonly baseDir?: string
  /** Environment variables passed to the `sops` process. */
  readonly env?: NodeJS.ProcessEnv
  /** Override subprocess execution (useful in unit tests). */
  readonly run?: OpRunner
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

function defaultRun(binary: string, args: readonly string[], env: NodeJS.ProcessEnv): string {
  return execFileSync(binary, [...args], {
    encoding: "utf8",
    env,
    stdio: ["ignore", "pipe", "pipe"],
  })
}

function canExecute(binary: string, run: OpRunner, env: NodeJS.ProcessEnv): boolean {
  try {
    run(binary, ["--version"], env)
    return true
  } catch {
    return false
  }
}

/** Find the SOPS CLI binary: `sopsBin` option > `LOCKODILE_SOPS_BIN` > `sops`. */
export function resolveSopsBinary(options: SopsOptions = {}): string | null {
  const env = options.env ?? process.env
  const run = options.run ?? defaultRun
  const explicit = options.sopsBin?.trim() || env.LOCKODILE_SOPS_BIN?.trim()
  const candidate = explicit || "sops"
  return canExecute(candidate, run, env) ? candidate : null
}

/** Parse a `sops://<path>` or `sops://<path>#<key>` reference. */
export function parseSopsReference(ref: string): ParsedSopsRef {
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

function extractStderr(err: unknown): string {
  if (err && typeof err === "object") {
    const stderr = (err as { stderr?: unknown }).stderr
    if (typeof stderr === "string" && stderr.trim()) return stderr.trim()
    if (Buffer.isBuffer(stderr) && stderr.toString("utf8").trim()) return stderr.toString("utf8").trim()
    if (err instanceof Error && err.message) return err.message
  }
  return String(err)
}

/** Decrypt a `sops://<path>` or `sops://<path>#<key>` reference via the SOPS CLI. */
export function readSopsRef(ref: string, options: SopsOptions = {}): string {
  const { rawPath, key } = parseSopsReference(ref)
  const fullPath = expandSopsPath(rawPath, options.baseDir ?? process.cwd())

  if (!existsSync(fullPath)) {
    throw new LockodileError("FILE_MISSING", fileMissingRefusal(fullPath, options.baseDir))
  }

  const env = options.env ?? process.env
  const run = options.run ?? defaultRun
  const binary = resolveSopsBinary({ ...options, env, run })
  if (!binary) {
    const expected = options.sopsBin?.trim() || env.LOCKODILE_SOPS_BIN?.trim() || "sops"
    throw new LockodileError("SOPS_UNAVAILABLE", sopsUnavailableRefusal(ref, expected))
  }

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
