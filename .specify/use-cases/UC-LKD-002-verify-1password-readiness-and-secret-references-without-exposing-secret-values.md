---
title: "UC-LKD-002 — Verify 1Password readiness and secret references without exposing secret values"
sidebar_position: 2
description: "Report the 1Password CLI availability and the 1Password auth mode, and the resolution status of every secret reference, without printing a resolved secret value."
draft_state: ai-generated
---

# UC-LKD-002 — Verify 1Password readiness and secret references without exposing secret values

> **Status:** Implemented.
>
> **Required by:** [PRQ-LKD-002](../intent/PRQ-LKD-002-agents-and-developers-can-verify-secret-availability-without-exposing-secret-values.md)

- **Primary actor:** the developer. **Supporting actor:** a coding agent running `lockodile doctor` or `lockodile check`.
- **Story:** Before running a batch workflow, a coding agent runs `lockodile doctor --json` and `lockodile check op://Dev/API/token --json`. lockodile reports that the 1Password auth mode is `desktop-or-cli` and that the reference resolves (`ok: true`), without printing the token into the coding agent's context.
- **Trigger:** the developer or the coding agent checks the 1Password readiness or the resolution of a secret reference.
- **Preconditions:** none.
- **Basic flow:**
  1. The developer or the coding agent runs `lockodile doctor [--json]` or `lockodile check <ref> [<ref>...] [--json]`.
  2. `lockodile doctor` reads the 1Password CLI availability and the 1Password auth mode; `lockodile check` resolves every secret reference and reads the resolution status of every secret reference.
  3. WHEN `lockodile doctor --json` or `lockodile check <ref> --json` runs, lockodile shall print the status as JSON on `stdout`. WHEN `lockodile doctor` runs without `--json`, lockodile shall print one summary line about the 1Password CLI. WHEN `lockodile check <ref>` runs without `--json`, lockodile shall print one summary line per secret reference that resolves and the refusal of every secret reference that does not resolve. No output of lockodile carries a resolved secret value. WHEN `lockodile doctor` runs and the 1Password CLI is available with the 1Password auth mode `service-account` or `desktop-or-cli`, lockodile shall leave with the exit code `0`. WHEN `lockodile doctor` runs and the 1Password CLI is unavailable or the 1Password auth mode is `unauthenticated`, lockodile shall leave with the exit code `1`. WHEN `lockodile check` runs and every secret reference resolves, lockodile shall leave with the exit code `0`. WHEN `lockodile check` runs and at least one secret reference does not resolve, lockodile shall leave with the exit code `1`.
- **Alternative flows:**
  - 2a. The 1Password CLI is unavailable, or the 1Password auth mode is `unauthenticated` → lockodile reports the 1Password CLI availability, the 1Password auth mode and the refusal code `OP_UNAVAILABLE` or `OP_AUTH_REQUIRED`, without a secret value, and leaves with the exit code `1`.
  - 2b. At least one secret reference does not resolve → lockodile reports the resolution status of every secret reference and the refusal code of every secret reference that does not resolve, without a secret value, and leaves with the exit code `1`.
  - 2c. `lockodile check` names no secret reference → lockodile leaves with the exit code `2` and the refusal code `MISSING_REFERENCE`.
- **Postconditions:** the developer or the coding agent knows the 1Password CLI availability, the 1Password auth mode and the refusal code of a 1Password CLI that is not ready from `lockodile doctor`, and the resolution status and the refusal code of every secret reference from `lockodile check`; no resolved secret value appears on `stdout` or on `stderr`.
- **Acceptance criteria:** `test/lockodile-doctor.test.ts` covers the 1Password CLI availability, the 1Password auth mode and the refusal code that `lockodile doctor` reports, and the exit code `0` of `lockodile doctor` in each of the two ready auth modes and the exit code `1` in each of the two not-ready auth modes; `test/lockodile.test.ts` covers `check1Password` across all four auth modes (`service-account`, `desktop-or-cli`, `unauthenticated`, `unavailable`), the resolution status and the refusal code that `lockodile check` reports for every secret reference, the exit codes `0`, `1` and `2` of `lockodile check`, and the absence of a resolved secret value on `stdout` and on `stderr`; `test/lockodile-cli.test.ts` covers the resolved secret value as the only output of `lockodile read`.

Covered by SRQ-LKD-001 and SRQ-LKD-004 in [the system requirements](../system-requirements/lockodile.md).
