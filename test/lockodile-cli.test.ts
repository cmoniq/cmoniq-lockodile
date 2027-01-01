/**
 * The levels of the command line of lockodile — the proof of the row SRQ-HRN-093.
 *
 * Every level prints its own usage when it is asked for it, and every level refuses a word it
 * does not know. The command line runs as the program it is, so the test reads the exit code,
 * the normal output and the error output the way a person reads them.
 *
 * No test of this file prints a secret value.
 */
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import test from "node:test"
import { unexpectedFailureRefusal, VERSION } from "../src/index.js"

/** The built command line of lockodile. */
const CLI = resolve(dirname(fileURLToPath(import.meta.url)), "..", "src", "cli.js")

/** The version of the package, read from the manifest the command line reads it from. */
const PACKAGE_VERSION = (
  JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")) as { version: string }
).version

/** The answer of the command line: the exit code and the two outputs. */
interface CliAnswer {
  /** The exit code of the program. */
  readonly code: number
  /** The normal output of the program. */
  readonly stdout: string
  /** The error output of the program. */
  readonly stderr: string
}

/**
 * Runs the command line of lockodile as the program it is and gives the answer.
 *
 * The test sees what a person sees — the exit code, the normal output and the error output
 * — and not the inside of a function.
 */
function runCliProgram(args: readonly string[], env: NodeJS.ProcessEnv = {}): CliAnswer {
  const run = spawnSync(process.execPath, [CLI, ...args], {
    encoding: "utf8",
    env: { ...process.env, ...env },
  })
  return { code: run.status ?? -1, stdout: run.stdout ?? "", stderr: run.stderr ?? "" }
}

/** One level of the command line: the words that lead to it and the flags it accepts. */
interface Level {
  /** The words of the path that lead to the level. */
  readonly path: readonly string[]
  /** The word the usage of the level carries. */
  readonly marker: string
  /** The flags the level accepts. */
  readonly flags: readonly string[]
}

/** The levels of the command line of lockodile. */
const LEVELS: readonly Level[] = [
  { path: [], marker: `lockodile ${VERSION}`, flags: ["--help", "-h", "--version", "-v"] },
  { path: ["doctor"], marker: "lockodile doctor", flags: ["--json", "--help", "-h"] },
  { path: ["check"], marker: "lockodile check", flags: ["--base-dir", "--json", "--help", "-h"] },
  { path: ["read"], marker: "lockodile read", flags: ["--base-dir", "--help", "-h"] },
  { path: ["version"], marker: "lockodile version", flags: ["--help", "-h"] },
]

/** The name of a level, for the name of a test. */
function nameOf(level: Level): string {
  return level.path.length === 0 ? "lockodile" : `lockodile ${level.path.join(" ")}`
}

/** The words the refusal lists for its level. */
function listedWords(stderr: string, lead: string): string[] {
  const line = stderr.split("\n").find((text) => text.startsWith(lead))
  assert.ok(line !== undefined, `the refusal lists its level: ${lead}`)
  return (line ?? "")
    .slice(lead.length)
    .split(",")
    .map((word) => word.trim())
    .filter((word) => word.length > 0)
}

for (const level of LEVELS) {
  for (const flag of ["--help", "-h"]) {
    test(`${nameOf(level)} prints its usage for ${flag} and leaves with 0`, () => {
      const answer = runCliProgram([...level.path, flag])
      assert.equal(answer.code, 0)
      assert.equal(answer.stderr, "")
      assert.match(answer.stdout, /Usage:/)
      assert.ok(
        answer.stdout.includes(level.marker),
        `the usage of ${nameOf(level)} names ${level.marker}`,
      )
    })
  }
}

test("lockodile prints its usage when no command is given and leaves with 0", () => {
  const answer = runCliProgram([])
  assert.equal(answer.code, 0)
  assert.equal(answer.stderr, "")
  assert.match(answer.stdout, /Usage:/)
})

test("lockodile help prints the usage of the tool and leaves with 0", () => {
  const answer = runCliProgram(["help"])
  assert.equal(answer.code, 0)
  assert.equal(answer.stderr, "")
  assert.match(answer.stdout, /Usage:/)
})

test("lockodile version prints the version of package.json and leaves with 0", () => {
  const answer = runCliProgram(["version"])
  assert.equal(answer.code, 0)
  assert.equal(answer.stderr, "")
  assert.equal(answer.stdout.trim(), PACKAGE_VERSION)
})

