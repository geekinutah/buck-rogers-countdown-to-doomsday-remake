import { Application, Container, Graphics, Text, TextStyle } from 'pixi.js';
import type { Character } from '../engine/types';
import type { SpaceCombatState, SpaceStationRole } from '../engine/spaceCombatEngine';
import { getRangeBandName } from '../engine/spaceCombatEngine';

interface StationHudSlot {
  role: SpaceStationRole;
  code: string;
  accent: number;
  accentHex: string;
  roleText: Text;
  nameText: Text;
}

// Mode 4: Tactical Space Combat Viewport (PixiJS v8 — 1988 Anime OVA Starfield & Warship)
export class SpaceCombatRenderer {
  private container = new Container();
  private gfx = new Graphics();
  private titleText: Text;
  private telemetryText: Text;
  private stationHeaderText: Text;
  private stationSlots: StationHudSlot[] = [];
  private stars: Array<{ x: number; y: number; s: number; speed: number }> = [];
  private time = 0;
  private flashUntil = 0;
  private flashColor = 0x38bdf8;

  constructor(private app: Application) {
    this.container.addChild(this.gfx);
    this.titleText = new Text({
      text: '',
      style: new TextStyle({
        fontFamily: 'ui-monospace, monospace',
        fontSize: 13,
        fontWeight: 'bold',
        fill: '#38bdf8',
        letterSpacing: 1.5,
      }),
    });
    this.titleText.x = 18;
    this.titleText.y = 14;
    this.container.addChild(this.titleText);

    this.telemetryText = new Text({
      text: '',
      style: new TextStyle({
        fontFamily: 'ui-monospace, monospace',
        fontSize: 10,
        fontWeight: 'bold',
        fill: '#facc15',
        letterSpacing: 1.1,
      }),
    });
    this.container.addChild(this.telemetryText);

    this.stationHeaderText = new Text({
      text: 'BRIDGE STATIONS',
      style: new TextStyle({
        fontFamily: 'ui-monospace, monospace',
        fontSize: 9,
        fontWeight: 'bold',
        fill: '#facc15',
        letterSpacing: 1.4,
      }),
    });
    this.container.addChild(this.stationHeaderText);

    const stationDefs: Array<{ role: SpaceStationRole; code: string; accent: number; accentHex: string }> = [
      { role: 'helm', code: 'HELM', accent: 0x38bdf8, accentHex: '#38bdf8' },
      { role: 'gunner', code: 'GUNNER', accent: 0xfb7185, accentHex: '#fb7185' },
      { role: 'sensors', code: 'SENSORS', accent: 0xfacc15, accentHex: '#facc15' },
      { role: 'engineering', code: 'ENG', accent: 0x34d399, accentHex: '#34d399' },
    ];

    for (const def of stationDefs) {
      const roleText = new Text({
        text: def.code,
        style: new TextStyle({
          fontFamily: 'ui-monospace, monospace',
          fontSize: 9,
          fontWeight: 'bold',
          fill: def.accentHex,
          letterSpacing: 1.2,
        }),
      });
      const nameText = new Text({
        text: '-- OPEN --',
        style: new TextStyle({
          fontFamily: 'ui-monospace, monospace',
          fontSize: 11,
          fontWeight: 'bold',
          fill: '#e2e8f0',
          letterSpacing: 0.6,
        }),
      });
      this.container.addChild(roleText);
      this.container.addChild(nameText);
      this.stationSlots.push({ ...def, roleText, nameText });
    }

    for (let i = 0; i < 95; i++) {
      this.stars.push({
        x: Math.random(),
        y: Math.random(),
        s: 1 + Math.random() * 2,
        speed: 0.00025 + Math.random() * 0.0009,
      });
    }
  }

  public getView(): Container {
    return this.container;
  }

  public triggerLaserFlash(color = 0x38bdf8): void {
    this.flashColor = color;
    this.flashUntil = performance.now() + 260;
  }

  private resolveStationName(state: SpaceCombatState, role: SpaceStationRole, party?: Character[]): string | null {
    const uid = state.crewStations?.[role] ?? (role === 'helm' ? state.pilotUid : null);
    if (!uid) return null;
    if (party) {
      const member = party.find((c) => c.uid === uid);
      if (member) return member.name;
    }
    const profile = state.crewProfiles?.[uid];
    if (profile) return profile.name;
    return null;
  }

