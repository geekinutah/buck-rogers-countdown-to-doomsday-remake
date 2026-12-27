// 1988 Anime OVA <dialog class="ova-dialog"> Modals for Special ECL Mechanics:
// - COMBAT_SOLO 1-on-1 Champion Duel Picker
// - STASH_ITEMS Gear Confiscation / Locker Recovery Modal
// - ECL6_B99 Orbital Spaceport Specialty Districts Shopping Mall

import type { Character, GameDataBundle, RulesData } from '../engine/types';
import { divvyCredits, giveItemSafe } from '../engine/rulesEngine';
import { deductSquadCredits, getSquadTotalCredits, sellCharacterItem } from '../engine/shipSystems';
import {
  getSpaceportSpecialtyCatalog,
  isPartyGearConfiscated,
} from '../engine/specialEclSystems';
import { renderCharacterPortraitSvg } from './portraitCanvas';

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function attachLightDismissFallback(dlg: HTMLDialogElement): void {
  if ('closedBy' in HTMLDialogElement.prototype) return;
  const isOutside = (e: PointerEvent) => {
    const r = dlg.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };
  let pressedOutside = false;
  dlg.addEventListener('pointerdown', (e) => {
    pressedOutside = isOutside(e);
  });
  dlg.addEventListener('pointerup', (e) => {
    if (pressedOutside && isOutside(e)) dlg.close();
  });
}

function getCareerName(rules: RulesData, careerId: number): string {
  return rules.careers.find((c) => c.id === careerId)?.name ?? 'Operative';
}

function getRaceName(rules: RulesData, raceId: number): string {
  return rules.races.find((r) => r.id === raceId)?.name ?? 'Terran';
}

function isChampionEligible(ch: Character): boolean {
  return (
    ch.hpCurrent > 0 &&
    ch.status !== 'Dead' &&
    ch.status !== 'Dying' &&
    ch.status !== 'Unconscious' &&
    ch.status !== 'Comatose'
  );
}

// ============================================================================
// 1. COMBAT_SOLO 1-on-1 Champion Duel Picker
// ============================================================================

