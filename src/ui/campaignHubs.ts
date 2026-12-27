import type { Character, GameDataBundle, ItemTemplate } from '../engine/types';
import { hdAssetUrl } from '../engine/assetUrl';
import { divvyCredits, toggleReadyItem } from '../engine/rulesEngine';
import { buyAmmoClipForWeapon, getLocationShopCatalog } from '../engine/logbookAndWorld';
import {
  type CampaignFlags,
  canCharacterLevelUp,
  deleteCampaignSlot,
  getActiveMissionSummary,
  getShopCatalog,
  healSquadFull,
  isMercuryUnlocked,
  levelUpCharacter,
  listSaveSlots,
  xpNeededForNextLevel,
} from '../engine/campaignState';
import {
  getArmorySupplies,
  getTransitFuelCost,
  type PersistentShipState,
  sellCharacterItem,
} from '../engine/shipSystems';
import { AUXILIARY_MISSIONS } from '../engine/specialEclSystems';
import { openLevelUpSkillDialog } from './campScreen';
import { renderCharacterPortraitSvg } from './portraitCanvas';

export interface HubCallbacks {
  onEnterSector: (eclKey: string) => void;
  onOpenHub: (hub: 'salvation_hub' | 'solar_map' | 'mars_overland' | 'venus_overland') => void;
  onStartSpacePatrol: (enemyShipIndex?: number) => void;
  onOpenDrydock: () => void;
  onOpenRoster?: () => void;
  onOpenSpaceportDistricts?: () => void;
  onStartAuxiliary?: (eclKey: string) => void;
  onTravelToPlanet: (targetPlanet: string, fuelCost: number, onArrive: () => void) => void;
  onOpenGear: () => void;
  onOpenSaveLoad: () => void;
  onRefreshHud: () => void;
  onToast: (msg: string) => void;
  onLog: (msg: string, tone: 'info' | 'hit' | 'miss' | 'hazard' | 'victory') => void;
}