  private isStationSystemHealthy(state: SpaceCombatState, role: SpaceStationRole): boolean {
    const sys = state.partyShip.systems;
    if (role === 'helm') {
      return (sys['Control']?.current ?? 0) > 0 && (sys['Engines']?.current ?? 0) > 0;
    }
    if (role === 'gunner') {
      return state.partyShip.weapons.some((w) => w.mount === 'crew' && w.status > 0);
    }
    if (role === 'sensors') {
      return (sys['Sensors']?.current ?? 0) > 0;
    }
    if (role === 'engineering') {
      return (sys['Engines']?.current ?? 0) > 0 && (sys['Hull']?.current ?? 0) > 0;
    }
    return (sys['Life Support']?.current ?? 0) > 0;
  }

  private formatCrewCallout(name: string | null, maxChars: number): string {
    if (!name) return '-- OPEN --';
    const upper = name.trim().toUpperCase();
    return upper.length > maxChars ? `${upper.slice(0, Math.max(1, maxChars - 1))}.` : upper;
  }

  private renderBridgeCrewOverlay(
    g: Graphics,
    state: SpaceCombatState,
    W: number,
    H: number,
    party?: Character[]
  ): void {
    const marginX = 20;
    const stripGap = 6;
    const cardH = 34;
    const maxStripW = Math.min(W - marginX * 2, 500);
    const cardW = Math.max(82, Math.floor((maxStripW - stripGap * (this.stationSlots.length - 1)) / this.stationSlots.length));
    const totalW = cardW * this.stationSlots.length + stripGap * (this.stationSlots.length - 1);
    const startX = marginX;
    const startY = Math.max(48, H - cardH - 18);
    const maxNameChars = cardW < 102 ? 8 : 11;

    // Header tag docked cleanly above the bottom-left bridge crew strip
    this.stationHeaderText.x = startX + 2;
    this.stationHeaderText.y = startY - 13;

    // Subtle brass baseline accent connecting the station strip
    g.moveTo(startX, startY - 2)
      .lineTo(startX + totalW, startY - 2)
      .stroke({ color: 0xeab308, width: 1, alpha: 0.45 });

    const pulse = 0.65 + 0.35 * Math.sin(this.time * 4.2);

    this.stationSlots.forEach((slot, idx) => {
      const x = startX + idx * (cardW + stripGap);
      const y = startY;
      const cut = 6;
      const crewName = this.resolveStationName(state, slot.role, party);
      const manned = crewName !== null;
      const healthy = this.isStationSystemHealthy(state, slot.role);
      const sensorActive = slot.role === 'sensors' && state.scannedEnemy;

      // 1988 Anime OVA chamfered bridge console plaque
      g.poly([
        x, y,
        x + cardW - cut, y,
        x + cardW, y + cut,
        x + cardW, y + cardH,
        x + cut, y + cardH,
        x, y + cardH - cut,
      ])
        .fill({ color: sensorActive ? 0x172554 : 0x071126, alpha: 0.86 })
        .stroke({
          color: manned ? (healthy ? slot.accent : 0xf59e0b) : 0x334155,
          width: sensorActive ? 1.75 : 1.2,
          alpha: manned ? 0.85 : 0.55,
        });

      // Left vertical color bar (tactical station indicator)
      g.rect(x + 1.5, y + 4, 2.5, cardH - 10).fill({
        color: manned ? (healthy ? slot.accent : 0xef4444) : 0x475569,
        alpha: manned ? 0.95 : 0.45,
      });

      // Live telemetry LED dot
      const ledColor = !manned ? 0x475569 : healthy ? slot.accent : 0xef4444;
      g.circle(x + cardW - 10, y + 9, 2.5).fill({
        color: ledColor,
        alpha: manned ? pulse : 0.4,
      });

      slot.roleText.x = x + 8;
      slot.roleText.y = y + 4;
      slot.roleText.style.fill = manned ? slot.accentHex : '#64748b';

      slot.nameText.text = this.formatCrewCallout(crewName, maxNameChars);
      slot.nameText.x = x + 8;
      slot.nameText.y = y + 17;
      slot.nameText.style.fill = manned ? '#f8fafc' : '#64748b';
    });

    // Top-right compact bridge telemetry badge (below title line so zero overlap)
    const medName = this.resolveStationName(state, 'medical', party);
    const pills: string[] = [];
    if (state.helmEvasionBonus > 0 || state.helmSpeedBonus > 0) {
      pills.push(`HELM +${state.helmSpeedBonus}SPD/+${state.helmEvasionBonus}EVA`);
    }
    if (state.sensorLockBonus > 0) {
      pills.push(`LOCK +${state.sensorLockBonus}`);
    }
    if (medName) {
      pills.push(`MED ${this.formatCrewCallout(medName, 9)}`);
    }
    if (pills.length > 0 && W >= 420) {
      this.telemetryText.visible = true;
      this.telemetryText.text = pills.join('  |  ');
      const padX = 10;
      const badgeW = Math.ceil(this.telemetryText.width) + padX * 2;
      const badgeH = 20;
      const bx = W - badgeW - 20;
      const by = 36;
      const cut = 5;

      g.poly([
        bx + cut, by,
        bx + badgeW, by,
        bx + badgeW, by + badgeH - cut,
        bx + badgeW - cut, by + badgeH,
        bx, by + badgeH,
        bx, by + cut,
      ])
        .fill({ color: 0x071126, alpha: 0.82 })
        .stroke({
          color: state.sensorLockBonus > 0 ? 0xfacc15 : 0x38bdf8,
          width: 1.1,
          alpha: 0.72,
        });

      this.telemetryText.x = bx + padX;
      this.telemetryText.y = by + 4;
    } else {
      this.telemetryText.visible = false;
    }
  }

