export function catalogImageUrl(path: string | null, storageUrl: (path: string) => string): string | null {
  if (!path) return null;
  if (/^\/demo\/(logos|covers|menus)\/[a-z0-9-]+\.svg$/.test(path)) return path;
  return storageUrl(path);
}
