/**
 * Tests for the SOPS backend (`sops://<path>` and `sops://<path>#<key>`, SRQ-LKD-005).
 */
import test from "node:test"
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import { join } from "node:path"
import {
  LockodileError,
  checkSops,
  createSecretResolver,
  formatSopsExtract,
  parseSopsReference,
  resolveSecret,
  resolveSopsBinary,
} from "../src/index.js"
import { runCliAnswer } from "./cli-answer.js"
import { makeFakeSopsRunner } from "./fake-sops-runner.js"
import { refusalOf } from "./refusal-of.js"

function withTempDir(fn: (dir: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), "lockodile-sops-"))
  try {
    fn(dir)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

test("parseSopsReference and formatSopsExtract handle whole files and dot-separated keys", () => {
  assert.deepEqual(parseSopsReference("sops://secrets/api.enc"), { rawPath: "secrets/api.enc" })
  assert.deepEqual(parseSopsReference("sops://secrets/stack.enc.env#RATTORNEY_API_TOKEN"), {
    rawPath: "secrets/stack.enc.env",
    key: "RATTORNEY_API_TOKEN",
  })
  assert.equal(formatSopsExtract("RATTORNEY_API_TOKEN"), '["RATTORNEY_API_TOKEN"]')
  assert.equal(formatSopsExtract("api.minimax.token"), '["api"]["minimax"]["token"]')
})

test("invalid sops:// references fail with INVALID_REFERENCE", () => {
  for (const bad of ["sops://", "sops://#key", "sops://a.yaml#", "sops://a.yaml#a..b", "sops://a.yaml#.a", "env://TOKEN", "file:///tmp/secret", "bare-secret-value"]) {
    assert.throws(
      () => parseSopsReference(bad),
      (err: unknown) => err instanceof LockodileError && err.code === "INVALID_REFERENCE",
    )
  }
})

test("checkSops preserves host PATH when options.env omits PATH, while honoring explicit empty PATH", () => {
  let seenEnv: NodeJS.ProcessEnv | undefined
  checkSops({
    env: { LOCKODILE_SOPS_BIN: "sops" },
    run: (_bin, _args, env) => {
      seenEnv = env
      return "sops 3.13.3\n"
    },
  })
  assert.equal(seenEnv?.PATH, process.env.PATH)

  let explicitEmptyEnv: NodeJS.ProcessEnv | undefined
  checkSops({
    env: { PATH: "" },
    run: (_bin, _args, env) => {
      explicitEmptyEnv = env
      return "sops 3.13.3\n"
    },
  })
  assert.equal(explicitEmptyEnv?.PATH, "")
})

test("resolveSopsBinary respects sopsBin > LOCKODILE_SOPS_BIN > sops precedence", () => {
  const fake = makeFakeSopsRunner({ binaries: ["/custom/sops", "/env/sops", "sops"] })
  assert.equal(
    resolveSopsBinary({ sopsBin: "/custom/sops", env: { LOCKODILE_SOPS_BIN: "/env/sops" }, run: fake.run }),
    "/custom/sops",
  )
  assert.equal(
    resolveSopsBinary({ env: { LOCKODILE_SOPS_BIN: "/env/sops" }, run: fake.run }),
    "/env/sops",
  )
  assert.equal(resolveSopsBinary({ env: {}, run: fake.run }), "sops")
})

test("sops:// decrypts whole files, extracts structured keys, and caches per resolver instance", () => {
  withTempDir((dir) => {
    const encFile = join(dir, "secrets.enc.yaml")
    writeFileSync(encFile, "sops-placeholder\n")
    const fake = makeFakeSopsRunner({
      outputs: {
        [`--decrypt ${encFile}`]: "whole-secret-value\r\n",
        [`--decrypt --extract ["api"]["token"] ${encFile}`]: "nested-secret-value\n",
      },
    })

    const resolver = createSecretResolver({ baseDir: dir, run: fake.run, env: {} })
    assert.equal(resolver.resolve("sops://secrets.enc.yaml"), "whole-secret-value")
    assert.equal(resolver.resolve("sops://secrets.enc.yaml"), "whole-secret-value")
    assert.equal(resolver.resolve("sops://secrets.enc.yaml#api.token"), "nested-secret-value")

    const decryptCallsBefore = fake.calls.filter((c) => c.args[0] === "--decrypt").length
    assert.equal(decryptCallsBefore, 2, "repeated reads hit the per-resolver cache")

    resolver.clearCache()
    assert.equal(resolver.resolve("sops://secrets.enc.yaml"), "whole-secret-value")
    const decryptCallsAfter = fake.calls.filter((c) => c.args[0] === "--decrypt").length
    assert.equal(decryptCallsAfter, 3, "clearCache forces fresh decryption")
  })
})

test("sops:// expands a leading tilde to the home directory", () => {
  const missing = join(homedir(), ".lockodile-does-not-exist.enc")
  assert.throws(
    () => resolveSecret("sops://~/.lockodile-does-not-exist.enc", { env: {}, run: makeFakeSopsRunner({}).run }),
    (err: unknown) =>
      err instanceof LockodileError &&
      err.code === "FILE_MISSING" &&
      err.message.includes(missing),
  )
})

test("sops:// fails cleanly with FILE_MISSING, SOPS_UNAVAILABLE, SOPS_KEY_MISSING, and SOPS_READ_FAILED without leaking stdout", () => {
  withTempDir((dir) => {
    const existing = join(dir, "item.enc")
    writeFileSync(existing, "sops-placeholder\n")

    assert.throws(
      () => resolveSecret(`sops://${join(dir, "absent.enc")}`, { run: makeFakeSopsRunner({}).run }),
      (err: unknown) => err instanceof LockodileError && err.code === "FILE_MISSING",
    )

    assert.throws(
      () => resolveSecret(`sops://${existing}`, { run: makeFakeSopsRunner({ binaries: [] }).run }),
      (err: unknown) => err instanceof LockodileError && err.code === "SOPS_UNAVAILABLE",
    )

    const leaked = "NEVER_LEAK_THIS_SECRET_42"
    const keyMissing = makeFakeSopsRunner({
      error: {
        stderr: "Failed to get the data key required to decrypt the SOPS file.",
        stdout: leaked,
      },
    })
    assert.throws(
      () => resolveSecret(`sops://${existing}`, { run: keyMissing.run }),
      (err: unknown) =>
        err instanceof LockodileError &&
        err.code === "SOPS_KEY_MISSING" &&
        !err.message.includes(leaked),
    )

    const readFailed = makeFakeSopsRunner({
      error: {
        stderr: 'could not find key "missing" in document',
        stdout: leaked,
      },
    })
    assert.throws(
      () => resolveSecret(`sops://${existing}#missing`, { run: readFailed.run }),
      (err: unknown) =>
        err instanceof LockodileError &&
        err.code === "SOPS_READ_FAILED" &&
        !err.message.includes(leaked),
    )
  })
})

test("the refusal of a malformed sops:// reference names the syntax and the way out", () => {
  const refusal = refusalOf(() => parseSopsReference("sops://a.yaml#a..b"))

  assert.equal(refusal.code, "INVALID_REFERENCE")
  assert.deepEqual(refusal.lines, [
    'ERROR [INVALID_REFERENCE]: the secret reference "sops://a.yaml#a..b" was not resolved.',
    "A sops:// reference names a nonempty file path and an optional #key fragment with nonempty dot-separated segments: sops://<path> or sops://<path>#<key>.",
    "Run: lockodile --help",
    "Rule: SRQ-LKD-001 (only the explicit schemes sops://, env:// and file:// are resolved).",
  ])
})

test("the refusal of a missing SOPS CLI names the binary and the way out", () => {
  withTempDir((dir) => {
    const encFile = join(dir, "item.enc")
    writeFileSync(encFile, "sops-placeholder\n")

    const refusal = refusalOf(() =>
      resolveSecret(`sops://${encFile}`, { env: {}, run: makeFakeSopsRunner({ binaries: [] }).run }),
    )

    assert.equal(refusal.code, "SOPS_UNAVAILABLE")
    assert.deepEqual(refusal.lines, [
      `ERROR [SOPS_UNAVAILABLE]: the secret reference "sops://${encFile}" was not resolved.`,
      "The SOPS CLI (sops) is not installed on this machine.",
      "Install the SOPS CLI, then:",
      `Run: lockodile check sops://${encFile}`,
      "Rule: SRQ-LKD-005 (a sops:// reference is decrypted by the SOPS CLI without a shell).",
    ])
  })
})

test("the refusal of a file that no key can decrypt names the key and the way out", () => {
  withTempDir((dir) => {
    const encFile = join(dir, "item.enc")
    writeFileSync(encFile, "sops-placeholder\n")

    const fake = makeFakeSopsRunner({
      error: { stderr: "Failed to get the data key required to decrypt the SOPS file." },
    })
    const refusal = refusalOf(() => resolveSecret(`sops://${encFile}`, { env: {}, run: fake.run }))

    assert.equal(refusal.code, "SOPS_KEY_MISSING")
    assert.deepEqual(refusal.lines, [
      `ERROR [SOPS_KEY_MISSING]: the secret reference "sops://${encFile}" was not decrypted.`,
      "The SOPS CLI (sops) found no matching decryption key: Failed to get the data key required to decrypt the SOPS file.",
      "Ensure your age private key is at ~/.config/sops/age/keys.txt (or set SOPS_AGE_KEY_FILE), then:",
      `Run: lockodile check sops://${encFile}`,
      "Rule: SRQ-LKD-005 (a sops:// reference is decrypted by the SOPS CLI without a shell).",
    ])
  })
})

test("the refusal of a file the SOPS CLI cannot read names the cause and the way out", () => {
  withTempDir((dir) => {
    const encFile = join(dir, "item.enc")
    writeFileSync(encFile, "sops-placeholder\n")

    const fake = makeFakeSopsRunner({
      error: { stderr: 'could not find key "missing" in document' },
    })
    const refusal = refusalOf(() => resolveSecret(`sops://${encFile}#missing`, { env: {}, run: fake.run }))

    assert.equal(refusal.code, "SOPS_READ_FAILED")
    assert.deepEqual(refusal.lines, [
      `ERROR [SOPS_READ_FAILED]: the secret reference "sops://${encFile}#missing" was not decrypted.`,
      'The SOPS CLI (sops) failed to read the reference: could not find key "missing" in document',
      "Verify the encrypted file and optional #key path, then:",
      `Run: lockodile check sops://${encFile}#missing`,
      "Rule: SRQ-LKD-005 (a sops:// reference is decrypted by the SOPS CLI without a shell).",
    ])
  })
})

test("CLI check --json and read work on sops:// references without leaking secret values", () => {
  withTempDir((dir) => {
    const encFile = join(dir, "api.enc")
    writeFileSync(encFile, "sops-placeholder\n")
    const secretValue = "sops-cli-secret-9991"
    const fake = makeFakeSopsRunner({
      outputs: { [`--decrypt ${encFile}`]: `${secretValue}\n` },
    })

    const checked = runCliAnswer(["check", `sops://${encFile}`, "--json"], { run: fake.run, env: {} })
    assert.equal(checked.code, 0)
    assert.equal(checked.err, "")
    assert.ok(!checked.out.includes(secretValue), "check --json never prints secret values")
    const parsed = JSON.parse(checked.out)
    assert.equal(parsed.ok, true)
    assert.equal(parsed.references[0].scheme, "sops")
    assert.equal(parsed.references[0].bytes, Buffer.byteLength(secretValue, "utf8"))

    const read = runCliAnswer(["read", `sops://${encFile}`], { run: fake.run, env: {} })
    assert.equal(read.code, 0)
    assert.equal(read.err, "")
    assert.equal(read.out, `${secretValue}\n`)
  })
})

function hasRealSopsAndAge(): boolean {
  try {
    execFileSync("sops", ["--version"], { stdio: "ignore" })
    execFileSync("age-keygen", ["--version"], { stdio: "ignore" })
    return true
  } catch {
    return false
  }
}

test(
  "end-to-end decryption with real sops and age covers binary, dotenv, yaml, and missing key refusal",
  { skip: hasRealSopsAndAge() ? false : "sops and age-keygen are not installed" },
  () => {
    withTempDir((dir) => {
      const keyFile = join(dir, "keys.txt")
      execFileSync("age-keygen", ["-o", keyFile], { stdio: "ignore" })
      const pubKey = execFileSync("age-keygen", ["-y", keyFile], { encoding: "utf8" }).trim()

      const rawPlain = join(dir, "api.key")
      const rawEnc = join(dir, "api.key.enc")
      writeFileSync(rawPlain, "real-binary-secret-value\n")
      execFileSync("sops", [
        "--encrypt",
        "--age",
        pubKey,
        "--input-type",
        "binary",
        "--output-type",
        "binary",
        "--output",
        rawEnc,
        rawPlain,
      ])

      const envPlain = join(dir, "stack.env")
      const envEnc = join(dir, "stack.enc.env")
      writeFileSync(envPlain, "RATTORNEY_API_TOKEN=real-env-secret\nOTHER=ignored\n")
      execFileSync("sops", [
        "--encrypt",
        "--age",
        pubKey,
        "--input-type",
        "dotenv",
        "--output-type",
        "dotenv",
        "--output",
        envEnc,
        envPlain,
      ])

      const yamlPlain = join(dir, "nested.yaml")
      const yamlEnc = join(dir, "nested.enc.yaml")
      writeFileSync(yamlPlain, "api:\n  token: real-yaml-secret\n")
      execFileSync("sops", ["--encrypt", "--age", pubKey, "--output", yamlEnc, yamlPlain])

      const envWithKey = { ...process.env, SOPS_AGE_KEY_FILE: keyFile }
      assert.equal(resolveSecret(`sops://${rawEnc}`, { env: envWithKey }), "real-binary-secret-value")
      assert.equal(
        resolveSecret(`sops://${envEnc}#RATTORNEY_API_TOKEN`, { env: envWithKey }),
        "real-env-secret",
      )
      assert.equal(resolveSecret(`sops://${yamlEnc}#api.token`, { env: envWithKey }), "real-yaml-secret")

      const envWithoutKey = { ...process.env, SOPS_AGE_KEY_FILE: join(dir, "missing-keys.txt") }
      assert.throws(
        () => resolveSecret(`sops://${yamlEnc}#api.token`, { env: envWithoutKey }),
        (err: unknown) => err instanceof LockodileError && err.code === "SOPS_KEY_MISSING",
      )
    })
  },
)
