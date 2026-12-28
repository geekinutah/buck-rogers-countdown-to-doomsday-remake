import { Application, Assets, Container, Graphics, Sprite, Text, TextStyle, Texture } from 'pixi.js';
import type { Direction, GeoCell } from '../engine/types';
import { type ExplorationState } from '../engine/eclRunner';
import { hdAssetUrl } from '../engine/assetUrl';
import { resolveEffectiveDoorBarrier } from '../engine/sectorFloorMaps';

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

type WallsetStyle =
  | 'neo_compound'
  | 'derelict_hull'
  | 'pirate_vessel'
  | 'military_base'
  | 'mars_desert'
  | 'venus_jungle'
  | 'venus_biotech'
  | 'mercury_citadel';

type WallArchetype =
  | 'plain_bulkhead'
  | 'single_door'
  | 'double_blast_door'
  | 'ladder_alcove'
  | 'ladder_exit_arch'
  | 'ladder_shaft_wall'
  | 'console_station'
  | 'airshaft_vent'
  | 'conduit_bulkhead'
  | 'mainframe_rack'
  | 'cargo_mesh'
  | 'security_grate'
  | 'open_archway'
  | 'power_station'
  | 'telemetry_bank'
  | 'rock_cavern'
  | 'brig_cell_door'
  | 'sandstone_wall'
  | 'sandstone_canal'
  | 'sandstone_arch_door'
  | 'jungle_foliage'
  | 'jungle_palisade'
  | 'timber_door'
  | 'cage_gate'
  | 'imperial_marble'
  | 'imperial_gold_door'
  | 'citadel_balcony'
  | 'reactor_lattice'
  | 'hazard_column'
  | 'reactor_conduit';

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
    return resolveEffectiveDoorBarrier(eclKey, wallId, rawBarrier);
  }

  private resolveWallsetStyle(eclKey: string, activeWallDefId?: number): WallsetStyle {
    if (eclKey === 'ECL1_B16' || eclKey === 'ECL1_B18') return 'neo_compound';
    if (eclKey === 'ECL2_B32' || eclKey === 'ECL2_B33' || eclKey === 'ECL2_B35') return 'derelict_hull';
    if (eclKey === 'ECL3_B50' || eclKey === 'ECL3_B52') return 'pirate_vessel';
    if (eclKey === 'ECL3_B48' || eclKey === 'ECL3_B49' || eclKey === 'ECL4_B66' || eclKey === 'ECL4_B67') {
      return 'military_base';
    }
    if (eclKey === 'ECL4_B64' || eclKey === 'ECL4_B65') return 'mars_desert';
    if (eclKey === 'ECL5_B82') return 'venus_biotech';
    if (eclKey === 'ECL5_B83') {
      return activeWallDefId === 13 ? 'venus_biotech' : 'venus_jungle';
    }
    if (eclKey === 'ECL5_B80' || eclKey === 'ECL5_B81') return 'venus_jungle';
    if (eclKey.startsWith('ECL6_')) return 'mercury_citadel';
    return 'neo_compound';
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
    }
    // ECL2_B32 / ECL2_B33 (GEO2#32) ladders, airshafts, and control consoles are rendered directly
    // from authentic OG wallIds on the exact wall face (no all-walls or floor-pedestal clutter).
    return 'none';
  }

  private resolveWallArchetype(
    wallset: WallsetStyle,
    wallType: number,
    doorBarrier: number
  ): WallArchetype {
    switch (wallset) {
      case 'derelict_hull': {
        // Exact OG WALLDEF2.DAX#1 wall archetypes (ECL2_B32, ECL2_B33, ECL2_B35)
        switch (wallType) {
          case 1: return 'ladder_alcove';
          case 2: return 'double_blast_door';
          case 3: return 'single_door';
          case 4: return 'console_station';
          case 5: return 'airshaft_vent';
          case 6: return 'conduit_bulkhead';
          case 7: return 'ladder_exit_arch';
          case 8: return 'ladder_shaft_wall';
          case 9: return 'plain_bulkhead';
          case 10: return 'mainframe_rack';
          case 11: return 'cargo_mesh';
          default: return doorBarrier >= 1 ? 'single_door' : 'plain_bulkhead';
        }
      }
      case 'neo_compound':
      case 'pirate_vessel': {
        // Exact OG WALLDEF1.DAX#7 & WALLDEF3.DAX#7 wall archetypes (ECL1_B16/B18, ECL3_B50/B52)
        switch (wallType) {
          case 4: return 'ladder_alcove';
          case 6: return 'double_blast_door';
          case 7: return 'single_door';
          case 9: return 'console_station';
          case 10: return 'security_grate';
          case 11: return 'open_archway';
          default: return doorBarrier >= 1 ? 'single_door' : 'plain_bulkhead';
        }
      }
      case 'military_base': {
        // Exact OG WALLDEF3.DAX#4 & WALLDEF4.DAX#4 (ECL3_B48/B49, ECL4_B66/B67)
        switch (wallType) {
          case 6: return 'double_blast_door';
          case 7:
          case 13: return 'single_door';
          case 8: return 'power_station';
          case 9: return 'console_station';
          case 11:
          case 12: return 'rock_cavern';
          case 14: return 'brig_cell_door';
          default: return doorBarrier >= 1 ? 'single_door' : 'plain_bulkhead';
        }
      }
      case 'mars_desert': {
        // Exact OG WALLDEF4.DAX#10 (ECL4_B65 Mars Desert Outpost / Canyon)
        switch (wallType) {
          case 13: return 'sandstone_canal';
          case 14:
          case 3:
          case 4:
          case 7:
          case 8:
          case 11:
          case 12:
            return 'sandstone_arch_door';
          default:
            return doorBarrier >= 1 ? 'sandstone_arch_door' : 'sandstone_wall';
        }
      }
      case 'venus_jungle': {
        // Exact OG WALLDEF5.DAX#16 (ECL5_B81 & outdoor ECL5_B83 Venus Jungle & Settlement)
        switch (wallType) {
          case 3: return 'jungle_foliage';
          case 12: return 'cage_gate';
          case 1:
          case 5:
          case 6:
          case 7:
          case 8:
          case 10:
            return 'timber_door';
          case 2:
          case 4:
          case 9:
          case 11:
          case 13:
            return doorBarrier >= 1 ? 'timber_door' : 'jungle_palisade';
          default:
            return doorBarrier >= 1 ? 'timber_door' : 'jungle_palisade';
        }
      }
      case 'venus_biotech': {
        // Exact OG WALLDEF5.DAX#13 (ECL5_B82 & indoor ECL5_B83 Venus Bio-Tech Facility)
        switch (wallType) {
          case 6: return 'double_blast_door';
          case 7:
          case 11: return 'single_door';
          case 8: return 'power_station';
          case 9: return 'telemetry_bank';
          default: return doorBarrier >= 1 ? 'single_door' : 'plain_bulkhead';
        }
      }
      case 'mercury_citadel': {
        // Exact OG WALLDEF6.DAX#19 (ECL6_B96/B97/B98/B99 Mercury Imperial Citadel & Core)
        switch (wallType) {
          case 2:
          case 4:
          case 6:
          case 9:
            return 'imperial_gold_door';
          case 8:
            return 'double_blast_door';
          case 10:
          case 15:
            return 'citadel_balcony';
          case 12:
            return 'reactor_lattice';
          case 13:
            return 'hazard_column';
          case 14:
            return 'reactor_conduit';
          default:
            return doorBarrier >= 1 ? 'imperial_gold_door' : 'imperial_marble';
        }
      }
    }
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
      // 1988 Anime OVA Venusian twilight sky (faithful to OG BACK5: vivid magenta-violet sky clouds + mossy jungle floor!)
      g.rect(0, 0, W, skyH).fill(0x2a0a36);
      g.rect(0, skyH * 0.25, W, skyH * 0.75).fill({ color: 0x6b1866, alpha: 0.76 });
      g.rect(0, skyH * 0.62, W, skyH * 0.38).fill({ color: 0xb91c7d, alpha: 0.45 });
      const cloudShift = ((facing * 0.25 + turnPan * 0.14) % 1 + 1) % 1;
      for (let i = 0; i < 5; i++) {
        const cx = (((i * 0.26 - cloudShift) % 1.3 + 1.3) % 1.3 - 0.15) * W;
        const cy = skyH * (0.18 + (i % 3) * 0.14);
        g.ellipse(cx, cy, W * 0.22, skyH * 0.1).fill({ color: 0xf472b6, alpha: 0.34 });
        g.ellipse(cx + W * 0.04, cy - 5, W * 0.14, skyH * 0.055).fill({ color: 0xfde68a, alpha: 0.16 });
      }
      // Distant jungle canopy treeline silhouette along horizon
      const treeShift = ((facing * 0.25 + turnPan * 0.2) % 1 + 1) % 1;
      for (let i = 0; i < 12; i++) {
        const tx = (((i * 0.11 - treeShift) % 1.2 + 1.2) % 1.2 - 0.1) * W;
        const tr = W * (0.045 + (i % 3) * 0.015);
        g.circle(tx, horizonY - tr * 0.35, tr).fill({ color: 0x064e3b, alpha: 0.88 });
        g.circle(tx + tr * 0.25, horizonY - tr * 0.55, tr * 0.65).fill({ color: 0x047857, alpha: 0.65 });
      }
      g.moveTo(0, horizonY).lineTo(W, horizonY).stroke({ color: 0x34d399, width: 2, alpha: 0.38 });
      g.rect(0, horizonY, W, H - horizonY).fill(0x0b2c1d);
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
    landmark: CorridorLandmarkKind = 'none',
    wallset: WallsetStyle = 'neo_compound'
  ): void {
    const archetype = this.resolveWallArchetype(wallset, wallType, doorBarrier);
    const isLockedDoor = doorBarrier === 2;
    const isSealedDoor = doorBarrier >= 3;
    const isDerelict = wallset === 'derelict_hull';
    const isBiotech = wallset === 'venus_biotech';
    const isMilitary = wallset === 'military_base';
    const isCitadel = wallset === 'mercury_citadel';
    const shadeMul = isSide ? depthShade * 0.78 : depthShade;

    // Authentic per-archetype base color overrides (matching all 9 OG WALLDEF visual identities)
    const effectiveBase =
      archetype === 'ladder_shaft_wall' || archetype === 'ladder_exit_arch'
        ? 0x243b6b
        : archetype === 'mainframe_rack' || archetype === 'telemetry_bank' || archetype === 'power_station'
        ? 0x161d2e
        : archetype === 'cargo_mesh'
        ? 0x5c2e24
        : archetype === 'console_station'
        ? 0x1a1e2e
        : archetype === 'rock_cavern'
        ? 0x7c4a26
        : archetype === 'brig_cell_door'
        ? 0x475569
        : archetype === 'sandstone_wall' || archetype === 'sandstone_canal' || archetype === 'sandstone_arch_door'
        ? 0xa14b27
        : archetype === 'jungle_foliage'
        ? 0x155e34
        : archetype === 'jungle_palisade' || archetype === 'timber_door' || archetype === 'cage_gate'
        ? 0x6b4423
        : archetype === 'imperial_marble'
        ? wallType === 3 || wallType === 7 || wallType === 11 ? 0x6d5c45 : 0x2a2740
        : archetype === 'reactor_lattice' || archetype === 'reactor_conduit'
        ? 0x222034
        : archetype === 'hazard_column'
        ? 0x302e42
        : baseColor;
    const typeTint = archetype === 'plain_bulkhead' ? 1.0 : 1.03;
    const fillCol = this.shade(effectiveBase, shadeMul * typeTint);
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

    const drawPoly = (pts: Pt[], fill: number, fillAlpha = 1, stroke?: number, strokeW = 1.2, strokeAlpha = 1) => {
      const flat: number[] = [];
      for (const p of pts) flat.push(p.x, p.y);
      const poly = g.poly(flat).fill({ color: fill, alpha: fillAlpha });
      if (stroke !== undefined) {
        poly.stroke({ color: stroke, width: strokeW, alpha: strokeAlpha });
      }
    };

    // 1. Main wall polygon with crisp 1988 OVA ink contour
    drawPoly([tl, tr, br, bl], fillCol, 1, strokeCol, Math.max(1.2, 2.5 * depthShade));

    const isOrganicOrStone =
      archetype === 'rock_cavern' ||
      archetype === 'sandstone_wall' ||
      archetype === 'sandstone_canal' ||
      archetype === 'sandstone_arch_door' ||
      archetype === 'jungle_foliage' ||
      archetype === 'jungle_palisade' ||
      archetype === 'timber_door' ||
      archetype === 'cage_gate';

    if (!isOrganicOrStone) {
      // Top structural header collar band (metal / facility / imperial ship architecture!)
      const collarBase = isDerelict
        ? 0x881337
        : isBiotech
        ? 0x10b981
        : isCitadel
        ? 0xb45309
        : isMilitary
        ? 0x94a3b8
        : baseColor;
      const collarCol = this.shade(collarBase, shadeMul * (isMilitary || isBiotech ? 0.92 : 1.1));
      drawPoly(
        [bilerp(0.0, 0.0), bilerp(1.0, 0.0), bilerp(1.0, 0.11), bilerp(0.0, 0.11)],
        collarCol,
        0.92,
        strokeCol,
        Math.max(0.9, 1.3 * depthShade),
        0.7
      );
      // Neon overhead light strip on Venus Bio-Tech & gold filigree highlight on Mercury Citadel
      const h0 = bilerp(0.02, isBiotech ? 0.055 : 0.115);
      const h1 = bilerp(0.98, isBiotech ? 0.055 : 0.115);
      g.moveTo(h0.x, h0.y).lineTo(h1.x, h1.y).stroke({
        color: isBiotech ? 0x6ee7b7 : isCitadel ? 0xfde047 : isOutdoor ? 0xcbd5e1 : 0xfda4af,
        width: Math.max(1.0, (isBiotech ? 2.6 : 1.5) * depthShade),
        alpha: isBiotech ? 0.78 * depthShade : isCitadel ? 0.55 * depthShade : isDerelict ? 0.22 * depthShade : 0.14 * depthShade,
      });

      // Vertical cel-shaded armored hull ribs
      const ribPanels =
        archetype === 'ladder_shaft_wall' || archetype === 'ladder_exit_arch'
          ? isSide ? 4 : 6
          : isSide ? 3 : 4;
      for (let i = 1; i < ribPanels; i++) {
        const u = i / ribPanels;
        const pTop = bilerp(u, 0.11);
        const pBot = bilerp(u, 0.99);
        g.moveTo(pTop.x, pTop.y).lineTo(pBot.x, pBot.y).stroke({
          color: strokeCol,
          width: Math.max(1, 1.6 * depthShade),
          alpha: 0.62,
        });
        if (depthShade > 0.42 && (archetype === 'plain_bulkhead' || archetype === 'imperial_marble')) {
          const sTop = bilerp(Math.min(0.98, u + 0.025), 0.12);
          const sBot = bilerp(Math.min(0.98, u + 0.025), 0.98);
          g.moveTo(sTop.x, sTop.y).lineTo(sBot.x, sBot.y).stroke({
            color: isDerelict ? 0xfca5a5 : isCitadel ? 0xfde68a : isBiotech ? 0x6ee7b7 : 0xe2e8f0,
            width: Math.max(0.8, 1.2 * depthShade),
            alpha: isCitadel ? 0.24 * depthShade : 0.12 * depthShade,
          });
        }
      }

      // Mid-seam & lower deck kickplate trim (omitted on full-wall consoles/mainframes/power stations)
      if (
        archetype !== 'console_station' &&
        archetype !== 'mainframe_rack' &&
        archetype !== 'power_station' &&
        archetype !== 'telemetry_bank'
      ) {
        const m0 = bilerp(0, 0.52);
        const m1 = bilerp(1, 0.52);
        g.moveTo(m0.x, m0.y).lineTo(m1.x, m1.y).stroke({
          color: strokeCol,
          width: Math.max(0.9, 1.2 * depthShade),
          alpha: 0.35,
        });
        const trimCol =
          archetype === 'ladder_shaft_wall' || archetype === 'ladder_exit_arch'
            ? this.shade(0x38bdf8, shadeMul)
            : archetype === 'cargo_mesh'
            ? this.shade(0xf59e0b, shadeMul)
            : this.shade(accentColor, shadeMul);
        const t0 = bilerp(0, 0.86);
        const t1 = bilerp(1, 0.86);
        g.moveTo(t0.x, t0.y).lineTo(t1.x, t1.y).stroke({
          color: trimCol,
          width: Math.max(1.2, 2.4 * depthShade),
          alpha: 0.78,
        });
      }
    }

    // 2. Archetype-specific 1988 Anime OVA Architecture (exact OG wallId semantics!)
    const drawDoorLockOverlay = (uL: number, uR: number, vT: number, vB: number) => {
      if (!isLockedDoor && !isSealedDoor) return;
      const barL = bilerp(uL, (vT + vB) * 0.5);
      const barR = bilerp(uR, (vT + vB) * 0.5);
      g.moveTo(barL.x, barL.y).lineTo(barR.x, barR.y).stroke({
        color: isSealedDoor ? 0xf43f5e : 0xf59e0b,
        width: Math.max(2, 3.8 * depthShade),
        alpha: 0.95,
      });
      if (isSealedDoor) {
        const x0 = bilerp(uL + 0.04, vT + 0.08);
        const x1 = bilerp(uR - 0.04, vB - 0.12);
        const x2 = bilerp(uR - 0.04, vT + 0.08);
        const x3 = bilerp(uL + 0.04, vB - 0.12);
        g.moveTo(x0.x, x0.y)
          .lineTo(x1.x, x1.y)
          .moveTo(x2.x, x2.y)
          .lineTo(x3.x, x3.y)
          .stroke({ color: 0xf43f5e, width: Math.max(1.6, 2.8 * depthShade), alpha: 0.92 });
      }
    };

    const drawKeypad = (uCenter: number, vCenter: number) => {
      if (depthShade < 0.36) return;
      drawPoly(
        [
          bilerp(uCenter - 0.045, vCenter - 0.07),
          bilerp(uCenter + 0.045, vCenter - 0.07),
          bilerp(uCenter + 0.045, vCenter + 0.07),
          bilerp(uCenter - 0.045, vCenter + 0.07),
        ],
        0x090d16,
        0.96,
        0x94a3b8,
        Math.max(1, 1.5 * depthShade)
      );
      const pulse = 0.6 + 0.4 * Math.sin(this.time * (isSealedDoor ? 7.0 : 4.2));
      const ledColor = isSealedDoor ? 0xf43f5e : isLockedDoor ? 0xf59e0b : 0x4ade80;
      const lp = bilerp(uCenter, vCenter - 0.025);
      g.circle(lp.x, lp.y, Math.max(1.8, 3.2 * depthShade)).fill({ color: ledColor, alpha: pulse });
      const lp2 = bilerp(uCenter, vCenter + 0.03);
      g.circle(lp2.x, lp2.y, Math.max(1.2, 2.0 * depthShade)).fill({ color: 0x38bdf8, alpha: 0.8 });
    };

    if (archetype === 'ladder_alcove') {
      // OG WALLDEF2#1 wallId=1: Recessed arched dark-blue vertical shaft with visible gleaming ladder inside!
      const archPts = [
        bilerp(0.18, 0.99),
        bilerp(0.18, 0.3),
        bilerp(0.28, 0.18),
        bilerp(0.72, 0.18),
        bilerp(0.82, 0.3),
        bilerp(0.82, 0.99),
      ];
      drawPoly(archPts, 0x0c1836, 0.98, 0x38bdf8, Math.max(1.6, 2.8 * depthShade));
      // Subtle blue vertical shaft ribs inside the alcove
      for (const u of [0.27, 0.36, 0.64, 0.73]) {
        const a = bilerp(u, 0.2);
        const b = bilerp(u, 0.98);
        g.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({
          color: 0x1d4ed8,
          width: Math.max(1, 1.8 * depthShade),
          alpha: 0.45,
        });
      }
      // Vertical steel/brass ladder rails & 6 rungs right inside the recessed shaft
      const lT = bilerp(0.4, 0.19);
      const lB = bilerp(0.4, 0.98);
      const rT = bilerp(0.6, 0.19);
      const rB = bilerp(0.6, 0.98);
      g.moveTo(lT.x, lT.y)
        .lineTo(lB.x, lB.y)
        .moveTo(rT.x, rT.y)
        .lineTo(rB.x, rB.y)
        .stroke({ color: 0xfbbf24, width: Math.max(2, 3.8 * depthShade), alpha: 0.96 });
      for (let r = 1; r <= 6; r++) {
        const v = 0.22 + r * 0.115;
        const pL = bilerp(0.4, v);
        const pR = bilerp(0.6, v);
        g.moveTo(pL.x, pL.y)
          .lineTo(pR.x, pR.y)
          .stroke({ color: 0xfef08a, width: Math.max(1.5, 2.8 * depthShade), alpha: 0.95 });
      }
      // Subtle amber deck-shaft beacon above arch
      if (depthShade > 0.35) {
        const bL = bilerp(0.44, 0.14);
        const bR = bilerp(0.56, 0.14);
        g.moveTo(bL.x, bL.y).lineTo(bR.x, bR.y).stroke({
          color: 0xfbbf24,
          width: Math.max(1.5, 2.6 * depthShade),
          alpha: 0.9,
        });
      }
    } else if (archetype === 'ladder_exit_arch') {
      // OG WALLDEF2#1 wallId=7: Inside cool-blue ladder shaft looking OUT through open archway into crimson corridor!
      const archPts = [
        bilerp(0.16, 0.99),
        bilerp(0.16, 0.32),
        bilerp(0.28, 0.2),
        bilerp(0.72, 0.2),
        bilerp(0.84, 0.32),
        bilerp(0.84, 0.99),
      ];
      drawPoly(archPts, this.shade(0x3f141d, depthShade), 0.96, 0x38bdf8, Math.max(1.5, 2.6 * depthShade));
      // Warm crimson corridor ceiling & perspective floor peek inside the open archway
      drawPoly(
        [bilerp(0.28, 0.21), bilerp(0.72, 0.21), bilerp(0.82, 0.36), bilerp(0.18, 0.36)],
        this.shade(0x7f1d1d, depthShade),
        0.82
      );
      drawPoly(
        [bilerp(0.18, 0.64), bilerp(0.82, 0.64), bilerp(0.83, 0.98), bilerp(0.17, 0.98)],
        this.shade(0x2d131a, depthShade),
        0.92
      );
      // Perspective floor tile lines inside open exit archway
      for (const v of [0.74, 0.86]) {
        const fl = bilerp(0.18, v);
        const fr = bilerp(0.82, v);
        g.moveTo(fl.x, fl.y).lineTo(fr.x, fr.y).stroke({
          color: 0x9f1239,
          width: Math.max(0.9, 1.4 * depthShade),
          alpha: 0.6,
        });
      }
      // Illuminated exit threshold strip along the floor sill
      const thL = bilerp(0.2, 0.97);
      const thR = bilerp(0.8, 0.97);
      g.moveTo(thL.x, thL.y).lineTo(thR.x, thR.y).stroke({
        color: 0x4ade80,
        width: Math.max(1.6, 2.8 * depthShade),
        alpha: 0.85,
      });
    } else if (archetype === 'console_station') {
      // OG WALLDEF2#1 wallId=4 & WALLDEF1#7 wallId=9: Unmistakable 1988 Anime OVA Computer & Tactical Control Station!
      // Dark perforated mainframe backing panel
      drawPoly(
        [bilerp(0.06, 0.13), bilerp(0.94, 0.13), bilerp(0.94, 0.98), bilerp(0.06, 0.98)],
        0x0d111e,
        0.96,
        0x334155,
        Math.max(1, 1.6 * depthShade)
      );
      if (depthShade > 0.3) {
        // Subtle electronics dot grid on upper console backing
        for (let row = 0; row < 3; row++) {
          for (let colIdx = 0; colIdx < 6; colIdx++) {
            const p = bilerp(0.12 + colIdx * 0.15, 0.16 + row * 0.12);
            g.circle(p.x, p.y, Math.max(0.8, 1.2 * depthShade)).fill({
              color: (row + colIdx) % 2 === 0 ? 0xf43f5e : 0x38bdf8,
              alpha: 0.32 * depthShade,
            });
          }
        }

        // Left CRT Monitor: Circular Radar / Targeting Scope (bilerp-projected so side walls foreshorten cleanly!)
        drawPoly(
          [bilerp(0.14, 0.19), bilerp(0.45, 0.19), bilerp(0.45, 0.47), bilerp(0.14, 0.47)],
          0x041a24,
          0.98,
          0x38bdf8,
          Math.max(1.3, 2.2 * depthShade)
        );
        const drawScopeRing = (ru: number, rv: number, col: number, width: number, alpha: number) => {
          const pts: number[] = [];
          const segs = 20;
          for (let i = 0; i < segs; i++) {
            const a = (i / segs) * Math.PI * 2;
            const p = bilerp(0.295 + Math.cos(a) * ru, 0.33 + Math.sin(a) * rv);
            pts.push(p.x, p.y);
          }
          g.poly(pts).stroke({ color: col, width, alpha });
        };
        drawScopeRing(0.115, 0.105, 0xf59e0b, Math.max(1.1, 1.8 * depthShade), 0.9);
        drawScopeRing(0.06, 0.055, 0x22d3ee, Math.max(0.8, 1.2 * depthShade), 0.65);
        const shL = bilerp(0.17, 0.33);
        const shR = bilerp(0.42, 0.33);
        const svT = bilerp(0.295, 0.21);
        const svB = bilerp(0.295, 0.45);
        g.moveTo(shL.x, shL.y)
          .lineTo(shR.x, shR.y)
          .moveTo(svT.x, svT.y)
          .lineTo(svB.x, svB.y)
          .stroke({ color: 0xfbbf24, width: Math.max(0.9, 1.4 * depthShade), alpha: 0.78 });
        // Blinking radar target blip
        const blipPulse = 0.5 + 0.5 * Math.sin(this.time * 5.0);
        const blipPt = bilerp(0.34, 0.29);
        g.circle(blipPt.x, blipPt.y, Math.max(1.6, 2.8 * depthShade)).fill({
          color: 0xf43f5e,
          alpha: blipPulse,
        });

        // Right CRT Monitor: Telemetry & Diagnostic Data Screen
        drawPoly(
          [bilerp(0.55, 0.19), bilerp(0.86, 0.19), bilerp(0.86, 0.47), bilerp(0.55, 0.47)],
          0x09162e,
          0.98,
          0x60a5fa,
          Math.max(1.3, 2.2 * depthShade)
        );
        for (let ln = 0; ln < 5; ln++) {
          const v = 0.235 + ln * 0.048;
          const endU = ln % 2 === 0 ? 0.82 : 0.75;
          const d0 = bilerp(0.58, v);
          const d1 = bilerp(endU, v);
          g.moveTo(d0.x, d0.y).lineTo(d1.x, d1.y).stroke({
            color: ln === 0 ? 0xfbbf24 : ln === 3 ? 0x38bdf8 : 0x93c5fd,
            width: Math.max(1.1, 2.0 * depthShade),
            alpha: 0.85,
          });
        }

        // Full-Width Control Desk Chassis & Instrument Bank
        drawPoly(
          [bilerp(0.1, 0.55), bilerp(0.9, 0.55), bilerp(0.92, 0.78), bilerp(0.08, 0.78)],
          this.shade(0xcbd5e1, depthShade * 0.92),
          0.98,
          strokeCol,
          Math.max(1.3, 2.2 * depthShade)
        );
        // Desk side pedestals down to floor
        drawPoly(
          [bilerp(0.08, 0.78), bilerp(0.24, 0.78), bilerp(0.24, 0.99), bilerp(0.08, 0.99)],
          this.shade(0x64748b, depthShade),
          0.98,
          strokeCol,
          Math.max(1, 1.6 * depthShade)
        );
        drawPoly(
          [bilerp(0.76, 0.78), bilerp(0.92, 0.78), bilerp(0.92, 0.99), bilerp(0.76, 0.99)],
          this.shade(0x64748b, depthShade),
          0.98,
          strokeCol,
          Math.max(1, 1.6 * depthShade)
        );
        // Illuminated button matrix & rotary dials across desk face
        const btnColors = [0xf43f5e, 0xfbbf24, 0x4ade80, 0x38bdf8, 0xf59e0b, 0xf43f5e];
        for (let i = 0; i < btnColors.length; i++) {
          const bp = bilerp(0.18 + i * 0.125, 0.64);
          g.circle(bp.x, bp.y, Math.max(1.8, 3.2 * depthShade)).fill({
            color: btnColors[i],
            alpha: 0.95,
          });
        }
        // Dark keypad bay on right side of desk
        drawPoly(
          [bilerp(0.6, 0.59), bilerp(0.86, 0.59), bilerp(0.87, 0.73), bilerp(0.6, 0.73)],
          0x1e293b,
          0.95,
          0xf59e0b,
          Math.max(0.9, 1.4 * depthShade)
        );

        // Stylized 1988 OVA Operator Swivel Chair silhouette in front of desk (matches OG!)
        drawPoly(
          [bilerp(0.43, 0.67), bilerp(0.57, 0.67), bilerp(0.55, 0.87), bilerp(0.45, 0.87)],
          this.shade(isDerelict ? 0xea580c : 0x7c3aed, depthShade),
          0.98,
          strokeCol,
          Math.max(1.2, 2.0 * depthShade)
        );
        const stemT = bilerp(0.5, 0.87);
        const stemB = bilerp(0.5, 0.98);
        const baseL = bilerp(0.41, 0.98);
        const baseR = bilerp(0.59, 0.98);
        g.moveTo(stemT.x, stemT.y)
          .lineTo(stemB.x, stemB.y)
          .moveTo(baseL.x, baseL.y)
          .lineTo(baseR.x, baseR.y)
          .stroke({ color: 0x94a3b8, width: Math.max(1.5, 2.8 * depthShade) });
      }
    } else if (archetype === 'airshaft_vent') {
      // OG WALLDEF2#1 wallId=5: Industrial Airshaft Ventilation Grate & Exposed Conduit Access!
      drawPoly(
        [bilerp(0.14, 0.18), bilerp(0.86, 0.18), bilerp(0.86, 0.92), bilerp(0.14, 0.92)],
        0x070d1a,
        0.96,
        0x22d3ee,
        Math.max(1.5, 2.6 * depthShade)
      );
      if (depthShade > 0.3) {
        // Subtle glowing purple/blue conduit pipes inside the recessed shaft behind the grate
        for (const u of [0.28, 0.42, 0.58, 0.72]) {
          const pT = bilerp(u, 0.2);
          const pB = bilerp(u, 0.9);
          g.moveTo(pT.x, pT.y).lineTo(pB.x, pB.y).stroke({
            color: u < 0.5 ? 0x6366f1 : 0xa855f7,
            width: Math.max(1.2, 2.2 * depthShade),
            alpha: 0.48,
          });
        }
        // Center vertical grille divider bar
        const midT = bilerp(0.5, 0.18);
        const midB = bilerp(0.5, 0.92);
        g.moveTo(midT.x, midT.y).lineTo(midB.x, midB.y).stroke({
          color: 0x38bdf8,
          width: Math.max(1.4, 2.6 * depthShade),
          alpha: 0.85,
        });
        // Crisp horizontal steel ventilation louvers across the grate
        for (let s = 1; s <= 6; s++) {
          const v = 0.18 + (0.74 * s) / 7;
          const l0 = bilerp(0.16, v);
          const l1 = bilerp(0.84, v);
          g.moveTo(l0.x, l0.y).lineTo(l1.x, l1.y).stroke({
            color: 0x7dd3fc,
            width: Math.max(1.1, 2.0 * depthShade),
            alpha: 0.82,
          });
        }
        // Small amber maintenance latch on right rim
        const latch = bilerp(0.89, 0.55);
        g.circle(latch.x, latch.y, Math.max(1.6, 2.8 * depthShade)).fill({
          color: 0xfbbf24,
          alpha: 0.9,
        });
      }
    } else if (archetype === 'conduit_bulkhead') {
      // OG WALLDEF2#1 wallId=6: Exposed vertical machinery conduit bays over armored lower bulkhead sill
      if (depthShade > 0.32) {
        for (const [uL, uR] of [[0.14, 0.44], [0.56, 0.86]]) {
          drawPoly(
            [bilerp(uL, 0.2), bilerp(uR, 0.2), bilerp(uR, 0.78), bilerp(uL, 0.78)],
            0x0b0a18,
            0.94,
            0x7c3aed,
            Math.max(1.1, 1.8 * depthShade),
            0.78
          );
          for (let p = 1; p <= 2; p++) {
            const u = uL + ((uR - uL) * p) / 3;
            const t = bilerp(u, 0.22);
            const b = bilerp(u, 0.76);
            g.moveTo(t.x, t.y).lineTo(b.x, b.y).stroke({
              color: p === 1 ? 0xc026d3 : 0x6366f1,
              width: Math.max(1.2, 2.2 * depthShade),
              alpha: 0.72,
            });
          }
        }
      }
    } else if (archetype === 'mainframe_rack') {
      // OG WALLDEF2#1 wallId=10: Computer Core / Utility Server Bank with blinking LED matrices
      if (depthShade > 0.3) {
        drawPoly(
          [bilerp(0.08, 0.15), bilerp(0.92, 0.15), bilerp(0.92, 0.95), bilerp(0.08, 0.95)],
          0x090d1a,
          0.95,
          0x334155,
          Math.max(1, 1.6 * depthShade)
        );
        const ledCols = isSide ? 4 : 6;
        const ledRows = 6;
        for (let r = 0; r < ledRows; r++) {
          for (let c = 0; c < ledCols; c++) {
            const u = 0.15 + (0.7 * c) / Math.max(1, ledCols - 1);
            const v = 0.22 + (0.65 * r) / Math.max(1, ledRows - 1);
            const pt = bilerp(u, v);
            const phase = Math.sin(this.time * 3.6 + r * 1.9 + c * 2.7);
            const col = (r + c) % 3 === 0 ? 0xf43f5e : (r + c) % 3 === 1 ? 0x38bdf8 : 0xfbbf24;
            g.circle(pt.x, pt.y, Math.max(1.2, 2.2 * depthShade)).fill({
              color: col,
              alpha: 0.35 + 0.6 * Math.max(0, phase),
            });
          }
        }
      }
    } else if (archetype === 'cargo_mesh') {
      // OG WALLDEF2#1 wallId=11: Warm amber-trimmed Cargo Bay slatted industrial bulkhead
      if (depthShade > 0.32) {
        for (let s = 0; s < 4; s++) {
          const v = 0.22 + s * 0.14;
          const p0 = bilerp(0.1, v);
          const p1 = bilerp(0.9, v);
          g.moveTo(p0.x, p0.y).lineTo(p1.x, p1.y).stroke({
            color: 0xf59e0b,
            width: Math.max(1.1, 2.0 * depthShade),
            alpha: 0.55,
          });
        }
        // Lower amber hazard band
        drawPoly(
          [bilerp(0.04, 0.8), bilerp(0.96, 0.8), bilerp(0.96, 0.9), bilerp(0.04, 0.9)],
          0x451a03,
          0.85,
          0xf59e0b,
          Math.max(1, 1.6 * depthShade)
        );
      }
    } else if (archetype === 'double_blast_door') {
      // OG WALLDEF2#1 wallId=2 & WALLDEF1#7 wallId=6: Heavy beveled double blast door / airlock with left keypad!
      const portalRim = isSealedDoor
        ? 0xf43f5e
        : isLockedDoor
        ? 0xf59e0b
        : isOutdoor
        ? 0xf0abfc
        : doorGlow;
      const portalFill = isSealedDoor
        ? 0x2b0a14
        : isLockedDoor
        ? 0x291808
        : isOutdoor
        ? 0x701a75
        : 0x161b2e;
      // Wide chamfered octagonal outer casing
      const outer = [
        bilerp(0.16, 0.99),
        bilerp(0.16, 0.3),
        bilerp(0.26, 0.18),
        bilerp(0.74, 0.18),
        bilerp(0.84, 0.3),
        bilerp(0.84, 0.99),
      ];
      drawPoly(outer, 0x090d16, 0.98, portalRim, Math.max(1.6, 3.0 * depthShade));
      const inner = [
        bilerp(0.21, 0.98),
        bilerp(0.21, 0.33),
        bilerp(0.29, 0.23),
        bilerp(0.71, 0.23),
        bilerp(0.79, 0.33),
        bilerp(0.79, 0.98),
      ];
      drawPoly(inner, portalFill, 0.96, portalRim, Math.max(1.1, 1.8 * depthShade), 0.9);
      // Heavy twin-door center split seam + horizontal interlocking ribs
      const sT = bilerp(0.5, 0.23);
      const sB = bilerp(0.5, 0.98);
      g.moveTo(sT.x, sT.y).lineTo(sB.x, sB.y).stroke({
        color: portalRim,
        width: Math.max(1.4, 2.4 * depthShade),
        alpha: 0.92,
      });
      for (const v of [0.46, 0.72]) {
        const rL = bilerp(0.23, v);
        const rR = bilerp(0.77, v);
        g.moveTo(rL.x, rL.y).lineTo(rR.x, rR.y).stroke({
          color: 0x020617,
          width: Math.max(1, 1.6 * depthShade),
          alpha: 0.7,
        });
      }
      drawDoorLockOverlay(0.2, 0.8, 0.24, 0.94);
      drawKeypad(0.1, 0.56);
    } else if (archetype === 'security_grate') {
      // OG WALLDEF1#7 wallId=10: Barred security gate with keypad
      const portalRim = isSealedDoor ? 0xf43f5e : isLockedDoor ? 0xf59e0b : doorGlow;
      drawPoly(
        [bilerp(0.18, 0.99), bilerp(0.18, 0.24), bilerp(0.26, 0.16), bilerp(0.74, 0.16), bilerp(0.82, 0.24), bilerp(0.82, 0.99)],
        0x070b14,
        0.94,
        portalRim,
        Math.max(1.5, 2.6 * depthShade)
      );
      for (let i = 1; i <= 5; i++) {
        const u = 0.18 + (0.64 * i) / 6;
        const bT = bilerp(u, 0.18);
        const bB = bilerp(u, 0.98);
        g.moveTo(bT.x, bT.y).lineTo(bB.x, bB.y).stroke({
          color: 0xcbd5e1,
          width: Math.max(1.3, 2.2 * depthShade),
          alpha: 0.9,
        });
      }
      drawKeypad(0.11, 0.55);
    } else if (archetype === 'open_archway') {
      // OG WALLDEF1#7 wallId=11: Open beveled compound corridor portal
      drawPoly(
        [bilerp(0.2, 0.99), bilerp(0.2, 0.26), bilerp(0.3, 0.18), bilerp(0.7, 0.18), bilerp(0.8, 0.26), bilerp(0.8, 0.99)],
        0x0c1324,
        0.95,
        doorGlow,
        Math.max(1.4, 2.4 * depthShade)
      );
      drawPoly(
        [bilerp(0.24, 0.66), bilerp(0.76, 0.66), bilerp(0.79, 0.98), bilerp(0.21, 0.98)],
        0x1e293b,
        0.85
      );
    } else if (archetype === 'single_door') {
      // Standard passable / locked / blast-sealed bulkhead hatch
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
      // Beveled metallic door casing
      drawPoly(
        [bilerp(0.24, 0.99), bilerp(0.24, 0.24), bilerp(0.33, 0.16), bilerp(0.67, 0.16), bilerp(0.76, 0.24), bilerp(0.76, 0.99)],
        0x090d16,
        0.98,
        portalRim,
        Math.max(1.5, 2.8 * depthShade)
      );
      drawPoly(
        [bilerp(0.3, 0.98), bilerp(0.3, 0.28), bilerp(0.37, 0.21), bilerp(0.63, 0.21), bilerp(0.7, 0.28), bilerp(0.7, 0.98)],
        portalFill,
        isOutdoor && !isLockedDoor && !isSealedDoor ? 0.88 * depthShade : 0.95,
        portalRim,
        Math.max(1, 1.6 * depthShade),
        0.9
      );
      const sTop = bilerp(0.5, 0.21);
      const sBot = bilerp(0.5, 0.98);
      g.moveTo(sTop.x, sTop.y).lineTo(sBot.x, sBot.y).stroke({
        color: isSealedDoor ? 0xf43f5e : isLockedDoor ? 0xfbbf24 : isOutdoor ? 0xfae8ff : doorGlow,
        width: Math.max(1, 1.5 * depthShade),
        alpha: 0.85,
      });
      drawDoorLockOverlay(0.27, 0.73, 0.24, 0.92);
      if (depthShade > 0.32) {
        const led = bilerp(0.83, 0.48);
        const pulse = 0.55 + 0.45 * Math.sin(this.time * (isSealedDoor ? 7.0 : 4.5));
        const ledColor = isSealedDoor ? 0xf43f5e : isLockedDoor ? 0xf59e0b : 0x4ade80;
        g.circle(led.x, led.y, Math.max(2, 3.6 * depthShade)).fill({ color: ledColor, alpha: pulse });
      }
    } else if (archetype === 'power_station') {
      // OG WALLDEF3#4/4#4 & WALLDEF5#13 wallId=8: Reactor / Bio-Power Control Station w/ glowing spectrum gauge!
      drawPoly(
        [bilerp(0.06, 0.13), bilerp(0.94, 0.13), bilerp(0.94, 0.98), bilerp(0.06, 0.98)],
        0x0c111e,
        0.96,
        isBiotech ? 0x34d399 : 0xef4444,
        Math.max(1.1, 1.8 * depthShade)
      );
      if (depthShade > 0.3) {
        // Flanking twin server/capacitor towers
        for (const [uL, uR] of [[0.09, 0.25], [0.75, 0.91]]) {
          drawPoly(
            [bilerp(uL, 0.18), bilerp(uR, 0.18), bilerp(uR, 0.94), bilerp(uL, 0.94)],
            0x1e293b,
            0.96,
            0x475569,
            Math.max(1, 1.5 * depthShade)
          );
          for (let r = 0; r < 5; r++) {
            const v = 0.25 + r * 0.13;
            const p0 = bilerp(uL + 0.03, v);
            const p1 = bilerp(uR - 0.03, v);
            g.moveTo(p0.x, p0.y).lineTo(p1.x, p1.y).stroke({
              color: r % 2 === 0 ? (isBiotech ? 0x34d399 : 0x38bdf8) : 0xfbbf24,
              width: Math.max(1.2, 2.2 * depthShade),
              alpha: 0.85,
            });
          }
        }
        // Central illuminated POWER spectrum bar display
        drawPoly(
          [bilerp(0.28, 0.2), bilerp(0.72, 0.2), bilerp(0.72, 0.5), bilerp(0.28, 0.5)],
          0x040b14,
          0.98,
          isBiotech ? 0x34d399 : 0xfbbf24,
          Math.max(1.3, 2.2 * depthShade)
        );
        const specColors = [0xef4444, 0xf97316, 0xfbbf24, 0x4ade80, 0x22d3ee, 0x60a5fa];
        for (let b = 0; b < specColors.length; b++) {
          const u0 = 0.31 + b * 0.064;
          const u1 = u0 + 0.046;
          const barH = 0.08 + 0.14 * (0.5 + 0.5 * Math.sin(this.time * 3.8 + b * 1.1));
          drawPoly(
            [bilerp(u0, 0.46 - barH), bilerp(u1, 0.46 - barH), bilerp(u1, 0.46), bilerp(u0, 0.46)],
            specColors[b],
            0.94
          );
        }
        // Control console desk + operator swivel chair
        drawPoly(
          [bilerp(0.26, 0.56), bilerp(0.74, 0.56), bilerp(0.76, 0.78), bilerp(0.24, 0.78)],
          this.shade(0xcbd5e1, depthShade * 0.9),
          0.98,
          strokeCol,
          Math.max(1.1, 1.8 * depthShade)
        );
        drawPoly(
          [bilerp(0.43, 0.68), bilerp(0.57, 0.68), bilerp(0.55, 0.88), bilerp(0.45, 0.88)],
          this.shade(isBiotech ? 0x059669 : 0xdc2626, depthShade),
          0.98,
          strokeCol,
          Math.max(1.1, 1.8 * depthShade)
        );
      }
    } else if (archetype === 'telemetry_bank') {
      // OG WALLDEF5#13 wallId=9: Wide cerulean-blue bio-tech telemetry monitor & instrument bank!
      drawPoly(
        [bilerp(0.06, 0.13), bilerp(0.94, 0.13), bilerp(0.94, 0.98), bilerp(0.06, 0.98)],
        0x071a16,
        0.96,
        0x34d399,
        Math.max(1.1, 1.8 * depthShade)
      );
      if (depthShade > 0.3) {
        // Wide panoramic blue CRT display screen
        drawPoly(
          [bilerp(0.12, 0.18), bilerp(0.88, 0.18), bilerp(0.88, 0.52), bilerp(0.12, 0.52)],
          0x0c3464,
          0.98,
          0x60a5fa,
          Math.max(1.4, 2.4 * depthShade)
        );
        // Animated bio-waveform across the wide blue screen
        const wavePts: number[] = [];
        const segs = 12;
        for (let i = 0; i <= segs; i++) {
          const u = 0.16 + (0.68 * i) / segs;
          const v = 0.35 + Math.sin(this.time * 4.5 + i * 0.95) * 0.085;
          const pt = bilerp(u, v);
          wavePts.push(pt.x, pt.y);
        }
        for (let i = 0; i < wavePts.length - 2; i += 2) {
          g.moveTo(wavePts[i], wavePts[i + 1])
            .lineTo(wavePts[i + 2], wavePts[i + 3])
            .stroke({ color: 0x6ee7b7, width: Math.max(1.3, 2.2 * depthShade), alpha: 0.95 });
        }
        // Lower bio-tech desk & glowing green indicator strip
        drawPoly(
          [bilerp(0.1, 0.58), bilerp(0.9, 0.58), bilerp(0.92, 0.94), bilerp(0.08, 0.94)],
          this.shade(0x1f3a34, depthShade),
          0.98,
          0x34d399,
          Math.max(1.1, 1.8 * depthShade)
        );
        for (let i = 0; i < 6; i++) {
          const bp = bilerp(0.18 + i * 0.128, 0.67);
          g.circle(bp.x, bp.y, Math.max(1.8, 3.0 * depthShade)).fill({
            color: i % 2 === 0 ? 0x4ade80 : 0x38bdf8,
            alpha: 0.92,
          });
        }
      }
    } else if (archetype === 'rock_cavern') {
      // OG WALLDEF3#4/4#4 wallId=11,12: Rough layered ochre/umber cavern tunnel walls!
      const darkRock = this.shade(0x4a2914, shadeMul);
      const lightRock = this.shade(0xa36436, shadeMul);
      // Cel-shaded angular rock strata bands
      drawPoly([bilerp(0, 0.0), bilerp(1, 0.0), bilerp(1, 0.24), bilerp(0.65, 0.3), bilerp(0.32, 0.2), bilerp(0, 0.28)], darkRock, 0.72);
      drawPoly([bilerp(0, 0.38), bilerp(0.38, 0.32), bilerp(0.72, 0.44), bilerp(1, 0.36), bilerp(1, 0.68), bilerp(0.6, 0.62), bilerp(0.25, 0.7), bilerp(0, 0.64)], lightRock, 0.5);
      drawPoly([bilerp(0, 0.78), bilerp(0.45, 0.72), bilerp(1, 0.8), bilerp(1, 1.0), bilerp(0, 1.0)], darkRock, 0.82);
      // Crisp anime ink rock fissures
      for (const [u0, v0, u1, v1, u2, v2] of [
        [0.05, 0.26, 0.42, 0.33, 0.95, 0.24],
        [0.08, 0.66, 0.52, 0.58, 0.94, 0.7],
        [0.34, 0.04, 0.38, 0.48, 0.28, 0.95],
        [0.72, 0.08, 0.66, 0.54, 0.76, 0.94],
      ]) {
        const a = bilerp(u0, v0);
        const b = bilerp(u1, v1);
        const c = bilerp(u2, v2);
        g.moveTo(a.x, a.y).lineTo(b.x, b.y).lineTo(c.x, c.y).stroke({
          color: 0x241208,
          width: Math.max(1.0, 1.8 * depthShade),
          alpha: 0.75,
        });
      }
    } else if (archetype === 'brig_cell_door') {
      // OG WALLDEF3#4/4#4 wallId=14: Heavy crimson armored cell/brig door with barred observation window!
      const portalRim = isSealedDoor ? 0xf43f5e : isLockedDoor ? 0xf59e0b : doorGlow;
      drawPoly(
        [bilerp(0.2, 0.99), bilerp(0.2, 0.2), bilerp(0.8, 0.2), bilerp(0.8, 0.99)],
        this.shade(0x991b1b, shadeMul),
        0.98,
        portalRim,
        Math.max(1.5, 2.8 * depthShade)
      );
      // Recessed barred cell observation window
      drawPoly(
        [bilerp(0.32, 0.28), bilerp(0.68, 0.28), bilerp(0.68, 0.54), bilerp(0.32, 0.54)],
        0x070b14,
        0.96,
        0xcbd5e1,
        Math.max(1.2, 2.0 * depthShade)
      );
      for (let i = 1; i <= 3; i++) {
        const u = 0.32 + (0.36 * i) / 4;
        const bt = bilerp(u, 0.28);
        const bb = bilerp(u, 0.54);
        g.moveTo(bt.x, bt.y).lineTo(bb.x, bb.y).stroke({
          color: 0xe2e8f0,
          width: Math.max(1.2, 2.2 * depthShade),
          alpha: 0.92,
        });
      }
      drawDoorLockOverlay(0.22, 0.78, 0.58, 0.92);
      drawKeypad(0.86, 0.55);
    } else if (archetype === 'sandstone_wall' || archetype === 'sandstone_canal' || archetype === 'sandstone_arch_door') {
      // OG WALLDEF4#10 (Mars Desert Outpost): Terracotta sandstone masonry, cobalt canal, & arched stone gateway!
      const brickDark = this.shade(0x6e2b12, shadeMul);
      const brickLight = this.shade(0xc96b3b, shadeMul);
      // Horizontal sandstone brick courses
      for (let r = 1; r <= 4; r++) {
        const v = r * 0.2;
        const p0 = bilerp(0, v);
        const p1 = bilerp(1, v);
        g.moveTo(p0.x, p0.y).lineTo(p1.x, p1.y).stroke({
          color: brickDark,
          width: Math.max(1.0, 1.8 * depthShade),
          alpha: 0.72,
        });
        // Staggered vertical stone joints
        for (let c = 0; c < 3; c++) {
          const u = (c + (r % 2 === 0 ? 0.5 : 0.2)) / 3;
          const j0 = bilerp(u, v - 0.2);
          const j1 = bilerp(u, v);
          g.moveTo(j0.x, j0.y).lineTo(j1.x, j1.y).stroke({
            color: brickDark,
            width: Math.max(0.9, 1.4 * depthShade),
            alpha: 0.58,
          });
        }
      }
      // Sunlit top sandstone lip highlight
      drawPoly([bilerp(0, 0), bilerp(1, 0), bilerp(1, 0.08), bilerp(0, 0.08)], brickLight, 0.55);

      if (archetype === 'sandstone_canal') {
        // OG WALLDEF4#10 wallId=13: Vivid shimmering cobalt-blue Martian water canal channel!
        drawPoly(
          [bilerp(0.0, 0.56), bilerp(1.0, 0.56), bilerp(1.0, 0.8), bilerp(0.0, 0.8)],
          this.shade(0x1d4ed8, shadeMul * 1.1),
          0.96,
          0x60a5fa,
          Math.max(1.2, 2.2 * depthShade)
        );
        const shimmer = 0.55 + 0.35 * Math.sin(this.time * 4.0);
        for (const v of [0.63, 0.72]) {
          const w0 = bilerp(0.08, v);
          const w1 = bilerp(0.92, v);
          g.moveTo(w0.x, w0.y).lineTo(w1.x, w1.y).stroke({
            color: 0x93c5fd,
            width: Math.max(1.1, 2.0 * depthShade),
            alpha: shimmer,
          });
        }
      } else if (archetype === 'sandstone_arch_door') {
        // OG WALLDEF4#10 wallId=14 & timber/bronze desert doors
        const portalRim = isSealedDoor ? 0xf43f5e : isLockedDoor ? 0xf59e0b : doorGlow;
        const isPaleArch = wallType === 14;
        const archPts = [
          bilerp(0.2, 0.99),
          bilerp(0.2, 0.34),
          bilerp(0.32, 0.18),
          bilerp(0.68, 0.18),
          bilerp(0.8, 0.34),
          bilerp(0.8, 0.99),
        ];
        drawPoly(
          archPts,
          this.shade(isPaleArch ? 0xd6bfa2 : 0x5c2e16, shadeMul),
          0.98,
          portalRim,
          Math.max(1.6, 2.8 * depthShade)
        );
        drawPoly(
          [bilerp(0.28, 0.98), bilerp(0.28, 0.36), bilerp(0.37, 0.25), bilerp(0.63, 0.25), bilerp(0.72, 0.36), bilerp(0.72, 0.98)],
          this.shade(isPaleArch ? 0x3b2216 : 0x2b150a, shadeMul),
          0.95,
          0xfbbf24,
          Math.max(1.0, 1.6 * depthShade)
        );
        drawDoorLockOverlay(0.26, 0.74, 0.28, 0.92);
      }
    } else if (archetype === 'jungle_foliage') {
      // OG WALLDEF5#16 wallId=3: Dense 1988 Anime OVA Venusian Jungle Canopy Foliage!
      const deepGreen = this.shade(0x064e3b, shadeMul);
      const brightLeaf = this.shade(0x22c55e, shadeMul);
      const midLeaf = this.shade(0x16a34a, shadeMul);
      drawPoly([bilerp(0, 0), bilerp(1, 0), bilerp(1, 0.4), bilerp(0, 0.4)], deepGreen, 0.7);
      // Layered cel-shaded fern/leaf clusters
      const clusters: Array<[number, number, number, number]> = [
        [0.18, 0.25, 0.22, 0.22],
        [0.52, 0.2, 0.25, 0.24],
        [0.84, 0.28, 0.2, 0.22],
        [0.24, 0.56, 0.24, 0.24],
        [0.62, 0.52, 0.26, 0.24],
        [0.82, 0.65, 0.22, 0.22],
        [0.32, 0.84, 0.25, 0.2],
        [0.7, 0.86, 0.24, 0.18],
      ];
      for (let i = 0; i < clusters.length; i++) {
        const [cu, cv, ru, rv] = clusters[i];
        drawPoly(
          [
            bilerp(Math.max(0.02, cu - ru), cv),
            bilerp(cu, Math.max(0.02, cv - rv)),
            bilerp(Math.min(0.98, cu + ru), cv),
            bilerp(cu, Math.min(0.98, cv + rv)),
          ],
          i % 2 === 0 ? brightLeaf : midLeaf,
          0.85,
          0x052e16,
          Math.max(1.0, 1.6 * depthShade)
        );
      }
      // Vivid magenta-rose Venusian alien blossoms
      if (depthShade > 0.36) {
        for (const [fu, fv] of [[0.28, 0.34], [0.74, 0.44], [0.46, 0.74]]) {
          const fp = bilerp(fu, fv);
          g.circle(fp.x, fp.y, Math.max(2.0, 3.8 * depthShade)).fill({ color: 0xf472b6, alpha: 0.92 });
        }
      }
    } else if (archetype === 'jungle_palisade' || archetype === 'timber_door' || archetype === 'cage_gate') {
      // OG WALLDEF5#16: Timber/bamboo frontier stockade wall, cabin doors, & double barred cage gate!
      const woodDark = this.shade(0x3f2410, shadeMul);
      const woodLight = this.shade(0x92623a, shadeMul);
      const planks = isSide ? 4 : 6;
      for (let i = 1; i < planks; i++) {
        const u = i / planks;
        const pT = bilerp(u, 0.02);
        const pB = bilerp(u, 0.98);
        g.moveTo(pT.x, pT.y).lineTo(pB.x, pB.y).stroke({
          color: woodDark,
          width: Math.max(1.1, 2.0 * depthShade),
          alpha: 0.78,
        });
      }
      // Horizontal lashings / crossbeam
      for (const v of [0.16, 0.82]) {
        drawPoly([bilerp(0, v - 0.03), bilerp(1, v - 0.03), bilerp(1, v + 0.03), bilerp(0, v + 0.03)], woodLight, 0.72, woodDark, 1);
      }
      if (wallType === 2) {
        // Overgrown creeping emerald vines along palisade top
        drawPoly(
          [bilerp(0, 0), bilerp(1, 0), bilerp(0.85, 0.28), bilerp(0.55, 0.16), bilerp(0.25, 0.32), bilerp(0, 0.18)],
          this.shade(0x16a34a, shadeMul),
          0.9,
          0x052e16,
          1.1
        );
      }
      if (archetype === 'timber_door') {
        const portalRim = isSealedDoor ? 0xf43f5e : isLockedDoor ? 0xf59e0b : doorGlow;
        drawPoly(
          [bilerp(0.24, 0.99), bilerp(0.24, 0.2), bilerp(0.76, 0.2), bilerp(0.76, 0.99)],
          this.shade(0x452612, shadeMul),
          0.98,
          portalRim,
          Math.max(1.6, 2.8 * depthShade)
        );
        const handle = bilerp(0.66, 0.58);
        g.circle(handle.x, handle.y, Math.max(2.0, 3.6 * depthShade)).fill({ color: 0xfbbf24, alpha: 0.95 });
        drawDoorLockOverlay(0.24, 0.76, 0.22, 0.94);
      } else if (archetype === 'cage_gate') {
        // OG WALLDEF5#16 wallId=12: Double iron-barred wooden cage/prisoner gate!
        const portalRim = isSealedDoor ? 0xf43f5e : isLockedDoor ? 0xf59e0b : doorGlow;
        drawPoly(
          [bilerp(0.18, 0.99), bilerp(0.18, 0.18), bilerp(0.82, 0.18), bilerp(0.82, 0.99)],
          0x070c12,
          0.94,
          portalRim,
          Math.max(1.6, 2.8 * depthShade)
        );
        for (let i = 1; i <= 5; i++) {
          const u = 0.18 + (0.64 * i) / 6;
          const bt = bilerp(u, 0.18);
          const bb = bilerp(u, 0.98);
          g.moveTo(bt.x, bt.y).lineTo(bb.x, bb.y).stroke({
            color: 0xcbd5e1,
            width: Math.max(1.4, 2.5 * depthShade),
            alpha: 0.92,
          });
        }
        // Brass double-gate rings
        for (const u of [0.43, 0.57]) {
          const rp = bilerp(u, 0.56);
          g.circle(rp.x, rp.y, Math.max(2.2, 4.0 * depthShade)).stroke({ color: 0xfbbf24, width: Math.max(1.3, 2.2 * depthShade) });
        }
        drawDoorLockOverlay(0.18, 0.82, 0.22, 0.94);
      }
    } else if (archetype === 'imperial_marble') {
      // OG WALLDEF6#19: Obsidian & gold fluted imperial citadel panels / cream marble pillars
      drawPoly(
        [bilerp(0.1, 0.16), bilerp(0.9, 0.16), bilerp(0.9, 0.82), bilerp(0.1, 0.82)],
        this.shade(wallType === 3 || wallType === 7 || wallType === 11 ? 0x857054 : 0x1c1830, shadeMul),
        0.72,
        this.shade(0xfacc15, shadeMul),
        Math.max(1.0, 1.8 * depthShade),
        0.65
      );
    } else if (archetype === 'imperial_gold_door') {
      // OG WALLDEF6#19 wallId=2,4,6,9: Burnished Gold & Titanium Imperial Citadel Portal!
      const portalRim = isSealedDoor ? 0xf43f5e : isLockedDoor ? 0xf59e0b : doorGlow;
      const outer = [
        bilerp(0.2, 0.99),
        bilerp(0.2, 0.26),
        bilerp(0.32, 0.16),
        bilerp(0.68, 0.16),
        bilerp(0.8, 0.26),
        bilerp(0.8, 0.99),
      ];
      drawPoly(outer, this.shade(0x92400e, shadeMul), 0.98, portalRim, Math.max(1.6, 3.0 * depthShade));
      const inner = [
        bilerp(0.27, 0.98),
        bilerp(0.27, 0.3),
        bilerp(0.36, 0.22),
        bilerp(0.64, 0.22),
        bilerp(0.73, 0.3),
        bilerp(0.73, 0.98),
      ];
      drawPoly(inner, this.shade(0xd97706, shadeMul), 0.95, 0xfde047, Math.max(1.2, 2.0 * depthShade));
      const sT = bilerp(0.5, 0.22);
      const sB = bilerp(0.5, 0.98);
      g.moveTo(sT.x, sT.y).lineTo(sB.x, sB.y).stroke({ color: 0x1c1917, width: Math.max(1.4, 2.2 * depthShade) });
      drawDoorLockOverlay(0.24, 0.76, 0.24, 0.92);
      drawKeypad(0.86, 0.52);
    } else if (archetype === 'citadel_balcony') {
      // OG WALLDEF6#19 wallId=10,15: Open Imperial Overlook Balcony with ornate golden railings!
      drawPoly(
        [bilerp(0.12, 0.14), bilerp(0.88, 0.14), bilerp(0.88, 0.98), bilerp(0.12, 0.98)],
        0x0b071c,
        0.96,
        0xfacc15,
        Math.max(1.4, 2.4 * depthShade)
      );
      // Golden balustrade handrail & vertical balusters along lower half
      const r0 = bilerp(0.12, 0.62);
      const r1 = bilerp(0.88, 0.62);
      g.moveTo(r0.x, r0.y).lineTo(r1.x, r1.y).stroke({
        color: 0xfde047,
        width: Math.max(1.8, 3.2 * depthShade),
        alpha: 0.95,
      });
      for (let i = 1; i <= 5; i++) {
        const u = 0.12 + (0.76 * i) / 6;
        const bt = bilerp(u, 0.62);
        const bb = bilerp(u, 0.98);
        g.moveTo(bt.x, bt.y).lineTo(bb.x, bb.y).stroke({
          color: 0xd97706,
          width: Math.max(1.2, 2.2 * depthShade),
          alpha: 0.9,
        });
      }
    } else if (archetype === 'reactor_lattice') {
      // OG WALLDEF6#19 wallId=12: Heavy Cross-Braced Metallic Reactor Containment Lattice!
      drawPoly(
        [bilerp(0.1, 0.15), bilerp(0.9, 0.15), bilerp(0.9, 0.85), bilerp(0.1, 0.85)],
        0x0d0b1a,
        0.95,
        0x94a3b8,
        Math.max(1.3, 2.2 * depthShade)
      );
      for (const [u0, v0, u1, v1] of [
        [0.1, 0.15, 0.9, 0.85],
        [0.9, 0.15, 0.1, 0.85],
        [0.5, 0.15, 0.5, 0.85],
        [0.1, 0.5, 0.9, 0.5],
      ]) {
        const a = bilerp(u0, v0);
        const b = bilerp(u1, v1);
        g.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({
          color: 0xcbd5e1,
          width: Math.max(1.3, 2.4 * depthShade),
          alpha: 0.84,
        });
      }
    } else if (archetype === 'hazard_column') {
      // OG WALLDEF6#19 wallId=13: Bold Diagonal Yellow-and-Black Reactor Hazard Column!
      drawPoly(
        [bilerp(0.12, 0.15), bilerp(0.88, 0.15), bilerp(0.88, 0.85), bilerp(0.12, 0.85)],
        0x111827,
        0.96,
        0xfacc15,
        Math.max(1.3, 2.2 * depthShade)
      );
      for (let i = 0; i < 4; i++) {
        const v0 = 0.2 + i * 0.16;
        const v1 = Math.min(0.84, v0 + 0.08);
        drawPoly(
          [bilerp(0.15, v0), bilerp(0.85, Math.max(0.16, v0 - 0.07)), bilerp(0.85, Math.max(0.22, v1 - 0.07)), bilerp(0.15, v1)],
          this.shade(0xfacc15, shadeMul),
          0.92
        );
      }
    } else if (archetype === 'reactor_conduit') {
      // OG WALLDEF6#19 wallId=14: Pulsing Yellow-Amber Reactor Plasma Power Conduits!
      const pulse = 0.65 + 0.35 * Math.sin(this.time * 5.2);
      drawPoly(
        [bilerp(0.12, 0.15), bilerp(0.88, 0.15), bilerp(0.88, 0.88), bilerp(0.12, 0.88)],
        0x090714,
        0.96,
        0xf59e0b,
        Math.max(1.3, 2.2 * depthShade)
      );
      for (const u of [0.28, 0.5, 0.72]) {
        const t = bilerp(u, 0.17);
        const b = bilerp(u, 0.86);
        g.moveTo(t.x, t.y).lineTo(b.x, b.y).stroke({
          color: 0xf59e0b,
          width: Math.max(3.5, 7.0 * depthShade),
          alpha: 0.4 * pulse,
        });
        g.moveTo(t.x, t.y).lineTo(b.x, b.y).stroke({
          color: 0xfef08a,
          width: Math.max(1.8, 3.6 * depthShade),
          alpha: 0.95 * pulse,
        });
      }
    }

    // 3. Non-GEO2#32 Corridor Architectural Landmarks (Lifts, etc. on Acts 3/5/6)
    if (landmark !== 'none' && depthShade > 0.32) {
      if (landmark === 'lift') {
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
    const eclKey = state.sector.eclKey;
    const wallset = this.resolveWallsetStyle(eclKey, state.activeWallDefId);
    const curCell = this.getMapCell(state, state.x, state.y);
    const skyTheme = state.sector.skyTheme ?? 'indoor';
    // Authentic OG per-cell altBackdrop indoor/outdoor switching on mixed maps (GEO1#16, GEO4#65, GEO4#66, GEO5#81, ECL5_B83)!
    const isOutdoor =
      skyTheme !== 'indoor' &&
      wallset !== 'venus_biotech' &&
      Boolean(state.sector.isOutdoor) &&
      !(curCell && curCell.altBackdrop === true);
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

    // 1. Sky / Coffered Ceiling + Checkered/Tiled Floor Backdrop (authentic to all 6 OG BACK*.DAX sheets!)
    if (isOutdoor) {
      this.drawOutdoorBackdrop(g, W, H, horizonY, state.facing, turnPan, skyTheme);
    } else {
      const indoorTheme: {
        ceilBase: number;
        ceilGrad: number;
        floorBase: number;
        tileA: number;
        tileB: number;
        cofferFill: number;
        cofferRim: number;
      } =
        wallset === 'derelict_hull'
          ? {
              ceilBase: 0x280d14,
              ceilGrad: 0x3f121b,
              floorBase: 0x160e14,
              tileA: 0x47151f,
              tileB: 0x1f2433,
              cofferFill: 0x7c1d24,
              cofferRim: 0xd97706,
            }
          : wallset === 'pirate_vessel'
          ? {
              ceilBase: 0x1e0e2e,
              ceilGrad: 0x3b1854,
              floorBase: 0x141622,
              tileA: 0x272a3d,
              tileB: 0x1a1c2b,
              cofferFill: 0x581c87,
              cofferRim: 0xd946ef,
            }
          : wallset === 'military_base'
          ? {
              ceilBase: 0x222634,
              ceilGrad: 0x33394d,
              floorBase: 0x141821,
              tileA: 0x252c3b,
              tileB: 0x181d28,
              cofferFill: 0x94a3b8,
              cofferRim: 0xef4444,
            }
          : wallset === 'venus_biotech'
          ? {
              ceilBase: 0x11241e,
              ceilGrad: 0x1c3a31,
              floorBase: 0x091813,
              tileA: 0x153429,
              tileB: 0x0d211b,
              cofferFill: 0x334e46,
              cofferRim: 0x34d399,
            }
          : wallset === 'mercury_citadel'
          ? {
              ceilBase: 0x261a0c,
              ceilGrad: 0x422a11,
              floorBase: 0x17131d,
              tileA: 0x46321d,
              tileB: 0x1d1829,
              cofferFill: 0x854d0e,
              cofferRim: 0xfde047,
            }
          : wallset === 'mars_desert'
          ? {
              ceilBase: 0x2e150b,
              ceilGrad: 0x472112,
              floorBase: 0x33160a,
              tileA: 0x522513,
              tileB: 0x3d1a0c,
              cofferFill: 0x6b2f17,
              cofferRim: 0xd97706,
            }
          : wallset === 'venus_jungle'
          ? {
              ceilBase: 0x22170d,
              ceilGrad: 0x362415,
              floorBase: 0x1b140d,
              tileA: 0x3b2919,
              tileB: 0x291c11,
              cofferFill: 0x4d3520,
              cofferRim: 0x4ade80,
            }
          : {
              ceilBase: 0x0c1426,
              ceilGrad: 0x162440,
              floorBase: 0x131a29,
              tileA: 0x1e2b42,
              tileB: 0x151e30,
              cofferFill: 0x263959,
              cofferRim: 0x38bdf8,
            };

      g.rect(0, 0, W, horizonY).fill(indoorTheme.ceilBase);
      g.rect(0, horizonY * 0.52, W, horizonY * 0.48).fill({ color: indoorTheme.ceilGrad, alpha: 0.65 });
      g.rect(0, horizonY, W, H - horizonY).fill(indoorTheme.floorBase);

      // Perspective checkered deck plating & coffered overhead light panels for unmistakable room depth!
      for (let z = 3; z >= 0; z--) {
        const z0 = z === 0 ? 0.05 : z;
        const z1 = z + 1;
        const depthFade = Math.max(0.28, 1.0 - z * 0.2);
        for (let col = -3; col <= 3; col++) {
          const f0 = project(col - 0.5, wallBotY, z0);
          const f1 = project(col + 0.5, wallBotY, z0);
          const f2 = project(col + 0.5, wallBotY, z1);
          const f3 = project(col - 0.5, wallBotY, z1);
          const checker = (((state.x + state.y + col + z) & 1) + 2) % 2;
          const tileCol =
            checker === 0
              ? this.shade(indoorTheme.tileA, depthFade)
              : this.shade(indoorTheme.tileB, depthFade);
          g.poly([f0.x, f0.y, f1.x, f1.y, f2.x, f2.y, f3.x, f3.y])
            .fill({ color: tileCol, alpha: 0.92 })
            .stroke({ color: 0x070a12, width: 1.2, alpha: 0.72 });

          const c0 = project(col - 0.36, wallTopY, z0 + 0.14);
          const c1 = project(col + 0.36, wallTopY, z0 + 0.14);
          const c2 = project(col + 0.36, wallTopY, z1 - 0.14);
          const c3 = project(col - 0.36, wallTopY, z1 - 0.14);
          g.poly([c0.x, c0.y, c1.x, c1.y, c2.x, c2.y, c3.x, c3.y])
            .fill({ color: this.shade(indoorTheme.cofferFill, depthFade), alpha: wallset === 'military_base' ? 0.45 : 0.72 })
            .stroke({ color: this.shade(indoorTheme.cofferRim, depthFade), width: 1.2, alpha: 0.62 });
        }
      }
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
              landmark,
              wallset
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
                sideLandmark,
                wallset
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
                sideLandmark,
                wallset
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
