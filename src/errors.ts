/**
 * Structured error codes for lockodile.
 *
 * Messages name the secret reference, variable name, or file path — never any secret value.
 */
export type LockodileErrorCode =
  | "INVALID_REFERENCE"
  | "OP_UNAVAILABLE"
  | "OP_AUTH_REQUIRED"
  | "OP_READ_FAILED"
  | "SOPS_UNAVAILABLE"
  | "SOPS_KEY_MISSING"
  | "SOPS_READ_FAILED"
  | "ENV_MISSING"
  | "FILE_MISSING"
  | "FILE_INSECURE"
  | "FILE_UNREADABLE"

/** The refusal code of a command that reads a secret reference and got none. */
export const MISSING_REFERENCE = "MISSING_REFERENCE"

/** The refusal code of a failure that is none of the refusals lockodile knows. */
export const UNEXPECTED_FAILURE = "UNEXPECTED_FAILURE"

/** The refusal codes that the command line of lockodile carries. */
export type CliRefusalCode = typeof MISSING_REFERENCE | typeof UNEXPECTED_FAILURE

/** The refusal code of every refusal of lockodile. */
export type RefusalCode = LockodileErrorCode | CliRefusalCode

export class LockodileError extends Error {
  readonly code: LockodileErrorCode

  /**
   * The refusal of the resolver, with the verdict on its first line.
   *
   * The verdict is written here, once, so that every refusal of lockodile carries the code it
   * refuses with and the cause of the refusal on the same line (write-good-error-messages).
   */
  constructor(code: LockodileErrorCode, refusal: string) {
    super(`ERROR [${code}]: ${refusal}`)
    this.name = "LockodileError"
    this.code = code
  }
}