export function openSoloChampionDialog(
  party: Character[],
  rules: RulesData,
  duelTitle: string,
  onChoose: (ch: Character) => void,
  onDecline?: () => void
): void {
  document.querySelector('#solo-champion-dialog')?.remove();

  const dlg = document.createElement('dialog');
  dlg.id = 'solo-champion-dialog';
  dlg.className = 'ova-dialog';
  dlg.setAttribute('aria-labelledby', 'solo-champion-title');

  const eligible = party.filter(isChampionEligible);
  let settled = false;

  const cleanup = () => {
    if (dlg.open) dlg.close();
    dlg.remove();
  };

  const settleChoose = (ch: Character) => {
    if (settled) return;
    settled = true;
    cleanup();
    onChoose(ch);
  };

  const settleDecline = () => {
    if (settled) return;
    settled = true;
    cleanup();
    onDecline?.();
  };

  dlg.addEventListener('cancel', (e) => {
    if (onDecline || eligible.length === 0) {
      e.preventDefault();
      settleDecline();
    } else {
      e.preventDefault();
    }
  });

  dlg.addEventListener('close', () => {
    dlg.remove();
  });

  const cardsHtml = party
    .map((ch, idx) => {
      const ok = isChampionEligible(ch);
      const hpPct = Math.max(0, Math.min(100, Math.round((ch.hpCurrent / Math.max(1, ch.hpMax)) * 100)));
      const hpColor = hpPct > 55 ? 'bg-emerald-400' : hpPct > 25 ? 'bg-amber-400' : 'bg-rose-500';
      const career = getCareerName(rules, ch.careerId);
      const race = getRaceName(rules, ch.raceId);
      const readiedWpn =
        ch.inventory.find((i) => i.readied && i.itemType < 20 && i.itemType !== 16)?.name ?? 'Unarmed';

      return `
        <button
          type="button"
          data-champion-idx="${idx}"
          ${ok ? '' : 'disabled'}
          ${ok && idx === party.findIndex(isChampionEligible) ? 'autofocus' : ''}
          class="group text-left rounded-xl border p-3 flex items-center gap-3 transition ${
            ok
              ? 'bg-slate-900/95 hover:bg-slate-800/95 border-amber-400/55 hover:border-amber-300 cursor-pointer focus:outline-none focus:ring-2 focus:ring-amber-300 shadow-lg shadow-slate-950/50'
              : 'bg-slate-950/70 border-slate-800 opacity-50 cursor-not-allowed'
          }"
        >
          <div class="relative w-14 h-14 rounded-lg overflow-hidden border-2 ${
            ok ? 'border-amber-400/75 group-hover:border-sky-300' : 'border-slate-700'
          } shrink-0 bg-slate-950">
            ${renderCharacterPortraitSvg(ch)}
            <span class="absolute top-0.5 left-0.5 px-1 rounded bg-slate-950/90 text-[9px] font-black text-amber-300 border border-amber-400/40">${idx + 1}</span>
          </div>
          <div class="flex-1 min-w-0 space-y-1">
            <div class="flex items-center justify-between gap-2">
              <div class="font-black text-xs text-amber-200 truncate">
                ${escapeHtml(ch.name)}
                ${
                  ch.isCompanion
                    ? '<span class="ml-1 px-1.5 py-0.5 rounded bg-sky-500/20 border border-sky-400/50 text-[9px] text-sky-200 uppercase">ALLY</span>'
                    : ''
                }
              </div>
              <span class="text-[10px] font-bold text-sky-300 shrink-0">LV ${ch.level}</span>
            </div>
            <div class="text-[10px] text-slate-300 truncate">
              ${escapeHtml(race)} ${escapeHtml(career)} • ${escapeHtml(readiedWpn)}
            </div>
            <div class="flex items-center gap-2 text-[10px] text-slate-400">
              <span>STR ${ch.abilities[0]}</span>
              <span>DEX ${ch.abilities[1]}</span>
              <span>CON ${ch.abilities[2]}</span>
              <span class="ml-auto font-bold ${ok ? 'text-emerald-300' : 'text-rose-400'}">
                ${ok ? `HP ${ch.hpCurrent}/${ch.hpMax}` : ch.status.toUpperCase()}
              </span>
            </div>
            <div class="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
              <div class="h-full ${hpColor}" style="width: ${hpPct}%"></div>
            </div>
          </div>
        </button>
      `;
    })
    .join('');

  dlg.innerHTML = `
    <div class="bg-slate-950 border-2 border-rose-400/90 rounded-2xl p-5 w-[min(95vw,820px)] max-h-[88vh] flex flex-col gap-4 text-slate-100 font-mono shadow-2xl shadow-rose-500/25 overflow-y-auto ova-scanlines">
      <div class="flex flex-wrap items-start justify-between gap-3 border-b border-rose-500/35 pb-3">
        <div class="space-y-1">
          <div class="inline-flex items-center gap-2 px-2 py-0.5 rounded bg-rose-500/20 border border-rose-400/60 text-[10px] font-black tracking-[0.22em] text-rose-200 uppercase">
            COMBAT_SOLO // 1-ON-1 CHAMPION DUEL
          </div>
          <h1 id="solo-champion-title" class="text-xl sm:text-2xl font-black italic text-amber-300 tracking-wide">
            ${escapeHtml(duelTitle)}
          </h1>
          <p class="text-xs text-slate-300">
            Select a single operative to step forward and engage the challenger alone. Press <span class="text-amber-300 font-bold">[1–${party.length}]</span> or click a card.
          </p>
        </div>
        ${
          onDecline
            ? `<button id="solo-decline-btn" type="button" class="px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-600 text-xs font-bold text-slate-200 cursor-pointer shrink-0">DECLINE DUEL [ESC]</button>`
            : ''
        }
      </div>

      ${
        eligible.length === 0
          ? `<div class="rounded-xl border border-rose-400/60 bg-rose-950/35 p-4 text-center space-y-3">
               <div class="text-sm font-bold text-rose-200">No active operatives are able to fight a solo duel.</div>
               <button id="solo-fallback-close" type="button" class="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-xs font-bold text-slate-100 cursor-pointer">CLOSE</button>
             </div>`
          : `<div class="grid grid-cols-1 sm:grid-cols-2 gap-3">${cardsHtml}</div>`
      }
    </div>
  `;

  dlg.querySelectorAll<HTMLButtonElement>('[data-champion-idx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.championIdx);
      const chosen = party[idx];
      if (chosen && isChampionEligible(chosen)) {
        settleChoose(chosen);
      }
    });
  });

  dlg.querySelector('#solo-decline-btn')?.addEventListener('click', settleDecline);
  dlg.querySelector('#solo-fallback-close')?.addEventListener('click', settleDecline);

  dlg.addEventListener('keydown', (e) => {
    if (e.key >= '1' && e.key <= '8') {
      const idx = Number(e.key) - 1;
      const chosen = party[idx];
      if (chosen && isChampionEligible(chosen)) {
        e.preventDefault();
        settleChoose(chosen);
      }
    }
  });

  document.body.appendChild(dlg);
  dlg.showModal();
}

// ============================================================================
// 2. STASH_ITEMS Gear Confiscation / Recovery Modal
// ============================================================================

