/** `text` without its trailing run of `char` (one character). A loop, so it stays linear on any input. */
export function trimTrailing(text: string, char: string): string {
  let end = text.length;
  while (end > 0 && text[end - 1] === char) end -= 1;
  return text.slice(0, end);
}
