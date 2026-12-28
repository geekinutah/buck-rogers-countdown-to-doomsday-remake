import { Application, Assets, Container, Graphics, Sprite, Text, TextStyle, type Texture } from 'pixi.js';
import {
  getActiveDebuffBadges,
  getCombatantCallsignMap,
  type Combatant,
  type CombatState,
  type CombatTheme,
  type GrenadeKind,
  type GrenadeThrowResult,
  type TargetPreview,
} from '../engine/combatEngine';
import type { CpicManifestData, MonsterRecord } from '../engine/types';
import { hdAssetUrl } from '../engine/assetUrl';
import { getIconUrl } from '../ui/portraitCanvas';

export type WeaponAnimKind =
  | 'unarmed'
  | 'melee'
  | 'laser'
  | 'bolt'
  | 'rocket'
  | 'plasma'
  | 'heat'
  | 'sonic'
  | 'microwave'
  | 'grenade'
  | 'gas'
  | 'dazzle'
  | 'chaff'
  | 'mist'
  | 'stun';

export interface CombatRenderContext {
  selectedTargetUid: string | null;
  hoveredUnitUid?: string | null;
  hoverCell: { gx: number; gy: number } | null;
  reachableCells: Set<string>;
  targetPreviews: Map<string, TargetPreview>;
  unitAcByUid?: Map<string, number>;
  grenadeMode: GrenadeKind | null;
  actionTargetMode?: {
    kind: 'medic' | 'use' | 'intimidate';
    label: string;
    validUids: Set<string>;
  } | null;
  weaponLabel: string;
  weaponRange: number;
  isAutoQuick: boolean;
}

interface AttackVisual {
  kind: WeaponAnimKind;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  hit: boolean;
  startMs: number;
  durationMs: number;
  aimedX?: number;
  aimedY?: number;
  scattered?: boolean;
  interceptedByChaff?: boolean;
  blastRadius?: number;
}

interface UnitAnimState {
  uid: string;
  kind: 'walk' | 'melee_lunge' | 'ranged_recoil' | 'hit_shake';
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  startMs: number;
  durationMs: number;
  useActionFrame: boolean;
}

interface FloatingPopup {
  textObj: Text;
  gx: number;
  gy: number;
  startMs: number;
  durationMs: number;
}

interface ThemePalette {
  backdrop: number;
  backdropZeroG: number;
  floorA: number;
  floorB: number;
  floorStroke: number;
  wallTop: number;
  wallLeft: number;
  wallRight: number;
  wallRim: number;
  wallElev: number;
  coverTop: number;
  coverLeft: number;
  coverRight: number;
  coverTrim: number;
  coverElev: number;
  doorFloor: number;
  doorGlow: number;
}

const THEME_PALETTES: Record<CombatTheme, ThemePalette> = {
  indoor: {
    backdrop: 0x09101d,
    backdropZeroG: 0x040712,
    floorA: 0x18253a,
    floorB: 0x1d2c44,
    floorStroke: 0x475569,
    wallTop: 0x475569,
    wallLeft: 0x1e293b,
    wallRight: 0x334155,
    wallRim: 0x38bdf8,
    wallElev: 16,
    coverTop: 0xb45309,
    coverLeft: 0x78350f,
    coverRight: 0x92400e,
    coverTrim: 0xfbbf24,
    coverElev: 10,
    doorFloor: 0x16384d,
    doorGlow: 0x22d3ee,
  },
  chicagorg_night: {
    backdrop: 0x070a1c,
    backdropZeroG: 0x050714,
    floorA: 0x1b2234,
    floorB: 0x212a40,
    floorStroke: 0x4b5563,
    wallTop: 0x4b5563,
    wallLeft: 0x1f2735,
    wallRight: 0x333d4f,
    wallRim: 0xe879f9,
    wallElev: 16,
    coverTop: 0x64748b,
    coverLeft: 0x334155,
    coverRight: 0x475569,
    coverTrim: 0xf59e0b,
    coverElev: 10,
    doorFloor: 0x2a1c42,
    doorGlow: 0xe879f9,
  },
  mars_canyon: {
    backdrop: 0x1a0b0e,
    backdropZeroG: 0x14080a,
    floorA: 0x6b2f1a,
    floorB: 0x78361e,
    floorStroke: 0x9a4526,
    wallTop: 0xb4532a,
    wallLeft: 0x5c2210,
    wallRight: 0x7c2d12,
    wallRim: 0xf59e0b,
    wallElev: 17,
    coverTop: 0xc2410c,
    coverLeft: 0x6c240c,
    coverRight: 0x9a3412,
    coverTrim: 0xfdba74,
    coverElev: 10,
    doorFloor: 0x4d2614,
    doorGlow: 0xf97316,
  },
  venus_jungle: {
    backdrop: 0x041712,
    backdropZeroG: 0x03110d,
    floorA: 0x123b28,
    floorB: 0x164730,
    floorStroke: 0x226846,
    wallTop: 0x166534,
    wallLeft: 0x0b351e,
    wallRight: 0x14532d,
    wallRim: 0xa3e635,
    wallElev: 17,
    coverTop: 0x15803d,
    coverLeft: 0x0c4a26,
    coverRight: 0x166534,
    coverTrim: 0x84cc16,
    coverElev: 10,
    doorFloor: 0x11452e,
    doorGlow: 0x4ade80,
  },
};

const BASE_TILE_W = 76;
const BASE_TILE_H = 38;
const MIN_ZOOM = 0.6;
const MAX_ZOOM = 2.0;

const SHORT_DEBUFF_CODE: Record<string, string> = {
  blind: 'BLD',
  stun: 'STN',
  dizzy: 'DIZ',
  scared: 'SCR',
  poison: 'PSN',
  slip: '0G',
};

// Mode 3: Scrolling Isometric 2D Turn-Based Ground & Zero-G Combat Renderer (PixiJS v8)
// - Supports multi-room GEO-projected 28x20 arenas, 30x20 Mars/Venus wilderness arenas, & legacy 16x12 arenas
// - Smooth camera tracking (camX/camY -> targetCamX/targetCamY) + drag pan + wheel/button zoom (0.6x..2.0x) + [C] snap
// - Exact algebraic inverse screenToIso(px, py) at any camera offset & zoom
// - Pooled sprites & pooled compact base callsign/HP plates + floating hover/selected unit inspector card
export class IsometricCombatRenderer {
  private container = new Container();
  private tileGfx = new Graphics();
  private unitBaseGfx = new Graphics();
  private spriteLayer = new Container();
  private overlayGfx = new Graphics();
  private fxGfx = new Graphics();
  private labelLayer = new Container();
  private popupLayer = new Container();
  private bannerGfx = new Graphics();
  private bannerText: Text;
  private focusBadgeText: Text;
  private inspectorTitleText: Text;
  private inspectorBodyText: Text;
  private cameraHintText: Text;

  private attacks: AttackVisual[] = [];
  private unitAnims = new Map<string, UnitAnimState>();
  private popups: FloatingPopup[] = [];
  private iconTextures = new Map<string, Texture>();
  private loadingIcons = new Set<string>();
  private cpicManifest: CpicManifestData | null = null;
  private spritePool = new Map<string, Sprite>();
  private unitLabelPool = new Map<string, Text>();
  private debuffLabelPool = new Map<string, Text>();

  // Camera state in grid-space coordinates (exact zoom-invariant focus)
  private camX = 8;
  private camY = 6;
  private targetCamX = 8;
  private targetCamY = 6;
  private zoom = 1.0;
  private manualPanLocked = false;
  private cameraInitialized = false;
  private lastTrackedTurnKey = '';
  private lastTrackedUnitPos = '';
  private turnFocusAnim: { uid: string; side: number; startMs: number; durationMs: number } | null = null;

  // Live projection metrics updated each frame (used by isoToScreen & screenToIso)
  private tileW = BASE_TILE_W;
  private tileH = BASE_TILE_H;
  private viewCenterX = 480;
  private viewCenterY = 300;
  private lastGridW = 16;
  private lastGridH = 12;

  constructor(private app: Application) {
    this.container.addChild(this.tileGfx);
    this.container.addChild(this.unitBaseGfx);
    this.container.addChild(this.spriteLayer);
    this.container.addChild(this.overlayGfx);
    this.container.addChild(this.fxGfx);
    this.container.addChild(this.labelLayer);
    this.container.addChild(this.popupLayer);
    this.container.addChild(this.bannerGfx);

    this.bannerText = new Text({
      text: '',
      style: new TextStyle({
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
        fontSize: 12,
        fontWeight: 'bold',
        fill: '#fde047',
        letterSpacing: 0.8,
        dropShadow: { color: '#000000', alpha: 0.95, distance: 1, blur: 2 },
      }),
    });
    this.bannerText.anchor.set(0.5, 0);
    this.container.addChild(this.bannerText);

    this.focusBadgeText = new Text({
      text: '',
      style: new TextStyle({
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
        fontSize: 11,
        fontWeight: 'bold',
        fill: '#fef08a',
        dropShadow: { color: '#000000', alpha: 1, distance: 1, blur: 2 },
      }),
    });
    this.focusBadgeText.anchor.set(0.5, 1);
    this.focusBadgeText.visible = false;
    this.container.addChild(this.focusBadgeText);

    this.inspectorTitleText = new Text({
      text: '',
      style: new TextStyle({
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
        fontSize: 11,
        fontWeight: 'bold',
        fill: '#fde047',
      }),
    });
    this.inspectorTitleText.visible = false;
    this.container.addChild(this.inspectorTitleText);

    this.inspectorBodyText = new Text({
      text: '',
      style: new TextStyle({
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
        fontSize: 10,
        fill: '#e2e8f0',
        lineHeight: 14,
      }),
    });
    this.inspectorBodyText.visible = false;
    this.container.addChild(this.inspectorBodyText);

    this.cameraHintText = new Text({
      text: '',
      style: new TextStyle({
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
        fontSize: 10,
        fontWeight: 'bold',
        fill: '#94a3b8',
        dropShadow: { color: '#000000', alpha: 0.95, distance: 1, blur: 2 },
      }),
    });
    this.cameraHintText.anchor.set(0, 1);
    this.container.addChild(this.cameraHintText);
  }

  public getView(): Container {
    return this.container;
  }

  public getZoom(): number {
    return this.zoom;
  }

