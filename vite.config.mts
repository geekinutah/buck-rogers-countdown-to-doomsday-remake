import { defineConfig, type Plugin } from 'vite';
import fs from 'node:fs';
import path from 'node:path';
import tailwindcss from '@tailwindcss/vite';

/**
 * When VITE_ASSET_BASE_URL is configured (e.g., Cloudflare R2 custom domain),
 * strip the copied dist/hd_assets directory so the Workers Static Assets deploy
 * stays lean (~12 MB) and Git CI does not need public/hd_assets/ checked in.
 */
function stripRemoteHdAssetsPlugin(): Plugin {
  return {
    name: 'strip-remote-hd-assets',
    apply: 'build',
    closeBundle() {
      const strip =
        process.env.STRIP_HD_ASSETS === '1' ||
        Boolean((process.env.VITE_ASSET_BASE_URL ?? '').trim());
      if (!strip) return;
      const distHdAssets = path.resolve(__dirname, 'dist/hd_assets');
      if (fs.existsSync(distHdAssets)) {
        fs.rmSync(distHdAssets, { recursive: true, force: true });
        console.log(
          `[strip-remote-hd-assets] Removed dist/hd_assets (served from private R2 binding / remote base)`
        );
      }
    },
  };
}

export default defineConfig({
  plugins: [tailwindcss(), stripRemoteHdAssetsPlugin()],
  build: {
    target: 'esnext',
  },
  server: {
    port: 5173,
    strictPort: false,
    watch: {
      ignored: [
        path.resolve(__dirname, 'public/hd_assets') + '/**',
        path.resolve(__dirname, 'public/data') + '/**',
        path.resolve(__dirname, 'cutscenes') + '/**',
        path.resolve(__dirname, 'data') + '/**',
      ],
    },
  },
});
