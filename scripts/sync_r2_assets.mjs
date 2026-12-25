#!/usr/bin/env node
/**
 * Syncs public/hd_assets/ to Cloudflare R2 (bucket: buck-rogers-hd-assets) with
 * incremental SHA-256 caching so only new or modified files are uploaded.
 *
 * Prerequisites:
 *   1. Enable R2 once in the Cloudflare Dashboard (free tier: 10 GB storage, $0 egress).
 *   2. Run: npm run assets:sync
 *   3. Attach custom domain in Cloudflare R2 (or via wrangler r2 bucket domain add):
 *        buckrogers-assets.smexagon.io
 *   4. Deploy lean app pointing to R2:
 *        npm run deploy:r2
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';

const BUCKET = process.env.R2_BUCKET || 'buck-rogers-hd-assets';
const ASSETS_DIR = path.resolve('public/hd_assets');
const CACHE_PATH = path.resolve('.vault/r2-sync-cache.json');
const CONCURRENCY = Number(process.env.R2_SYNC_CONCURRENCY || 4);
const PACING_MS = Number(process.env.R2_SYNC_PACING_MS || 220);
const LOCAL_WRANGLER = path.resolve('node_modules/.bin/wrangler');
const USE_LOCAL_WRANGLER = fs.existsSync(LOCAL_WRANGLER);

const CONTENT_TYPES = {
  '.mp4': 'video/mp4',
  '.mp3': 'audio/mpeg',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.json': 'application/json',
};

function walk(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'voice_auditions') continue;
      out.push(...walk(full));
    } else if (entry.isFile()) {
      out.push(full);
    }
  }
  return out;
}

function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex');
}

function runWrangler(args) {
  return new Promise((resolve, reject) => {
    const cmd = USE_LOCAL_WRANGLER ? LOCAL_WRANGLER : 'npx';
    const fullArgs = USE_LOCAL_WRANGLER ? args : ['--yes', 'wrangler', ...args];
    const child = spawn(cmd, fullArgs, {
      env: { ...process.env, CI: 'true', WRANGLER_HIDE_BANNER: 'true' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stderr = '';
    child.stderr.on('data', (d) => (stderr += d.toString()));
    child.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(stderr.trim() || `wrangler exited with ${code}`));
    });
  });
}

async function putWithRetry(args, maxAttempts = 6) {
  let lastErr;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      await runWrangler(args);
      if (PACING_MS > 0) await new Promise((r) => setTimeout(r, PACING_MS));
      return;
    } catch (e) {
      lastErr = e;
      if (attempt < maxAttempts) {
        const is429 = String(e?.message || '').includes('429');
        const waitMs = is429 ? Math.min(30000, attempt * 4000) : attempt * 1500;
        await new Promise((r) => setTimeout(r, waitMs));
      }
    }
  }
  throw lastErr;
}

async function main() {
  if (!fs.existsSync(ASSETS_DIR)) {
    console.error(`Missing ${ASSETS_DIR}`);
    process.exit(1);
  }

  // Ensure bucket exists (non-interactive via CI=true)
  try {
    execFileSync('npx', ['--yes', 'wrangler', 'r2', 'bucket', 'create', BUCKET], {
      env: { ...process.env, CI: 'true', WRANGLER_HIDE_BANNER: 'true' },
      stdio: 'pipe',
    });
    console.log(`[r2-sync] Created R2 bucket "${BUCKET}".`);
  } catch (err) {
    const msg = String(err?.stderr || err?.message || err);
    if (msg.includes('10042') || msg.includes('Please enable R2')) {
      console.error(
        '\n[r2-sync] R2 is not enabled on this Cloudflare account yet.\n' +
          'Enable R2 (free tier) in Cloudflare Dashboard -> R2 Object Storage, then re-run `npm run assets:sync`.\n'
      );
      process.exit(1);
    }
    // 10004 = bucket already exists; continue safely
  }

  let cache = {};
  if (fs.existsSync(CACHE_PATH)) {
    try {
      cache = JSON.parse(fs.readFileSync(CACHE_PATH, 'utf8'));
    } catch {
      cache = {};
    }
  }

  const files = walk(ASSETS_DIR);
  const queue = [];
  for (const fullPath of files) {
    const rel = path.relative(path.resolve('public'), fullPath).replace(/\\/g, '/');
    const hash = sha256File(fullPath);
    if (cache[rel] !== hash) {
      queue.push({ fullPath, key: rel, hash });
    }
  }

  console.log(
    `[r2-sync] Found ${files.length} asset files; ${queue.length} new/changed to upload to r2://${BUCKET}`
  );
  if (queue.length === 0) return;

  let uploaded = 0;
  let failed = 0;
  const saveCache = () => {
    fs.mkdirSync(path.dirname(CACHE_PATH), { recursive: true });
    fs.writeFileSync(CACHE_PATH, JSON.stringify(cache, null, 2));
  };

  let cursor = 0;
  const worker = async () => {
    while (cursor < queue.length) {
      const item = queue[cursor++];
      const ext = path.extname(item.fullPath).toLowerCase();
      const ct = CONTENT_TYPES[ext] || 'application/octet-stream';
      try {
        await putWithRetry([
          'r2',
          'object',
          'put',
          `${BUCKET}/${item.key}`,
          '--file',
          item.fullPath,
          '--content-type',
          ct,
          '--cache-control',
          'private, max-age=86400',
          '--remote',
        ]);
        cache[item.key] = item.hash;
        uploaded++;
        if (uploaded % 100 === 0 || uploaded === queue.length) {
          saveCache();
          console.log(`[r2-sync] Uploaded ${uploaded}/${queue.length} (${item.key})`);
        }
      } catch (e) {
        failed++;
        console.error(`[r2-sync] FAILED ${item.key}: ${e.message}`);
      }
    }
  };

  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, queue.length) }, () => worker()));
  saveCache();

  console.log(`[r2-sync] Done. Uploaded=${uploaded}, Failed=${failed}`);
  if (failed > 0) process.exit(1);
}

main();
