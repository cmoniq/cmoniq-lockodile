/**
 * Scheme-based secret resolution for lockodile (`op://`, `sops://`, `env://`, `file://`).
 *
 * Schemes are explicit so callers never guess whether a string is a literal, an environment
 * variable, a file path, a SOPS-encrypted file, or a 1Password URI. Resolved `op://` and
 * `sops://` values are cached in memory per resolver instance.
 */
import { existsSync, readFileSync, statSync } from "node:fs"
import { homedir } from "node:os"
import { isAbsolute, join, resolve } from "node:path"
import { LockodileError } from "./errors.js"
import { read1PasswordRef, type OnePasswordOptions } from "./onepassword.js"
import { readSopsRef, type SopsOptions } from "./sops.js"
import {
  emptyFilePathRefusal,
  envMissingRefusal,
  fileInsecureRefusal,
  fileMissingRefusal,
  fileUnreadableRefusal,
  invalidEnvNameRefusal,
  invalidSchemeRefusal,
} from "./resolver-refusals.js"

export type SecretScheme = "op" | "sops" | "env" | "file"

export interface ResolverOptions extends OnePasswordOptions, SopsOptions {
  /** Base directory for relative `file://` and `sops://` references (defaults to `process.cwd()`). */
  readonly baseDir?: string
  /** Override platform checks for POSIX file permission validation (defaults to `process.platform`). */
  readonly platform?: NodeJS.Platform
  /** Set true only when a caller intentionally reads non-0600 files (default: false). */
  readonly allowInsecureFilePermissions?: boolean
}

export interface SecretResolver {
  resolve(ref: string): string
  resolveMap(refs: Readonly<Record<string, string>>): Record<string, string>
  clearCache(): void
}

/**
 * The scheme a secret reference names, or `null` when it names none that lockodile resolves.
 *
 * A caller that reports on a reference it could not resolve needs the scheme of that
 * reference even when the scheme itself is the reason of the refusal.
 */
export function schemeOf(ref: string): SecretScheme | null {
  if (ref.startsWith("op://")) return "op"
  if (ref.startsWith("sops://")) return "sops"
  if (ref.startsWith("env://")) return "env"
  if (ref.startsWith("file://")) return "file"
  return null
}

/** Identify the explicit scheme of a secret reference. */
export function parseSecretScheme(ref: string): SecretScheme {
  const scheme = schemeOf(ref)
  if (scheme === null) {
    throw new LockodileError("INVALID_REFERENCE", invalidSchemeRefusal(ref))
  }
  return scheme
}

function expandFilePath(ref: string, rawPath: string, baseDir: string): string {
  if (!rawPath) {
    throw new LockodileError("INVALID_REFERENCE", emptyFilePathRefusal(ref))
  }
  if (rawPath === "~" || rawPath.startsWith("~/")) {
    return join(homedir(), rawPath.slice(2))
  }
  return isAbsolute(rawPath) ? rawPath : resolve(baseDir, rawPath)
}

function readPrivateFile(ref: string, options: ResolverOptions): string {
  const rawPath = ref.slice("file://".length)
  const fullPath = expandFilePath(ref, rawPath, options.baseDir ?? process.cwd())

  if (!existsSync(fullPath)) {
    throw new LockodileError("FILE_MISSING", fileMissingRefusal(fullPath, options.baseDir))
  }

  const platform = options.platform ?? process.platform
  if (platform !== "win32" && !options.allowInsecureFilePermissions) {
    let mode: number
    try {
      mode = statSync(fullPath).mode
    } catch {
      throw new LockodileError("FILE_UNREADABLE", fileUnreadableRefusal(fullPath, "inspected"))
    }
    if ((mode & 0o077) !== 0) {
      throw new LockodileError("FILE_INSECURE", fileInsecureRefusal(fullPath))
    }
  }

  try {
    return readFileSync(fullPath, "utf8").replace(/\r?\n$/, "")
  } catch {
    throw new LockodileError("FILE_UNREADABLE", fileUnreadableRefusal(fullPath, "read"))
  }
}

function readEnvVar(ref: string, env: NodeJS.ProcessEnv): string {
  const name = ref.slice("env://".length).trim()
  if (!name || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) {
    throw new LockodileError("INVALID_REFERENCE", invalidEnvNameRefusal(ref, name))
  }
  const value = env[name]
  if (value === undefined || value === "") {
    throw new LockodileError("ENV_MISSING", envMissingRefusal(name))
  }
  return value
}

/** Create a reusable secret resolver with in-memory caching for `op://` and `sops://` references. */
export function createSecretResolver(options: ResolverOptions = {}): SecretResolver {
  const valueCache = new Map<string, string>()
  const env = options.env ?? process.env

  const resolveOne = (ref: string): string => {
    const scheme = parseSecretScheme(ref)
    if (scheme === "env") return readEnvVar(ref, env)
    if (scheme === "file") return readPrivateFile(ref, options)
    const cached = valueCache.get(ref)
    if (cached !== undefined) return cached
    const value = scheme === "sops" ? readSopsRef(ref, options) : read1PasswordRef(ref, options)
    valueCache.set(ref, value)
    return value
  }

  return {
    resolve: resolveOne,
    resolveMap(refs: Readonly<Record<string, string>>): Record<string, string> {
      const out: Record<string, string> = {}
      for (const [key, ref] of Object.entries(refs)) {
        out[key] = resolveOne(ref)
      }
      return out
    },
    clearCache(): void {
      valueCache.clear()
    },
  }
}

/** Resolve a single secret reference without sharing cache across calls. */
export function resolveSecret(ref: string, options: ResolverOptions = {}): string {
  return createSecretResolver(options).resolve(ref)
}

/** Resolve a map of environment variable names to secret references (sharing one `op://` cache). */
export function resolveSecretMap(
  refs: Readonly<Record<string, string>>,
  options: ResolverOptions = {},
): Record<string, string> {
  return createSecretResolver(options).resolveMap(refs)
}
