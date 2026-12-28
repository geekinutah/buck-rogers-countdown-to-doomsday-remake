import { Application, Assets, Container, Graphics, Sprite, Text, TextStyle, Texture } from 'pixi.js';
import type { Direction, GeoCell } from '../engine/types';
import { type ExplorationState } from '../engine/eclRunner';
import { hdAssetUrl } from '../engine/assetUrl';

const DX = [0, 1, 0, -1];
const DY = [-1, 0, 1, 0];

interface LerpAnim {
  kind: 'forward' | 'backward' | 'turnLeft' | 'turnRight' | 'bump';
  startMs: number;
  durationMs: number;
}

export interface CorridorSpriteOverlay {
  canonicalId: string;
  spriteKey: string;
  distance: number; // 2 = far, 1 = mid, 0 = close
  prevDistance: number;
  stepStartMs: number;
  isAdvancing: boolean;
  label: string;
}

interface Pt {
  x: number;
  y: number;
}

// Deterministic skyline buildings for outdoor Chicagorg / Mars / Venus horizons
const CHICAGORG_SKYLINE: Array<{ u: number; w: number; h: number; windows: number }> = [
  { u: 0.02, w: 0.045, h: 0.34, windows: 4 },
  { u: 0.075, w: 0.032, h: 0.56, windows: 6 },
  { u: 0.115, w: 0.055, h: 0.42, windows: 5 },
  { u: 0.18, w: 0.038, h: 0.72, windows: 8 },
  { u: 0.225, w: 0.06, h: 0.48, windows: 5 },
  { u: 0.3, w: 0.042, h: 0.62, windows: 7 },
  { u: 0.35, w: 0.05, h: 0.38, windows: 4 },
  { u: 0.41, w: 0.035, h: 0.66, windows: 7 },
  { u: 0.46, w: 0.062, h: 0.46, windows: 5 },
  { u: 0.535, w: 0.04, h: 0.78, windows: 9 },
  { u: 0.585, w: 0.048, h: 0.52, windows: 6 },
  { u: 0.645, w: 0.058, h: 0.4, windows: 4 },
  { u: 0.715, w: 0.034, h: 0.64, windows: 7 },
  { u: 0.76, w: 0.052, h: 0.45, windows: 5 },
  { u: 0.825, w: 0.042, h: 0.7, windows: 8 },
  { u: 0.88, w: 0.055, h: 0.36, windows: 4 },
  { u: 0.945, w: 0.045, h: 0.54, windows: 6 },
];

export interface CorridorCountdownBanner {
  label: string;
  steps: number;
  urgent?: boolean;
}

export type CorridorLandmarkKind = 'none' | 'lift' | 'ladder' | 'airshaft' | 'console' | 'airlock';

export class Corridor3DRenderer {
  private container = new Container();
  private gfx = new Graphics();
  private spriteShadowGfx = new Graphics();
  private encounterSprite = new Sprite();
  private hudOverlay = new Graphics();
  private sectorBadge: Text;
  private contactBadge: Text;
  private compassText: Text;
  private coordsText: Text;
  private countdownText: Text;
  private countdownBanner: CorridorCountdownBanner | null = null;
  private anim: LerpAnim | null = null;
  private activeSprite: CorridorSpriteOverlay | null = null;
  private spriteTextures = new Map<string, Texture>();
  private loadingSprites = new Set<string>();
  private particles: Array<{ x: number; y: number; vx: number; vy: number; alpha: number }> = [];
  private time = 0;

  constructor(private app: Application) {
    this.container.addChild(this.gfx);
    this.container.addChild(this.spriteShadowGfx);
    this.encounterSprite.anchor.set(0.5, 1.0);
    this.encounterSprite.visible = false;
    this.container.addChild(this.encounterSprite);
    this.container.addChild(this.hudOverlay);

    this.sectorBadge = new Text({
      text: '',
      style: new TextStyle({
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
        fontSize: 12,
        fontWeight: 'bold',
        fill: '#fde047',
        letterSpacing: 1.4,
        dropShadow: { color: '#000000', alpha: 0.95, distance: 2, blur: 2 },
      }),
    });
    this.sectorBadge.x = 16;
    this.sectorBadge.y = 12;
    this.container.addChild(this.sectorBadge);

    this.contactBadge = new Text({
      text: '',
      style: new TextStyle({
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
        fontSize: 12,
        fontWeight: 'bold',
        fill: '#38bdf8',
        letterSpacing: 1.2,
        dropShadow: { color: '#000000', alpha: 0.95, distance: 2, blur: 3 },
      }),
    });
    this.contactBadge.anchor.set(1, 0);
    this.container.addChild(this.contactBadge);

    this.compassText = new Text({
      text: 'N',
      style: new TextStyle({
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
        fontSize: 12,
        fontWeight: 'bold',
        fill: '#fde047',
        letterSpacing: 2,
        dropShadow: { color: '#000000', alpha: 0.95, distance: 1, blur: 2 },
      }),
    });
    this.compassText.anchor.set(0.5, 0);
    this.container.addChild(this.compassText);

    this.coordsText = new Text({
      text: '',
      style: new TextStyle({
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
        fontSize: 11,
        fontWeight: 'bold',
        fill: '#7dd3fc',
        letterSpacing: 1,
        dropShadow: { color: '#000000', alpha: 0.95, distance: 1, blur: 2 },
      }),
    });
    this.coordsText.anchor.set(1, 0);
    this.container.addChild(this.coordsText);

    this.countdownText = new Text({
      text: '',
      style: new TextStyle({
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
        fontSize: 12,
        fontWeight: 'bold',
        fill: '#fda4af',
        letterSpacing: 1.4,
        dropShadow: { color: '#000000', alpha: 0.95, distance: 2, blur: 3 },
      }),
    });
    this.countdownText.anchor.set(0.5, 0);
    this.countdownText.visible = false;
    this.container.addChild(this.countdownText);

    for (let i = 0; i < 32; i++) {
      this.particles.push({
        x: Math.random(),
        y: Math.random(),
        vx: (Math.random() - 0.5) * 0.0014,
        vy: (Math.random() - 0.5) * 0.0014,
        alpha: 0.25 + Math.random() * 0.55,
      });
    }
  }

  public getView(): Container {
    return this.container;
  }

  // 150ms smooth lerp movement / turn trigger (SPEC.md §2)
  public triggerLerp(kind: LerpAnim['kind']): void {
    this.anim = { kind, startMs: performance.now(), durationMs: 150 };
  }

  public setCorridorSprite(
    canonicalId: string,
    spriteKey: string,
    distance: number,
    isAdvancing: boolean,
    label?: string
  ): void {
    const clamped = Math.max(0, Math.min(2, distance));
    const prevDistance =
      this.activeSprite && this.activeSprite.canonicalId === canonicalId
        ? this.activeSprite.distance
        : clamped;
    this.activeSprite = {
      canonicalId,
      spriteKey,
      distance: clamped,
      prevDistance,
      stepStartMs: performance.now(),
      isAdvancing,
      label: label ?? spriteKey,
    };
    this.ensureSpriteTexture(canonicalId);
  }

