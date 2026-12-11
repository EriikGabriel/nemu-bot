/** Joins message fragments using Discord line breaks. */
export function brBuilder(...parts: (string | number | false | null | undefined)[]) {
  return parts.filter((part) => part !== false && part != null).join("\n")
}