test("lockodile prints the version of package.json for --version and for -v and leaves with 0", () => {
  for (const flag of ["--version", "-v"]) {
    const answer = runCliProgram([flag])
    assert.equal(answer.code, 0)
    assert.equal(answer.stderr, "")
    assert.equal(answer.stdout.trim(), PACKAGE_VERSION)
  }
})

test("a command that reads a reference and gets none is refused with the exit code 2", () => {
  const answer = runCliProgram(["check"])
  assert.equal(answer.code, 2)
  assert.equal(answer.stdout, "")
  assert.match(answer.stderr, /MISSING_REFERENCE/)
  assert.match(answer.stderr, /needs a secret reference/)
  assert.match(answer.stderr, /Run: lockodile check --help/)
})

test("a command that reads one reference and gets two is refused with the exit code 2", () => {
  const answer = runCliProgram(["read", "env://ONE", "env://TWO"])
  assert.equal(answer.code, 2)
  assert.equal(answer.stdout, "")
  assert.match(answer.stderr, /too many references/)
  assert.match(answer.stderr, /takes one reference/)
})

test("WF-LKD-01: lockodile check verifies two references and leaves with 0 when both resolve", () => {
  const answer = runCliProgram(["check", "env://LOCKODILE_FIRST", "env://LOCKODILE_SECOND"], {
    LOCKODILE_FIRST: "first-value",
    LOCKODILE_SECOND: "second-value",
  })
  assert.equal(answer.code, 0)
  assert.equal(answer.stderr, "")
  assert.match(answer.stdout, /ok \(env\): env:\/\/LOCKODILE_FIRST \(\d+ bytes\)/)
  assert.match(answer.stdout, /ok \(env\): env:\/\/LOCKODILE_SECOND \(\d+ bytes\)/)
  assert.ok(!answer.stdout.includes("first-value"), "check never prints a secret value")
  assert.ok(!answer.stdout.includes("second-value"), "check never prints a secret value")
})

test("WF-LKD-01: lockodile check leaves with 1 and names the reference that fails to resolve", () => {
  const answer = runCliProgram(
    ["check", "env://LOCKODILE_FIRST", "env://LOCKODILE_ABSENT_FROM_THE_ENVIRONMENT"],
    { LOCKODILE_FIRST: "first-value" },
  )
  assert.equal(answer.code, 1)
  assert.match(answer.stderr, /ENV_MISSING/)
  assert.match(answer.stderr, /LOCKODILE_ABSENT_FROM_THE_ENVIRONMENT/)
  assert.ok(!answer.stderr.includes("first-value"), "the refusal keeps the secret out of the error output")
})

test("lockodile check --json names the refusal code of every reference that fails to resolve", () => {
  const answer = runCliProgram(
    ["check", "env://LOCKODILE_FIRST", "env://LOCKODILE_ABSENT_FROM_THE_ENVIRONMENT", "--json"],
    { LOCKODILE_FIRST: "first-value" },
  )
  assert.equal(answer.code, 1)
  assert.equal(answer.stderr, "")
  const parsed = JSON.parse(answer.stdout)
  assert.equal(parsed.ok, false)
  assert.equal(parsed.references.length, 2)
  assert.equal(parsed.references[0].ok, true)
  assert.equal(parsed.references[1].ok, false)
  assert.equal(parsed.references[1].code, "ENV_MISSING")
  assert.ok(!answer.stdout.includes("first-value"), "check never prints a secret value")
})

test("lockodile read writes only the resolved secret value to stdout", () => {
  const secretValue = "lockodile-secret-value-3141"
  const answer = runCliProgram(["read", "env://LOCKODILE_TEST_SECRET"], {
    LOCKODILE_TEST_SECRET: secretValue,
  })
  assert.equal(answer.code, 0)
  assert.equal(answer.stderr, "")
  assert.equal(answer.stdout, `${secretValue}\n`)
})

test("a level that takes no reference refuses every word it is given", () => {
  const answer = runCliProgram(["doctor", "stray", "another"])
  assert.equal(answer.code, 2)
  assert.equal(answer.stdout, "")
  assert.match(answer.stderr, /unknown word: stray/)
  assert.deepEqual(listedWords(answer.stderr, "flags of this level:"), ["--json", "--help", "-h"])
})

