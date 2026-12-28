import type { Character, RulesData } from '../engine/types';
import {
  type CampaignFlags,
  getActiveMissionSummary,
  isMercuryUnlocked,
} from '../engine/campaignState';
import { hdAssetUrl } from '../engine/assetUrl';
import {
  computeSolarBodyPositions,
  type DeepSpaceEncounter,
  getOrbitingBody,
  SOLAR_BODIES,
  SOLAR_GRID_SIZE,
  SOLAR_SUN_X,
  SOLAR_SUN_Y,
  type SolarBodyPosition,
  type SolarLandingOption,
  type SolarNavState,
  stepSolarShip,
} from '../engine/solarNavigation';
import {
  SHIP_MAX_MED_SUPPLIES,
  type PersistentShipState,
  getShipMedSupplies,
  useShipMedBay,
} from '../engine/shipSystems';
import { evaluateSkillCheck, getSkillTotal } from '../engine/rulesEngine';

export interface SolarSystemViewCallbacks {
  onOpenSalvation: () => void;
  onEnterSector: (eclKey: string) => void;
  onOpenOverland: (planet: 'mars' | 'venus') => void;
  onStartAuxiliary: (eclKey: string) => void;
  onOpenSpaceport: (portName: string, flavor: string) => void;
  onOpenDrydock: () => void;
  onSalvageAsteroid: (bodyId: string, bodyName: string) => void;
  onStepAdvanceTime: () => void;
  onEngageSpaceCombat: (enemyShipIndex: number, title?: string) => void;
  onGrantFuelGift: (amount: number) => void;
  onRefreshHud: () => void;
  onToast: (msg: string) => void;
  onLog: (msg: string, tone: 'info' | 'hit' | 'miss' | 'hazard' | 'victory') => void;
}

const activeSolarCleanup = new WeakMap<HTMLElement, () => void>();

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function getBestPartySkill(
  rules: RulesData,
  party: Character[],
  skillId: number
): { member: Character | null; total: number } {
  let best: Character | null = null;
  let bestTotal = 0;
  for (const ch of party) {
    if (ch.status !== 'Okay') continue;
    const t = getSkillTotal(rules, ch, skillId);
    if (!best || t > bestTotal) {
      best = ch;
      bestTotal = t;
    }
  }
  return { member: best, total: bestTotal };
}

/**
 * Authentic ECL2_B34 Deep-Space Contact Modal:
 * HAIL -> BLUFF (Fast Talk/Convince) / INTIMIDATE / ASK FOR HELP / ATTACK / FLEE (Pilot Rocket)
 */
export function openDeepSpaceHailDialog(
  encounter: DeepSpaceEncounter,
  rules: RulesData,
  party: Character[],
  cb: {
    onAttack: (enemyShipIndex: number) => void;
    onResolved: (msg: string, tone: 'info' | 'victory' | 'hazard') => void;
    onFuelGift: (amount: number) => void;
  }
): void {
  document.querySelector('#space-hail-dialog')?.remove();
  const dlg = document.createElement('dialog');
  dlg.id = 'space-hail-dialog';
  dlg.className = 'ova-dialog';

  const bluffCheck = getBestPartySkill(rules, party, 76); // Fast Talk/Convince
  const intimCheck = getBestPartySkill(rules, party, 72); // Intimidate
  const commoCheck = getBestPartySkill(rules, party, 9); // Commo Operation
  const pilotCheck = getBestPartySkill(rules, party, 51); // Pilot Rocket

  let stage: 'contact' | 'hailed' = 'contact';
  let hailNote = '';

  const closeAndClean = () => {
    if (dlg.open) dlg.close();
    dlg.remove();
  };

  const render = () => {
    const isHeavy = encounter.kind === 'ram_heavy';
    const isFriendly = encounter.kind === 'civilian_freighter';
    const borderCls = isHeavy
      ? 'border-rose-500 shadow-rose-500/30'
      : isFriendly
      ? 'border-emerald-400 shadow-emerald-500/20'
      : 'border-amber-400 shadow-amber-500/25';

    dlg.innerHTML = `
      <div class="w-[min(94vw,640px)] rounded-2xl bg-slate-950 border-2 ${borderCls} shadow-2xl overflow-hidden font-mono text-slate-100">
        <div class="relative h-36 bg-black overflow-hidden border-b border-slate-800">
          <video
            src="${hdAssetUrl('/hd_assets/cutscenes/CS_SPACE_INTERCEPT_CLASS_0_4.mp4')}"
            poster="${hdAssetUrl('/hd_assets/stills/BIGPIC3_116.png')}"
            autoplay loop muted playsinline
            class="w-full h-full object-cover opacity-80"
          ></video>
          <div class="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/35 to-transparent"></div>
          <div class="absolute top-3 left-3 px-2 py-0.5 rounded bg-slate-950/85 border border-sky-400/50 text-[10px] text-sky-300 tracking-widest uppercase">
            ECL2_B34 // DEEP-SPACE SENSOR CONTACT
          </div>
          <div class="absolute bottom-3 left-4 right-4">
            <h2 class="text-lg font-black italic ${
              isHeavy ? 'text-rose-300' : isFriendly ? 'text-emerald-300' : 'text-amber-300'
            }">${escapeHtml(encounter.title)}</h2>
            <p class="text-xs text-slate-200">${escapeHtml(encounter.subtitle)}</p>
          </div>
        </div>

        <div class="p-4 space-y-3">
          ${
            hailNote
              ? `<div class="rounded-lg bg-slate-900 border border-sky-400/40 px-3 py-2 text-xs text-sky-200 leading-relaxed">${escapeHtml(hailNote)}</div>`
              : ''
          }

          ${
            stage === 'contact'
              ? `
            <div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <button id="hail-open" type="button" class="px-3 py-2.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-black text-xs cursor-pointer">
                📡 HAIL VESSEL
                <div class="text-[9px] font-normal opacity-85">Commo ${commoCheck.total}%</div>
              </button>
              <button id="hail-attack" type="button" class="px-3 py-2.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-black text-xs cursor-pointer">
                ⚔ ATTACK (MODE 4)
                <div class="text-[9px] font-normal opacity-85">Engage &amp; Board!</div>
              </button>
              <button id="hail-flee" type="button" class="px-3 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-200 font-bold text-xs cursor-pointer">
                💨 FLEE / EVADE
                <div class="text-[9px] font-normal text-sky-300">Pilot ${pilotCheck.total}%</div>
              </button>
            </div>
          `
              : `
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button id="hail-bluff" type="button" class="px-3 py-2.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs cursor-pointer">
                🎭 BLUFF CLEARANCE
                <div class="text-[9px] font-normal opacity-85">${escapeHtml(bluffCheck.member?.name ?? 'Crew')}: Fast Talk ${bluffCheck.total}%</div>
              </button>
              <button id="hail-intim" type="button" class="px-3 py-2.5 rounded-lg bg-purple-500 hover:bg-purple-400 text-slate-950 font-black text-xs cursor-pointer">
                💢 INTIMIDATE
                <div class="text-[9px] font-normal opacity-85">${escapeHtml(intimCheck.member?.name ?? 'Crew')}: Intimidate ${intimCheck.total}%</div>
              </button>
              ${
                encounter.canAskHelp
                  ? `<button id="hail-help" type="button" class="px-3 py-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs cursor-pointer">
                      ⛽ ASK FOR FUEL / INFO
                      <div class="text-[9px] font-normal opacity-85">Friendly civilian channel</div>
                    </button>`
                  : `<button id="hail-flee" type="button" class="px-3 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-200 font-bold text-xs cursor-pointer">
                      💨 BREAK CONTACT &amp; FLEE
                      <div class="text-[9px] font-normal text-sky-300">Pilot ${pilotCheck.total}%</div>
                    </button>`
              }
              <button id="hail-attack" type="button" class="px-3 py-2.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-black text-xs cursor-pointer">
                ⚔ OPEN FIRE (MODE 4)
                <div class="text-[9px] font-normal opacity-85">Battle &amp; Boarding Action</div>
              </button>
            </div>
          `
          }
        </div>
      </div>
    `;

    dlg.querySelector('#hail-open')?.addEventListener('click', () => {
      stage = 'hailed';
      const commoOk = evaluateSkillCheck(Math.max(25, commoCheck.total), 1).success;
      hailNote = isFriendly
        ? 'FREIGHTER CAPTAIN: "NEO colors? Good to see friendly transponders out here. Need spare propellant or heading updates?"'
        : commoOk
        ? `COMMS OPEN (${commoCheck.member?.name ?? 'Ops'} locked clean channel): "Unidentified vessel, transmit your RAM patrol cipher immediately or prepare to be boarded!"`
        : 'STATIC-HEAVY HAIL: "Cut your drives and identify yourself immediately!"';
      render();
    });

    dlg.querySelector('#hail-bluff')?.addEventListener('click', () => {
      const res = evaluateSkillCheck(Math.max(25, bluffCheck.total), isHeavy ? 3 : 2);
      closeAndClean();
      if (res.success || isFriendly) {
        cb.onResolved(
          `BLUFF SUCCESS (${bluffCheck.member?.name ?? 'Crew'}): Transmitted convincing cargo clearance — vessel broke off intercept!`,
          'victory'
        );
      } else {
        cb.onResolved('BLUFF FAILED! Hostile ship saw through your cover — battle stations!', 'hazard');
        cb.onAttack(encounter.enemyShipIndex);
      }
    });

    dlg.querySelector('#hail-intim')?.addEventListener('click', () => {
      const res = evaluateSkillCheck(Math.max(20, intimCheck.total), isHeavy ? 3 : 2);
      closeAndClean();
      if (res.success && !isHeavy) {
        cb.onResolved(
          `INTIMIDATE SUCCESS (${intimCheck.member?.name ?? 'Crew'}): Threatened orbital bombardment — hostile patrol vectored away!`,
          'victory'
        );
      } else {
        cb.onResolved(
          isHeavy
            ? 'RAM Heavy Cruiser "Mohave" laughs off your threat — weapons hot!'
            : 'INTIMIDATE FAILED! Hostile ship locks weapons!',
          'hazard'
        );
        cb.onAttack(encounter.enemyShipIndex);
      }
    });

    dlg.querySelector('#hail-help')?.addEventListener('click', () => {
      closeAndClean();
      cb.onFuelGift(35);
      cb.onResolved('Friendly Belt freighter transferred +35 emergency fuel units and wished you clear skies!', 'victory');
    });

    dlg.querySelector('#hail-flee')?.addEventListener('click', () => {
      const res = evaluateSkillCheck(Math.max(30, pilotCheck.total), isFriendly ? 0 : 2);
      closeAndClean();
      if (res.success || isFriendly) {
        cb.onResolved(
          `EVADED (${pilotCheck.member?.name ?? 'Helm'}): Burned hard on tangential vector and shook off contact!`,
          'victory'
        );
      } else {
        cb.onResolved('EVASION FAILED! Hostile patrol closed into firing range!', 'hazard');
        cb.onAttack(encounter.enemyShipIndex);
      }
    });

    dlg.querySelector('#hail-attack')?.addEventListener('click', () => {
      closeAndClean();
      cb.onAttack(encounter.enemyShipIndex);
    });
  };

  dlg.addEventListener('cancel', (e) => e.preventDefault());
  document.body.appendChild(dlg);
  render();
  dlg.showModal();
}

