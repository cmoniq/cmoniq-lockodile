---
title: "PRQ-LKD-002 — Agents and developers can verify secret availability without exposing secret values"
sidebar_position: 2
description: "lockodile doctor reports the SOPS CLI availability, resolved binary, version, and refusal code when unavailable, lockodile check reports the resolution status and the refusal code of every secret reference, and no output of lockodile prints a resolved secret value."
draft_state: ai-generated
---

# PRQ-LKD-002 — Agents and developers can verify secret availability without exposing secret values

> **Vision:** [VIS-LKD-001](../vision/VIS-LKD-001-secret-free-configuration-through-explicit-references.md)

## Statement

WHEN lockodile runs `doctor`, lockodile shall report the SOPS CLI availability, resolved binary, and version (or refusal code `SOPS_UNAVAILABLE` when unavailable). WHEN lockodile runs `check`, lockodile shall report the resolution status of every secret reference and, for every secret reference that does not resolve, the refusal code. WHEN lockodile emits an error message, lockodile shall include the refusal code and no resolved secret value.

## Rationale

Coding agents frequently need to verify SOPS CLI readiness and the resolution of a configured secret reference before starting a task, without pulling secret values into coding-agent context windows or log archives.

## Scope

**In scope:** `lockodile doctor [--json]` and `lockodile check <ref> [<ref>...] [--json]` (plus `lockodile read <ref>` for scripts that intentionally need the raw value).

**Absolute prohibition:** no output of lockodile and no refusal of lockodile includes a resolved secret value.

**Not in scope:** redacting arbitrary third-party logs (`redactor`).

## Success evidence

`test/lockodile-doctor.test.ts` verifies that `doctor` reports SOPS CLI availability, binary, version, and the `SOPS_UNAVAILABLE` refusal code when unavailable, exiting `0` when ready and `1` when unavailable; `test/lockodile.test.ts` verifies that `check` reports the resolution status and the refusal code of every secret reference, that `check` leaves with the exit codes `0`, `1` and `2`, and that no output of lockodile contains a resolved secret value.

See [UC-LKD-002](../use-cases/UC-LKD-002-verify-sops-readiness-and-secret-references-without-exposing-secret-values.md).
