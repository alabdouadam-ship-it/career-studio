/** Recognizable draft markers, never evidence that the remaining facts are verified. */
export function confirmationMarkers(text: string): string[] {
  return Array.from(new Set(Array.from(text.matchAll(/\[(?:à confirmer|a confirmer|to confirm)\s*[:：]\s*([^\]]+)\]/giu), (match) => match[1].trim()).filter(Boolean)));
}
