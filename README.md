# lockodile (`@cmoniq/cmoniq-lockodile`)

Lightweight, zero-dependency secrets resolver for developer tools and MCP servers.

## Supported secret references

Every reference uses an explicit URI scheme, so a configuration never mixes literals with secrets:

| Scheme | Example | Backend |
|---|---|---|
| `op://` | `op://Personal/GitHub/token` | 1Password CLI (`op`, or `op.exe` on WSL for Windows Hello biometrics; `OP_SERVICE_ACCOUNT_TOKEN` works on headless servers and in CI) |
| `sops://` | `sops://~/secrets/api.enc.yaml#api.token` | SOPS-encrypted file (`sops --decrypt` without a shell; omits `#<key>` to decrypt a whole file, or extracts a dot-separated key path from `.env`/YAML/JSON) |
| `env://` | `env://GITHUB_TOKEN` | Process environment variable |
| `file://` | `file://~/.config/my-app/token` | Private local file (the path `~` and a path that starts with `~/` name the home directory of the user, a relative path is resolved against the base directory, and on POSIX the file must be readable by its owner only — `chmod 600`) |

A reference that names no scheme, or names a scheme that lockodile does not resolve, is refused
with the code `INVALID_REFERENCE`.

## Library usage

```ts
import { createSecretResolver, resolveSecret, resolveSecretMap } from "@cmoniq/cmoniq-lockodile"

const resolver = createSecretResolver()
const value = resolver.resolve("op://Development/API/credential") // cached per resolver

const mcpEnv = resolveSecretMap({
  API_CREDENTIAL: "op://Development/API/credential",
  BASE_URL: "env://API_BASE_URL",
})
```

`resolveSecret(ref, options)` resolves one reference, `resolveSecretMap(refs, options)` resolves
many, and `createSecretResolver(options)` returns a resolver that keeps the value of every
`op://` reference in memory until `clearCache()` is called on it.

The options of all three:

| Option | Meaning |
|---|---|
| `baseDir` | The folder a relative `file://` or `sops://` reference is resolved against (default: the working directory) |
| `opBin` | The path or the name of the 1Password CLI (the environment variable `LOCKODILE_OP_BIN` says the same) |
| `sopsBin` | The path or the name of the SOPS CLI (the environment variable `LOCKODILE_SOPS_BIN` says the same) |
| `env` | The environment the `env://` references read, and the environment the 1Password CLI is given |
| `allowInsecureFilePermissions` | Read a `file://` reference whose file others can read (default: `false`) |
| `platform` | The platform the permission check of a file uses (default: the platform of the process) |
| `wsl` | Whether the 1Password CLI is looked for as `op.exe` first (default: detected) |
| `run` | The function that runs the 1Password CLI (default: the CLI of the machine; a test double) |

## Command line

```bash
lockodile doctor --json                    # verify the 1Password CLI and the sign-in, never a secret value
lockodile check op://Dev/API/token --json  # verify that a reference resolves, without printing its value
lockodile check op://Dev/API/token env://GITHUB_TOKEN --json  # verify several references at once
lockodile read op://Dev/API/token          # print the value of a reference to stdout, for scripts
lockodile check file://token --base-dir .  # resolve a relative file:// reference against a folder
lockodile version                          # print the version
lockodile help                             # print the usage
```

Every level of the command line prints its own usage and leaves with 0 when it is asked for it —
`lockodile --help`, `lockodile doctor --help`, `lockodile check --help`, `lockodile read --help`
and `lockodile version --help` all do. A word that the level does not know — an unknown command,
an unknown flag, or a flag that belongs to another command — is refused with the exit code 2 on
stderr.

| Exit code | Meaning |
|---|---|
| `0` | The command did what it was asked to do |
| `1` | The command could not do what it was asked to do; the reason is on stderr |
| `2` | The command line was used wrongly; the refusal is on stderr |

`doctor` and `check` never print the value of a secret. `check` verifies one or more references
and leaves with `0` when every reference resolves, with `1` when at least one reference fails to
resolve, and with `2` when the command line names no reference. `check --json` answers with `ok`
— true when every reference resolves — and with one entry per reference: the scheme, the
reference and the number of bytes of the value, plus the refusal code and the refusal of the
reference that does not resolve. `doctor --json` answers with `ok`, the 1Password CLI
availability, the 1Password auth mode and the account the CLI belongs to; when the 1Password CLI
is not ready, the answer carries the refusal code `OP_UNAVAILABLE` or `OP_AUTH_REQUIRED`. `doctor`
names the same fields in its summary line, and the error line of a 1Password CLI that is not ready
carries the same refusal code.

## Refusals

A refusal is read by an agent that acts on it literally, so it names the cause with the values
that were given and gives the way out as a command that works as printed:

```
ERROR [ENV_MISSING]: the environment variable "GITHUB_TOKEN" was not read.
The environment of this process holds no value for "GITHUB_TOKEN" (an empty value counts as missing).
Set GITHUB_TOKEN in the environment of this process, then:
Run: lockodile check env://GITHUB_TOKEN
Rule: SRQ-LKD-003 (an env:// reference reads the named variable, a file:// reference reads a private file).
```

The first line carries the verdict and the code, the second the cause, the last the rule. The
codes of the refusals of the resolver:

| Code | Meaning |
|---|---|
| `INVALID_REFERENCE` | The reference names no scheme lockodile resolves, or names a target that breaks the syntax of its scheme |
| `ENV_MISSING` | The environment variable holds no value |
| `FILE_MISSING` | There is no file at the path of the reference |
| `FILE_INSECURE` | The file is readable by its group or by others |
| `FILE_UNREADABLE` | The file exists but could not be read |
| `OP_UNAVAILABLE` | The 1Password CLI is not installed |
| `OP_AUTH_REQUIRED` | The 1Password CLI is installed but not signed in |
| `OP_READ_FAILED` | The 1Password CLI failed to read the reference |
| `SOPS_UNAVAILABLE` | The SOPS CLI is not installed |
| `SOPS_KEY_MISSING` | The SOPS CLI found no matching decryption key for the file |
| `SOPS_READ_FAILED` | The SOPS CLI failed to decrypt or extract the reference |

The command line carries two more codes:

| Code | Meaning |
|---|---|
| `MISSING_REFERENCE` | The command reads a secret reference and got none |
| `UNEXPECTED_FAILURE` | The command stopped for a failure that is none of the refusals lockodile knows |

No refusal ever names the value of a secret — only the reference, the variable name and the file
path.
