/**
 * Tests for the SOPS backend (`sops://<path>` and `sops://<path>#<key>`, SRQ-LKD-005).
 */
import test from "node:test"
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  LockodileError,
  createSecretResolver,
  formatSopsExtract,
  parseSopsReference,
  resolveSecret,
  resolveSopsBinary,
  type OpRunner,
} from "../src/index.js"
import { runCliAnswer } from "./cli-answer.js"

function withTempDir(fn: (dir: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), "lockodile-sops-"))
  try {
    fn(dir)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

function makeFakeSopsRunner(config: {
  binaries?: readonly string[]
  outputs?: Readonly<Record<string, string>>
  error?: { stderr?: string; stdout?: string; message?: string }
}): { calls: Array<{ binary: string; args: readonly string[] }>; run: OpRunner } {
  const binaries = new Set(config.binaries ?? ["sops"])
  const calls: Array<{ binary: string; args: readonly string[] }> = []
  const run: OpRunner = (binary, args) => {
    calls.push({ binary, args })
    if (!binaries.has(binary)) {
      throw Object.assign(new Error(`spawn ${binary} ENOENT`), { stderr: "" })
    }
    if (args[0] === "--version") return "sops 3.13.3"
    if (config.error) {
      throw Object.assign(new Error(config.error.message ?? "sops failed"), {
        stderr: config.error.stderr ?? "",
        stdout: config.error.stdout ?? "",
      })
    }
    const key = args.join(" ")
    if (config.outputs && key in config.outputs) return config.outputs[key]!
    return "decrypted-value\n"
  }
  return { calls, run }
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
  for (const bad of ["sops://", "sops://#key", "sops://a.yaml#", "sops://a.yaml#a..b", "sops://a.yaml#.a"]) {
    assert.throws(
      () => parseSopsReference(bad),
      (err: unknown) => err instanceof LockodileError && err.code === "INVALID_REFERENCE",
    )
  }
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
  { skip: !hasRealSopsAndAge() },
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