  public clearCorridorSprite(): void {
    this.activeSprite = null;
    this.encounterSprite.visible = false;
    this.spriteShadowGfx.clear();
    this.contactBadge.text = '';
  }

  public setCountdownBanner(banner: CorridorCountdownBanner | null): void {
    this.countdownBanner = banner;
  }

  private resolveDoorBarrier(eclKey: string, wallId: number, rawBarrier: number): number {
    if (rawBarrier > 0) return rawBarrier;
    if ((eclKey === 'ECL3_B48' || eclKey === 'ECL3_B49') && (wallId === 7 || wallId === 13)) {
      return 1;
    }
    return 0;
  }

  private getCellLandmark(eclKey: string, cell: GeoCell, tx: number, ty: number): CorridorLandmarkKind {
    const ev = (cell.event ?? 0) & 63;
    if (eclKey === 'ECL6_B98') {
      if (tx === 0 && ty === 9) return 'console';
      if (ev === 1 || ev === 2) return 'lift';
    } else if (eclKey === 'ECL2_B35') {
      if (tx === 9 && ty === 4) return 'console';
      if (tx === 0 && ty === 6) return 'airlock';
    } else if (eclKey === 'ECL3_B52') {
      if (ev === 1) return 'lift';
      if (tx === 8 && ty === 3) return 'airlock';
    } else if (
      (eclKey === 'ECL3_B50' || eclKey === 'ECL5_B82' || eclKey === 'ECL6_B97') &&
      ev === 1
    ) {
      return 'lift';
    } else if (eclKey === 'ECL2_B32' || eclKey === 'ECL2_B33') {
      if (eclKey === 'ECL2_B32' && ev === 2) return 'console';
      if (ev === 5 || ev === 6) return 'airshaft';
      if (ev === 4 || ev === 7 || ev === 8 || ev === 9 || ev === 10) return 'ladder';
    }
    return 'none';
  }

  private drawTileLandmark3D(
    g: Graphics,
    project: (wx: number, wy: number, wz: number) => Pt,
    col: number,
    zCenter: number,
    wallTopY: number,
    wallBotY: number,
    landmark: CorridorLandmarkKind,
    depthShade: number
  ): void {
    if (landmark === 'none' || depthShade < 0.28) return;
    const pulse = 0.65 + 0.35 * Math.sin(this.time * 4.2);

    if (landmark === 'lift') {
      // Glowing Lift Deck Pad + twin vertical energy guide rails
      const p0 = project(col - 0.32, wallBotY + 0.01, zCenter - 0.28);
      const p1 = project(col + 0.32, wallBotY + 0.01, zCenter - 0.28);
      const p2 = project(col + 0.32, wallBotY + 0.01, zCenter + 0.28);
      const p3 = project(col - 0.32, wallBotY + 0.01, zCenter + 0.28);
      g.poly([p0.x, p0.y, p1.x, p1.y, p2.x, p2.y, p3.x, p3.y])
        .fill({ color: 0x0c4a6e, alpha: 0.55 * depthShade })
        .stroke({ color: 0x38bdf8, width: Math.max(1.2, 2.2 * depthShade), alpha: 0.9 * pulse });

      const c0 = project(col - 0.26, wallTopY - 0.02, zCenter);
      const c1 = project(col + 0.26, wallTopY - 0.02, zCenter);
      const b0 = project(col - 0.26, wallBotY + 0.01, zCenter);
      const b1 = project(col + 0.26, wallBotY + 0.01, zCenter);
      g.moveTo(b0.x, b0.y)
        .lineTo(c0.x, c0.y)
        .moveTo(b1.x, b1.y)
        .lineTo(c1.x, c1.y)
        .stroke({ color: 0xfbbf24, width: Math.max(1.2, 2.0 * depthShade), alpha: 0.65 * pulse });

      // Overhead ▲▼ diamond beacon
      const topMid = project(col, wallTopY - 0.08, zCenter);
      const r = Math.max(3, 7 * depthShade);
      g.poly([topMid.x, topMid.y - r, topMid.x + r, topMid.y, topMid.x, topMid.y + r, topMid.x - r, topMid.y])
        .fill({ color: 0xfbbf24, alpha: 0.92 * pulse })
        .stroke({ color: 0x38bdf8, width: 1.2 });
    } else if (landmark === 'ladder') {
      // Zero-G Vertical Deck Ladder Shaft (ceiling hatch + floor hatch + twin rails + rungs)
      const f0 = project(col - 0.22, wallBotY + 0.01, zCenter - 0.18);
      const f1 = project(col + 0.22, wallBotY + 0.01, zCenter - 0.18);
      const f2 = project(col + 0.22, wallBotY + 0.01, zCenter + 0.18);
      const f3 = project(col - 0.22, wallBotY + 0.01, zCenter + 0.18);
      g.poly([f0.x, f0.y, f1.x, f1.y, f2.x, f2.y, f3.x, f3.y])
        .fill({ color: 0x050811, alpha: 0.82 })
        .stroke({ color: 0xfbbf24, width: Math.max(1.2, 2.0 * depthShade), alpha: 0.88 });

      const lBot = project(col - 0.12, wallBotY + 0.01, zCenter);
      const lTop = project(col - 0.12, wallTopY - 0.01, zCenter);
      const rBot = project(col + 0.12, wallBotY + 0.01, zCenter);
      const rTop = project(col + 0.12, wallTopY - 0.01, zCenter);
      g.moveTo(lBot.x, lBot.y)
        .lineTo(lTop.x, lTop.y)
        .moveTo(rBot.x, rBot.y)
        .lineTo(rTop.x, rTop.y)
        .stroke({ color: 0xfbbf24, width: Math.max(1.5, 2.8 * depthShade), alpha: 0.9 });
      for (let i = 1; i <= 5; i++) {
        const wy = wallBotY + ((wallTopY - wallBotY) * i) / 6;
        const pL = project(col - 0.12, wy, zCenter);
        const pR = project(col + 0.12, wy, zCenter);
        g.moveTo(pL.x, pL.y)
          .lineTo(pR.x, pR.y)
          .stroke({ color: 0xfde68a, width: Math.max(1.2, 2.2 * depthShade), alpha: 0.88 });
      }
    } else if (landmark === 'airshaft') {
      // Recessed Cyan Ventilation Airshaft Grate on floor
      const a0 = project(col - 0.28, wallBotY + 0.01, zCenter - 0.24);
      const a1 = project(col + 0.28, wallBotY + 0.01, zCenter - 0.24);
      const a2 = project(col + 0.28, wallBotY + 0.01, zCenter + 0.24);
      const a3 = project(col - 0.28, wallBotY + 0.01, zCenter + 0.24);
      g.poly([a0.x, a0.y, a1.x, a1.y, a2.x, a2.y, a3.x, a3.y])
        .fill({ color: 0x050811, alpha: 0.9 })
        .stroke({ color: 0x22d3ee, width: Math.max(1.3, 2.3 * depthShade), alpha: 0.92 });
      for (let slat = -1; slat <= 1; slat++) {
        const zs = zCenter + slat * 0.12;
        const s0 = project(col - 0.24, wallBotY + 0.01, zs);
        const s1 = project(col + 0.24, wallBotY + 0.01, zs);
        g.moveTo(s0.x, s0.y)
          .lineTo(s1.x, s1.y)
          .stroke({ color: 0x38bdf8, width: Math.max(1.0, 1.8 * depthShade), alpha: 0.8 });
      }
    } else if (landmark === 'console') {
      // Pulsing Crimson/Amber Core Reactor or Explosives Cache Pedestal
      const base0 = project(col - 0.24, wallBotY + 0.01, zCenter - 0.16);
      const base1 = project(col + 0.24, wallBotY + 0.01, zCenter - 0.16);
      const base2 = project(col + 0.24, wallBotY + 0.01, zCenter + 0.16);
      const base3 = project(col - 0.24, wallBotY + 0.01, zCenter + 0.16);
      g.poly([base0.x, base0.y, base1.x, base1.y, base2.x, base2.y, base3.x, base3.y])
        .fill({ color: 0x450a0a, alpha: 0.78 })
        .stroke({ color: 0xf43f5e, width: Math.max(1.4, 2.4 * depthShade), alpha: 0.95 * pulse });

      const cBotL = project(col - 0.16, wallBotY + 0.02, zCenter);
      const cBotR = project(col + 0.16, wallBotY + 0.02, zCenter);
      const cTopR = project(col + 0.12, wallBotY + 0.44, zCenter);
      const cTopL = project(col - 0.12, wallBotY + 0.44, zCenter);
      g.poly([cBotL.x, cBotL.y, cBotR.x, cBotR.y, cTopR.x, cTopR.y, cTopL.x, cTopL.y])
        .fill({ color: 0x1e293b, alpha: 0.92 })
        .stroke({ color: 0xfbbf24, width: Math.max(1.3, 2.2 * depthShade) });

      const orb = project(col, wallBotY + 0.56, zCenter);
      const r = Math.max(4, 11 * depthShade);
      g.circle(orb.x, orb.y, r * 1.45).fill({ color: 0xf43f5e, alpha: 0.28 * pulse });
      g.circle(orb.x, orb.y, r).fill({ color: 0xfbbf24, alpha: 0.92 * pulse });
    } else if (landmark === 'airlock') {
      // Boarding Airlock Deck Pad (amber/sky caution frame)
      const k0 = project(col - 0.34, wallBotY + 0.01, zCenter - 0.28);
      const k1 = project(col + 0.34, wallBotY + 0.01, zCenter - 0.28);
      const k2 = project(col + 0.34, wallBotY + 0.01, zCenter + 0.28);
      const k3 = project(col - 0.34, wallBotY + 0.01, zCenter + 0.28);
      g.poly([k0.x, k0.y, k1.x, k1.y, k2.x, k2.y, k3.x, k3.y])
        .fill({ color: 0x0f172a, alpha: 0.65 })
        .stroke({ color: 0xf59e0b, width: Math.max(1.3, 2.2 * depthShade), alpha: 0.9 * pulse });
    }
  }

