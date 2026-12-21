/**
 * The refusals of the resolver of lockodile.
 *
 * A refusal names the cause with the values that were given, says where it looked, and gives the
 * way out as a command that works as printed (write-good-error-messages). A refusal never names a
 * secret value - only the reference, the variable name and the file path.
 */

/** The schemes lockodile resolves: the nearest match for a reference that names none of them. */
const SCHEMES = "op://<vault>/<item>/<field>, sops://<path>[#<key>], env://<VAR_NAME>, file://<path>"

/** The rule the refusals of a malformed reference enforce. */
const SCHEME_RULE = "Rule: SRQ-LKD-001 (only the explicit schemes op://, sops://, env:// and file:// are resolved)."

/** The rule the refusals of a missing variable and of a file enforce. */
const VALUE_RULE = "Rule: SRQ-LKD-003 (an env:// reference reads the named variable, a file:// reference reads a private file)."

/** The rule the refusals of the 1Password CLI enforce. */
const OP_RULE = "Rule: SRQ-LKD-002 (an op:// reference is read by the 1Password CLI)."

/** The reference does not start with a scheme lockodile resolves. */
export function invalidSchemeRefusal(ref: string): string {
  return [
    `the secret reference "${ref}" was not resolved.`,
    `The reference does not start with one of the schemes lockodile resolves: ${SCHEMES}.`,
    "Run: lockodile --help",
    SCHEME_RULE,
  ].join("\n")
}

/** The name of an environment variable is not a name a variable can have. */
export function invalidEnvNameRefusal(ref: string, name: string): string {
  return [
    `the secret reference "${ref}" was not resolved.`,
    `"${name}" is not a name an environment variable can have: it starts with a letter or "_" and holds letters, digits and "_".`,
    "Run: lockodile --help",
    SCHEME_RULE,
  ].join("\n")
}

/** The path of a file:// reference is empty. */
export function emptyFilePathRefusal(ref: string): string {
  return [
    `the secret reference "${ref}" was not resolved.`,
    "The path of the reference is empty.",
    "Run: lockodile --help",
    SCHEME_RULE,
  ].join("\n")
}

/** The op:// reference does not name a vault, an item and a field. */
export function invalidOpReferenceRefusal(ref: string): string {
  return [
    `the secret reference "${ref}" was not resolved.`,
    "An op:// reference names a vault, an item and a field: op://<vault>/<item>/<field>.",
    "Run: lockodile --help",
    SCHEME_RULE,
  ].join("\n")
}

/** The environment variable holds no value. */
export function envMissingRefusal(name: string): string {
  return [
    `the environment variable "${name}" was not read.`,
    `The environment of this process holds no value for "${name}" (an empty value counts as missing).`,
    `Set ${name} in the environment of this process, then:`,
    `Run: lockodile check env://${name}`,
    VALUE_RULE,
  ].join("\n")
}

/** The file does not exist. */
export function fileMissingRefusal(fullPath: string, baseDir?: string): string {
  const lookedUp =
    baseDir === undefined
      ? `at "${fullPath}"`
      : `at "${fullPath}" (the path was resolved against the base directory "${baseDir}")`
  return [
    `the secret file "${fullPath}" was not read.`,
    `There is no file ${lookedUp}.`,
    "Create the file with the secret in it, then:",
    `Run: lockodile check file://${fullPath}`,
    VALUE_RULE,
  ].join("\n")
}

/** The file is readable by its group or by others. */
export function fileInsecureRefusal(fullPath: string): string {
  return [
    `the secret file "${fullPath}" was not read.`,
    "The file is readable by its group or by others; a secret file must be readable by its owner only (mode 0600).",
    `Run: chmod 600 "${fullPath}"`,
    VALUE_RULE,
  ].join("\n")
}

/** The file could not be inspected or could not be read. */
export function fileUnreadableRefusal(fullPath: string, action: string): string {
  return [
    `the secret file "${fullPath}" was not read.`,
    `The file could not be ${action}.`,
    `Run: ls -l "${fullPath}"`,
    VALUE_RULE,
  ].join("\n")
}

/** The 1Password CLI is not installed. */
export function opUnavailableRefusal(ref: string, binary: string): string {
  return [
    `the secret reference "${ref}" was not resolved.`,
    `The 1Password CLI (${binary}) is not installed on this machine.`,
    "The schemes that need no 1Password: env://<VAR_NAME>, file://<path>.",
    "Install the 1Password CLI, then:",
    "Run: lockodile doctor --json",
    OP_RULE,
  ].join("\n")
}

/** The 1Password CLI is installed but not signed in. */
export function opAuthRequiredRefusal(ref: string, binary: string): string {
  return [
    `the secret reference "${ref}" was not read.`,
    `The 1Password CLI (${binary}) is installed but not signed in.`,
    "Unlock 1Password Desktop, or sign in with the CLI:",
    `Run: ${binary} signin`,
    OP_RULE,
  ].join("\n")
}

/**
 * The 1Password CLI failed to read the reference.
 *
 * The detail is what the 1Password CLI wrote on its error output. The value of a secret reaches
 * the normal output of that CLI, never its error output, so the detail carries no secret value.
 */
export function opReadFailedRefusal(ref: string, binary: string, vault: string, detail: string): string {
  return [
    `the secret reference "${ref}" was not read.`,
    `The 1Password CLI (${binary}) failed to read it: ${detail}`,
    "List the items of the vault to find the right item name:",
    `Run: ${binary} item list "${vault}"`,
    OP_RULE,
  ].join("\n")
}
