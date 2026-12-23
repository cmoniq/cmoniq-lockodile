/**
 * Tests for SOPS CLI availability classification and stderr secret redaction (SRQ-LKD-005).
 */
import assert from "node:assert/strict"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { LockodileError, checkSops, resolveSecret } from "../src/index.js"
import { makeFakeSopsRunner } from "./fake-sops-runner.js"

function withTempDir(fn: (dir: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), "lockodile-sops-err-"))
  try {
    fn(dir)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

test("checkSops maps ENOENT to SOPS_UNAVAILABLE and non-ENOENT --version failures to SOPS_READ_FAILED", () => {
  const missing = checkSops({ env: {}, run: makeFakeSopsRunner({ binaries: [] }).run })
  assert.equal(missing.available, false)
  assert.equal(missing.binary, null)
  assert.equal(missing.code, "SOPS_UNAVAILABLE")

  const eaccesRunner = makeFakeSopsRunner({
    versionError: { code: "EACCES", stderr: "permission denied", message: "spawn sops EACCES" },
  })
  const eacces = checkSops({ env: {}, run: eaccesRunner.run })
  assert.equal(eacces.available, false)
  assert.equal(eacces.binary, null)
  assert.equal(eacces.code, "SOPS_READ_FAILED")
  assert.match(eacces.error ?? "", /permission denied/)

  withTempDir((dir) => {
    const encFile = join(dir, "item.enc")
    writeFileSync(encFile, "sops-placeholder\n")
    assert.throws(
      () => resolveSecret(`sops://${encFile}`, { env: {}, run: eaccesRunner.run }),
      (err: unknown) => err instanceof LockodileError && err.code === "SOPS_READ_FAILED",
    )
  })
})

test("extractStderr scrubs secret material from SOPS_KEY_MISSING, SOPS_READ_FAILED, and checkSops diagnostics", () => {
  withTempDir((dir) => {
    const encFile = join(dir, "item.enc")
    writeFileSync(encFile, "sops-placeholder\n")

    const ageSecret = "AGE-SECRET-" + "KEY-1QQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQ"
    const bearerSecret = "BearerSuperSecretValue998877"
    const apiSecret = "sk-" + "syntheticSecretValue1234567890"
    const envSecret = "super_secret_env_token_42"
    const urlSecret = "hunter2urlpass"
    const pemHeader = "-----BEGIN " + "PRIVATE KEY-----"
    const pemFooter = "-----END " + "PRIVATE KEY-----"

    const keyMissingWithSecret = makeFakeSopsRunner({
      error: {
        stderr: `Failed to get the data key: invalid identity ${ageSecret} for ${["https://user", `${urlSecret}@host/vault`].join(":")}`,
      },
    })
    assert.throws(
      () => resolveSecret(`sops://${encFile}`, { env: {}, run: keyMissingWithSecret.run }),
      (err: unknown) =>
        err instanceof LockodileError &&
        err.code === "SOPS_KEY_MISSING" &&
        !err.message.includes(ageSecret) &&
        !err.message.includes(urlSecret) &&
        err.message.includes("[REDACTED]"),
    )

    const authHeader = ["Authorization", `Bearer ${bearerSecret}`].join(": ")
    const readFailedWithSecretStderr = makeFakeSopsRunner({
      error: {
        stderr: `parse failed near RATTORNEY_API_TOKEN=${envSecret} and ${authHeader} and ${apiSecret}`,
      },
    })
    assert.throws(
      () => resolveSecret(`sops://${encFile}`, { env: {}, run: readFailedWithSecretStderr.run }),
      (err: unknown) =>
        err instanceof LockodileError &&
        err.code === "SOPS_READ_FAILED" &&
        !err.message.includes(envSecret) &&
        !err.message.includes(bearerSecret) &&
        !err.message.includes(apiSecret) &&
        err.message.includes("[REDACTED]"),
    )

    const passAssign = ["password", envSecret].join("=")
    const readFailedWithSecretMessage = makeFakeSopsRunner({
      error: {
        stderr: "",
        message: `Command failed: ${passAssign} ${pemHeader}\nMIIE_SECRET_BODY\n${pemFooter}`,
      },
    })
    assert.throws(
      () => resolveSecret(`sops://${encFile}`, { env: {}, run: readFailedWithSecretMessage.run }),
      (err: unknown) =>
        err instanceof LockodileError &&
        err.code === "SOPS_READ_FAILED" &&
        !err.message.includes(envSecret) &&
        !err.message.includes("MIIE_SECRET_BODY") &&
        err.message.includes("[REDACTED]"),
    )

    const tokAssign = ["token", envSecret].join("=")
    const versionWithSecret = checkSops({
      env: {},
      run: makeFakeSopsRunner({
        versionError: { code: "EPERM", stderr: `config leak: ${tokAssign}` },
      }).run,
    })
    assert.equal(versionWithSecret.code, "SOPS_READ_FAILED")
    assert.ok(!(versionWithSecret.error ?? "").includes(envSecret))
    assert.ok((versionWithSecret.error ?? "").includes("[REDACTED]"))
  })
})