  private ensureSpriteTexture(canonicalId: string): void {
    if (this.spriteTextures.has(canonicalId) || this.loadingSprites.has(canonicalId)) return;
    this.loadingSprites.add(canonicalId);
    const url = hdAssetUrl(`/hd_assets/corridor_sprites/${canonicalId}.png`);
    void Assets.load<Texture>(url)
      .then((tex) => {
        this.spriteTextures.set(canonicalId, tex);
      })
      .catch(() => {
        // Ignore missing texture gracefully
      })
      .finally(() => {
        this.loadingSprites.delete(canonicalId);
      });
  }

  private shade(color: number, factor: number): number {
    const r = Math.min(255, Math.max(0, Math.round(((color >> 16) & 0xff) * factor)));
    const g = Math.min(255, Math.max(0, Math.round(((color >> 8) & 0xff) * factor)));
    const b = Math.min(255, Math.max(0, Math.round((color & 0xff) * factor)));
    return (r << 16) | (g << 8) | b;
  }

  private getMapCell(state: ExplorationState, x: number, y: number): GeoCell | null {
    if (x < 0 || x >= state.geo.width || y < 0 || y >= state.geo.height) {
      return null;
    }
    return state.geo.grid[y][x];
  }

  private drawOutdoorBackdrop(
    g: Graphics,
    W: number,
    H: number,
    horizonY: number,
    facing: Direction,
    turnPan: number,
    theme: 'chicagorg_night' | 'mars_canyon' | 'venus_jungle'
  ): void {
    const skyH = horizonY;

    if (theme === 'chicagorg_night') {
      // 1988 Anime OVA Night Sky (faithful to OG ECL1_B16 purple-indigo clouds & Chicagorg neon skyline!)
      g.rect(0, 0, W, skyH).fill(0x0c0e2b);
      g.rect(0, skyH * 0.28, W, skyH * 0.72).fill({ color: 0x1d1b63, alpha: 0.75 });
      g.rect(0, skyH * 0.62, W, skyH * 0.38).fill({ color: 0x312e81, alpha: 0.58 });

      // Stylized 1988 cel-shaded magenta/rose night clouds
      const cloudShift = ((facing * 0.25 + turnPan * 0.12) % 1 + 1) % 1;
      for (let i = 0; i < 4; i++) {
        const cx = (((i * 0.31 - cloudShift) % 1.3 + 1.3) % 1.3 - 0.15) * W;
        const cy = skyH * (0.14 + (i % 2) * 0.14);
        g.ellipse(cx, cy, W * 0.22, skyH * 0.11).fill({ color: 0x86198f, alpha: 0.42 });
        g.ellipse(cx + W * 0.05, cy - 6, W * 0.15, skyH * 0.06).fill({ color: 0xc026d3, alpha: 0.24 });
      }

      // Crisp stars
      for (let i = 0; i < 28; i++) {
        const sx = (((i * 0.173 - cloudShift * 0.4) % 1 + 1) % 1) * W;
        const sy = ((i * 0.293) % 0.68) * skyH;
        const twinkle = 0.45 + 0.45 * Math.sin(this.time * 2.2 + i * 1.7);
        g.circle(sx, sy, i % 4 === 0 ? 1.5 : 1).fill({ color: 0xe0f2fe, alpha: twinkle });
      }

      // Parallax Chicagorg neon city skyline silhouettes
      const skyShift = ((facing * 0.25 + turnPan * 0.22) % 1 + 1) % 1;
      for (let copy = -1; copy <= 1; copy++) {
        for (const b of CHICAGORG_SKYLINE) {
          const bx = (b.u - skyShift + copy) * W;
          const bw = b.w * W;
          if (bx + bw < -10 || bx > W + 10) continue;
          const bh = b.h * skyH * 0.72;
          const by = horizonY - bh;
          g.rect(bx, by, bw, bh).fill(0x162447).stroke({ color: 0x38bdf8, width: 1, alpha: 0.32 });
          // Spire antenna on tall towers
          if (b.h > 0.65) {
            g.moveTo(bx + bw * 0.5, by).lineTo(bx + bw * 0.5, by - 14).stroke({ color: 0x7dd3fc, width: 1.5, alpha: 0.7 });
            g.circle(bx + bw * 0.5, by - 15, 2).fill({ color: 0xf43f5e, alpha: 0.6 + 0.4 * Math.sin(this.time * 4 + b.u * 10) });
          }
          // Lit cyan & magenta tower windows
          const rows = Math.min(7, b.windows);
          for (let r = 0; r < rows; r++) {
            const wy = by + 7 + r * ((bh - 12) / Math.max(1, rows));
            g.rect(bx + bw * 0.2, wy, bw * 0.22, 2.5).fill({ color: r % 3 === 0 ? 0xf472b6 : 0x38bdf8, alpha: 0.75 });
            g.rect(bx + bw * 0.58, wy, bw * 0.22, 2.5).fill({ color: 0x7dd3fc, alpha: 0.65 });
          }
        }
      }

      // Neon horizon haze line
      g.moveTo(0, horizonY).lineTo(W, horizonY).stroke({ color: 0xc026d3, width: 2, alpha: 0.5 });

      // Dark metallic compound tarmac ground
      g.rect(0, horizonY, W, H - horizonY).fill(0x1b2130);
    } else if (theme === 'mars_canyon') {
      // Martian dusk sky + terracotta canyon floor
      g.rect(0, 0, W, skyH).fill(0x1f0c14);
      g.rect(0, skyH * 0.35, W, skyH * 0.65).fill({ color: 0x5c1d18, alpha: 0.75 });
      g.rect(0, skyH * 0.72, W, skyH * 0.28).fill({ color: 0xb45309, alpha: 0.45 });
      // Distant Martian mesas
      const shift = ((facing * 0.25 + turnPan * 0.2) % 1 + 1) % 1;
      for (let i = 0; i < 6; i++) {
        const mx = (((i * 0.22 - shift) % 1.2 + 1.2) % 1.2 - 0.1) * W;
        const mw = W * (0.14 + (i % 3) * 0.05);
        const mh = skyH * (0.2 + (i % 2) * 0.14);
        g.poly([mx, horizonY, mx + mw * 0.18, horizonY - mh, mx + mw * 0.82, horizonY - mh, mx + mw, horizonY])
          .fill(0x451a03)
          .stroke({ color: 0xf59e0b, width: 1, alpha: 0.25 });
      }
      g.rect(0, horizonY, W, H - horizonY).fill(0x3b1708);
    } else {
      // Venusian twilight emerald canopy sky
      g.rect(0, 0, W, skyH).fill(0x041e17);
      g.rect(0, skyH * 0.4, W, skyH * 0.6).fill({ color: 0x065f46, alpha: 0.62 });
      g.rect(0, horizonY, W, H - horizonY).fill(0x0a291c);
    }
  }

