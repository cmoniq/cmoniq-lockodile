/**
 * The refusals of the command line of lockodile.
 *
 * A refusal names the word the level does not know and lists the words of that level, so that
 * the reader of the refusal can write the command line that was meant (SRQ-HRN-093).
 */

import { MISSING_REFERENCE, UNEXPECTED_FAILURE } from "./errors.js"

/** The rule the refusals of the command line enforce. */
const RULE = "Rule: SRQ-HRN-093 (the usage and the refusal of an unknown word)."

/** The command was not one of the commands of the tool. */
export function unknownCommandRefusal(word: string, commands: readonly string[]): string {
  return [
    `REFUSED: unknown command: ${word}`,
    `The word "${word}" was given where a command of the level "lockodile" was expected.`,
    `commands of this level: ${commands.join(", ")}`,
    "Run: lockodile --help",
    RULE,
  ].join("\n")
}

/** The flag was not one of the flags of the level. */
export function unknownFlagRefusal(word: string, level: string, flags: readonly string[]): string {
  return [
    `REFUSED: unknown flag: ${word}`,
    `The word "${word}" was given where a flag of the level "${level}" was expected.`,
    `flags of this level: ${flags.join(", ")}`,
    `Run: ${level} --help`,
    RULE,
  ].join("\n")
}

/** The word was neither a command nor a flag of the level. */
export function unknownWordRefusal(word: string, level: string, flags: readonly string[]): string {
  return [
    `REFUSED: unknown word: ${word}`,
    `The word "${word}" was given where the level "${level}" expects nothing but its flags.`,
    `flags of this level: ${flags.join(", ")}`,
    `Run: ${level} --help`,
    RULE,
  ].join("\n")
}

/** The level was given more than one secret reference. */
export function tooManyReferencesRefusal(command: string, words: readonly string[]): string {
  return [
    `REFUSED: too many references: ${words[0] ?? ""}`,
    `The command ${command} of lockodile takes one reference, but got ${words.length}: ${words.map((word) => `"${word}"`).join(" ")}.`,
    `Run: lockodile ${command} <ref>`,
    RULE,
  ].join("\n")
}

/** The flag needs a value and got none. */
export function missingValueRefusal(flag: string, command: string): string {
  return [
    `REFUSED: the flag ${flag} of lockodile ${command} needs a value.`,
    `Run: lockodile ${command} <ref> ${flag} <value>`,
    RULE,
  ].join("\n")
}

/** The flag takes no value and got one. */
export function unexpectedValueRefusal(flag: string, command: string): string {
  return [
    `REFUSED: the flag ${flag} of lockodile ${command} takes no value.`,
    `Run: lockodile ${command}`,
    RULE,
  ].join("\n")
}

/** The command reads a secret reference and got none. */
export function missingReferenceRefusal(command: string, synopsis: string): string {
  return [
    `REFUSED [${MISSING_REFERENCE}]: the command ${command} of lockodile needs a secret reference.`,
    `Usage: ${synopsis}`,
    `Run: lockodile ${command} --help`,
    RULE,
  ].join("\n")
}

/**
 * The command stopped for a reason that lockodile did not expect.
 *
 * A refusal of the resolver carries a typed code; a failure that is none of them names the cause
 * as it was and points at the usage of the command.
 */
export function unexpectedFailureRefusal(command: string, cause: string): string {
  return [
    `ERROR [${UNEXPECTED_FAILURE}]: the command ${command} of lockodile did not finish.`,
    `The failure was not one of the refusals lockodile knows: ${cause}`,
    `Run: lockodile ${command} --help`,
  ].join("\n")
}