/**
 * Warship Hunt Modal (quick access to hunt & board Hubble / Adder / RAM Heavy Cruiser Mohave)
 */
function openWarshipScannerDialog(onEngage: (shipIdx: number, label: string) => void): void {
  document.querySelector('#warship-scanner-dialog')?.remove();
  const dlg = document.createElement('dialog');
  dlg.id = 'warship-scanner-dialog';
  dlg.className = 'ova-dialog';
  dlg.innerHTML = `
    <div class="w-[min(94vw,660px)] rounded-2xl bg-slate-950 border-2 border-rose-500/80 shadow-2xl p-5 font-mono text-slate-100 space-y-4">
      <div class="flex items-center justify-between border-b border-slate-800 pb-3">
        <div>
          <div class="text-[10px] tracking-[0.25em] text-rose-300 uppercase">TACTICAL INTERCEPT SCANNER</div>
          <h2 class="text-lg font-black italic text-amber-300">HUNT &amp; BOARD HOSTILE WARSHIPS</h2>
        </div>
        <button id="ws-close" type="button" class="px-3 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-600 text-xs cursor-pointer">CLOSE [ESC]</button>
      </div>
      <p class="text-xs text-slate-300">
        Lock onto a hostile RAM warship signature in Mode 4 space combat. Close to Ramming Range (0) and press <strong>BOARD</strong> to storm its unique interior deck!
      </p>
      <div class="grid grid-cols-1 gap-2.5">
        <button data-ws-idx="0" type="button" class="text-left p-3 rounded-xl bg-slate-900 hover:bg-slate-800 border border-sky-400/60 transition cursor-pointer flex items-center justify-between gap-3">
          <div>
            <div class="text-sm font-black text-sky-200">SCOUT CRUISER "HUBBLE"</div>
            <div class="text-[11px] text-slate-400">Hull 200 • Speed 3 • 20 Crew • Interior Deck 2-35 • +600 CR Prize</div>
          </div>
          <span class="px-2.5 py-1 rounded bg-sky-500/20 border border-sky-400 text-sky-200 text-xs font-bold shrink-0">INTERCEPT →</span>
        </button>
        <button data-ws-idx="1" type="button" class="text-left p-3 rounded-xl bg-slate-900 hover:bg-slate-800 border border-amber-400/60 transition cursor-pointer flex items-center justify-between gap-3">
          <div>
            <div class="text-sm font-black text-amber-200">MEDIUM CRUISER "ADDER"</div>
            <div class="text-[11px] text-slate-400">Hull 600 • Heavy Accel Gun • 50 Crew • Interior Deck 3-52 • +1,100 CR Prize</div>
          </div>
          <span class="px-2.5 py-1 rounded bg-amber-500/20 border border-amber-400 text-amber-200 text-xs font-bold shrink-0">INTERCEPT →</span>
        </button>
        <button data-ws-idx="2" type="button" class="text-left p-3 rounded-xl bg-slate-900 hover:bg-slate-800 border-2 border-rose-500/80 shadow-lg shadow-rose-500/15 transition cursor-pointer flex items-center justify-between gap-3">
          <div>
            <div class="text-sm font-black text-rose-300">★ RAM HEAVY CRUISER "MOHAVE"</div>
            <div class="text-[11px] text-slate-300">Hull 2,000 • AC 4 • 135 Crew • Capital Deck 4-67 • +2,500 CR Prize!</div>
          </div>
          <span class="px-2.5 py-1 rounded bg-rose-500 text-white text-xs font-black shrink-0">INTERCEPT →</span>
        </button>
      </div>
    </div>
  `;
  dlg.querySelector('#ws-close')?.addEventListener('click', () => {
    dlg.close();
    dlg.remove();
  });
  dlg.querySelectorAll<HTMLButtonElement>('[data-ws-idx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.wsIdx);
      dlg.close();
      dlg.remove();
      onEngage(idx, idx === 2 ? 'RAM Heavy Cruiser "Mohave"' : idx === 1 ? 'Medium Cruiser "Adder"' : 'Scout Cruiser "Hubble"');
    });
  });
  document.body.appendChild(dlg);
  dlg.showModal();
}