export function renderSalvationStationHub(
  mount: HTMLElement,
  bundle: GameDataBundle,
  party: Character[],
  flags: CampaignFlags,
  cb: HubCallbacks
): void {
  let activeTab: 'briefing' | 'armory' | 'training' = 'briefing';
  let armoryMode: 'gear' | 'supplies' | 'sell' = 'gear';
  let selectedCharIdx = 0;
  let selectedStorefront: 'hq' | number = 'hq';
  const hqCatalog = getShopCatalog(bundle);
  const ogStorefronts: Array<{
    id: number;
    label: string;
    listings: ReturnType<typeof getLocationShopCatalog>;
  }> = [];
  const rawShops = bundle.rules.shops ?? {};
  for (let shopId = 1; shopId <= 16; shopId++) {
    const rawIds = rawShops[String(shopId)];
    if (!Array.isArray(rawIds) || rawIds.length === 0) continue;
    const listings = getLocationShopCatalog(bundle, shopId);
    if (listings.length === 0) continue;
    ogStorefronts.push({
      id: shopId,
      label: `OG SHOP #${shopId} (${listings.length} ITEMS)`,
      listings,
    });
  }
  const supplies = getArmorySupplies();

  const render = () => {
    const mission = getActiveMissionSummary(flags);
    const buyer = party[selectedCharIdx] ?? party[0];
    const activeCatalog =
      selectedStorefront === 'hq'
        ? hqCatalog
        : ogStorefronts.find((sf) => sf.id === selectedStorefront)?.listings ?? hqCatalog;
    const totalCredits = party.reduce((s, c) => s + (c.credits || 0), 0);
    const anyInjured = party.some((c) => c.hpCurrent < c.hpMax || c.status !== 'Okay');
    const levelUpsReady = party.filter((c) => canCharacterLevelUp(c, bundle.rules)).length;

    mount.innerHTML = `
      <div class="absolute inset-0 z-20 flex flex-col bg-slate-950 overflow-y-auto">
        <!-- Station Header Banner -->
        <div class="relative shrink-0 h-36 sm:h-40 border-b border-amber-400/50 overflow-hidden bg-slate-900">
          <img src="${hdAssetUrl('/hd_assets/stills/PIC6_87.png')}" alt="Salvation Station" class="absolute inset-0 w-full h-full object-cover opacity-45" />
          <div class="absolute inset-0 bg-gradient-to-r from-slate-950 via-slate-950/75 to-slate-950/40"></div>
          <div class="relative z-10 h-full flex flex-wrap items-center justify-between gap-3 px-5 py-4">
            <div class="space-y-1">
              <div class="text-[11px] font-mono tracking-[0.25em] text-sky-300 uppercase">ECL1_B17 // SECRET ORBITAL HQ</div>
              <h2 class="text-2xl sm:text-3xl font-black italic tracking-wide text-amber-300 drop-shadow">SALVATION STATION</h2>
              <div class="text-xs font-mono text-emerald-300">${mission.actLabel}: ${mission.title}</div>
            </div>
            <div class="flex flex-wrap items-center gap-2">
              <button id="hub-heal" type="button" class="px-3.5 py-2 rounded-lg font-mono text-xs font-bold border cursor-pointer transition ${
                anyInjured
                  ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950 border-emerald-300 shadow-lg shadow-emerald-500/25'
                  : 'bg-slate-900/90 border-emerald-500/50 text-emerald-300 hover:bg-slate-800'
              }">✚ MED-BAY HEAL</button>
              <button id="hub-drydock" type="button" class="px-3.5 py-2 rounded-lg bg-slate-900/90 hover:bg-slate-800 border border-sky-400/60 text-sky-200 font-mono text-xs font-bold cursor-pointer">
                🔧 SHIP DRYDOCK
              </button>
              <button id="hub-roster" type="button" class="px-3.5 py-2 rounded-lg bg-slate-900/90 hover:bg-slate-800 border border-amber-400/60 text-amber-200 font-mono text-xs font-bold cursor-pointer">
                👥 SQUAD ROSTER
              </button>
              <button id="hub-launch" type="button" class="px-4 py-2 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-mono text-xs font-black tracking-wider uppercase shadow-lg shadow-amber-500/30 cursor-pointer">
                ${flags.act2DerelictCleared ? '🚀 LAUNCH TO SOLAR SYSTEM' : '🚀 LAUNCH TO DERELICT SHIP'}
              </button>
            </div>
          </div>
        </div>

        <!-- Station Sub-Navigation -->
        <div class="shrink-0 flex flex-wrap items-center justify-between gap-2 px-5 py-2.5 bg-slate-900/95 border-b border-slate-800 font-mono text-xs">
          <div class="flex flex-wrap items-center gap-2">
            <button data-hub-tab="briefing" type="button" class="px-3 py-1.5 rounded border cursor-pointer ${
              activeTab === 'briefing'
                ? 'bg-sky-500/25 border-sky-400 text-sky-200 font-bold'
                : 'bg-slate-950 border-slate-700 text-slate-300 hover:border-slate-500'
            }">HQ BRIEFING</button>
            <button data-hub-tab="armory" type="button" class="px-3 py-1.5 rounded border cursor-pointer ${
              activeTab === 'armory'
                ? 'bg-amber-500/25 border-amber-400 text-amber-200 font-bold'
                : 'bg-slate-950 border-slate-700 text-slate-300 hover:border-slate-500'
            }">ARMORY SHOP</button>
            <button data-hub-tab="training" type="button" class="px-3 py-1.5 rounded border cursor-pointer ${
              activeTab === 'training'
                ? 'bg-emerald-500/25 border-emerald-400 text-emerald-200 font-bold'
                : 'bg-slate-950 border-slate-700 text-slate-300 hover:border-slate-500'
            }">TRAINING HALL ${levelUpsReady > 0 ? `(${levelUpsReady} READY!)` : ''}</button>
          </div>
          <div class="text-amber-300 font-bold">SQUAD CREDITS: ${totalCredits} CR</div>
        </div>

        <!-- Tab Body -->
        <div class="flex-1 p-5 space-y-4">
          ${
            activeTab === 'briefing'
              ? `
            <div class="grid grid-cols-1 md:grid-cols-12 gap-4">
              <div class="md:col-span-4 rounded-xl border border-amber-400/40 bg-slate-900/90 overflow-hidden">
                <img src="${hdAssetUrl('/hd_assets/stills/PIC1_66.png')}" alt="Commander Carlton Turabian" class="w-full h-48 object-cover object-top" />
                <div class="p-3 font-mono">
                  <div class="text-xs font-bold text-amber-300">COMMANDER CARLTON TURABIAN</div>
                  <div class="text-[11px] text-slate-400">Salvation Station Command</div>
                </div>
              </div>
              <div class="md:col-span-8 rounded-xl border border-sky-400/35 bg-slate-900/80 p-4 space-y-4 font-mono">
                <div>
                  <div class="text-[11px] tracking-widest text-sky-300 uppercase">ACTIVE ORDERS</div>
                  <h3 class="text-lg font-bold text-amber-200 mt-0.5">${mission.title}</h3>
                  <p class="text-xs text-slate-200 leading-relaxed mt-2">${mission.guidance}</p>
                </div>

                <!-- 6-Act Campaign Progress Matrix -->
                <div class="space-y-1.5">
                  <div class="text-[11px] text-amber-300 font-bold uppercase tracking-wider">CAMPAIGN PROGRESS</div>
                  <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                    ${[
                      ['Act 1: Compound Defense (1-16)', flags.act1CompoundCleared],
                      ['Act 2: Derelict Vessel (2-32)', flags.act2DerelictCleared],
                      ['Act 3: Ceres Asteroid Base (3-48..50)', flags.act3AsteroidCleared],
                      ['Act 4: Mars Gradivus Mons (4-65..66)', flags.act4MarsCleared],
                      ['Act 5: Venus Lowlands Core (5-81..82)', flags.act5VenusCleared],
                      ['Act 6: Mercury Core Finale (6-96..98)', flags.act6FinaleCleared],
                    ]
                      .map(
                        ([lbl, done]) => `
                      <div class="flex items-center justify-between gap-2 px-3 py-1.5 rounded bg-slate-950 border ${
                        done ? 'border-emerald-400/60 text-emerald-300' : 'border-slate-800 text-slate-400'
                      }">
                        <span class="min-w-0">${lbl}</span>
                        <span class="font-bold shrink-0 whitespace-nowrap">${done ? '✓ DONE' : 'OPEN'}</span>
                      </div>`
                      )
                      .join('')}
                  </div>
                </div>

                <!-- Auxiliary Station Operations (ECL1_B18) -->
                <div class="space-y-1.5 pt-2 border-t border-slate-800">
                  <div class="text-[11px] text-sky-300 font-bold uppercase tracking-wider">AUXILIARY STATION OPERATIONS</div>
                  <div class="space-y-2">
                    ${AUXILIARY_MISSIONS.filter((m) => m.hubParent === 'salvation_hub')
                      .map((m) => {
                        const cleared = flags.clearedObjectives.includes(m.eclKey);
                        return `
                        <div class="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-slate-950 border ${
                          cleared ? 'border-emerald-500/50' : 'border-sky-400/50'
                        }">
                          <div class="min-w-0">
                            <div class="text-xs font-bold ${cleared ? 'text-emerald-300' : 'text-amber-200'}">${m.title}</div>
                            <div class="text-[10px] text-slate-400">${m.subtitle}</div>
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
            </div>`
              : activeTab === 'armory'
              ? `
            <div class="space-y-3 font-mono">
              <div class="flex flex-wrap items-center justify-between gap-2 bg-slate-900/90 border border-slate-800 rounded-lg p-3">
                <div class="flex flex-wrap items-center gap-2 text-xs text-slate-300">
                  <span>OPERATIVE:</span>
                  <select id="shop-buyer" class="rounded bg-slate-950 border border-amber-400/60 px-2 py-1 text-amber-200">
                    ${party
                      .map(
                        (c, idx) =>
                          `<option value="${idx}" ${idx === selectedCharIdx ? 'selected' : ''}>${c.name} (${c.credits} CR • ${c.inventory.length}/16)</option>`
                      )
                      .join('')}
                  </select>
                  <div class="flex items-center gap-1 ml-1">
                    <button data-armory-mode="gear" type="button" class="px-2.5 py-1 rounded text-[11px] border cursor-pointer ${
                      armoryMode === 'gear' ? 'bg-amber-400 text-slate-950 border-amber-300 font-bold' : 'bg-slate-950 border-slate-700 text-slate-300'
                    }">WEAPONS &amp; ARMOR</button>
                    <button data-armory-mode="supplies" type="button" class="px-2.5 py-1 rounded text-[11px] border cursor-pointer ${
                      armoryMode === 'supplies' ? 'bg-emerald-400 text-slate-950 border-emerald-300 font-bold' : 'bg-slate-950 border-slate-700 text-slate-300'
                    }">SUPPLIES</button>
                    <button data-armory-mode="sell" type="button" class="px-2.5 py-1 rounded text-[11px] border cursor-pointer ${
                      armoryMode === 'sell' ? 'bg-sky-400 text-slate-950 border-sky-300 font-bold' : 'bg-slate-950 border-slate-700 text-slate-300'
                    }">SELL GEAR</button>
                  </div>
                  <div class="flex items-center gap-1.5 ml-1">
                    <span class="text-[11px] text-sky-300">STOREFRONT:</span>
                    <select id="shop-storefront" aria-label="Storefront / Quartermaster" class="rounded bg-slate-950 border border-sky-400/60 px-2 py-1 text-[11px] text-sky-200">
                      <option value="hq" ${selectedStorefront === 'hq' ? 'selected' : ''}>NEO HQ QUARTERMASTER (FULL CATALOG)</option>
                      ${ogStorefronts
                        .map(
                          (sf) =>
                            `<option value="${sf.id}" ${selectedStorefront === sf.id ? 'selected' : ''}>${sf.label}</option>`
                        )
                        .join('')}
                    </select>
                  </div>
                </div>
                <button id="shop-pool" type="button" class="px-3 py-1 rounded bg-sky-500/20 hover:bg-sky-500/35 border border-sky-400/60 text-sky-200 text-xs cursor-pointer">POOL ALL CREDITS TO ${buyer.name.toUpperCase()}</button>
              </div>
              ${
                armoryMode === 'gear'
                  ? `<div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    ${activeCatalog
                      .map((item, idx) => {
                        const def = bundle.items.itemTypes[item.template.itemType];
                        const autoReady =
                          def !== undefined &&
                          !def.isConsumable &&
                          (def.slot === 0 ||
                            def.slot === 1 ||
                            def.slot === 2 ||
                            def.slot === 3 ||
                            def.slot === 4 ||
                            def.slot === 6 ||
                            def.slot === 7);
                        return `
                      <div class="rounded-lg bg-slate-900/90 border border-slate-800 hover:border-amber-400/50 p-3 flex flex-col justify-between gap-2">
                        <div>
                          <div class="flex items-center justify-between gap-2">
                            <span class="font-bold text-xs text-amber-200">${item.template.name}</span>
                            <span class="text-[11px] font-bold text-emerald-300">${item.price} CR</span>
                          </div>
                          <div class="text-[10px] text-sky-300 mt-0.5">${item.desc}</div>
                        </div>
                        <button data-buy-idx="${idx}" type="button" ${
                          buyer.credits < item.price || buyer.inventory.length >= 16 ? 'disabled' : ''
                        } class="w-full py-1.5 rounded text-[11px] font-bold cursor-pointer ${
                          buyer.credits >= item.price && buyer.inventory.length < 16
                            ? 'bg-amber-400 hover:bg-amber-300 text-slate-950'
                            : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                        }">${buyer.inventory.length >= 16 ? 'PACK FULL (16/16)' : buyer.credits >= item.price ? (autoReady ? 'BUY & READY' : 'BUY ITEM') : 'INSUFFICIENT CREDITS'}</button>
                      </div>`;
                      })
                      .join('')}
                  </div>`
                  : armoryMode === 'supplies'
                  ? `<div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    ${supplies
                      .map(
                        (sup, idx) => `
                      <div class="rounded-lg bg-slate-900/90 border border-slate-800 hover:border-emerald-400/50 p-3 flex flex-col justify-between gap-2">
                        <div>
                          <div class="flex items-center justify-between gap-2">
                            <span class="font-bold text-xs text-emerald-200">${sup.name}</span>
                            <span class="text-[11px] font-bold text-amber-300">${sup.price} CR</span>
                          </div>
                          <div class="text-[10px] text-slate-300 mt-0.5">${sup.desc}</div>
                        </div>
                        <button data-buy-sup="${idx}" type="button" ${
                          buyer.credits < sup.price || buyer.inventory.length >= 16 ? 'disabled' : ''
                        } class="w-full py-1.5 rounded text-[11px] font-bold cursor-pointer ${
                          buyer.credits >= sup.price && buyer.inventory.length < 16
                            ? 'bg-emerald-400 hover:bg-emerald-300 text-slate-950'
                            : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                        }">${buyer.inventory.length >= 16 ? 'PACK FULL' : buyer.credits >= sup.price ? 'BUY SUPPLY' : 'INSUFFICIENT CREDITS'}</button>
                      </div>`
                      )
                      .join('')}
                  </div>`
                  : `<div class="space-y-1.5">
                    ${
                      buyer.inventory.length === 0
                        ? `<div class="rounded-lg bg-slate-900 border border-slate-800 p-4 text-center text-xs text-slate-400">${buyer.name} has no items to sell.</div>`
                        : buyer.inventory
                            .map((it, idx) => {
                              const sellPx = Math.max(15, Math.floor((it.value || 40) * 0.5)) * (!it.ammoClip && (it.quantity || 1) > 1 ? Math.floor(it.quantity) : 1);
                              return `
                              <div class="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-slate-900 border ${
                                it.readied ? 'border-emerald-400/50' : 'border-slate-800'
                              } text-xs">
                                <div>
                                  <span class="font-bold text-amber-200">${it.name}</span>
                                  ${it.readied ? '<span class="ml-1.5 text-[10px] text-emerald-300">[EQUIPPED]</span>' : ''}
                                  ${it.quantity > 1 ? `<span class="ml-1.5 text-[10px] text-slate-400">×${it.quantity}</span>` : ''}
                                </div>
                                <button data-sell-idx="${idx}" type="button" class="px-3 py-1 rounded bg-sky-500/25 hover:bg-sky-400 hover:text-slate-950 border border-sky-400/60 text-sky-200 text-[11px] font-bold cursor-pointer">
                                  SELL (+${sellPx} CR)
                                </button>
                              </div>`;
                            })
                            .join('')
                    }
                  </div>`
              }
            </div>`
              : `
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 font-mono">
              ${party
                .map((ch, idx) => {
                  const need = xpNeededForNextLevel(ch.level, bundle.rules, ch.careerId);
                  const ready = canCharacterLevelUp(ch, bundle.rules);
                  const maxLv = ch.level >= 8 || !Number.isFinite(need);
                  return `
                  <div class="rounded-xl bg-slate-900/90 border ${
                    ready ? 'border-fuchsia-400 ring-1 ring-fuchsia-400/50' : 'border-slate-800'
                  } p-3 flex items-center gap-3">
                    <div class="w-12 h-12 rounded-lg overflow-hidden border border-amber-400/50 shrink-0">
                      ${renderCharacterPortraitSvg(ch)}
                    </div>
                    <div class="flex-1 min-w-0 text-xs">
                      <div class="font-bold text-amber-200">${ch.name} <span class="text-sky-300">Lv ${ch.level}</span></div>
                      <div class="text-[11px] text-slate-300">HP ${ch.hpCurrent}/${ch.hpMax} • XP ${ch.xp}/${maxLv ? 'MAX' : need}</div>
                    </div>
                    <button data-train-idx="${idx}" type="button" ${ready ? '' : 'disabled'} class="px-3 py-1.5 rounded text-[11px] font-bold cursor-pointer ${
                    ready
                      ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                      : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                  }">${maxLv ? 'MAX LV8' : ready ? 'LEVEL UP!' : 'NEED XP'}</button>
                  </div>`;
                })
                .join('')}
            </div>`
          }
        </div>
      </div>
    `;

    mount.querySelectorAll<HTMLButtonElement>('[data-hub-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeTab = btn.dataset.hubTab as typeof activeTab;
        render();
      });
    });

    mount.querySelector('#hub-heal')?.addEventListener('click', () => {
      healSquadFull(party);
      cb.onLog('Salvation Med-Bay: All squad members healed to full HP & ammo resupplied!', 'victory');
      cb.onToast('MED-BAY: Full squad restored to 100% HP & ammo resupplied!');
      cb.onRefreshHud();
      render();
    });

    mount.querySelector('#hub-drydock')?.addEventListener('click', () => cb.onOpenDrydock());
    mount.querySelector('#hub-roster')?.addEventListener('click', () => cb.onOpenRoster?.());
    mount.querySelectorAll<HTMLButtonElement>('[data-aux-ecl]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.auxEcl;
        if (key) cb.onStartAuxiliary?.(key);
      });
    });

    mount.querySelector('#hub-launch')?.addEventListener('click', () => {
      if (!flags.act2DerelictCleared) {
        flags.currentShipPlanet = 'derelict';
        cb.onEnterSector('ECL2_B32');
      } else {
        cb.onOpenHub('solar_map');
      }
    });

    mount.querySelectorAll<HTMLButtonElement>('[data-armory-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        armoryMode = btn.dataset.armoryMode as typeof armoryMode;
        render();
      });
    });

    mount.querySelector('#shop-buyer')?.addEventListener('change', (e) => {
      selectedCharIdx = Number((e.target as HTMLSelectElement).value);
      render();
    });

    mount.querySelector('#shop-storefront')?.addEventListener('change', (e) => {
      const rawVal = (e.target as HTMLSelectElement).value;
      selectedStorefront = rawVal === 'hq' ? 'hq' : Number(rawVal);
      armoryMode = 'gear';
      render();
    });

    mount.querySelector('#shop-pool')?.addEventListener('click', () => {
      const total = party.reduce((s, c) => s + (c.credits || 0), 0);
      for (const c of party) c.credits = 0;
      buyer.credits = total;
      cb.onToast(`Pooled ${total} CR to ${buyer.name}.`);
      cb.onRefreshHud();
      render();
    });

    mount.querySelectorAll<HTMLButtonElement>('[data-buy-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const listing = activeCatalog[Number(btn.dataset.buyIdx)];
        if (!listing || buyer.credits < listing.price || buyer.inventory.length >= 16) return;
        buyer.credits -= listing.price;
        const def = bundle.items.itemTypes[listing.template.itemType];
        const slot = def?.slot;
        const shouldAutoReady =
          def !== undefined &&
          !def.isConsumable &&
          (slot === 0 ||
            slot === 1 ||
            slot === 2 ||
            slot === 3 ||
            slot === 4 ||
            slot === 6 ||
            slot === 7);
        if (shouldAutoReady) {
          for (const it of buyer.inventory) {
            if (bundle.items.itemTypes[it.itemType]?.slot === slot) it.readied = false;
          }
        }
        buyer.inventory.push({
          ...listing.template,
          nameIds: [...listing.template.nameIds],
          special: [...listing.template.special],
          quantity: listing.template.ammoClip ? Math.max(60, listing.template.quantity || 60) : listing.template.quantity,
          readied: shouldAutoReady,
        });
        cb.onLog(
          `${buyer.name} purchased${shouldAutoReady ? ' and readied' : ''} ${listing.template.name} (${listing.price} CR).`,
          'victory'
        );
        cb.onToast(
          shouldAutoReady
            ? `Equipped ${listing.template.name} on ${buyer.name}!`
            : `Purchased ${listing.template.name} for ${buyer.name}!`
        );
        cb.onRefreshHud();
        render();
      });
    });

    mount.querySelectorAll<HTMLButtonElement>('[data-buy-sup]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sup = supplies[Number(btn.dataset.buySup)];
        if (!sup || buyer.credits < sup.price || buyer.inventory.length >= 16) return;
        buyer.credits -= sup.price;
        if (sup.id === 'supply_universal_ammo') {
          let totalPurchased = 0;
          let totalCost = 0;
          // Use authentic shop.cpp clip/fill rules on every clip-fed weapon carried by buyer
          buyer.credits += sup.price; // refund flat price so buyAmmoClipForWeapon charges exact clip cost
          for (let wi = 0; wi < buyer.inventory.length; wi++) {
            const clipRes = buyAmmoClipForWeapon(buyer, wi, bundle.items, false);
            if (clipRes && clipRes.purchased > 0) {
              totalPurchased += clipRes.purchased;
              totalCost += clipRes.cost;
            }
          }
          if (totalPurchased === 0) {
            buyer.credits = Math.max(0, buyer.credits - sup.price);
            for (const it of buyer.inventory) {
              if (it.ammoClip) it.quantity = Math.max(100, it.quantity + 60);
            }
            cb.onLog(`${buyer.name} replenished weapon ammunition (${sup.price} CR).`, 'victory');
            cb.onToast(`Ammo packs loaded for ${buyer.name}!`);
          } else {
            cb.onLog(`${buyer.name} loaded +${totalPurchased} rounds of weapon clips (${totalCost} CR).`, 'victory');
            cb.onToast(`Loaded +${totalPurchased} rounds (${totalCost} CR) for ${buyer.name}!`);
          }
        } else {
          buyer.inventory.push({ ...sup.item, readied: false });
          cb.onLog(`${buyer.name} purchased ${sup.name} (${sup.price} CR).`, 'victory');
          cb.onToast(`Added ${sup.name} to ${buyer.name}'s pack!`);
        }
        cb.onRefreshHud();
        render();
      });
    });

    mount.querySelectorAll<HTMLButtonElement>('[data-sell-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.sellIdx);
        const res = sellCharacterItem(buyer, idx);
        if (!res) return;
        cb.onLog(`${buyer.name} sold ${res.soldName} for +${res.creditsGained} CR.`, 'info');
        cb.onToast(`Sold ${res.soldName} (+${res.creditsGained} CR)!`);
        cb.onRefreshHud();
        render();
      });
    });

    mount.querySelectorAll<HTMLButtonElement>('[data-train-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const ch = party[Number(btn.dataset.trainIdx)];
        if (!ch || !canCharacterLevelUp(ch, bundle.rules)) return;
        const res = levelUpCharacter(bundle, ch);
        cb.onLog(`${ch.name} promoted to Level ${res.newLevel}! (+${res.hpGain} Max HP)`, 'victory');
        openLevelUpSkillDialog(bundle, ch, res.hpGain, () => {
          cb.onToast(`${ch.name} reached Level ${res.newLevel} (+${res.hpGain} HP & +60 Skill Pts)!`);
          cb.onRefreshHud();
          render();
        });
      });
    });
  };

  render();
}