  public render(state: SpaceCombatState, deltaMs: number, party?: Character[]): void {
    this.time += deltaMs * 0.001;
    const W = this.app.screen.width;
    const H = this.app.screen.height;
    const g = this.gfx;
    g.clear();

    // Deep space indigo backdrop
    g.rect(0, 0, W, H).fill(0x040714);

    // Subtle planetary horizon glow
    g.circle(W * 0.5, H * 1.45, H * 0.72).fill({ color: 0x1e3a8a, alpha: 0.28 });
    g.circle(W * 0.5, H * 1.45, H * 0.72).stroke({ color: 0x38bdf8, width: 2, alpha: 0.35 });

    // Scrolling OVA starfield
    for (const st of this.stars) {
      st.x = (st.x - st.speed + 1) % 1;
      g.rect(st.x * W, st.y * H, st.s, st.s).fill({ color: 0xe2e8f0, alpha: 0.5 + 0.4 * Math.sin(this.time * 2 + st.x * 10) });
    }

    const enemy = state.enemyShip;
    const cx = W * 0.5;
    const cy = H * 0.46 + Math.sin(this.time * 1.8) * 8;

    // Draw enemy warship scaled by range band (0=huge .. 8=distant)
    if (enemy && enemy.systems['Hull'].current > 0) {
      const scale = Math.max(0.45, 1.55 - state.range * 0.13);
      const hullLen = 180 * scale;
      const hullH = 44 * scale;

      // Thruster plasma plume
      const flame = 28 * scale + Math.sin(this.time * 28) * 8 * scale;
      g.poly([
        cx + hullLen * 0.45, cy - hullH * 0.25,
        cx + hullLen * 0.45 + flame, cy,
        cx + hullLen * 0.45, cy + hullH * 0.25,
      ]).fill({ color: 0x38bdf8, alpha: 0.85 });

      // Dorsal & ventral retro fins (1988 space-opera silhouette)
      g.poly([
        cx + hullLen * 0.15, cy - hullH * 0.4,
        cx + hullLen * 0.48, cy - hullH * 1.25,
        cx + hullLen * 0.42, cy - hullH * 0.3,
      ]).fill(0xb91c1c).stroke({ color: 0x090d16, width: 2.5 });
      g.poly([
        cx + hullLen * 0.15, cy + hullH * 0.4,
        cx + hullLen * 0.48, cy + hullH * 1.25,
        cx + hullLen * 0.42, cy + hullH * 0.3,
      ]).fill(0x991b1b).stroke({ color: 0x090d16, width: 2.5 });

      // Main sleek metallic hull
      g.poly([
        cx - hullLen * 0.62, cy,
        cx - hullLen * 0.15, cy - hullH * 0.48,
        cx + hullLen * 0.45, cy - hullH * 0.36,
        cx + hullLen * 0.5, cy + hullH * 0.36,
        cx - hullLen * 0.15, cy + hullH * 0.48,
      ]).fill(0xdbeafe).stroke({ color: 0x090d16, width: 3 });

      // Crimson racing stripe + gold tactical trim
      g.moveTo(cx - hullLen * 0.5, cy)
        .lineTo(cx + hullLen * 0.44, cy)
        .stroke({ color: 0xdc2626, width: Math.max(3, 6 * scale) });
      // Cockpit canopy glow
      g.ellipse(cx - hullLen * 0.22, cy - hullH * 0.18, 16 * scale, 6 * scale)
        .fill(0x38bdf8)
        .stroke({ color: 0x090d16, width: 2 });

      // Subsystem lock-on reticle (hidden when Sensors are offline)
      if (!state.sensorsBlinded) {
        const subOffsets: Record<string, [number, number]> = {
          Hull: [0, 0],
          Sensors: [-hullLen * 0.42, -hullH * 0.12],
          Control: [-hullLen * 0.22, -hullH * 0.2],
          'Life Support': [0, hullH * 0.18],
          Fuel: [hullLen * 0.22, hullH * 0.12],
          Engines: [hullLen * 0.42, 0],
          Weapons: [-hullLen * 0.08, -hullH * 0.45],
        };
        const [ox, oy] = subOffsets[state.targetSubsystem] ?? [0, 0];
        const rx = cx + ox;
        const ry = cy + oy;
        const rad = 22 + Math.sin(this.time * 6) * 3;
        g.circle(rx, ry, rad).stroke({ color: 0xfacc15, width: 2, alpha: 0.9 });
        g.moveTo(rx - rad - 8, ry).lineTo(rx - rad + 4, ry)
          .moveTo(rx + rad - 4, ry).lineTo(rx + rad + 8, ry)
          .moveTo(rx, ry - rad - 8).lineTo(rx, ry - rad + 4)
          .moveTo(rx, ry + rad - 4).lineTo(rx, ry + rad + 8)
          .stroke({ color: 0xf43f5e, width: 2 });
      }
    }

    // Weapon volley flash
    const now = performance.now();
    if (now < this.flashUntil) {
      const a = (this.flashUntil - now) / 260;
      g.moveTo(W * 0.18, H).lineTo(cx, cy).stroke({ color: this.flashColor, width: 5, alpha: a });
      g.moveTo(W * 0.82, H).lineTo(cx, cy).stroke({ color: this.flashColor, width: 5, alpha: a });
      g.circle(cx, cy, 42 * (1 - a * 0.5)).fill({ color: 0xfef08a, alpha: a * 0.65 });
    }

    // Bridge targeting HUD brackets
    g.rect(12, 12, W - 24, H - 24).stroke({ color: 0x38bdf8, width: 1.5, alpha: 0.35 });
    const shortHeader = W < 860;
    this.titleText.style.fontSize = shortHeader ? 12 : 13;
    this.titleText.text = state.sensorsBlinded
      ? 'TACTICAL BRIDGE // SENSORS OFFLINE — TARGET TELEMETRY BLINDED'
      : enemy
      ? shortHeader
        ? `BRIDGE // ${enemy.name.toUpperCase()} // ${getRangeBandName(state.range)} // LOCK: ${state.targetSubsystem.toUpperCase()}`
        : `TACTICAL BRIDGE // TARGET: ${enemy.name.toUpperCase()} // RANGE: ${getRangeBandName(state.range)} // LOCK: ${state.targetSubsystem.toUpperCase()}`
      : 'TACTICAL BRIDGE // NO HOSTILE CONTACTS';

    // 1988 Anime OVA Bridge Crew Assignments telemetry strip (bottom-left) + status badge (top-right)
    this.renderBridgeCrewOverlay(g, state, W, H, party);
  }
}
