/**
 * The refusal that a failure of lockodile carries, read as the code and the lines.
 *
 * A refusal is read by an agent that acts on it literally: the first line carries the verdict
 * with the code, the cause names the values that were given, the way out is a command that works
 * as printed, and no refusal ever names the value of a secret (write-good-error-messages).
 */
import assert from "node:assert/strict"
import { LockodileError } from "../src/index.js"

/** The code and the lines of the refusal that a failure of lockodile carries. */
export function refusalOf(failure: () => unknown): { code: string; lines: string[] } {
  try {
    failure()
  } catch (err) {
    assert.ok(err instanceof LockodileError, "the failure is a refusal of lockodile")
    return { code: err.code, lines: err.message.split("\n") }
  }
  assert.fail("the failure did not happen")
}
