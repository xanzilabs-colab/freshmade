export function isExternalImageUrl(path: string | null): boolean {
  return Boolean(path && /^https?:\/\//i.test(path));
}

export function catalogImageUrl(path: string | null, storageUrl: (path: string) => string): string | null {
  if (!path) return null;
  if (/^\/demo\/(logos|covers|menus)\/[a-z0-9-]+\.svg$/.test(path)) return path;
  try {
    const url = new URL(path);
    if (url.protocol !== "https:") return null;
    if (url.hostname === "images.ctfassets.net") {
      url.searchParams.set("w", "640");
      url.searchParams.set("h", "480");
      url.searchParams.set("fit", "fill");
      url.searchParams.set("fm", "webp");
      url.searchParams.set("q", "75");
    }
    return url.toString();
  } catch {
    // Storage object paths are relative and are resolved by the caller.
  }
  return storageUrl(path);
}
