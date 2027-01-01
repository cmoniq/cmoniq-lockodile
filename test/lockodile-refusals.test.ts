/**
 * The refusals of the resolver of lockodile - the message text of every refusal of a reference.
 *
 * A refusal is read by an agent that acts on it literally: the first line carries the verdict
 * with the code, the cause names the values that were given, the way out is a command that works
 * as printed, and no refusal ever names the value of a secret (write-good-error-messages,
 * SRQ-LKD-001, SRQ-LKD-003).
 */
import assert from "node:assert/strict"
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { resolveSecret } from "../src/index.js"
import { refusalOf } from "./refusal-of.js"

test("the refusal of a reference without a scheme names the schemes and the way out", () => {
  const refusal = refusalOf(() => resolveSecret("bogus://value"))

  assert.equal(refusal.code, "INVALID_REFERENCE")
  assert.deepEqual(refusal.lines, [
    'ERROR [INVALID_REFERENCE]: the secret reference "bogus://value" was not resolved.',
    "The reference does not start with one of the schemes lockodile resolves: sops://<path>[#<key>], env://<VAR_NAME>, file://<path>.",
    "Run: lockodile --help",
    "Rule: SRQ-LKD-001 (only the explicit schemes sops://, env:// and file:// are resolved).",
  ])
})

test("the refusal of a malformed variable name names the name and the way out", () => {
  const refusal = refusalOf(() => resolveSecret("env://9bad"))

  assert.equal(refusal.code, "INVALID_REFERENCE")
  assert.deepEqual(refusal.lines, [
    'ERROR [INVALID_REFERENCE]: the secret reference "env://9bad" was not resolved.',
    '"9bad" is not a name an environment variable can have: it starts with a letter or "_" and holds letters, digits and "_".',
    "Run: lockodile --help",
    "Rule: SRQ-LKD-001 (only the explicit schemes sops://, env:// and file:// are resolved).",
  ])
})

test("the refusal of an empty file path names the path and the way out", () => {
  const refusal = refusalOf(() => resolveSecret("file://"))

  assert.equal(refusal.code, "INVALID_REFERENCE")
  assert.deepEqual(refusal.lines, [
    'ERROR [INVALID_REFERENCE]: the secret reference "file://" was not resolved.',
    "The path of the reference is empty.",
    "Run: lockodile --help",
    "Rule: SRQ-LKD-001 (only the explicit schemes sops://, env:// and file:// are resolved).",
  ])
})

test("the refusal of an unprefixed value never echoes a potential raw secret (SRQ-LKD-001)", () => {
  const rawSecret = ["unprefixed", "secret", "payload", "987654321"].join("-")
  const refusal = refusalOf(() => resolveSecret(rawSecret))

  assert.equal(refusal.code, "INVALID_REFERENCE")
  assert.equal(refusal.lines.join("\n").includes(rawSecret), false, "unprefixed input must not be echoed verbatim")
})

test("the refusal of a retired op:// scheme names the supported schemes and the way out", () => {
  const refusal = refusalOf(() => resolveSecret("op://Dev/API/token"))

  assert.equal(refusal.code, "INVALID_REFERENCE")
  assert.deepEqual(refusal.lines, [
    'ERROR [INVALID_REFERENCE]: the secret reference "op://Dev/API/token" was not resolved.',
    "The reference does not start with one of the schemes lockodile resolves: sops://<path>[#<key>], env://<VAR_NAME>, file://<path>.",
    "Run: lockodile --help",
    "Rule: SRQ-LKD-001 (only the explicit schemes sops://, env:// and file:// are resolved).",
  ])
})

test("WF-LKD-01: the refusal of a missing variable names the variable and the way out", () => {
  const refusal = refusalOf(() => resolveSecret("env://LOCKODILE_MISSING_VARIABLE"))

  assert.equal(refusal.code, "ENV_MISSING")
  assert.deepEqual(refusal.lines, [
    'ERROR [ENV_MISSING]: the environment variable "LOCKODILE_MISSING_VARIABLE" was not read.',
    'The environment of this process holds no value for "LOCKODILE_MISSING_VARIABLE" (an empty value counts as missing).',
    "Set LOCKODILE_MISSING_VARIABLE in the environment of this process, then:",
    "Run: lockodile check env://LOCKODILE_MISSING_VARIABLE",
    "Rule: SRQ-LKD-003 (an env:// reference reads the named variable, a file:// reference reads a private file).",
  ])
})

test("the refusal of a missing file names where it looked and the way out", () => {
  const dir = mkdtempSync(join(tmpdir(), "lockodile-refusal-"))
  try {
    const refusal = refusalOf(() => resolveSecret("file://missing.key", { baseDir: dir, platform: "linux" }))

    assert.equal(refusal.code, "FILE_MISSING")
    assert.deepEqual(refusal.lines, [
      `ERROR [FILE_MISSING]: the secret file "${join(dir, "missing.key")}" was not read.`,
      `There is no file at "${join(dir, "missing.key")}" (the path was resolved against the base directory "${dir}").`,
      "Create the file with the secret in it, then:",
      `Run: lockodile check file://${join(dir, "missing.key")}`,
      "Rule: SRQ-LKD-003 (an env:// reference reads the named variable, a file:// reference reads a private file).",
    ])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test("WF-LKD-01: the refusal of a file that others can read names the way out as a command", () => {
  const dir = mkdtempSync(join(tmpdir(), "lockodile-refusal-"))
  try {
    const path = join(dir, "open.key")
    writeFileSync(path, "exposed-secret\n", { mode: 0o644 })
    chmodSync(path, 0o644)

    const refusal = refusalOf(() => resolveSecret(`file://${path}`, { platform: "linux" }))

    assert.equal(refusal.code, "FILE_INSECURE")
    assert.deepEqual(refusal.lines, [
      `ERROR [FILE_INSECURE]: the secret file "${path}" was not read.`,
      "The file is readable by its group or by others; a secret file must be readable by its owner only (mode 0600).",
      `Run: chmod 600 "${path}"`,
      "Rule: SRQ-LKD-003 (an env:// reference reads the named variable, a file:// reference reads a private file).",
    ])
    assert.ok(!refusal.lines.join("\n").includes("exposed-secret"), "the refusal names no secret value")
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test("the refusal of a file that lockodile cannot read names the way out as a command", () => {
  const dir = mkdtempSync(join(tmpdir(), "lockodile-refusal-"))
  try {
    // A directory exists and can never be read as a file, so the refusal is the same for
    // every user.
    const refusal = refusalOf(() => resolveSecret(`file://${dir}`, { platform: "linux" }))

    assert.equal(refusal.code, "FILE_UNREADABLE")
    assert.deepEqual(refusal.lines, [
      `ERROR [FILE_UNREADABLE]: the secret file "${dir}" was not read.`,
      "The file could not be read.",
      `Run: ls -l "${dir}"`,
      "Rule: SRQ-LKD-003 (an env:// reference reads the named variable, a file:// reference reads a private file).",
    ])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
