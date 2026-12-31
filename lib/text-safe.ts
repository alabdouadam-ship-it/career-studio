// UTF-16 surrogate-safe string truncation and lone-surrogate sanitization.
// Prevents cutting inside emoji/supplementary code points (which produces a lone
// surrogate that Postgres jsonb rejects with an unrecoverable error).

const SURROGATE_RE = /[\uD800-\uDFFF]/;

/** Removes unpaired UTF-16 high/low surrogates while preserving valid surrogate pairs. */
export function stripLoneSurrogates(value: string): string {
  if (!SURROGATE_RE.test(value)) return value;
  let out = "";
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      if (i + 1 < value.length) {
        const next = value.charCodeAt(i + 1);
        if (next >= 0xdc00 && next <= 0xdfff) {
          out += value[i] + value[i + 1];
          i += 1;
        }
      }
    } else if (code < 0xdc00 || code > 0xdfff) {
      out += value[i];
    }
  }
  return out;
}

/**
 * Slices `value` to at most `max` UTF-16 code units without ever splitting a
 * surrogate pair, and strips any pre-existing lone surrogates.
 */
export function safeSlice(value: string, max: number): string {
  if (max <= 0 || !value) return "";
  if (value.length <= max) return stripLoneSurrogates(value);
  let end = max;
  const last = value.charCodeAt(end - 1);
  const next = value.charCodeAt(end);
  if (last >= 0xd800 && last <= 0xdbff && next >= 0xdc00 && next <= 0xdfff) {
    end -= 1;
  }
  return stripLoneSurrogates(value.slice(0, end));
}
