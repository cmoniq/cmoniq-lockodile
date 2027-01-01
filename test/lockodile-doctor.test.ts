/**
 * The contract of the doctor of lockodile.
 *
 * The doctor answers whether the SOPS CLI is installed and ready to decrypt references - its
 * availability, resolved binary, parsed version, refusal code when unavailable, and exit code.
 * The tests read the answer of the command line, never the internals of the command.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { runCliAnswer } from "./cli-answer.js"
import { makeFakeSopsRunner } from "./fake-sops-runner.js"

test("CLI doctor --json reports a ready SOPS CLI with exit code 0 and no refusal code", () => {
  const ready = makeFakeSopsRunner({ binaries: ["sops"], versionOutput: "sops 3.13.3 (latest)\n" })
  const answer = runCliAnswer(["doctor", "--json"], { run: ready.run, env: {} })

  assert.equal(answer.code, 0)
  assert.equal(answer.err, "")
  const status = JSON.parse(answer.out)
  assert.equal(status.ok, true)
  assert.equal(status.code, undefined, "a ready state carries no refusal code")
  assert.equal(status.sops.available, true)
  assert.equal(status.sops.binary, "sops")
  assert.equal(status.sops.version, "3.13.3")
})

test("CLI doctor --json reports an uninstalled SOPS CLI as SOPS_UNAVAILABLE with exit code 1", () => {
  const missing = makeFakeSopsRunner({ binaries: [] })
  const answer = runCliAnswer(["doctor", "--json"], { run: missing.run, env: {} })

  assert.equal(answer.code, 1)
  assert.equal(answer.err, "")
  const status = JSON.parse(answer.out)
  assert.equal(status.ok, false)
  assert.equal(status.code, "SOPS_UNAVAILABLE")
  assert.equal(status.sops.available, false)
  assert.equal(status.sops.binary, null)
})

test("CLI doctor honors LOCKODILE_SOPS_BIN override", () => {
  const custom = makeFakeSopsRunner({ binaries: ["/opt/bin/sops"], versionOutput: "sops 3.10.0" })
  const answer = runCliAnswer(["doctor", "--json"], {
    run: custom.run,
    env: { LOCKODILE_SOPS_BIN: "/opt/bin/sops" },
  })

  assert.equal(answer.code, 0)
  assert.equal(answer.err, "")
  const status = JSON.parse(answer.out)
  assert.equal(status.ok, true)
  assert.equal(status.sops.binary, "/opt/bin/sops")
  assert.equal(status.sops.version, "3.10.0")
})

test("WF-LKD-01: CLI doctor prints one summary line when ready and ERROR [SOPS_UNAVAILABLE] when not", () => {
  const readyRunner = makeFakeSopsRunner({ binaries: ["sops"], versionOutput: "sops 3.13.3" })
  const ready = runCliAnswer(["doctor"], { run: readyRunner.run, env: {} })
  assert.equal(ready.code, 0)
  assert.equal(ready.err, "")
  assert.match(ready.out, /SOPS ready: available=true binary=sops version=3\.13\.3/)

  const missingRunner = makeFakeSopsRunner({ binaries: [] })
  const notReady = runCliAnswer(["doctor"], { run: missingRunner.run, env: {} })
  assert.equal(notReady.code, 1)
  assert.equal(notReady.out, "")
  assert.match(notReady.err, /ERROR \[SOPS_UNAVAILABLE\]: the SOPS CLI is not ready/)
  assert.match(notReady.err, /available=false binary=none/)
})