export function renderSolarSystemHub(
  mount: HTMLElement,
  flags: CampaignFlags,
  shipState: PersistentShipState,
  cb: HubCallbacks
): void {
  const mercuryOpen = isMercuryUnlocked(flags);
  const mission = getActiveMissionSummary(flags);
  const curPlanet = flags.currentShipPlanet;
  const hullPct = Math.max(0, Math.round(((shipState.maxHull - shipState.hullDamage) / Math.max(1, shipState.maxHull)) * 100));

  const destinations: Array<{
    id: string;
    name: string;
    subtitle: string;
    still: string;
    video: string;
    badge: string;
    fuelCost: number;
    status: 'cleared' | 'active' | 'locked' | 'open';
    onGo: () => void;
  }> = [
    {
      id: 'earth',
      name: 'EARTH ORBIT — SALVATION STATION',
      subtitle: 'NEO HQ • Med-Bay • Armory Shop • Drydock • Training Hall',
      still: '/hd_assets/stills/PIC8_72.png',
      video: '/hd_assets/cutscenes/CS_ECL1_B16_EARTH_LOOP.mp4',
      badge: 'HQ HUB',
      fuelCost: getTransitFuelCost(curPlanet, 'earth'),
      status: 'open',
      onGo: () => {
        cb.onTravelToPlanet('earth', getTransitFuelCost(curPlanet, 'earth'), () => {
          flags.currentShipPlanet = 'earth';
          cb.onOpenHub('salvation_hub');
        });
      },
    },
    {
      id: 'asteroid',
      name: 'ASTEROID BELT — CERES BASE',
      subtitle: 'Act 3 • Sectors 3-48 → 3-49 → 3-50 (Buck Rogers Contact)',
      still: '/hd_assets/stills/PIC8_74.png',
      video: '/hd_assets/cutscenes/CS_ORBIT_ASTEROID_BELT.mp4',
      badge: flags.act3AsteroidCleared ? '✓ INTEL SECURED' : 'INTEL 1/3',
      fuelCost: getTransitFuelCost(curPlanet, 'asteroid'),
      status: flags.act3AsteroidCleared ? 'cleared' : 'active',
      onGo: () => {
        cb.onTravelToPlanet('asteroid', getTransitFuelCost(curPlanet, 'asteroid'), () => {
          flags.currentShipPlanet = 'asteroid';
          cb.onEnterSector('ECL3_B48');
        });
      },
    },
    {
      id: 'mars',
      name: 'MARS — SURFACE OVERLAND',
      subtitle: 'Act 4 • Overland Map → Desert Outpost & Gradivus Mons Base',
      still: '/hd_assets/stills/PIC2_73.png',
      video: '/hd_assets/cutscenes/CS_ORBIT_PLANET_MARS.mp4',
      badge: flags.act4MarsCleared ? '✓ INTEL SECURED' : 'INTEL 2/3',
      fuelCost: getTransitFuelCost(curPlanet, 'mars'),
      status: flags.act4MarsCleared ? 'cleared' : 'active',
      onGo: () => {
        cb.onTravelToPlanet('mars', getTransitFuelCost(curPlanet, 'mars'), () => {
          flags.currentShipPlanet = 'mars';
          cb.onOpenHub('mars_overland');
        });
      },
    },
    {
      id: 'venus',
      name: 'VENUS — LOWLANDS OVERLAND',
      subtitle: 'Act 5 • Overland Map → Jungle Facility & Manufacturing Core',
      still: '/hd_assets/stills/PIC2_71.png',
      video: '/hd_assets/cutscenes/CS_ORBIT_PLANET_VENUS.mp4',
      badge: flags.act5VenusCleared ? '✓ INTEL SECURED' : 'INTEL 3/3',
      fuelCost: getTransitFuelCost(curPlanet, 'venus'),
      status: flags.act5VenusCleared ? 'cleared' : 'active',
      onGo: () => {
        cb.onTravelToPlanet('venus', getTransitFuelCost(curPlanet, 'venus'), () => {
          flags.currentShipPlanet = 'venus';
          cb.onOpenHub('venus_overland');
        });
      },
    },
    {
      id: 'spaceport',
      name: 'ORBITAL SPACEPORT (SECTOR 6-99)',
      subtitle: 'Tactical Rendezvous • Colonel Wilma Deering Contact',
      still: '/hd_assets/stills/PIC6_87.png',
      video: '/hd_assets/cutscenes/CS_ECL6_B99_STATION_DOCKING_SET.mp4',
      badge: flags.act6SpaceportVisited ? '✓ VISITED' : 'RENDEZVOUS',
      fuelCost: getTransitFuelCost(curPlanet, 'spaceport'),
      status: flags.act6SpaceportVisited ? 'cleared' : 'open',
      onGo: () => {
        cb.onTravelToPlanet('spaceport', getTransitFuelCost(curPlanet, 'spaceport'), () => {
          flags.currentShipPlanet = 'spaceport';
          cb.onEnterSector('ECL6_B99');
        });
      },
    },
    {
      id: 'patrol',
      name: 'HOSTILE PATROL INTERCEPT',
      subtitle: 'Mode 4 Ship-to-Ship Space Combat & Zero-G Boarding Action',
      still: '/hd_assets/stills/BIGPIC3_116.png',
      video: '/hd_assets/cutscenes/CS_SPACE_INTERCEPT_CLASS_0_4.mp4',
      badge: 'SPACE COMBAT',
      fuelCost: 0,
      status: 'open',
      onGo: () => cb.onStartSpacePatrol(),
    },
    {
      id: 'mercury',
      name: 'MERCURY — MARIPOSA CITADEL',
      subtitle: mercuryOpen
        ? 'Act 6 FINALE • Sectors 6-96 → 6-97 → 6-98 Zero-G Core'
        : 'Locked — Recover Ceres, Mars, and Venus intelligence first',
      still: '/hd_assets/stills/PIC2_70.png',
      video: '/hd_assets/cutscenes/CS_ORBIT_PLANET_MERCURY.mp4',
      badge: flags.act6FinaleCleared
        ? '✓ CLEARED'
        : mercuryOpen
        ? '★ FINAL ASSAULT'
        : `LOCKED (${mission.intelCount}/3)`,
      fuelCost: getTransitFuelCost(curPlanet, 'mercury'),
      status: flags.act6FinaleCleared ? 'cleared' : mercuryOpen ? 'active' : 'locked',
      onGo: () => {
        if (!mercuryOpen) {
          cb.onToast('Recover all 3 intelligence packages (Asteroid Belt, Mars, Venus) to locate Mercury target!');
          return;
        }
        cb.onTravelToPlanet('mercury', getTransitFuelCost(curPlanet, 'mercury'), () => {
          flags.currentShipPlanet = 'mercury';
          cb.onEnterSector('ECL6_B96');
        });
      },
    },
  ];

  mount.innerHTML = `
    <div class="absolute inset-0 z-20 flex flex-col bg-slate-950 overflow-y-auto p-5 space-y-4">
      <div class="flex flex-wrap items-center justify-between gap-3 border-b border-sky-400/40 pb-3">
        <div>
          <div class="text-[11px] font-mono tracking-[0.25em] text-sky-300 uppercase">ECL2_B34 // INTERPLANETARY HELM</div>
          <h2 class="text-2xl font-black italic text-amber-300">SOLAR SYSTEM NAVIGATION</h2>
          <div class="text-xs font-mono text-emerald-300 mt-0.5">${mission.actLabel}: ${mission.title}</div>
        </div>
        <div class="flex flex-wrap items-center gap-2 font-mono text-xs">
          <div class="px-3 py-1.5 rounded bg-slate-900 border border-slate-700 text-[11px] flex items-center gap-2.5">
            <span class="text-amber-300 font-bold">${shipState.shipName.toUpperCase()}</span>
            <span class="${shipState.fuel < 20 ? 'text-rose-400 font-bold' : 'text-sky-300'}">FUEL ${shipState.fuel}/${shipState.maxFuel}</span>
            <span class="${hullPct < 60 ? 'text-rose-400 font-bold' : 'text-emerald-300'}">HULL ${hullPct}%</span>
          </div>
          <button id="sol-drydock" type="button" class="px-3 py-1.5 rounded bg-sky-500/20 hover:bg-sky-500/35 border border-sky-400/70 text-sky-200 font-bold cursor-pointer">
            🔧 SHIP DRYDOCK
          </button>
          <button id="sol-spaceport-mall" type="button" class="px-3 py-1.5 rounded bg-amber-500/20 hover:bg-amber-500/35 border border-amber-400/70 text-amber-200 font-bold cursor-pointer">
            🏬 SPACEPORT MALL
          </button>
        </div>
      </div>

      <div class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3.5">
        ${destinations
          .map(
            (d) => `
          <button data-dest="${d.id}" type="button" class="group text-left rounded-xl overflow-hidden border transition flex flex-col cursor-pointer ${
              d.status === 'locked'
                ? 'border-slate-800 bg-slate-900/50 opacity-60'
                : d.status === 'active'
                ? 'border-amber-400/80 bg-slate-900/95 hover:border-amber-300 shadow-lg shadow-amber-500/15'
                : d.status === 'cleared'
                ? 'border-emerald-500/50 bg-slate-900/80 hover:border-emerald-400'
                : 'border-sky-500/40 bg-slate-900/85 hover:border-sky-400'
            }">
            <div class="relative h-28 w-full overflow-hidden bg-slate-950">
              <video src="${hdAssetUrl(d.video)}" poster="${hdAssetUrl(d.still)}" autoplay loop muted playsinline class="w-full h-full object-cover pointer-events-none group-hover:scale-105 transition-transform duration-300"></video>
              <div class="absolute inset-0 bg-gradient-to-t from-slate-950 via-transparent to-transparent"></div>
              ${
                d.fuelCost > 0
                  ? `<span class="absolute top-2 left-2 px-1.5 py-0.5 rounded bg-slate-950/85 border border-sky-400/50 font-mono text-[9px] text-sky-200">-${d.fuelCost} FUEL</span>`
                  : ''
              }
              <span class="absolute top-2 right-2 px-2 py-0.5 rounded font-mono text-[10px] font-bold ${
                d.status === 'cleared'
                  ? 'bg-emerald-500/90 text-slate-950'
                  : d.status === 'active'
                  ? 'bg-amber-400 text-slate-950'
                  : d.status === 'locked'
                  ? 'bg-slate-800 text-slate-400'
                  : 'bg-sky-500/85 text-slate-950'
              }">${d.badge}</span>
            </div>
            <div class="p-3 font-mono space-y-1">
              <div class="text-xs font-bold text-amber-200">${d.name}</div>
              <div class="text-[11px] text-slate-300 leading-snug">${d.subtitle}</div>
            </div>
          </button>`
          )
          .join('')}
      </div>

      <!-- Warship Intercept Scanner: Hunt & Board by Hull Class -->
      <div class="rounded-xl border border-rose-500/40 bg-slate-900/85 p-3.5 space-y-2.5 font-mono">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div class="text-[11px] font-bold text-rose-300 uppercase tracking-wider">📡 HOSTILE WARSHIP INTERCEPT &amp; BOARDING SCANNER</div>
            <div class="text-[10px] text-slate-400">Select a hostile hull class to intercept in Mode 4 space combat. Close to Ramming Range (0) &amp; click BOARD to storm its interior deck!</div>
          </div>
          <span class="text-[10px] text-amber-300 uppercase">3 DISTINCT BOARDING DECKS</span>
        </div>
        <div class="grid grid-cols-1 md:grid-cols-3 gap-2.5">
          <button data-patrol-ship="0" type="button" class="text-left px-3 py-2.5 rounded-lg bg-slate-950 hover:bg-slate-900 border border-sky-400/50 hover:border-sky-300 transition cursor-pointer space-y-1">
            <div class="flex items-center justify-between gap-2">
              <span class="text-xs font-bold text-sky-200">SCOUT CRUISER "HUBBLE"</span>
              <span class="px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-300 text-[9px] font-bold">DECK 2-35</span>
            </div>
            <div class="text-[10px] text-slate-400">Hull 200 • Speed 3 • 20 Crew • +600 CR Boarding Prize</div>
          </button>
          <button data-patrol-ship="1" type="button" class="text-left px-3 py-2.5 rounded-lg bg-slate-950 hover:bg-slate-900 border border-amber-400/50 hover:border-amber-300 transition cursor-pointer space-y-1">
            <div class="flex items-center justify-between gap-2">
              <span class="text-xs font-bold text-amber-200">MEDIUM CRUISER "ADDER"</span>
              <span class="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[9px] font-bold">DECK 3-52</span>
            </div>
            <div class="text-[10px] text-slate-400">Hull 600 • Heavy Accel Gun • 50 Crew • +1,100 CR Prize</div>
          </button>
          <button data-patrol-ship="2" type="button" class="text-left px-3 py-2.5 rounded-lg bg-slate-950 hover:bg-slate-900 border border-rose-500/70 hover:border-rose-400 shadow-md shadow-rose-500/10 transition cursor-pointer space-y-1">
            <div class="flex items-center justify-between gap-2">
              <span class="text-xs font-bold text-rose-300">★ RAM HEAVY CRUISER "MOHAVE"</span>
              <span class="px-1.5 py-0.5 rounded bg-rose-500/25 text-rose-200 text-[9px] font-bold">DECK 4-67</span>
            </div>
            <div class="text-[10px] text-slate-300">Hull 2,000 • AC 4 • 135 Crew • +2,500 CR Capital Prize!</div>
          </button>
        </div>
      </div>

      <!-- Orbital Auxiliary Sectors (ECL2_B33 & ECL6_B95) -->
      <div class="rounded-xl border border-slate-800 bg-slate-900/80 p-3.5 space-y-2 font-mono">
        <div class="text-[11px] font-bold text-sky-300 uppercase tracking-wider">AUXILIARY ORBITAL SECTORS (OPTIONAL BONUS OPS)</div>
        <div class="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          ${AUXILIARY_MISSIONS.filter((m) => m.hubParent === 'solar_map')
            .map((m) => {
              const cleared = flags.clearedObjectives.includes(m.eclKey);
              return `
              <div class="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-slate-950 border ${
                cleared ? 'border-emerald-500/50' : 'border-amber-400/40'
              }">
                <div class="min-w-0 flex-1">
                  <div class="text-xs font-bold ${cleared ? 'text-emerald-300' : 'text-amber-200'}">${m.title}</div>
                  <div class="text-[10px] text-slate-400 leading-snug">${m.subtitle}</div>
                </div>
                <button data-sol-aux="${m.eclKey}" type="button" class="px-3 py-1.5 rounded text-[11px] font-bold shrink-0 cursor-pointer ${
                cleared
                  ? 'bg-slate-800 hover:bg-slate-700 border border-emerald-500/50 text-emerald-300'
                  : 'bg-amber-400 hover:bg-amber-300 text-slate-950'
              }">${cleared ? '✓ REPLAY' : 'DEPLOY'}</button>
              </div>`;
            })
            .join('')}
        </div>
      </div>
    </div>
  `;

  mount.querySelector('#sol-drydock')?.addEventListener('click', () => cb.onOpenDrydock());
  mount.querySelector('#sol-spaceport-mall')?.addEventListener('click', () => cb.onOpenSpaceportDistricts?.());
  mount.querySelectorAll<HTMLButtonElement>('[data-patrol-ship]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.patrolShip);
      cb.onStartSpacePatrol(Number.isFinite(idx) ? idx : undefined);
    });
  });
  mount.querySelectorAll<HTMLButtonElement>('[data-sol-aux]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.dataset.solAux;
      if (key) cb.onStartAuxiliary?.(key);
    });
  });
  mount.querySelectorAll<HTMLButtonElement>('[data-dest]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const dest = destinations.find((d) => d.id === btn.dataset.dest);
      dest?.onGo();
    });
  });
}

