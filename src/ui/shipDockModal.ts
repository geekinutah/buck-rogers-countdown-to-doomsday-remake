import type { Character } from '../engine/types';
import {
  AMMO_RESTOCK_COST_PER_ROUND,
  type PersistentShipState,
  REFUEL_COST_PER_UNIT,
  REPAIRABLE_SHIP_SUBSYSTEMS,
  REPAIR_COST_PER_POINT,
  SHIP_MAX_MED_SUPPLIES,
  SHIP_MED_SUPPLY_COST,
  SHIP_UPGRADES,
  buyShipMedSupplyUnit,
  deductSquadCredits,
  getShipAmmoRestockSummary,
  getShipMedSupplies,
  getShipSubsystemDamage,
  getSquadTotalCredits,
  getTotalShipSubsystemDamage,
  repairShipSubsystems,
  restockShipAmmo,
} from '../engine/shipSystems';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function openShipDrydockDialog(
  shipState: PersistentShipState,
  party: Character[],
  cb: {
    onUpdated: () => void;
    onLog: (msg: string, tone: 'info' | 'hit' | 'miss' | 'hazard' | 'victory') => void;
    onToast: (msg: string) => void;
  }
): void {
  document.querySelector('#ship-drydock-dialog')?.remove();
  const dlg = document.createElement('dialog');
  dlg.id = 'ship-drydock-dialog';
  dlg.className = 'ova-dialog';
  dlg.setAttribute('aria-labelledby', 'ship-drydock-title');
  dlg.setAttribute('closedby', 'any');

  const cleanup = () => {
    if (dlg.open) dlg.close();
    dlg.remove();
  };

  dlg.addEventListener('close', () => {
    dlg.returnValue = '';
    dlg.remove();
  });

  // Progressive fallback for light-dismiss when closedby is unsupported
  if (!('closedBy' in HTMLDialogElement.prototype)) {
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

  let statusLine = 'Credits are automatically pooled across squad purses for vessel maintenance and upgrades.';

  const render = () => {
    const totalCredits = getSquadTotalCredits(party);
    const maxFuel = Math.max(1, shipState.maxFuel);
    const curFuel = Math.max(0, Math.min(maxFuel, Math.round(shipState.fuel)));
    const missingFuel = Math.max(0, maxFuel - curFuel);
    const fuelPct = Math.round((curFuel / maxFuel) * 100);
    const fullRefuelCost = missingFuel * REFUEL_COST_PER_UNIT;
    const partialFuelUnits =
      missingFuel > 0 && totalCredits >= REFUEL_COST_PER_UNIT && totalCredits < fullRefuelCost
        ? Math.floor(totalCredits / REFUEL_COST_PER_UNIT)
        : 0;

    const subDamage = getShipSubsystemDamage(shipState);
    const totalSubDamage = getTotalShipSubsystemDamage(shipState);
    const maxHull = Math.max(1, shipState.maxHull);
    const hullDamage = Math.max(0, Math.min(maxHull, Math.round(subDamage.Hull ?? shipState.hullDamage)));
    const curHull = Math.max(0, maxHull - hullDamage);
    const hullPct = Math.round((curHull / maxHull) * 100);
    const fullRepairCost = totalSubDamage * REPAIR_COST_PER_POINT;
    const partialRepairPts =
      totalSubDamage > 0 && totalCredits >= REPAIR_COST_PER_POINT && totalCredits < fullRepairCost
        ? Math.floor(totalCredits / REPAIR_COST_PER_POINT)
        : 0;

    const ammoSummary = getShipAmmoRestockSummary(shipState);
    const curMedSupplies = getShipMedSupplies(shipState);
    const missingMedSupplies = Math.max(0, SHIP_MAX_MED_SUPPLIES - curMedSupplies);
    const damagedSubCount = REPAIRABLE_SHIP_SUBSYSTEMS.filter((sub) => (subDamage[sub] ?? 0) > 0).length;

    const fuelBarColor =
      fuelPct > 50 ? 'bg-emerald-400' : fuelPct > 25 ? 'bg-amber-400' : 'bg-rose-500';
    const hullBarColor =
      hullPct > 60 ? 'bg-sky-400' : hullPct > 30 ? 'bg-amber-400' : 'bg-rose-500';

    const installedCount = shipState.installedUpgrades.length;

    dlg.innerHTML = `
      <div class="bg-slate-950 border-2 border-amber-400/90 rounded-2xl p-5 w-[min(95vw,860px)] max-h-[88vh] flex flex-col gap-4 text-slate-100 font-mono shadow-2xl shadow-amber-500/20 overflow-y-auto">
        <!-- Header -->
        <div class="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
          <div>
            <div class="text-[10px] tracking-[0.28em] text-sky-300 uppercase">ORBITAL SPACEPORT // VESSEL DRYDOCK BAY</div>
            <h1 id="ship-drydock-title" class="text-xl sm:text-2xl font-black italic text-amber-300 tracking-wide">
              ${escapeHtml(shipState.shipName.toUpperCase())}
            </h1>
            <div class="text-[11px] text-slate-400 mt-0.5">
              NEO Tactical Cruiser • ${installedCount}/${SHIP_UPGRADES.length} Retrofit Modules Installed
            </div>
          </div>
          <div class="flex items-center gap-2.5">
            <div class="px-3.5 py-2 rounded-lg bg-slate-900 border border-amber-400/50 text-right">
              <div class="text-[9px] tracking-widest text-sky-300 uppercase">SQUAD CREDITS</div>
              <div class="text-sm font-black text-amber-300">${totalCredits} CR</div>
            </div>
            <button id="drydock-close" type="button" autofocus class="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-xs font-bold text-slate-200 cursor-pointer">
              UNDOCK [ESC]
            </button>
          </div>
        </div>

        <!-- Fuel & Hull Telemetry Row -->
        <div class="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          <!-- Fuel Card -->
          <div class="rounded-xl bg-slate-900/95 border border-sky-400/40 p-4 flex flex-col justify-between gap-3">
            <div class="space-y-2">
              <div class="flex items-center justify-between gap-2">
                <span class="text-xs font-bold tracking-wider text-sky-300 uppercase">REACTION MASS / FUEL</span>
                <span class="text-xs font-black ${fuelPct <= 25 ? 'text-rose-400' : 'text-emerald-300'}">${curFuel} / ${maxFuel} (${fuelPct}%)</span>
              </div>
              <div class="h-3 w-full rounded-full bg-slate-950 border border-slate-800 overflow-hidden">
                <div class="h-full ${fuelBarColor} transition-all duration-300" style="width:${fuelPct}%"></div>
              </div>
              <div class="text-[11px] text-slate-400">
                Rate: <span class="text-amber-200">${REFUEL_COST_PER_UNIT} CR / unit</span> • ${
                  missingFuel === 0
                    ? '<span class="text-emerald-300 font-bold">TANKS AT 100% CAPACITY</span>'
                    : `Needs ${missingFuel} units (${fullRefuelCost} CR)`
                }
              </div>
            </div>
            <div class="flex flex-wrap gap-2">
              <button id="drydock-refuel" type="button" ${
                missingFuel === 0 || totalCredits < fullRefuelCost ? 'disabled' : ''
              } class="flex-1 py-2 px-3 rounded-lg text-xs font-black tracking-wider uppercase cursor-pointer transition ${
                missingFuel === 0
                  ? 'bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 cursor-default'
                  : totalCredits >= fullRefuelCost
                  ? 'bg-amber-400 hover:bg-amber-300 text-slate-950 shadow-md shadow-amber-500/20'
                  : 'bg-slate-800 text-slate-500 cursor-not-allowed'
              }">
                ${
                  missingFuel === 0
                    ? '✓ FUEL AT 100%'
                    : `REFUEL TO 100% (${fullRefuelCost} CR)`
                }
              </button>
              ${
                partialFuelUnits > 0
                  ? `<button id="drydock-refuel-partial" type="button" class="py-2 px-3 rounded-lg bg-sky-500/25 hover:bg-sky-500/40 border border-sky-400 text-sky-200 text-xs font-bold cursor-pointer">+${partialFuelUnits} (${partialFuelUnits * REFUEL_COST_PER_UNIT} CR)</button>`
                  : ''
              }
            </div>
          </div>

          <!-- Hull & Subsystems Card -->
          <div class="rounded-xl bg-slate-900/95 border border-amber-400/40 p-4 flex flex-col justify-between gap-3">
            <div class="space-y-2">
              <div class="flex items-center justify-between gap-2">
                <span class="text-xs font-bold tracking-wider text-amber-300 uppercase">HULL &amp; SUBSYSTEM INTEGRITY</span>
                <span class="text-xs font-black ${hullPct <= 30 || damagedSubCount > 0 ? 'text-rose-400' : 'text-sky-300'}">${curHull} / ${maxHull} (${hullPct}%)</span>
              </div>
              <div class="h-3 w-full rounded-full bg-slate-950 border border-slate-800 overflow-hidden">
                <div class="h-full ${hullBarColor} transition-all duration-300" style="width:${hullPct}%"></div>
              </div>
              <div class="grid grid-cols-2 sm:grid-cols-3 gap-1.5 pt-0.5">
                ${REPAIRABLE_SHIP_SUBSYSTEMS.map((sub) => {
                  const pts = subDamage[sub] ?? 0;
                  const damaged = pts > 0;
                  return `
                    <div class="px-2 py-1 rounded border text-[10px] flex items-center justify-between gap-1 ${
                      damaged
                        ? 'bg-rose-950/45 border-rose-500/60 text-rose-200'
                        : 'bg-slate-950/75 border-slate-800 text-slate-400'
                    }">
                      <span class="uppercase truncate">${escapeHtml(sub)}</span>
                      <span class="font-black shrink-0 ${damaged ? 'text-rose-300' : 'text-emerald-400'}">${
                        damaged ? `-${pts}` : 'OK'
                      }</span>
                    </div>
                  `;
                }).join('')}
              </div>
              <div class="text-[11px] text-slate-400">
                Rate: <span class="text-amber-200">${REPAIR_COST_PER_POINT} CR / dmg pt</span> • ${
                  totalSubDamage === 0
                    ? '<span class="text-emerald-300 font-bold">ALL 6 SUBSYSTEMS NOMINAL</span>'
                    : `<span class="text-rose-300">${totalSubDamage} total dmg across ${damagedSubCount} subsystem(s)</span> (${fullRepairCost} CR)`
                }
              </div>
            </div>
            <div class="flex flex-wrap gap-2">
              <button id="drydock-repair" type="button" ${
                totalSubDamage === 0 || totalCredits < fullRepairCost ? 'disabled' : ''
              } class="flex-1 py-2 px-3 rounded-lg text-xs font-black tracking-wider uppercase cursor-pointer transition ${
                totalSubDamage === 0
                  ? 'bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 cursor-default'
                  : totalCredits >= fullRepairCost
                  ? 'bg-emerald-400 hover:bg-emerald-300 text-slate-950 shadow-md shadow-emerald-500/20'
                  : 'bg-slate-800 text-slate-500 cursor-not-allowed'
              }">
                ${
                  totalSubDamage === 0
                    ? '✓ ALL SUBSYSTEMS NOMINAL'
                    : `REPAIR ALL SUBSYSTEMS (${fullRepairCost} CR)`
                }
              </button>
              ${
                partialRepairPts > 0
                  ? `<button id="drydock-repair-partial" type="button" class="py-2 px-3 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/35 border border-emerald-400 text-emerald-200 text-xs font-bold cursor-pointer">PATCH +${partialRepairPts} (${partialRepairPts * REPAIR_COST_PER_POINT} CR)</button>`
                  : ''
              }
            </div>
          </div>
        </div>

        <!-- Ship Ordnance / Ammo & Missiles Resupply Bay -->
        <div class="rounded-xl bg-slate-900/95 border border-rose-400/40 p-4 flex flex-col gap-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span class="text-xs font-bold tracking-wider text-rose-300 uppercase">ORDNANCE BAY // SHIP AMMO &amp; MISSILES</span>
              <span class="ml-2 text-[10px] text-slate-400">${AMMO_RESTOCK_COST_PER_ROUND} CR / round</span>
            </div>
            <span class="text-xs font-black ${ammoSummary.totalMissingRounds > 0 ? 'text-amber-300' : 'text-emerald-300'}">
              ${
                ammoSummary.totalMissingRounds > 0
                  ? `${ammoSummary.totalMissingRounds} ROUNDS EXPENDED (${ammoSummary.totalCost} CR)`
                  : 'FULL COMBAT LOADOUT'
              }
            </span>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
            ${ammoSummary.mounts
              .map((m) => {
                const depleted = m.missingRounds > 0;
                return `
                  <div class="px-3 py-2 rounded-lg border flex items-center justify-between gap-2 ${
                    depleted
                      ? 'bg-amber-950/30 border-amber-400/50 text-amber-100'
                      : 'bg-slate-950/80 border-slate-800 text-slate-300'
                  }">
                    <div class="min-w-0">
                      <div class="text-xs font-bold uppercase truncate">${escapeHtml(m.weaponName)}</div>
                      <div class="text-[10px] text-slate-400">
                        Chamber ${m.curAmmo}/${m.maxAmmo} • Reloads ${m.curReloads}/${m.maxReloads}
                      </div>
                    </div>
                    <span class="text-[11px] font-black shrink-0 ${depleted ? 'text-amber-300' : 'text-emerald-400'}">
                      ${depleted ? `-${m.missingRounds} rds` : '100%'}
                    </span>
                  </div>
                `;
              })
              .join('')}
          </div>
          <div class="flex flex-wrap gap-2">
            <button id="drydock-restock-ammo" type="button" ${
              ammoSummary.totalMissingRounds === 0 || totalCredits < ammoSummary.totalCost ? 'disabled' : ''
            } class="flex-1 py-2 px-3 rounded-lg text-xs font-black tracking-wider uppercase cursor-pointer transition ${
              ammoSummary.totalMissingRounds === 0
                ? 'bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 cursor-default'
                : totalCredits >= ammoSummary.totalCost
                ? 'bg-rose-400 hover:bg-rose-300 text-slate-950 shadow-md shadow-rose-500/20'
                : 'bg-slate-800 text-slate-500 cursor-not-allowed'
            }">
              ${
                ammoSummary.totalMissingRounds === 0
                  ? '✓ SHIP AMMO & MISSILES AT 100%'
                  : `RESTOCK SHIP AMMO / MISSILES (${ammoSummary.totalCost} CR)`
              }
            </button>
          </div>
        </div>

        <!-- Ship Med-Bay Supplies Resupply (Exact OG ECL6_B99 [457..475]: 2,000 CR / charge, max 10) -->
        <div class="rounded-xl bg-slate-900/95 border border-emerald-400/40 p-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div class="text-xs font-bold tracking-wider text-emerald-300 uppercase">ONBOARD MED-BAY SUPPLIES (OG 0x4C63)</div>
            <div class="text-[11px] text-slate-300 mt-0.5">
              Stock: <span class="font-black ${missingMedSupplies > 0 ? 'text-amber-300' : 'text-emerald-300'}">${curMedSupplies}/${SHIP_MAX_MED_SUPPLIES}</span> charges
              • Treats any living injured or Comatose operative aboard ship (Free refill at Salvation Port; ${SHIP_MED_SUPPLY_COST.toLocaleString()} CR/ea at Spaceport).
            </div>
          </div>
          <button id="drydock-buy-med" type="button" ${
            missingMedSupplies <= 0 || totalCredits < SHIP_MED_SUPPLY_COST ? 'disabled' : ''
          } class="px-3.5 py-2 rounded-lg text-xs font-black tracking-wider uppercase cursor-pointer transition shrink-0 ${
            missingMedSupplies <= 0
              ? 'bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 cursor-default'
              : totalCredits >= SHIP_MED_SUPPLY_COST
              ? 'bg-emerald-400 hover:bg-emerald-300 text-slate-950 shadow-md shadow-emerald-500/20'
              : 'bg-slate-800 text-slate-500 cursor-not-allowed'
          }">
            ${
              missingMedSupplies <= 0
                ? '✓ MED-BAY FULL (10/10)'
                : `✚ BUY +1 MED SUPPLY (${SHIP_MED_SUPPLY_COST.toLocaleString()} CR)`
            }
          </button>
        </div>

        <!-- Ship Upgrades Grid -->
        <div class="space-y-2">
          <div class="flex items-center justify-between gap-2">
            <span class="text-xs font-bold tracking-widest text-amber-300 uppercase">25TH-CENTURY SHIP RETROFIT UPGRADES</span>
            <span class="text-[10px] text-sky-300 uppercase">APPLIED TO ALL SPACE COMBAT ENGAGEMENTS</span>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            ${SHIP_UPGRADES.map((upg) => {
              const installed = shipState.installedUpgrades.includes(upg.id);
              const canAfford = totalCredits >= upg.cost;
              return `
                <div class="rounded-xl p-3.5 border flex flex-col justify-between gap-3 transition ${
                  installed
                    ? 'bg-emerald-950/35 border-emerald-400/70'
                    : 'bg-slate-900/90 border-slate-800 hover:border-amber-400/55'
                }">
                  <div class="space-y-1.5">
                    <div class="flex items-center justify-between gap-2">
                      <span class="px-2 py-0.5 rounded text-[9px] font-bold tracking-wider uppercase ${
                        installed
                          ? 'bg-emerald-500/25 text-emerald-300 border border-emerald-400/50'
                          : 'bg-sky-500/20 text-sky-300 border border-sky-400/40'
                      }">${escapeHtml(upg.subsystem)} +${upg.bonusMax}</span>
                      <span class="text-xs font-black ${installed ? 'text-emerald-300' : 'text-amber-300'}">
                        ${installed ? 'ACTIVE' : `${upg.cost} CR`}
                      </span>
                    </div>
                    <div class="text-xs font-bold text-amber-200">${escapeHtml(upg.name)}</div>
                    <div class="text-[11px] text-slate-300 leading-snug">${escapeHtml(upg.desc)}</div>
                  </div>
                  <button data-upgrade-id="${escapeHtml(upg.id)}" type="button" ${
                    installed || !canAfford ? 'disabled' : ''
                  } class="w-full py-1.5 px-3 rounded-lg text-[11px] font-black tracking-wider uppercase cursor-pointer transition ${
                    installed
                      ? 'bg-emerald-500/20 border border-emerald-400/60 text-emerald-200 cursor-default'
                      : canAfford
                      ? 'bg-amber-400 hover:bg-amber-300 text-slate-950'
                      : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                  }">
                    ${installed ? '✓ INSTALLED' : canAfford ? `INSTALL (${upg.cost} CR)` : 'INSUFFICIENT CREDITS'}
                  </button>
                </div>
              `;
            }).join('')}
          </div>
        </div>

        <!-- Status Footer -->
        <div class="text-[11px] text-emerald-300/90 border-t border-slate-800 pt-2.5 flex flex-wrap items-center justify-between gap-2">
          <span>${escapeHtml(statusLine)}</span>
          <span class="text-slate-500 shrink-0">[ESC] Undock</span>
        </div>
      </div>
    `;

    dlg.querySelector('#drydock-close')?.addEventListener('click', cleanup);

    dlg.querySelector('#drydock-buy-med')?.addEventListener('click', () => {
      const res = buyShipMedSupplyUnit(shipState, party);
      statusLine = res.log;
      cb.onToast(res.log);
      if (res.bought) {
        cb.onLog(`Drydock: ${res.log}`, 'victory');
        cb.onUpdated();
      }
      render();
    });

    dlg.querySelector('#drydock-refuel')?.addEventListener('click', () => {
      if (missingFuel <= 0 || !deductSquadCredits(party, fullRefuelCost)) return;
      shipState.fuel = maxFuel;
      statusLine = `Refueled ${shipState.shipName} +${missingFuel} units to 100% (${fullRefuelCost} CR).`;
      cb.onLog(`Drydock: Refueled ${shipState.shipName} to ${maxFuel}/${maxFuel} (-${fullRefuelCost} CR).`, 'victory');
      cb.onToast(`REFUELED: ${maxFuel}/${maxFuel} Fuel (-${fullRefuelCost} CR)`);
      cb.onUpdated();
      render();
    });

    dlg.querySelector('#drydock-refuel-partial')?.addEventListener('click', () => {
      if (partialFuelUnits <= 0) return;
      const cost = partialFuelUnits * REFUEL_COST_PER_UNIT;
      if (!deductSquadCredits(party, cost)) return;
      shipState.fuel = Math.min(maxFuel, curFuel + partialFuelUnits);
      statusLine = `Added +${partialFuelUnits} fuel units (${cost} CR).`;
      cb.onLog(`Drydock: Partial refuel +${partialFuelUnits} units (-${cost} CR).`, 'info');
      cb.onToast(`REFUELED: +${partialFuelUnits} Fuel (-${cost} CR)`);
      cb.onUpdated();
      render();
    });

    dlg.querySelector('#drydock-repair')?.addEventListener('click', () => {
      if (totalSubDamage <= 0 || !deductSquadCredits(party, fullRepairCost)) return;
      const res = repairShipSubsystems(shipState);
      statusLine = `All subsystems restored to 100% integrity (+${res.repairedPoints} pts, ${fullRepairCost} CR).`;
      cb.onLog(
        `Drydock: Repaired ${res.repairedPoints} subsystem damage points on ${shipState.shipName} (-${fullRepairCost} CR).`,
        'victory'
      );
      cb.onToast(`ALL SUBSYSTEMS REPAIRED: 100% Integrity (-${fullRepairCost} CR)`);
      cb.onUpdated();
      render();
    });

    dlg.querySelector('#drydock-repair-partial')?.addEventListener('click', () => {
      if (partialRepairPts <= 0) return;
      const cost = partialRepairPts * REPAIR_COST_PER_POINT;
      if (!deductSquadCredits(party, cost)) return;
      const res = repairShipSubsystems(shipState, partialRepairPts);
      statusLine = `Patched +${res.repairedPoints} subsystem integrity points (${cost} CR).`;
      cb.onLog(`Drydock: Patched ${res.repairedPoints} subsystem damage points (-${cost} CR).`, 'info');
      cb.onToast(`SUBSYSTEMS PATCHED: +${res.repairedPoints} Integrity (-${cost} CR)`);
      cb.onUpdated();
      render();
    });

    dlg.querySelector('#drydock-restock-ammo')?.addEventListener('click', () => {
      if (ammoSummary.totalMissingRounds <= 0 || !deductSquadCredits(party, ammoSummary.totalCost)) return;
      const restocked = restockShipAmmo(shipState);
      statusLine = `Ordnance magazines replenished (+${restocked} rounds/missiles, ${ammoSummary.totalCost} CR).`;
      cb.onLog(
        `Drydock: Restocked ${restocked} ship ordnance rounds/missiles on ${shipState.shipName} (-${ammoSummary.totalCost} CR).`,
        'victory'
      );
      cb.onToast(`ORDNANCE RESTOCKED: +${restocked} rounds (-${ammoSummary.totalCost} CR)`);
      cb.onUpdated();
      render();
    });

    dlg.querySelectorAll<HTMLButtonElement>('[data-upgrade-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const upg = SHIP_UPGRADES.find((u) => u.id === btn.dataset.upgradeId);
        if (!upg || shipState.installedUpgrades.includes(upg.id)) return;
        if (!deductSquadCredits(party, upg.cost)) return;

        shipState.installedUpgrades.push(upg.id);
        if (upg.subsystem === 'Fuel') {
          shipState.maxFuel += upg.bonusMax;
          shipState.fuel = Math.min(shipState.maxFuel, shipState.fuel + upg.bonusMax);
        } else if (upg.subsystem === 'Hull') {
          shipState.maxHull += upg.bonusMax;
        }

        statusLine = `Installed ${upg.name} on ${shipState.shipName} (-${upg.cost} CR)!`;
        cb.onLog(`Drydock Upgrade: Installed ${upg.name} (-${upg.cost} CR).`, 'victory');
        cb.onToast(`INSTALLED: ${upg.name}!`);
        cb.onUpdated();
        render();
      });
    });
  };

  document.body.appendChild(dlg);
  render();
  dlg.showModal();
}

