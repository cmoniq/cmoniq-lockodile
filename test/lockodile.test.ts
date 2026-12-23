import assert from "node:assert/strict"
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import {
  LockodileError,
  checkSops,
  parseSecretScheme,
  resolveSecret,
  resolveSecretMap,
  schemeOf,
} from "../src/index.js"
import { runCliAnswer } from "./cli-answer.js"
import { makeFakeSopsRunner } from "./fake-sops-runner.js"

test("schemeOf and parseSecretScheme name the scheme of a reference and refuse one that names none", () => {
  assert.equal(schemeOf("sops://~/secrets/api.enc.yaml#api.token"), "sops")
  assert.equal(schemeOf("env://GITHUB_TOKEN"), "env")
  assert.equal(schemeOf("file://~/.config/my-app/token"), "file")
  assert.equal(schemeOf("op://Dev/API/token"), null)
  assert.equal(schemeOf("plain-unprefixed-value"), null)

  assert.equal(parseSecretScheme("sops://secrets/api.enc"), "sops")
  assert.equal(parseSecretScheme("env://GITHUB_TOKEN"), "env")
  assert.equal(parseSecretScheme("file://token.key"), "file")
  assert.throws(
    () => parseSecretScheme("plain-unprefixed-value"),
    (err: unknown) => err instanceof LockodileError && err.code === "INVALID_REFERENCE",
  )
})

test("unsupported schemes (including op://) and unprefixed strings fail with INVALID_REFERENCE", () => {
  assert.throws(
    () => resolveSecret("op://Dev/API/token"),
    (err: unknown) => err instanceof LockodileError && err.code === "INVALID_REFERENCE",
  )

  assert.throws(
    () => resolveSecret("plain-unprefixed-value"),
    (err: unknown) => err instanceof LockodileError && err.code === "INVALID_REFERENCE",
  )
})

test("env:// resolves set variables and refuses missing ones", () => {
  assert.equal(resolveSecret("env://API_KEY", { env: { API_KEY: "abc123" } }), "abc123")
  assert.throws(
    () => resolveSecret("env://API_KEY", { env: {} }),
    (err: unknown) => err instanceof LockodileError && err.code === "ENV_MISSING",
  )
})