export function openCaptureStashDialog(
  mode: 'confiscate' | 'recover',
  itemCount: number,
  title: string,
  onContinue: () => void
): void {
  document.querySelector('#capture-stash-dialog')?.remove();

  const dlg = document.createElement('dialog');
  dlg.id = 'capture-stash-dialog';
  dlg.className = 'ova-dialog';
  dlg.setAttribute('aria-labelledby', 'capture-stash-title');

  const isConfiscate = mode === 'confiscate';
  const safeCount = Math.max(0, Math.floor(itemCount));
  let settled = false;

  const settle = () => {
    if (settled) return;
    settled = true;
    if (dlg.open) dlg.close();
    dlg.remove();
    onContinue();
  };

  dlg.addEventListener('cancel', (e) => {
    e.preventDefault();
    settle();
  });

  dlg.addEventListener('close', () => {
    if (!settled) {
      settled = true;
      dlg.remove();
      onContinue();
    } else {
      dlg.remove();
    }
  });

  const borderClass = isConfiscate
    ? 'border-rose-400/90 shadow-rose-500/25'
    : 'border-emerald-400/90 shadow-emerald-500/25';
  const badgeClass = isConfiscate
    ? 'bg-rose-500/20 border-rose-400/70 text-rose-200'
    : 'bg-emerald-500/20 border-emerald-400/70 text-emerald-200';
  const badgeLabel = isConfiscate
    ? 'SECURITY LOCKDOWN // STASH_ITEMS (0x48)'
    : 'GEAR LOCKER RECOVERED // STASH_ITEMS RESTORE';
  const statLine = isConfiscate
    ? `${safeCount} ${safeCount === 1 ? 'ITEM' : 'ITEMS'} TRANSFERRED TO SECURE LOCKUP`
    : `${safeCount} ${safeCount === 1 ? 'ITEM' : 'ITEMS'} RESTORED TO SQUAD INVENTORIES`;
  const detailText = isConfiscate
    ? 'All squad weapons, armor, and field gear have been seized and placed into the sector security locker. Operatives must rely on stealth, skills, or improvised tactics until the stash is recovered.'
    : 'Security locker seals bypassed! Every confiscated weapon, armor suit, and tactical supply has been returned to its original operative pack.';
  const btnClass = isConfiscate
    ? 'bg-rose-500 hover:bg-rose-400 text-slate-950 border-rose-300'
    : 'bg-emerald-400 hover:bg-emerald-300 text-slate-950 border-emerald-200';

  dlg.innerHTML = `
    <div class="bg-slate-950 border-2 ${borderClass} rounded-2xl p-6 w-[min(94vw,560px)] flex flex-col gap-4 text-slate-100 font-mono shadow-2xl ova-scanlines">
      <div class="space-y-2 border-b border-slate-800 pb-4">
        <div class="inline-flex items-center gap-2 px-2.5 py-0.5 rounded border text-[10px] font-black tracking-[0.22em] uppercase ${badgeClass}">
          ${badgeLabel}
        </div>
        <h1 id="capture-stash-title" class="text-xl sm:text-2xl font-black italic text-amber-300 tracking-wide">
          ${escapeHtml(title)}
        </h1>
      </div>

      <div class="rounded-xl border ${
        isConfiscate
          ? 'border-rose-500/45 bg-rose-950/30'
          : 'border-emerald-500/45 bg-emerald-950/30'
      } p-4 space-y-2">
        <div class="text-xs font-black tracking-wider ${
          isConfiscate ? 'text-rose-200' : 'text-emerald-200'
        }">
          ${statLine}
        </div>
        <p class="text-xs text-slate-200 leading-relaxed">
          ${detailText}
        </p>
      </div>

      <div class="flex justify-end pt-1">
        <button id="capture-stash-continue" type="button" autofocus class="px-5 py-2.5 rounded-lg border font-black text-xs tracking-wider uppercase cursor-pointer transition ${btnClass}">
          CONTINUE [ENTER]
        </button>
      </div>
    </div>
  `;

  dlg.querySelector('#capture-stash-continue')?.addEventListener('click', settle);

  document.body.appendChild(dlg);
  dlg.showModal();
}

// ============================================================================
// 3. ECL6_B99 Orbital Spaceport Specialty Districts Shopping Mall
// ============================================================================

type SpaceportDistrictTab = 'specialty' | 'med_clinic' | 'drydock';
type CatalogFilter = 'all' | 'specialty' | 'heavy_weapon' | 'armor' | 'sell';