export function openTransitInterceptDialog(
  warningTitle: string,
  pilotName: string,
  evadeChancePct: number,
  cb: {
    onEngage: () => void;
    onAttemptEvade: () => void;
  }
): void {
  document.querySelector('#transit-intercept-dialog')?.remove();
  const dlg = document.createElement('dialog');
  dlg.id = 'transit-intercept-dialog';
  dlg.className = 'ova-dialog';
  dlg.setAttribute('aria-labelledby', 'transit-intercept-title');
  dlg.setAttribute('closedby', 'none');

  const safePct = Math.max(5, Math.min(95, Math.round(evadeChancePct)));
  let resolved = false;

  const choose = (action: 'engage' | 'evade') => {
    if (resolved) return;
    resolved = true;
    if (dlg.open) dlg.close();
    dlg.remove();
    if (action === 'engage') cb.onEngage();
    else cb.onAttemptEvade();
  };

  dlg.innerHTML = `
    <div class="bg-slate-950 border-2 border-rose-500/90 rounded-2xl p-5 w-[min(94vw,560px)] text-slate-100 font-mono shadow-2xl shadow-rose-500/25 space-y-4">
      <!-- Red Alert Header -->
      <div class="border-b border-rose-500/35 pb-3 space-y-1">
        <div class="flex items-center justify-between gap-2">
          <span class="px-2.5 py-0.5 rounded bg-rose-500/25 border border-rose-400 text-rose-300 text-[10px] font-black tracking-[0.22em] uppercase">
            ⚠ RED ALERT // TRANSIT INTERCEPT
          </span>
          <span class="text-[10px] text-amber-300 tracking-widest uppercase">LONG-RANGE LIDAR</span>
        </div>
        <h1 id="transit-intercept-title" class="text-lg sm:text-xl font-black italic text-amber-300 tracking-wide pt-1">
          ${escapeHtml(warningTitle || 'HOSTILE PATROL INTERCEPT DETECTED')}
        </h1>
      </div>

      <!-- Tactical Briefing -->
      <div class="rounded-xl bg-slate-900/95 border border-slate-800 p-4 space-y-3">
        <p class="text-xs text-slate-200 leading-relaxed">
          An armed patrol vessel has matched your orbital burn vector and locked targeting radar onto your hull. Helm awaits immediate orders:
        </p>

        <div class="space-y-1.5 pt-1">
          <div class="flex items-center justify-between text-[11px]">
            <span class="text-sky-300 uppercase">HELM PILOT: <strong class="text-amber-200">${escapeHtml(pilotName)}</strong></span>
            <span class="text-emerald-300 font-bold">EVADE ODDS: ${safePct}%</span>
          </div>
          <div class="h-2.5 w-full rounded-full bg-slate-950 border border-slate-800 overflow-hidden">
            <div class="h-full bg-gradient-to-r from-sky-500 to-emerald-400" style="width:${safePct}%"></div>
          </div>
        </div>
      </div>

      <!-- Action Buttons -->
      <div class="grid grid-cols-1 gap-2.5">
        <button id="intercept-engage" type="button" autofocus class="w-full py-2.5 px-4 rounded-xl bg-rose-500 hover:bg-rose-400 text-slate-950 font-black text-xs tracking-wider uppercase shadow-lg shadow-rose-500/25 cursor-pointer transition">
          ⚔ ENGAGE SPACE COMBAT
        </button>
        <button id="intercept-evade" type="button" class="w-full py-2.5 px-4 rounded-xl bg-sky-500/20 hover:bg-sky-500/35 border border-sky-400 text-sky-200 font-black text-xs tracking-wider uppercase cursor-pointer transition">
          ✦ EVASIVE MANEUVERS (${escapeHtml(pilotName)} • ${safePct}%)
        </button>
      </div>

      <p id="intercept-guard-note" class="text-[10px] text-rose-300/90 text-center min-h-[1.25rem]" style="visibility: hidden;">
        Hostile lock active — choose Engage Space Combat or Evasive Maneuvers.
      </p>
    </div>
  `;

  dlg.addEventListener('cancel', (e) => {
    e.preventDefault();
    const note = dlg.querySelector<HTMLElement>('#intercept-guard-note');
    if (note) note.style.visibility = 'visible';
    const engageBtn = dlg.querySelector<HTMLButtonElement>('#intercept-engage');
    if (engageBtn) {
      engageBtn.setAttribute('aria-describedby', 'intercept-guard-note');
      engageBtn.focus();
    }
  });

  dlg.querySelector('#intercept-engage')?.addEventListener('click', () => choose('engage'));
  dlg.querySelector('#intercept-evade')?.addEventListener('click', () => choose('evade'));

  document.body.appendChild(dlg);
  dlg.showModal();
}
