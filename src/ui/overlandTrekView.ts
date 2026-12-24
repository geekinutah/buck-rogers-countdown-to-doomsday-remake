// Interactive 1988 Anime OVA Tile-by-Tile Planetary Overland Hub UI
// Renders Mars (ECL4_B64 / BIGPIC4_113.png) and Venus (ECL5_B80 / BIGPIC5_114.png)

import type { CampaignFlags } from '../engine/campaignState';
import { hdAssetUrl } from '../engine/assetUrl';
import {
  type OverlandLandmark,
  type OverlandTrekState,
  computeStepToward,
  formatOverlandClock,
  getLandmarkAt,
  getPlanetLandmarks,
  isLandingZoneLandmark,
  revealAroundTile,
  stepOverlandTrek,
  tileKey,
} from '../engine/overlandTrek';

export interface OverlandTrekCallbacks {
  onEnterSector: (eclKey: string) => void;
  onEnterAuxiliary: (eclKey: string) => void;
  onWildernessCombat: (planet: 'mars' | 'venus') => void;
  onOverlandCache: (planet: 'mars' | 'venus') => void;
  onOverlandHazard: (planet: 'mars' | 'venus') => void;
  onOpenCamp: () => void;
  onLiftOff: () => void;
  onLog: (msg: string, tone: 'info' | 'hit' | 'miss' | 'hazard' | 'victory') => void;
  onToast: (msg: string) => void;
}

const mountControllers = new WeakMap<HTMLElement, AbortController>();

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function isLandmarkCleared(lm: OverlandLandmark, flags: CampaignFlags): boolean {
  if (isLandingZoneLandmark(lm)) return false;
  if (lm.eclKey === 'ECL4_B66' && flags.act4MarsCleared) return true;
  if (lm.eclKey === 'ECL5_B82' && flags.act5VenusCleared) return true;
  return flags.clearedObjectives.includes(lm.eclKey);
}

function renderRoverSvg(): string {
  return `
    <svg aria-hidden="true" viewBox="0 0 32 32" class="w-6 h-6 sm:w-7 sm:h-7 drop-shadow-[0_0_8px_rgba(56,189,248,0.95)]">
      <polygon points="16,3 27,23 16,19 5,23" fill="#38bdf8" stroke="#fef08a" stroke-width="2" stroke-linejoin="round" />
      <polygon points="16,7 22,19 16,16.5 10,19" fill="#f8fafc" />
      <circle cx="16" cy="14" r="2.2" fill="#f59e0b" />
    </svg>
  `;
}

function renderLandmarkPinIcon(lm: OverlandLandmark, cleared: boolean): string {
  if (isLandingZoneLandmark(lm)) {
    return `
      <svg aria-hidden="true" viewBox="0 0 20 20" class="w-3.5 h-3.5 shrink-0">
        <path d="M10 2L14 10H11V17H9V10H6L10 2Z" fill="currentColor" />
      </svg>
    `;
  }
  if (cleared) {
    return `
      <svg aria-hidden="true" viewBox="0 0 20 20" class="w-3.5 h-3.5 shrink-0">
        <path d="M4 10.5L8.2 14.5L16 6" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" />
      </svg>
    `;
  }
  if (lm.isAuxiliary) {
    return `
      <svg aria-hidden="true" viewBox="0 0 20 20" class="w-3.5 h-3.5 shrink-0">
        <polygon points="10,2 18,17 2,17" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" />
        <rect x="9" y="7" width="2" height="5" fill="currentColor" />
        <rect x="9" y="13.5" width="2" height="2" fill="currentColor" />
      </svg>
    `;
  }
  return `
    <svg aria-hidden="true" viewBox="0 0 20 20" class="w-3.5 h-3.5 shrink-0">
      <polygon points="10,2 18,10 10,18 2,10" fill="none" stroke="currentColor" stroke-width="2" />
      <circle cx="10" cy="10" r="2.8" fill="currentColor" />
    </svg>
  `;
}

