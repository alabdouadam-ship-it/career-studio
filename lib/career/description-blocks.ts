/** Preserve the author's paragraphs and explicit bullets; never invent content. */
export function descriptionBlocks(text: string): Array<{ kind: "paragraph" | "list"; lines: string[] }> {
  const blocks: Array<{ kind: "paragraph" | "list"; lines: string[] }> = [];
  let current: (typeof blocks)[number] | undefined;
  for (const line of text.replace(/\r\n?/g, "\n").split("\n")) {
    if (!line.trim()) { current = undefined; continue; }
    const bullet = /^\s*(?:[-*•–—▪‣]|\d+[.)])\s+(.+)$/.exec(line);
    const kind = bullet ? "list" : "paragraph";
    if (!current || current.kind !== kind) { current = { kind, lines: [] }; blocks.push(current); }
    current.lines.push(bullet ? bullet[1] : line);
  }
  return blocks;
}
