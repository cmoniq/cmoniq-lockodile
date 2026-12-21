#!/usr/bin/env node
/**
 * lockodile CLI — agent-first diagnostics (`doctor`, `check`) and raw secret `read`.
 *
 * `doctor` and `check` NEVER print secret values, making them safe for coding agents.
 * Machine-readable `--json` goes to stdout; human diagnostics go to stderr.
 *
 * The words of the command line live in `cli-levels.ts`: every level prints its own usage
 * and refuses a word it does not know (SRQ-HRN-093).
 */
import { realpathSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { parseCommandLine, VERSION } from "./cli-levels.js"
import { missingReferenceRefusal, unexpectedFailureRefusal } from "./cli-refusals.js"
import { synopsisOf, usageOf } from "./cli-usage.js"
import { LockodileError, MISSING_REFERENCE, UNEXPECTED_FAILURE, type RefusalCode } from "./errors.js"
import { check1Password } from "./onepassword.js"
import { resolveSecret, schemeOf, type ResolverOptions } from "./resolve.js"

export interface CliIo {
  readonly stdout?: (text: string) => void
  readonly stderr?: (text: string) => void
  readonly resolverOptions?: ResolverOptions
}

/** The outcome of one secret reference that `lockodile check` resolved. */
interface CheckOutcome {
  /** The reference resolved. */
  readonly ok: boolean
  /** The scheme of the reference, or `null` when the reference names none lockodile resolves. */
  readonly scheme: string | null
  /** The reference the outcome belongs to. */
  readonly ref: string
  /** The size of the resolved value in bytes (only when the reference resolved). */
  readonly bytes?: number
  /** The refusal code (only when the reference did not resolve). */
  readonly code?: RefusalCode
  /** The refusal of the resolver (only when the reference did not resolve). */
  readonly error?: string
}

/**
 * The refusal of a failure of the resolver.
 *
 * A refusal of the resolver carries a typed code; a failure that is none of them names the
 * cause as it was and points at the usage of the command.
 */
function failureMessage(command: string, failure: unknown): string {
  if (failure instanceof LockodileError) return failure.message
  return unexpectedFailureRefusal(command, failure instanceof Error ? failure.message : String(failure))
}

/**
 * Resolves one secret reference and reports the outcome without the secret value.
 *
 * The failure of one reference never stops the other references: the caller learns which
 * reference fails, not only that one of them does.
 */
function checkReference(ref: string, resolverOptions: ResolverOptions): CheckOutcome {
  try {
    const value = resolveSecret(ref, resolverOptions)
    return { ok: true, scheme: schemeOf(ref), ref, bytes: Buffer.byteLength(value, "utf8") }
  } catch (failure) {
    return {
      ok: false,
      scheme: schemeOf(ref),
      ref,
      code: failure instanceof LockodileError ? failure.code : UNEXPECTED_FAILURE,
      error: failureMessage("check", failure),
    }
  }
}

export function runCli(argv: readonly string[], io: CliIo = {}): number {
  const out = io.stdout ?? ((text: string) => process.stdout.write(text))
  const err = io.stderr ?? ((text: string) => process.stderr.write(text))
  const parsed = parseCommandLine(argv)

  // The usage of the level that was asked for, and nothing else.
  if (parsed.kind === "usage") {
    out(usageOf(parsed.command))
    return 0
  }
  if (parsed.kind === "version") {
    out(`${VERSION}\n`)
    return 0
  }
  // A word the level does not know: the refusal names it and lists the words of the level.
  if (parsed.kind === "refusal") {
    err(`${parsed.message}\n`)
    return 2
  }
  // The command reads a reference and got none.
  if (parsed.kind === "missing-reference") {
    const message = missingReferenceRefusal(parsed.command, synopsisOf(parsed.command))
    if (parsed.json && parsed.command === "check") {
      out(`${JSON.stringify({ ok: false, code: MISSING_REFERENCE, error: message }, null, 2)}\n`)
    } else {
      err(`${message}\n`)
    }
    return 2
  }

  const { command, options, references } = parsed

  if (command === "doctor") {
    const status = check1Password(io.resolverOptions)
    // The readiness of the 1Password CLI: the CLI is available, and the auth mode is one of
    // the two that can read a secret (SRQ-LKD-004).
    const ok = status.available && (status.authMode === "service-account" || status.authMode === "desktop-or-cli")
    // The refusal code of the state that is not ready: the CLI is missing, or it is not signed
    // in. The codes are the ones of the resolver, so that one reader knows every typed code.
    const code = ok ? undefined : status.available ? "OP_AUTH_REQUIRED" : "OP_UNAVAILABLE"
    // The fields that the requirement names, so that the summary line carries them too.
    const fields = `available=${status.available} auth=${status.authMode} binary=${status.binary ?? "none"}`
    if (options.json) {
      out(`${JSON.stringify({ ok, ...(code === undefined ? {} : { code }), onepassword: status }, null, 2)}\n`)
    } else if (ok) {
      out(
        `1Password ready: ${fields}${status.account ? ` account=${status.account}` : ""}${status.wsl ? " (WSL)" : ""}\n`,
      )
    } else {
      err(`ERROR [${code}]: the 1Password CLI is not ready: ${fields}\n${status.error ?? status.authMode}\n`)
    }
    return ok ? 0 : 1
  }

  if (command === "version") {
    out(`${VERSION}\n`)
    return 0
  }

  // `help` prints the usage of the tool.
  if (command === "help") {
    out(usageOf(command))
    return 0
  }

  if (command === "read") {
    const ref = references[0] ?? ""
    try {
      const value = resolveSecret(ref, {
        ...io.resolverOptions,
        ...(options.baseDir ? { baseDir: options.baseDir } : {}),
      })
      out(`${value}\n`)
      return 0
    } catch (failure) {
      err(`${failureMessage(command, failure)}\n`)
      return 1
    }
  }

  // `check` verifies a list of references and never prints a value, so that an agent may
  // run it on any context. Every reference is checked: one failing reference must not hide
  // the references that resolve.
  const resolverOptions: ResolverOptions = {
    ...io.resolverOptions,
    ...(options.baseDir ? { baseDir: options.baseDir } : {}),
  }
  const outcomes = references.map((ref) => checkReference(ref, resolverOptions))
  const ok = outcomes.every((outcome) => outcome.ok)
  if (options.json) {
    out(`${JSON.stringify({ ok, references: outcomes }, null, 2)}\n`)
  } else {
    for (const outcome of outcomes) {
      if (outcome.ok) {
        out(`ok (${outcome.scheme}): ${outcome.ref} (${outcome.bytes} bytes)\n`)
      } else {
        err(`${outcome.error}\n`)
      }
    }
  }
  return ok ? 0 : 1
}

/**
 * Whether this module is the program that node started.
 *
 * The package is a library first: a program that imports it must not run the CLI of
 * lockodile. The check compares the module with the script that node started — the name of
 * the file is not enough, because another program may have an entry of the same name.
 */
function isEntryPoint(): boolean {
  const entry = process.argv[1]
  if (!entry) return false
  try {
    return import.meta.url === pathToFileURL(realpathSync(entry)).href
  } catch {
    return false
  }
}

if (isEntryPoint()) {
  process.exit(runCli(process.argv.slice(2)))
}