  private drawWallQuad(
    g: Graphics,
    tl: Pt,
    tr: Pt,
    br: Pt,
    bl: Pt,
    baseColor: number,
    accentColor: number,
    doorGlow: number,
    wallType: number,
    doorBarrier: number,
    isOutdoor: boolean,
    depthShade: number,
    isSide: boolean,
    landmark: CorridorLandmarkKind = 'none'
  ): void {
    const isDoor = doorBarrier >= 1;
    const isLockedDoor = doorBarrier === 2;
    const isSealedDoor = doorBarrier >= 3;
    const shadeMul = isSide ? depthShade * 0.8 : depthShade;
    // Slight hue/brightness variation per wallType so different buildings/structures read distinctly
    const typeTint = wallType >= 10 ? 0.9 : wallType % 2 === 0 ? 1.07 : 1.0;
    const fillCol = this.shade(baseColor, shadeMul * typeTint);
    const strokeCol = 0x070b14;

    const lerpPt = (a: Pt, b: Pt, t: number): Pt => ({
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
    });
    const bilerp = (u: number, v: number): Pt => {
      const top = lerpPt(tl, tr, u);
      const bot = lerpPt(bl, br, u);
      return lerpPt(top, bot, v);
    };

    // Main wall polygon with crisp 1988 OVA ink contour
    g.poly([tl.x, tl.y, tr.x, tr.y, br.x, br.y, bl.x, bl.y])
      .fill(fillCol)
      .stroke({ color: strokeCol, width: Math.max(1.2, 2.5 * depthShade) });

    // Top cel-shaded specular highlight band
    const h0 = bilerp(0.03, 0.04);
    const h1 = bilerp(0.97, 0.04);
    const h2 = bilerp(0.97, 0.12);
    const h3 = bilerp(0.03, 0.12);
    g.poly([h0.x, h0.y, h1.x, h1.y, h2.x, h2.y, h3.x, h3.y]).fill({
      color: isOutdoor ? 0xcbd5e1 : 0xffffff,
      alpha: 0.1 * depthShade,
    });

    // Vertical armored structural ribs (matches OG steel panel siding in ECL1_B16!)
    const panels = isSide ? 3 : 4;
    for (let i = 1; i < panels; i++) {
      const u = i / panels;
      const pTop = bilerp(u, 0.02);
      const pBot = bilerp(u, 0.98);
      g.moveTo(pTop.x, pTop.y).lineTo(pBot.x, pBot.y).stroke({
        color: strokeCol,
        width: Math.max(1, 1.5 * depthShade),
        alpha: 0.55,
      });
    }

    // Horizontal mid-panel & lower tactical trim stripe
    const trimCol = this.shade(accentColor, shadeMul);
    const m0 = bilerp(0, 0.5);
    const m1 = bilerp(1, 0.5);
    g.moveTo(m0.x, m0.y).lineTo(m1.x, m1.y).stroke({
      color: strokeCol,
      width: Math.max(1, 1.4 * depthShade),
      alpha: 0.45,
    });
    const t0 = bilerp(0, 0.8);
    const t1 = bilerp(1, 0.8);
    g.moveTo(t0.x, t0.y).lineTo(t1.x, t1.y).stroke({
      color: trimCol,
      width: Math.max(1.2, 2.6 * depthShade),
      alpha: 0.85,
    });

    // Wall-type specific architectural details (when not a door)
    if (!isDoor && depthShade > 0.35) {
      if (wallType === 8 || wallType === 9 || wallType % 4 === 0) {
        // Illuminated 25th-century compound viewport / tactical console strip
        const w0 = bilerp(0.24, 0.24);
        const w1 = bilerp(0.76, 0.24);
        const w2 = bilerp(0.76, 0.44);
        const w3 = bilerp(0.24, 0.44);
        g.poly([w0.x, w0.y, w1.x, w1.y, w2.x, w2.y, w3.x, w3.y])
          .fill({ color: 0x0f172a, alpha: 0.85 })
          .stroke({ color: doorGlow, width: Math.max(1, 1.8 * depthShade), alpha: 0.75 });
      } else if (wallType >= 10) {
        // Reinforced blast chevron stripe
        const c0 = bilerp(0.15, 0.65);
        const c1 = bilerp(0.85, 0.65);
        g.moveTo(c0.x, c0.y).lineTo(c1.x, c1.y).stroke({
          color: 0xf59e0b,
          width: Math.max(1.2, 2.2 * depthShade),
          alpha: 0.65,
        });
      }
    }

    // Passable / Locked / Blast-Sealed Doorway (distinct 1988 Anime OVA lighting per barrier state!)
    if (isDoor) {
      const portalFill = isSealedDoor
        ? 0x2b0a14
        : isLockedDoor
        ? 0x291808
        : isOutdoor
        ? 0xc026d3
        : 0x0b132b;
      const portalRim = isSealedDoor
        ? 0xf43f5e
        : isLockedDoor
        ? 0xf59e0b
        : isOutdoor
        ? 0xf0abfc
        : doorGlow;
      // Outer metallic door casing
      const f0 = bilerp(0.22, 0.14);
      const f1 = bilerp(0.78, 0.14);
      const f2 = bilerp(0.78, 1.0);
      const f3 = bilerp(0.22, 1.0);
      g.poly([f0.x, f0.y, f1.x, f1.y, f2.x, f2.y, f3.x, f3.y])
        .fill(0x090d16)
        .stroke({ color: portalRim, width: Math.max(1.5, 2.8 * depthShade) });

      // Inner recessed glowing doorway / airlock hatch
      const d0 = bilerp(0.29, 0.2);
      const d1 = bilerp(0.71, 0.2);
      const d2 = bilerp(0.71, 0.99);
      const d3 = bilerp(0.29, 0.99);
      g.poly([d0.x, d0.y, d1.x, d1.y, d2.x, d2.y, d3.x, d3.y])
        .fill({ color: portalFill, alpha: isOutdoor && !isLockedDoor && !isSealedDoor ? 0.88 * depthShade : 0.95 })
        .stroke({ color: portalRim, width: Math.max(1, 1.6 * depthShade), alpha: 0.9 });

      // Center airlock seam
      const sTop = bilerp(0.5, 0.2);
      const sBot = bilerp(0.5, 0.99);
      g.moveTo(sTop.x, sTop.y).lineTo(sBot.x, sBot.y).stroke({
        color: isSealedDoor ? 0xf43f5e : isLockedDoor ? 0xfbbf24 : isOutdoor ? 0xfae8ff : doorGlow,
        width: Math.max(1, 1.5 * depthShade),
        alpha: 0.85,
      });

      // Locked crossbar or Blast-Sealed X-bars
      if (isLockedDoor || isSealedDoor) {
        const barL = bilerp(0.27, 0.56);
        const barR = bilerp(0.73, 0.56);
        g.moveTo(barL.x, barL.y).lineTo(barR.x, barR.y).stroke({
          color: isSealedDoor ? 0xf43f5e : 0xf59e0b,
          width: Math.max(2, 3.8 * depthShade),
          alpha: 0.95,
        });
        if (isSealedDoor) {
          const x0 = bilerp(0.31, 0.28);
          const x1 = bilerp(0.69, 0.84);
          const x2 = bilerp(0.69, 0.28);
          const x3 = bilerp(0.31, 0.84);
          g.moveTo(x0.x, x0.y)
            .lineTo(x1.x, x1.y)
            .moveTo(x2.x, x2.y)
            .lineTo(x3.x, x3.y)
            .stroke({ color: 0xf43f5e, width: Math.max(1.6, 2.8 * depthShade), alpha: 0.9 });
        }
      }

      // Pulsing entry status beacon (green=open, amber=locked, crimson=sealed)
      if (depthShade > 0.32) {
        const led = bilerp(0.84, 0.48);
        const pulse = 0.55 + 0.45 * Math.sin(this.time * (isSealedDoor ? 7.0 : 4.5));
        const ledColor = isSealedDoor ? 0xf43f5e : isLockedDoor ? 0xf59e0b : 0x4ade80;
        g.circle(led.x, led.y, Math.max(2, 3.6 * depthShade)).fill({ color: ledColor, alpha: pulse });
      }
    }

    // 3D Corridor Architectural Landmarks (Lifts, Ladders, Airshaft Grates) on BOTH front & side walls
    if (landmark !== 'none' && depthShade > 0.32) {
      if (landmark === 'lift') {
        // Glowing cyan/gold Lift transom bar + up/down chevrons
        const bar0 = bilerp(0.32, 0.06);
        const bar1 = bilerp(0.68, 0.06);
        const bar2 = bilerp(0.68, 0.14);
        const bar3 = bilerp(0.32, 0.14);
        g.poly([bar0.x, bar0.y, bar1.x, bar1.y, bar2.x, bar2.y, bar3.x, bar3.y])
          .fill({ color: 0x0f172a, alpha: 0.92 })
          .stroke({ color: 0x38bdf8, width: Math.max(1.2, 2.0 * depthShade) });
        const upL = bilerp(0.41, 0.12);
        const upT = bilerp(0.45, 0.075);
        const upR = bilerp(0.49, 0.12);
        const dnL = bilerp(0.53, 0.08);
        const dnB = bilerp(0.57, 0.125);
        const dnR = bilerp(0.61, 0.08);
        g.poly([upL.x, upL.y, upT.x, upT.y, upR.x, upR.y]).fill({ color: 0xfbbf24, alpha: 0.95 });
        g.poly([dnL.x, dnL.y, dnB.x, dnB.y, dnR.x, dnR.y]).fill({ color: 0x38bdf8, alpha: 0.95 });
      } else if (landmark === 'ladder') {
        // Industrial metallic vertical ladder rails & rungs mounted on the bulkhead
        const lTop = bilerp(0.39, 0.06);
        const lBot = bilerp(0.39, 0.98);
        const rTop = bilerp(0.61, 0.06);
        const rBot = bilerp(0.61, 0.98);
        g.moveTo(lTop.x, lTop.y)
          .lineTo(lBot.x, lBot.y)
          .moveTo(rTop.x, rTop.y)
          .lineTo(rBot.x, rBot.y)
          .stroke({ color: 0xfbbf24, width: Math.max(1.8, 3.2 * depthShade), alpha: 0.9 });
        for (let rung = 1; rung <= 6; rung++) {
          const v = 0.12 + rung * 0.125;
          const p0 = bilerp(0.39, v);
          const p1 = bilerp(0.61, v);
          g.moveTo(p0.x, p0.y)
            .lineTo(p1.x, p1.y)
            .stroke({ color: 0xfde68a, width: Math.max(1.4, 2.4 * depthShade), alpha: 0.88 });
        }
      } else if (landmark === 'airshaft') {
        // Recessed ventilation airshaft hatch with horizontal louvers
        const a0 = bilerp(0.28, 0.28);
        const a1 = bilerp(0.72, 0.28);
        const a2 = bilerp(0.72, 0.72);
        const a3 = bilerp(0.28, 0.72);
        g.poly([a0.x, a0.y, a1.x, a1.y, a2.x, a2.y, a3.x, a3.y])
          .fill({ color: 0x050811, alpha: 0.92 })
          .stroke({ color: 0x22d3ee, width: Math.max(1.4, 2.4 * depthShade) });
        for (let slat = 1; slat <= 4; slat++) {
          const v = 0.28 + slat * 0.088;
          const s0 = bilerp(0.31, v);
          const s1 = bilerp(0.69, v);
          g.moveTo(s0.x, s0.y)
            .lineTo(s1.x, s1.y)
            .stroke({ color: 0x38bdf8, width: Math.max(1.1, 1.8 * depthShade), alpha: 0.78 });
        }
      } else if (landmark === 'console') {
        // Wall-mounted tactical scanner & turret control console (CRT scope + status LEDs + control deck)
        const f0 = bilerp(0.16, 0.2);
        const f1 = bilerp(0.84, 0.2);
        const f2 = bilerp(0.84, 0.8);
        const f3 = bilerp(0.16, 0.8);
        g.poly([f0.x, f0.y, f1.x, f1.y, f2.x, f2.y, f3.x, f3.y])
          .fill({ color: 0x0b1224, alpha: 0.94 })
          .stroke({ color: 0x38bdf8, width: Math.max(1.4, 2.2 * depthShade), alpha: 0.88 });

        // Recessed scanner CRT screen
        const sc0 = bilerp(0.22, 0.25);
        const sc1 = bilerp(0.78, 0.25);
        const sc2 = bilerp(0.78, 0.56);
        const sc3 = bilerp(0.22, 0.56);
        g.poly([sc0.x, sc0.y, sc1.x, sc1.y, sc2.x, sc2.y, sc3.x, sc3.y])
          .fill({ color: 0x04131c, alpha: 0.96 })
          .stroke({ color: 0x22d3ee, width: Math.max(1.1, 1.8 * depthShade), alpha: 0.82 });

        // Scanner crosshair lines
        const h0 = bilerp(0.24, 0.405);
        const h1 = bilerp(0.76, 0.405);
        const v0 = bilerp(0.5, 0.27);
        const v1 = bilerp(0.5, 0.54);
        g.moveTo(h0.x, h0.y)
          .lineTo(h1.x, h1.y)
          .moveTo(v0.x, v0.y)
          .lineTo(v1.x, v1.y)
          .stroke({ color: 0x22d3ee, width: Math.max(0.8, 1.2 * depthShade), alpha: 0.48 });

        // Lower control keypad panel
        const k0 = bilerp(0.22, 0.62);
        const k1 = bilerp(0.78, 0.62);
        const k2 = bilerp(0.78, 0.75);
        const k3 = bilerp(0.22, 0.75);
        g.poly([k0.x, k0.y, k1.x, k1.y, k2.x, k2.y, k3.x, k3.y])
          .fill({ color: 0x1e293b, alpha: 0.92 })
          .stroke({ color: 0xfbbf24, width: Math.max(1, 1.5 * depthShade), alpha: 0.75 });

        // Indicator LEDs (amber/red offline turret indicators)
        const ledColors = [0xf43f5e, 0xfbbf24, 0x38bdf8, 0xf43f5e];
        for (let i = 0; i < ledColors.length; i++) {
          const lp = bilerp(0.29 + i * 0.14, 0.685);
          g.circle(lp.x, lp.y, Math.max(1.8, 3.2 * depthShade))
            .fill({ color: ledColors[i], alpha: 0.92 });
        }
      }
    }
  }

