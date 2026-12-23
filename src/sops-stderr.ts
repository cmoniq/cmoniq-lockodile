/**
 * Zero-dependency stderr scrubbing for SOPS CLI diagnostics (SRQ-LKD-005).
 *
 * Ensures secret material echoed in `sops` stderr or subprocess exception text can never
 * leak into `SOPS_KEY_MISSING`, `SOPS_READ_FAILED`, or `checkSops()` error messages.
 */

const REDACTED = "[REDACTED]"

const PEM_PRIVATE_KEY_PATTERN =
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)/g
const AGE_SECRET_KEY_PATTERN = /\bAGE-SECRET-KEY-(?:PQ-)?1[A-Z0-9]+\b/gi
const AUTH_HEADER_PATTERN = /\b(Authorization[ \t]*:[ \t]*(?:Bearer|Basic|Token)[ \t]+)[^ \t\r\n,;]+/gi
const BEARER_BASIC_PATTERN = /\b((?:Bearer|Basic)[ \t]+)[A-Za-z0-9._~+/=-]{8,}/gi
const URL_PASSWORD_PATTERN = /(\bhttps?:\/\/[^/ \t\r\n:@]+:)[^@ \t\r\n/]+(@)/gi
const KNOWN_TOKEN_PATTERN =
  /\b(?:gh[pousr]_[A-Za-z0-9_]{20,}|glpat-[A-Za-z0-9_-]{16,}|sk-[A-Za-z0-9_-]{20,}|AKIA[0-9A-Z]{16})\b/g
const JWT_PATTERN = /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g
const KEYWORD_VALUE_PATTERN =
  /\b((?:password|passwd|passphrase|secret|api[ _-]?key)[ \t]*[=:][ \t]*['"]?)[^ \t\r\n,;'"`]+/gi
const TOKEN_ASSIGNMENT_PATTERN = /\b(token[ \t]*=[ \t]*['"]?)[^ \t\r\n,;'"`]+/gi
const TOKEN_COLON_PATTERN = /\b(token[ \t]*:[ \t]*)[A-Za-z0-9._~+/=-]{12,}/gi
const ENV_SECRET_ASSIGNMENT_PATTERN =
  /\b([A-Z][A-Z0-9_]*(?:_KEY|_TOKEN|_SECRET|_PASSWORD|_PASSWD|_PASSPHRASE)[ \t]*=[ \t]*['"]?)[^ \t\r\n,;'"`]+/g

/** Scrub secret material from raw SOPS stderr or exception text. */
export function redactSopsStderr(raw: string): string {
  return raw
    .replace(PEM_PRIVATE_KEY_PATTERN, REDACTED)
    .replace(AGE_SECRET_KEY_PATTERN, REDACTED)
    .replace(AUTH_HEADER_PATTERN, `$1${REDACTED}`)
    .replace(BEARER_BASIC_PATTERN, `$1${REDACTED}`)
    .replace(URL_PASSWORD_PATTERN, `$1${REDACTED}$2`)
    .replace(KNOWN_TOKEN_PATTERN, REDACTED)
    .replace(JWT_PATTERN, REDACTED)
    .replace(ENV_SECRET_ASSIGNMENT_PATTERN, `$1${REDACTED}`)
    .replace(KEYWORD_VALUE_PATTERN, `$1${REDACTED}`)
    .replace(TOKEN_ASSIGNMENT_PATTERN, `$1${REDACTED}`)
    .replace(TOKEN_COLON_PATTERN, `$1${REDACTED}`)
}

/** Extract and redact stderr (or fallback exception message) from a failed subprocess error. */
export function extractStderr(err: unknown): string {
  let raw: string
  if (err && typeof err === "object") {
    const stderr = (err as { stderr?: unknown }).stderr
    if (typeof stderr === "string" && stderr.trim()) {
      raw = stderr.trim()
    } else if (Buffer.isBuffer(stderr) && stderr.toString("utf8").trim()) {
      raw = stderr.toString("utf8").trim()
    } else if (err instanceof Error && err.message) {
      raw = err.message
    } else {
      raw = String(err)
    }
  } else {
    raw = String(err)
  }
  return redactSopsStderr(raw)
}