export function renderOverlandTrekHub(
  mount: HTMLElement,
  state: OverlandTrekState,
  flags: CampaignFlags,
  cb: OverlandTrekCallbacks
): void {
  // Abort any prior keyboard listener bound to this mount
  mountControllers.get(mount)?.abort();
  const keyController = new AbortController();
  mountControllers.set(mount, keyController);

  const isMars = state.planet === 'mars';
  const mapImg = hdAssetUrl(
    isMars ? '/hd_assets/stills/BIGPIC4_113.png' : '/hd_assets/stills/BIGPIC5_114.png'
  );
  const eclLabel = isMars ? 'ECL4_B64' : 'ECL5_B80';
  const title = isMars ? 'MARS SURFACE OVERLAND' : 'VENUS LOWLANDS OVERLAND';
  const accentBorder = isMars ? 'border-amber-400/60' : 'border-emerald-400/60';
  const gridTint = isMars ? 'border-amber-300/20' : 'border-emerald-300/20';
  const landmarks = getPlanetLandmarks(state.planet);

  let selectedLandmarkId: string | null = getLandmarkAt(state.planet, state.x, state.y)?.id ?? null;

  const activateLandmark = (lm: OverlandLandmark): void => {
    keyController.abort();
    if (isLandingZoneLandmark(lm)) {
      cb.onLiftOff();
      return;
    }
    if (lm.isAuxiliary) {
      cb.onEnterAuxiliary(lm.eclKey);
      return;
    }
    cb.onEnterSector(lm.eclKey);
  };

  const fastDeployToLandmark = (lm: OverlandLandmark): void => {
    const dist = Math.abs(lm.gx - state.x) + Math.abs(lm.gy - state.y);
    const hoursAdded = dist * 2;
    state.x = lm.gx;
    state.y = lm.gy;
    state.hoursElapsed += hoursAdded;
    state.stepsTaken += dist;
    revealAroundTile(state, lm.gx, lm.gy);
    if (!state.discoveredLandmarks.includes(lm.id)) {
      state.discoveredLandmarks.push(lm.id);
    }
    const log =
      dist > 0
        ? `Fast lander hop to ${lm.label} (${lm.gx}, ${lm.gy}) [+${hoursAdded}h • ${formatOverlandClock(state.hoursElapsed)}].`
        : `Deploying directly into ${lm.label} (${lm.gx}, ${lm.gy}).`;
    state.lastLog = log;
    cb.onLog(log, 'info');
    render();
    activateLandmark(lm);
  };

  const handleStep = (dx: number, dy: number): void => {
    const res = stepOverlandTrek(state, dx, dy);
    if (!res.moved) {
      cb.onToast('Sector perimeter reached.');
      render();
      return;
    }

    if (res.reachedLandmark) {
      selectedLandmarkId = res.reachedLandmark.id;
      cb.onLog(res.log, 'victory');
      cb.onToast(`Reached ${res.reachedLandmark.label} (${state.x}, ${state.y})!`);
      render();
      return;
    }

    if (res.wildernessEncounter) {
      cb.onLog(res.log, 'hazard');
      cb.onToast(
        isMars
          ? 'MARS PATROL INTERCEPT! Launching wilderness combat...'
          : 'VENUS WILDERNESS AMBUSH! Launching wilderness combat...'
      );
      render();
      keyController.abort();
      cb.onWildernessCombat(state.planet);
      return;
    }

    if (res.cacheFound) {
      cb.onLog(res.log, 'victory');
      cb.onToast('OVERLAND SUPPLY CACHE FOUND!');
      render();
      cb.onOverlandCache(state.planet);
      return;
    }

    if (res.hazardFound) {
      cb.onLog(res.log, 'hazard');
      cb.onToast(
        isMars
          ? 'ENVIRONMENTAL HAZARD: Martian dust squall!'
          : 'ENVIRONMENTAL HAZARD: Venusian thermal vent!'
      );
      render();
      cb.onOverlandHazard(state.planet);
      return;
    }

    cb.onLog(res.log, 'info');
    render();
  };

  const render = (): void => {
    const visitedSet = new Set(state.visitedTiles);
    const standingLandmark = getLandmarkAt(state.planet, state.x, state.y);
    const activeLandmark =
      landmarks.find((lm) => lm.id === selectedLandmarkId) ?? standingLandmark ?? null;

    const totalTiles = state.width * state.height;
    const scoutPct = Math.min(100, Math.round((visitedSet.size / Math.max(1, totalTiles)) * 100));
    const travelClock = formatOverlandClock(state.hoursElapsed);

    const cellsHtml: string[] = [];
    for (let gy = 0; gy < state.height; gy++) {
      for (let gx = 0; gx < state.width; gx++) {
        const key = tileKey(gx, gy);
        const isRoverHere = gx === state.x && gy === state.y;
        const isVisited = visitedSet.has(key);
        const manhattan = Math.abs(gx - state.x) + Math.abs(gy - state.y);
        const isAdjacent = manhattan === 1;
        const lm = landmarks.find((item) => item.gx === gx && item.gy === gy) ?? null;

        let adjArrow = '';
        if (isAdjacent) {
          if (gy < state.y) adjArrow = '↑';
          else if (gy > state.y) adjArrow = '↓';
          else if (gx < state.x) adjArrow = '←';
          else if (gx > state.x) adjArrow = '→';
        }

        const ariaLabel = lm
          ? `${lm.label} at grid ${gx}, ${gy}${isRoverHere ? ' (current rover position)' : ''}`
          : isRoverHere
          ? `Rover current position at grid ${gx}, ${gy}`
          : isAdjacent
          ? `Trek ${adjArrow} to grid ${gx}, ${gy}`
          : `Steer toward grid ${gx}, ${gy}`;

        cellsHtml.push(`
          <button
            type="button"
            data-tile-x="${gx}"
            data-tile-y="${gy}"
            aria-label="${escapeHtml(ariaLabel)}"
            class="group relative min-w-[24px] min-h-[24px] border ${gridTint} transition-colors focus-visible:outline-2 focus-visible:outline-amber-300 focus-visible:-outline-offset-2 cursor-pointer ${
              isRoverHere
                ? 'bg-sky-400/20 border-sky-300/75'
                : isAdjacent
                ? isVisited
                  ? 'bg-amber-300/5 hover:bg-amber-400/25 hover:border-amber-300/80'
                  : 'bg-slate-950/30 hover:bg-amber-400/25 hover:border-amber-300/80'
                : isVisited
                ? 'bg-transparent hover:bg-sky-400/10'
                : 'bg-slate-950/40 hover:bg-slate-950/20'
            }"
          >
            ${
              isAdjacent && !lm
                ? `<span aria-hidden="true" class="pointer-events-none opacity-0 group-hover:opacity-95 group-focus-visible:opacity-95 text-[11px] font-black text-amber-200 drop-shadow-[0_1px_3px_rgba(2,6,23,0.95)] transition-opacity">${adjArrow}</span>`
                : ''
            }
            ${
              isRoverHere
                ? `<span class="pointer-events-none absolute inset-0 flex items-center justify-center z-20">
                    <span class="absolute w-7 h-7 sm:w-9 sm:h-9 rounded-full border-2 border-sky-300/80 motion-safe:animate-ping opacity-60"></span>
                    <span class="relative flex items-center justify-center w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-slate-950/85 border-2 border-amber-300 shadow-[0_0_16px_rgba(56,189,248,0.85)]">
                      ${renderRoverSvg()}
                    </span>
                  </span>`
                : ''
            }
          </button>
        `);
      }
    }

    const pinsHtml = landmarks
      .map((lm) => {
        const cleared = isLandmarkCleared(lm, flags);
        const isHere = lm.gx === state.x && lm.gy === state.y;
        const isSelected = activeLandmark?.id === lm.id;
        const isLanding = isLandingZoneLandmark(lm);
        const leftPct = ((lm.gx + 0.5) / state.width) * 100;
        const topPct = ((lm.gy + 0.5) / state.height) * 100;

        // Keep label chips cleanly inside the map boundaries near left/right edges
        const labelAlignClass =
          lm.gx <= 1
            ? 'left-0 translate-x-0'
            : lm.gx >= state.width - 3
            ? 'right-0 translate-x-0'
            : 'left-1/2 -translate-x-1/2';

        const pinColors = isLanding
          ? 'bg-sky-950/90 border-sky-300 text-sky-200 hover:bg-sky-400 hover:text-slate-950'
          : cleared
          ? 'bg-emerald-950/90 border-emerald-400 text-emerald-200 hover:bg-emerald-400 hover:text-slate-950'
          : lm.isAuxiliary
          ? 'bg-fuchsia-950/90 border-fuchsia-400 text-fuchsia-200 hover:bg-fuchsia-400 hover:text-slate-950'
          : lm.isPrimary
          ? 'bg-slate-950/90 border-amber-400 text-amber-200 hover:bg-amber-400 hover:text-slate-950'
          : 'bg-slate-950/90 border-sky-400/90 text-sky-200 hover:bg-sky-400 hover:text-slate-950';

        const ringClass = isSelected
          ? 'ring-2 ring-amber-300 ring-offset-1 ring-offset-slate-950 scale-105'
          : isHere
          ? 'ring-2 ring-sky-300'
          : '';

        return `
          <div
            style="left:${leftPct.toFixed(2)}%; top:${topPct.toFixed(2)}%;"
            class="absolute -translate-x-1/2 -translate-y-1/2 z-30 pointer-events-none"
          >
            <button
              type="button"
              data-landmark-id="${escapeHtml(lm.id)}"
              aria-label="${escapeHtml(
                `${lm.label} (${lm.eclKey}) at ${lm.gx}, ${lm.gy}${
                  isHere ? ' — press to enter' : ' — press to inspect or trek'
                }`
              )}"
              class="pointer-events-auto relative flex items-center gap-1 px-2 py-1 min-h-[26px] rounded-md border-2 shadow-[0_4px_14px_rgba(2,6,23,0.85)] font-mono text-[10px] font-bold tracking-wide whitespace-nowrap transition cursor-pointer focus-visible:outline-2 focus-visible:outline-amber-200 ${pinColors} ${ringClass}"
            >
              ${renderLandmarkPinIcon(lm, cleared)}
              <span>${escapeHtml(lm.label)}</span>
              ${
                lm.isAuxiliary
                  ? '<span class="px-1 py-0.2 rounded bg-fuchsia-400/20 border border-fuchsia-300/60 text-[9px] uppercase">AUX</span>'
                  : cleared
                  ? '<span class="text-[9px] text-emerald-300 font-black">✓</span>'
                  : ''
              }
            </button>
            <div class="pointer-events-none absolute top-full mt-0.5 ${labelAlignClass} px-1.5 py-0.5 rounded bg-slate-950/85 border border-slate-700/80 text-[9px] font-mono text-slate-300 whitespace-nowrap shadow">
              (${lm.gx},${lm.gy})${isHere ? ' • AT SITE' : ''}
            </div>
          </div>
        `;
      })
      .join('');

    const activeDist = activeLandmark
      ? Math.abs(activeLandmark.gx - state.x) + Math.abs(activeLandmark.gy - state.y)
      : 0;
    const isStandingOnActive = Boolean(activeLandmark && activeDist === 0);

    const activeLandmarkCardHtml = activeLandmark
      ? (() => {
          const isLanding = isLandingZoneLandmark(activeLandmark);
          const cleared = isLandmarkCleared(activeLandmark, flags);
          const enterLabel = isLanding
            ? '↑ LIFT OFF TO SOLAR MAP'
            : activeLandmark.isAuxiliary
            ? `⚠ ENTER AUXILIARY (${activeLandmark.eclKey})`
            : `▶ ENTER ${activeLandmark.label.toUpperCase()}`;

          return `
            <div class="rounded-lg bg-slate-900/95 border ${
              isStandingOnActive
                ? 'border-emerald-400/80 shadow-lg shadow-emerald-500/10'
                : activeLandmark.isAuxiliary
                ? 'border-fuchsia-400/70'
                : 'border-amber-400/70'
            } p-2.5 flex flex-wrap items-center justify-between gap-2.5">
              <div class="min-w-0 flex-1 space-y-0.5">
                <div class="flex flex-wrap items-center gap-1.5 text-xs">
                  <span class="font-black text-amber-200">${escapeHtml(activeLandmark.label.toUpperCase())}</span>
                  <span class="px-1.5 py-0.5 rounded bg-slate-950 border border-slate-700 text-[10px] text-sky-300">${escapeHtml(activeLandmark.eclKey)}</span>
                  <span class="text-[10px] text-slate-400">(${activeLandmark.gx}, ${activeLandmark.gy})</span>
                  ${
                    cleared
                      ? '<span class="px-1.5 py-0.5 rounded bg-emerald-500/20 border border-emerald-400/60 text-[10px] font-bold text-emerald-300">✓ CLEARED</span>'
                      : activeLandmark.isAuxiliary
                      ? '<span class="px-1.5 py-0.5 rounded bg-fuchsia-500/20 border border-fuchsia-400/60 text-[10px] font-bold text-fuchsia-200">AUXILIARY SECTOR</span>'
                      : activeLandmark.isPrimary
                      ? '<span class="px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-400/60 text-[10px] font-bold text-amber-200">PRIMARY TARGET</span>'
                      : ''
                  }
                </div>
                <div class="text-[11px] text-slate-300">${escapeHtml(activeLandmark.desc)}</div>
                ${
                  !isStandingOnActive
                    ? `<div class="text-[10px] text-sky-300">Distance: ${activeDist} tile${activeDist === 1 ? '' : 's'} (~${activeDist * 2}h overland trek)</div>`
                    : `<div class="text-[10px] text-emerald-300 font-bold">Rover stationed at target coordinates — ready for immediate entry.</div>`
                }
              </div>
              <div class="flex flex-wrap items-center gap-2 shrink-0">
                ${
                  isStandingOnActive
                    ? `<button id="ov-enter-active" type="button" class="px-3.5 py-2 rounded-lg bg-emerald-400 hover:bg-emerald-300 text-slate-950 text-xs font-black tracking-wide uppercase shadow cursor-pointer">${escapeHtml(enterLabel)}</button>`
                    : `
                      <button id="ov-trek-toward" type="button" class="px-3 py-2 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-black tracking-wide uppercase shadow cursor-pointer">
                        🧭 TREK TOWARD
                      </button>
                      <button id="ov-fast-deploy" type="button" class="px-3 py-2 rounded-lg bg-sky-500/25 hover:bg-sky-400 hover:text-slate-950 border border-sky-400 text-sky-200 text-xs font-bold tracking-wide uppercase cursor-pointer transition">
                        ⚡ FAST DEPLOY
                      </button>
                    `
                }
              </div>
            </div>
          `;
        })()
      : `
        <div class="rounded-lg bg-slate-900/80 border border-slate-800 px-3 py-2 text-[11px] text-slate-300 flex flex-wrap items-center justify-between gap-2">
          <span>Click any adjacent tile or use <strong class="text-amber-300">N/S/E/W</strong> to trek overland, or click a landmark pin to <strong class="text-sky-300">Trek Toward</strong> / <strong class="text-sky-300">Fast Deploy</strong>.</span>
          <span class="text-[10px] text-slate-400">Surveyed: ${scoutPct}% (${visitedSet.size}/${totalTiles})</span>
        </div>
      `;

    const missionStatusText = isMars
      ? flags.act4MarsCleared
        ? '✓ Mars Intelligence Secured'
        : 'Primary Objective: Gradivus Mons Base (ECL4_B66)'
      : flags.act5VenusCleared
      ? '✓ Venus Intelligence Secured'
      : 'Primary Objective: Manufacturing Core (ECL5_B82)';

    const canN = state.y > 0;
    const canS = state.y < state.height - 1;
    const canW = state.x > 0;
    const canE = state.x < state.width - 1;

    mount.innerHTML = `
      <div id="overland-trek-root" class="absolute inset-0 z-20 flex flex-col bg-slate-950 overflow-y-auto p-3 sm:p-4 gap-3 font-mono text-slate-100">
        <!-- Tactical Header -->
        <header class="shrink-0 flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-800 pb-2.5">
          <div class="space-y-0.5 min-w-0">
            <div class="text-[10px] text-sky-300 tracking-[0.22em] uppercase">PLANETARY SURFACE OVERLAND // ${eclLabel}</div>
            <div class="flex flex-wrap items-center gap-2.5">
              <h2 class="text-lg sm:text-xl font-black italic text-amber-300 tracking-wide">${title}</h2>
              <span class="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-[10px] ${
                (isMars && flags.act4MarsCleared) || (!isMars && flags.act5VenusCleared)
                  ? 'text-emerald-300 border-emerald-500/50'
                  : 'text-amber-200 border-amber-400/40'
              }">${missionStatusText}</span>
            </div>
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <div class="px-3 py-1.5 rounded-lg bg-slate-900 border border-amber-400/50 text-[11px] flex items-center gap-2 shadow-inner">
              <span class="text-amber-300 font-bold">TRAVEL CLOCK:</span>
              <span class="text-slate-100 font-bold">${escapeHtml(travelClock)}</span>
              <span class="text-slate-500">|</span>
              <span class="text-sky-300">GRID (${state.x}, ${state.y})</span>
            </div>
            <button id="ov-camp" type="button" class="px-3 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/35 border border-emerald-400/70 text-emerald-200 text-xs font-bold cursor-pointer transition">
              ⛺ CAMP ON SURFACE [R]
            </button>
            <button id="ov-liftoff" type="button" class="px-3 py-1.5 rounded-lg bg-sky-500/25 hover:bg-sky-500/40 border border-sky-400 text-sky-200 text-xs font-bold cursor-pointer transition">
              ↑ LIFT OFF TO SOLAR MAP
            </button>
          </div>
        </header>

        <!-- Interactive 12x8 Tactical Planetary Map -->
        <div class="relative flex-1 min-h-[290px] sm:min-h-[340px] rounded-xl overflow-hidden border-2 ${accentBorder} bg-slate-900 shadow-2xl select-none">
          <img
            src="${mapImg}"
            alt="${title} tactical surface map"
            class="absolute inset-0 w-full h-full object-cover pointer-events-none"
          />
          <div class="absolute inset-0 ova-scanlines pointer-events-none"></div>
          <div class="absolute inset-0 bg-gradient-to-t from-slate-950/45 via-transparent to-slate-950/25 pointer-events-none"></div>

          <!-- 12x8 Interactive Coordinate Grid -->
          <div
            role="group"
            aria-label="${title} 12 by 8 overland grid"
            class="relative z-10 w-full h-full grid grid-cols-12 grid-rows-8"
          >
            ${cellsHtml.join('')}
          </div>

          <!-- Landmark Pins Overlay -->
          <div class="absolute inset-0 z-20 pointer-events-none">
            ${pinsHtml}
          </div>

          <!-- Corner Compass / Telemetry Watermark -->
          <div aria-hidden="true" class="pointer-events-none absolute top-2 left-2 z-30 px-2 py-0.5 rounded bg-slate-950/80 border border-slate-700/80 text-[9px] text-amber-300/90 tracking-widest">
            12×8 TACTICAL GRID • ${scoutPct}% SURVEYED • STEPS ${state.stepsTaken}
          </div>
        </div>

        <!-- Bottom Tactical Control Deck -->
        <footer class="shrink-0 grid grid-cols-1 lg:grid-cols-12 gap-3 items-stretch">
          <div class="lg:col-span-9 flex flex-col justify-between gap-2">
            <!-- Selected / Current Landmark Action Bar -->
            ${activeLandmarkCardHtml}

            <!-- Live Overland Log + Quick Site Selector -->
            <div class="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-slate-900/90 border border-slate-800 text-[11px]">
              <div role="status" aria-live="polite" class="text-slate-200 min-w-0 flex-1">
                <span class="text-amber-400 font-bold mr-1.5">LOG:</span>${escapeHtml(state.lastLog)}
              </div>
              <div class="flex flex-wrap items-center gap-1 shrink-0">
                ${landmarks
                  .map((lm) => {
                    const isSel = activeLandmark?.id === lm.id;
                    return `
                      <button
                        type="button"
                        data-quick-lm="${escapeHtml(lm.id)}"
                        class="px-2 py-1 rounded text-[10px] font-bold border cursor-pointer transition ${
                          isSel
                            ? 'bg-amber-400 text-slate-950 border-amber-300'
                            : lm.isAuxiliary
                            ? 'bg-slate-950 border-fuchsia-500/50 text-fuchsia-200 hover:border-fuchsia-300'
                            : 'bg-slate-950 border-slate-700 text-slate-300 hover:border-amber-400/60'
                        }"
                      >${escapeHtml(lm.label)}</button>
                    `;
                  })
                  .join('')}
              </div>
            </div>
          </div>

          <!-- Tactical N/S/E/W D-Pad -->
          <nav aria-label="Overland directional controls" class="lg:col-span-3 rounded-lg bg-slate-900/95 border border-slate-800 p-2.5 flex flex-col items-center justify-center gap-1.5">
            <div class="grid grid-cols-3 gap-1.5 w-full max-w-[192px]">
              <div></div>
              <button id="dpad-n" type="button" aria-label="Trek North" ${canN ? '' : 'disabled'} class="min-h-[32px] rounded border font-black text-xs cursor-pointer transition ${
                canN
                  ? 'bg-slate-950 hover:bg-amber-400 hover:text-slate-950 border-amber-400/60 text-amber-200'
                  : 'bg-slate-950/40 border-slate-800 text-slate-600 cursor-not-allowed'
              }">N</button>
              <div></div>

              <button id="dpad-w" type="button" aria-label="Trek West" ${canW ? '' : 'disabled'} class="min-h-[32px] rounded border font-black text-xs cursor-pointer transition ${
                canW
                  ? 'bg-slate-950 hover:bg-amber-400 hover:text-slate-950 border-amber-400/60 text-amber-200'
                  : 'bg-slate-950/40 border-slate-800 text-slate-600 cursor-not-allowed'
              }">W</button>

              <button id="dpad-center" type="button" aria-label="${
                standingLandmark ? `Enter ${standingLandmark.label}` : 'Scan current sector'
              }" class="min-h-[32px] rounded border font-black text-[10px] cursor-pointer transition ${
                standingLandmark
                  ? 'bg-emerald-400 hover:bg-emerald-300 border-emerald-300 text-slate-950'
                  : 'bg-slate-950 hover:bg-sky-500/25 border-sky-400/50 text-sky-200'
              }">${standingLandmark ? 'ENTER' : 'SCAN'}</button>

              <button id="dpad-e" type="button" aria-label="Trek East" ${canE ? '' : 'disabled'} class="min-h-[32px] rounded border font-black text-xs cursor-pointer transition ${
                canE
                  ? 'bg-slate-950 hover:bg-amber-400 hover:text-slate-950 border-amber-400/60 text-amber-200'
                  : 'bg-slate-950/40 border-slate-800 text-slate-600 cursor-not-allowed'
              }">E</button>

              <div></div>
              <button id="dpad-s" type="button" aria-label="Trek South" ${canS ? '' : 'disabled'} class="min-h-[32px] rounded border font-black text-xs cursor-pointer transition ${
                canS
                  ? 'bg-slate-950 hover:bg-amber-400 hover:text-slate-950 border-amber-400/60 text-amber-200'
                  : 'bg-slate-950/40 border-slate-800 text-slate-600 cursor-not-allowed'
              }">S</button>
              <div></div>
            </div>
            <div class="text-[9px] text-slate-400 tracking-wider uppercase">WASD / ARROWS • CLICK TILE</div>
          </nav>
        </footer>
      </div>
    `;

    // Wire header actions
    mount.querySelector('#ov-camp')?.addEventListener('click', () => cb.onOpenCamp());
    mount.querySelector('#ov-liftoff')?.addEventListener('click', () => {
      keyController.abort();
      cb.onLiftOff();
    });

    // Wire D-Pad buttons
    mount.querySelector('#dpad-n')?.addEventListener('click', () => handleStep(0, -1));
    mount.querySelector('#dpad-s')?.addEventListener('click', () => handleStep(0, 1));
    mount.querySelector('#dpad-w')?.addEventListener('click', () => handleStep(-1, 0));
    mount.querySelector('#dpad-e')?.addEventListener('click', () => handleStep(1, 0));
    mount.querySelector('#dpad-center')?.addEventListener('click', () => {
      const here = getLandmarkAt(state.planet, state.x, state.y);
      if (here) {
        activateLandmark(here);
      } else {
        const nearest = landmarks
          .filter((lm) => !isLandingZoneLandmark(lm))
          .map((lm) => ({
            lm,
            dist: Math.abs(lm.gx - state.x) + Math.abs(lm.gy - state.y),
          }))
          .sort((a, b) => a.dist - b.dist)[0];
        const scanMsg = nearest
          ? `Orbital scan from (${state.x}, ${state.y}): nearest signal is ${nearest.lm.label} (${nearest.dist} tiles away).`
          : `Orbital scan from (${state.x}, ${state.y}): terrain clear.`;
        state.lastLog = scanMsg;
        cb.onLog(scanMsg, 'info');
        cb.onToast(scanMsg);
        render();
      }
    });

    // Wire grid tile clicks
    mount.querySelectorAll<HTMLButtonElement>('[data-tile-x][data-tile-y]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const gx = Number(btn.dataset.tileX);
        const gy = Number(btn.dataset.tileY);
        const lmAtTile = getLandmarkAt(state.planet, gx, gy);

        if (gx === state.x && gy === state.y) {
          if (lmAtTile) activateLandmark(lmAtTile);
          return;
        }

        const manhattan = Math.abs(gx - state.x) + Math.abs(gy - state.y);
        if (manhattan === 1) {
          handleStep(gx - state.x, gy - state.y);
          return;
        }

        // Non-adjacent tile click steers 1 cardinal step toward that cell (like travel.cpp)
        const step = computeStepToward(state.x, state.y, gx, gy);
        if (step.dx !== 0 || step.dy !== 0) {
          handleStep(step.dx, step.dy);
        }
      });
    });

    // Wire landmark pin clicks (never auto-liftoff on Landing Zone pin click — use explicit LIFT OFF button!)
    mount.querySelectorAll<HTMLButtonElement>('[data-landmark-id]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const lm = landmarks.find((item) => item.id === btn.dataset.landmarkId);
        if (!lm) return;
        if (lm.gx === state.x && lm.gy === state.y && !isLandingZoneLandmark(lm)) {
          activateLandmark(lm);
        } else {
          selectedLandmarkId = lm.id;
          render();
        }
      });
    });

    // Wire quick landmark chips
    mount.querySelectorAll<HTMLButtonElement>('[data-quick-lm]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const lm = landmarks.find((item) => item.id === btn.dataset.quickLm);
        if (!lm) return;
        selectedLandmarkId = lm.id;
        render();
      });
    });

    // Wire landmark action bar buttons
    mount.querySelector('#ov-enter-active')?.addEventListener('click', () => {
      if (activeLandmark) activateLandmark(activeLandmark);
    });
    mount.querySelector('#ov-trek-toward')?.addEventListener('click', () => {
      if (!activeLandmark) return;
      const step = computeStepToward(state.x, state.y, activeLandmark.gx, activeLandmark.gy);
      if (step.dx !== 0 || step.dy !== 0) {
        handleStep(step.dx, step.dy);
      }
    });
    mount.querySelector('#ov-fast-deploy')?.addEventListener('click', () => {
      if (activeLandmark) fastDeployToLandmark(activeLandmark);
    });
  };

  render();

  // Keyboard shortcuts (WASD / Arrow keys for trekking, R for surface camp), auto-cleaned on unmount
  window.addEventListener(
    'keydown',
    (e: KeyboardEvent) => {
      const rootEl = mount.querySelector('#overland-trek-root');
      if (!rootEl || !rootEl.isConnected) {
        keyController.abort();
        return;
      }
      if (document.querySelector('dialog[open]')) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')
      ) {
        return;
      }

      const key = e.key;
      if (key === 'ArrowUp' || key === 'w' || key === 'W') {
        e.preventDefault();
        handleStep(0, -1);
      } else if (key === 'ArrowDown' || key === 's' || key === 'S') {
        e.preventDefault();
        handleStep(0, 1);
      } else if (key === 'ArrowLeft' || key === 'a' || key === 'A') {
        e.preventDefault();
        handleStep(-1, 0);
      } else if (key === 'ArrowRight' || key === 'd' || key === 'D') {
        e.preventDefault();
        handleStep(1, 0);
      } else if (key === 'r' || key === 'R') {
        e.preventDefault();
        cb.onOpenCamp();
      }
    },
    { signal: keyController.signal }
  );
}
