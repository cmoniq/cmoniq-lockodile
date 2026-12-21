/**
 * The usage of the levels of the command line of lockodile.
 *
 * Every level prints the usage of itself and of nothing else, so that a reader who asks a
 * level for its usage learns the words of that level (SRQ-HRN-093).
 */
import { COMMAND_FLAGS, COMMANDS, type CommandName, VERSION } from "./cli-levels.js"

/** What every command does, one line each. */
const COMMAND_SUMMARY: Readonly<Record<CommandName, string>> = {
  doctor: "check that 1Password is ready, without printing any secret value",
  check: "check that one or more secret references resolve, without printing their values",
  read: "print the value of a secret reference to stdout",
  version: "print the version of lockodile",
  help: "print the usage of lockodile",
}

/** The synopsis of every command, with the path that leads to it. */
const COMMAND_USAGE: Readonly<Record<CommandName, string>> = {
  doctor: "lockodile doctor [--json]",
  check: "lockodile check <ref> [<ref>...] [--base-dir <dir>] [--json]",
  read: "lockodile read <ref> [--base-dir <dir>]",
  version: "lockodile version",
  help: "lockodile help",
}

/** The label of a flag in the usage, the way the reader writes it. */
const FLAG_LABELS: Readonly<Record<string, string>> = {
  "--base-dir": "--base-dir <dir>",
  "--json": "--json",
  "--help": "-h, --help",
  "--version": "-v, --version",
}

/** What every flag does, one line each. */
const FLAG_DESCRIPTIONS: Readonly<Record<string, string>> = {
  "--base-dir": "the folder that a relative file:// or sops:// reference is resolved against",
  "--json": "the result as JSON on stdout",
  "--help": "print the usage of this level",
  "--version": "print the version of lockodile",
}

/** The help of the flags of a level, one line each, the texts lined up. */
function flagHelp(flags: readonly string[]): string[] {
  const labels = flags.map((flag) => FLAG_LABELS[flag] ?? flag)
  const width = Math.max(0, ...labels.map((label) => label.length))
  return flags.map(
    (flag, index) => `  ${labels[index]?.padEnd(width) ?? ""}  ${FLAG_DESCRIPTIONS[flag] ?? ""}`.trimEnd(),
  )
}

/** The exit codes of the tool, one line each. */
const EXIT_CODES = [
  "Exit codes:",
  "  0  the command did what it was asked to do",
  "  1  the command could not do what it was asked to do",
  "  2  the command line was used wrongly",
].join("\n")

/** The schemes of the secret references, one line each. */
const SCHEMES = [
  "Schemes:",
  "  op://<vault>/<item>/<field>   1Password CLI (uses op.exe on WSL for Windows Hello)",
  "  sops://<path>[#<key>]         SOPS-encrypted file (decrypted with age/SOPS without a shell)",
  "  env://<VAR_NAME>              Process environment variable",
  "  file://<path>                 Private file (requires chmod 600 on POSIX)",
].join("\n")

/** The usage of the tool, printed when the command line asks for it. */
export function rootUsage(): string {
  const commands = COMMANDS.map((name) => `  ${name.padEnd(10)}${COMMAND_SUMMARY[name]}`).join("\n")
  return [
    `lockodile ${VERSION} — secrets resolver (op://, sops://, env://, file://)`,
    "",
    "Usage:",
    ...COMMANDS.map((name) => `  ${COMMAND_USAGE[name]}`),
    "",
    "Commands:",
    commands,
    "",
    "Flags:",
    ...flagHelp(["--help", "--version"]),
    "",
    SCHEMES,
    "",
    EXIT_CODES,
    "",
  ].join("\n")
}

/** The usage of one command, printed when that command asks for it. */
export function usageOf(command: CommandName | null): string {
  if (command === null || command === "help") return rootUsage()
  return [
    "Usage:",
    `  ${COMMAND_USAGE[command]}`,
    "",
    COMMAND_SUMMARY[command],
    "",
    "Flags:",
    ...flagHelp([...COMMAND_FLAGS[command], "--help"]),
    "",
    EXIT_CODES,
    "",
  ].join("\n")
}

/**
 * The synopsis of one command, one line: the command with the words it accepts.
 *
 * A refusal quotes the synopsis of the level it belongs to, so that the reader of the
 * refusal can write the command line that was meant.
 */
export function synopsisOf(command: CommandName): string {
  return COMMAND_USAGE[command]
}
