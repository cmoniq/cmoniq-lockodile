# lockodile — Workflows

The job of an agent with lockodile: know that a secret is ready without ever seeing its value.

---

## `WF-LKD-01` — Check that a secret is ready without showing it

- **Kind:** `agent`
- **Traces to:** `UC-LKD-002`
- **Actor & surfaces:** Agent · `lockodile` CLI, configuration of the tool that needs the secret
- **Trigger:** A tool needs a secret, or reports that a secret is missing
- **Interaction budget:** `2` commands
- **Success criterion:** `lockodile check` exits `0`, and no secret value stands in the session
- **Proof:** `test/lockodile-cli.test.ts` (`WF-LKD-01`), `test/lockodile-doctor.test.ts` (`WF-LKD-01`), `test/lockodile-refusals.test.ts` (`WF-LKD-01`). No test covers Step 3.

| Step | Surface | Action | State & Output | Next |
|---|---|---|---|---|
| 1 | CLI | For a `sops://` reference, run `lockodile doctor` | Exit `0` and the SOPS CLI that is used | Step 2 |
| 2 | CLI | Run `lockodile check <ref>`, with several references at once if needed | The status of each reference, never its value | Step 3 |
| 3 | Configuration | Give the tool the reference, not the value; never run `lockodile read` in a session | The tool resolves the secret itself | Done |

- **Recovery & edge branches:**
  - **SOPS CLI not found:** `doctor` exits `1` with `SOPS_UNAVAILABLE` → install it, then rejoin Step 1.
  - **Others can read the file:** `FILE_INSECURE` names the `chmod 600` command → run it, then rejoin Step 2.
  - **Variable or file missing:** the refusal names it → ask the developer to provide it, then rejoin Step 2.
  - **No key can decrypt the file:** `SOPS_KEY_MISSING` → ask the developer for access, clean end.
