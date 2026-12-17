// Where bare GET / and public CORS headers point: the public marketing site. Any value that is not
// an http(s) URL falls back to the hosted site, so a typo in the env var cannot break the routes.
export const DEFAULT_PUBLIC_SITE_URL = "https://speed-to-lead-voice.pages.dev";

export function publicSiteUrl(raw: string | undefined): string {
  const value = raw?.trim();
  if (!value) return DEFAULT_PUBLIC_SITE_URL;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:" ? url.toString() : DEFAULT_PUBLIC_SITE_URL;
  } catch {
    return DEFAULT_PUBLIC_SITE_URL;
  }
}

export function publicSiteOrigin(raw: string | undefined): string {
  try {
    return new URL(publicSiteUrl(raw)).origin;
  } catch {
    return DEFAULT_PUBLIC_SITE_URL;
  }
}
