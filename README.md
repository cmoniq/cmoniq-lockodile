<!-- generated: public-kit.readme-header -->
<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./assets/lockup-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="./assets/lockup-light.svg" />
    <img src="./assets/lockup-light.svg" alt="lockodile by Cmoniq — Zero-dependency secret resolver for op://, sops://, env://, and file:// references" width="840" height="110" />
  </picture>
</p>

<p align="center"><strong>Resolve secrets from explicit URIs with zero dependencies — without invoking a shell or printing secret values.</strong></p>

<p align="center">
  <a href="https://www.npmjs.com/package/@cmoniq/cmoniq-lockodile"><img src="https://img.shields.io/npm/v/%40cmoniq%2Fcmoniq-lockodile?style=flat-square&amp;color=0EB39C&amp;label=npm" alt="npm version" /></a>
  &nbsp;
  <a href="https://github.com/cmoniq/cmoniq-lockodile/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/cmoniq/cmoniq-lockodile/ci.yml?branch=main&amp;style=flat-square&amp;label=CI" alt="CI status" /></a>
</p>

<p align="center">
  <a href="llms.txt"><strong><code>llms.txt</code> (For Agents)</strong></a>
</p>
<!-- /generated -->

---

`lockodile` resolves `op://`, `sops://`, `env://`, and `file://` references for local developer tools and MCP servers. Every reference uses an explicit URI scheme so configurations never confuse literals with secrets, subprocesses run via `execFileSync` with no shell, and diagnostic commands never print secret values.

## Install

```bash
npm install @cmoniq/cmoniq-lockodile
```

Requires Node.js >= 20. Zero runtime dependencies.

## Usage

```ts
import { createSecretResolver, resolveSecret, resolveSecretMap } from "@cmoniq/cmoniq-lockodile"

const resolver = createSecretResolver()
const value = resolver.resolve("op://Development/API/credential") // cached per resolver

const mcpEnv = resolveSecretMap({
  API_CREDENTIAL: "op://Development/API/credential",
  BASE_URL: "env://API_BASE_URL",
})

const single = resolveSecret("file://~/.config/my-app/token")
```

## API

| Export | Purpose |
| :--- | :--- |
| `resolveSecret(ref, options?)` | Resolve one `op://`, `sops://`, `env://`, or `file://` reference |
| `resolveSecretMap(refs, options?)` | Resolve a record of named secret references sharing one in-memory `op://` / `sops://` cache |
| `createSecretResolver(options?)` | Create a reusable resolver with `resolve()`, `resolveMap()`, and `clearCache()` |
| `schemeOf(ref)` | Return `"op" \| "sops" \| "env" \| "file" \| null` without throwing |
| `parseSecretScheme(ref)` | Return the explicit scheme or throw `LockodileError` (`INVALID_REFERENCE`) |
| `check1Password(options?)` | Inspect 1Password CLI availability, auth mode, and WSL status without reading secrets |
| `resolveOpBinary(options?)` | Resolve the `op` / `op.exe` binary (`opBin` > `LOCKODILE_OP_BIN` > WSL `op.exe` > `op`) |
| `resolveSopsBinary(options?)` | Resolve the `sops` binary (`sopsBin` > `LOCKODILE_SOPS_BIN` > `sops`) |
| `parseSopsReference(ref)` | Parse `sops://<path>` or `sops://<path>#<key>` into path and optional key |
| `LockodileError` | Structured error with typed `code` (`LockodileErrorCode`) naming the reference, never the secret |
| `runCli(argv, io?)` | Run the CLI programmatically with injectable stdout/stderr and resolver options |

### Resolver options

| Option | Meaning |
| :--- | :--- |
| `baseDir` | Base directory for relative `file://` and `sops://` references (default: `process.cwd()`) |
| `opBin` | Path or name of the 1Password CLI (also reads `LOCKODILE_OP_BIN`) |
| `sopsBin` | Path or name of the SOPS CLI (also reads `LOCKODILE_SOPS_BIN`) |
| `env` | Environment object read by `env://` and passed to `op` / `sops` |
| `allowInsecureFilePermissions` | Allow reading POSIX `file://` targets readable by group or others (default: `false`) |
| `platform` | Override platform check for POSIX `0600` permission enforcement |
| `wsl` | Override WSL detection for preferring `op.exe` |
| `run` | Injectable subprocess runner for deterministic unit tests |

## Supported schemes

| Scheme | Example | Backend |
| :--- | :--- | :--- |
| `op://` | `op://Personal/GitHub/token` | 1Password CLI (`op`, or `op.exe` on WSL for Windows Hello; `OP_SERVICE_ACCOUNT_TOKEN` on headless servers/CI) |
| `sops://` | `sops://~/secrets/api.enc.yaml#api.token` | SOPS CLI (`sops --decrypt` without a shell; omit `#<key>` for the whole file or extract a dot-separated key from `.env`/YAML/JSON) |
| `env://` | `env://GITHUB_TOKEN` | Process environment variable (empty string counts as missing) |
| `file://` | `file://~/.config/my-app/token` | Private local file (expands `~`, resolves relative paths against `baseDir`, enforces owner-only permissions on POSIX) |

## CLI

`doctor` and `check` are safe for coding agents: they never print secret values.

```bash
lockodile doctor --json                                      # check 1Password CLI readiness
lockodile check op://Dev/API/token env://GITHUB_TOKEN --json # verify references without printing values
lockodile check file://token --base-dir . --json             # resolve a relative file:// reference
lockodile read op://Dev/API/token                            # print resolved secret value to stdout
lockodile version                                            # print version
lockodile help                                               # print usage
```

| Exit code | Meaning |
| :--- | :--- |
| `0` | Command succeeded |
| `1` | Command failed (missing secret, auth required, or backend failure) |
| `2` | Invalid command line usage |

## Refusal codes

Every `LockodileError` names the code, the reference/variable/path, and a runnable recovery command — never the secret value:

`INVALID_REFERENCE`, `ENV_MISSING`, `FILE_MISSING`, `FILE_INSECURE`, `FILE_UNREADABLE`, `OP_UNAVAILABLE`, `OP_AUTH_REQUIRED`, `OP_READ_FAILED`, `SOPS_UNAVAILABLE`, `SOPS_KEY_MISSING`, `SOPS_READ_FAILED`, plus CLI codes `MISSING_REFERENCE` and `UNEXPECTED_FAILURE`.

<!-- generated: public-kit.readme-footer -->
## Documentation

| Document | What's Inside |
| :--- | :--- |
| **[`llms.txt`](llms.txt)** | Compact machine-friendly entry point for coding agents |

## License

> [!NOTE]
> Licensed under **Apache License 2.0 (`Apache-2.0`)** — free, local, open source software running on your machine.

---

<p align="center">
  <img src="./assets/cmoniq-wordmark.svg" alt="Cmoniq" height="24" />
  <br />
  <sub>Part of the <strong>Cmoniq</strong> modular AI-engineering toolset &middot; <code>@cmoniq/cmoniq-lockodile</code></sub>
</p>
<!-- /generated -->
