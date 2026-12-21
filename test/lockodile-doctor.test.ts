/**
 * The contract of the doctor of lockodile.
 *
 * The doctor answers whether the 1Password CLI can read a secret - the availability of the CLI,
 * the auth mode, the refusal code of a CLI that is not ready, and the exit code of every auth
 * mode. The tests read the answer of the command line, never the internals of the command.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { runCliAnswer } from "./cli-answer.js"
import { makeFakeOpRunner } from "./fake-op-runner.js"

test("CLI doctor --json reports the auth mode of a 1Password CLI that is not signed in", () => {
  const unauth = makeFakeOpRunner({ binaries: ["op"], authError: "You are not signed in." })
  const answer = runCliAnswer(["doctor", "--json"], { wsl: false, run: unauth.run, env: {} })

  assert.equal(answer.code, 1)
  assert.equal(answer.err, "")
  const status = JSON.parse(answer.out)
  assert.equal(status.ok, false)
  assert.equal(status.code, "OP_AUTH_REQUIRED")
  assert.equal(status.onepassword.available, true)
  assert.equal(status.onepassword.authMode, "unauthenticated")
})

test("CLI doctor --json reports a 1Password CLI that is not installed as unavailable", () => {
  const missing = makeFakeOpRunner({ binaries: [] })
  const answer = runCliAnswer(["doctor", "--json"], { wsl: false, run: missing.run, env: {} })

  assert.equal(answer.code, 1)
  assert.equal(answer.err, "")
  const status = JSON.parse(answer.out)
  assert.equal(status.ok, false)
  assert.equal(status.code, "OP_UNAVAILABLE")
  assert.equal(status.onepassword.available, false)
  assert.equal(status.onepassword.authMode, "unavailable")
})

test("CLI doctor leaves with 0 in the ready auth mode of a service account", () => {
  const serviceAccount = makeFakeOpRunner({ binaries: ["op"] })
  const answer = runCliAnswer(["doctor", "--json"], {
    wsl: false,
    run: serviceAccount.run,
    env: { OP_SERVICE_ACCOUNT_TOKEN: "ops_token" },
  })

  assert.equal(answer.code, 0)
  assert.equal(answer.err, "")
  const status = JSON.parse(answer.out)
  assert.equal(status.ok, true)
  assert.equal(status.onepassword.authMode, "service-account")
  assert.equal(status.code, undefined, "a ready state carries no refusal code")
})

test("CLI doctor names the availability and the auth mode in its summary line", () => {
  const desktop = makeFakeOpRunner({ binaries: ["op"] })
  const ready = runCliAnswer(["doctor"], { wsl: false, run: desktop.run, env: {} })
  assert.equal(ready.code, 0)
  assert.equal(ready.err, "")
  assert.match(ready.out, /available=true auth=desktop-or-cli binary=op/)

  const unauth = makeFakeOpRunner({ binaries: ["op"], authError: "You are not signed in." })
  const notReady = runCliAnswer(["doctor"], { wsl: false, run: unauth.run, env: {} })
  assert.equal(notReady.code, 1)
  assert.equal(notReady.out, "")
  assert.match(notReady.err, /ERROR \[OP_AUTH_REQUIRED\]: the 1Password CLI is not ready/)
  assert.match(notReady.err, /available=true auth=unauthenticated binary=op/)
  assert.match(notReady.err, /is not signed in/)
})
