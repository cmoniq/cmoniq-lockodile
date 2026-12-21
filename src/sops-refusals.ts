/**
 * The refusals of the SOPS backend of lockodile (SRQ-LKD-005).
 *
 * Every refusal names the reference or file path, the cause, and a recovery command, and
 * never carries any secret value.
 */

const SCHEME_RULE = "Rule: SRQ-LKD-001 (only the explicit schemes op://, sops://, env:// and file:// are resolved)."
const SOPS_RULE = "Rule: SRQ-LKD-005 (a sops:// reference is decrypted by the SOPS CLI without a shell)."

/** The sops:// reference has an empty file path or malformed #key fragment. */
export function invalidSopsReferenceRefusal(ref: string): string {
  return [
    `the secret reference "${ref}" was not resolved.`,
    "A sops:// reference names a nonempty file path and an optional #key fragment with nonempty dot-separated segments: sops://<path> or sops://<path>#<key>.",
    "Run: lockodile --help",
    SCHEME_RULE,
  ].join("\n")
}

/** The SOPS CLI is not installed on this machine. */
export function sopsUnavailableRefusal(ref: string, binary: string): string {
  return [
    `the secret reference "${ref}" was not resolved.`,
    `The SOPS CLI (${binary}) is not installed on this machine.`,
    "Install sops (for example via install_sops), then:",
    `Run: lockodile check ${ref}`,
    SOPS_RULE,
  ].join("\n")
}

/** The SOPS CLI could not decrypt the file because no matching decryption key was available. */
export function sopsKeyMissingRefusal(ref: string, binary: string, detail: string): string {
  return [
    `the secret reference "${ref}" was not decrypted.`,
    `The SOPS CLI (${binary}) found no matching decryption key: ${detail}`,
    "Ensure your age private key is at ~/.config/sops/age/keys.txt (or set SOPS_AGE_KEY_FILE), then:",
    `Run: lockodile check ${ref}`,
    SOPS_RULE,
  ].join("\n")
}

/** The SOPS CLI failed to decrypt or extract the reference for another reason. */
export function sopsReadFailedRefusal(ref: string, binary: string, detail: string): string {
  return [
    `the secret reference "${ref}" was not decrypted.`,
    `The SOPS CLI (${binary}) failed to read the reference: ${detail}`,
    "Verify the encrypted file and optional #key path, then:",
    `Run: lockodile check ${ref}`,
    SOPS_RULE,
  ].join("\n")
}
