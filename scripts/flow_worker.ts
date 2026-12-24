/**
 * Playwright Google Flow Automation Worker (SPEC.md §4)
 *
 * Verified live against https://flow.google.com/ using persistent Playwright Chromium
 * profile `.vault/chrome-flow-profile` (avoids colliding with macOS desktop Chrome):
 *   1. Reuses project URL in `.vault/flow_project_url.txt` (or creates a new project)
 *   2. Uploads reference Ingredients (`contrib/art-style-dossier.jpg`, `contrib/Wilma-Deering.jpeg`)
 *   3. Runs `/image` (Nano Banana 3, 16:9, x1) to generate a 1988 Anime OVA start frame
 *   4. Runs `/animate` (Veo 3.1, 16:9, x1) from that start frame with native SFX
 *   5. Downloads the rendered `.mp4` directly into `public/hd_assets/cutscenes/<id>.mp4`
 *
 * Usage:
 *   npm run flow:login                              # Sign in once to save session
 *   npm run flow:generate -- --dry-run              # Inspect render queue without browser
 *   npm run flow:generate -- --only CS_INTRO_TITLE  # Render a single cutscene
 *   npm run flow:generate -- --frame-only --only ID # Generate Nano Banana 3 start frame only for review
 *   npm run flow:generate                           # Render all approved pending cutscenes
 */

import fs from 'node:fs';
import path from 'node:path';
import { chromium, type BrowserContext, type Page } from 'playwright';

interface ManifestCutscene {
  id: string;
  title: string;
  type: 'world_or_npc' | 'involves_party';
  involves_party: boolean;
  approval_status: string;
  party_staging_choice?: string | null;
  render_mode?: string;
  duration_sec: number;
  output_file: string;
  ingredients: string[];
  flow_prompt: string;
}

interface ManifestFile {
  art_style_bible: {
    reference_dossier: string;
    wilma_reference: string;
    style_prompt_prefix: string;
  };
  cutscenes: ManifestCutscene[];
}

const FLOW_HOME_URL = 'https://flow.google.com/';
const PROFILE_DIR = path.resolve('.vault/chrome-flow-profile');
const PROJECT_URL_FILE = path.resolve('.vault/flow_project_url.txt');
const MANIFEST_PATH = path.resolve('cutscenes/manifest.json');
const PREVIEW_DIR = path.resolve('.vault/flow_previews');

function parseArgs(): {
  login: boolean;
  dryRun: boolean;
  force: boolean;
  frameOnly: boolean;
  headed: boolean;
  onlyId: string | null;
} {
  const args = process.argv.slice(2);
  const login = args.includes('--login');
  const dryRun = args.includes('--dry-run');
  const force = args.includes('--force');
  const frameOnly = args.includes('--frame-only');
  const headed = args.includes('--headed');
  const onlyIdx = args.indexOf('--only');
  const onlyId = onlyIdx >= 0 && args[onlyIdx + 1] ? args[onlyIdx + 1] : null;
  return { login, dryRun, force, frameOnly, headed, onlyId };
}

async function launchFlowBrowser(headless: boolean): Promise<BrowserContext> {
  fs.mkdirSync(PROFILE_DIR, { recursive: true });

  // Clean up stale SingletonLock when owning PID is dead
  const lockPath = path.join(PROFILE_DIR, 'SingletonLock');
  try {
    const linkTarget = fs.readlinkSync(lockPath);
    const pidMatch = linkTarget.match(/-(\d+)$/);
    if (pidMatch) {
      const pid = Number(pidMatch[1]);
      let alive = false;
      try {
        process.kill(pid, 0);
        alive = true;
      } catch {
        alive = false;
      }
      if (alive) {
        throw new Error(
          `Profile is already locked by a running browser (PID ${pid}). Close that window or run: kill -TERM ${pid}`
        );
      }
      fs.rmSync(lockPath, { force: true });
      fs.rmSync(path.join(PROFILE_DIR, 'SingletonSocket'), { force: true });
      fs.rmSync(path.join(PROFILE_DIR, 'SingletonCookie'), { force: true });
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes('already locked')) throw err;
  }

  // Use Playwright's bundled Chromium (headless by default for generation so it never steals focus/input)
  return await chromium.launchPersistentContext(PROFILE_DIR, {
    headless,
    channel: headless ? 'chromium' : undefined,
    acceptDownloads: true,
    viewport: { width: 1440, height: 900 },
    args: ['--disable-blink-features=AutomationControlled'],
  });
}