test("file:// enforces chmod 600 on POSIX and resolves relative paths against baseDir", () => {
  const dir = mkdtempSync(join(tmpdir(), "lockodile-file-"))
  try {
    const privateFile = join(dir, "token.key")
    writeFileSync(privateFile, "file-secret-value\n", { mode: 0o600 })
    chmodSync(privateFile, 0o600)

    assert.equal(resolveSecret(`file://${privateFile}`, { platform: "linux" }), "file-secret-value")
    assert.equal(resolveSecret("file://token.key", { baseDir: dir, platform: "linux" }), "file-secret-value")

    const openFile = join(dir, "world.key")
    writeFileSync(openFile, "exposed-secret\n", { mode: 0o644 })
    chmodSync(openFile, 0o644)

    assert.throws(
      () => resolveSecret(`file://${openFile}`, { platform: "linux" }),
      (err: unknown) =>
        err instanceof LockodileError &&
        err.code === "FILE_INSECURE" &&
        !err.message.includes("exposed-secret"),
    )

    assert.throws(
      () => resolveSecret(`file://${join(dir, "nope.key")}`, { platform: "linux" }),
      (err: unknown) => err instanceof LockodileError && err.code === "FILE_MISSING",
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test("file:// expands a leading tilde to the home directory", () => {
  assert.throws(
    () => resolveSecret("file://~/.lockodile-does-not-exist.key", { platform: "linux" }),
    (err: unknown) =>
      err instanceof LockodileError &&
      err.code === "FILE_MISSING" &&
      err.message.includes(join(homedir(), ".lockodile-does-not-exist.key")),
  )
})

test("file:// resolves the path `~` to the home directory of the user", () => {
  // The home directory cannot be read as a file, so the refusal names the path it resolved.
  assert.throws(
    () => resolveSecret("file://~", { platform: "win32" }),
    (err: unknown) =>
      err instanceof LockodileError &&
      err.code === "FILE_UNREADABLE" &&
      err.message.includes(homedir()),
  )
})

test("file:// removes one trailing line ending and keeps the rest of the content", () => {
  const dir = mkdtempSync(join(tmpdir(), "lockodile-line-ending-"))
  try {
    const cases: Readonly<Record<string, string>> = {
      "no-ending.key": "no-ending-value",
      "lf.key": "lf-value\n",
      "crlf.key": "crlf-value\r\n",
      "two-endings.key": "two-endings-value\n\n",
    }
    for (const [name, content] of Object.entries(cases)) {
      const path = join(dir, name)
      writeFileSync(path, content, { mode: 0o600 })
      chmodSync(path, 0o600)
    }

    assert.equal(resolveSecret(`file://${join(dir, "no-ending.key")}`, { platform: "linux" }), "no-ending-value")
    assert.equal(resolveSecret(`file://${join(dir, "lf.key")}`, { platform: "linux" }), "lf-value")
    assert.equal(resolveSecret(`file://${join(dir, "crlf.key")}`, { platform: "linux" }), "crlf-value")
    assert.equal(resolveSecret(`file://${join(dir, "two-endings.key")}`, { platform: "linux" }), "two-endings-value\n")
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test("file:// refuses a path that lockodile cannot read with FILE_UNREADABLE", () => {
  // A directory exists and holds no secret, but it can never be read as a file — the refusal
  // is the same for every user, unlike a file whose mode denies the reader.
  const dir = mkdtempSync(join(tmpdir(), "lockodile-unreadable-"))
  try {
    assert.throws(
      () => resolveSecret(`file://${dir}`, { platform: "linux" }),
      (err: unknown) => err instanceof LockodileError && err.code === "FILE_UNREADABLE",
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test("resolveSecretMap resolves mixed sops://, env://, and file:// schemes together", () => {
  const dir = mkdtempSync(join(tmpdir(), "lockodile-map-"))
  try {
    const keyFile = join(dir, "local.key")
    writeFileSync(keyFile, "from-file\n")
    chmodSync(keyFile, 0o600)

    const sopsFile = join(dir, "secrets.enc.yaml")
    writeFileSync(sopsFile, "sops-placeholder\n")

    const fake = makeFakeSopsRunner({
      outputs: { [`--decrypt --extract ["api"]["key"] ${sopsFile}`]: "from-sops\n" },
    })

    const resolved = resolveSecretMap(
      {
        SOPS_KEY: "sops://secrets.enc.yaml#api.key",
        ENV_KEY: "env://MY_ENV",
        FILE_KEY: "file://local.key",
      },
      { baseDir: dir, env: { MY_ENV: "from-env" }, run: fake.run, platform: "linux" },
    )

    assert.deepEqual(resolved, {
      SOPS_KEY: "from-sops",
      ENV_KEY: "from-env",
      FILE_KEY: "from-file",
    })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test("checkSops reports availability, binary override precedence, version, and unavailability", () => {
  const ready = makeFakeSopsRunner({ binaries: ["sops"], versionOutput: "sops 3.13.3 (latest)\n" })
  assert.deepEqual(checkSops({ run: ready.run, env: {} }), {
    available: true,
    binary: "sops",
    version: "3.13.3",
  })

  const custom = makeFakeSopsRunner({ binaries: ["/custom/sops"], versionOutput: "sops 3.9.4" })
  assert.deepEqual(checkSops({ run: custom.run, env: { LOCKODILE_SOPS_BIN: "/custom/sops" } }), {
    available: true,
    binary: "/custom/sops",
    version: "3.9.4",
  })

  const missing = makeFakeSopsRunner({ binaries: [] })
  const unavailable = checkSops({ run: missing.run, env: {} })
  assert.equal(unavailable.available, false)
  assert.equal(unavailable.binary, null)
  assert.match(unavailable.error ?? "", /not installed/)
})

test("CLI doctor and check return machine-readable --json without ever printing secret values", () => {
  const dir = mkdtempSync(join(tmpdir(), "lockodile-cli-"))
  try {
    const sopsFile = join(dir, "api.enc")
    writeFileSync(sopsFile, "sops-placeholder\n")
    const fake = makeFakeSopsRunner({
      outputs: { [`--decrypt ${sopsFile}`]: "TOP_SECRET_DO_NOT_PRINT\n" },
    })
    const options = { run: fake.run, env: {} }

    const doctor = runCliAnswer(["doctor", "--json"], options)
    assert.equal(doctor.code, 0)
    assert.equal(doctor.err, "")
    const status = JSON.parse(doctor.out)
    assert.equal(status.ok, true)
    assert.equal(status.sops.available, true)
    assert.equal(status.sops.binary, "sops")
    assert.equal(status.sops.version, "3.13.3")

    const check = runCliAnswer(["check", `sops://${sopsFile}`, "--json"], options)
    assert.equal(check.code, 0)
    assert.ok(!check.out.includes("TOP_SECRET_DO_NOT_PRINT"), "check must never print the secret value")
    const parsed = JSON.parse(check.out)
    assert.equal(parsed.ok, true)
    assert.equal(parsed.references.length, 1)
    assert.equal(parsed.references[0].ok, true)
    assert.equal(parsed.references[0].scheme, "sops")
    assert.equal(parsed.references[0].ref, `sops://${sopsFile}`)
    assert.equal(parsed.references[0].bytes, Buffer.byteLength("TOP_SECRET_DO_NOT_PRINT", "utf8"))

    const read = runCliAnswer(["read", `sops://${sopsFile}`], options)
    assert.equal(read.code, 0)
    assert.equal(read.out, "TOP_SECRET_DO_NOT_PRINT\n")
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test("the CLI checks every reference and leaves with 1 when one of them fails to resolve", () => {
  const answer = runCliAnswer(["check", "env://LOCKODILE_FIRST", "env://LOCKODILE_ABSENT", "--json"], {
    env: { LOCKODILE_FIRST: "first-value" },
  })

  assert.equal(answer.code, 1)
  assert.equal(answer.err, "")
  const parsed = JSON.parse(answer.out)
  assert.equal(parsed.ok, false)
  assert.equal(parsed.references.length, 2)
  assert.equal(parsed.references[0].ok, true)
  assert.equal(parsed.references[0].scheme, "env")
  assert.equal(parsed.references[1].ok, false)
  assert.equal(parsed.references[1].code, "ENV_MISSING")
  assert.equal(parsed.references[1].ref, "env://LOCKODILE_ABSENT")
  assert.ok(!answer.out.includes("first-value"), "check must never print the secret value")
})

test("the CLI refuses a word it does not know with the exit code 2", () => {
  const answer = runCliAnswer(["bogus"], {})

  assert.equal(answer.code, 2)
  assert.equal(answer.out, "")
  assert.match(answer.err, /unknown command: bogus/)
})

test("the CLI answers a missing reference with the exit code 2 and a typed code", () => {
  const answer = runCliAnswer(["check", "--json"], {})

  assert.equal(answer.code, 2)
  assert.equal(answer.err, "")
  const parsed = JSON.parse(answer.out)
  assert.equal(parsed.ok, false)
  assert.equal(parsed.code, "MISSING_REFERENCE")
})
