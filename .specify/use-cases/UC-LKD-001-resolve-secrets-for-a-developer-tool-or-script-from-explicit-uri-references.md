---
title: "UC-LKD-001 — Resolve secrets for a developer tool or script from explicit URI references"
sidebar_position: 1
description: "Resolve sops://, env://, and file:// secret references for developer tools and scripts."
draft_state: ai-generated
---

# UC-LKD-001 — Resolve secrets for a developer tool or script from explicit URI references

> **Status:** Implemented.
>
> **Required by:** [PRQ-LKD-001](../intent/PRQ-LKD-001-developer-tools-and-scripts-resolve-secrets-from-explicit-references.md)

- **Primary actor:** the developer. **Supporting actor:** a Cmoniq tool importing `@cmoniq/cmoniq-lockodile` or a shell script running `lockodile read <ref>`.
- **Story:** `quotapus` loads the provider configuration of `quotapus` containing `sops://~/secrets/api.enc.yaml#minimax.key` and `env://OPENROUTER_KEY`. `quotapus` passes the map to `resolveSecretMap`; lockodile decrypts the SOPS reference at most once per resolver instance until the caller calls `clearCache()` on that resolver, reads the environment variable, and returns the resolved values.
- **Trigger:** a tool or script needs to resolve one or more secret references.
- **Preconditions:** lockodile can access the referenced SOPS CLI and encrypted file, process environment variable, or POSIX file.
- **Basic flow:**
  1. The caller invokes lockodile (`resolveSecret`, `createSecretResolver().resolve`, `resolveSecretMap`, `lockodile read <ref>`, or `lockodile check <ref> [<ref>...]`).
  2. lockodile validates the explicit scheme (`sops://`, `env://`, or `file://`) and resolves the value from the matching backend.
  3. lockodile returns the resolved secret value, prints the resolved secret value to stdout for `lockodile read`, or reports whether every secret reference resolves without the resolved secret value for `lockodile check`.
- **Alternative flows:**
  - 2a. The reference names no scheme lockodile accepts, or names a target that breaks the syntax of its scheme → lockodile refuses with `INVALID_REFERENCE`.
  - 2b. A `file://` target is missing → lockodile refuses with `FILE_MISSING`; lockodile cannot inspect or read a `file://` target → lockodile refuses with `FILE_UNREADABLE`; a `file://` target is readable by group or others on POSIX → lockodile refuses with `FILE_INSECURE` unless the caller disables the permission enforcement.
  - 2c. An `env://` variable is missing or empty → lockodile refuses with `ENV_MISSING`; a `sops://` reference fails → lockodile refuses with `FILE_MISSING`, `SOPS_UNAVAILABLE`, `SOPS_KEY_MISSING` or `SOPS_READ_FAILED` and without leaking any secret value.
- **Postconditions:** for a successfully resolved `env://` reference, lockodile shall return the resolved value unchanged; for a successfully resolved `file://` or `sops://` reference, lockodile shall return the content after removing one trailing line ending; for a failed reference, lockodile shall refuse the call with a refusal code and without a secret value.
- **Acceptance criteria:** `test/lockodile.test.ts` covers `env://` resolution and the `ENV_MISSING` refusal, `file://` `chmod 600` enforcement and the `FILE_INSECURE` refusal, the `FILE_MISSING` refusal, relative paths, the expansion of `~` and `~/`, the removal of one trailing line ending, `resolveSecretMap`, and the refusal codes of every failed reference without a secret value; `test/sops.test.ts` covers `sops://` resolution, caching, and refusals; `test/lockodile-refusals.test.ts` covers the message text of every refusal of the resolver.

Covered by SRQ-LKD-001, SRQ-LKD-003, SRQ-LKD-004, and SRQ-LKD-005 in [the system requirements](../system-requirements/lockodile.md).
