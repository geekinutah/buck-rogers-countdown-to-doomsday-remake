const RAW_ASSET_BASE = (import.meta.env.VITE_ASSET_BASE_URL ?? '').trim().replace(/\/+$/, '');

/**
 * Resolves an `/hd_assets/...` path against `VITE_ASSET_BASE_URL` when configured
 * (for example, `https://buckrogers-assets.smexagon.io` backed by Cloudflare R2),
 * or keeps the relative `/hd_assets/...` URL for local dev and bundled Workers Static Assets.
 */
export function hdAssetUrl(path: string): string {
  if (!path) return path;
  if (/^https?:\/\//i.test(path)) return path;
  const normalized = path.startsWith('public/')
    ? `/${path.slice('public/'.length)}`
    : path.startsWith('/')
    ? path
    : `/${path}`;
  if (!RAW_ASSET_BASE || !normalized.startsWith('/hd_assets/')) {
    return normalized;
  }
  return `${RAW_ASSET_BASE}${normalized}`;
}