export function renderPlanetaryOverlandHub(
  mount: HTMLElement,
  planet: 'mars' | 'venus',
  flags: CampaignFlags,
  cb: HubCallbacks
): void {
  const isMars = planet === 'mars';
  const mapImg = hdAssetUrl(
    isMars ? '/hd_assets/stills/BIGPIC4_113.png' : '/hd_assets/stills/BIGPIC5_114.png'
  );
  const title = isMars ? 'MARS SURFACE OVERLAND (ECL4_B64)' : 'VENUS LOWLANDS OVERLAND (ECL5_B80)';
  const subtitle = isMars
    ? 'Select a Martian sector to deploy your squad by lander.'
    : 'Select a Venusian jungle sector to deploy your squad.';

  const sites = isMars
    ? [
        {
          id: 'ECL4_B65',
          label: 'DESERT RUNNER OUTPOST (SECTOR 4-65)',
          desc: 'Allied Desert Runner settlement • Tuskon & Atha contact',
          x: '24%',
          y: '46%',
        },
        {
          id: 'ECL4_B66',
          label: 'GRADIVUS MONS BASE (SECTOR 4-66)',
          desc: 'Primary Act 4 Objective • Hostile Martian Command Facility',
          x: '68%',
          y: '34%',
        },
        {
          id: 'ECL4_B67',
          label: 'JUNO RESCUE ASTEROID (SECTOR 4-67)',
          desc: 'Optional Orbital Detention Block Raid',
          x: '56%',
          y: '72%',
        },
      ]
    : [
        {
          id: 'ECL5_B81',
          label: 'LOWLANDS FACILITY ENTRY (SECTOR 5-81)',
          desc: 'Act 5 Entry • Venusian Jungle Perimeter & Leander Contact',
          x: '32%',
          y: '54%',
        },
        {
          id: 'ECL5_B82',
          label: 'MANUFACTURING CORE (SECTOR 5-82)',
          desc: 'Primary Act 5 Objective • Deep Assembly Control Complex',
          x: '68%',
          y: '40%',
        },
      ];

  mount.innerHTML = `
    <div class="absolute inset-0 z-20 flex flex-col bg-slate-950 overflow-y-auto p-4 space-y-3 font-mono">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div class="text-[11px] text-sky-300 tracking-widest uppercase">PLANETARY SURFACE RECONNAISSANCE</div>
          <h2 class="text-xl font-black italic text-amber-300">${title}</h2>
          <div class="text-xs text-slate-300">${subtitle}</div>
        </div>
        <button id="ov-orbit" type="button" class="px-3.5 py-2 rounded-lg bg-sky-500/25 hover:bg-sky-500/40 border border-sky-400 text-sky-200 text-xs font-bold cursor-pointer">↑ LIFT OFF TO SOLAR MAP</button>
      </div>

      <div class="relative flex-1 min-h-[280px] rounded-xl overflow-hidden border-2 border-amber-400/50 bg-slate-900">
        <img src="${mapImg}" alt="${title}" class="w-full h-full object-cover" />
        <div class="absolute inset-0 bg-slate-950/20"></div>
        ${sites
          .map(
            (s) => `
          <button data-site="${s.id}" type="button" style="left:${s.x}; top:${s.y};" class="absolute -translate-x-1/2 -translate-y-1/2 px-3 py-2 rounded-lg bg-slate-950/90 hover:bg-amber-400 hover:text-slate-950 border-2 border-amber-400 text-amber-200 shadow-xl transition cursor-pointer max-w-[240px] text-left">
            <div class="text-[11px] font-black">📍 ${s.label}</div>
            <div class="text-[10px] opacity-85">${s.desc}</div>
          </button>`
          )
          .join('')}
      </div>

      <div class="text-[11px] text-slate-400 flex items-center justify-between">
        <span>${isMars ? (flags.act4MarsCleared ? '✓ Mars Intelligence Secured' : 'Objective: Clear Gradivus Mons Base (Sector 4-66)') : (flags.act5VenusCleared ? '✓ Venus Intelligence Secured' : 'Objective: Clear Venus Manufacturing Core (Sector 5-82)')}</span>
        <span>Click any tactical landmark pin to deploy</span>
      </div>
    </div>
  `;

  mount.querySelector('#ov-orbit')?.addEventListener('click', () => cb.onOpenHub('solar_map'));
  mount.querySelectorAll<HTMLButtonElement>('[data-site]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const eclKey = btn.dataset.site;
      if (eclKey) cb.onEnterSector(eclKey);
    });
  });
}