  public setZoom(value: number): void {
    this.zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round(value * 100) / 100));
  }

  public fitArenaToView(state: CombatState): void {
    const W = Math.max(320, this.app.screen.width - 48);
    const H = Math.max(240, this.app.screen.height - 96);
    const living = state.combatants.filter(
      (c) => !c.hasFled && c.character.status !== 'Dead' && c.character.status !== 'Comatose'
    );
    let minX = 0;
    let maxX = state.width - 1;
    let minY = 0;
    let maxY = state.height - 1;
    if (living.length > 0) {
      minX = Math.max(0, Math.min(...living.map((u) => u.x)) - 2);
      maxX = Math.min(state.width - 1, Math.max(...living.map((u) => u.x)) + 2);
      minY = Math.max(0, Math.min(...living.map((u) => u.y)) - 2);
      maxY = Math.min(state.height - 1, Math.max(...living.map((u) => u.y)) + 2);
    }
    const spanIsoX = Math.max(4, maxX - minX + (maxY - minY) + 2);
    const spanIsoY = Math.max(4, maxX - minX + (maxY - minY) + 2);
    const zW = W / (spanIsoX * (BASE_TILE_W * 0.5));
    const zH = H / (spanIsoY * (BASE_TILE_H * 0.5));
    this.setZoom(Math.min(1.25, Math.min(zW, zH)));
    this.camX = (minX + maxX) * 0.5;
    this.camY = (minY + maxY) * 0.5;
    this.targetCamX = this.camX;
    this.targetCamY = this.camY;
    this.manualPanLocked = true;
  }

  public resetCameraForEncounter(state: CombatState): void {
    this.attacks = [];
    this.unitAnims.clear();
    for (const pop of this.popups) {
      this.popupLayer.removeChild(pop.textObj);
      pop.textObj.destroy();
    }
    this.popups = [];
    for (const sp of this.spritePool.values()) sp.visible = false;
    for (const lbl of this.unitLabelPool.values()) lbl.visible = false;
    for (const dlbl of this.debuffLabelPool.values()) dlbl.visible = false;
    this.focusBadgeText.visible = false;
    this.inspectorTitleText.visible = false;
    this.inspectorBodyText.visible = false;

    this.lastGridW = state.width;
    this.lastGridH = state.height;
    this.zoom = 1.0;
    this.manualPanLocked = false;
    this.cameraInitialized = true;
    this.lastTrackedTurnKey = '';
    this.lastTrackedUnitPos = '';
    this.turnFocusAnim = null;

    const active = state.combatants[state.turnIndex];
    if (active) {
      this.camX = active.x;
      this.camY = active.y;
      this.targetCamX = active.x;
      this.targetCamY = active.y;
    } else {
      this.camX = (state.width - 1) * 0.5;
      this.camY = (state.height - 1) * 0.5;
      this.targetCamX = this.camX;
      this.targetCamY = this.camY;
    }
  }

  public centerOnUnit(gx: number, gy: number, snap = false): void {
    this.manualPanLocked = false;
    this.targetCamX = Math.max(0, Math.min(this.lastGridW - 1, gx));
    this.targetCamY = Math.max(0, Math.min(this.lastGridH - 1, gy));
    if (snap) {
      this.camX = this.targetCamX;
      this.camY = this.targetCamY;
    }
  }

  public panByScreenDelta(deltaPxX: number, deltaPxY: number): void {
    const halfW = this.tileW * 0.5;
    const halfH = this.tileH * 0.5;
    if (halfW <= 0 || halfH <= 0) return;
    // Map follows cursor drag -> camera shifts opposite screen delta
    const dgx = (-deltaPxX / halfW + -deltaPxY / halfH) * 0.5;
    const dgy = (-deltaPxY / halfH - -deltaPxX / halfW) * 0.5;
    this.camX = Math.max(0, Math.min(this.lastGridW - 1, this.camX + dgx));
    this.camY = Math.max(0, Math.min(this.lastGridH - 1, this.camY + dgy));
    this.targetCamX = this.camX;
    this.targetCamY = this.camY;
    this.manualPanLocked = true;
  }

  public adjustZoom(delta: number): void {
    this.zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round((this.zoom + delta) * 100) / 100));
  }

  public setCpicManifest(manifest: CpicManifestData | null): void {
    this.cpicManifest = manifest;
  }

  private getCpicTexture(cpicKey: string, frame: 'ready' | 'action'): Texture | null {
    const entry = this.cpicManifest?.entries?.[cpicKey];
    if (!entry) return null;
    const key = `cpic_${cpicKey}_${frame}`;
    const cached = this.iconTextures.get(key);
    if (cached) return cached;
    if (!this.loadingIcons.has(key)) {
      this.loadingIcons.add(key);
      const url = hdAssetUrl(frame === 'action' ? entry.action : entry.ready);
      Assets.load<Texture>(url)
        .then((tex) => {
          tex.source.scaleMode = 'nearest';
          this.iconTextures.set(key, tex);
        })
        .catch(() => {});
    }
    return null;
  }

  private getIconTexture(iconId: number, frame: 'ready' | 'action'): Texture | null {
    const id = Math.max(0, Math.min(35, Math.floor(iconId || 0)));
    const key = `${id}_${frame}`;
    const cached = this.iconTextures.get(key);
    if (cached) return cached;
    if (!this.loadingIcons.has(key)) {
      this.loadingIcons.add(key);
      const url = getIconUrl(id, frame);
      Assets.load<Texture>(url)
        .then((tex) => {
          tex.source.scaleMode = 'nearest';
          this.iconTextures.set(key, tex);
        })
        .catch(() => {});
    }
    return null;
  }

  public isoToScreen(gx: number, gy: number): { x: number; y: number } {
    const dx = gx - this.camX;
    const dy = gy - this.camY;
    return {
      x: this.viewCenterX + (dx - dy) * (this.tileW * 0.5),
      y: this.viewCenterY + (dx + dy) * (this.tileH * 0.5),
    };
  }

  // Exact algebraic inverse of isoToScreen accounting for live camera offset & zoom
  public screenToIso(sx: number, sy: number): { gx: number; gy: number } {
    const relX = sx - this.viewCenterX;
    const relY = sy - this.viewCenterY;
    const halfW = this.tileW * 0.5;
    const halfH = this.tileH * 0.5;
    const dx = (relX / halfW + relY / halfH) * 0.5;
    const dy = (relY / halfH - relX / halfW) * 0.5;
    return {
      gx: Math.round(this.camX + dx),
      gy: Math.round(this.camY + dy),
    };
  }

  public triggerWalkHop(uid: string, fromX: number, fromY: number, toX: number, toY: number): void {
    this.unitAnims.set(uid, {
      uid,
      kind: 'walk',
      fromX,
      fromY,
      toX,
      toY,
      startMs: performance.now(),
      durationMs: 180,
      useActionFrame: false,
    });
    this.centerOnUnit(toX, toY, false);
  }

  public triggerWeaponAttack(
    attackerUid: string,
    defenderUid: string | null,
    fromX: number,
    fromY: number,
    toX: number,
    toY: number,
    kind: WeaponAnimKind,
    hit: boolean,
    damage: number
  ): void {
    const now = performance.now();
    const isCloseQuarters = kind === 'melee' || kind === 'unarmed';
    this.unitAnims.set(attackerUid, {
      uid: attackerUid,
      kind: isCloseQuarters ? 'melee_lunge' : 'ranged_recoil',
      fromX,
      fromY,
      toX,
      toY,
      startMs: now,
      durationMs: isCloseQuarters ? 260 : 260,
      useActionFrame: true,
    });

    // Smoothly frame the midpoint between attacker and target if far apart
    const midX = (fromX + toX) * 0.5;
    const midY = (fromY + toY) * 0.5;
    if (Math.hypot(toX - fromX, toY - fromY) > 6) {
      this.centerOnUnit(midX, midY, false);
    }

    this.attacks.push({
      kind,
      x0: fromX,
      y0: fromY,
      x1: toX,
      y1: toY,
      hit,
      startMs: now,
      durationMs:
        kind === 'unarmed'
          ? 260
          : kind === 'melee'
            ? 280
            : kind === 'rocket'
              ? 360
              : kind === 'plasma'
                ? 340
                : kind === 'gas'
                  ? 460
                  : kind === 'dazzle'
                    ? 380
                    : 260,
    });

    if (defenderUid && hit) {
      this.unitAnims.set(defenderUid, {
        uid: defenderUid,
        kind: 'hit_shake',
        fromX: toX,
        fromY: toY,
        toX,
        toY,
        startMs: now + 90,
        durationMs: 220,
        useActionFrame: false,
      });
    }

    const textObj = new Text({
      text: hit ? `-${damage}` : 'MISS',
      style: new TextStyle({
        fontFamily: 'ui-monospace, monospace',
        fontSize: 13,
        fontWeight: 'bold',
        fill: hit ? '#fde047' : '#94a3b8',
        dropShadow: { color: '#000000', alpha: 1, distance: 2, blur: 1 },
      }),
    });
    textObj.anchor.set(0.5, 1);
    textObj.visible = false;
    this.popupLayer.addChild(textObj);

    this.popups.push({
      textObj,
      gx: toX,
      gy: toY,
      startMs: now + 80,
      durationMs: 850,
    });
  }

  public spawnBeam(
    fromX: number,
    fromY: number,
    toX: number,
    toY: number,
    _color = 0x38bdf8,
    kind: WeaponAnimKind = 'grenade'
  ): void {
    this.attacks.push({
      kind,
      x0: fromX,
      y0: fromY,
      x1: toX,
      y1: toY,
      hit: true,
      startMs: performance.now(),
      durationMs: kind === 'gas' ? 760 : kind === 'dazzle' ? 860 : 720,
      blastRadius: 1,
    });
    this.centerOnUnit(toX, toY, false);
  }

  public triggerGrenadeThrow(
    fromX: number,
    fromY: number,
    result: GrenadeThrowResult,
    kind: GrenadeKind
  ): void {
    const now = performance.now();
    const animKind: WeaponAnimKind = kind === 'frag' ? 'grenade' : kind;
    const durationMs = kind === 'dazzle' ? 920 : kind === 'stun' || kind === 'gas' ? 820 : 780;
    this.attacks.push({
      kind: animKind,
      x0: fromX,
      y0: fromY,
      x1: result.landX,
      y1: result.landY,
      aimedX: result.aimedX,
      aimedY: result.aimedY,
      scattered: result.scattered,
      interceptedByChaff: result.interceptedByChaff,
      blastRadius: 1,
      hit: true,
      startMs: now,
      durationMs,
    });
    this.centerOnUnit(result.landX, result.landY, false);

    const addPopup = (
      text: string,
      gx: number,
      gy: number,
      fill: string,
      delayMs: number,
      lifeMs = 1350,
      fontSize = 12
    ) => {
      const textObj = new Text({
        text,
        style: new TextStyle({
          fontFamily: 'ui-monospace, monospace',
          fontSize,
          fontWeight: 'bold',
          fill,
          dropShadow: { color: '#000000', alpha: 1, distance: 2, blur: 2 },
        }),
      });
      textObj.anchor.set(0.5, 1);
      textObj.visible = false;
      this.popupLayer.addChild(textObj);
      this.popups.push({
        textObj,
        gx,
        gy,
        startMs: now + delayMs,
        durationMs: lifeMs,
      });
    };

    const impactDelayMs = Math.round(durationMs * 0.34);
    if (result.interceptedByChaff) {
      addPopup('CHAFF DEFLECT!', result.landX, result.landY, '#38bdf8', impactDelayMs - 60, 1450, 12);
    } else if (result.scattered) {
      addPopup(
        `SCATTERED → (${result.landX},${result.landY})`,
        result.landX,
        result.landY,
        '#fbbf24',
        impactDelayMs - 60,
        1450,
        11
      );
    }

    result.affectedUnits.forEach((au, idx) => {
      if (au.affected) {
        this.unitAnims.set(au.uid, {
          uid: au.uid,
          kind: 'hit_shake',
          fromX: au.x,
          fromY: au.y,
          toX: au.x,
          toY: au.y,
          startMs: now + impactDelayMs,
          durationMs: 280,
          useActionFrame: false,
        });
      }
      addPopup(au.label, au.x, au.y, au.color, impactDelayMs + 50 + idx * 45, 1450, au.affected ? 13 : 11);
    });
  }

  public render(state: CombatState, ctx: CombatRenderContext, dtMs = 16.67): void {
    const now = performance.now();
    const W = this.app.screen.width;
    const H = this.app.screen.height;
    const topPad = 48;
    const botPad = 24;

    this.lastGridW = state.width;
    this.lastGridH = state.height;
    this.tileW = BASE_TILE_W * this.zoom;
    this.tileH = BASE_TILE_H * this.zoom;
    this.viewCenterX = W * 0.5;
    this.viewCenterY = topPad + (H - topPad - botPad) * 0.5;

    const active: Combatant | undefined = state.combatants[state.turnIndex];
    if (!this.cameraInitialized) {
      this.resetCameraForEncounter(state);
    }

    // Auto-follow active combatant whenever turn changes or active unit moves
    if (active) {
      const turnKey = `${state.round}:${state.turnIndex}:${active.character.uid}`;
      const posKey = `${active.x},${active.y}`;
      const turnChanged = turnKey !== this.lastTrackedTurnKey;
      if (turnChanged || posKey !== this.lastTrackedUnitPos) {
        if (turnChanged) {
          this.turnFocusAnim = {
            uid: active.character.uid,
            side: active.character.side,
            startMs: now,
            durationMs: 420,
          };
        }
        this.lastTrackedTurnKey = turnKey;
        this.lastTrackedUnitPos = posKey;
        this.manualPanLocked = false;
        this.targetCamX = active.x;
        this.targetCamY = active.y;
      }
    }

    // Smooth exponential camera lerp toward target
    if (!this.manualPanLocked) {
      const clampedDt = Math.max(1, Math.min(64, dtMs));
      const alpha = 1 - Math.exp(-clampedDt * 0.009);
      this.camX += (this.targetCamX - this.camX) * alpha;
      this.camY += (this.targetCamY - this.camY) * alpha;
      if (Math.abs(this.targetCamX - this.camX) < 0.004) this.camX = this.targetCamX;
      if (Math.abs(this.targetCamY - this.camY) < 0.004) this.camY = this.targetCamY;
    }

    const theme: CombatTheme = state.theme ?? 'indoor';
    const pal = THEME_PALETTES[theme] ?? THEME_PALETTES.indoor;

    const tg = this.tileGfx;
    const ug = this.unitBaseGfx;
    const og = this.overlayGfx;
    const fg = this.fxGfx;
    const bg = this.bannerGfx;
    tg.clear();
    ug.clear();
    og.clear();
    fg.clear();
    bg.clear();
    this.focusBadgeText.visible = false;
    this.inspectorTitleText.visible = false;
    this.inspectorBodyText.visible = false;

    // Backdrop
    tg.rect(0, 0, W, H).fill(state.isZeroG ? pal.backdropZeroG : pal.backdrop);

    const isPlayerTurn = Boolean(
      active && active.character.side === 0 && active.playerControlled !== false && state.outcome === 'ongoing'
    );
    const hw = this.tileW * 0.5;
    const hh = this.tileH * 0.5;
    const hover = ctx.hoverCell;
    const wallElev = pal.wallElev * this.zoom;
    const coverElev = pal.coverElev * this.zoom;
    const cullPadX = this.tileW + 32;
    const cullPadY = this.tileH + wallElev + 32;

    // 1. Render visible isometric floor tiles, glowing doors, extruded walls, cover, & highlights
    for (let y = 0; y < state.height; y++) {
      for (let x = 0; x < state.width; x++) {
        const p = this.isoToScreen(x, y);
        // Frustum cull off-screen tiles for silky 60fps on 28x20 and 30x20 arenas
        if (p.x < -cullPadX || p.x > W + cullPadX || p.y < -cullPadY || p.y > H + cullPadY) {
          continue;
        }

        const kind = state.terrain[y][x];
        const cellKey = `${x},${y}`;
        const isDoor = kind === 'door' || Boolean(state.doorCells?.has(cellKey));
        const isHover = Boolean(hover && hover.gx === x && hover.gy === y);
        const isReachable =
          isPlayerTurn && !ctx.grenadeMode && !ctx.actionTargetMode && ctx.reachableCells.has(cellKey);
        const inGrenadeBlast = Boolean(
          isPlayerTurn &&
            ctx.grenadeMode &&
            hover &&
            Math.abs(x - hover.gx) <= 1 &&
            Math.abs(y - hover.gy) <= 1 &&
            kind !== 'wall'
        );

        const checker = (x + y) & 1;
        let fill = state.isZeroG
          ? checker
            ? 0x111f36
            : 0x152540
          : checker
            ? pal.floorA
            : pal.floorB;
        let strokeCol = state.isZeroG ? 0x38bdf8 : pal.floorStroke;
        let strokeAlpha = 0.35;

        if (kind === 'wall') {
          fill = pal.wallRight;
        } else if (kind === 'cover') {
          fill = pal.coverLeft;
        } else if (isDoor) {
          fill = pal.doorFloor;
          strokeCol = pal.doorGlow;
          strokeAlpha = 0.85;
        }

        if (inGrenadeBlast) {
          if (ctx.grenadeMode === 'gas') {
            fill = 0x065f46;
            strokeCol = 0x4ade80;
          } else if (ctx.grenadeMode === 'dazzle') {
            fill = 0xa16207;
            strokeCol = 0xffffff;
          } else if (ctx.grenadeMode === 'stun') {
            fill = 0x3730a3;
            strokeCol = 0xa5b4fc;
          } else if (ctx.grenadeMode === 'mist') {
            fill = 0x0369a1;
            strokeCol = 0x7dd3fc;
          } else if (ctx.grenadeMode === 'chaff') {
            fill = 0x854d0e;
            strokeCol = 0xfde047;
          } else {
            fill = 0xb45309;
            strokeCol = 0xfef08a;
          }
          strokeAlpha = 0.92;
        } else if (isReachable) {
          fill = isHover ? 0x0284c7 : isDoor ? 0x0f4c5c : 0x123d52;
          strokeCol = isHover ? 0x7dd3fc : 0x34d399;
          strokeAlpha = isHover ? 0.95 : 0.55;
        } else if (isHover && kind !== 'wall') {
          fill = 0x1e3a8a;
          strokeCol = 0x93c5fd;
          strokeAlpha = 0.85;
        }

        tg.poly([p.x, p.y - hh, p.x + hw, p.y, p.x, p.y + hh, p.x - hw, p.y])
          .fill(fill)
          .stroke({ color: strokeCol, width: isHover || inGrenadeBlast ? 2 : 1, alpha: strokeAlpha });

        // Glowing doorway threshold bars & frame markers
        if (isDoor && kind !== 'wall') {
          const glowPulse = 0.55 + 0.3 * Math.sin(now * 0.005 + x + y);
          tg.poly([
            p.x,
            p.y - hh * 0.62,
            p.x + hw * 0.62,
            p.y,
            p.x,
            p.y + hh * 0.62,
            p.x - hw * 0.62,
            p.y,
          ]).stroke({ color: pal.doorGlow, width: 1.5, alpha: glowPulse });
        }

        // Tall 3D extruded wall bulkheads / canyon spires & tactical cover crates / boulders / alien flora
        if (kind === 'wall' || kind === 'cover') {
          const elev = kind === 'wall' ? wallElev : coverElev;
          const topCol = kind === 'wall' ? pal.wallTop : pal.coverTop;
          const leftCol = kind === 'wall' ? pal.wallLeft : pal.coverLeft;
          const rightCol = kind === 'wall' ? pal.wallRight : pal.coverRight;

          tg.poly([p.x - hw, p.y, p.x, p.y + hh, p.x, p.y + hh - elev, p.x - hw, p.y - elev])
            .fill(leftCol)
            .stroke({ color: 0x090d16, width: 1.4 });
          tg.poly([p.x, p.y + hh, p.x + hw, p.y, p.x + hw, p.y - elev, p.x, p.y + hh - elev])
            .fill(rightCol)
            .stroke({ color: 0x090d16, width: 1.4 });
          tg.poly([p.x, p.y - hh - elev, p.x + hw, p.y - elev, p.x, p.y + hh - elev, p.x - hw, p.y - elev])
            .fill(topCol)
            .stroke({ color: 0x090d16, width: 1.4 });

          // 1988 Anime OVA crisp rim highlight on top cap
          if (kind === 'wall') {
            tg.moveTo(p.x - hw + 2, p.y - elev)
              .lineTo(p.x, p.y - hh - elev + 1)
              .lineTo(p.x + hw - 2, p.y - elev)
              .stroke({ color: pal.wallRim, width: 1.3, alpha: 0.55 });
          } else {
            // Cover accent trim (supply crate bands / Martian boulder ridge / Venus flora cap)
            tg.poly([
              p.x,
              p.y - hh * 0.45 - elev,
              p.x + hw * 0.45,
              p.y - elev,
              p.x,
              p.y + hh * 0.45 - elev,
              p.x - hw * 0.45,
              p.y - elev,
            ])
              .fill({ color: pal.coverTrim, alpha: theme === 'venus_jungle' ? 0.55 : 0.35 })
              .stroke({ color: pal.coverTrim, width: 1, alpha: 0.7 });
          }
        }
      }
    }

    // Hover movement guide line from active hero to hovered reachable tile
    if (
      isPlayerTurn &&
      active &&
      hover &&
      !ctx.grenadeMode &&
      !ctx.actionTargetMode &&
      ctx.reachableCells.has(`${hover.gx},${hover.gy}`)
    ) {
      const p0 = this.isoToScreen(active.x, active.y);
      const p1 = this.isoToScreen(hover.gx, hover.gy);
      ug.moveTo(p0.x, p0.y).lineTo(p1.x, p1.y).stroke({ color: 0x34d399, width: 2.5, alpha: 0.75 });
      ug.circle(p1.x, p1.y, 4 * this.zoom).fill(0x34d399);
    }

    // Lingering tactical clouds (Chaff / Gas / Mist) — 1988 Anime OVA stylized vapors
    for (const cl of state.clouds) {
      const p = this.isoToScreen(cl.x, cl.y);
      const pulse = 0.85 + 0.15 * Math.sin(now * 0.005 + cl.x + cl.y);
      if (cl.kind === 'gas') {
        fg.ellipse(p.x, p.y, this.tileW * 1.2 * pulse, this.tileH * 1.2 * pulse)
          .fill({ color: 0x059669, alpha: 0.28 })
          .stroke({ color: 0x4ade80, width: 2.2, alpha: 0.8 });
        fg.ellipse(p.x - this.tileW * 0.35, p.y - this.tileH * 0.18, this.tileW * 0.55, this.tileH * 0.55)
          .fill({ color: 0x10b981, alpha: 0.24 });
        fg.ellipse(p.x + this.tileW * 0.32, p.y + this.tileH * 0.15, this.tileW * 0.5, this.tileH * 0.5)
          .fill({ color: 0x34d399, alpha: 0.22 });
      } else {
        const col = cl.kind === 'chaff' ? 0xfacc15 : 0x38bdf8;
        fg.ellipse(p.x, p.y, this.tileW * 1.15 * pulse, this.tileH * 1.15 * pulse)
          .fill({ color: col, alpha: 0.25 })
          .stroke({ color: col, width: 2, alpha: 0.65 });
      }
    }

    // 2. Render all combatants in depth order (using pooled Sprites & pooled Labels)
    for (const sp of this.spritePool.values()) sp.visible = false;
    for (const lbl of this.unitLabelPool.values()) lbl.visible = false;
    for (const dlbl of this.debuffLabelPool.values()) dlbl.visible = false;

    const getFootprint = (unit: Combatant): Array<[number, number]> => {
      if (unit.footprint && unit.footprint.length > 0) return unit.footprint;
      if (unit.iconDim === 2) {
        return [
          [0, 0],
          [1, 0],
        ];
      }
      if ((unit.iconDim ?? 1) >= 3) {
        return [
          [0, 0],
          [1, 0],
          [0, 1],
          [1, 1],
        ];
      }
      return [[0, 0]];
    };

    const sorted = [...state.combatants].sort((a, b) => {
      const fpa = getFootprint(a);
      const fpb = getFootprint(b);
      const ax = a.x + fpa.reduce((s, [fx]) => s + fx, 0) / fpa.length;
      const ay = a.y + fpa.reduce((s, [, fy]) => s + fy, 0) / fpa.length;
      const bx = b.x + fpb.reduce((s, [fx]) => s + fx, 0) / fpb.length;
      const by = b.y + fpb.reduce((s, [, fy]) => s + fy, 0) / fpb.length;
      return ax + ay - (bx + by);
    });
    const callsigns = getCombatantCallsignMap(state);
    const spriteScale = Math.max(1.05, this.tileW / 38);
    type InspectedUnitInfo = {
      unit: Combatant;
      screenX: number;
      screenY: number;
      spriteTop: number;
      preview?: TargetPreview;
      isHovered: boolean;
    };
    let hoveredFound: InspectedUnitInfo | null = null;
    let selectedFound: InspectedUnitInfo | null = null;
    let activeScreenPos: { x: number; y: number; side: number; bossMult: number } | null = null;

    for (const c of sorted) {
      const ch = c.character;
      const fp = getFootprint(c);
      const iconDim = c.iconDim ?? (fp.length >= 4 ? 3 : fp.length === 2 ? 2 : 1);
      const isBossMultiTile = iconDim >= 2 || fp.length > 1;
      const bossMult = iconDim >= 3 ? 1.55 : iconDim === 2 ? 1.3 : 1.0;
      const unitScale = spriteScale * bossMult;
      const avgFx = fp.reduce((s, [fx]) => s + fx, 0) / fp.length;
      const avgFy = fp.reduce((s, [, fy]) => s + fy, 0) / fp.length;

      let drawX = c.x;
      let drawY = c.y;
      let hopY = 0;
      let shakeX = 0;
      let isHitFlash = false;
      let useActionFrame = false;

      const uAnim = this.unitAnims.get(ch.uid);
      if (uAnim) {
        const elapsed = now - uAnim.startMs;
        if (elapsed >= uAnim.durationMs) {
          this.unitAnims.delete(ch.uid);
        } else if (elapsed >= 0) {
          const t = elapsed / uAnim.durationMs;
          useActionFrame = uAnim.useActionFrame;
          if (uAnim.kind === 'walk') {
            drawX = uAnim.fromX + (uAnim.toX - uAnim.fromX) * t;
            drawY = uAnim.fromY + (uAnim.toY - uAnim.fromY) * t;
            hopY = -Math.sin(t * Math.PI) * 10 * this.zoom;
          } else if (uAnim.kind === 'melee_lunge') {
            const lunge = Math.sin(t * Math.PI) * 0.45;
            drawX = uAnim.fromX + (uAnim.toX - uAnim.fromX) * lunge;
            drawY = uAnim.fromY + (uAnim.toY - uAnim.fromY) * lunge;
          } else if (uAnim.kind === 'ranged_recoil') {
            const kick = Math.sin(t * Math.PI) * 0.14;
            drawX = uAnim.fromX - Math.sign(uAnim.toX - uAnim.fromX) * kick;
            drawY = uAnim.fromY - Math.sign(uAnim.toY - uAnim.fromY) * kick;
          } else if (uAnim.kind === 'hit_shake') {
            shakeX = Math.sin(t * Math.PI * 5) * 4 * this.zoom;
            isHitFlash = t < 0.55;
          }
        }
      }

      const p = this.isoToScreen(drawX + avgFx, drawY + avgFy);
      // Skip units way outside viewport
      if (p.x < -140 || p.x > W + 140 || p.y < -140 || p.y > H + 140) {
        continue;
      }

      const isDown =
        ch.status === 'Dead' ||
        ch.status === 'Comatose' ||
        ch.status === 'Unconscious' ||
        ch.status === 'Dying';
      const isActive = active?.character.uid === ch.uid;
      const isSelected = ctx.selectedTargetUid === ch.uid;
      const isEnemy = ch.side === 1;
      const isAlliedNpc = ch.side === 0 && Boolean(ch.isCompanion || ch.isNpc);
      const preview = isEnemy && isPlayerTurn ? ctx.targetPreviews.get(ch.uid) : undefined;
      const isHoveredUnit = Boolean(
        (ctx.hoveredUnitUid && ctx.hoveredUnitUid === ch.uid) ||
          (hover && fp.some(([fx, fy]) => hover.gx === c.x + fx && hover.gy === c.y + fy))
      );

      // Bold crimson multi-tile boss footprint outlines under iconDim >= 2 units
      if (isBossMultiTile && !isDown) {
        const bossPulse = 0.72 + 0.28 * Math.sin(now * 0.007);
        const outlineCol = isSelected || isHoveredUnit ? 0xfef08a : 0xdc2626;
        for (const [fx, fy] of fp) {
          const tp = this.isoToScreen(drawX + fx, drawY + fy);
          ug.poly([tp.x, tp.y - hh, tp.x + hw, tp.y, tp.x, tp.y + hh, tp.x - hw, tp.y])
            .fill({ color: 0x991b1b, alpha: 0.34 * bossPulse })
            .stroke({ color: outlineCol, width: isSelected || isHoveredUnit ? 3.2 : 2.6, alpha: 0.95 });
          ug.poly([
            tp.x,
            tp.y - hh * 0.72,
            tp.x + hw * 0.72,
            tp.y,
            tp.x,
            tp.y + hh * 0.72,
            tp.x - hw * 0.72,
            tp.y,
          ]).stroke({ color: 0xfca5a5, width: 1.2, alpha: 0.55 * bossPulse });
        }
      }

      // Clear faction base tile outline so squad vs. hostiles stand out immediately
      if (!isDown && !isBossMultiTile && !isActive) {
        const baseFill = isEnemy ? 0x881337 : isAlliedNpc ? 0x064e3b : 0x0c4a6e;
        const baseRim = isEnemy
          ? isSelected || isHoveredUnit
            ? 0xfef08a
            : 0xf43f5e
          : isAlliedNpc
            ? c.playerControlled
              ? 0x34d399
              : 0x22d3ee
            : isHoveredUnit
              ? 0xfef08a
              : 0x38bdf8;
        ug.poly([
          p.x,
          p.y - hh * 0.88,
          p.x + hw * 0.88,
          p.y,
          p.x,
          p.y + hh * 0.88,
          p.x - hw * 0.88,
          p.y,
        ])
          .fill({ color: baseFill, alpha: isHoveredUnit || isSelected ? 0.36 : 0.18 })
          .stroke({ color: baseRim, width: isHoveredUnit || isSelected ? 2.6 : 1.5, alpha: 0.85 });
      }

      const isActionTarget = Boolean(
        isPlayerTurn && ctx.actionTargetMode && ctx.actionTargetMode.validUids.has(ch.uid)
      );

      if (isActive && !isDown) {
        activeScreenPos = { x: p.x, y: p.y, side: ch.side, bossMult };
        const pulse = 0.5 + 0.5 * Math.sin(now * 0.011);
        const primaryFill = ch.side === 0 ? 0x38bdf8 : 0xf43f5e;
        const primaryRim = ch.side === 0 ? 0xfde047 : 0xfb7185;
        const glowRim = ch.side === 0 ? 0x38bdf8 : 0xf97316;
        if (isBossMultiTile) {
          for (const [fx, fy] of fp) {
            const tp = this.isoToScreen(drawX + fx, drawY + fy);
            ug.poly([tp.x, tp.y - hh, tp.x + hw, tp.y, tp.x, tp.y + hh, tp.x - hw, tp.y])
              .fill({ color: primaryFill, alpha: 0.25 + 0.24 * pulse })
              .stroke({ color: primaryRim, width: 3.2 + 1.8 * pulse, alpha: 0.95 });
          }
        } else {
          ug.poly([p.x, p.y - hh, p.x + hw, p.y, p.x, p.y + hh, p.x - hw, p.y])
            .fill({ color: primaryFill, alpha: 0.25 + 0.24 * pulse })
            .stroke({ color: primaryRim, width: 3.2 + 1.8 * pulse, alpha: 0.98 });
          const outerPad = 3 + 4 * pulse;
          ug.poly([
            p.x,
            p.y - hh - outerPad * 0.5,
            p.x + hw + outerPad,
            p.y,
            p.x,
            p.y + hh + outerPad * 0.5,
            p.x - hw - outerPad,
            p.y,
          ]).stroke({ color: glowRim, width: 1.8, alpha: 0.35 + 0.55 * pulse });
        }

        // Bold pulsing tactical square frame around the active combatant throughout their turn
        const sqHalf = (Math.max(hw * 0.62, 24 * this.zoom) * bossMult) + pulse * 4.5 * this.zoom;
        const sqCx = p.x;
        const sqCy = p.y - 10 * this.zoom * bossMult;
        const brLen = Math.max(8, sqHalf * 0.38);
        const lx = sqCx - sqHalf;
        const rx = sqCx + sqHalf;
        const ty = sqCy - sqHalf;
        const by = sqCy + sqHalf;
        og.rect(lx, ty, sqHalf * 2, sqHalf * 2).stroke({
          color: glowRim,
          width: 1.5,
          alpha: 0.28 + 0.34 * pulse,
        });
        // Four bold L-corner lock brackets pulsing crisply
        og.moveTo(lx, ty + brLen).lineTo(lx, ty).lineTo(lx + brLen, ty)
          .moveTo(rx - brLen, ty).lineTo(rx, ty).lineTo(rx, ty + brLen)
          .moveTo(rx, by - brLen).lineTo(rx, by).lineTo(rx - brLen, by)
          .moveTo(lx + brLen, by).lineTo(lx, by).lineTo(lx, by - brLen)
          .stroke({ color: primaryRim, width: 2.6 + 1.4 * pulse, alpha: 0.8 + 0.2 * pulse });
      }

      // Highlight valid targets when in MEDIC / USE / INTIMIDATE click-to-target mode
      if (isActionTarget) {
        const tPulse = 0.55 + 0.45 * Math.sin(now * 0.012);
        const tCol = ctx.actionTargetMode?.kind === 'intimidate' ? 0xfb7185 : 0x22d3ee;
        const tRim = isHoveredUnit ? 0xfef08a : ctx.actionTargetMode?.kind === 'intimidate' ? 0xfacc15 : 0x34d399;
        for (const [fx, fy] of fp) {
          const tp = this.isoToScreen(drawX + fx, drawY + fy);
          ug.poly([tp.x, tp.y - hh, tp.x + hw, tp.y, tp.x, tp.y + hh, tp.x - hw, tp.y])
            .fill({ color: tCol, alpha: isHoveredUnit ? 0.46 : 0.24 + 0.16 * tPulse })
            .stroke({ color: tRim, width: isHoveredUnit ? 3.4 : 2.4, alpha: 0.95 });
        }
        og.circle(p.x, p.y - 6 * this.zoom, (16 + tPulse * 6) * this.zoom * bossMult).stroke({
          color: tRim,
          width: isHoveredUnit ? 2.6 : 1.8,
          alpha: 0.75 + 0.25 * tPulse,
        });
      }

      if (c.isGuarding && !isDown) {
        ug.ellipse(p.x, p.y, hw * 0.72 * bossMult, hh * 0.72 * bossMult).stroke({
          color: ch.side === 0 ? 0x38bdf8 : 0xf59e0b,
          width: 2,
          alpha: 0.85,
        });
      }

      if (isEnemy && !isDown && isPlayerTurn && !ctx.actionTargetMode && preview?.canAttack) {
        const pulse = 0.62 + 0.38 * Math.sin(now * 0.009);
        ug.ellipse(p.x, p.y, hw * 0.78 * bossMult, hh * 0.78 * bossMult).stroke({
          color: isSelected || isHoveredUnit ? 0xfef08a : 0xf43f5e,
          width: isSelected || isHoveredUnit ? 3 : 2,
          alpha: pulse,
        });
      } else if ((isSelected || isHoveredUnit) && !isDown) {
        ug.ellipse(p.x, p.y, hw * 0.82 * bossMult, hh * 0.82 * bossMult).stroke({
          color: isHoveredUnit ? 0xfef08a : 0xf43f5e,
          width: 2.5,
        });
      }

      if (isDown) {
        if (c.hasFled) continue;
        ug.ellipse(p.x, p.y + 2, 11 * bossMult * this.zoom, 5.5 * bossMult * this.zoom)
          .fill({ color: ch.side === 0 ? 0x1d4ed8 : 0x991b1b, alpha: isActionTarget ? 0.75 : 0.45 })
          .stroke({ color: isActionTarget ? 0x34d399 : 0x090d16, width: isActionTarget ? 2.2 : 1.5 });
        // If this downed ally is a valid Medic / Use target, show their callsign plate & allow hover inspection!
        if (isActionTarget) {
          const callsign = callsigns.get(ch.uid) ?? 'P?';
          const plateY = Math.round(p.y + Math.min(18, hh * 0.42));
          const plateW = 46;
          const plateH = 12;
          const plateX = Math.round(p.x - plateW * 0.5);
          og.roundRect(plateX, plateY, plateW, plateH, 3)
            .fill({ color: 0x022c22, alpha: 0.94 })
            .stroke({ color: isHoveredUnit ? 0xfef08a : 0x34d399, width: 1.5 });
          let lbl = this.unitLabelPool.get(ch.uid);
          if (!lbl) {
            lbl = new Text({
              text: `${callsign} ✚`,
              style: new TextStyle({
                fontFamily: 'ui-monospace, monospace',
                fontSize: 9,
                fontWeight: 'bold',
                fill: '#6ee7b7',
              }),
            });
            lbl.anchor.set(0.5, 0.5);
            this.labelLayer.addChild(lbl);
            this.unitLabelPool.set(ch.uid, lbl);
          }
          const downTxt = `${callsign} ✚`;
          if (lbl.text !== downTxt) lbl.text = downTxt;
          if (lbl.style.fill !== '#6ee7b7') lbl.style.fill = '#6ee7b7';
          lbl.x = Math.round(p.x);
          lbl.y = Math.round(plateY + plateH * 0.5);
          lbl.visible = true;
          if (isHoveredUnit) {
            hoveredFound = { unit: c, screenX: p.x, screenY: p.y, spriteTop: p.y - 16, preview: undefined, isHovered: true };
          }
        }
        continue;
      }

      const bob = state.isZeroG
        ? (Math.sin(now * 0.004 + c.x) * 3 - 4) * this.zoom
        : Math.sin(now * 0.006 + c.y * 2) > 0.35
          ? -1
          : 0;
      ug.ellipse(p.x, p.y + 2 * this.zoom, 13 * bossMult * this.zoom, 5.5 * bossMult * this.zoom).fill({
        color: 0x000000,
        alpha: 0.55,
      });

      const frameKey: 'ready' | 'action' = useActionFrame ? 'action' : 'ready';
      const cpicTex = ch.cpicKey ? this.getCpicTexture(ch.cpicKey, frameKey) : null;
      const tex = cpicTex ?? this.getIconTexture(ch.iconId ?? ch.portraitId ?? 0, frameKey);
      const effectiveScale = cpicTex && cpicTex.width > 36 ? spriteScale * 1.1 : unitScale;
      if (tex) {
        let sp = this.spritePool.get(ch.uid);
        if (!sp) {
          sp = new Sprite(tex);
          sp.anchor.set(0.5, 0.88);
          this.spriteLayer.addChild(sp);
          this.spritePool.set(ch.uid, sp);
        }
        sp.texture = tex;
        sp.visible = true;
        const faceLeft = c.facing >= 5 || ch.side === 1;
        sp.scale.set(faceLeft ? -effectiveScale : effectiveScale, effectiveScale);
        sp.x = Math.round(p.x + shakeX);
        sp.y = Math.round(p.y + 3 * this.zoom + hopY + bob);
        sp.tint = isHitFlash ? 0xff7070 : !cpicTex && ch.side === 1 ? 0xffd0d0 : 0xffffff;
        this.spriteLayer.setChildIndex(sp, this.spriteLayer.children.length - 1);
      } else {
        ug.roundRect(
          p.x - 9 * bossMult * this.zoom,
          p.y - 28 * bossMult * this.zoom,
          18 * bossMult * this.zoom,
          24 * bossMult * this.zoom,
          4
        )
          .fill(ch.side === 0 ? 0x2563eb : 0xb91c1c)
          .stroke({ color: 0x090d16, width: 2 });
      }

      const spriteTop = p.y - 24 * unitScale + hopY;
      const debuffs = getActiveDebuffBadges(ch);
      const callsign = callsigns.get(ch.uid) ?? (isEnemy ? 'E?' : 'P?');

      // Compact base-anchored Callsign + HP plate (drawn on overlayGfx ABOVE all sprites so it never hides behind foreground units or collides with rows above!)
      const hpRatio = Math.max(0, ch.hpCurrent / Math.max(1, ch.hpMax));
      const plateY = Math.round(p.y + Math.min(18, hh * 0.42) + hopY);
      const tagW = callsign.length >= 3 ? 23 : 19;
      const barW = Math.round((isBossMultiTile ? 42 : 30) * Math.max(0.85, Math.min(1.25, this.zoom)));
      const plateW = tagW + barW + 5;
      const plateH = 12;
      const plateX = Math.round(p.x - plateW * 0.5);
      const plateBorder = isActive
        ? 0xfde047
        : isSelected || isHoveredUnit
          ? 0xfef08a
          : isEnemy
            ? 0xf43f5e
            : isAlliedNpc
              ? 0x22d3ee
              : 0x38bdf8;
      const tagBg = isEnemy ? 0x4c0519 : isAlliedNpc ? 0x064e3b : 0x082f49;

      og.roundRect(plateX, plateY, plateW, plateH, 3)
        .fill({ color: 0x020617, alpha: 0.9 })
        .stroke({ color: plateBorder, width: isActive || isSelected || isHoveredUnit ? 1.5 : 1, alpha: 0.92 });
      og.roundRect(plateX + 1, plateY + 1, tagW - 1, plateH - 2, 2).fill({ color: tagBg, alpha: 0.95 });

      const hpX = plateX + tagW + 2;
      const hpY = plateY + 3;
      const hpH = plateH - 6;
      og.rect(hpX, hpY, barW, hpH).fill(0x1e293b);
      if (hpRatio > 0) {
        og.rect(hpX, hpY, Math.max(2, Math.round(barW * hpRatio)), hpH).fill(
          hpRatio > 0.5 ? 0x4ade80 : hpRatio > 0.25 ? 0xfacc15 : 0xef4444
        );
      }

      // Compact callsign label inside left compartment of the base plate
      const tagFill = isActive
        ? '#fde047'
        : isEnemy
          ? '#fda4af'
          : isAlliedNpc
            ? '#67e8f9'
            : '#bae6fd';
      let lbl = this.unitLabelPool.get(ch.uid);
      if (!lbl) {
        lbl = new Text({
          text: callsign,
          style: new TextStyle({
            fontFamily: 'ui-monospace, monospace',
            fontSize: 9,
            fontWeight: 'bold',
            fill: tagFill,
          }),
        });
        lbl.anchor.set(0.5, 0.5);
        this.labelLayer.addChild(lbl);
        this.unitLabelPool.set(ch.uid, lbl);
      }
      if (lbl.text !== callsign) lbl.text = callsign;
      if (lbl.style.fill !== tagFill) lbl.style.fill = tagFill;
      lbl.x = Math.round(plateX + tagW * 0.5);
      lbl.y = Math.round(plateY + plateH * 0.5);
      lbl.visible = true;

      if (isActive && ch.side === 0) {
        const ay = spriteTop - (debuffs.length > 0 ? 22 : 10) + Math.sin(now * 0.008) * 3;
        fg.poly([p.x, ay + 7, p.x - 6, ay, p.x + 6, ay]).fill(0xfacc15).stroke({ color: 0x090d16, width: 1.5 });
      }

      if (isHoveredUnit) {
        hoveredFound = { unit: c, screenX: p.x, screenY: p.y, spriteTop, preview, isHovered: true };
      } else if (isSelected && isEnemy) {
        selectedFound = { unit: c, screenX: p.x, screenY: p.y, spriteTop, preview, isHovered: false };
      }

      // Persistent compact debuff chips & animated OVA status halos (only shown on affected units)
      if (debuffs.length > 0) {
        const primary = debuffs[0];
        const headY = spriteTop + 6 * this.zoom;
        if (debuffs.some((d) => d.key === 'blind')) {
          const rx = 14 * this.zoom;
          const ry = 5.5 * this.zoom;
          fg.ellipse(p.x, headY, rx, ry).stroke({
            color: 0xfacc15,
            width: 1.4,
            alpha: 0.5 + 0.25 * Math.sin(now * 0.008),
          });
          for (let si = 0; si < 3; si++) {
            const ang = now * 0.0045 + (si * Math.PI * 2) / 3;
            const sx = p.x + Math.cos(ang) * rx;
            const sy = headY + Math.sin(ang) * ry;
            const sr = 3.0 * this.zoom;
            fg.poly([sx, sy - sr, sx + sr * 0.45, sy, sx, sy + sr, sx - sr * 0.45, sy]).fill(0xffffff);
            fg.poly([sx - sr, sy, sx, sy - sr * 0.45, sx + sr, sy, sx, sy + sr * 0.45]).fill(0xfde047);
          }
        }
        if (debuffs.some((d) => d.key === 'stun')) {
          const sr = 15 * this.zoom;
          const pulse = 0.65 + 0.35 * Math.sin(now * 0.02);
          fg.ellipse(p.x, p.y - 10 * this.zoom, sr, sr * 0.55).stroke({
            color: 0xc084fc,
            width: 2.2,
            alpha: pulse,
          });
          fg.ellipse(p.x, p.y - 10 * this.zoom, sr * 0.78, sr * 0.4).stroke({
            color: 0x38bdf8,
            width: 1.2,
            alpha: pulse * 0.85,
          });
        }
        if (debuffs.some((d) => d.key === 'scared')) {
          fg.ellipse(p.x, p.y - 4 * this.zoom, 15 * this.zoom, 7 * this.zoom).stroke({
            color: 0xfb7185,
            width: 1.8,
            alpha: 0.55 + 0.35 * Math.sin(now * 0.014),
          });
        }

        const pillText = debuffs.map((d) => SHORT_DEBUFF_CODE[d.key] ?? d.label.slice(0, 3)).join('·');
        let dlbl = this.debuffLabelPool.get(ch.uid);
        if (!dlbl) {
          dlbl = new Text({
            text: pillText,
            style: new TextStyle({
              fontFamily: 'ui-monospace, monospace',
              fontSize: 8.5,
              fontWeight: 'bold',
              fill: primary.color,
            }),
          });
          dlbl.anchor.set(0.5, 0.5);
          this.labelLayer.addChild(dlbl);
          this.debuffLabelPool.set(ch.uid, dlbl);
        }
        if (dlbl.text !== pillText) dlbl.text = pillText;
        if (dlbl.style.fill !== primary.color) dlbl.style.fill = primary.color;
        const pillY = Math.round(spriteTop - 3);
        const pillW = Math.max(24, pillText.length * 5.6 + 8);
        const pillH = 11;
        og.roundRect(p.x - pillW * 0.5, pillY - pillH, pillW, pillH, 3)
          .fill({ color: primary.bgColor, alpha: 0.92 })
          .stroke({ color: primary.strokeColor, width: 1.1, alpha: 0.95 });
        dlbl.x = Math.round(p.x);
        dlbl.y = Math.round(pillY - pillH * 0.5);
        dlbl.visible = true;
      }
    }

    const inspectedUnit: InspectedUnitInfo | null = hoveredFound ?? selectedFound;
    if (inspectedUnit && inspectedUnit.unit.character.side === 1 && isPlayerTurn && inspectedUnit.preview) {
      const pv = inspectedUnit.preview;
      let focusMsg = '';
      let focusFill = '#fef08a';
      let focusStroke = 0xfacc15;
      if (pv.canAttack) {
        focusMsg = `🎯 ${pv.hitChancePct}% • D:${pv.distance}`;
      } else if (pv.reason === 'out_of_range') {
        focusMsg = `OUT OF RNG (${pv.distance}>${pv.weaponRange})`;
        focusFill = '#cbd5e1';
        focusStroke = 0x64748b;
      } else if (pv.reason === 'los_blocked') {
        focusMsg = 'LOS BLOCKED';
        focusFill = '#fdba74';
        focusStroke = 0xf97316;
      } else if (pv.reason === 'no_ammo') {
        focusMsg = 'NO AMMO';
        focusFill = '#fda4af';
        focusStroke = 0xf43f5e;
      }
      if (focusMsg) {
        if (this.focusBadgeText.text !== focusMsg) this.focusBadgeText.text = focusMsg;
        if (this.focusBadgeText.style.fill !== focusFill) this.focusBadgeText.style.fill = focusFill;
        const fw = Math.ceil(this.focusBadgeText.width) + 12;
        const fh = 16;
        const fx = Math.max(fw * 0.5 + 8, Math.min(W - fw * 0.5 - 8, inspectedUnit.screenX));
        const fy = Math.max(54, inspectedUnit.spriteTop - 16);
        bg.roundRect(fx - fw * 0.5, fy - fh, fw, fh, 4)
          .fill({ color: 0x020617, alpha: 0.92 })
          .stroke({ color: focusStroke, width: 1.4, alpha: 0.95 });
        this.focusBadgeText.x = Math.round(fx);
        this.focusBadgeText.y = Math.round(fy - 1);
        this.focusBadgeText.visible = true;
      }
    }

    // 3. Weapon-aware attack visual effects
    this.attacks = this.attacks.filter((a) => now - a.startMs < a.durationMs);
    for (const a of this.attacks) {
      const t = (now - a.startMs) / a.durationMs;
      const alpha = 1 - t;
      const p0 = this.isoToScreen(a.x0, a.y0);
      const p1 = this.isoToScreen(a.x1, a.y1);
      const muzzleLift = 18 * this.zoom;

      if (a.kind === 'unarmed') {
        // 1988 Anime OVA Kinetic Strike: directional impact shockwave + radiating action spikes (never a cyan arc/laser)
        const dirAng = Math.atan2(p1.y - p0.y, p1.x - p0.x);
        const cx = p1.x - Math.cos(dirAng) * 4 * this.zoom;
        const cy = p1.y - muzzleLift;
        if (a.hit) {
          if (t < 0.45) {
            const flashAlpha = (1 - t / 0.45) * 0.8;
            fg.circle(cx, cy, (6 + t * 10) * this.zoom).fill({ color: 0xfef08a, alpha: flashAlpha });
            fg.circle(cx, cy, (3 + t * 6) * this.zoom).fill({ color: 0xffffff, alpha: flashAlpha });
          }
          fg.circle(cx, cy, (6 + t * 19) * this.zoom).stroke({
            color: 0xf59e0b,
            width: (3.8 * alpha + 1) * this.zoom,
            alpha,
          });
          fg.circle(cx, cy, (4 + t * 13) * this.zoom).stroke({
            color: 0xffffff,
            width: 1.8 * this.zoom,
            alpha: alpha * 0.9,
          });
          for (let i = 0; i < 6; i++) {
            const ang = dirAng + (i - 2.5) * 0.58;
            const innerR = (5 + t * 6) * this.zoom;
            const outerR = (13 + (i % 2 === 0 ? 11 : 6) * t + (i === 2 || i === 3 ? 5 : 0)) * this.zoom;
            fg.moveTo(cx + Math.cos(ang) * innerR, cy + Math.sin(ang) * innerR)
              .lineTo(cx + Math.cos(ang) * outerR, cy + Math.sin(ang) * outerR)
              .stroke({
                color: i % 2 === 0 ? 0xffffff : 0xfde047,
                width: (i % 2 === 0 ? 2.4 : 1.8) * alpha + 0.6,
                alpha,
              });
          }
        } else {
          // Whiff speed-lines sweeping past target on unarmed miss
          const perp = dirAng + Math.PI * 0.5;
          for (let s = -1; s <= 1; s++) {
            const off = s * 5 * this.zoom;
            const startD = (-10 + t * 16) * this.zoom;
            const endD = (4 + t * 22) * this.zoom;
            fg.moveTo(cx + Math.cos(dirAng) * startD + Math.cos(perp) * off, cy + Math.sin(dirAng) * startD + Math.sin(perp) * off)
              .lineTo(cx + Math.cos(dirAng) * endD + Math.cos(perp) * off, cy + Math.sin(dirAng) * endD + Math.sin(perp) * off)
              .stroke({ color: 0xcbd5e1, width: 1.8 * alpha + 0.5, alpha: alpha * 0.85 });
          }
        }
      } else if (a.kind === 'melee') {
        // Directional steel/silver bladed slash with explicit moveTo() before arc() (prevents PixiJS v8 stray line from prior path)
        const dirAng = Math.atan2(p1.y - p0.y, p1.x - p0.x);
        const cx = p1.x;
        const cy = p1.y - muzzleLift;
        const r = (18 + t * 10) * this.zoom;
        const startAng = dirAng - Math.PI * 0.52 + t * 0.32;
        const endAng = startAng + Math.PI * 0.85;
        const outerCol = a.hit ? 0xe2e8f0 : 0x94a3b8;
        fg.moveTo(cx + Math.cos(startAng) * r, cy + Math.sin(startAng) * r)
          .arc(cx, cy, r, startAng, endAng)
          .stroke({ color: outerCol, width: (a.hit ? 5.5 : 3.2) * alpha + 1, alpha });
        const rIn = Math.max(4, r - 2.5 * this.zoom);
        const inStart = startAng + 0.08;
        const inEnd = endAng - 0.08;
        fg.moveTo(cx + Math.cos(inStart) * rIn, cy + Math.sin(inStart) * rIn)
          .arc(cx, cy, rIn, inStart, inEnd)
          .stroke({ color: 0xffffff, width: (a.hit ? 2.4 : 1.3) * alpha + 0.5, alpha: a.hit ? alpha : alpha * 0.7 });
      } else if (a.kind === 'plasma') {
        // 1988 Anime OVA Superheated Magenta/Cyan Plasma Lance & Shockwave
        const prog = Math.min(1, t * 1.55);
        const bx = p0.x + (p1.x - p0.x) * prog;
        const by = p0.y - muzzleLift + (p1.y - p0.y) * prog;
        const tailProg = Math.max(0, prog - 0.35);
        const tx = p0.x + (p1.x - p0.x) * tailProg;
        const ty = p0.y - muzzleLift + (p1.y - p0.y) * tailProg;
        if (t < 0.72) {
          fg.moveTo(tx, ty).lineTo(bx, by).stroke({ color: 0xec4899, width: 8 * this.zoom, alpha: 0.7 * alpha });
          fg.moveTo(tx, ty).lineTo(bx, by).stroke({ color: 0x22d3ee, width: 4.2 * this.zoom, alpha: 0.95 });
          fg.moveTo(tx, ty).lineTo(bx, by).stroke({ color: 0xffffff, width: 1.8 * this.zoom, alpha: 1 });
          fg.circle(bx, by, 7 * this.zoom).fill({ color: 0xec4899, alpha: 0.55 });
          fg.circle(bx, by, 4 * this.zoom).fill({ color: 0xffffff, alpha: 0.95 });
        }
        if (t > 0.45) {
          const bt = (t - 0.45) / 0.55;
          fg.circle(p1.x, p1.y - 12 * this.zoom, (10 + bt * 30) * this.zoom)
            .fill({ color: 0xec4899, alpha: (1 - bt) * 0.42 })
            .stroke({ color: 0x22d3ee, width: 3 * (1 - bt) + 1, alpha: 1 - bt });
          fg.circle(p1.x, p1.y - 12 * this.zoom, (6 + bt * 18) * this.zoom).stroke({
            color: 0xffffff,
            width: 2,
            alpha: 1 - bt,
          });
        }
      } else if (a.kind === 'sonic') {
        // 1988 Anime OVA Concentric Harmonic Violet Acoustic Rings
        for (let ring = 0; ring < 3; ring++) {
          const rt = Math.max(0, Math.min(1, t * 1.25 - ring * 0.16));
          if (rt <= 0) continue;
          const mx = p0.x + (p1.x - p0.x) * rt;
          const my = p0.y - muzzleLift + (p1.y - p0.y) * rt;
          const rAlpha = (1 - rt) * 0.95;
          fg.circle(mx, my, (6 + rt * 17) * this.zoom).stroke({
            color: ring === 1 ? 0x6366f1 : 0xa78bfa,
            width: 3 * this.zoom,
            alpha: rAlpha,
          });
          fg.circle(mx, my, (3 + rt * 11) * this.zoom).stroke({
            color: 0xe0e7ff,
            width: 1.3 * this.zoom,
            alpha: rAlpha * 0.8,
          });
        }
      } else if (a.kind === 'microwave') {
        // 1988 Anime OVA Oscillating Purple-Magenta Microwave Interference Beam
        const dx = p1.x - p0.x;
        const dy = p1.y - p0.y;
        const len = Math.max(1, Math.hypot(dx, dy));
        const nx = -dy / len;
        const ny = dx / len;
        const segs = 14;
        const amp = 6.5 * this.zoom * (0.4 + 0.6 * alpha);
        const phase = now * 0.045;
        fg.moveTo(p0.x, p0.y - muzzleLift);
        for (let s = 1; s <= segs; s++) {
          const u = s / segs;
          const wave = Math.sin(u * Math.PI * 5 + phase) * amp * Math.sin(u * Math.PI);
          fg.lineTo(p0.x + dx * u + nx * wave, p0.y - muzzleLift + dy * u + ny * wave);
        }
        fg.stroke({ color: 0xc084fc, width: 4.2 * this.zoom, alpha });
        fg.moveTo(p0.x, p0.y - muzzleLift);
        for (let s = 1; s <= segs; s++) {
          const u = s / segs;
          const wave = -Math.sin(u * Math.PI * 5 + phase) * amp * 0.7 * Math.sin(u * Math.PI);
          fg.lineTo(p0.x + dx * u + nx * wave, p0.y - muzzleLift + dy * u + ny * wave);
        }
        fg.stroke({ color: 0xf472b6, width: 2.2 * this.zoom, alpha: alpha * 0.9 });
        fg.circle(p1.x, p1.y - muzzleLift, (8 + t * 14) * this.zoom).stroke({
          color: 0xe879f9,
          width: 2,
          alpha: alpha * 0.75,
        });
      } else if (a.kind === 'heat') {
        // 1988 Anime OVA Solar-Orange & Crimson Thermal Lance
        if (t < 0.55) {
          fg.circle(p0.x, p0.y - muzzleLift, 11 * (1 - t) * this.zoom).fill({ color: 0xfef08a, alpha: 0.9 });
          fg.circle(p0.x, p0.y - muzzleLift, 17 * (1 - t) * this.zoom).fill({ color: 0xf97316, alpha: 0.5 });
        }
        fg.moveTo(p0.x, p0.y - muzzleLift)
          .lineTo(p1.x, p1.y - muzzleLift)
          .stroke({ color: 0xef4444, width: 7.5 * this.zoom, alpha: alpha * 0.65 });
        fg.moveTo(p0.x, p0.y - muzzleLift)
          .lineTo(p1.x, p1.y - muzzleLift)
          .stroke({ color: 0xf97316, width: 4.5 * this.zoom, alpha });
        fg.moveTo(p0.x, p0.y - muzzleLift)
          .lineTo(p1.x, p1.y - muzzleLift)
          .stroke({ color: 0xfef08a, width: 1.8 * this.zoom, alpha });
        fg.circle(p1.x, p1.y - muzzleLift, (7 + t * 16) * this.zoom).fill({
          color: 0xf97316,
          alpha: alpha * 0.5,
        });
      } else if (
        a.kind === 'dazzle' ||
        a.kind === 'gas' ||
        a.kind === 'grenade' ||
        a.kind === 'chaff' ||
        a.kind === 'mist' ||
        a.kind === 'stun'
      ) {
        const impactT = 0.34;
        const prog = Math.min(1, t / impactT);
        const mx = p0.x + (p1.x - p0.x) * prog;
        const my = p0.y - muzzleLift + (p1.y - p0.y) * prog - Math.sin(prog * Math.PI) * 32 * this.zoom;

        // If the grenade scattered or deflected off chaff, clearly mark the missed aim point & bounce path
        if ((a.scattered || a.interceptedByChaff) && a.aimedX !== undefined && a.aimedY !== undefined) {
          const pa = this.isoToScreen(a.aimedX, a.aimedY);
          const scAlpha = Math.max(0, 1 - t * 0.85);
          const scCol = a.interceptedByChaff ? 0x38bdf8 : 0xfbbf24;
          const xr = 7 * this.zoom;
          fg.moveTo(pa.x - xr, pa.y - xr * 0.55)
            .lineTo(pa.x + xr, pa.y + xr * 0.55)
            .moveTo(pa.x + xr, pa.y - xr * 0.55)
            .lineTo(pa.x - xr, pa.y + xr * 0.55)
            .stroke({ color: scCol, width: 2, alpha: scAlpha * 0.85 });
          for (let seg = 1; seg <= 6; seg++) {
            const u = seg / 7;
            const bx = pa.x + (p1.x - pa.x) * u;
            const by = pa.y + (p1.y - pa.y) * u - Math.sin(u * Math.PI) * 14 * this.zoom;
            fg.circle(bx, by, 2.2 * this.zoom).fill({ color: scCol, alpha: scAlpha * 0.9 });
          }
        }

        const primaryCol =
          a.kind === 'dazzle'
            ? 0xfef08a
            : a.kind === 'gas'
              ? 0x10b981
              : a.kind === 'chaff'
                ? 0xfacc15
                : a.kind === 'mist'
                  ? 0x38bdf8
                  : a.kind === 'stun'
                    ? 0xc084fc
                    : 0xf97316;
        const rimCol =
          a.kind === 'dazzle'
            ? 0xffffff
            : a.kind === 'gas'
              ? 0x4ade80
              : a.kind === 'mist'
                ? 0xbae6fd
                : a.kind === 'stun'
                  ? 0xe9d5ff
                  : 0xfef08a;

        if (t < impactT) {
          for (let tr = 1; tr <= 3; tr++) {
            const tp = Math.max(0, prog - tr * 0.08);
            const tx = p0.x + (p1.x - p0.x) * tp;
            const ty = p0.y - muzzleLift + (p1.y - p0.y) * tp - Math.sin(tp * Math.PI) * 32 * this.zoom;
            fg.circle(tx, ty, (3.8 - tr * 0.8) * this.zoom).fill({ color: primaryCol, alpha: 0.7 - tr * 0.18 });
          }
          fg.circle(mx, my, 5 * this.zoom).fill(rimCol).stroke({ color: primaryCol, width: 2 });
        } else {
          const bt = (t - impactT) / (1 - impactT);
          const fade = 1 - bt;
          // Flash the actual 3x3 isometric blast tiles on the floor so players see EVERY affected cell
          const radius = a.blastRadius ?? 1;
          for (let dy = -radius; dy <= radius; dy++) {
            for (let dx = -radius; dx <= radius; dx++) {
              const bx = a.x1 + dx;
              const by = a.y1 + dy;
              if (bx < 0 || by < 0 || bx >= state.width || by >= state.height) continue;
              const tp = this.isoToScreen(bx, by);
              const hw = this.tileW * 0.5;
              const hh = this.tileH * 0.5;
              const isCenter = dx === 0 && dy === 0;
              fg.poly([tp.x, tp.y - hh, tp.x + hw, tp.y, tp.x, tp.y + hh, tp.x - hw, tp.y])
                .fill({ color: isCenter ? rimCol : primaryCol, alpha: fade * (isCenter ? 0.52 : 0.3) })
                .stroke({ color: rimCol, width: isCenter ? 2.2 : 1.4, alpha: fade * 0.9 });
            }
          }

          const cx = p1.x;
          const cy = p1.y - 14 * this.zoom;
          if (a.kind === 'dazzle') {
            // 1988 Anime OVA Blinding Flashbang: bright core + 12 rotating flare rays + expanding golden shock rings + sparkles
            const rayLen = (24 + bt * 54) * this.zoom;
            fg.circle(cx, cy, (20 + bt * 44) * this.zoom)
              .fill({ color: 0xfef08a, alpha: fade * 0.58 })
              .stroke({ color: 0xfacc15, width: 3.5 * fade + 1, alpha: fade });
            fg.circle(cx, cy, (12 + bt * 24) * this.zoom)
              .fill({ color: 0xffffff, alpha: fade * 0.95 })
              .stroke({ color: 0xffffff, width: 2.5 * fade + 0.8, alpha: fade });
            for (let ray = 0; ray < 12; ray++) {
              const ang = (ray * Math.PI) / 6 + bt * 0.35;
              const len = ray % 2 === 0 ? rayLen : rayLen * 0.62;
              fg.moveTo(cx, cy)
                .lineTo(cx + Math.cos(ang) * len, cy + Math.sin(ang) * len)
                .stroke({
                  color: ray % 2 === 0 ? 0xffffff : 0xfacc15,
                  width: (ray % 2 === 0 ? 4 : 2.5) * fade + 1,
                  alpha: fade,
                });
            }
            for (let sp = 0; sp < 6; sp++) {
              const ang = sp * 1.05 + bt * 1.6;
              const dist = (16 + bt * 48) * this.zoom;
              const sx = cx + Math.cos(ang) * dist;
              const sy = cy + Math.sin(ang) * dist * 0.58;
              fg.circle(sx, sy, (3.2 * fade + 1) * this.zoom).fill({ color: 0xffffff, alpha: fade });
            }
          } else if (a.kind === 'gas') {
            const r = (18 + bt * 42) * this.zoom;
            fg.ellipse(p1.x, p1.y - 8 * this.zoom, r * 1.35, r * 0.75)
              .fill({ color: 0x059669, alpha: fade * 0.58 })
              .stroke({ color: 0x4ade80, width: 2.5, alpha: fade });
            fg.circle(p1.x - r * 0.45, p1.y - 12 * this.zoom, r * 0.55).fill({ color: 0x10b981, alpha: fade * 0.5 });
            fg.circle(p1.x + r * 0.42, p1.y - 6 * this.zoom, r * 0.48).fill({ color: 0x34d399, alpha: fade * 0.48 });
          } else if (a.kind === 'stun') {
            fg.circle(cx, cy, (14 + bt * 38) * this.zoom)
              .fill({ color: 0x7e22ce, alpha: fade * 0.45 })
              .stroke({ color: 0xe9d5ff, width: 3 * fade + 1, alpha: fade });
            fg.circle(cx, cy, (8 + bt * 24) * this.zoom).stroke({ color: 0x38bdf8, width: 2.2 * fade + 1, alpha: fade });
          } else {
            fg.circle(cx, cy, (14 + bt * 34) * this.zoom)
              .fill({ color: primaryCol, alpha: fade * 0.65 })
              .stroke({ color: rimCol, width: 3 * fade + 1, alpha: fade });
            fg.circle(cx, cy, (8 + bt * 20) * this.zoom).stroke({ color: 0xffffff, width: 2 * fade + 0.8, alpha: fade });
          }
        }
      } else if (a.kind === 'rocket') {
        const prog = Math.min(1, t * 1.4);
        const mx = p0.x + (p1.x - p0.x) * prog;
        const my = p0.y - muzzleLift + (p1.y - p0.y) * prog - Math.sin(prog * Math.PI) * 26 * this.zoom;
        if (t < 0.7) {
          fg.circle(mx, my, 4.5 * this.zoom).fill(0xf97316).stroke({ color: 0xfef08a, width: 1.5 });
        } else {
          const bt = (t - 0.7) / 0.3;
          fg.circle(p1.x, p1.y - 12 * this.zoom, (10 + bt * 26) * this.zoom).fill({
            color: 0xf97316,
            alpha: (1 - bt) * 0.65,
          });
          fg.circle(p1.x, p1.y - 12 * this.zoom, (6 + bt * 16) * this.zoom).stroke({
            color: 0xfef08a,
            width: 3,
            alpha: 1 - bt,
          });
        }
      } else {
        const beamColor = a.kind === 'laser' ? 0x38bdf8 : 0xfacc15;
        if (t < 0.45) {
          fg.circle(p0.x, p0.y - muzzleLift, 8 * (1 - t) * this.zoom).fill({ color: 0xffffff, alpha: 0.9 });
          fg.circle(p0.x, p0.y - muzzleLift, 13 * (1 - t) * this.zoom).fill({ color: beamColor, alpha: 0.45 });
        }
        fg.moveTo(p0.x, p0.y - muzzleLift)
          .lineTo(p1.x, p1.y - muzzleLift)
          .stroke({ color: beamColor, width: 4.5 * this.zoom, alpha });
        fg.moveTo(p0.x, p0.y - muzzleLift)
          .lineTo(p1.x, p1.y - muzzleLift)
          .stroke({ color: 0xffffff, width: 1.5 * this.zoom, alpha });
      }
    }

    // 3b. Shrinking Turn-Transition Lock-On Square (big viewport frame -> snaps tightly onto newly active combatant)
    if (this.turnFocusAnim && activeScreenPos && active?.character.uid === this.turnFocusAnim.uid) {
      const elapsed = now - this.turnFocusAnim.startMs;
      if (elapsed >= this.turnFocusAnim.durationMs) {
        this.turnFocusAnim = null;
      } else if (elapsed >= 0) {
        const t = elapsed / this.turnFocusAnim.durationMs;
        const ease = 1 - Math.pow(1 - t, 3);
        const startHalf = Math.max(150, Math.min(W, H) * 0.38);
        const endHalf = Math.max(hw * 0.62, 24 * this.zoom) * activeScreenPos.bossMult;
        const half = startHalf + (endHalf - startHalf) * ease;
        const cx = activeScreenPos.x;
        const cy = activeScreenPos.y - 10 * this.zoom * activeScreenPos.bossMult;
        const mainCol = activeScreenPos.side === 0 ? 0xfde047 : 0xf43f5e;
        const accentCol = activeScreenPos.side === 0 ? 0x38bdf8 : 0xfb923c;
        const alpha = 0.95 - t * 0.18;
        const lx = cx - half;
        const rx = cx + half;
        const ty = cy - half;
        const by = cy + half;
        const br = Math.max(12, half * 0.28);

        fg.rect(lx, ty, half * 2, half * 2)
          .fill({ color: mainCol, alpha: (1 - ease) * 0.08 })
          .stroke({ color: accentCol, width: 2.2, alpha: alpha * 0.65 });
        fg.moveTo(lx, ty + br).lineTo(lx, ty).lineTo(lx + br, ty)
          .moveTo(rx - br, ty).lineTo(rx, ty).lineTo(rx, ty + br)
          .moveTo(rx, by - br).lineTo(rx, by).lineTo(rx - br, by)
          .moveTo(lx + br, by).lineTo(lx, by).lineTo(lx, by - br)
          .stroke({ color: mainCol, width: 4.2 - 1.2 * ease, alpha });
        // Midpoint tactical reticle ticks
        const tick = Math.max(6, half * 0.1);
        fg.moveTo(cx, ty).lineTo(cx, ty + tick)
          .moveTo(cx, by).lineTo(cx, by - tick)
          .moveTo(lx, cy).lineTo(lx + tick, cy)
          .moveTo(rx, cy).lineTo(rx - tick, cy)
          .stroke({ color: 0xffffff, width: 2, alpha: alpha * 0.85 });
        // Crisp white lock-on flash as square reaches target
        if (t > 0.78) {
          const ft = (t - 0.78) / 0.22;
          fg.rect(lx - 2, ty - 2, half * 2 + 4, half * 2 + 4).stroke({
            color: 0xffffff,
            width: 3 * (1 - ft) + 1,
            alpha: (1 - ft) * 0.95,
          });
        }
      }
    }

    // 4. Floating damage / miss popups (managed lifecycle, zero texture leaks)
    const alivePopups: FloatingPopup[] = [];
    for (const pop of this.popups) {
      const elapsed = now - pop.startMs;
      if (elapsed >= pop.durationMs) {
        this.popupLayer.removeChild(pop.textObj);
        pop.textObj.destroy();
        continue;
      }
      alivePopups.push(pop);
      if (elapsed < 0) {
        pop.textObj.visible = false;
        continue;
      }
      const t = elapsed / pop.durationMs;
      const p = this.isoToScreen(pop.gx, pop.gy);
      pop.textObj.visible = true;
      pop.textObj.x = Math.round(p.x);
      pop.textObj.y = Math.round(p.y - (44 + t * 22) * this.zoom);
      pop.textObj.alpha = 1 - t * t;
    }
    this.popups = alivePopups;

    // 5. Top-of-Viewport Gold Box Turn & Controls Spotlight Banner
    let bannerMsg = '';
    let borderCol = 0x38bdf8;
    if (state.outcome === 'victory') {
      bannerMsg = `★ TACTICAL VICTORY • +${state.xpEarned} XP • +${state.creditsEarned} CR ★`;
      borderCol = 0x4ade80;
    } else if (state.outcome === 'defeat') {
      bannerMsg = '✖ SQUAD INCAPACITATED ✖';
      borderCol = 0xf43f5e;
    } else if (!active) {
      bannerMsg = `ROUND ${state.round}`;
    } else if (active.character.side === 1) {
      bannerMsg = `ROUND ${state.round} • HOSTILE TURN: ${active.character.name.toUpperCase()}...`;
      borderCol = 0xf43f5e;
    } else if (active.playerControlled === false) {
      bannerMsg = `ROUND ${state.round} • ALLIED AI TURN: ${active.character.name.toUpperCase()}...`;
      borderCol = 0x22d3ee;
    } else if (ctx.grenadeMode) {
      bannerMsg = `THROW ${ctx.grenadeMode.toUpperCase()} GRENADE — CLICK TARGET TILE (3×3 BLAST) OR [ESC] TO CANCEL`;
      borderCol = 0xfacc15;
    } else if (ctx.actionTargetMode) {
      if (ctx.actionTargetMode.kind === 'medic') {
        bannerMsg = '✚ MEDIC AID — CLICK A HIGHLIGHTED ALLY TO TREAT OR [ESC] TO CANCEL';
        borderCol = 0x22d3ee;
      } else if (ctx.actionTargetMode.kind === 'use') {
        bannerMsg = `💊 USE ${ctx.actionTargetMode.label.toUpperCase()} — CLICK A HIGHLIGHTED ALLY OR [ESC] TO CANCEL`;
        borderCol = 0x34d399;
      } else {
        bannerMsg = '💢 INTIMIDATE — CLICK AN ADJACENT HIGHLIGHTED HOSTILE OR [ESC] TO CANCEL';
        borderCol = 0xfb7185;
      }
    } else if (ctx.isAutoQuick) {
      bannerMsg = `ROUND ${state.round} • QUICK AUTO-COMBAT ACTIVE — PRESS [Q] TO TAKE MANUAL CONTROL`;
      borderCol = 0x38bdf8;
    } else {
      const leadTag = active.ledByName ? ` [LED BY ${active.ledByName.toUpperCase()}]` : '';
      bannerMsg = `R${state.round} • ${active.character.name.toUpperCase()}${leadTag} • ${ctx.weaponLabel} (RNG ${ctx.weaponRange}) • MP ${active.mpRemaining} — CLICK GREEN TILE / RED ENEMY OR [T] FIRE`;
      borderCol = active.ledByName ? 0x34d399 : 0xfacc15;
    }

    this.bannerText.style.fontSize = 12;
    if (this.bannerText.text !== bannerMsg) this.bannerText.text = bannerMsg;
    if (this.bannerText.width > W - 48) {
      this.bannerText.style.fontSize = 10;
    }
    const bw = Math.min(W - 20, Math.max(300, Math.ceil(this.bannerText.width) + 34));
    const bx = (W - bw) * 0.5;
    bg.roundRect(bx, 8, bw, 28, 6)
      .fill({ color: 0x020617, alpha: 0.88 })
      .stroke({ color: borderCol, width: 1.5, alpha: 0.85 });
    this.bannerText.x = W * 0.5;
    this.bannerText.y = 14;

    // 5b. Clean Top-Left Floating Unit Inspector Card (hovered unit or selected enemy — zero map overlap!)
    if (inspectedUnit) {
      const iu = inspectedUnit.unit;
      const ich = iu.character;
      const ics = callsigns.get(ich.uid) ?? '';
      const isHostile = ich.side === 1;
      const acVal = ctx.unitAcByUid?.get(ich.uid);
      const idebuffs = getActiveDebuffBadges(ich);
      const titleLine = `[${ics}] ${ich.name.toUpperCase()}${iu.isGuarding ? ' • GUARD' : ''}`;
      const pv = inspectedUnit.preview;
      const statParts: string[] = [`HP ${ich.hpCurrent}/${ich.hpMax}`];
      if (acVal !== undefined) statParts.push(`AC ${acVal}`);
      if (isHostile && pv) {
        if (pv.canAttack) statParts.push(`🎯 ${pv.hitChancePct}% (D:${pv.distance})`);
        else if (pv.reason === 'out_of_range') statParts.push(`OOR (${pv.distance}>${pv.weaponRange})`);
        else if (pv.reason === 'los_blocked') statParts.push('LOS BLOCKED');
        else if (pv.reason === 'no_ammo') statParts.push('NO AMMO');
      } else if (!isHostile) {
        statParts.push(`MP ${iu.mpRemaining}`);
        statParts.push(`ROF ${iu.attacksRemaining}`);
      }
      const bodyLines = [statParts.join(' • ')];
      if (idebuffs.length > 0) {
        bodyLines.push(`STATUS: ${idebuffs.map((d) => d.label).join(' · ')}`);
      }
      const bodyStr = bodyLines.join('\n');
      const titleColor = isHostile ? '#fda4af' : ich.isCompanion || ich.isNpc ? '#67e8f9' : '#bae6fd';
      const cardBorder = isHostile ? 0xf43f5e : ich.isCompanion || ich.isNpc ? 0x22d3ee : 0x38bdf8;
      if (this.inspectorTitleText.text !== titleLine) this.inspectorTitleText.text = titleLine;
      if (this.inspectorTitleText.style.fill !== titleColor) this.inspectorTitleText.style.fill = titleColor;
      if (this.inspectorBodyText.text !== bodyStr) this.inspectorBodyText.text = bodyStr;

      const cardW = Math.min(W - 24, Math.max(210, Math.ceil(Math.max(this.inspectorTitleText.width, this.inspectorBodyText.width)) + 20));
      const cardH = 38 + (bodyLines.length > 1 ? 14 : 0);
      const cardX = 12;
      const cardY = 44;
      bg.roundRect(cardX, cardY, cardW, cardH, 6)
        .fill({ color: 0x020617, alpha: 0.92 })
        .stroke({ color: cardBorder, width: 1.5, alpha: 0.9 });
      this.inspectorTitleText.x = cardX + 10;
      this.inspectorTitleText.y = cardY + 6;
      this.inspectorTitleText.visible = true;
      this.inspectorBodyText.x = cardX + 10;
      this.inspectorBodyText.y = cardY + 21;
      this.inspectorBodyText.visible = true;
    }

    // Subtle bottom-left camera pan/zoom badge (leaves bottom-right clear for interactive zoom buttons)
    const zoomPct = Math.round(this.zoom * 100);
    const camBadge = `MAP ${state.width}×${state.height} • ZOOM ${zoomPct}% • DRAG PAN • WHEEL`;
    if (this.cameraHintText.text !== camBadge) this.cameraHintText.text = camBadge;
    const chW = Math.ceil(this.cameraHintText.width) + 14;
    bg.roundRect(10, H - 24, chW, 18, 4)
      .fill({ color: 0x020617, alpha: 0.72 })
      .stroke({ color: 0x334155, width: 1, alpha: 0.7 });
    this.cameraHintText.x = 17;
    this.cameraHintText.y = H - 10;
  }
}
