export function catalogImageUrl(path: string | null, storageUrl: (path: string) => string): string | null {
  if (!path) return null;
  if (/^\/demo\/(logos|covers|menus)\/[a-z0-9-]+\.svg$/.test(path)) return path;
  try {
    const url = new URL(path);
    return url.protocol === "https:" ? path : null;
  } catch {
    // Storage object paths are relative and are resolved by the caller.
  }
  return storageUrl(path);
}
