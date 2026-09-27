// Links shown on the CV: a safe, clickable address and a short label.

/** A clickable http(s) address for what the user typed, or null when it is not a web address. */
export function toHref(value: string): string | null {
  const raw = value.trim();
  if (!raw) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : "https://" + raw.replace(/^\/+/, "");
  try {
    const url = new URL(withScheme);
    // Only web links: never javascript:, data:, or file: addresses.
    if (!/^https?:$/.test(url.protocol) || !url.hostname.includes(".")) return null;
    return url.toString();
  } catch {
    return null;
  }
}

/** LinkedIn profile address; a bare handle ("adele-martin" or "in/adele-martin") is completed. */
export function linkedinHref(value: string): string | null {
  const raw = value.trim().replace(/^@/, "");
  if (/^(in\/)?[\p{L}\p{N}_-]{3,100}\/?$/u.test(raw)) {
    return toHref("https://www.linkedin.com/in/" + raw.replace(/^in\//, "").replace(/\/$/, ""));
  }
  return toHref(raw);
}

/** Short label for a link: no scheme, "www.", query, or trailing slash (e.g. linkedin.com/in/adele-martin). */
export function shortLink(href: string, max = 48): string {
  try {
    const url = new URL(href);
    const host = url.hostname.replace(/^www\./, "");
    let path = url.pathname;
    try {
      path = decodeURIComponent(path);
    } catch {
      // Keep the encoded path when it is not valid UTF-8.
    }
    path = path.replace(/\/+$/, "");
    const label = host + path;
    if (label.length <= max) return label;
    const last = path.split("/").filter(Boolean).pop() ?? "";
    return `${host}/…/${last}`.slice(0, max);
  } catch {
    return href;
  }
}
