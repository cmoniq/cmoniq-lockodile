<!-- generated: public-kit.readme-header -->
<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./assets/lockup-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="./assets/lockup-light.svg" />
    <img src="./assets/lockup-light.svg" alt="lockodile by Cmoniq — Zero-dependency secret resolver for sops://, env://, and file:// references" width="780" height="110" />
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

`lockodile` resolves `sops://`, `env://`, and `file://` references for local developer tools and MCP servers. Every reference uses an explicit URI scheme so configurations never confuse literals with secrets, subprocesses run via `execFileSync` with no shell, and diagnostic commands never print secret values.

## Install

```bash
npm install @cmoniq/cmoniq-lockodile
```

Requires Node.js >= 20. Zero runtime dependencies.

## Usage

```ts
import { createSecretResolver, resolveSecret, resolveSecretMap } from "@cmoniq/cmoniq-lockodile"

const resolver = createSecretResolver()
const value = resolver.resolve("sops://~/secrets/api.enc.yaml#api.token") // cached per resolver

const mcpEnv = resolveSecretMap({
  API_CREDENTIAL: "sops://~/secrets/api.enc.yaml#api.token",
  BASE_URL: "env://API_BASE_URL",
})

const single = resolveSecret("file://~/.config/my-app/token")
```

## API

| Export | Purpose |
| :--- | :--- |
| `resolveSecret(ref, options?)` | Resolve one `sops://`, `env://`, or `file://` reference |
| `resolveSecretMap(refs, options?)` | Resolve a record of named secret references sharing one in-memory `sops://` cache |
| `createSecretResolver(options?)` | Create a reusable resolver with `resolve()`, `resolveMap()`, and `clearCache()` |
| `schemeOf(ref)` | Return `"sops" \| "env" \| "file" \| null` without throwing |
| `parseSecretScheme(ref)` | Return the explicit scheme or throw `LockodileError` (`INVALID_REFERENCE`) |
| `checkSops(options?)` | Inspect SOPS CLI availability and version without reading secrets |
| `resolveSopsBinary(options?)` | Resolve the `sops` binary (`sopsBin` > `LOCKODILE_SOPS_BIN` > `sops`); `null` when the SOPS CLI does not answer `--version` |
| `parseSopsReference(ref)` | Parse `sops://<path>` or `sops://<path>#<key>` into path and optional key |
| `formatSopsExtract(key)` | Encode a dot-separated key path as the `--extract` expression of the SOPS CLI (`["api"]["token"]`) |
| `LockodileError` | Structured error with typed `code` (`LockodileErrorCode`) naming the reference, never the secret |
| `runCli(argv, io?)` | Run the CLI programmatically with injectable stdout/stderr and resolver options |

### Resolver options

| Option | Meaning |
| :--- | :--- |
| `baseDir` | Base directory for relative `file://` and `sops://` references (default: `process.cwd()`) |
| `sopsBin` | Path or name of the SOPS CLI (also reads `LOCKODILE_SOPS_BIN`) |
| `env` | Environment object read by `env://` and passed to `sops` |
| `allowInsecureFilePermissions` | Allow reading POSIX `file://` targets readable by group or others (default: `false`) |
| `platform` | Override platform check for POSIX `0600` permission enforcement |
| `run` | Injectable subprocess runner (`CommandRunner`) for deterministic unit tests |

## Supported schemes

| Scheme | Example | Backend |
| :--- | :--- | :--- |
| `sops://` | `sops://~/secrets/api.enc.yaml#api.token` | SOPS CLI (`sops --decrypt` without a shell; omit `#<key>` for the whole file or extract a dot-separated key from `.env`/YAML/JSON) |
| `env://` | `env://GITHUB_TOKEN` | Process environment variable (empty string counts as missing) |
| `file://` | `file://~/.config/my-app/token` | Private local file (expands `~`, resolves relative paths against `baseDir`, enforces owner-only permissions on POSIX) |

> [!TIP]
> Using an external password manager (1Password, Bitwarden, Vault)? Inject its secrets into the process environment (for example `op run -- ...`) and reference them with `env://`.

## CLI

`doctor` and `check` are safe for coding agents: they never print secret values.

```bash
lockodile doctor --json                                                        # check SOPS CLI readiness
lockodile check sops://~/secrets/api.enc.yaml#api.token env://GITHUB_TOKEN --json # verify references without printing values
lockodile check file://token --base-dir . --json                               # resolve a relative file:// reference
lockodile read sops://~/secrets/api.enc.yaml#api.token                         # print resolved secret value to stdout
lockodile version                                                              # print version
lockodile help                                                                 # print usage
```

| Exit code | Meaning |
| :--- | :--- |
| `0` | Command succeeded |
| `1` | Command failed (missing secret, missing SOPS CLI/key, or backend failure) |
| `2` | Invalid command line usage |

Every level prints its own usage and leaves with `0` when it is asked for it (`lockodile --help`, `lockodile doctor --help`, `lockodile check --help`, `lockodile read --help`, `lockodile version --help`); a word a level does not know is refused by name on stderr with the exit code `2`.

### JSON output

`doctor --json` answers with `ok`, the refusal code `SOPS_UNAVAILABLE` when the SOPS CLI is not ready, and the readiness of the CLI under `sops`:

```json
{
  "ok": true,
  "sops": {
    "available": true,
    "binary": "sops",
    "version": "3.13.3"
  }
}
```

`check --json` answers with `ok` — true when every reference resolves — and one entry per reference with its scheme, the reference, the number of bytes of the value, and, for a reference that does not resolve, its refusal code and its refusal:

```json
{
  "ok": true,
  "references": [
    {
      "ok": true,
      "scheme": "sops",
      "ref": "sops://~/secrets/api.enc.yaml#api.token",
      "bytes": 42
    }
  ]
}
```

A `check --json` that names no reference answers with `ok: false` and the refusal code `MISSING_REFERENCE`.

## Refusal codes

Every `LockodileError` names the code, the reference/variable/path, and a runnable recovery command — never the secret value:

`INVALID_REFERENCE`, `ENV_MISSING`, `FILE_MISSING`, `FILE_INSECURE`, `FILE_UNREADABLE`, `SOPS_UNAVAILABLE`, `SOPS_KEY_MISSING`, `SOPS_READ_FAILED`, plus CLI codes `MISSING_REFERENCE` and `UNEXPECTED_FAILURE`.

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
