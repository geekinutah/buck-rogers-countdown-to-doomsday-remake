import type { Character, GameDataBundle } from '../engine/types';
import {
  type CampaignFlags,
  canCharacterLevelUp,
  getActiveMissionSummary,
  getShopCatalog,
  healSquadFull,
  levelUpCharacter,
  xpNeededForNextLevel,
} from '../engine/campaignState';
import { hdAssetUrl } from '../engine/assetUrl';
import { buyAmmoClipForWeapon, getLocationShopCatalog } from '../engine/logbookAndWorld';
import { divvyCredits, giveItemSafe, toggleReadyItem } from '../engine/rulesEngine';
import {
  deductSquadCredits,
  getArmorySupplies,
  getShipAmmoRestockSummary,
  getSquadTotalCredits,
  getTotalShipSubsystemDamage,
  type PersistentShipState,
  repairShipSubsystems,
  restockShipAmmo,
  sellCharacterItem,
} from '../engine/shipSystems';
import { AUXILIARY_MISSIONS } from '../engine/specialEclSystems';
import { openLevelUpSkillDialog } from './campScreen';
import { renderCharacterPortraitSvg } from './portraitCanvas';

export type SalvationDistrict = 'hq' | 'bar' | 'clinic' | 'depot' | 'port';

export interface SalvationStationCallbacks {
  onLaunchDerelict: () => void;
  onLaunchSolarSystem: () => void;
  onStartAuxiliary: (eclKey: string) => void;
  onOpenDrydock: () => void;
  onOpenRoster: () => void;
  onOpenGear: () => void;
  onOpenSaveLoad: () => void;
  onOpenLogbook?: (entryId?: number) => void;
  onPlayVoiceLineId?: (lineId: string) => void;
  onAdvanceWaitTime: (minutes: number) => void;
  onRefreshHud: () => void;
  onToast: (msg: string) => void;
  onLog: (msg: string, tone: 'info' | 'hit' | 'miss' | 'hazard' | 'victory') => void;
}

