/**
 * The refusals of the 1Password CLI - the message text of every refusal of an op:// reference.
 *
 * A refusal is read by an agent that acts on it literally: the first line carries the verdict
 * with the code, the cause names the values that were given, the way out is a command that works
 * as printed, and no refusal ever names the value of a secret (write-good-error-messages,
 * SRQ-LKD-002).
 */
import assert from "node:assert/strict"
import test from "node:test"
import { resolveSecret } from "../src/index.js"
import { makeFakeOpRunner } from "./fake-op-runner.js"
import { refusalOf } from "./refusal-of.js"

test("the refusal of a missing 1Password CLI names the other schemes and the way out", () => {
  const fake = makeFakeOpRunner({ binaries: [] })
  const refusal = refusalOf(() =>
    resolveSecret("op://Dev/App/secret", { wsl: false, run: fake.run, env: {} }),
  )

  assert.equal(refusal.code, "OP_UNAVAILABLE")
  assert.deepEqual(refusal.lines, [
    'ERROR [OP_UNAVAILABLE]: the secret reference "op://Dev/App/secret" was not resolved.',
    "The 1Password CLI (op) is not installed on this machine.",
    "The schemes that need no 1Password: env://<VAR_NAME>, file://<path>.",
    "Install the 1Password CLI, then:",
    "Run: lockodile doctor --json",
    "Rule: SRQ-LKD-002 (an op:// reference is read by the 1Password CLI).",
  ])
})

test("the refusal of a 1Password CLI that is not signed in names the way out as a command", () => {
  const fake = makeFakeOpRunner({ binaries: ["op"], authError: "You are not signed in." })
  const refusal = refusalOf(() =>
    resolveSecret("op://Dev/App/secret", { wsl: false, run: fake.run, env: {} }),
  )

  assert.equal(refusal.code, "OP_AUTH_REQUIRED")
  assert.deepEqual(refusal.lines, [
    'ERROR [OP_AUTH_REQUIRED]: the secret reference "op://Dev/App/secret" was not read.',
    "The 1Password CLI (op) is installed but not signed in.",
    "Unlock 1Password Desktop, or sign in with the CLI:",
    "Run: op signin",
    "Rule: SRQ-LKD-002 (an op:// reference is read by the 1Password CLI).",
  ])
})

test("the refusal of a read that the 1Password CLI failed names the cause and the way out", () => {
  const fake = makeFakeOpRunner({ binaries: ["op"] })
  const refusal = refusalOf(() =>
    resolveSecret("op://Dev/App/secret", { wsl: false, run: fake.run, env: {} }),
  )

  assert.equal(refusal.code, "OP_READ_FAILED")
  assert.deepEqual(refusal.lines, [
    'ERROR [OP_READ_FAILED]: the secret reference "op://Dev/App/secret" was not read.',
    "The 1Password CLI (op) failed to read it: item not found",
    "List the items of the vault to find the right item name:",
    'Run: op item list "Dev"',
    "Rule: SRQ-LKD-002 (an op:// reference is read by the 1Password CLI).",
  ])
})

test("a refusal never names the value that the 1Password CLI wrote before it failed", () => {
  const fake = makeFakeOpRunner({
    binaries: ["op"],
    readFailure: { stderr: "item not found", stdout: "TOP_SECRET_DO_NOT_PRINT" },
  })
  const refusal = refusalOf(() =>
    resolveSecret("op://Dev/App/secret", { wsl: false, run: fake.run, env: {} }),
  )

  assert.equal(refusal.code, "OP_READ_FAILED")
  assert.ok(
    !refusal.lines.join("\n").includes("TOP_SECRET_DO_NOT_PRINT"),
    "the value of the secret is never part of a refusal",
  )
})
