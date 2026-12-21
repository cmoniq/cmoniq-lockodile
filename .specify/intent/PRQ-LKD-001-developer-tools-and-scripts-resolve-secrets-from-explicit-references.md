---
title: "PRQ-LKD-001 — Developer tools and scripts resolve secrets from explicit references without storing plaintext secrets in config files"
sidebar_position: 1
description: "Every secret resolved through lockodile comes from an explicit URI scheme (op://, sops://, env://, or file://) with zero runtime dependencies, without a shell, and with owner-only POSIX file permission enforcement by default."
draft_state: ai-generated
---

# PRQ-LKD-001 — Developer tools and scripts resolve secrets from explicit references without storing plaintext secrets in config files

> **Vision:** [VIS-LKD-001](../vision/VIS-LKD-001-secret-free-configuration-through-explicit-references.md)

## Statement

Every secret resolved through lockodile shall come from an explicit URI scheme (`op://`, `sops://`, `env://` or `file://`). lockodile shall run with zero runtime dependencies. WHEN lockodile resolves a secret reference, lockodile shall not invoke a shell or apply shell syntax. WHEN lockodile resolves a `file://` or `sops://` reference with a leading tilde, lockodile shall expand the tilde without invoking a shell. WHEN lockodile resolves a `file://` reference on POSIX, lockodile shall refuse a target readable by group or others unless the caller explicitly disables the permission enforcement.

## Rationale

Developer tools and MCP servers need API keys and tokens across interactive workstations (Linux, macOS, WSL with Windows Hello) and headless servers. Requiring explicit URI schemes prevents configs from mixing literal strings with secret references, while enforcing `chmod 600` and direct subprocess execution eliminates common accidental secret-leak and shell-injection paths.

## Scope

**In scope:** resolving `op://` (1Password CLI / `op.exe` on WSL / `OP_SERVICE_ACCOUNT_TOKEN`), `sops://` (SOPS CLI for `age`-encrypted files), `env://`, and `file://` references individually or as a map, with per-resolver in-memory caching for `op://` and `sops://`; verifying that a secret reference resolves and that the 1Password CLI is ready, without printing a resolved secret value (`doctor`, `check`).

**Absolute prohibition:** lockodile never invokes a shell to run `op` commands, never accepts a bare secret string without an explicit scheme, and never reads a POSIX secret file readable by group or others unless the caller explicitly disables the permission enforcement.

**Not in scope:** writing or rotating secrets in 1Password; storing secrets on disk.

## Success evidence

Tools such as `quotapus` resolve secrets via `@cmoniq/cmoniq-lockodile` with zero runtime dependencies, the test suite of lockodile passes (`npm test` exits `0` in `08_devOps_projects/lockodile`), and `check_public_tarball.mjs` exits `0` with `0` findings.

See [UC-LKD-001](../use-cases/UC-LKD-001-resolve-secrets-for-a-developer-tool-or-script-from-explicit-uri-references.md).