test("an unknown command is refused, named, and answered with the commands of the level", () => {
  const answer = runCliProgram(["bogus"])
  assert.equal(answer.code, 2)
  assert.equal(answer.stdout, "")
  assert.match(answer.stderr, /unknown command: bogus/)
  assert.deepEqual(listedWords(answer.stderr, "commands of this level:"), [
    "doctor",
    "check",
    "read",
    "version",
    "help",
  ])
})

for (const level of LEVELS) {
  test(`${nameOf(level)} refuses an unknown flag, names it, and lists the flags of the level`, () => {
    const answer = runCliProgram([...level.path, "--bogus"])
    assert.equal(answer.code, 2)
    assert.equal(answer.stdout, "")
    assert.match(answer.stderr, /unknown flag: --bogus/)
    assert.deepEqual(listedWords(answer.stderr, "flags of this level:"), [...level.flags])
  })
}

test("a flag of another command is refused like an unknown flag", () => {
  const answer = runCliProgram(["read", "--json"])
  assert.equal(answer.code, 2)
  assert.equal(answer.stdout, "")
  assert.match(answer.stderr, /unknown flag: --json/)
  const flags = listedWords(answer.stderr, "flags of this level:")
  assert.deepEqual(flags, ["--base-dir", "--help", "-h"])
  assert.ok(!flags.includes("--json"), "the flag of the other command is not a flag of this level")
})

test("the flag of the tool is refused at a command that does not know it", () => {
  const answer = runCliProgram(["doctor", "--version"])
  assert.equal(answer.code, 2)
  assert.equal(answer.stdout, "")
  assert.match(answer.stderr, /unknown flag: --version/)
  assert.deepEqual(listedWords(answer.stderr, "flags of this level:"), ["--json", "--help", "-h"])
})

test("a word that is neither a command nor a flag of the level is refused", () => {
  const answer = runCliProgram(["doctor", "stray"])
  assert.equal(answer.code, 2)
  assert.equal(answer.stdout, "")
  assert.match(answer.stderr, /unknown word: stray/)
  assert.deepEqual(listedWords(answer.stderr, "flags of this level:"), ["--json", "--help", "-h"])
})

test("a flag that needs a value and gets none is refused", () => {
  const answer = runCliProgram(["check", "--base-dir"])
  assert.equal(answer.code, 2)
  assert.equal(answer.stdout, "")
  assert.match(answer.stderr, /--base-dir/)
})

test("a flag that takes no value and gets one is refused", () => {
  const answer = runCliProgram(["check", "--json=1", "env://LOCKODILE_TEST_SECRET"])
  assert.equal(answer.code, 2)
  assert.equal(answer.stdout, "")
  assert.match(answer.stderr, /REFUSED: the flag --json of lockodile check takes no value\./)
  assert.match(answer.stderr, /Run: lockodile check/)
})

test("the refusal of a failure that lockodile did not expect names the cause", () => {
  assert.deepEqual(unexpectedFailureRefusal("check", "the disk is on fire").split("\n"), [
    "ERROR [UNEXPECTED_FAILURE]: the command check of lockodile did not finish.",
    "The failure was not one of the refusals lockodile knows: the disk is on fire",
    "Run: lockodile check --help",
  ])
})

test("a refusal never prints a secret value", () => {
  const secretValue = "lockodile-secret-value-4711"
  const answer = runCliProgram(["read", "env://LOCKODILE_TEST_SECRET", "--json"], {
    LOCKODILE_TEST_SECRET: secretValue,
  })
  assert.equal(answer.code, 2)
  assert.equal(answer.stdout, "")
  assert.match(answer.stderr, /unknown flag: --json/)
  assert.ok(!answer.stderr.includes(secretValue), "the refusal keeps the secret out of the error output")
  assert.ok(!answer.stdout.includes(secretValue), "the refusal keeps the secret out of the normal output")
})

test("the usage of a level never prints a secret value", () => {
  const secretValue = "lockodile-secret-value-0815"
  for (const level of LEVELS) {
    const answer = runCliProgram([...level.path, "--help"], { LOCKODILE_TEST_SECRET: secretValue })
    assert.equal(answer.code, 0)
    assert.ok(!answer.stdout.includes(secretValue), "the usage keeps the secret out of the normal output")
    assert.ok(!answer.stderr.includes(secretValue), "the usage keeps the secret out of the error output")
  }
})
