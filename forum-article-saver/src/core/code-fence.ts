/** Markdown requires a fence longer than any run of backticks inside the block. */
export function codeFence(text: string): string {
  let length = 3;
  for (const match of text.matchAll(/`{3,}/g)) {
    length = Math.max(length, match[0].length + 1);
  }
  return '`'.repeat(length);
}