export function openSpaceportDistrictsDialog(
  bundle: GameDataBundle,
  party: Character[],
  cb: {
    onUpdated: () => void;
    onOpenDrydock: () => void;
    onOpenBankOfLuna?: (portName?: string) => void;
    onClose?: () => void;
    onLog: (msg: string, tone: 'info' | 'hit' | 'miss' | 'hazard' | 'victory') => void;
    onToast: (msg: string) => void;
  },
  portMeta?: { portName?: string; flavor?: string }
): void {
  document.querySelector('#spaceport-districts-dialog')?.remove();
  if (party.length === 0) return;

  const dlg = document.createElement('dialog');
  dlg.id = 'spaceport-districts-dialog';
  dlg.className = 'ova-dialog';
  dlg.setAttribute('aria-labelledby', 'spaceport-districts-title');
  dlg.setAttribute('closedby', 'any');
  attachLightDismissFallback(dlg);

  const catalog = getSpaceportSpecialtyCatalog(bundle);
  let activeDistrict: SpaceportDistrictTab = 'specialty';
  let catalogFilter: CatalogFilter = 'all';
  let selectedBuyerIdx = 0;
  const portTitle = portMeta?.portName || 'SPECIALTY DISTRICTS & TRADE MALL';
  const portSubtitle =
    portMeta?.flavor ||
    'Counter-Gear Exchange • Heavy Armaments • Trauma Med-Clinic • Vessel Drydock';
  let statusNotice = `Welcome to ${portTitle}. Counter-gear, heavy armaments, trauma care, and drydock bays are open.`;

  let closedNotified = false;
  const notifyClosed = () => {
    if (closedNotified) return;
    closedNotified = true;
    cb.onClose?.();
  };
  const closeDialog = () => {
    if (dlg.open) dlg.close();
    dlg.remove();
    notifyClosed();
  };

  dlg.addEventListener('close', () => {
    dlg.remove();
    notifyClosed();
  });

  const render = () => {
    if (selectedBuyerIdx >= party.length) selectedBuyerIdx = 0;
    const buyer = party[selectedBuyerIdx] ?? party[0];
    const totalCredits = getSquadTotalCredits(party);
    const injuredCount = party.filter(
      (c) => c.status !== 'Dead' && (c.hpCurrent < c.hpMax || c.status !== 'Okay' || c.effects.length > 0)
    ).length;
    const deadCount = party.filter((c) => c.status === 'Dead').length;
    const gearConfiscated = isPartyGearConfiscated(party);

    const filteredCatalog =
      catalogFilter === 'all'
        ? catalog
        : catalogFilter === 'sell'
        ? []
        : catalog.filter((c) => c.category === catalogFilter);

    const clinicFee = injuredCount > 0 ? Math.min(totalCredits, injuredCount * 50) : 0;
    const reviveCost = 250;

    dlg.innerHTML = `
      <div class="bg-slate-950 border-2 border-amber-400/90 rounded-2xl p-5 w-[min(96vw,960px)] max-h-[90vh] flex flex-col gap-4 text-slate-100 font-mono shadow-2xl shadow-amber-500/20 overflow-y-auto ova-scanlines">
        <!-- Header -->
        <div class="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
          <div class="space-y-0.5">
            <div class="text-[10px] tracking-[0.28em] text-sky-300 uppercase">ECL6_B99 // ORBITAL SPACEPORT CONCOURSE</div>
            <h1 id="spaceport-districts-title" class="text-xl sm:text-2xl font-black italic text-amber-300 tracking-wide">
              ${escapeHtml(portTitle)}
            </h1>
            <div class="text-[11px] text-slate-400">
              ${escapeHtml(portSubtitle)}
            </div>
          </div>
          <div class="flex items-center gap-2.5">
            <div class="px-3.5 py-2 rounded-lg bg-slate-900 border border-amber-400/50 text-right">
              <div class="text-[9px] tracking-widest text-sky-300 uppercase">SQUAD CREDITS</div>
              <div class="text-sm font-black text-amber-300">${totalCredits} CR</div>
            </div>
            <button id="sp-close" type="button" autofocus class="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-xs font-bold text-slate-200 cursor-pointer">
              EXIT MALL [ESC]
            </button>
          </div>
        </div>

        <!-- District Tabs -->
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex flex-wrap items-center gap-2">
            <button data-sp-tab="specialty" type="button" class="px-3.5 py-2 rounded-lg border text-xs font-bold cursor-pointer transition ${
              activeDistrict === 'specialty'
                ? 'bg-amber-400 text-slate-950 border-amber-300 shadow-lg shadow-amber-500/20'
                : 'bg-slate-900 border-slate-700 text-slate-300 hover:border-amber-400/60'
            }">SPECIALTY &amp; HEAVY ARMORY</button>
            <button data-sp-tab="med_clinic" type="button" class="px-3.5 py-2 rounded-lg border text-xs font-bold cursor-pointer transition ${
              activeDistrict === 'med_clinic'
                ? 'bg-emerald-400 text-slate-950 border-emerald-300 shadow-lg shadow-emerald-500/20'
                : 'bg-slate-900 border-slate-700 text-slate-300 hover:border-emerald-400/60'
            }">MED-CLINIC ${injuredCount + deadCount > 0 ? `(${injuredCount + deadCount} NEED CARE)` : ''}</button>
            <button data-sp-tab="drydock" type="button" class="px-3.5 py-2 rounded-lg border text-xs font-bold cursor-pointer transition ${
              activeDistrict === 'drydock'
                ? 'bg-sky-400 text-slate-950 border-sky-300 shadow-lg shadow-sky-500/20'
                : 'bg-slate-900 border-slate-700 text-slate-300 hover:border-sky-400/60'
            }">DRYDOCK &amp; HANGAR</button>
            ${
              cb.onOpenBankOfLuna
                ? `<button id="sp-open-bank" type="button" class="px-3.5 py-2 rounded-lg border border-cyan-400/65 bg-cyan-950/70 hover:bg-cyan-400 hover:text-slate-950 text-cyan-200 text-xs font-bold cursor-pointer transition">🏦 BANK OF LUNA &amp; BAR</button>`
                : ''
            }
          </div>
          ${
            gearConfiscated
              ? `<span class="px-2.5 py-1 rounded bg-rose-500/20 border border-rose-400/60 text-[10px] font-bold text-rose-200 uppercase">STASH ACTIVE</span>`
              : ''
          }
        </div>

        <!-- Status Bar -->
        <div class="px-3.5 py-2 rounded-lg bg-slate-900/85 border border-sky-400/30 text-[11px] text-sky-200">
          ${escapeHtml(statusNotice)}
        </div>

        <!-- District Content -->
        ${
          activeDistrict === 'specialty'
            ? `
          <div class="space-y-3">
            <!-- Buyer & Subfilter Controls -->
            <div class="flex flex-wrap items-center justify-between gap-2 bg-slate-900/90 border border-slate-800 rounded-xl p-3">
              <div class="flex flex-wrap items-center gap-2 text-xs">
                <span class="text-slate-400">OPERATIVE:</span>
                <select id="sp-buyer" class="rounded-lg bg-slate-950 border border-amber-400/60 px-2.5 py-1.5 text-amber-200 font-bold">
                  ${party
                    .map(
                      (c, idx) =>
                        `<option value="${idx}" ${idx === selectedBuyerIdx ? 'selected' : ''}>${escapeHtml(c.name)} (${c.credits} CR • ${c.inventory.length}/16)</option>`
                    )
                    .join('')}
                </select>
                <button id="sp-pool" type="button" class="px-2.5 py-1.5 rounded-lg bg-sky-500/20 hover:bg-sky-500/35 border border-sky-400/60 text-sky-200 text-[11px] font-bold cursor-pointer">
                  POOL CREDITS
                </button>
                <button id="sp-divvy" type="button" class="px-2.5 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/35 border border-amber-400/60 text-amber-200 text-[11px] font-bold cursor-pointer">
                  DIVVY CREDITS
                </button>
              </div>
              <div class="flex flex-wrap items-center gap-1.5">
                ${(
                  [
                    ['all', 'ALL'],
                    ['specialty', 'COUNTER-GEAR'],
                    ['heavy_weapon', 'HEAVY WEAPONS'],
                    ['armor', 'BATTLE ARMOR'],
                    ['sell', 'SELL GEAR'],
                  ] as const
                )
                  .map(
                    ([key, label]) => `
                  <button data-sp-filter="${key}" type="button" class="px-2.5 py-1 rounded text-[10px] font-bold border cursor-pointer ${
                    catalogFilter === key
                      ? 'bg-amber-400 text-slate-950 border-amber-300'
                      : 'bg-slate-950 border-slate-700 text-slate-300 hover:border-slate-500'
                  }">${label}</button>`
                  )
                  .join('')}
              </div>
            </div>

            ${
              catalogFilter === 'sell'
                ? `
              <div class="space-y-1.5">
                ${
                  buyer.inventory.length === 0
                    ? `<div class="rounded-xl bg-slate-900 border border-slate-800 p-5 text-center text-xs text-slate-400">${escapeHtml(buyer.name)} has no items to sell.</div>`
                    : buyer.inventory
                        .map((it, idx) => {
                          const sellPx = Math.max(15, Math.floor((it.value || 40) * 0.5));
                          return `
                          <div class="flex items-center justify-between gap-2 px-3.5 py-2 rounded-lg bg-slate-900 border ${
                            it.readied ? 'border-emerald-400/50' : 'border-slate-800'
                          } text-xs">
                            <div class="min-w-0">
                              <span class="font-bold text-amber-200">${escapeHtml(it.name)}</span>
                              ${it.readied ? '<span class="ml-1.5 text-[10px] text-emerald-300">[EQUIPPED]</span>' : ''}
                              ${it.quantity > 1 ? `<span class="ml-1.5 text-[10px] text-slate-400">×${it.quantity}</span>` : ''}
                            </div>
                            <button data-sp-sell="${idx}" type="button" class="px-3 py-1 rounded bg-sky-500/25 hover:bg-sky-400 hover:text-slate-950 border border-sky-400/60 text-sky-200 text-[11px] font-bold cursor-pointer shrink-0">
                              SELL (+${sellPx} CR)
                            </button>
                          </div>`;
                        })
                        .join('')
                }
              </div>`
                : `
              <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                ${filteredCatalog
                  .map((entry) => {
                    const origIdx = catalog.indexOf(entry);
                    const canAfford = buyer.credits >= entry.price;
                    const hasSpace =
                      buyer.inventory.length < 16 ||
                      (!entry.item.ammoClip &&
                        entry.item.quantity > 0 &&
                        buyer.inventory.some(
                          (i) => !i.ammoClip && i.itemType === entry.item.itemType && i.name === entry.item.name
                        ));
                    const badgeColor =
                      entry.category === 'specialty'
                        ? 'text-sky-300 border-sky-400/40 bg-sky-500/10'
                        : entry.category === 'heavy_weapon'
                        ? 'text-rose-300 border-rose-400/40 bg-rose-500/10'
                        : 'text-emerald-300 border-emerald-400/40 bg-emerald-500/10';
                    const catLabel =
                      entry.category === 'specialty'
                        ? 'SPECIALTY'
                        : entry.category === 'heavy_weapon'
                        ? 'HEAVY'
                        : 'ARMOR';
                    return `
                    <div class="rounded-xl bg-slate-900/95 border border-slate-800 hover:border-amber-400/55 p-3 flex flex-col justify-between gap-2.5">
                      <div class="space-y-1">
                        <div class="flex items-start justify-between gap-2">
                          <span class="font-bold text-xs text-amber-200">${escapeHtml(entry.name)}</span>
                          <span class="text-[11px] font-black text-emerald-300 shrink-0">${entry.price} CR</span>
                        </div>
                        <div>
                          <span class="inline-block px-1.5 py-0.5 rounded border text-[9px] font-bold uppercase ${badgeColor}">${catLabel}</span>
                        </div>
                        <p class="text-[10px] text-slate-300 leading-snug">${escapeHtml(entry.desc)}</p>
                      </div>
                      <button
                        data-sp-buy="${origIdx}"
                        type="button"
                        ${!canAfford || !hasSpace ? 'disabled' : ''}
                        class="w-full py-1.5 rounded-lg text-[11px] font-black uppercase cursor-pointer transition ${
                          canAfford && hasSpace
                            ? 'bg-amber-400 hover:bg-amber-300 text-slate-950'
                            : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                        }"
                      >
                        ${!hasSpace ? 'PACK FULL (16/16)' : canAfford ? 'PURCHASE' : 'NEED CREDITS'}
                      </button>
                    </div>`;
                  })
                  .join('')}
              </div>`
            }
          </div>`
            : activeDistrict === 'med_clinic'
            ? `
          <div class="space-y-3">
            <div class="rounded-xl border border-emerald-400/50 bg-emerald-950/25 p-4 flex flex-wrap items-center justify-between gap-3">
              <div class="space-y-1">
                <div class="text-xs font-black text-emerald-200 uppercase">ORBITAL TRAUMA &amp; BIO-RESTORATION SUITE</div>
                <p class="text-[11px] text-slate-300">
                  Full cellular regeneration, toxin purge, and ammo clip replenishment for all living squad members.
                </p>
              </div>
              <button
                id="sp-heal-all"
                type="button"
                ${injuredCount === 0 ? 'disabled' : ''}
                class="px-4 py-2 rounded-lg text-xs font-black uppercase cursor-pointer transition ${
                  injuredCount > 0
                    ? 'bg-emerald-400 hover:bg-emerald-300 text-slate-950 shadow-lg shadow-emerald-500/20'
                    : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                }"
              >
                ${
                  injuredCount > 0
                    ? `TREAT SQUAD (${clinicFee > 0 ? `${clinicFee} CR` : 'COMPLIMENTARY'})`
                    : 'ALL OPERATIVES AT 100%'
                }
              </button>
            </div>

            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              ${party
                .map((ch, idx) => {
                  const isDead = ch.status === 'Dead';
                  const hpPct = Math.max(0, Math.min(100, Math.round((ch.hpCurrent / Math.max(1, ch.hpMax)) * 100)));
                  return `
                  <div class="rounded-xl bg-slate-900/95 border ${
                    isDead ? 'border-rose-400/60' : 'border-slate-800'
                  } p-3 flex items-center gap-3">
                    <div class="w-12 h-12 rounded-lg overflow-hidden border border-amber-400/50 shrink-0">
                      ${renderCharacterPortraitSvg(ch)}
                    </div>
                    <div class="flex-1 min-w-0 space-y-1 text-xs">
                      <div class="flex items-center justify-between gap-2">
                        <span class="font-bold text-amber-200 truncate">${escapeHtml(ch.name)}</span>
                        <span class="text-[10px] font-bold ${
                          isDead
                            ? 'text-rose-300'
                            : ch.status === 'Okay'
                            ? 'text-emerald-300'
                            : 'text-amber-300'
                        }">${ch.status.toUpperCase()}</span>
                      </div>
                      <div class="text-[11px] text-slate-300">HP ${ch.hpCurrent}/${ch.hpMax}</div>
                      <div class="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                        <div class="h-full ${isDead ? 'bg-rose-500' : 'bg-emerald-400'}" style="width: ${hpPct}%"></div>
                      </div>
                    </div>
                    ${
                      isDead
                        ? `<button data-sp-revive="${idx}" type="button" ${
                            totalCredits < reviveCost ? 'disabled' : ''
                          } class="px-3 py-1.5 rounded-lg text-[10px] font-black uppercase cursor-pointer ${
                            totalCredits >= reviveCost
                              ? 'bg-rose-400 hover:bg-rose-300 text-slate-950'
                              : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                          }">REVIVE (${reviveCost} CR)</button>`
                        : ''
                    }
                  </div>`;
                })
                .join('')}
            </div>
          </div>`
            : `
          <div class="rounded-xl border border-sky-400/50 bg-slate-900/90 p-5 space-y-4">
            <div class="space-y-1">
              <div class="text-[10px] tracking-[0.25em] text-sky-300 uppercase">BAY 04 // ORBITAL DRYDOCK ACCESS</div>
              <h2 class="text-lg font-black text-amber-300">SHIPYARD MAINTENANCE &amp; RETROFIT SERVICES</h2>
              <p class="text-xs text-slate-300 leading-relaxed">
                Transfer directly to the Spaceport Drydock Bay to top off reaction-mass fuel tanks, repair battle-damaged hull bulkheads, and install MK-II laser turrets, titanium hull plating, plasma thrusters, or targeting arrays before deep-system operations.
              </p>
            </div>
            <div class="flex flex-wrap items-center gap-3">
              <button id="sp-open-drydock" type="button" class="px-5 py-2.5 rounded-lg bg-sky-400 hover:bg-sky-300 text-slate-950 font-black text-xs tracking-wider uppercase cursor-pointer shadow-lg shadow-sky-500/25">
                OPEN VESSEL DRYDOCK BAY
              </button>
              <button data-sp-tab="specialty" type="button" class="px-4 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-200 font-bold text-xs cursor-pointer">
                RETURN TO ARMORY CONCOURSE
              </button>
            </div>
          </div>`
        }
      </div>
    `;

    // Wire close & district tabs
    dlg.querySelector('#sp-close')?.addEventListener('click', closeDialog);

    dlg.querySelectorAll<HTMLButtonElement>('[data-sp-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeDistrict = btn.dataset.spTab as SpaceportDistrictTab;
        render();
      });
    });

    dlg.querySelectorAll<HTMLButtonElement>('[data-sp-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        catalogFilter = btn.dataset.spFilter as CatalogFilter;
        render();
      });
    });

    dlg.querySelector<HTMLSelectElement>('#sp-buyer')?.addEventListener('change', (e) => {
      selectedBuyerIdx = Number((e.target as HTMLSelectElement).value) || 0;
      render();
    });

    dlg.querySelector('#sp-pool')?.addEventListener('click', () => {
      const target = party[selectedBuyerIdx] ?? party[0];
      let moved = 0;
      for (const ch of party) {
        if (ch === target || ch.credits <= 0) continue;
        moved += ch.credits;
        target.credits += ch.credits;
        ch.credits = 0;
      }
      if (moved > 0) {
        statusNotice = `Pooled ${moved} CR into ${target.name}'s account (${target.credits} CR total).`;
        cb.onToast(`Pooled ${moved} CR to ${target.name}`);
        cb.onUpdated();
      } else {
        statusNotice = `${target.name} already holds all squad credits.`;
      }
      render();
    });

    dlg.querySelector('#sp-divvy')?.addEventListener('click', () => {
      const eligible = party.filter((c) => !c.isNpc && c.status !== 'Dead');
      if (eligible.length === 0) return;
      let total = 0;
      for (const ch of eligible) {
        total += Math.max(0, ch.credits);
        ch.credits = 0;
      }
      if (total > 0) {
        const share = divvyCredits(party, total);
        statusNotice = `Divvied ${total.toLocaleString()} CR evenly across ${eligible.length} operatives (${share.toLocaleString()} CR each).`;
        cb.onToast(`Divvied ${total.toLocaleString()} CR (${share.toLocaleString()} CR each)`);
        cb.onUpdated();
      } else {
        statusNotice = 'No squad credits to divvy.';
      }
      render();
    });

    dlg.querySelectorAll<HTMLButtonElement>('[data-sp-buy]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.spBuy);
        const entry = catalog[idx];
        const curBuyer = party[selectedBuyerIdx] ?? party[0];
        if (!entry || !curBuyer) return;
        if (curBuyer.credits < entry.price) {
          cb.onToast('Insufficient credits!');
          return;
        }
        const clone = {
          ...entry.item,
          nameIds: [...entry.item.nameIds],
          special: [...entry.item.special],
        };
        const def = bundle.items.itemTypes[clone.itemType];
        const autoReady = Boolean(def && def.slot !== 8 && !def.isConsumable);
        if (autoReady && def) {
          for (const existing of curBuyer.inventory) {
            const exDef = bundle.items.itemTypes[existing.itemType];
            if (exDef && exDef.slot === def.slot && !exDef.isConsumable) {
              existing.readied = false;
            }
          }
          clone.readied = true;
        } else {
          clone.readied = false;
        }

        const added = giveItemSafe(curBuyer, clone, 16);
        if (!added) {
          statusNotice = `${curBuyer.name}'s inventory is full (16/16). Sell or transfer an item first.`;
          cb.onToast(`${curBuyer.name}'s pack is full (16/16)!`);
          render();
          return;
        }

        curBuyer.credits -= entry.price;
        const msg = `Spaceport Armory: ${curBuyer.name} purchased ${entry.name} for ${entry.price} CR${autoReady ? ' (equipped)' : ''}.`;
        statusNotice = msg;
        cb.onLog(msg, 'info');
        cb.onToast(`Purchased ${entry.name}!`);
        cb.onUpdated();
        render();
      });
    });

    dlg.querySelectorAll<HTMLButtonElement>('[data-sp-sell]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.spSell);
        const curBuyer = party[selectedBuyerIdx] ?? party[0];
        if (!curBuyer) return;
        const res = sellCharacterItem(curBuyer, idx);
        if (!res) return;
        const msg = `Spaceport Trade: ${curBuyer.name} sold ${res.soldName} for +${res.creditsGained} CR.`;
        statusNotice = msg;
        cb.onLog(msg, 'info');
        cb.onToast(`Sold ${res.soldName} (+${res.creditsGained} CR)`);
        cb.onUpdated();
        render();
      });
    });

    dlg.querySelector('#sp-heal-all')?.addEventListener('click', () => {
      if (injuredCount <= 0) return;
      if (clinicFee > 0) {
        deductSquadCredits(party, clinicFee);
      }
      // Exact OG Clinic: restores HP & status only (never refills weapon ammo for free!)
      for (const ch of party) {
        if (ch.status === 'Dead') continue;
        ch.hpCurrent = ch.hpMax;
        ch.negativeHp = 0;
        ch.status = 'Okay';
        ch.effects = [];
      }
      const msg = `Spaceport Med-Clinic: All living operatives restored to 100% HP${
        clinicFee > 0 ? ` (-${clinicFee} CR)` : ''
      }.`;
      statusNotice = msg;
      cb.onLog(msg, 'victory');
      cb.onToast('MED-CLINIC: Squad fully restored!');
      cb.onUpdated();
      render();
    });

    dlg.querySelectorAll<HTMLButtonElement>('[data-sp-revive]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.spRevive);
        const target = party[idx];
        if (!target || target.status !== 'Dead') return;
        if (!deductSquadCredits(party, reviveCost)) {
          cb.onToast(`Need ${reviveCost} CR to revive ${target.name}.`);
          return;
        }
        target.status = 'Okay';
        target.negativeHp = 0;
        target.hpCurrent = target.hpMax;
        target.effects = [];
        const msg = `Spaceport Med-Clinic: ${target.name} revived to full health (-${reviveCost} CR).`;
        statusNotice = msg;
        cb.onLog(msg, 'victory');
        cb.onToast(`${target.name} revived!`);
        cb.onUpdated();
        render();
      });
    });

    dlg.querySelector('#sp-open-drydock')?.addEventListener('click', () => {
      closeDialog();
      cb.onOpenDrydock();
    });

    dlg.querySelector('#sp-open-bank')?.addEventListener('click', () => {
      closeDialog();
      cb.onOpenBankOfLuna?.(portMeta?.portName);
    });
  };

  document.body.appendChild(dlg);
  render();
  dlg.showModal();
}
