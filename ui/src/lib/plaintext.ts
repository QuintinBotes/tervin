/**
 * A file's text with every character that would hide or reorder what it says written out, so
 * what a person consents to is what they read: the file arrived with somebody's clone.
 */
export function plainText(text: string): string {
  // A literal "<U+" is written out too, so no text in the file reads as one of these escapes.
  return text.replace(
    /<(?=U\+)|(?![\n\t])[\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}\u2028\u2029\u2800]/gu,
    (c) => `<U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}>`,
  );
}
