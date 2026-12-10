/** Markdown requires a fence longer than any run of backticks inside the block. */
export function codeFence(text: string, minimum: 1 | 3 = 3): string {
  let length: number = minimum;
  for (const match of text.matchAll(minimum === 3 ? /`{3,}/g : /`+/g)) {
    length = Math.max(length, match[0].length + 1);
  }
  return '`'.repeat(length);
}
