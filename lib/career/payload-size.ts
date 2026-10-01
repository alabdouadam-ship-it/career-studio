// Leave 1 MiB for the Server Action envelope beneath its 4 MiB HTTP limit.
export const MAX_SAVE_BYTES = 3 * 1024 * 1024;
export const SAVE_SIZE_MESSAGE = "The selected information is too large to save in one import. Select fewer items or import a shorter CV. Your review is still available.";
export function savePayloadFits(value: unknown): boolean {
  try { return new TextEncoder().encode(JSON.stringify(value)).byteLength <= MAX_SAVE_BYTES; }
  catch { return false; }
}