async function ensureProjectUrl(page: Page): Promise<string> {
  if (fs.existsSync(PROJECT_URL_FILE)) {
    const saved = fs.readFileSync(PROJECT_URL_FILE, 'utf-8').trim();
    if (saved.startsWith('https://flow.google.com/project/')) {
      return saved;
    }
  }
  await page.goto(FLOW_HOME_URL, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(4000);
  await page.getByRole('button', { name: /New project/i }).first().click();
  await page.waitForTimeout(4500);
  const projUrl = page.url();
  fs.writeFileSync(PROJECT_URL_FILE, projUrl);
  return projUrl;
}

async function attachOrUploadIngredient(page: Page, relPath: string): Promise<void> {
  const baseName = path.basename(relPath);
  const absPath = path.resolve(relPath);
  if (!fs.existsSync(absPath)) return;

  await page.getByRole('button', { name: /Add ingredients/i }).first().click();
  await page.waitForTimeout(1000);

  const overlay = page.locator('.cdk-overlay-pane').last();
  const existing = overlay.getByText(baseName, { exact: false }).first();
  if (await existing.isVisible().catch(() => false)) {
    await existing.click();
    await page.waitForTimeout(800);
  } else {
    const [fc] = await Promise.all([
      page.waitForEvent('filechooser', { timeout: 10000 }),
      overlay.getByRole('button', { name: /Upload media/i }).first().click(),
    ]);
    await fc.setFiles([absPath]);
    await page.waitForTimeout(1500);
    const agreeBtn = page.getByRole('button', { name: /I agree/i }).first();
    if (await agreeBtn.isVisible().catch(() => false)) {
      await agreeBtn.click();
    }
    await page.waitForTimeout(4500);
    const uploaded = overlay.getByText(baseName, { exact: false }).first();
    if (await uploaded.isVisible().catch(() => false)) {
      await uploaded.click();
      await page.waitForTimeout(700);
    }
  }

  const addBtn = overlay.getByRole('button', { name: /Add to prompt/i }).first();
  if ((await addBtn.isVisible().catch(() => false)) && (await addBtn.isEnabled().catch(() => false))) {
    await addBtn.click();
    await page.waitForTimeout(600);
  }
  const backdrop = page.locator('.cdk-overlay-backdrop-showing').first();
  if (await backdrop.isVisible().catch(() => false)) {
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
  }
}

async function configureVeo31(page: Page): Promise<void> {
  await page.getByRole('button', { name: /Settings trigger/i }).first().click();
  await page.waitForTimeout(700);
  const x1 = page.getByRole('radio', { name: /^x1$/i }).first();
  if (await x1.isVisible().catch(() => false)) await x1.click();
  await page.waitForTimeout(300);

  const modelBtn = page.getByRole('button', { name: /Select model family/i }).first();
  if (await modelBtn.isVisible().catch(() => false)) {
    await modelBtn.click();
    await page.waitForTimeout(700);
    const veoOpt = page.locator('[role=menuitem], [role=option]').filter({ hasText: /Veo 3\.1/i }).first();
    if ((await veoOpt.count()) > 0) await veoOpt.click();
    else await page.keyboard.press('Escape');
  }
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
}

async function renderCutsceneInFlow(
  ctx: BrowserContext,
  page: Page,
  projectUrl: string,
  entry: ManifestCutscene,
  stylePrefix: string,
  frameOnly: boolean
): Promise<void> {
  const outPath = path.resolve(entry.output_file);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.mkdirSync(PREVIEW_DIR, { recursive: true });

  console.log(`\n[FLOW] Step 1 — Nano Banana 3 start frame for ${entry.id}`);
  await page.goto(projectUrl, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3500);

  const box = page.locator('[role=textbox]').first();
  await box.click();
  await page.keyboard.type('/image');
  await page.waitForTimeout(700);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(800);

  for (const ing of entry.ingredients) {
    await attachOrUploadIngredient(page, ing);
  }

  const framePrompt = `Strictly match the authentic 1988 Japanese sci-fi anime OVA hand-drawn cel-shaded art style (${stylePrefix}, NO 3D CGI, NO text, NO borders). ${entry.flow_prompt}`;
  await box.click();
  await page.keyboard.type(framePrompt, { delay: 3 });
  await page.waitForTimeout(500);
  await page.getByRole('button', { name: /Start generation/i }).first().click();

  // Wait up to 90s for Nano Banana 3 image
  for (let i = 0; i < 45; i++) {
    await page.waitForTimeout(2000);
    const ready = await page.locator('img').evaluateAll((els) =>
      els.some((img) => {
        const r = img.getBoundingClientRect();
        return r.width > 300 && r.height > 160 && (img as HTMLImageElement).complete && (img as HTMLImageElement).naturalWidth > 400;
      })
    );
    if (i >= 5 && ready) {
      await page.waitForTimeout(2000);
      break;
    }
  }

  const previewPng = path.join(PREVIEW_DIR, `${entry.id}_start_frame.png`);
  const imgs = page.locator('img');
  const cnt = await imgs.count();
  for (let i = cnt - 1; i >= 0; i--) {
    const el = imgs.nth(i);
    const rect = await el.boundingBox().catch(() => null);
    if (rect && rect.width > 300 && rect.height > 160) {
      await el.screenshot({ path: previewPng });
      console.log(`[FLOW] Saved Nano Banana 3 preview -> ${previewPng}`);
      break;
    }
  }

  if (frameOnly) return;

  // Step 2: Animate start frame in Veo 3.1
  console.log(`[FLOW] Step 2 — Veo 3.1 animation (${entry.duration_sec}s) for ${entry.id}`);
  await box.click();
  await page.keyboard.type('/animate');
  await page.waitForTimeout(700);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(900);

  await configureVeo31(page);

  // Upload the exact preview PNG with unique filename into the Start picker so it never grabs a reference sheet!
  await page.getByRole('button', { name: /^Start$/i }).first().click();
  await page.waitForTimeout(1000);
  const overlay = page.locator('.cdk-overlay-pane').last();
  const baseStartName = path.basename(previewPng);
  const [fcStart] = await Promise.all([
    page.waitForEvent('filechooser', { timeout: 10000 }),
    overlay.getByRole('button', { name: /Upload media/i }).first().click(),
  ]);
  await fcStart.setFiles([previewPng]);
  await page.waitForTimeout(1200);
  const agreeBtn = page.getByRole('button', { name: /I agree/i }).first();
  if (await agreeBtn.isVisible().catch(() => false)) await agreeBtn.click();
  await page.waitForTimeout(5500);
  const exactRow = overlay.getByText(baseStartName, { exact: false }).first();
  await exactRow.waitFor({ state: 'visible', timeout: 10000 });
  await exactRow.click();
  await page.waitForTimeout(900);
  const addBtn = overlay.getByRole('button', { name: /Add to prompt|Select|Confirm|Use/i }).first();
  if ((await addBtn.isVisible().catch(() => false)) && (await addBtn.isEnabled().catch(() => false))) {
    await addBtn.click();
  }
  const backdrop = page.locator('.cdk-overlay-backdrop-showing').first();
  if (await backdrop.isVisible().catch(() => false)) await page.keyboard.press('Escape');
  await page.waitForTimeout(500);

  await box.click();
  await page.keyboard.type(
    `1988 Japanese sci-fi anime OVA 2D cel animation with crisp ink linework and native SFX: ${entry.flow_prompt}`,
    { delay: 3 }
  );
  await page.waitForTimeout(500);
  const beforeImgs = await page.locator('img').count();
  await page.getByRole('button', { name: /Start generation/i }).first().click();

  // Poll until new rendered video thumbnail card appears (typically 45-90s)
  for (let i = 0; i < 60; i++) {
    await page.waitForTimeout(3000);
    const nowImgs = await page.locator('img').count();
    if (i >= 10 && nowImgs > beforeImgs) {
      await page.waitForTimeout(3000);
      break;
    }
  }

  // Open the newest media card modal and download the authenticated <video> stream
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.waitForTimeout(600);
  const allImgs = page.locator('img');
  const total = await allImgs.count();
  for (let i = total - 1; i >= 0; i--) {
    const el = allImgs.nth(i);
    const r = await el.boundingBox().catch(() => null);
    if (r && r.width > 300 && r.height > 160) {
      await el.click();
      break;
    }
  }
  await page.waitForTimeout(2500);

  const srcs = await page.locator('video').evaluateAll((els) =>
    els
      .map((v) => (v as HTMLVideoElement).currentSrc || (v as HTMLVideoElement).src || '')
      .filter((s) => s.startsWith('http'))
  );
  if (srcs.length > 0) {
    const resp = await ctx.request.get(srcs[0]);
    if (resp.ok()) {
      const buf = await resp.body();
      fs.writeFileSync(outPath, buf);
      console.log(`[FLOW] Saved ${outPath} (${(buf.length / (1024 * 1024)).toFixed(2)} MB)`);
      return;
    }
  }
  throw new Error(`Could not locate downloadable <video> stream for ${entry.id}`);
}

async function main(): Promise<void> {
  const { login, dryRun, force, frameOnly, headed, onlyId } = parseArgs();

  if (login) {
    console.log(`Opening Google Flow (${FLOW_HOME_URL}) with persistent profile:\n  ${PROFILE_DIR}`);
    console.log('Sign into your Google account in the browser window, then close the window when done.');
    const context = await launchFlowBrowser(false);
    const page = context.pages()[0] ?? (await context.newPage());
    await page.goto(FLOW_HOME_URL, { waitUntil: 'domcontentloaded' });
    await new Promise<void>((resolve) => {
      let done = false;
      const finish = async () => {
        if (done) return;
        done = true;
        await context.close().catch(() => {});
        resolve();
      };
      context.on('close', () => void finish());
      page.on('close', () => {
        if (context.pages().length === 0) void finish();
      });
      process.once('SIGINT', () => void finish());
    });
    console.log('Profile saved cleanly! You can now run: npm run flow:generate -- --only <ID>');
    return;
  }

  if (!fs.existsSync(MANIFEST_PATH)) {
    throw new Error(`Missing manifest at ${MANIFEST_PATH}`);
  }

  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf-8')) as ManifestFile;
  const eligible = manifest.cutscenes.filter((cs) => {
    if (onlyId && cs.id !== onlyId) return false;
    if (cs.approval_status !== 'ready_for_flow' && cs.approval_status !== 'approved') {
      console.log(`[SKIP] ${cs.id} — approval_status=${cs.approval_status}`);
      return false;
    }
    if (!force && !frameOnly && fs.existsSync(path.resolve(cs.output_file))) {
      console.log(`[SKIP] ${cs.id} — already exists at ${cs.output_file}`);
      return false;
    }
    return true;
  });

  console.log(`=== GOOGLE FLOW WORKER QUEUE (${eligible.length} cutscenes) ===`);
  for (const cs of eligible) {
    console.log(
      `  • ${cs.id} [${cs.type}${cs.party_staging_choice ? `:${cs.party_staging_choice}` : ''}] (${cs.duration_sec}s) -> ${cs.output_file}`
    );
  }

  if (dryRun || eligible.length === 0) {
    console.log(dryRun ? '\nDry run complete (no browser launched).' : '\nNothing to render.');
    return;
  }

  const context = await launchFlowBrowser(!headed);
  try {
    const page = context.pages()[0] ?? (await context.newPage());
    const projectUrl = await ensureProjectUrl(page);
    for (const cs of eligible) {
      await renderCutsceneInFlow(
        context,
        page,
        projectUrl,
        cs,
        manifest.art_style_bible.style_prompt_prefix,
        frameOnly
      );
    }
  } finally {
    await context.close();
  }
}

main().catch((err) => {
  console.error('[FLOW ERROR]', err);
  process.exit(1);
});
