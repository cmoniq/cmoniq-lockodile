import assert from "node:assert/strict"
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import {
  LockodileError,
  check1Password,
  createSecretResolver,
  isWsl,
  resolveOpBinary,
  resolveSecret,
  resolveSecretMap,
  runCli,
  type OpRunner,
} from "../src/index.js"
import { runCliAnswer } from "./cli-answer.js"
import { makeFakeOpRunner } from "./fake-op-runner.js"

test("isWsl detects WSL via env vars and /proc/version text", () => {
  assert.equal(isWsl({ WSL_DISTRO_NAME: "Ubuntu" }, "Linux generic"), true)
  assert.equal(isWsl({}, "Linux 5.15.0-microsoft-standard-WSL2"), true)
  assert.equal(isWsl({}, "Linux 6.8.0-generic"), false)
})

test("isWsl reads /proc/version when it is given no version of its own", () => {
  const onLinux = process.platform === "linux"
  const expected = onLinux && readFileSync("/proc/version", "utf8").toLowerCase().includes("microsoft")
  assert.equal(isWsl({}), expected)
})

test("resolveOpBinary prefers op.exe on WSL and falls back to op", () => {
  const wslBoth = makeFakeOpRunner({ binaries: ["op.exe", "op"] })
  assert.equal(resolveOpBinary({ wsl: true, run: wslBoth.run, env: {} }), "op.exe")

  const wslOnlyNative = makeFakeOpRunner({ binaries: ["op"] })
  assert.equal(resolveOpBinary({ wsl: true, run: wslOnlyNative.run, env: {} }), "op")

  const linux = makeFakeOpRunner({ binaries: ["op.exe", "op"] })
  assert.equal(resolveOpBinary({ wsl: false, run: linux.run, env: {} }), "op")

  const explicit = makeFakeOpRunner({ binaries: ["/custom/op"] })
  assert.equal(resolveOpBinary({ env: { LOCKODILE_OP_BIN: "/custom/op" }, run: explicit.run }), "/custom/op")
})

test("op:// resolves via 1Password CLI and caches per resolver instance", () => {
  const fake = makeFakeOpRunner({
    binaries: ["op.exe"],
    secrets: { "op://Dev/API/token": "super-secret-value" },
  })
  const resolver = createSecretResolver({ wsl: true, run: fake.run, env: {} })

  assert.equal(resolver.resolve("op://Dev/API/token"), "super-secret-value")
  assert.equal(resolver.resolve("op://Dev/API/token"), "super-secret-value")

  const readCalls = fake.calls.filter((c) => c.args[0] === "read")
  assert.equal(readCalls.length, 1, "second read uses in-memory cache")
  assert.equal(readCalls[0].binary, "op.exe")

  resolver.clearCache()
  assert.equal(resolver.resolve("op://Dev/API/token"), "super-secret-value")
  assert.equal(fake.calls.filter((c) => c.args[0] === "read").length, 2)
})

