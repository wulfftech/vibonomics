/**
 * A key's name, with the start of its hash when another key has the same name (an old "ClaudeCode" and its
 * replacement), so the two can be told apart.
 */
export function keyLabel(keys: readonly { hash: string; name: string }[], key: { hash: string; name: string }): string {
  return keys.some((other) => other.hash !== key.hash && other.name === key.name)
    ? `${key.name} #${key.hash.slice(0, 6)}`
    : key.name;
}
