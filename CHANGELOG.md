# Changelog

All notable changes to `@cmoniq/cmoniq-lockodile` are documented in this file.

## 0.4.0 - 2027-01-01

### Added

- Added documented user workflows (`WORKFLOWS.md`) covering secret resolution, doctor checks, and failure handling.

### Documentation

- Added npm package keywords for improved discovery.

## 0.3.1 - 2026-12-23

### Fixed

- Enforce `sops://` reference prefixes strictly, omit raw unprefixed values from refusal messages, and preserve `PATH` when spawning the `sops` CLI.
- Align SOPS error codes consistently and redact sensitive values from captured `sops` stderr output.

### Documentation

- Document the paired SOPS reference parser export and the JSON output schema of `lockodile doctor` and `lockodile check` in `README.md`.

## 0.3.0 - 2026-12-22

### Breaking Changes

- Remove the 1Password CLI (`op://`) backend, its `check1Password` / `resolveOpBinary` / `read1PasswordRef` exports, and the `OP_UNAVAILABLE`, `OP_AUTH_REQUIRED`, and `OP_READ_FAILED` error codes. `op://` references are now refused with `INVALID_REFERENCE`. Users of external password managers (1Password, Bitwarden, Vault) can inject secrets via `env://` (for example `op run -- ...`).
- Re-aim `lockodile doctor` at SOPS CLI readiness (`checkSops`), reporting `{ ok, code?, sops: { available, binary, version?, error? } }` with exit code `0` when `sops` is available and `1` (`SOPS_UNAVAILABLE`) when unavailable.

### Added

- Export `checkSops(options?)`, `SopsStatus`, and `CommandRunner` for inspecting SOPS CLI readiness without reading secret values.
- Add project brand artwork (`icon.svg`, light/dark lockups, and social preview card) and updated `README.md` header with npm and CI badges.

### Documentation

- Update `README.md` and `llms.txt` for the `sops://`, `env://`, and `file://` schemes, `checkSops`, and `lockodile doctor`.

## 0.2.3 - 2026-12-22

### Changed

- Relicense `@cmoniq/cmoniq-lockodile` from FSL-1.1-ALv2 to Apache-2.0 and update package `homepage` to `https://cmoniq.eu/#tools`.
- Add thin GitHub Actions CI workflow (`.github/workflows/ci.yml`) and live npm/CI status badges in `README.md`.

## 0.2.2 - 2026-12-22

### changed

- ship verbatim FSL-1.1-ALv2 LICENSE and add GitHub Actions OIDC publish workflow (SRQ-HRN-116, SRQ-HRN-117)

## 0.2.1 - 2026-12-22

### Fixed

- Stage TypeScript build output and swap compiled files into `dist/` atomically during rebuilds so concurrent readers never observe missing modules.

## 0.2.0 - 2026-12-21

### Added

- Zero-dependency secret resolver for `op://`, `sops://`, `env://`, and `file://` URIs with per-resolver caching for `op://` and `sops://`.
- `sops://` backend decrypting SOPS-encrypted files and dot-separated key paths directly via `execFileSync` without invoking a shell.
- Agent-safe CLI (`doctor`, `check`, `read`, `version`, `help`) with `--json`, per-level `--help`, and strict unknown-command/unknown-flag refusals.
- Public Tier 3 library kit (`README.md`, `llms.txt`, and `assets/cmoniq-wordmark.svg`).

### Changed

- `check` verifies every named reference and reports per-reference scheme, byte length, and typed refusal codes without printing secret values.
- `doctor` reports 1Password CLI availability, auth mode, and typed refusal codes (`OP_UNAVAILABLE`, `OP_AUTH_REQUIRED`).
- Refusals name the cause, the reference or path involved, and a runnable recovery command without printing secret values.

### Fixed

- CLI version output reads directly from `package.json` instead of a hardcoded constant.