test("op:// fails cleanly with typed error codes and never leaks values", () => {
  const noOp = makeFakeOpRunner({ binaries: [] })
  assert.throws(
    () => resolveSecret("op://Dev/API/token", { wsl: false, run: noOp.run, env: {} }),
    (err: unknown) => err instanceof LockodileError && err.code === "OP_UNAVAILABLE",
  )

  const unauth = makeFakeOpRunner({ binaries: ["op"], authError: "You are not signed in." })
  assert.throws(
    () => resolveSecret("op://Dev/API/token", { wsl: false, run: unauth.run, env: {} }),
    (err: unknown) => err instanceof LockodileError && err.code === "OP_AUTH_REQUIRED",
  )

  assert.throws(
    () => resolveSecret("op://only-two-parts", { wsl: false, run: unauth.run, env: {} }),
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

test("resolveSecretMap resolves mixed schemes together", () => {
  const dir = mkdtempSync(join(tmpdir(), "lockodile-map-"))
  try {
    const keyFile = join(dir, "local.key")
    writeFileSync(keyFile, "from-file\n")
    chmodSync(keyFile, 0o600)

    const fake = makeFakeOpRunner({
      binaries: ["op"],
      secrets: { "op://Vault/Item/key": "from-op" },
    })

    const resolved = resolveSecretMap(
      {
        OP_KEY: "op://Vault/Item/key",
        ENV_KEY: "env://MY_ENV",
        FILE_KEY: "file://local.key",
      },
      { baseDir: dir, env: { MY_ENV: "from-env" }, wsl: false, run: fake.run, platform: "linux" },
    )

    assert.deepEqual(resolved, {
      OP_KEY: "from-op",
      ENV_KEY: "from-env",
      FILE_KEY: "from-file",
    })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test("check1Password distinguishes desktop/CLI, service-account, unauthenticated, and unavailable", () => {
  const desktop = makeFakeOpRunner({ binaries: ["op"], accountJson: '{"email":"user@example.com"}' })
  assert.deepEqual(check1Password({ wsl: false, run: desktop.run, env: {} }), {
    available: true,
    binary: "op",
    wsl: false,
    authMode: "desktop-or-cli",
    account: "user@example.com",
  })

  const serviceAcct = check1Password({
    wsl: false,
    run: desktop.run,
    env: { OP_SERVICE_ACCOUNT_TOKEN: "ops_token" },
  })
  assert.equal(serviceAcct.authMode, "service-account")

  const unauth = makeFakeOpRunner({ binaries: ["op"], authError: "not signed in" })
  assert.equal(check1Password({ wsl: false, run: unauth.run, env: {} }).authMode, "unauthenticated")

  const missing = makeFakeOpRunner({ binaries: [] })
  assert.equal(check1Password({ wsl: true, run: missing.run, env: {} }).authMode, "unavailable")

  const notJson = makeFakeOpRunner({ binaries: ["op"], accountJson: "not json at all" })
  const withoutAccount = check1Password({ wsl: false, run: notJson.run, env: {} })
  assert.equal(withoutAccount.authMode, "desktop-or-cli")
  assert.equal(withoutAccount.account, undefined)
})

test("a failure of the 1Password CLI that is no error carries the reason as it was", () => {  const run: OpRunner = (binary, args) => {
    if (args[0] === "--version") return "2.30.0\n"
    throw "the CLI is on fire"
  }

  assert.throws(
    () => resolveSecret("op://Dev/App/secret", { wsl: false, run, env: {} }),
    (err: unknown) =>
      err instanceof LockodileError &&
      err.code === "OP_READ_FAILED" &&
      err.message.includes("the CLI is on fire"),
  )
})

test("CLI doctor and check return machine-readable --json without ever printing secret values", () => {
  const fake = makeFakeOpRunner({
    binaries: ["op"],
    secrets: { "op://Dev/App/secret": "TOP_SECRET_DO_NOT_PRINT" },
  })
  const options = { wsl: false, run: fake.run, env: {} }

  const doctor = runCliAnswer(["doctor", "--json"], options)
  assert.equal(doctor.code, 0)
  assert.equal(doctor.err, "")
  const status = JSON.parse(doctor.out)
  assert.equal(status.ok, true)
  assert.equal(status.onepassword.available, true)
  assert.equal(status.onepassword.authMode, "desktop-or-cli")

  const check = runCliAnswer(["check", "op://Dev/App/secret", "--json"], options)
  assert.equal(check.code, 0)
  assert.ok(!check.out.includes("TOP_SECRET_DO_NOT_PRINT"), "check must never print the secret value")
  const parsed = JSON.parse(check.out)
  assert.equal(parsed.ok, true)
  assert.equal(parsed.references.length, 1)
  assert.equal(parsed.references[0].ok, true)
  assert.equal(parsed.references[0].scheme, "op")
  assert.equal(parsed.references[0].ref, "op://Dev/App/secret")
  assert.equal(parsed.references[0].bytes, Buffer.byteLength("TOP_SECRET_DO_NOT_PRINT", "utf8"))

  const read = runCliAnswer(["read", "op://Dev/App/secret"], options)
  assert.equal(read.code, 0)
  assert.equal(read.out, "TOP_SECRET_DO_NOT_PRINT\n")
})

test("the CLI checks every reference and leaves with 1 when one of them fails to resolve", () => {
  let out = ""
  let err = ""
  const code = runCli(["check", "env://LOCKODILE_FIRST", "env://LOCKODILE_ABSENT", "--json"], {
    stdout: (s) => { out += s },
    stderr: (s) => { err += s },
    resolverOptions: { env: { LOCKODILE_FIRST: "first-value" } },
  })

  assert.equal(code, 1)
  assert.equal(err, "")
  const parsed = JSON.parse(out)
  assert.equal(parsed.ok, false)
  assert.equal(parsed.references.length, 2)
  assert.equal(parsed.references[0].ok, true)
  assert.equal(parsed.references[0].scheme, "env")
  assert.equal(parsed.references[1].ok, false)
  assert.equal(parsed.references[1].code, "ENV_MISSING")
  assert.equal(parsed.references[1].ref, "env://LOCKODILE_ABSENT")
  assert.ok(!out.includes("first-value"), "check must never print the secret value")
})

test("the CLI refuses a word it does not know with the exit code 2", () => {
  let out = ""
  let err = ""
  const code = runCli(["bogus"], {
    stdout: (s) => { out += s },
    stderr: (s) => { err += s },
  })

  assert.equal(code, 2)
  assert.equal(out, "")
  assert.match(err, /unknown command: bogus/)
})

test("the CLI answers a missing reference with the exit code 2 and a typed code", () => {
  let out = ""
  let err = ""
  const code = runCli(["check", "--json"], {
    stdout: (s) => { out += s },
    stderr: (s) => { err += s },
  })

  assert.equal(code, 2)
  assert.equal(err, "")
  const answer = JSON.parse(out)
  assert.equal(answer.ok, false)
  assert.equal(answer.code, "MISSING_REFERENCE")
})