export function openSquadGearDialog(
  bundle: GameDataBundle,
  party: Character[],
  onChanged: () => void
): void {
  document.querySelector('#squad-gear-dialog')?.remove();
  const dlg = document.createElement('dialog');
  dlg.id = 'squad-gear-dialog';
  dlg.className = 'ova-dialog';

  let selIdx = 0;

  const render = () => {
    const ch = party[selIdx] ?? party[0];
    dlg.innerHTML = `
      <div class="bg-slate-950 border-2 border-amber-400/80 rounded-xl p-5 w-[min(94vw,760px)] max-h-[86vh] overflow-y-auto text-slate-100 font-mono space-y-4">
        <div class="flex items-center justify-between border-b border-slate-800 pb-3">
          <div>
            <div class="text-[10px] tracking-[0.25em] text-sky-300 uppercase">SQUAD TACTICAL DOSSIER</div>
            <h2 class="text-lg font-black text-amber-300">EQUIPMENT &amp; INVENTORY</h2>
          </div>
          <button id="gear-close" type="button" class="px-3 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-600 text-xs cursor-pointer">CLOSE [ESC]</button>
        </div>

        <div class="flex flex-wrap gap-1.5">
          ${party
            .map(
              (c, idx) => `
            <button data-char-tab="${idx}" type="button" class="px-2.5 py-1.5 rounded text-xs border cursor-pointer ${
                idx === selIdx
                  ? 'bg-amber-400 text-slate-950 border-amber-300 font-bold'
                  : 'bg-slate-900 border-slate-700 text-slate-300 hover:border-slate-500'
              }">${c.name} (Lv${c.level})</button>`
            )
            .join('')}
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-12 gap-4">
          <div class="sm:col-span-4 rounded-lg bg-slate-900 border border-slate-800 p-3 space-y-2">
            <div class="w-24 h-24 mx-auto rounded-lg overflow-hidden border border-amber-400/50">
              ${renderCharacterPortraitSvg(ch)}
            </div>
            <div class="text-center">
              <div class="font-bold text-amber-200">${ch.name}</div>
              <div class="text-[11px] text-sky-300">Level ${ch.level} • ${ch.status}</div>
            </div>
            <div class="text-[11px] space-y-1 border-t border-slate-800 pt-2">
              <div class="flex justify-between"><span class="text-slate-400">HP:</span><span class="text-emerald-300 font-bold">${ch.hpCurrent}/${ch.hpMax}</span></div>
              <div class="flex justify-between"><span class="text-slate-400">XP:</span><span class="text-sky-300">${ch.xp} / ${ch.level >= 8 ? 'MAX' : xpNeededForNextLevel(ch.level, bundle.rules, ch.careerId)}</span></div>
              <div class="flex justify-between"><span class="text-slate-400">Credits:</span><span class="text-amber-300">${ch.credits} CR</span></div>
            </div>
          </div>

          <div class="sm:col-span-8 space-y-2">
            <div class="text-xs font-bold text-sky-300 uppercase">INVENTORY (CLICK TO READY / EQUIP)</div>
            <div class="space-y-1.5 max-h-64 overflow-y-auto pr-1">
              ${ch.inventory
                .map((it, idx) => {
                  const def = bundle.items.itemTypes[it.itemType];
                  const slotLbl = def?.slot === 0 ? 'WEAPON' : def?.slot === 1 ? 'ARMOR' : 'GEAR';
                  const meta =
                    def?.slot === 0
                      ? `${slotLbl}${def.range ? ` • RNG ${def.range}` : ''}${it.ammoClip ? ` • ${it.quantity} rds` : ''}`
                      : def?.slot === 1
                      ? `${slotLbl}${def.armorBonus ? ` • +${def.armorBonus} AC` : ''}`
                      : slotLbl;
                  return `
                  <div class="flex items-center justify-between gap-2 px-3 py-2 rounded bg-slate-900 border ${
                    it.readied ? 'border-emerald-400/70' : 'border-slate-800'
                  } text-xs">
                    <div>
                      <span class="font-bold ${it.readied ? 'text-emerald-300' : 'text-slate-200'}">${it.name}</span>
                      <span class="ml-2 text-[10px] text-slate-400">[${meta}]</span>
                    </div>
                    <button data-equip-idx="${idx}" type="button" class="px-2.5 py-1 rounded text-[10px] font-bold cursor-pointer ${
                    it.readied
                      ? 'bg-emerald-500/20 border border-emerald-400 text-emerald-200'
                      : 'bg-slate-800 hover:bg-amber-400 hover:text-slate-950 border border-slate-600 text-slate-200'
                  }">${it.readied ? 'EQUIPPED' : 'EQUIP'}</button>
                  </div>`;
                })
                .join('')}
            </div>
          </div>
        </div>
      </div>
    `;

    dlg.querySelector('#gear-close')?.addEventListener('click', () => {
      dlg.close();
      dlg.remove();
    });
    dlg.querySelectorAll<HTMLButtonElement>('[data-char-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        selIdx = Number(btn.dataset.charTab);
        render();
      });
    });
    dlg.querySelectorAll<HTMLButtonElement>('[data-equip-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.equipIdx);
        toggleReadyItem(bundle.items, ch, idx);
        onChanged();
        render();
      });
    });
  };

  document.body.appendChild(dlg);
  render();
  dlg.showModal();
}

export function openPostCombatLootDialog(
  bundle: GameDataBundle,
  party: Character[],
  initialCredits: number,
  initialItems: ItemTemplate[],
  callbacks: {
    onUpdated: () => void;
    onDone: () => void;
  }
): void {
  document.querySelector('#post-combat-loot-dialog')?.remove();
  const dlg = document.createElement('dialog');
  dlg.id = 'post-combat-loot-dialog';
  dlg.className = 'ova-dialog';

  let creditsPool = Math.max(0, initialCredits);
  const loot: ItemTemplate[] = initialItems.map((it) => ({ ...it, readied: false }));
  let selIdx = Math.max(0, party.findIndex((c) => c.status !== 'Dead'));
  let statusBanner = 'Select an operative above and TAKE / EQUIP salvaged gear, or DIVVY credits.';
  let finished = false;

  const finalize = (autoDivvyRemaining: boolean) => {
    if (finished) return;
    finished = true;
    if (autoDivvyRemaining && creditsPool > 0) {
      divvyCredits(party, creditsPool);
      creditsPool = 0;
    }
    callbacks.onUpdated();
    if (dlg.open) dlg.close();
    dlg.remove();
    callbacks.onDone();
  };

  dlg.addEventListener('cancel', (e) => {
    e.preventDefault();
    finalize(true);
  });

  const formatItemMeta = (it: ItemTemplate): string => {
    const def = bundle.items.itemTypes[it.itemType];
    if (!def) return `${it.value || 0} CR`;
    if (def.slot === 0) {
      const rof = Math.max(1, Math.floor((def.attacksPerTwoRounds || 2) / 2));
      return `WEAPON • ${Math.max(1, def.diceCount)}d${Math.max(2, def.diceSides)}${def.damageBonus ? `+${def.damageBonus}` : ''} • RNG ${def.range || 1} • ROF ${rof}${it.ammoClip ? ` • ${it.quantity} rds` : ''} • ${it.value || 0} CR`;
    }
    if (def.slot === 1) {
      return `ARMOR • +${def.armorBonus ?? 0} AC • ${it.value || 0} CR`;
    }
    return `GEAR${it.quantity > 1 ? ` ×${it.quantity}` : ''} • ${it.value || 0} CR`;
  };

  const render = () => {
    const recipient = party[selIdx] ?? party[0];
    const invCount = recipient.inventory.length;
    const invFull = invCount >= 16;

    dlg.innerHTML = `
      <div class="bg-slate-950 border-2 border-amber-400/90 rounded-2xl p-5 w-[min(95vw,860px)] max-h-[88vh] flex flex-col gap-4 text-slate-100 font-mono shadow-2xl shadow-amber-500/20">
        <!-- Header -->
        <div class="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
          <div>
            <div class="text-[10px] tracking-[0.28em] text-sky-300 uppercase">POST-COMBAT SALVAGE // GOLD BOX BOOTY MENU</div>
            <h2 class="text-xl font-black italic text-amber-300">BATTLEFIELD LOOT &amp; CREDITS</h2>
          </div>
          <div class="flex items-center gap-2">
            <button id="loot-done" type="button" autofocus class="px-4 py-2 rounded-lg bg-emerald-400 hover:bg-emerald-300 text-slate-950 font-black text-xs tracking-wider uppercase cursor-pointer">
              ${creditsPool > 0 ? 'DIVVY &amp; CONTINUE [ENTER]' : 'CONTINUE EXPLORING [ENTER]'}
            </button>
          </div>
        </div>

        <!-- Recipient Squad Strip -->
        <div class="space-y-1.5">
          <div class="flex items-center justify-between text-[11px] text-sky-300 uppercase">
            <span>RECIPIENT OPERATIVE (CLICK TO SELECT)</span>
            <span class="${invFull ? 'text-rose-400 font-bold' : 'text-slate-400'}">PACK: ${invCount}/16 ITEMS</span>
          </div>
          <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
            ${party
              .map(
                (c, idx) => `
              <button data-loot-char="${idx}" type="button" class="text-left rounded-lg p-2 border transition cursor-pointer flex items-center gap-2 ${
                idx === selIdx
                  ? 'bg-amber-400/20 border-amber-400 ring-1 ring-amber-400'
                  : 'bg-slate-900 border-slate-800 hover:border-slate-600'
              }">
                <div class="w-9 h-9 rounded overflow-hidden border border-amber-400/40 shrink-0">
                  ${renderCharacterPortraitSvg(c)}
                </div>
                <div class="min-w-0 text-[10px]">
                  <div class="font-bold text-amber-200 truncate">${c.name}</div>
                  <div class="text-emerald-300">${c.credits} CR</div>
                  <div class="text-slate-400">${c.inventory.length}/16</div>
                </div>
              </button>`
              )
              .join('')}
          </div>
        </div>

        <!-- Credits Pool Bar -->
        <div class="flex flex-wrap items-center justify-between gap-2 px-4 py-3 rounded-xl bg-slate-900/95 border border-sky-400/40">
          <div>
            <div class="text-[10px] text-sky-300 uppercase tracking-widest">SALVAGED CREDITS POOL</div>
            <div class="text-lg font-black text-amber-300">${creditsPool} CR</div>
          </div>
          <div class="flex flex-wrap items-center gap-2 text-xs">
            <button id="loot-divvy" type="button" ${creditsPool <= 0 ? 'disabled' : ''} class="px-3 py-1.5 rounded bg-amber-400 hover:bg-amber-300 disabled:opacity-40 text-slate-950 font-bold cursor-pointer">DIVVY</button>
            <button id="loot-take-cr" type="button" ${creditsPool <= 0 ? 'disabled' : ''} class="px-3 py-1.5 rounded bg-sky-500 hover:bg-sky-400 disabled:opacity-40 text-slate-950 font-bold cursor-pointer">TAKE ALL → ${recipient.name.toUpperCase()}</button>
            <button id="loot-pool" type="button" class="px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-200 cursor-pointer">POOL PARTY CR</button>
          </div>
        </div>

        <!-- Salvaged Gear List -->
        <div class="flex-1 min-h-0 flex flex-col gap-2">
          <div class="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <span class="text-amber-300 font-bold uppercase">DROPPED ENEMY GEAR (${loot.length} ${loot.length === 1 ? 'ITEM' : 'ITEMS'})</span>
            ${
              loot.length > 0
                ? `<button id="loot-salvage-all" type="button" class="px-2.5 py-1 rounded bg-slate-800 hover:bg-amber-400/25 border border-amber-400/50 text-amber-200 text-[10px] font-bold cursor-pointer">CONVERT REMAINING TO SCRAP CR (50%)</button>`
                : ''
            }
          </div>
          <div class="flex-1 overflow-y-auto space-y-1.5 max-h-60 pr-1">
            ${
              loot.length === 0
                ? `<div class="rounded-lg border border-slate-800 bg-slate-900/60 p-6 text-center text-xs text-slate-400">All battlefield gear has been claimed or salvaged!</div>`
                : loot
                    .map((it, idx) => {
                      const def = bundle.items.itemTypes[it.itemType];
                      const equippable = def?.slot === 0 || def?.slot === 1;
                      const scrapVal = Math.max(10, Math.floor((it.value || 40) * 0.5));
                      return `
                      <div class="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-slate-900 border border-slate-800 hover:border-amber-400/40 text-xs">
                        <div class="min-w-0">
                          <div class="font-bold text-amber-200">${it.name}</div>
                          <div class="text-[10px] text-sky-300/90">${formatItemMeta(it)}</div>
                        </div>
                        <div class="flex items-center gap-1.5 shrink-0">
                          <button data-take-idx="${idx}" type="button" ${invFull ? 'disabled' : ''} class="px-2.5 py-1 rounded bg-sky-500/25 hover:bg-sky-500 hover:text-slate-950 disabled:opacity-40 border border-sky-400/60 text-sky-200 text-[10px] font-bold cursor-pointer">TAKE</button>
                          ${
                            equippable
                              ? `<button data-equip-take-idx="${idx}" type="button" ${invFull ? 'disabled' : ''} class="px-2.5 py-1 rounded bg-emerald-500/25 hover:bg-emerald-400 hover:text-slate-950 disabled:opacity-40 border border-emerald-400/60 text-emerald-200 text-[10px] font-bold cursor-pointer">TAKE &amp; EQUIP</button>`
                              : ''
                          }
                          <button data-scrap-idx="${idx}" type="button" class="px-2 py-1 rounded bg-slate-800 hover:bg-amber-400/25 border border-slate-700 text-amber-200 text-[10px] cursor-pointer">+${scrapVal} CR</button>
                        </div>
                      </div>`;
                    })
                    .join('')
            }
          </div>
        </div>

        <div class="text-[11px] text-emerald-300/90 border-t border-slate-800 pt-2 flex items-center justify-between gap-2">
          <span class="truncate">${statusBanner}</span>
          <span class="text-slate-500 shrink-0">[ESC] Leave</span>
        </div>
      </div>
    `;

    dlg.querySelector('#loot-done')?.addEventListener('click', () => finalize(true));
    dlg.querySelectorAll<HTMLButtonElement>('[data-loot-char]').forEach((btn) => {
      btn.addEventListener('click', () => {
        selIdx = Number(btn.dataset.lootChar);
        render();
      });
    });

    dlg.querySelector('#loot-divvy')?.addEventListener('click', () => {
      if (creditsPool <= 0) return;
      const amt = creditsPool;
      divvyCredits(party, amt);
      creditsPool = 0;
      statusBanner = `Divvied ${amt} CR evenly across the squad!`;
      callbacks.onUpdated();
      render();
    });

    dlg.querySelector('#loot-take-cr')?.addEventListener('click', () => {
      if (creditsPool <= 0) return;
      const amt = creditsPool;
      recipient.credits += amt;
      creditsPool = 0;
      statusBanner = `${recipient.name} collected ${amt} CR.`;
      callbacks.onUpdated();
      render();
    });

    dlg.querySelector('#loot-pool')?.addEventListener('click', () => {
      let added = 0;
      for (const c of party) {
        added += c.credits;
        c.credits = 0;
      }
      creditsPool += added;
      statusBanner = `Pooled ${added} CR from squad into central pot (${creditsPool} CR total).`;
      callbacks.onUpdated();
      render();
    });

    dlg.querySelector('#loot-salvage-all')?.addEventListener('click', () => {
      let gained = 0;
      const count = loot.length;
      while (loot.length > 0) {
        const it = loot.pop()!;
        gained += Math.max(10, Math.floor((it.value || 40) * 0.5));
      }
      creditsPool += gained;
      statusBanner = `Salvaged ${count} items into +${gained} CR in the credits pool!`;
      render();
    });

    dlg.querySelectorAll<HTMLButtonElement>('[data-take-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (recipient.inventory.length >= 16) return;
        const idx = Number(btn.dataset.takeIdx);
        const [item] = loot.splice(idx, 1);
        if (!item) return;
        recipient.inventory.push({ ...item, readied: false });
        statusBanner = `${recipient.name} took ${item.name}.`;
        callbacks.onUpdated();
        render();
      });
    });

    dlg.querySelectorAll<HTMLButtonElement>('[data-equip-take-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (recipient.inventory.length >= 16) return;
        const idx = Number(btn.dataset.equipTakeIdx);
        const [item] = loot.splice(idx, 1);
        if (!item) return;
        const slot = bundle.items.itemTypes[item.itemType]?.slot;
        for (const other of recipient.inventory) {
          if (bundle.items.itemTypes[other.itemType]?.slot === slot) other.readied = false;
        }
        recipient.inventory.push({ ...item, readied: true });
        statusBanner = `${recipient.name} took & equipped ${item.name}!`;
        callbacks.onUpdated();
        render();
      });
    });

    dlg.querySelectorAll<HTMLButtonElement>('[data-scrap-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.scrapIdx);
        const [item] = loot.splice(idx, 1);
        if (!item) return;
        const scrapVal = Math.max(10, Math.floor((item.value || 40) * 0.5));
        creditsPool += scrapVal;
        statusBanner = `Salvaged ${item.name} for +${scrapVal} CR.`;
        render();
      });
    });
  };

  document.body.appendChild(dlg);
  render();
  dlg.showModal();
}

export function openSaveLoadDialog(
  onSave: (slot: number) => void,
  onLoad: (slot: number) => void,
  io?: {
    onExport: (slot: number) => void;
    onImport: (slot: number, onDone: () => void) => void;
    onDelete?: (slot: number) => void;
    onClosed?: (didLoad: boolean) => void;
  }
): void {
  document.querySelector('#save-load-dialog')?.remove();
  const dlg = document.createElement('dialog');
  dlg.id = 'save-load-dialog';
  dlg.className = 'ova-dialog';
  let didLoad = false;
  let notifiedClose = false;
  let pendingDeleteSlot: number | null = null;
  const finishClose = () => {
    if (notifiedClose) return;
    notifiedClose = true;
    io?.onClosed?.(didLoad);
  };
  dlg.addEventListener('cancel', () => {
    dlg.remove();
    finishClose();
  });

  const render = () => {
    const prevScroll = dlg.querySelector<HTMLElement>('#sl-slot-list')?.scrollTop ?? 0;
    const slots = listSaveSlots();
    dlg.innerHTML = `
      <div class="bg-slate-950 border-2 border-sky-400/80 rounded-xl p-5 w-[min(94vw,720px)] text-slate-100 font-mono space-y-4">
        <div class="flex items-center justify-between border-b border-slate-800 pb-3">
          <div>
            <div class="text-[10px] tracking-[0.25em] text-amber-300 uppercase">NEO DATA ARCHIVE</div>
            <h2 class="text-lg font-black text-sky-200">SAVE / LOAD CAMPAIGN</h2>
          </div>
          <button id="sl-close" type="button" class="px-3 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-600 text-xs cursor-pointer">CLOSE [ESC]</button>
        </div>

        <div id="sl-slot-list" class="space-y-2 max-h-[64vh] overflow-y-auto pr-1">
          ${slots
            .map(({ slot, summary }) => {
              const letters = ['AUTO', 'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I'];
              const title = slot === 0 ? 'AUTO-SAVE (SLOT 0)' : `SAVE SLOT ${slot} [${letters[slot]}]`;
              const isConfirmingDelete = pendingDeleteSlot === slot && Boolean(summary);
              return `
              <div class="flex flex-wrap items-center justify-between gap-2 p-3 rounded-lg bg-slate-900 border ${
                isConfirmingDelete ? 'border-rose-500/75 bg-rose-950/20' : 'border-slate-800'
              }">
                <div class="text-xs">
                  <div class="font-bold text-amber-200">${title}</div>
                  ${
                    summary
                      ? `<div class="text-[11px] text-sky-300">${summary.locationLabel} • ${summary.actsCleared}/6 Acts</div>
                         <div class="text-[10px] text-slate-400">${summary.partySummary} • ${summary.savedAt}</div>`
                      : `<div class="text-[11px] text-slate-500">Empty Slot</div>`
                  }
                </div>
                <div class="flex flex-wrap items-center gap-1.5">
                  ${
                    isConfirmingDelete
                      ? `<button data-confirm-delete-slot="${slot}" type="button" class="px-2.5 py-1.5 rounded bg-rose-600 hover:bg-rose-500 text-white font-bold text-xs cursor-pointer">CONFIRM DELETE</button>
                         <button data-cancel-delete type="button" class="px-2.5 py-1.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-200 font-bold text-xs cursor-pointer">CANCEL</button>`
                      : `${
                          slot > 0
                            ? `<button data-save-slot="${slot}" type="button" class="px-2.5 py-1.5 rounded bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-xs cursor-pointer">SAVE</button>`
                            : ''
                        }
                        <button data-load-slot="${slot}" type="button" ${
                          summary ? '' : 'disabled'
                        } class="px-2.5 py-1.5 rounded text-xs font-bold cursor-pointer ${
                          summary
                            ? 'bg-sky-500 hover:bg-sky-400 text-slate-950'
                            : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                        }">LOAD</button>
                        ${
                          io
                            ? `<button data-export-slot="${slot}" type="button" ${
                                summary ? '' : 'disabled'
                              } title="Export slot to .json file" class="px-2 py-1.5 rounded text-[11px] font-bold border cursor-pointer ${
                                summary
                                  ? 'bg-slate-800 hover:bg-slate-700 border-emerald-500/50 text-emerald-300'
                                  : 'bg-slate-900 border-slate-800 text-slate-600 cursor-not-allowed'
                              }">EXPORT</button>
                               <button data-import-slot="${slot}" type="button" title="Import .json save into this slot" class="px-2 py-1.5 rounded text-[11px] font-bold border bg-slate-800 hover:bg-slate-700 border-amber-400/50 text-amber-200 cursor-pointer">IMPORT</button>`
                            : ''
                        }
                        ${
                          summary
                            ? `<button data-delete-slot="${slot}" type="button" title="Delete saved game in this slot" class="px-2 py-1.5 rounded text-[11px] font-bold border bg-rose-950/60 hover:bg-rose-900/80 border-rose-500/60 text-rose-300 cursor-pointer">DELETE</button>`
                            : ''
                        }`
                  }
                </div>
              </div>`;
            })
            .join('')}
        </div>
      </div>
    `;

    const listEl = dlg.querySelector<HTMLElement>('#sl-slot-list');
    if (listEl) listEl.scrollTop = prevScroll;

    dlg.querySelector('#sl-close')?.addEventListener('click', () => {
      dlg.close();
      dlg.remove();
      finishClose();
    });
    dlg.querySelectorAll<HTMLButtonElement>('[data-save-slot]').forEach((btn) => {
      btn.addEventListener('click', () => {
        pendingDeleteSlot = null;
        onSave(Number(btn.dataset.saveSlot));
        render();
      });
    });
    dlg.querySelectorAll<HTMLButtonElement>('[data-load-slot]').forEach((btn) => {
      btn.addEventListener('click', () => {
        didLoad = true;
        dlg.close();
        dlg.remove();
        finishClose();
        onLoad(Number(btn.dataset.loadSlot));
      });
    });
    dlg.querySelectorAll<HTMLButtonElement>('[data-export-slot]').forEach((btn) => {
      btn.addEventListener('click', () => {
        io?.onExport(Number(btn.dataset.exportSlot));
      });
    });
    dlg.querySelectorAll<HTMLButtonElement>('[data-import-slot]').forEach((btn) => {
      btn.addEventListener('click', () => {
        pendingDeleteSlot = null;
        io?.onImport(Number(btn.dataset.importSlot), () => render());
      });
    });
    dlg.querySelectorAll<HTMLButtonElement>('[data-delete-slot]').forEach((btn) => {
      btn.addEventListener('click', () => {
        pendingDeleteSlot = Number(btn.dataset.deleteSlot);
        render();
      });
    });
    dlg.querySelectorAll<HTMLButtonElement>('[data-cancel-delete]').forEach((btn) => {
      btn.addEventListener('click', () => {
        pendingDeleteSlot = null;
        render();
      });
    });
    dlg.querySelectorAll<HTMLButtonElement>('[data-confirm-delete-slot]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const slot = Number(btn.dataset.confirmDeleteSlot);
        pendingDeleteSlot = null;
        if (deleteCampaignSlot(slot)) {
          io?.onDelete?.(slot);
        }
        render();
      });
    });
  };

  document.body.appendChild(dlg);
  render();
  dlg.showModal();
}