  public render(state: ExplorationState, deltaMs: number): void {
    this.time += deltaMs * 0.001;
    const W = this.app.screen.width;
    const H = this.app.screen.height;
    const g = this.gfx;
    g.clear();
    this.hudOverlay.clear();

    // Compute 150ms smooth ease-out 3D camera glide / turn pan
    let turnPan = 0;
    let stepOffsetZ = 0;
    let bumpScale = 1.0;
    if (this.anim) {
      const t = Math.min(1, (performance.now() - this.anim.startMs) / this.anim.durationMs);
      const ease = 1 - Math.pow(1 - t, 3);
      const rem = 1 - ease;
      if (this.anim.kind === 'forward') stepOffsetZ = -rem * 0.72;
      else if (this.anim.kind === 'backward') stepOffsetZ = rem * 0.72;
      else if (this.anim.kind === 'turnLeft') turnPan = -rem;
      else if (this.anim.kind === 'turnRight') turnPan = rem;
      else if (this.anim.kind === 'bump') bumpScale = 1.0 + Math.sin(t * Math.PI) * 0.05;
      if (t >= 1) this.anim = null;
    }

    const pal = state.sector.wallPalette;
    const isOutdoor = Boolean(state.sector.isOutdoor);
    const skyTheme = state.sector.skyTheme ?? 'indoor';
    const cx = W * 0.5 + turnPan * W * 0.22;
    const horizonY = H * (isOutdoor ? 0.47 : 0.5);

    // Pinhole 3D camera projection (matches full Gold Box multi-column frustum!)
    const camZ = -0.26 + stepOffsetZ;
    const focalX = W * 0.64 * bumpScale;
    const focalY = H * 0.68 * bumpScale;
    const wallTopY = isOutdoor ? 0.36 : 0.5;
    const wallBotY = -0.5;

    const project = (wx: number, wy: number, wz: number): Pt => {
      const vz = Math.max(0.14, wz - camZ);
      return {
        x: cx + (wx / vz) * focalX,
        y: horizonY - (wy / vz) * focalY,
      };
    };

    // 1. Sky / Ceiling + Floor Backdrop
    if (isOutdoor && skyTheme !== 'indoor') {
      this.drawOutdoorBackdrop(g, W, H, horizonY, state.facing, turnPan, skyTheme);
    } else {
      g.rect(0, 0, W, horizonY).fill(pal.ceiling);
      g.rect(0, horizonY, W, H - horizonY).fill(pal.floor);
    }

    // 2. Perspective World-Space Floor Grid (+ Ceiling Ribs indoors, or Neon Tarmac Guide Lights outdoors!)
    const maxDepth = 4;
    for (let z = 0; z <= maxDepth; z++) {
      const pL = project(-4.5, wallBotY, z);
      const pR = project(4.5, wallBotY, z);
      if (pL.y > horizonY && pL.y <= H + 40) {
        g.moveTo(0, pL.y).lineTo(W, pR.y).stroke({
          color: isOutdoor ? 0x38bdf8 : pal.wallAccent,
          width: 1,
          alpha: isOutdoor ? 0.16 : 0.2,
        });
      }
      if (!isOutdoor) {
        const cL = project(-4.5, wallTopY, z);
        const cR = project(4.5, wallTopY, z);
        if (cL.y >= -40 && cL.y < horizonY) {
          g.moveTo(0, cL.y).lineTo(W, cR.y).stroke({
            color: 0x38bdf8,
            width: 1,
            alpha: 0.16,
          });
        }
      }
    }
    for (let col = -3; col <= 4; col++) {
      const wx = col - 0.5;
      const fNear = project(wx, wallBotY, 0.05);
      const fFar = project(wx, wallBotY, maxDepth);
      g.moveTo(fNear.x, fNear.y).lineTo(fFar.x, fFar.y).stroke({
        color: isOutdoor ? 0x64748b : pal.wallAccent,
        width: 1,
        alpha: 0.18,
      });
      if (!isOutdoor) {
        const cNear = project(wx, wallTopY, 0.05);
        const cFar = project(wx, wallTopY, maxDepth);
        g.moveTo(cNear.x, cNear.y).lineTo(cFar.x, cFar.y).stroke({
          color: 0x38bdf8,
          width: 1,
          alpha: 0.14,
        });
      }
    }

    // Outdoor Chicagorg tarmac guide beacons (glowing blue-violet floor nodes matching OG ECL1_B16!)
    if (isOutdoor && skyTheme === 'chicagorg_night') {
      for (let d = 3; d >= 0; d--) {
        for (let col = -3; col <= 3; col++) {
          const p = project(col, wallBotY, d + 0.5);
          if (p.x < -10 || p.x > W + 10 || p.y < horizonY || p.y > H + 10) continue;
          const r = Math.max(1.5, 4.2 / (d + 1.1));
          g.circle(p.x, p.y, r * 1.8).fill({ color: 0x3b82f6, alpha: 0.28 });
          g.circle(p.x, p.y, r).fill({ color: 0x93c5fd, alpha: 0.85 });
        }
      }
    }

    // 3. Full Gold Box Multi-Column × 4-Depth Painter's Algorithm Frustum (d = 3 -> 0)
    const dir = state.facing;
    const leftDir = ((dir + 3) % 4) as Direction;
    const rightDir = ((dir + 1) % 4) as Direction;
    const colOrder = [-3, 3, -2, 2, -1, 1, 0];

    for (let d = 3; d >= 0; d--) {
      const depthShade = Math.max(0.3, 1.0 - d * 0.21);
      const zNear = d === 0 ? 0.02 : d;
      const zFar = d + 1.0;

      // Pass A: Front-facing walls at z = d + 1.0 (outer columns -> center)
      for (const col of colOrder) {
        const tx = state.x + DX[dir] * d + DX[rightDir] * col;
        const ty = state.y + DY[dir] * d + DY[rightDir] * col;
        const cell = this.getMapCell(state, tx, ty);
        if (!cell) continue;

        const wFront = cell.walls[dir];
        const eclKey = state.sector.eclKey;
        const landmark = this.getCellLandmark(eclKey, cell, tx, ty);
        if (wFront > 0) {
          const bFront = this.resolveDoorBarrier(eclKey, wFront, cell.barriers[dir]);
          const tl = project(col - 0.5, wallTopY, zFar);
          const tr = project(col + 0.5, wallTopY, zFar);
          const br = project(col + 0.5, wallBotY, zFar);
          const bl = project(col - 0.5, wallBotY, zFar);
          if (tr.x >= -20 && tl.x <= W + 20) {
            this.drawWallQuad(
              g,
              tl,
              tr,
              br,
              bl,
              pal.wallPrimary,
              pal.wallAccent,
              pal.doorGlow,
              wFront,
              bFront,
              isOutdoor,
              depthShade,
              false,
              landmark
            );
          }
        }
        // Pass C: 3D Floor/Ceiling/Pedestal Landmarks inside the visible tile (Lifts, Ladders, Airshafts, Core Console, Airlock)
        if (landmark !== 'none' && d > 0) {
          this.drawTileLandmark3D(g, project, col, d + 0.5, wallTopY, wallBotY, landmark, depthShade);
        }
      }

      // Pass B: Camera-facing side walls spanning z ∈ [zNear, zFar] (outermost -> innermost)
      // For col <= 0, the plane wx = col - 0.5 faces right toward the camera (walls[leftDir]).
      // For col >= 0, the plane wx = col + 0.5 faces left toward the camera (walls[rightDir]).
      for (const col of colOrder) {
        const tx = state.x + DX[dir] * d + DX[rightDir] * col;
        const ty = state.y + DY[dir] * d + DY[rightDir] * col;
        const cell = this.getMapCell(state, tx, ty);
        if (!cell) continue;
        const eclKey = state.sector.eclKey;
        const sideLandmark = this.getCellLandmark(eclKey, cell, tx, ty);

        if (col <= 0) {
          const wLeft = cell.walls[leftDir];
          if (wLeft > 0) {
            const bLeft = this.resolveDoorBarrier(eclKey, wLeft, cell.barriers[leftDir]);
            const wx = col - 0.5;
            const tl = project(wx, wallTopY, zNear);
            const tr = project(wx, wallTopY, zFar);
            const br = project(wx, wallBotY, zFar);
            const bl = project(wx, wallBotY, zNear);
            if (Math.max(tl.x, tr.x) >= -20 && Math.min(tl.x, tr.x) <= W + 20) {
              this.drawWallQuad(
                g,
                tl,
                tr,
                br,
                bl,
                pal.wallPrimary,
                pal.wallAccent,
                pal.doorGlow,
                wLeft,
                bLeft,
                isOutdoor,
                depthShade,
                true,
                sideLandmark
              );
            }
          }
        }
        if (col >= 0) {
          const wRight = cell.walls[rightDir];
          if (wRight > 0) {
            const bRight = this.resolveDoorBarrier(eclKey, wRight, cell.barriers[rightDir]);
            const wx = col + 0.5;
            const tl = project(wx, wallTopY, zFar);
            const tr = project(wx, wallTopY, zNear);
            const br = project(wx, wallBotY, zNear);
            const bl = project(wx, wallBotY, zFar);
            if (Math.max(tl.x, tr.x) >= -20 && Math.min(tl.x, tr.x) <= W + 20) {
              this.drawWallQuad(
                g,
                tl,
                tr,
                br,
                bl,
                pal.wallPrimary,
                pal.wallAccent,
                pal.doorGlow,
                wRight,
                bRight,
                isOutdoor,
                depthShade,
                true,
                sideLandmark
              );
            }
          }
        }
      }
    }

    // 4. Active SPRIT{1..6}.DAX 1988 OVA corridor encounter figure at authentic distance depth (2=far, 1=mid, 0=close)
    this.spriteShadowGfx.clear();
    if (this.activeSprite) {
      const sp = this.activeSprite;
      const tex = this.spriteTextures.get(sp.canonicalId);
      const stepT = Math.min(1, (performance.now() - sp.stepStartMs) / 240);
      const ease = 1 - Math.pow(1 - stepT, 3);
      const interpDist = sp.prevDistance + (sp.distance - sp.prevDistance) * ease;
      const depthNorm = Math.max(0, Math.min(2, interpDist));

      const worldZ = 0.72 + depthNorm * 0.95;
      const foot = project(0, wallBotY, worldZ);
      const head = project(0, wallTopY * 0.85, worldZ);
      const targetHeight = Math.max(48, Math.abs(foot.y - head.y) * 0.92);
      const bobY = state.sector.isZeroG
        ? Math.sin(this.time * 2.6) * (6 - depthNorm * 1.5)
        : Math.sin(this.time * 3.8) * 1.5;

      const shadowW = targetHeight * 0.34;
      const shadowH = Math.max(5, shadowW * 0.24);
      this.spriteShadowGfx
        .ellipse(foot.x, foot.y - 2, shadowW, shadowH)
        .fill({ color: 0x020617, alpha: 0.52 });

      if (tex && tex.height > 0) {
        this.encounterSprite.texture = tex;
        const scale = targetHeight / tex.height;
        this.encounterSprite.scale.set(scale);
        this.encounterSprite.x = foot.x;
        this.encounterSprite.y = foot.y + bobY;
        const tintVal = Math.round(255 * (1.0 - depthNorm * 0.14));
        this.encounterSprite.tint = (tintVal << 16) | (tintVal << 8) | tintVal;
        this.encounterSprite.visible = true;
      } else {
        this.encounterSprite.visible = false;
      }

      const distLabel = sp.distance === 0 ? 'CLOSE' : sp.distance === 1 ? 'MID-RANGE' : 'FAR';
      this.contactBadge.text = `CONTACT: ${sp.label} [${distLabel}${sp.isAdvancing ? ' • CLOSING' : ''}]`;
    } else {
      this.encounterSprite.visible = false;
      this.contactBadge.text = '';
    }

    // 5. Zero-G floating dust motes / vacuum shimmer
    if (state.sector.isZeroG) {
      for (const p of this.particles) {
        p.x = (p.x + p.vx + 1) % 1;
        p.y = (p.y + p.vy + 1) % 1;
        this.hudOverlay.circle(p.x * W, p.y * H, 1.8).fill({ color: 0x7dd3fc, alpha: p.alpha });
      }
    }

    // 6. Top-Center 1988 Anime Tactical Compass Tape + Corner Visor Brackets
    const dirNames = ['NORTH', 'EAST', 'SOUTH', 'WEST'];
    const compLabels = [
      'W  ·  ·  [ N ]  ·  ·  E',
      'N  ·  ·  [ E ]  ·  ·  S',
      'E  ·  ·  [ S ]  ·  ·  W',
      'S  ·  ·  [ W ]  ·  ·  N',
    ];
    const pillW = 210;
    const pillX = (W - pillW) * 0.5;
    this.hudOverlay
      .roundRect(pillX, 8, pillW, 24, 5)
      .fill({ color: 0x020617, alpha: 0.72 })
      .stroke({ color: 0xfacc15, width: 1.2, alpha: 0.55 });
    this.compassText.text = compLabels[state.facing];
    this.compassText.x = W * 0.5;
    this.compassText.y = 13;

    this.coordsText.text = `(${state.x}, ${state.y}) ${dirNames[state.facing]}`;
    this.coordsText.x = W - 16;
    this.coordsText.y = 14;

    // Active Sector Countdown HUD Banner (ECL6_B98 42-step Core / ECL2_B35 Asteroid Blast / ECL2_B32 Self-Destruct)
    if (this.countdownBanner) {
      const cb = this.countdownBanner;
      const isUrgent = Boolean(cb.urgent || cb.steps <= 10);
      const isWarn = !isUrgent && cb.steps <= 20;
      const pulse = isUrgent ? 0.55 + 0.45 * Math.sin(this.time * 8.0) : 0.88;
      const borderColor = isUrgent ? 0xf43f5e : isWarn ? 0xf59e0b : 0x38bdf8;
      const bgColor = isUrgent ? 0x450a0a : isWarn ? 0x451a03 : 0x0c4a6e;
      const cdW = Math.min(W - 40, 310);
      const cdX = (W - cdW) * 0.5;
      const cdY = 38;
      this.hudOverlay
        .roundRect(cdX, cdY, cdW, 24, 5)
        .fill({ color: bgColor, alpha: 0.84 * pulse })
        .stroke({ color: borderColor, width: isUrgent ? 2.0 : 1.4, alpha: pulse });
      this.countdownText.text = `${cb.label}: ${cb.steps} STEPS`;
      this.countdownText.style.fill = isUrgent ? '#fecdd3' : isWarn ? '#fde68a' : '#bae6fd';
      this.countdownText.x = W * 0.5;
      this.countdownText.y = cdY + 4;
      this.countdownText.visible = true;
    } else {
      this.countdownText.visible = false;
    }

    // Corner visor reticle brackets
    const b = 18;
    const m = 10;
    this.hudOverlay
      .moveTo(m, m + b).lineTo(m, m).lineTo(m + b, m)
      .moveTo(W - m - b, m).lineTo(W - m, m).lineTo(W - m, m + b)
      .moveTo(m, H - m - b).lineTo(m, H - m).lineTo(m + b, H - m)
      .moveTo(W - m - b, H - m).lineTo(W - m, H - m).lineTo(W - m, H - m - b)
      .stroke({ color: 0x38bdf8, width: 2, alpha: 0.48 });

    this.sectorBadge.text = `${state.sector.label}`;
    this.sectorBadge.x = 22;
    this.sectorBadge.y = H - 28;
    this.contactBadge.x = W - 22;
    this.contactBadge.y = H - 28;
  }
}