export function renderLiveSolarSystemView(
  mount: HTMLElement,
  navState: SolarNavState,
  flags: CampaignFlags,
  shipState: PersistentShipState,
  rules: RulesData,
  party: Character[],
  cb: SolarSystemViewCallbacks
): void {
  // Clean up any previous animation loop / listeners attached to mount
  activeSolarCleanup.get(mount)?.();

  const mission = getActiveMissionSummary(flags);
  const mercuryOpen = isMercuryUnlocked(flags);
  const hullPct = Math.max(
    0,
    Math.round(((shipState.maxHull - shipState.hullDamage) / Math.max(1, shipState.maxHull)) * 100)
  );

  // Pre-generate deterministic starfield for 1988 Anime OVA deep-space backdrop
  const stars = Array.from({ length: 140 }, (_, i) => {
    const s1 = Math.sin(i * 127.1 + 311.7) * 43758.5453;
    const s2 = Math.sin(i * 269.5 + 183.3) * 43758.5453;
    const s3 = Math.sin(i * 419.2 + 71.9) * 43758.5453;
    return {
      nx: s1 - Math.floor(s1),
      ny: s2 - Math.floor(s2),
      size: 0.7 + (s3 - Math.floor(s3)) * 1.6,
      phase: (i * 0.73) % (Math.PI * 2),
      tint: i % 9 === 0 ? '#7dd3fc' : i % 13 === 0 ? '#fde68a' : '#e2e8f0',
    };
  });

  // Belt dust specks
  const beltSpecks = Array.from({ length: 75 }, (_, i) => ({
    angle: (i / 75) * Math.PI * 2 + ((i * 17) % 10) * 0.03,
    radius: 8.3 + ((i * 29) % 100) * 0.009,
    size: 0.8 + (i % 3) * 0.5,
  }));

  mount.innerHTML = `
    <div class="absolute inset-0 z-20 flex flex-col bg-slate-950 overflow-hidden font-mono text-slate-100">
      <!-- Top Bridge Telemetry Strip -->
      <div class="shrink-0 flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-slate-900/95 border-b border-sky-400/40">
        <div class="min-w-0">
          <div class="text-[10px] tracking-[0.28em] text-sky-300 uppercase">ECL2_B34 // ORBITAL ASTROGATOR HELM (22×22 LIVE ORBITS)</div>
          <div class="flex flex-wrap items-center gap-2">
            <h2 class="text-base sm:text-lg font-black italic text-amber-300">SOLAR SYSTEM FLIGHT DECK</h2>
            <span class="text-[11px] text-emerald-300 truncate">${escapeHtml(mission.actLabel)}: ${escapeHtml(mission.title)}</span>
          </div>
        </div>
        <div class="flex flex-wrap items-center gap-2 text-[11px]">
          <div id="sol-telemetry-pill" class="px-2.5 py-1 rounded bg-slate-950 border border-slate-700 flex items-center gap-2.5">
            <span class="text-amber-300 font-bold">${escapeHtml(shipState.shipName.toUpperCase())}</span>
            <span id="sol-fuel-val" class="${shipState.fuel < 25 ? 'text-rose-400 font-bold' : 'text-sky-300'}">FUEL ${shipState.fuel}/${shipState.maxFuel}</span>
            <span class="${hullPct < 60 ? 'text-rose-400 font-bold' : 'text-emerald-300'}">HULL ${hullPct}%</span>
            <span id="sol-med-val" class="${getShipMedSupplies(shipState) <= 2 ? 'text-amber-300 font-bold' : 'text-emerald-300'}">MED ${getShipMedSupplies(shipState)}/${SHIP_MAX_MED_SUPPLIES}</span>
          </div>
          <button id="sol-hunt-warship" type="button" class="dev-only-control hidden px-2.5 py-1 rounded bg-rose-600/25 hover:bg-rose-600/45 border border-rose-400/70 text-rose-200 font-bold cursor-pointer">
            🎯 HUNT WARSHIP (DEV)
          </button>
          <button id="sol-medbay" type="button" title="Onboard Ship Med-Bay (OG ECL2_B34): treat any living operative including Comatose using ship medical supplies" class="px-2.5 py-1 rounded bg-emerald-500/20 hover:bg-emerald-500/35 border border-emerald-400/70 text-emerald-200 font-bold cursor-pointer">
            ✚ SHIP MED-BAY
          </button>
          <button id="sol-drydock" type="button" class="px-2.5 py-1 rounded bg-sky-500/20 hover:bg-sky-500/35 border border-sky-400/70 text-sky-200 font-bold cursor-pointer">
            🔧 DRYDOCK
          </button>
        </div>
      </div>

      <!-- Main Split Bridge: Interactive 22x22 Orbital Canvas + Right Helm/Orbit Console -->
      <div class="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
        <!-- Left/Center: Live Star-Chart Canvas -->
        <div class="relative flex-1 min-h-[320px] bg-slate-950 flex items-center justify-center overflow-hidden">
          <canvas id="solar-chart-canvas" class="w-full h-full block cursor-crosshair"></canvas>

          <!-- Floating Bottom-Left Flight Controls Hint -->
          <div class="pointer-events-none absolute bottom-3 left-3 px-2.5 py-1.5 rounded-lg bg-slate-950/85 border border-sky-400/35 text-[10px] text-slate-300 backdrop-blur-sm">
            <span class="text-amber-300 font-bold">CLICK ANY PLANET OR TILE</span> to fly • <span class="text-sky-300">WASD / ARROWS / QEZC</span> 8-way thrusters • Planets &amp; 8 Belt Asteroids orbit live!
          </div>

          <!-- Floating Top-Left Coords & Autopilot Stop -->
          <div class="absolute top-3 left-3 flex items-center gap-2">
            <div id="sol-coords-badge" class="px-2.5 py-1 rounded bg-slate-950/85 border border-amber-400/40 text-[10px] text-amber-200">
              POS (${navState.shipX}, ${navState.shipY}) • PHASE ${navState.orbitPhase}
            </div>
            <button id="sol-stop-auto" type="button" class="hidden px-2.5 py-1 rounded bg-rose-600 hover:bg-rose-500 text-white text-[10px] font-bold cursor-pointer">
              ■ CUT THRUSTERS
            </button>
          </div>
        </div>

        <!-- Right: Orbit Scanner, Docking Menu & Quick Nav Console -->
        <aside class="w-full lg:w-96 shrink-0 border-t lg:border-t-0 lg:border-l border-sky-400/35 bg-slate-900/95 flex flex-col overflow-y-auto p-3.5 space-y-3">
          <!-- Dynamic Orbiting / Scanned Body Panel -->
          <div id="sol-orbit-panel" class="space-y-2.5"></div>

          <!-- Compact 8-Way Thruster Pad -->
          <div class="rounded-xl bg-slate-950/85 border border-slate-800 p-3 space-y-2">
            <div class="flex items-center justify-between text-[10px] text-sky-300 uppercase">
              <span class="font-bold">MANUAL 8-WAY THRUSTERS</span>
              <span class="text-slate-400">-1 FUEL / +3 DAYS</span>
            </div>
            <div class="grid grid-cols-3 gap-1.5 max-w-[200px] mx-auto">
              ${[
                ['↖', -1, -1, 'Q'],
                ['↑', 0, -1, 'W'],
                ['↗', 1, -1, 'E'],
                ['←', -1, 0, 'A'],
                ['●', 0, 0, 'HOLD'],
                ['→', 1, 0, 'D'],
                ['↙', -1, 1, 'Z'],
                ['↓', 0, 1, 'S'],
                ['↘', 1, 1, 'C'],
              ]
                .map(([sym, dx, dy, k]) =>
                  dx === 0 && dy === 0
                    ? `<div class="h-8 rounded bg-slate-900 border border-slate-800 flex items-center justify-center text-[9px] text-amber-300 font-bold">HELM</div>`
                    : `<button data-thrust-dx="${dx}" data-thrust-dy="${dy}" type="button" title="Thrust (${k})" class="h-8 rounded bg-slate-900 hover:bg-sky-500/30 border border-slate-700 hover:border-sky-400 text-sky-200 font-bold text-sm cursor-pointer">${sym}</button>`
                )
                .join('')}
            </div>
          </div>

          <!-- Quick Target Lock Dropdown (Plots Autopilot Course to any of the 13 Orbiting Bodies) -->
          <div class="rounded-xl bg-slate-950/85 border border-slate-800 p-3 space-y-2">
            <div class="text-[10px] font-bold text-amber-300 uppercase tracking-wider">ASTROGATOR COURSE PLOTTER (13 BODIES)</div>
            <div class="flex gap-1.5">
              <select id="sol-course-select" aria-label="Select destination body" class="flex-1 min-w-0 rounded bg-slate-900 border border-slate-700 px-2 py-1.5 text-xs text-slate-100">
                ${SOLAR_BODIES.map((b) => {
                  const tag =
                    b.id === 'earth'
                      ? 'HQ + Tycho Luna'
                      : b.id === 'ceres'
                      ? flags.act3AsteroidCleared
                        ? '✓ Intel 1'
                        : '★ Intel 1'
                      : b.id === 'mars'
                      ? flags.act4MarsCleared
                        ? '✓ Intel 2'
                        : '★ Intel 2'
                      : b.id === 'venus'
                      ? flags.act5VenusCleared
                        ? '✓ Intel 3'
                        : '★ Intel 3'
                      : b.id === 'mercury'
                      ? mercuryOpen
                        ? '★ FINALE'
                        : 'Hielo Port'
                      : b.kind === 'asteroid'
                      ? 'Belt Asteroid'
                      : 'Outer Rim';
                  return `<option value="${b.id}">${b.name} (${tag})</option>`;
                }).join('')}
              </select>
              <button id="sol-plot-go" type="button" class="px-3 py-1.5 rounded bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs cursor-pointer shrink-0">
                FLY →
              </button>
            </div>
          </div>
        </aside>
      </div>
    </div>
  `;

  const canvas = mount.querySelector<HTMLCanvasElement>('#solar-chart-canvas')!;
  const ctx = canvas.getContext('2d')!;
  const orbitPanel = mount.querySelector<HTMLElement>('#sol-orbit-panel')!;
  const coordsBadge = mount.querySelector<HTMLElement>('#sol-coords-badge')!;
  const fuelValEl = mount.querySelector<HTMLElement>('#sol-fuel-val')!;
  const medValEl = mount.querySelector<HTMLElement>('#sol-med-val')!;
  const stopAutoBtn = mount.querySelector<HTMLButtonElement>('#sol-stop-auto')!;

  const refreshMedTelemetry = () => {
    const curMed = getShipMedSupplies(shipState);
    medValEl.textContent = `MED ${curMed}/${SHIP_MAX_MED_SUPPLIES}`;
    medValEl.className = curMed <= 2 ? 'text-amber-300 font-bold' : 'text-emerald-300';
  };

  const openShipMedBayModal = () => {
    document.querySelector('#ship-medbay-dialog')?.remove();
    const dlg = document.createElement('dialog');
    dlg.id = 'ship-medbay-dialog';
    dlg.className = 'ova-dialog';
    let notice = 'Select any living injured or Comatose operative to treat (1 ship medical supply per operative).';

    const renderMed = () => {
      const sup = getShipMedSupplies(shipState);
      dlg.innerHTML = `
        <div class="bg-slate-950 border-2 border-emerald-400/90 rounded-2xl p-5 w-[min(94vw,640px)] max-h-[86vh] flex flex-col gap-4 text-slate-100 font-mono shadow-2xl shadow-emerald-500/20 overflow-y-auto">
          <div class="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
            <div>
              <div class="text-[10px] tracking-[0.26em] text-emerald-300 uppercase">ECL2_B34 // ONBOARD MEDICAL BAY</div>
              <h2 class="text-xl font-black italic text-amber-300">${escapeHtml(shipState.shipName.toUpperCase())} — SICKBAY</h2>
            </div>
            <div class="flex items-center gap-2">
              <span class="px-3 py-1 rounded-lg border text-xs font-black ${
                sup > 0
                  ? 'bg-emerald-500/20 border-emerald-400/70 text-emerald-200'
                  : 'bg-rose-500/20 border-rose-400/70 text-rose-200'
              }">MED SUPPLIES: ${sup}/${SHIP_MAX_MED_SUPPLIES}</span>
              <button id="medbay-close" type="button" autofocus class="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-xs font-bold text-slate-200 cursor-pointer">CLOSE [ESC]</button>
            </div>
          </div>

          <div class="space-y-2">
            ${party
              .map((ch, idx) => {
                const isDead = ch.status === 'Dead';
                const needsCare = !isDead && (ch.status !== 'Okay' || ch.hpCurrent < ch.hpMax || ch.effects.length > 0);
                const canTreat = needsCare && sup > 0;
                return `
                  <div class="rounded-xl p-3 border flex flex-wrap items-center justify-between gap-3 ${
                    isDead
                      ? 'bg-slate-900/60 border-rose-500/40'
                      : needsCare
                      ? 'bg-slate-900 border-amber-400/60'
                      : 'bg-slate-900/70 border-slate-800'
                  }">
                    <div class="min-w-0">
                      <div class="text-xs font-black text-amber-200">${escapeHtml(ch.name)}</div>
                      <div class="text-[11px] text-slate-300">
                        HP <span class="font-bold ${ch.hpCurrent < ch.hpMax ? 'text-amber-300' : 'text-emerald-300'}">${ch.hpCurrent}/${ch.hpMax}</span>
                        • Status: <span class="font-bold ${
                          ch.status === 'Okay'
                            ? 'text-emerald-300'
                            : ch.status === 'Dead'
                            ? 'text-rose-400'
                            : 'text-amber-300'
                        }">${ch.status}</span>
                      </div>
                    </div>
                    <button data-medbay-treat="${idx}" type="button" ${canTreat ? '' : 'disabled'} class="px-3 py-1.5 rounded-lg text-[11px] font-black uppercase border transition cursor-pointer ${
                      canTreat
                        ? 'bg-emerald-400 hover:bg-emerald-300 text-slate-950 border-emerald-300'
                        : 'bg-slate-800 border-slate-700 text-slate-500 cursor-not-allowed'
                    }">
                      ${
                        isDead
                          ? 'DEAD'
                          : !needsCare
                          ? '✓ FULL HP'
                          : sup <= 0
                          ? 'NO SUPPLIES'
                          : '✚ TREAT (-1 SUPPLY)'
                      }
                    </button>
                  </div>
                `;
              })
              .join('')}
          </div>

          <div class="text-[11px] text-sky-300/90 border-t border-slate-800 pt-2.5 flex flex-wrap items-center justify-between gap-2">
            <span>${escapeHtml(notice)}</span>
            <span class="text-slate-400">Free refill at Salvation Port • 2,000 CR/ea at Spaceport Drydock</span>
          </div>
        </div>
      `;

      dlg.querySelector('#medbay-close')?.addEventListener('click', () => {
        if (dlg.open) dlg.close();
        dlg.remove();
      });
      dlg.querySelectorAll<HTMLButtonElement>('[data-medbay-treat]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const ch = party[Number(btn.dataset.medbayTreat)];
          if (!ch) return;
          const res = useShipMedBay(shipState, ch);
          notice = res.log;
          cb.onToast(res.log);
          if (res.treated) {
            cb.onLog(res.log, 'victory');
            refreshMedTelemetry();
            cb.onRefreshHud();
          }
          renderMed();
        });
      });
    };

    dlg.addEventListener('close', () => dlg.remove());
    document.body.appendChild(dlg);
    renderMed();
    dlg.showModal();
  };

  let hoveredCell: { gx: number; gy: number } | null = null;
  let hoveredBodyId: string | null = null;
  let autoTarget: { gx: number; gy: number; bodyId?: string } | null = null;
  let autoTimer: number | null = null;
  let rafId = 0;
  let destroyed = false;
  let thrusterFlashUntil = 0;

  const stopAutopilot = () => {
    autoTarget = null;
    if (autoTimer !== null) {
      window.clearTimeout(autoTimer);
      autoTimer = null;
    }
    stopAutoBtn.classList.add('hidden');
  };

  const isActiveObjectiveBody = (id: string): boolean => {
    if (id === 'ceres' && !flags.act3AsteroidCleared) return true;
    if (id === 'mars' && !flags.act4MarsCleared) return true;
    if (id === 'venus' && !flags.act5VenusCleared) return true;
    if (id === 'mercury' && mercuryOpen && !flags.act6FinaleCleared) return true;
    return false;
  };

  const executeLandingOption = (body: SolarBodyPosition, opt: SolarLandingOption) => {
    stopAutopilot();
    if (opt.requiresMercuryUnlock && !mercuryOpen) {
      cb.onToast('Recover Ceres, Mars & Venus intelligence before assaulting Mariposa Three!');
      return;
    }
    const act = opt.action;
    if (act.kind === 'salvation') {
      flags.currentShipPlanet = 'earth';
      cb.onOpenSalvation();
    } else if (act.kind === 'spaceport') {
      cb.onOpenSpaceport(act.portName, act.flavor);
    } else if (act.kind === 'overland') {
      flags.currentShipPlanet = act.planet;
      cb.onOpenOverland(act.planet);
    } else if (act.kind === 'sector') {
      if (body.def.id === 'mercury') flags.currentShipPlanet = 'mercury';
      else if (body.def.id === 'ceres') flags.currentShipPlanet = 'asteroid';
      else if (body.def.id === 'earth') flags.currentShipPlanet = 'spaceport';
      cb.onEnterSector(act.eclKey);
    } else if (act.kind === 'auxiliary') {
      cb.onStartAuxiliary(act.eclKey);
    } else if (act.kind === 'salvage_asteroid') {
      cb.onSalvageAsteroid(act.bodyId, body.def.name);
      updateOrbitPanel();
    }
  };

  const updateOrbitPanel = () => {
    const orbiting = getOrbitingBody(navState);
    const positions = computeSolarBodyPositions(navState.orbitPhase);
    const previewBody =
      orbiting ??
      (hoveredBodyId ? positions.find((p) => p.def.id === hoveredBodyId) ?? null : null);

    coordsBadge.textContent = `POS (${navState.shipX}, ${navState.shipY}) • ORBIT PHASE ${navState.orbitPhase}`;
    fuelValEl.textContent = `FUEL ${shipState.fuel}/${shipState.maxFuel}`;
    fuelValEl.className = shipState.fuel < 25 ? 'text-rose-400 font-bold' : 'text-sky-300';

    if (!previewBody) {
      orbitPanel.innerHTML = `
        <div class="rounded-xl bg-slate-950/90 border border-sky-400/35 overflow-hidden">
          <div class="relative h-28 bg-black">
            <video src="${hdAssetUrl('/hd_assets/cutscenes/CS_ECL2_B34_NAV_CONSOLE.mp4')}" poster="${hdAssetUrl('/hd_assets/stills/PIC2_95.png')}" autoplay loop muted playsinline class="w-full h-full object-cover opacity-80"></video>
            <div class="absolute inset-0 bg-gradient-to-t from-slate-950 via-transparent to-transparent"></div>
            <div class="absolute bottom-2 left-3 text-xs font-black text-sky-300">OPEN INTERPLANETARY SPACE</div>
          </div>
          <div class="p-3 text-[11px] text-slate-300 leading-relaxed space-y-1">
            <div>Cruising Sector (${navState.shipX}, ${navState.shipY}).</div>
            <div class="text-slate-400">Fly onto any orbiting planet or Belt asteroid to open its landing &amp; spaceport menu.</div>
          </div>
        </div>
      `;
      return;
    }

    const isDockedOrbit = Boolean(orbiting && orbiting.def.id === previewBody.def.id);
    const dist = Math.max(
      Math.abs(previewBody.gx - navState.shipX),
      Math.abs(previewBody.gy - navState.shipY)
    );

    orbitPanel.innerHTML = `
      <div class="rounded-xl bg-slate-950/95 border-2 ${
        isDockedOrbit ? 'border-amber-400/80 shadow-lg shadow-amber-500/15' : 'border-sky-500/50'
      } overflow-hidden">
        <div class="relative h-32 bg-black">
          <video
            src="${hdAssetUrl(previewBody.def.video)}"
            poster="${hdAssetUrl(previewBody.def.still)}"
            autoplay loop muted playsinline
            class="w-full h-full object-cover"
          ></video>
          <div class="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/20 to-transparent"></div>
          <span class="absolute top-2 right-2 px-2 py-0.5 rounded text-[10px] font-black ${
            isDockedOrbit ? 'bg-amber-400 text-slate-950' : 'bg-slate-950/85 border border-sky-400/60 text-sky-300'
          }">${isDockedOrbit ? '● IN ORBIT' : `RANGE ${dist} TILES`}</span>
          <div class="absolute bottom-2 left-3 right-3">
            <div class="text-sm font-black italic text-amber-200">${escapeHtml(previewBody.def.name)}</div>
            <div class="text-[10px] text-slate-300 leading-snug">${escapeHtml(previewBody.def.description)}</div>
          </div>
        </div>
        <div class="p-3 space-y-2">
          ${
            isDockedOrbit
              ? previewBody.def.options
                  .map((opt) => {
                    const locked = Boolean(opt.requiresMercuryUnlock && !mercuryOpen);
                    const doneSalvage =
                      opt.action.kind === 'salvage_asteroid' &&
                      navState.salvagedBodies.includes(opt.action.bodyId);
                    return `
                      <button
                        data-land-opt="${opt.id}"
                        type="button"
                        class="w-full text-left px-3 py-2 rounded-lg border transition cursor-pointer ${
                          locked
                            ? 'bg-slate-900/60 border-slate-800 text-slate-500'
                            : 'bg-slate-900 hover:bg-amber-400 hover:text-slate-950 border-amber-400/60 text-amber-200'
                        }"
                      >
                        <div class="flex items-center justify-between gap-2">
                          <span class="text-xs font-black">${escapeHtml(opt.label)}</span>
                          <span class="text-[9px] font-bold uppercase">${
                            locked ? `LOCKED (${mission.intelCount}/3)` : doneSalvage ? '✓ SCANNED' : 'SELECT →'
                          }</span>
                        </div>
                        <div class="text-[10px] opacity-80 leading-snug">${escapeHtml(opt.subtitle)}</div>
                      </button>
                    `;
                  })
                  .join('')
              : `<button id="sol-fly-preview" type="button" class="w-full py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-black text-xs cursor-pointer">
                  🚀 ENGAGE AUTOPILOT TO ${escapeHtml(previewBody.def.name)} (${dist} FUEL)
                </button>`
          }
        </div>
      </div>
    `;

    if (isDockedOrbit) {
      orbitPanel.querySelectorAll<HTMLButtonElement>('[data-land-opt]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const opt = previewBody.def.options.find((o) => o.id === btn.dataset.landOpt);
          if (opt) executeLandingOption(previewBody, opt);
        });
      });
    } else {
      orbitPanel.querySelector('#sol-fly-preview')?.addEventListener('click', () => {
        startAutopilotTo(previewBody.gx, previewBody.gy, previewBody.def.id);
      });
    }
  };

  const performOneStep = (dx: number, dy: number): boolean => {
    const res = stepSolarShip(navState, dx, dy, shipState, flags);
    if (res.blockedBySun) {
      cb.onToast('SOLAR CORONA HAZARD — Helm auto-deflected away from the Sun!');
      stopAutopilot();
      return false;
    }
    if (!res.moved) return false;

    thrusterFlashUntil = performance.now() + 260;
    cb.onStepAdvanceTime();
    if (res.lowFuelWarning) {
      cb.onLog('Fuel tanks dry — coasting on emergency solar reserve thrusters.', 'hazard');
    }
    if (res.orbitsAdvanced) {
      cb.onLog(`Orbital ephemeris updated — planets and Belt asteroids shifted along orbits (Phase ${navState.orbitPhase}).`, 'info');
    }
    updateOrbitPanel();
    cb.onRefreshHud();

    if (res.encounter) {
      stopAutopilot();
      openDeepSpaceHailDialog(res.encounter, rules, party, {
        onAttack: (enemyIdx) => cb.onEngageSpaceCombat(enemyIdx, res.encounter?.title),
        onResolved: (msg, tone) => {
          cb.onLog(msg, tone);
          cb.onToast(msg);
          cb.onRefreshHud();
        },
        onFuelGift: (amt) => {
          cb.onGrantFuelGift(amt);
          updateOrbitPanel();
        },
      });
      return false;
    }

    if (res.orbitingBody) {
      stopAutopilot();
      cb.onLog(`Entered orbit around ${res.orbitingBody.def.name}.`, 'info');
      cb.onToast(`Orbiting ${res.orbitingBody.def.name} — select a landing site or spaceport!`);
      return false;
    }
    return true;
  };

  const startAutopilotTo = (gx: number, gy: number, bodyId?: string) => {
    stopAutopilot();
    autoTarget = { gx, gy, bodyId };
    stopAutoBtn.classList.remove('hidden');

    const tick = () => {
      if (destroyed || !autoTarget) return;
      // Track moving planets/asteroids dynamically if a bodyId was locked!
      if (autoTarget.bodyId) {
        const live = computeSolarBodyPositions(navState.orbitPhase).find(
          (p) => p.def.id === autoTarget!.bodyId
        );
        if (live) {
          autoTarget.gx = live.gx;
          autoTarget.gy = live.gy;
        }
      }
      const dx = Math.sign(autoTarget.gx - navState.shipX);
      const dy = Math.sign(autoTarget.gy - navState.shipY);
      if (dx === 0 && dy === 0) {
        stopAutopilot();
        updateOrbitPanel();
        return;
      }
      // Steer around the Sun if direct diagonal would hit (11, 10)
      let sdx = dx;
      let sdy = dy;
      if (navState.shipX + sdx === SOLAR_SUN_X && navState.shipY + sdy === SOLAR_SUN_Y) {
        if (sdx !== 0) sdy = sdy === 0 ? 1 : 0;
        else sdx = 1;
      }
      const keepGoing = performOneStep(sdx, sdy);
      if (keepGoing && autoTarget) {
        autoTimer = window.setTimeout(tick, 145);
      }
    };
    tick();
  };

  // Layout geometry helper for canvas <-> 22x22 grid conversion
  const getGridMetrics = () => {
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(320, rect.width);
    const h = Math.max(300, rect.height);
    const pad = 26;
    const cell = Math.floor(Math.min((w - pad * 2) / SOLAR_GRID_SIZE, (h - pad * 2) / SOLAR_GRID_SIZE));
    const boardW = cell * SOLAR_GRID_SIZE;
    const boardH = cell * SOLAR_GRID_SIZE;
    const ox = Math.floor((w - boardW) / 2);
    const oy = Math.floor((h - boardH) / 2);
    return { w, h, cell, ox, oy, boardW, boardH };
  };

  const drawFrame = (now: number) => {
    if (destroyed) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const { w, h, cell, ox, oy, boardW, boardH } = getGridMetrics();
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const sunCx = ox + (SOLAR_SUN_X + 0.5) * cell;
    const sunCy = oy + (SOLAR_SUN_Y + 0.5) * cell;

    // 1. Deep-space OVA backdrop gradient
    const bgGrad = ctx.createRadialGradient(sunCx, sunCy, cell * 0.5, sunCx, sunCy, Math.max(w, h) * 0.72);
    bgGrad.addColorStop(0, '#1e1b4b');
    bgGrad.addColorStop(0.28, '#0b1228');
    bgGrad.addColorStop(1, '#020617');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, w, h);

    // 2. Twinkling starfield
    for (const s of stars) {
      const alpha = 0.35 + 0.55 * (0.5 + 0.5 * Math.sin(now * 0.0018 + s.phase));
      ctx.globalAlpha = alpha;
      ctx.fillStyle = s.tint;
      ctx.beginPath();
      ctx.arc(s.nx * w, s.ny * h, s.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // 3. Subtle 22x22 astrogator grid & outer frame
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.08)';
    ctx.lineWidth = 1;
    for (let i = 0; i <= SOLAR_GRID_SIZE; i++) {
      const x = ox + i * cell + 0.5;
      const y = oy + i * cell + 0.5;
      ctx.beginPath();
      ctx.moveTo(x, oy);
      ctx.lineTo(x, oy + boardH);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(ox, y);
      ctx.lineTo(ox + boardW, y);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.32)';
    ctx.strokeRect(ox + 0.5, oy + 0.5, boardW, boardH);

    // 4. Concentric orbital tracks (Mercury, Venus, Earth, Mars, Asteroid Belt, Thule)
    const orbitRadii = [
      { r: 2.35, color: 'rgba(245, 158, 11, 0.25)' },
      { r: 3.9, color: 'rgba(251, 191, 36, 0.22)' },
      { r: 5.5, color: 'rgba(56, 189, 248, 0.3)' },
      { r: 7.1, color: 'rgba(249, 115, 22, 0.25)' },
      { r: 8.75, color: 'rgba(148, 163, 184, 0.26)' },
      { r: 9.85, color: 'rgba(103, 232, 249, 0.2)' },
    ];
    ctx.save();
    ctx.setLineDash([4, 5]);
    for (const orb of orbitRadii) {
      ctx.strokeStyle = orb.color;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.ellipse(sunCx, sunCy, orb.r * cell, orb.r * cell * 0.92, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();

    // Subtle drifting Asteroid Belt specks
    ctx.fillStyle = 'rgba(148, 163, 184, 0.45)';
    const beltDrift = navState.orbitPhase * 0.025 + now * 0.00004;
    for (const sp of beltSpecks) {
      const a = sp.angle + beltDrift;
      const sx = sunCx + Math.cos(a) * sp.radius * cell;
      const sy = sunCy + Math.sin(a) * sp.radius * cell * 0.92;
      ctx.fillRect(sx, sy, sp.size, sp.size);
    }

    // 5. Blazing 1988 Anime Sun at (11, 10)
    const pulse = 1 + Math.sin(now * 0.004) * 0.08;
    const sunGlow = ctx.createRadialGradient(sunCx, sunCy, cell * 0.15, sunCx, sunCy, cell * 1.45 * pulse);
    sunGlow.addColorStop(0, '#fffbeb');
    sunGlow.addColorStop(0.28, '#fde047');
    sunGlow.addColorStop(0.6, 'rgba(245, 158, 11, 0.45)');
    sunGlow.addColorStop(1, 'rgba(245, 158, 11, 0)');
    ctx.fillStyle = sunGlow;
    ctx.beginPath();
    ctx.arc(sunCx, sunCy, cell * 1.45 * pulse, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#fef9c3';
    ctx.beginPath();
    ctx.arc(sunCx, sunCy, Math.max(7, cell * 0.44), 0, Math.PI * 2);
    ctx.fill();

    // 6. Render all 13 Orbiting Planets & Asteroids
    const positions = computeSolarBodyPositions(navState.orbitPhase);
    for (const bp of positions) {
      const cx = ox + (bp.gx + 0.5) * cell;
      const cy = oy + (bp.gy + 0.5) * cell;
      const r = Math.min(cell * 0.46, bp.def.visualRadiusPx);
      const isObj = isActiveObjectiveBody(bp.def.id);
      const isHover = hoveredBodyId === bp.def.id;
      const isShipHere = bp.gx === navState.shipX && bp.gy === navState.shipY;

      // Objective beacon ring
      if (isObj || isHover || isShipHere) {
        const ringR = r + 4 + Math.sin(now * 0.006) * 2;
        ctx.strokeStyle = isShipHere
          ? '#34d399'
          : isObj
          ? 'rgba(251, 191, 36, 0.85)'
          : 'rgba(56, 189, 248, 0.85)';
        ctx.lineWidth = isShipHere ? 2.2 : 1.5;
        ctx.beginPath();
        ctx.arc(cx, cy, ringR, 0, Math.PI * 2);
        ctx.stroke();
      }

      if (bp.def.kind === 'asteroid') {
        // Faceted angular belt asteroid polygon
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(now * 0.0003 + bp.def.startAngleDeg);
        ctx.fillStyle = bp.def.color;
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        const sides = 7;
        for (let k = 0; k < sides; k++) {
          const ang = (k / sides) * Math.PI * 2;
          const rr = r * (0.76 + ((k * 37 + bp.def.startAngleDeg) % 30) * 0.01);
          const px = Math.cos(ang) * rr;
          const py = Math.sin(ang) * rr;
          if (k === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      } else {
        // Cel-shaded anime planet sphere with terminator shadow
        const pGrad = ctx.createRadialGradient(cx - r * 0.35, cy - r * 0.35, r * 0.12, cx, cy, r);
        pGrad.addColorStop(0, '#ffffff');
        pGrad.addColorStop(0.25, bp.def.color);
        pGrad.addColorStop(1, '#0f172a');
        ctx.fillStyle = pGrad;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = bp.def.accentColor;
        ctx.lineWidth = 1.2;
        ctx.stroke();

        // Orbiting silver Luna moonlet for Earth!
        if (bp.def.hasMoon) {
          const mAng = now * 0.0014;
          const mx = cx + Math.cos(mAng) * (r + 5.5);
          const my = cy + Math.sin(mAng) * (r + 5.5);
          ctx.fillStyle = '#e2e8f0';
          ctx.beginPath();
          ctx.arc(mx, my, 3, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Crisp planet/asteroid name label
      ctx.font = `bold ${bp.def.kind === 'planet' ? 10 : 9}px ui-monospace, SFMono-Regular, monospace`;
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(2, 6, 23, 0.85)';
      ctx.fillText(bp.def.name, cx + 1, cy + r + 12);
      ctx.fillStyle = isObj ? '#fde047' : bp.def.kind === 'planet' ? '#f8fafc' : '#cbd5e1';
      ctx.fillText(bp.def.name, cx, cy + r + 11);
    }

    // 7. Flight Vector Trail behind Maelstrom Rider
    if (navState.trail.length > 1) {
      ctx.save();
      ctx.setLineDash([3, 4]);
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.5)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      navState.trail.forEach((pt, idx) => {
        const tx = ox + (pt.x + 0.5) * cell;
        const ty = oy + (pt.y + 0.5) * cell;
        if (idx === 0) ctx.moveTo(tx, ty);
        else ctx.lineTo(tx, ty);
      });
      ctx.stroke();
      ctx.restore();
    }

    // 8. Hover / Autopilot targeting vector line
    const shipCx = ox + (navState.shipX + 0.5) * cell;
    const shipCy = oy + (navState.shipY + 0.5) * cell;
    const aimCell = autoTarget ?? hoveredCell;
    if (aimCell && (aimCell.gx !== navState.shipX || aimCell.gy !== navState.shipY)) {
      const tx = ox + (aimCell.gx + 0.5) * cell;
      const ty = oy + (aimCell.gy + 0.5) * cell;
      ctx.save();
      ctx.setLineDash([5, 4]);
      ctx.strokeStyle = autoTarget ? 'rgba(251, 191, 36, 0.8)' : 'rgba(56, 189, 248, 0.45)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(shipCx, shipCy);
      ctx.lineTo(tx, ty);
      ctx.stroke();
      ctx.restore();
      ctx.strokeStyle = autoTarget ? '#fbbf24' : '#38bdf8';
      ctx.lineWidth = 1.4;
      ctx.strokeRect(ox + aimCell.gx * cell + 2, oy + aimCell.gy * cell + 2, cell - 4, cell - 4);
    }

    // 9. Draw Player's Delta Cruiser ("Maelstrom Rider") rotated to 8-way heading
    const headingRad = ((navState.heading * 45 - 90) * Math.PI) / 180;
    ctx.save();
    ctx.translate(shipCx, shipCy);
    ctx.rotate(headingRad);

    // Thruster flame plume when firing
    const firing = now < thrusterFlashUntil || Boolean(autoTarget);
    if (firing) {
      const flameLen = 9 + Math.sin(now * 0.05) * 4;
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.moveTo(-7, -3.5);
      ctx.lineTo(-7 - flameLen, 0);
      ctx.lineTo(-7, 3.5);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#fef08a';
      ctx.beginPath();
      ctx.moveTo(-7, -1.8);
      ctx.lineTo(-7 - flameLen * 0.55, 0);
      ctx.lineTo(-7, 1.8);
      ctx.closePath();
      ctx.fill();
    }

    // Crisp 1988 Anime Starfighter / Cruiser hull silhouette
    ctx.fillStyle = '#f8fafc';
    ctx.strokeStyle = '#0284c7';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(11, 0);
    ctx.lineTo(-7, -7);
    ctx.lineTo(-4, 0);
    ctx.lineTo(-7, 7);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Gold canopy & wing stripes
    ctx.fillStyle = '#fbbf24';
    ctx.beginPath();
    ctx.moveTo(5, 0);
    ctx.lineTo(-1, -2.4);
    ctx.lineTo(-1, 2.4);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    rafId = requestAnimationFrame(drawFrame);
  };

  // Pointer hover & click-to-fly on star chart
  const locatePointerCell = (e: MouseEvent) => {
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const { cell, ox, oy } = getGridMetrics();
    const gx = Math.floor((mx - ox) / cell);
    const gy = Math.floor((my - oy) / cell);
    if (gx < 0 || gx >= SOLAR_GRID_SIZE || gy < 0 || gy >= SOLAR_GRID_SIZE) {
      return { cellPos: null, body: null };
    }
    const positions = computeSolarBodyPositions(navState.orbitPhase);
    let body = positions.find((p) => p.gx === gx && p.gy === gy) ?? null;
    if (!body) {
      // Generous click radius around planet icons
      let bestDist = Infinity;
      for (const p of positions) {
        const px = ox + (p.gx + 0.5) * cell;
        const py = oy + (p.gy + 0.5) * cell;
        const d = Math.hypot(mx - px, my - py);
        if (d <= Math.max(18, cell * 0.75) && d < bestDist) {
          bestDist = d;
          body = p;
        }
      }
    }
    return { cellPos: { gx, gy }, body };
  };

  canvas.addEventListener('mousemove', (e) => {
    const { cellPos, body } = locatePointerCell(e);
    hoveredCell = body ? { gx: body.gx, gy: body.gy } : cellPos;
    const nextHoverId = body?.def.id ?? null;
    if (nextHoverId !== hoveredBodyId) {
      hoveredBodyId = nextHoverId;
      if (!getOrbitingBody(navState)) {
        updateOrbitPanel();
      }
    }
  });

  canvas.addEventListener('mouseleave', () => {
    hoveredCell = null;
    if (hoveredBodyId !== null) {
      hoveredBodyId = null;
      if (!getOrbitingBody(navState)) updateOrbitPanel();
    }
  });

  canvas.addEventListener('click', (e) => {
    const { cellPos, body } = locatePointerCell(e);
    if (body) {
      if (body.gx === navState.shipX && body.gy === navState.shipY) {
        updateOrbitPanel();
        return;
      }
      startAutopilotTo(body.gx, body.gy, body.def.id);
    } else if (cellPos) {
      startAutopilotTo(cellPos.gx, cellPos.gy);
    }
  });

  // Keyboard 8-way flight controls
  const onKeyDown = (e: KeyboardEvent) => {
    if (destroyed) return;
    if (document.querySelector('dialog[open]')) return;
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;

    const map: Record<string, [number, number]> = {
      ArrowUp: [0, -1],
      w: [0, -1],
      W: [0, -1],
      ArrowDown: [0, 1],
      s: [0, 1],
      S: [0, 1],
      ArrowLeft: [-1, 0],
      a: [-1, 0],
      A: [-1, 0],
      ArrowRight: [1, 0],
      d: [1, 0],
      D: [1, 0],
      q: [-1, -1],
      Q: [-1, -1],
      e: [1, -1],
      E: [1, -1],
      z: [-1, 1],
      Z: [-1, 1],
      c: [1, 1],
      C: [1, 1],
    };
    const delta = map[e.key];
    if (delta) {
      e.preventDefault();
      stopAutopilot();
      performOneStep(delta[0], delta[1]);
    }
  };
  window.addEventListener('keydown', onKeyDown);

  // Wire buttons
  mount.querySelector('#sol-medbay')?.addEventListener('click', () => {
    stopAutopilot();
    openShipMedBayModal();
  });
  mount.querySelector('#sol-drydock')?.addEventListener('click', () => {
    stopAutopilot();
    cb.onOpenDrydock();
  });
  mount.querySelector('#sol-hunt-warship')?.addEventListener('click', () => {
    stopAutopilot();
    openWarshipScannerDialog((shipIdx, label) => cb.onEngageSpaceCombat(shipIdx, label));
  });
  stopAutoBtn.addEventListener('click', () => stopAutopilot());

  mount.querySelectorAll<HTMLButtonElement>('[data-thrust-dx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      stopAutopilot();
      performOneStep(Number(btn.dataset.thrustDx), Number(btn.dataset.thrustDy));
    });
  });

  mount.querySelector('#sol-plot-go')?.addEventListener('click', () => {
    const sel = mount.querySelector<HTMLSelectElement>('#sol-course-select');
    const bodyId = sel?.value;
    if (!bodyId) return;
    const pos = computeSolarBodyPositions(navState.orbitPhase).find((p) => p.def.id === bodyId);
    if (!pos) return;
    if (pos.gx === navState.shipX && pos.gy === navState.shipY) {
      updateOrbitPanel();
      cb.onToast(`Already in orbit around ${pos.def.name}!`);
      return;
    }
    startAutopilotTo(pos.gx, pos.gy, pos.def.id);
  });

  updateOrbitPanel();
  rafId = requestAnimationFrame(drawFrame);

  activeSolarCleanup.set(mount, () => {
    destroyed = true;
    stopAutopilot();
    cancelAnimationFrame(rafId);
    window.removeEventListener('keydown', onKeyDown);
  });
}
