/**
 * The words of the command line of lockodile.
 *
 * A level is a word of the path of the command line: the tool itself, or one of its commands.
 * Every level knows its own words and its own flags, so that the usage of a level can be
 * printed and a word the level does not know can be refused by name (SRQ-HRN-093).
 */
import { readFileSync } from "node:fs"
import {
  missingValueRefusal,
  tooManyReferencesRefusal,
  unknownCommandRefusal,
  unknownFlagRefusal,
  unknownWordRefusal,
  unexpectedValueRefusal,
} from "./cli-refusals.js"

/** The version of lockodile, read from package.json so one file holds it. */
export const VERSION: string = (
  JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")) as { version: string }
).version

/** The commands of lockodile, in the order they are printed. */
export const COMMANDS = ["doctor", "check", "read", "version", "help"] as const

/** One command of lockodile. */
export type CommandName = (typeof COMMANDS)[number]

/** The flags of the level of the tool itself. */
export const ROOT_FLAGS = ["--help", "-h", "--version", "-v"] as const

/**
 * The flags that belong to one command only.
 *
 * A flag that belongs to another command is refused by name at this command, the way an
 * unknown flag is: a level knows its own words and nothing else (SRQ-HRN-093).
 */
export const COMMAND_FLAGS: Readonly<Record<CommandName, readonly string[]>> = {
  doctor: ["--json"],
  check: ["--base-dir", "--json"],
  read: ["--base-dir"],
  version: [],
  help: [],
}

/** The flags that take a value — the word after them is the value, never a reference. */
export const VALUE_FLAGS = ["--base-dir"] as const

/** The commands that read one or more secret references. */
export const COMMANDS_WITH_REFERENCE = ["check", "read"] as const

/**
 * The commands that read exactly one secret reference.
 *
 * `check` verifies a list of references without printing a value, so it takes as many as
 * the caller names; `read` prints one value, so a second reference would have no place.
 */
export const COMMANDS_WITH_ONE_REFERENCE = ["read"] as const

/**
 * The flags of one command: the ones of the command and the two that ask for the usage.
 *
 * These are the words the level accepts; the usage lists every flag of the level once, with
 * its short form in the label.
 */
export function flagsOf(command: CommandName): readonly string[] {
  return [...COMMAND_FLAGS[command], "--help", "-h"]
}

/** The options of a command, read from the command line. */
export interface CliOptions {
  /** The result is printed as JSON on stdout. */
  readonly json: boolean
  /** The folder that a relative file:// reference is resolved against. */
  readonly baseDir?: string
}

/** What the command line says. */
export type ParsedCommandLine =
  | { readonly kind: "usage"; readonly command: CommandName | null }
  | { readonly kind: "version" }
  | {
      readonly kind: "command"
      readonly command: CommandName
      readonly references: readonly string[]
      readonly options: CliOptions
    }
  | { readonly kind: "missing-reference"; readonly command: "check" | "read"; readonly json: boolean }
  | { readonly kind: "refusal"; readonly message: string }

function isCommand(word: string): word is CommandName {
  return (COMMANDS as readonly string[]).includes(word)
}

function takesReference(command: CommandName): command is "check" | "read" {
  return (COMMANDS_WITH_REFERENCE as readonly string[]).includes(command)
}

/** Whether the command reads exactly one secret reference and refuses a second one. */
function takesOneReference(command: CommandName): command is "read" {
  return (COMMANDS_WITH_ONE_REFERENCE as readonly string[]).includes(command)
}

/**
 * Reads the command line of lockodile.
 *
 * Every word is either a command, a flag, the value of a flag or a secret reference — nothing
 * is dropped silently, and a word the level does not know is refused by name (SRQ-HRN-093).
 */
export function parseCommandLine(argv: readonly string[]): ParsedCommandLine {
  const first = argv[0]
  if (first === undefined) return { kind: "usage", command: null }
  if (first === "--help" || first === "-h") return { kind: "usage", command: null }
  if (first === "--version" || first === "-v") return { kind: "version" }
  if (first.startsWith("-")) {
    return { kind: "refusal", message: unknownFlagRefusal(first, "lockodile", ROOT_FLAGS) }
  }
  if (!isCommand(first)) return { kind: "refusal", message: unknownCommandRefusal(first, COMMANDS) }
  return parseCommand(first, argv.slice(1))
}

/** Reads the words of one command. */
function parseCommand(command: CommandName, words: readonly string[]): ParsedCommandLine {
  const level = `lockodile ${command}`
  const known = flagsOf(command)
  const references: string[] = []
  let json = false
  let baseDir: string | undefined

  for (let index = 0; index < words.length; index += 1) {
    const word = words[index]
    if (word === undefined) continue
    if (word === "--help" || word === "-h") return { kind: "usage", command }
    if (!word.startsWith("-")) {
      references.push(word)
      continue
    }

    const separator = word.indexOf("=")
    const flag = separator === -1 ? word : word.slice(0, separator)
    const inline = separator === -1 ? undefined : word.slice(separator + 1)

    // A flag of another command is refused like an unknown flag: the command knows its own words.
    if (!known.includes(flag)) {
      return { kind: "refusal", message: unknownFlagRefusal(flag, level, known) }
    }

    if (!(VALUE_FLAGS as readonly string[]).includes(flag)) {
      // A flag without a value: it is --json or a flag that is not one of the words.
      if (inline !== undefined) return { kind: "refusal", message: unexpectedValueRefusal(flag, command) }
      if (flag === "--json") json = true
      continue
    }

    let value = inline
    if (value === undefined) {
      const next = words[index + 1]
      if (next === undefined || next.startsWith("-")) {
        return { kind: "refusal", message: missingValueRefusal(flag, command) }
      }
      value = next
      index += 1
    }
    if (value.trim() === "") return { kind: "refusal", message: missingValueRefusal(flag, command) }
    baseDir = value
  }

  // A level that takes no reference knows no word at all: every word is an unknown word.
  if (!takesReference(command)) {
    if (references.length > 0) {
      return { kind: "refusal", message: unknownWordRefusal(references[0] ?? "", level, known) }
    }
    return { kind: "command", command, references: [], options: { json, ...(baseDir === undefined ? {} : { baseDir }) } }
  }
  // A command that prints one value takes one reference; a command that verifies a list
  // of references takes as many as the caller names.
  if (takesOneReference(command) && references.length > 1) {
    return { kind: "refusal", message: tooManyReferencesRefusal(command, references) }
  }
  if (references.length === 0) {
    return { kind: "missing-reference", command, json }
  }
  return {
    kind: "command",
    command,
    references,
    options: { json, ...(baseDir === undefined ? {} : { baseDir }) },
  }
}