const CANTINA_RUMORS: Array<{ speaker: string; voiceLineId: string; fallbackText: string }> = [
  {
    speaker: 'BAR PATRON',
    voiceLineId: 'ECL1_B17_8D34',
    fallbackText: "'NEVER TRUST A DIGITAL PERSONALITY!' URGES A BAR PATRON.",
  },
  {
    speaker: 'NEO WORKER',
    voiceLineId: 'ECL1_B17_8AA3',
    fallbackText: "A NEO WORKER WARNS YOU, 'I'VE HEARD THAT NEO IS FILLED WITH RAM SPIES. BE CAREFUL WHO YOU TRUST.'",
  },
  {
    speaker: 'NEO OFFICER',
    voiceLineId: 'ECL1_B17_8B0B',
    fallbackText: "'RAM HAS DEVELOPED HEAVY BATTLE ARMOR WITH FORCE FIELDS,' SAYS A NEO OFFICER. 'KEEP YOUR EYES OPEN FOR IT.'",
  },
  {
    speaker: 'NEO ROCKET JOCK',
    voiceLineId: 'ECL1_B17_8B7B',
    fallbackText: "A NEO ROCKET JOCK ADVISES, 'IN SPACE COMBAT, SHOOT OUT THE CONTROL SYSTEMS AND WEAPONS. THEN YOU CAN BOARD.'",
  },
  {
    speaker: 'NEO SOLDIER',
    voiceLineId: 'ECL1_B17_8BEB',
    fallbackText: "A SOLDIER SHARES SOME GOSSIP. 'I HEAR A RAM PACKING COMPANY LOST THEIR CONTRACT FOR GENNIE CONTAINMENT UNITS.'",
  },
  {
    speaker: 'STATION TECHNICIAN',
    voiceLineId: 'ECL1_B17_8C5D',
    fallbackText: "A TECHNICIAN SAYS, 'YOUR SHIP'S SCANNERS WILL SHOW TOWNS AS COLORFUL CIRCLES ON A PLANET'S SURFACE.'",
  },
  {
    speaker: 'VETERAN SOLDIER',
    voiceLineId: 'ECL1_B17_8CC7',
    fallbackText: "'THE THULE RADIUM MINE IS THE MOST BRUTAL PRISON IN THE SOLAR SYSTEM. NO ONE SURVIVES,' SAYS A SOLDIER.",
  },
  {
    speaker: 'MERCURIAN NEO OFFICER',
    voiceLineId: 'ECL1_B17_8D7D',
    fallbackText: "'THE SUN KING ON THE THIRD MERCURIAN MARIPOSA IS KNOWN TO BE...ECCENTRIC,' SAYS A MERCURIAN NEO OFFICER.",
  },
];

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function renderInteractiveSalvationStation(
  mount: HTMLElement,
  bundle: GameDataBundle,
  party: Character[],
  flags: CampaignFlags,
  shipState: PersistentShipState,
  cb: SalvationStationCallbacks
): void {
  let activeDistrict: SalvationDistrict = 'hq';
  let depotMode: 'gear' | 'supplies' | 'sell' = 'gear';
  let selectedCharIdx = 0;
  let selectedStorefront: 'hq' | number = 'hq';
  let barFeed: Array<{ who: string; text: string }> = [
    {
      who: 'STARLIGHT CANTINA',
      text: 'Warm synth-jazz hums beneath the curved viewport overlooking Earth. Off-duty NEO pilots and Belt haulers trade stories at the brass rail.',
    },
  ];
  let rumorCursor = 0;

  const hqCatalog = getShopCatalog(bundle);
  // Exact OG Salvation Supply Depot parity: stock only authentic Act 1 NEO Depot (OG Shop #1) instead of all 16 late-game shops!
  const ogStorefronts: Array<{ id: number; label: string; listings: ReturnType<typeof getLocationShopCatalog> }> = [];
  const shop1 = getLocationShopCatalog(bundle, 1);
  if (shop1.length > 0) {
    ogStorefronts.push({
      id: 1,
      label: `NEO QUARTERMASTER — OG SHOP #1 (${shop1.length} ITEMS)`,
      listings: shop1,
    });
  }
  const supplies = getArmorySupplies();

  const render = (resetScroll = false) => {
    const prevOuterScroll = !resetScroll
      ? mount.querySelector<HTMLElement>('[data-sal-scroll="outer"]')?.scrollTop ?? 0
      : 0;
    const mission = getActiveMissionSummary(flags);
    const buyer = party[selectedCharIdx] ?? party[0];
    const totalCredits = getSquadTotalCredits(party);
    const anyInjured = party.some((c) => c.hpCurrent < c.hpMax || c.status !== 'Okay');
    const levelUpsReady = party.filter((c) => canCharacterLevelUp(c, bundle.rules)).length;
    const shipDmg = getTotalShipSubsystemDamage(shipState);
    const missingFuel = Math.max(0, shipState.maxFuel - shipState.fuel);
    const fuelCost = Math.ceil(missingFuel * 0.5);
    const repairCost = shipDmg * 2;
    const ammoSummary = getShipAmmoRestockSummary(shipState);

    const activeCatalog =
      selectedStorefront === 'hq'
        ? hqCatalog
        : ogStorefronts.find((sf) => sf.id === selectedStorefront)?.listings ?? hqCatalog;

    const hotspots: Array<{
      id: SalvationDistrict;
      code: string;
      label: string;
      badge?: string;
      x: string;
      y: string;
      accent: string;
    }> = [
      {
        id: 'hq',
        code: 'HQ',
        label: 'HQ & TRAINING',
        badge: levelUpsReady > 0 ? `★ ${levelUpsReady} READY TO TRAIN` : 'COMMAND DECK',
        x: '68%',
        y: '28%',
        accent: 'amber',
      },
      {
        id: 'bar',
        code: 'BAR',
        label: 'STARLIGHT BAR',
        x: '38%',
        y: '34%',
        accent: 'purple',
      },
      {
        id: 'clinic',
        code: 'CLINIC',
        label: 'MED-BAY CLINIC',
        badge: anyInjured ? '✚ INJURED' : 'ALL CLEAR',
        x: '84%',
        y: '46%',
        accent: 'emerald',
      },
      {
        id: 'depot',
        code: 'DEPOT',
        label: 'SUPPLY DEPOT',
        x: '69%',
        y: '71%',
        accent: 'sky',
      },
      {
        id: 'port',
        code: 'PORT',
        label: 'LAUNCH HANGAR',
        badge: flags.act2DerelictCleared
          ? shipDmg > 0 || missingFuel > 0
            ? 'SERVICE NEEDED'
            : 'SOLAR HELM'
          : 'ACT 2 TUG READY',
        x: '46%',
        y: '68%',
        accent: 'rose',
      },
    ];

    const renderDistrictBody = (): string => {
      if (activeDistrict === 'bar') {
        return `
          <div class="grid grid-cols-1 lg:grid-cols-12 gap-4 font-mono">
            <div class="lg:col-span-5 rounded-xl bg-slate-900/90 border border-purple-400/45 overflow-hidden flex flex-col">
              <div class="relative h-48 bg-slate-950 overflow-hidden">
                <img src="${hdAssetUrl('/hd_assets/hubs/salvation_bar.jpg')}" alt="Starlight Cantina" class="w-full h-full object-cover" />
                <div class="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/20 to-transparent"></div>
                <div class="absolute bottom-2 left-3 right-3">
                  <div class="text-[10px] tracking-[0.25em] text-purple-300 uppercase">ECL1_B17 // DECK 3 CANTINA</div>
                  <div class="text-base font-black italic text-amber-300 drop-shadow">STARLIGHT BAR &amp; LOUNGE</div>
                </div>
              </div>
              <div class="p-3.5 space-y-2.5 flex-1 flex flex-col justify-between">
                <div class="text-xs text-slate-300 leading-relaxed">
                  Classic Salvation Station cantina. Buy a round, grab hot rations, listen to spacer gossip, or pass time while waiting on dock crews.
                </div>
                <div class="grid grid-cols-2 gap-2">
                  <button id="bar-drink" type="button" class="px-3 py-2 rounded-lg bg-purple-500/25 hover:bg-purple-500/45 border border-purple-400/70 text-purple-200 text-xs font-bold cursor-pointer">
                    🍺 BUY DRINK (5 CR)
                  </button>
                  <button id="bar-food" type="button" class="px-3 py-2 rounded-lg bg-amber-500/20 hover:bg-amber-500/40 border border-amber-400/70 text-amber-200 text-xs font-bold cursor-pointer">
                    🍜 ORDER FOOD (10 CR)
                  </button>
                  <button id="bar-talk" type="button" class="px-3 py-2 rounded-lg bg-sky-500/20 hover:bg-sky-500/40 border border-sky-400/70 text-sky-200 text-xs font-bold cursor-pointer">
                    💬 TALK TO PATRONS
                  </button>
                  <button id="bar-wait" type="button" class="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-200 text-xs font-bold cursor-pointer">
                    ⏳ WAIT (+2 HRS)
                  </button>
                </div>
              </div>
            </div>

            <div class="lg:col-span-7 rounded-xl bg-slate-950/90 border border-slate-800 p-4 flex flex-col justify-between space-y-3">
              <div class="flex items-center justify-between border-b border-slate-800 pb-2">
                <span class="text-xs font-bold text-purple-300 uppercase tracking-wider">CANTINA CHATTER &amp; RUMOR FEED</span>
                <span class="text-[10px] text-slate-400">SQUAD CREDITS: ${totalCredits} CR</span>
              </div>
              <div class="space-y-2 max-h-60 overflow-y-auto pr-1 flex-1">
                ${barFeed
                  .map(
                    (entry) => `
                  <div class="rounded-lg bg-slate-900/90 border border-slate-800 px-3 py-2">
                    <div class="text-[10px] font-bold text-amber-300 uppercase">${escapeHtml(entry.who)}</div>
                    <div class="text-xs text-slate-200 leading-relaxed mt-0.5">${escapeHtml(entry.text)}</div>
                  </div>`
                  )
                  .join('')}
              </div>
            </div>
          </div>
        `;
      }

      if (activeDistrict === 'clinic') {
        return `
          <div class="rounded-xl bg-slate-900/90 border border-emerald-400/45 overflow-hidden font-mono">
            <div class="relative h-40 sm:h-48 bg-slate-950 overflow-hidden border-b border-emerald-400/30">
              <img src="${hdAssetUrl('/hd_assets/hubs/salvation_clinic.jpg')}" alt="Salvation Station Med-Bay Clinic" class="w-full h-full object-cover" />
              <div class="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/35 to-transparent"></div>
              <div class="absolute bottom-3 left-4 right-4 flex flex-wrap items-end justify-between gap-3">
                <div>
                  <div class="text-[10px] tracking-[0.25em] text-emerald-300 uppercase">ECL1_B17 // MEDICAL RING</div>
                  <h3 class="text-lg sm:text-xl font-black italic text-emerald-200 drop-shadow">SALVATION STATION MED-BAY CLINIC</h3>
                  <div class="text-xs text-slate-300">Full trauma surgical suite, toxin flush, and coma revival (complimentary NEO care).</div>
                </div>
                <button id="clinic-heal-all" type="button" class="px-4 py-2.5 rounded-lg font-black text-xs cursor-pointer transition ${
                  anyInjured
                    ? 'bg-emerald-400 hover:bg-emerald-300 text-slate-950 shadow-lg shadow-emerald-500/30 animate-pulse'
                    : 'bg-slate-900/90 hover:bg-slate-800 border border-emerald-400/60 text-emerald-200'
                }">
                  ✚ DOCTOR: HEAL ENTIRE SQUAD (FREE NEO CARE)
                </button>
              </div>
            </div>
            <div class="p-4">
              <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              ${party
                .map((c) => {
                  const pct = Math.max(0, Math.min(100, Math.round((c.hpCurrent / Math.max(1, c.hpMax)) * 100)));
                  const ok = c.hpCurrent >= c.hpMax && c.status === 'Okay';
                  return `
                  <div class="rounded-lg bg-slate-950 border ${
                    ok ? 'border-emerald-500/40' : 'border-rose-500/60'
                  } p-3 flex items-center gap-3">
                    <div class="w-12 h-12 rounded-lg overflow-hidden border border-amber-400/50 shrink-0">${renderCharacterPortraitSvg(c)}</div>
                    <div class="min-w-0 flex-1 space-y-1">
                      <div class="flex items-center justify-between gap-1">
                        <span class="text-xs font-bold text-amber-200 truncate">${escapeHtml(c.name)}</span>
                        <span class="text-[10px] font-bold ${ok ? 'text-emerald-400' : 'text-rose-400'}">${escapeHtml(c.status)}</span>
                      </div>
                      <div class="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                        <div class="h-full ${pct > 60 ? 'bg-emerald-400' : pct > 30 ? 'bg-amber-400' : 'bg-rose-500'}" style="width:${pct}%"></div>
                      </div>
                      <div class="text-[10px] text-slate-400">HP ${c.hpCurrent}/${c.hpMax}</div>
                    </div>
                  </div>`;
                })
                .join('')}
              </div>
            </div>
          </div>
        `;
      }

      if (activeDistrict === 'depot') {
        return `
          <div class="space-y-3 font-mono">
            <div class="relative h-36 sm:h-44 rounded-xl overflow-hidden border border-sky-400/40 bg-slate-950">
              <img src="${hdAssetUrl('/hd_assets/hubs/salvation_depot.jpg')}" alt="NEO Supply Depot & Armory" class="w-full h-full object-cover" />
              <div class="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/30 to-transparent"></div>
              <div class="absolute bottom-2.5 left-4 right-4 flex flex-wrap items-end justify-between gap-2">
                <div>
                  <div class="text-[10px] tracking-[0.25em] text-sky-300 uppercase">ECL1_B17 // QUARTERMASTER ARMORY</div>
                  <div class="text-lg font-black italic text-amber-300 drop-shadow">NEO SUPPLY DEPOT &amp; EQUIPMENT BAY</div>
                </div>
                <span class="px-2.5 py-1 rounded bg-slate-950/85 border border-amber-400/45 text-xs text-amber-200 font-bold">SQUAD POOL: ${totalCredits} CR</span>
              </div>
            </div>
            <div class="flex flex-wrap items-center justify-between gap-2 bg-slate-900/90 border border-sky-400/35 rounded-xl p-3">
              <div class="flex flex-wrap items-center gap-2 text-xs text-slate-300">
                <span>OPERATIVE:</span>
                <select id="shop-buyer" class="rounded bg-slate-950 border border-amber-400/60 px-2 py-1 text-amber-200">
                  ${party
                    .map(
                      (c, idx) =>
                        `<option value="${idx}" ${idx === selectedCharIdx ? 'selected' : ''}>${escapeHtml(c.name)} (${c.credits} CR • ${c.inventory.length}/16)</option>`
                    )
                    .join('')}
                </select>
                <div class="flex items-center gap-1">
                  <button data-depot-mode="gear" type="button" class="px-2.5 py-1 rounded text-[11px] border cursor-pointer ${
                    depotMode === 'gear' ? 'bg-amber-400 text-slate-950 border-amber-300 font-bold' : 'bg-slate-950 border-slate-700 text-slate-300'
                  }">WEAPONS &amp; ARMOR</button>
                  <button data-depot-mode="supplies" type="button" class="px-2.5 py-1 rounded text-[11px] border cursor-pointer ${
                    depotMode === 'supplies' ? 'bg-emerald-400 text-slate-950 border-emerald-300 font-bold' : 'bg-slate-950 border-slate-700 text-slate-300'
                  }">SUPPLIES</button>
                  <button data-depot-mode="sell" type="button" class="px-2.5 py-1 rounded text-[11px] border cursor-pointer ${
                    depotMode === 'sell' ? 'bg-sky-400 text-slate-950 border-sky-300 font-bold' : 'bg-slate-950 border-slate-700 text-slate-300'
                  }">SELL GEAR</button>
                </div>
                <select id="shop-storefront" aria-label="Storefront" class="rounded bg-slate-950 border border-sky-400/60 px-2 py-1 text-[11px] text-sky-200">
                  <option value="hq" ${selectedStorefront === 'hq' ? 'selected' : ''}>NEO SUPPLY DEPOT (FULL)</option>
                  ${ogStorefronts
                    .map(
                      (sf) =>
                        `<option value="${sf.id}" ${selectedStorefront === sf.id ? 'selected' : ''}>${escapeHtml(sf.label)}</option>`
                    )
                    .join('')}
                </select>
              </div>
              <div class="flex flex-wrap items-center gap-1.5">
                <button id="shop-pool" type="button" class="px-3 py-1 rounded bg-sky-500/20 hover:bg-sky-500/35 border border-sky-400/60 text-sky-200 text-xs cursor-pointer">
                  POOL CREDITS → ${escapeHtml(buyer.name.toUpperCase())}
                </button>
                <button id="shop-divvy" type="button" class="px-3 py-1 rounded bg-amber-500/20 hover:bg-amber-500/35 border border-amber-400/60 text-amber-200 text-xs cursor-pointer">
                  DIVVY CREDITS
                </button>
              </div>
            </div>
            ${
              depotMode === 'gear'
                ? `<div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-72 overflow-y-auto pr-1">
                  ${activeCatalog
                    .map((item, idx) => {
                      const def = bundle.items.itemTypes[item.template.itemType];
                      const autoReady =
                        def !== undefined && !def.isConsumable && [0, 1, 2, 3, 4, 6, 7].includes(def.slot);
                      return `
                      <div class="rounded-lg bg-slate-900/90 border border-slate-800 hover:border-amber-400/50 p-3 flex flex-col justify-between gap-2">
                        <div>
                          <div class="flex items-center justify-between gap-2">
                            <span class="font-bold text-xs text-amber-200">${escapeHtml(item.template.name)}</span>
                            <span class="text-[11px] font-bold text-emerald-300">${item.price} CR</span>
                          </div>
                          <div class="text-[10px] text-sky-300 mt-0.5">${escapeHtml(item.desc)}</div>
                        </div>
                        <button data-buy-idx="${idx}" type="button" ${
                        buyer.credits < item.price || buyer.inventory.length >= 16 ? 'disabled' : ''
                      } class="w-full py-1.5 rounded text-[11px] font-bold cursor-pointer ${
                        buyer.credits >= item.price && buyer.inventory.length < 16
                          ? 'bg-amber-400 hover:bg-amber-300 text-slate-950'
                          : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                      }">${
                        buyer.inventory.length >= 16
                          ? 'PACK FULL (16/16)'
                          : buyer.credits >= item.price
                          ? autoReady
                            ? 'BUY & READY'
                            : 'BUY ITEM'
                          : 'INSUFFICIENT CREDITS'
                      }</button>
                      </div>`;
                    })
                    .join('')}
                </div>`
                : depotMode === 'supplies'
                ? `<div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  ${supplies
                    .map(
                      (sup, idx) => `
                    <div class="rounded-lg bg-slate-900/90 border border-slate-800 hover:border-emerald-400/50 p-3 flex flex-col justify-between gap-2">
                      <div>
                        <div class="flex items-center justify-between gap-2">
                          <span class="font-bold text-xs text-emerald-200">${escapeHtml(sup.name)}</span>
                          <span class="text-[11px] font-bold text-amber-300">${sup.price} CR</span>
                        </div>
                        <div class="text-[10px] text-slate-300 mt-0.5">${escapeHtml(sup.desc)}</div>
                      </div>
                      <button data-buy-sup="${idx}" type="button" ${
                        buyer.credits < sup.price || buyer.inventory.length >= 16 ? 'disabled' : ''
                      } class="w-full py-1.5 rounded text-[11px] font-bold cursor-pointer ${
                        buyer.credits >= sup.price && buyer.inventory.length < 16
                          ? 'bg-emerald-400 hover:bg-emerald-300 text-slate-950'
                          : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                      }">${
                        buyer.inventory.length >= 16
                          ? 'PACK FULL'
                          : buyer.credits >= sup.price
                          ? 'BUY SUPPLY'
                          : 'INSUFFICIENT CREDITS'
                      }</button>
                    </div>`
                    )
                    .join('')}
                </div>`
                : `<div class="space-y-1.5 max-h-64 overflow-y-auto pr-1">
                  ${
                    buyer.inventory.length === 0
                      ? `<div class="rounded-lg bg-slate-900 border border-slate-800 p-4 text-xs text-slate-400">No items in ${escapeHtml(buyer.name)}'s pack to sell.</div>`
                      : buyer.inventory
                          .map((it, idx) => {
                            const qty = !it.ammoClip && (it.flags & 0x20) === 0 ? Math.max(1, it.quantity || 1) : 1;
                            const sellVal = Math.floor(Math.max(0, it.value || 0) * 0.5) * qty;
                            return `
                            <div class="flex items-center justify-between gap-2 rounded-lg bg-slate-900/90 border border-slate-800 px-3 py-2 text-xs">
                              <div class="min-w-0">
                                <span class="font-bold ${it.readied ? 'text-emerald-300' : 'text-slate-200'}">${escapeHtml(it.name)}</span>
                                <span class="text-[10px] text-slate-400 ml-2">${it.readied ? '[EQUIPPED — UNREADY TO SELL]' : ''}${it.quantity > 1 ? ` ×${it.quantity}` : ''}</span>
                              </div>
                              <button data-sell-idx="${idx}" type="button" ${it.readied ? 'disabled' : ''} class="px-3 py-1 rounded bg-sky-500/20 hover:bg-sky-500/40 disabled:opacity-35 disabled:cursor-not-allowed border border-sky-400/60 text-sky-200 text-[11px] font-bold cursor-pointer shrink-0">
                                ${it.readied ? 'READIED' : `SELL (+${sellVal} CR)`}
                              </button>
                            </div>`;
                          })
                          .join('')
                  }
                </div>`
            }
          </div>
        `;
      }

      if (activeDistrict === 'port') {
        return `
          <div class="grid grid-cols-1 lg:grid-cols-12 gap-4 font-mono">
            <div class="lg:col-span-6 rounded-xl bg-slate-900/95 border border-rose-400/45 overflow-hidden flex flex-col">
              <div class="relative h-48 sm:h-52 bg-black">
                <img src="${hdAssetUrl('/hd_assets/hubs/salvation_hangar.jpg')}" alt="Salvation Station Orbital Launch Hangar" class="w-full h-full object-cover" />
                <div class="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/20 to-transparent"></div>
                <div class="absolute bottom-2.5 left-3.5 right-3.5 flex items-end justify-between gap-2">
                  <div>
                    <div class="text-[10px] tracking-[0.25em] text-rose-300 uppercase">ECL1_B17 // ORBITAL LAUNCH HANGAR</div>
                    <div class="text-base font-black italic text-amber-300 drop-shadow">${escapeHtml(shipState.shipName.toUpperCase())}</div>
                  </div>
                  <span class="px-2 py-0.5 rounded bg-slate-950/85 border border-sky-400/50 text-[10px] text-sky-300">
                    FUEL ${shipState.fuel}/${shipState.maxFuel} • DMG ${shipDmg}
                  </span>
                </div>
              </div>
              <div class="p-3.5 space-y-2.5 flex-1 flex flex-col justify-between">
                <div class="text-xs text-slate-300">
                  ${
                    flags.act2DerelictCleared
                      ? 'Your NEO cruiser is fueled and cleared for orbital departure into the live 22×22 Solar System!'
                      : 'Act 2 Priority Sortie: Launch rescue tug to board the Zero-G Derelict Vessel (Sector 2-32), or enter Solar System Helm.'
                  }
                </div>
                <div class="flex flex-wrap gap-2">
                  ${
                    !flags.act2DerelictCleared
                      ? `<button id="port-launch-derelict" type="button" class="flex-1 px-4 py-2.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs cursor-pointer shadow-lg shadow-amber-500/20">
                          🚀 LAUNCH: DERELICT VESSEL (ACT 2)
                        </button>`
                      : ''
                  }
                  <button id="port-launch-solar" type="button" ${
                    flags.act2DerelictCleared ? '' : 'disabled title="Complete the Act 2 Derelict Vessel mission (Sector 2-32) before launching to the Solar System Helm"'
                  } class="flex-1 px-4 py-2.5 rounded-lg ${
                    flags.act2DerelictCleared
                      ? 'bg-amber-400 hover:bg-amber-300 text-slate-950 font-black shadow-lg shadow-amber-500/20 cursor-pointer'
                      : 'bg-slate-800/80 border border-slate-700 text-slate-500 font-bold opacity-55 cursor-not-allowed'
                  } text-xs">
                    ${
                      flags.act2DerelictCleared
                        ? '🌌 LAUNCH TO SOLAR SYSTEM HELM →'
                        : '🔒 SOLAR HELM LOCKED (CLEAR SECTOR 2-32 FIRST)'
                    }
                  </button>
                </div>
              </div>
            </div>

            <!-- Classic OG ECL1_B17 Port Services (REPAIR / FUEL / AMMO / MED SUP) -->
            <div class="lg:col-span-6 rounded-xl bg-slate-950/90 border border-slate-800 p-4 space-y-3">
              <div class="flex items-center justify-between border-b border-slate-800 pb-2">
                <span class="text-xs font-bold text-amber-300 uppercase tracking-wider">SALVATION PORT SERVICES (OG MENU)</span>
                <span class="text-[11px] text-emerald-300 font-bold">${totalCredits} CR</span>
              </div>
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button id="port-repair" type="button" ${shipDmg <= 0 ? 'disabled' : ''} class="text-left p-3 rounded-lg border transition cursor-pointer ${
                  shipDmg > 0
                    ? 'bg-slate-900 hover:bg-slate-800 border-amber-400/60 text-amber-200'
                    : 'bg-slate-900/50 border-slate-800 text-slate-500 cursor-not-allowed'
                }">
                  <div class="text-xs font-black">🔧 REPAIR SHIP</div>
                  <div class="text-[10px] opacity-80">${shipDmg > 0 ? `Fix ${shipDmg} dmg (-${repairCost} CR)` : 'All systems 100%'}</div>
                </button>
                <button id="port-fuel" type="button" ${missingFuel <= 0 ? 'disabled' : ''} class="text-left p-3 rounded-lg border transition cursor-pointer ${
                  missingFuel > 0
                    ? 'bg-slate-900 hover:bg-slate-800 border-sky-400/60 text-sky-200'
                    : 'bg-slate-900/50 border-slate-800 text-slate-500 cursor-not-allowed'
                }">
                  <div class="text-xs font-black">⛽ REFUEL TANKS</div>
                  <div class="text-[10px] opacity-80">${missingFuel > 0 ? `+${missingFuel} fuel (-${fuelCost} CR)` : 'Fuel tanks full'}</div>
                </button>
                <button id="port-ammo" type="button" ${ammoSummary.totalMissingRounds <= 0 ? 'disabled' : ''} class="text-left p-3 rounded-lg border transition cursor-pointer ${
                  ammoSummary.totalMissingRounds > 0
                    ? 'bg-slate-900 hover:bg-slate-800 border-rose-400/60 text-rose-200'
                    : 'bg-slate-900/50 border-slate-800 text-slate-500 cursor-not-allowed'
                }">
                  <div class="text-xs font-black">🚀 SHIP AMMO</div>
                  <div class="text-[10px] opacity-80">${
                    ammoSummary.totalMissingRounds > 0
                      ? `Restock ${ammoSummary.totalMissingRounds} rds (-${ammoSummary.totalCost} CR)`
                      : 'Ordnance bays full'
                  }</div>
                </button>
                <button id="port-medsup" type="button" class="text-left p-3 rounded-lg bg-slate-900 hover:bg-slate-800 border border-emerald-400/60 text-emerald-200 transition cursor-pointer">
                  <div class="text-xs font-black">💊 MED SUPPLIES</div>
                  <div class="text-[10px] opacity-80">Buy Field Med-Kit (80 CR)</div>
                </button>
              </div>
              <button id="port-full-drydock" type="button" class="w-full py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-sky-400/50 text-sky-200 text-xs font-bold cursor-pointer">
                OPEN FULL SHIP DRYDOCK &amp; UPGRADES →
              </button>
            </div>
          </div>
        `;
      }

      // Default: HQ — Command Deck + Training Hall + Auxiliary Station Ops
      return `
        <div class="grid grid-cols-1 lg:grid-cols-12 gap-4 font-mono">
          <div class="lg:col-span-5 rounded-xl bg-slate-900/90 border border-amber-400/45 overflow-hidden flex flex-col">
            <div class="relative h-48 bg-slate-950 overflow-hidden">
              <img src="${hdAssetUrl('/hd_assets/hubs/salvation_hq.jpg')}" alt="Salvation Station Command HQ & Training Deck" class="w-full h-full object-cover" />
              <div class="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/30 to-transparent"></div>
              <div class="absolute bottom-2.5 left-3 right-3 flex items-end gap-3">
                <img src="${hdAssetUrl('/hd_assets/stills/PIC1_66.png')}" alt="Commander Carlton Turabian" class="w-14 h-14 rounded-lg object-cover object-top border-2 border-amber-400/80 shadow-lg shrink-0" />
                <div class="min-w-0">
                  <div class="text-[10px] tracking-[0.22em] text-sky-300 uppercase">COMMAND DECK // BRIEFING</div>
                  <div class="text-sm font-black italic text-amber-300 truncate drop-shadow">CMDR. CARLTON TURABIAN</div>
                </div>
              </div>
            </div>
            <div class="p-3.5 space-y-2.5 flex-1 flex flex-col justify-between">
              <p class="text-xs text-slate-200 leading-relaxed">${escapeHtml(mission.guidance)}</p>
              <div class="flex flex-wrap gap-2 pt-1">
                <button id="hq-briefing-log" type="button" class="px-3 py-1.5 rounded bg-amber-400/20 hover:bg-amber-400 hover:text-slate-950 border border-amber-400/70 text-amber-200 text-[11px] font-bold cursor-pointer">
                  📋 ORDERS (LOG_01)
                </button>
                <button id="hq-roster" type="button" class="px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-600 text-sky-200 text-[11px] font-bold cursor-pointer">
                  👥 ROSTER / .WHO
                </button>
                <button id="hq-gear" type="button" class="px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-600 text-amber-200 text-[11px] font-bold cursor-pointer">
                  🎒 SQUAD GEAR
                </button>
                <button id="hq-saveload" type="button" class="px-3 py-1.5 rounded bg-sky-500/20 hover:bg-sky-500/35 border border-sky-400/60 text-sky-200 text-[11px] font-bold cursor-pointer">
                  💾 SAVE / LOAD
                </button>
              </div>
            </div>
          </div>

          <div class="lg:col-span-7 space-y-3">
            <!-- Training Hall Promotions right inside HQ -->
            <div class="rounded-xl bg-slate-950/90 border-2 ${
              levelUpsReady > 0 ? 'border-emerald-400/75 shadow-lg shadow-emerald-500/15' : 'border-amber-400/35'
            } p-3.5 space-y-2.5">
              <div class="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span class="font-black text-amber-300 uppercase tracking-wider">★ NEO TRAINING HALL // LEVEL PROMOTIONS</span>
                <span class="${levelUpsReady > 0 ? 'text-emerald-300 font-black animate-pulse' : 'text-slate-400'}">
                  ${levelUpsReady > 0 ? `${levelUpsReady} OPERATIVE(S) READY TO TRAIN!` : 'EARN XP IN MISSIONS TO PROMOTE'}
                </span>
              </div>
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
                ${party
                  .map((c, idx) => {
                    const ready = canCharacterLevelUp(c, bundle.rules);
                    const need = xpNeededForNextLevel(c.level, bundle.rules, c.careerId);
                    const pct = c.level >= 8 ? 100 : Math.max(0, Math.min(100, Math.round((c.xp / Math.max(1, need)) * 100)));
                    const remaining = Math.max(0, need - c.xp);
                    return `
                    <div class="rounded-lg bg-slate-900 border ${
                      ready ? 'border-emerald-400/80' : 'border-slate-800'
                    } p-2.5 flex items-center justify-between gap-2">
                      <div class="min-w-0 flex-1 space-y-1">
                        <div class="text-xs font-bold text-amber-200 truncate">${escapeHtml(c.name)} <span class="text-sky-300">Lv ${c.level}</span></div>
                        <div class="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                          <div class="h-full ${ready ? 'bg-emerald-400' : 'bg-sky-400/80'}" style="width:${pct}%"></div>
                        </div>
                        <div class="text-[10px] ${ready ? 'text-emerald-300 font-bold' : 'text-slate-400'}">${
                          c.level >= 8
                            ? `XP ${c.xp} • MAX LEVEL`
                            : ready
                              ? `XP ${c.xp}/${need} — READY FOR LV ${c.level + 1}!`
                              : `XP ${c.xp}/${need} (${remaining} XP to Lv ${c.level + 1})`
                        }</div>
                      </div>
                      <button data-hq-train="${idx}" type="button" class="px-2.5 py-1.5 rounded text-[10px] font-black shrink-0 cursor-pointer transition ${
                      ready
                        ? 'bg-emerald-400 hover:bg-emerald-300 text-slate-950 shadow shadow-emerald-500/30'
                        : 'bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-400'
                    }">${ready ? `★ TRAIN LV ${c.level + 1} →` : c.level >= 8 ? 'MAX LV 8' : `NEED ${remaining} XP`}</button>
                    </div>`;
                  })
                  .join('')}
              </div>
            </div>

            <!-- Auxiliary Station Operations (ECL1_B18) -->
            <div class="rounded-xl bg-slate-950/90 border border-slate-800 p-3.5 space-y-2">
              <div class="text-[11px] font-bold text-sky-300 uppercase tracking-wider">AUXILIARY STATION OPERATIONS</div>
              ${AUXILIARY_MISSIONS.filter((m) => m.hubParent === 'salvation_hub')
                .map((m) => {
                  const cleared = flags.clearedObjectives.includes(m.eclKey);
                  return `
                  <div class="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-slate-900 border ${
                    cleared ? 'border-emerald-500/50' : 'border-sky-400/50'
                  }">
                    <div class="min-w-0">
                      <div class="text-xs font-bold ${cleared ? 'text-emerald-300' : 'text-amber-200'}">${escapeHtml(m.title)}</div>
                      <div class="text-[10px] text-slate-400">${escapeHtml(m.subtitle)}</div>
                    </div>
                    <button data-aux-ecl="${m.eclKey}" type="button" class="px-3 py-1.5 rounded text-[11px] font-bold cursor-pointer ${
                    cleared
                      ? 'bg-slate-800 hover:bg-slate-700 border border-emerald-500/50 text-emerald-300'
                      : 'bg-sky-500 hover:bg-sky-400 text-slate-950'
                  }">${cleared ? '✓ REPLAY OPS' : 'DEPLOY OPS'}</button>
                  </div>`;
                })
                .join('')}
            </div>
          </div>
        </div>
      `;
    };

    mount.innerHTML = `
      <div data-sal-scroll="outer" class="absolute inset-0 z-20 flex flex-col bg-slate-950 overflow-y-auto">
        <!-- Interactive 1988 Anime OVA Orbital Station Cutaway Viewport -->
        <div class="relative shrink-0 h-56 sm:h-64 border-b-2 border-amber-400/60 overflow-hidden bg-slate-950">
          <img
            src="${hdAssetUrl('/hd_assets/hubs/salvation_exterior.jpg')}"
            alt="Salvation Station Orbital Base"
            class="absolute inset-0 w-full h-full object-cover opacity-85"
          />
          <div class="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/20 to-slate-950/60"></div>

          <!-- Top Station Title Bar -->
          <div class="relative z-10 flex flex-wrap items-center justify-between gap-2 px-5 pt-3 font-mono">
            <div>
              <div class="text-[10px] tracking-[0.28em] text-sky-300 uppercase drop-shadow">ECL1_B17 // SECRET NEO ORBITAL BASE</div>
              <h2 class="text-xl sm:text-2xl font-black italic text-amber-300 drop-shadow">SALVATION STATION</h2>
            </div>
            <div class="flex flex-wrap items-center gap-2 text-[11px]">
              <span class="px-2.5 py-1 rounded bg-slate-950/85 border border-amber-400/45 text-amber-200 font-bold">
                💰 ${totalCredits} CR
              </span>
              <span class="px-2.5 py-1 rounded bg-slate-950/85 border border-sky-400/45 text-sky-200">
                SELECT ANY STATION BAY BELOW
              </span>
            </div>
          </div>

          <!-- 5 Interactive Station District Hotspots right on the Orbital Station! -->
          ${hotspots
            .map((h) => {
              const active = activeDistrict === h.id;
              return `
              <button
                data-sal-district="${h.id}"
                type="button"
                style="left:${h.x}; top:${h.y};"
                class="absolute z-20 -translate-x-1/2 -translate-y-1/2 px-3 py-1.5 rounded-lg font-mono text-left transition cursor-pointer backdrop-blur-sm border-2 ${
                  active
                    ? 'bg-amber-400 text-slate-950 border-white shadow-[0_0_24px_rgba(251,191,36,0.65)] scale-105'
                    : 'bg-slate-950/88 hover:bg-slate-900 text-slate-100 border-sky-400/75 hover:border-amber-300 shadow-lg'
                }"
              >
                <div class="flex items-center gap-1.5">
                  <span class="w-2 h-2 rounded-full ${active ? 'bg-slate-950' : 'bg-amber-400 animate-pulse'}"></span>
                  <span class="text-[11px] font-black whitespace-nowrap">${h.code} // ${h.label}</span>
                </div>
                ${
                  h.badge
                    ? `<div class="text-[9px] font-bold uppercase ${active ? 'text-slate-900' : 'text-emerald-300'} mt-0.5">${h.badge}</div>`
                    : ''
                }
              </button>`;
            })
            .join('')}
        </div>

        <!-- Compact 5-District Transit Rail (BAR / CLINIC / DEPOT / HQ & TRAINING / PORT) -->
        <div class="shrink-0 flex flex-wrap items-center justify-between gap-2 px-5 py-2 bg-slate-900/95 border-b border-slate-800 font-mono text-xs">
          <div class="flex flex-wrap gap-1.5">
            ${(
              [
                ['hq', levelUpsReady > 0 ? `★ HQ & TRAINING (${levelUpsReady})` : '🎖 HQ & TRAINING'],
                ['bar', '🍺 BAR'],
                ['clinic', anyInjured ? '✚ CLINIC (!)' : '✚ CLINIC'],
                ['depot', '🔫 DEPOT'],
                ['port', '🚀 LAUNCH HANGAR'],
              ] as Array<[SalvationDistrict, string]>
            )
              .map(
                ([id, lbl]) => `
              <button data-sal-district="${id}" type="button" class="px-3 py-1.5 rounded-md border font-bold cursor-pointer transition ${
                  activeDistrict === id
                    ? 'bg-amber-400 text-slate-950 border-amber-300'
                    : id === 'hq' && levelUpsReady > 0
                      ? 'bg-emerald-950/80 border-emerald-400/75 text-emerald-200 hover:bg-emerald-900'
                      : 'bg-slate-950 border-slate-700 text-slate-300 hover:border-sky-400'
                }">${lbl}</button>`
              )
              .join('')}
          </div>
          <div class="text-[11px] text-emerald-300 truncate">${escapeHtml(mission.actLabel)}: ${escapeHtml(mission.title)}</div>
        </div>

        <!-- Active District Console -->
        <div class="flex-1 p-4 sm:p-5">
          ${renderDistrictBody()}
        </div>
      </div>
    `;

    const outerEl = mount.querySelector<HTMLElement>('[data-sal-scroll="outer"]');
    if (outerEl && prevOuterScroll > 0) outerEl.scrollTop = prevOuterScroll;

    // Bind District Hotspot & Rail switches
    mount.querySelectorAll<HTMLButtonElement>('[data-sal-district]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeDistrict = btn.dataset.salDistrict as SalvationDistrict;
        render(false);
      });
    });

    // BAR actions (authentic ECL1_B17 BAR loop)
    mount.querySelector('#bar-drink')?.addEventListener('click', () => {
      if (!deductSquadCredits(party, 5)) {
        cb.onToast('Need 5 CR for a round of drinks.');
        return;
      }
      barFeed.unshift({
        who: 'BARTENDER',
        text: 'You get a drink (-5 CR). Cold Martian synth-ale hits the spot after zero-G duty.',
      });
      cb.onPlayVoiceLineId?.('ECL1_B17_897B');
      cb.onLog('Salvation Bar: Bought a round of drinks (-5 CR).', 'info');
      cb.onRefreshHud();
      render();
    });
    mount.querySelector('#bar-food')?.addEventListener('click', () => {
      if (!deductSquadCredits(party, 10)) {
        cb.onToast('Need 10 CR for a hot station meal.');
        return;
      }
      barFeed.unshift({
        who: 'GALLEY SERVE',
        text: 'You order some food (-10 CR). Hot hydroponic noodles and protein steaks restore squad spirits.',
      });
      cb.onPlayVoiceLineId?.('ECL1_B17_89DF');
      cb.onLog('Salvation Bar: Ordered hot rations (-10 CR).', 'info');
      cb.onRefreshHud();
      render();
    });
    mount.querySelector('#bar-talk')?.addEventListener('click', () => {
      const rumor = CANTINA_RUMORS[rumorCursor % CANTINA_RUMORS.length];
      rumorCursor++;
      const text = bundle.dialogueLineById.get(rumor.voiceLineId)?.text || rumor.fallbackText;
      barFeed.unshift({ who: rumor.speaker, text });
      cb.onPlayVoiceLineId?.(rumor.voiceLineId);
      cb.onLog(`Salvation Bar (${rumor.speaker}): ${text}`, 'info');
      render();
    });
    mount.querySelector('#bar-wait')?.addEventListener('click', () => {
      cb.onAdvanceWaitTime(120);
      barFeed.unshift({
        who: 'STATION CLOCK (+2 HRS)',
        text: 'You wait around watching orbital shuttles cycle through the docking rings.',
      });
      cb.onPlayVoiceLineId?.('ECL1_B17_8A0C');
      cb.onRefreshHud();
      render();
    });

    // CLINIC actions
    mount.querySelector('#clinic-heal-all')?.addEventListener('click', () => {
      healSquadFull(party);
      cb.onPlayVoiceLineId?.('ECL1_B17_8DE2');
      cb.onLog('Salvation Clinic: The doctor heals everyone in the team.', 'victory');
      cb.onToast('THE DOCTOR HEALS EVERYONE IN THE TEAM!');
      cb.onRefreshHud();
      render();
    });

    // HQ actions
    mount.querySelector('#hq-briefing-log')?.addEventListener('click', () => cb.onOpenLogbook?.(1));
    mount.querySelector('#hq-roster')?.addEventListener('click', () => cb.onOpenRoster());
    mount.querySelector('#hq-gear')?.addEventListener('click', () => cb.onOpenGear());
    mount.querySelector('#hq-saveload')?.addEventListener('click', () => cb.onOpenSaveLoad());
    mount.querySelectorAll<HTMLButtonElement>('[data-hq-train]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const ch = party[Number(btn.dataset.hqTrain)];
        if (!ch) return;
        if (ch.status === 'Dead') {
          cb.onToast(`${ch.name} must be conscious to train — visit Med-Bay Clinic first.`);
          return;
        }
        if (ch.level >= 8) {
          cb.onToast(`${ch.name} has already reached maximum Level 8.`);
          return;
        }
        if (!canCharacterLevelUp(ch, bundle.rules)) {
          const need = xpNeededForNextLevel(ch.level, bundle.rules, ch.careerId);
          const rem = Math.max(0, need - ch.xp);
          cb.onToast(`${ch.name} needs ${rem.toLocaleString()} more XP to train to Level ${ch.level + 1}.`);
          return;
        }
        const res = levelUpCharacter(bundle, ch);
        if (!res || res.hpGain <= 0) return;
        cb.onLog(
          `PROMOTION: ${ch.name} reached Level ${res.newLevel} (+${res.hpGain} Max HP)!`,
          'victory'
        );
        openLevelUpSkillDialog(bundle, ch, res.hpGain, () => {
          cb.onRefreshHud();
          render();
        });
      });
    });
    mount.querySelectorAll<HTMLButtonElement>('[data-aux-ecl]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.auxEcl;
        if (key) cb.onStartAuxiliary(key);
      });
    });

    // DEPOT actions
    mount.querySelector('#shop-buyer')?.addEventListener('change', (e) => {
      selectedCharIdx = Number((e.target as HTMLSelectElement).value);
      render();
    });
    mount.querySelector('#shop-storefront')?.addEventListener('change', (e) => {
      const val = (e.target as HTMLSelectElement).value;
      selectedStorefront = val === 'hq' ? 'hq' : Number(val);
      render();
    });
    mount.querySelectorAll<HTMLButtonElement>('[data-depot-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        depotMode = btn.dataset.depotMode as 'gear' | 'supplies' | 'sell';
        render();
      });
    });
    mount.querySelector('#shop-pool')?.addEventListener('click', () => {
      let moved = 0;
      for (const ch of party) {
        if (ch !== buyer && ch.credits > 0) {
          moved += ch.credits;
          buyer.credits += ch.credits;
          ch.credits = 0;
        }
      }
      if (moved > 0) {
        cb.onToast(`Pooled ${moved} CR into ${buyer.name}'s account!`);
        cb.onRefreshHud();
        render();
      }
    });
    mount.querySelector('#shop-divvy')?.addEventListener('click', () => {
      const eligible = party.filter((c) => !c.isNpc && c.status !== 'Dead');
      if (eligible.length === 0) return;
      let total = 0;
      for (const ch of eligible) {
        total += Math.max(0, ch.credits);
        ch.credits = 0;
      }
      if (total > 0) {
        const share = divvyCredits(party, total);
        cb.onToast(`Divvied ${total.toLocaleString()} CR evenly (${share.toLocaleString()} CR each)!`);
        cb.onLog(`Supply Depot: Divvied ${total.toLocaleString()} CR across ${eligible.length} operatives (${share.toLocaleString()} CR each).`, 'info');
        cb.onRefreshHud();
        render();
      } else {
        cb.onToast('No squad credits to divvy.');
      }
    });
    mount.querySelectorAll<HTMLButtonElement>('[data-buy-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const listing = activeCatalog[Number(btn.dataset.buyIdx)];
        if (!listing || buyer.credits < listing.price) return;
        const clone = {
          ...listing.template,
          nameIds: [...listing.template.nameIds],
          special: [...listing.template.special],
          readied: false,
        };
        if (!giveItemSafe(buyer, clone, 16)) {
          cb.onToast(`${buyer.name}'s pack is full (16/16)!`);
          return;
        }
        buyer.credits -= listing.price;
        const idx = buyer.inventory.length - 1;
        const def = bundle.items.itemTypes[clone.itemType];
        if (def && !def.isConsumable && [0, 1, 2, 3, 4, 6, 7].includes(def.slot)) {
          toggleReadyItem(bundle.items, buyer, idx);
        }
        cb.onLog(`Supply Depot: ${buyer.name} purchased ${clone.name} (-${listing.price} CR).`, 'info');
        cb.onToast(`Purchased ${clone.name}!`);
        cb.onRefreshHud();
        render();
      });
    });
    mount.querySelectorAll<HTMLButtonElement>('[data-buy-sup]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sup = supplies[Number(btn.dataset.buySup)];
        if (!sup || buyer.credits < sup.price) return;
        if (sup.id === 'supply_universal_ammo') {
          const wpnIdx = buyer.inventory.findIndex((it) => it.readied && it.ammoClip);
          const fallbackIdx = wpnIdx >= 0 ? wpnIdx : buyer.inventory.findIndex((it) => it.ammoClip);
          if (fallbackIdx < 0) {
            cb.onToast(`${buyer.name} has no ammo-fed weapon to reload!`);
            return;
          }
          const clipRes = buyAmmoClipForWeapon(buyer, fallbackIdx, bundle.items, false);
          if (!clipRes) {
            cb.onToast('Weapon magazine is already full or insufficient credits.');
            return;
          }
          cb.onLog(`Supply Depot: ${clipRes.log}`, 'info');
          cb.onToast(clipRes.log);
          cb.onRefreshHud();
          render();
          return;
        }
        const clone = { ...sup.item, nameIds: [...sup.item.nameIds], special: [...sup.item.special] };
        if (!giveItemSafe(buyer, clone, 16)) {
          cb.onToast(`${buyer.name}'s pack is full (16/16)!`);
          return;
        }
        buyer.credits -= sup.price;
        cb.onLog(`Supply Depot: ${buyer.name} bought ${sup.name} (-${sup.price} CR).`, 'info');
        cb.onToast(`Purchased ${sup.name}!`);
        cb.onRefreshHud();
        render();
      });
    });
    mount.querySelectorAll<HTMLButtonElement>('[data-sell-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const res = sellCharacterItem(buyer, Number(btn.dataset.sellIdx));
        if (!res) return;
        cb.onLog(`Supply Depot: ${buyer.name} sold ${res.soldName} (+${res.creditsGained} CR).`, 'info');
        cb.onToast(`Sold ${res.soldName} (+${res.creditsGained} CR)`);
        cb.onRefreshHud();
        render();
      });
    });

    // PORT actions (exact OG LAUNCH / REPAIR / FUEL / AMMO / MED SUP)
    mount.querySelector('#port-launch-derelict')?.addEventListener('click', () => cb.onLaunchDerelict());
    mount.querySelector('#port-launch-solar')?.addEventListener('click', () => cb.onLaunchSolarSystem());
    mount.querySelector('#port-full-drydock')?.addEventListener('click', () => cb.onOpenDrydock());
    mount.querySelector('#port-repair')?.addEventListener('click', () => {
      if (shipDmg <= 0) return;
      if (!deductSquadCredits(party, repairCost)) {
        cb.onToast(`Need ${repairCost} CR for full ship repairs.`);
        return;
      }
      repairShipSubsystems(shipState);
      cb.onPlayVoiceLineId?.('ECL1_B17_952F');
      cb.onLog(`Salvation Port: The NEO mechanics repaired all ship systems (-${repairCost} CR).`, 'victory');
      cb.onToast('THE NEO MECHANICS REPAIR YOUR SHIP!');
      cb.onRefreshHud();
      render();
    });
    mount.querySelector('#port-fuel')?.addEventListener('click', () => {
      if (missingFuel <= 0) return;
      if (!deductSquadCredits(party, fuelCost)) {
        cb.onToast(`Need ${fuelCost} CR to refuel.`);
        return;
      }
      shipState.fuel = shipState.maxFuel;
      cb.onPlayVoiceLineId?.('ECL1_B17_950E');
      cb.onLog(`Salvation Port: Ship refueled to ${shipState.maxFuel} units (-${fuelCost} CR).`, 'victory');
      cb.onToast('YOUR SHIP IS REFUELLED!');
      cb.onRefreshHud();
      render();
    });
    mount.querySelector('#port-ammo')?.addEventListener('click', () => {
      if (ammoSummary.totalMissingRounds <= 0) return;
      if (!deductSquadCredits(party, ammoSummary.totalCost)) {
        cb.onToast(`Need ${ammoSummary.totalCost} CR to restock ship ordnance.`);
        return;
      }
      const added = restockShipAmmo(shipState);
      cb.onPlayVoiceLineId?.('ECL1_B17_95AE');
      cb.onLog(`Salvation Port: Restocked ${added} rounds of ship ordnance (-${ammoSummary.totalCost} CR).`, 'victory');
      cb.onToast(`Restocked ${added} ship ordnance rounds!`);
      cb.onRefreshHud();
      render();
    });
    mount.querySelector('#port-medsup')?.addEventListener('click', () => {
      const med = supplies.find((s) => s.id === 'supply_medkit');
      if (!med) return;
      const target = party.find((c) => c.inventory.length < 16) ?? buyer;
      if (!deductSquadCredits(party, med.price)) {
        cb.onToast(`Need ${med.price} CR for a Field Med-Kit.`);
        return;
      }
      const clone = { ...med.item, nameIds: [...med.item.nameIds], special: [...med.item.special] };
      if (!giveItemSafe(target, clone, 16)) {
        divvyCredits(party, med.price);
        cb.onToast('All squad packs are full (16/16)!');
        return;
      }
      cb.onPlayVoiceLineId?.('ECL1_B17_9585');
      cb.onLog(`Salvation Port: Loaded Field Med-Kit into ${target.name}'s pack (-${med.price} CR).`, 'info');
      cb.onToast(`Loaded Field Med-Kit onto ${target.name}!`);
      cb.onRefreshHud();
      render();
    });
  };

  render();
}
