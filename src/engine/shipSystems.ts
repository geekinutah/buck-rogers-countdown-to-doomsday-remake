import type { Character, ItemTemplate, ShipRecord, ShipWeaponSlot } from './types';
import type { ShipSubsystem } from './spaceCombatEngine';

export interface ShipUpgradeDef {
  id: string;
  name: string;
  desc: string;
  cost: number;
  subsystem: 'Hull' | 'Engines' | 'Weapons' | 'Sensors' | 'Fuel';
  bonusMax: number;
}

export interface ShipMountAmmoCapacity {
  weaponName: string;
  ammo: number;
  reloads: number;
}

export interface PersistentShipState {
  shipName: string;
  fuel: number;
  maxFuel: number;
  hullDamage: number;
  maxHull: number;
  installedUpgrades: string[];
  subsystemDamage: Record<ShipSubsystem, number>;
  mountAmmo?: Record<string, number>;
  mountReloads?: Record<string, number>;
  mountStatusDamage?: Record<string, number>;
  mountAmmoMax?: Record<string, ShipMountAmmoCapacity>;
  /** Exact OG 0x4C63 (19555): Ship onboard Med-Bay medical supply charges (0..10). */
  medSupplies?: number;
}

export const REFUEL_COST_PER_UNIT = 2;
export const REPAIR_COST_PER_POINT = 15;
export const AMMO_RESTOCK_COST_PER_ROUND = 10;
export const SHIP_MAX_MED_SUPPLIES = 10;
export const SHIP_MED_SUPPLY_COST = 2000; // Exact OG ECL6_B99 [470..474]: 2,000 CR per charge at Spaceport

export const REPAIRABLE_SHIP_SUBSYSTEMS: ReadonlyArray<ShipSubsystem> = [
  'Hull',
  'Control',
  'Engines',
  'Sensors',
  'Life Support',
  'Weapons',
];

const DEFAULT_PARTY_MOUNT_CAPACITIES: Readonly<Record<string, ShipMountAmmoCapacity>> = {
  '0:K-cannon': { weaponName: 'K-cannon', ammo: 6, reloads: 5 },
  '1:Missile mount': { weaponName: 'Missile mount', ammo: 4, reloads: 7 },
};

const WEAPON_DEFAULT_CAPACITIES: Readonly<Record<number, { ammo: number; reloads: number }>> = {
  3: { ammo: 50, reloads: 4 },
  4: { ammo: 4, reloads: 7 },
  5: { ammo: 4, reloads: 6 },
  6: { ammo: 6, reloads: 5 },
  7: { ammo: 15, reloads: 5 },
  8: { ammo: 10, reloads: 6 },
};

const BASE_MAX_FUEL = 100;
const BASE_MAX_HULL = 600;

export function createDefaultSubsystemDamage(hullDamage = 0): Record<ShipSubsystem, number> {
  return {
    Hull: Math.max(0, Math.round(hullDamage)),
    Control: 0,
    Engines: 0,
    Sensors: 0,
    'Life Support': 0,
    Fuel: 0,
    Weapons: 0,
  };
}

export function getShipMountKey(w: Pick<ShipWeaponSlot, 'slot' | 'weaponName'>): string {
  return `${w.slot}:${w.weaponName}`;
}

function isFiniteAmmoWeapon(w: ShipWeaponSlot): boolean {
  return w.weaponId >= 3 || w.ammo > 0 || w.reloads > 0;
}

export function ensureShipSubsystemDamage(shipState: PersistentShipState): Record<ShipSubsystem, number> {
  if (!shipState.subsystemDamage) {
    shipState.subsystemDamage = createDefaultSubsystemDamage(shipState.hullDamage);
  } else {
    for (const sub of REPAIRABLE_SHIP_SUBSYSTEMS) {
      if (typeof shipState.subsystemDamage[sub] !== 'number' || Number.isNaN(shipState.subsystemDamage[sub])) {
        shipState.subsystemDamage[sub] = sub === 'Hull' ? Math.max(0, Math.round(shipState.hullDamage)) : 0;
      } else {
        shipState.subsystemDamage[sub] = Math.max(0, Math.round(shipState.subsystemDamage[sub]));
      }
    }
    if (typeof shipState.subsystemDamage.Fuel !== 'number') {
      shipState.subsystemDamage.Fuel = 0;
    }
  }
  // Keep hullDamage synced to subsystemDamage.Hull for backward compatibility
  shipState.hullDamage = shipState.subsystemDamage.Hull;
  return shipState.subsystemDamage;
}

export function getShipSubsystemDamage(shipState: PersistentShipState): Record<ShipSubsystem, number> {
  return ensureShipSubsystemDamage(shipState);
}

export function getTotalShipSubsystemDamage(shipState: PersistentShipState): number {
  const dmg = ensureShipSubsystemDamage(shipState);
  return REPAIRABLE_SHIP_SUBSYSTEMS.reduce((sum, sub) => sum + Math.max(0, Math.round(dmg[sub] ?? 0)), 0);
}

export function repairShipSubsystems(
  shipState: PersistentShipState,
  maxPoints?: number
): { repairedPoints: number; bySubsystem: Partial<Record<ShipSubsystem, number>> } {
  const dmg = ensureShipSubsystemDamage(shipState);
  const totalDmg = getTotalShipSubsystemDamage(shipState);
  if (totalDmg <= 0) {
    return { repairedPoints: 0, bySubsystem: {} };
  }

  let budget = maxPoints === undefined ? totalDmg : Math.max(0, Math.floor(maxPoints));
  let repairedPoints = 0;
  const bySubsystem: Partial<Record<ShipSubsystem, number>> = {};

  // Priority repair order: Life Support -> Hull -> Control -> Engines -> Sensors -> Weapons
  const order: ShipSubsystem[] = ['Life Support', 'Hull', 'Control', 'Engines', 'Sensors', 'Weapons'];
  for (const sub of order) {
    if (budget <= 0) break;
    const cur = Math.max(0, Math.round(dmg[sub] ?? 0));
    if (cur <= 0) continue;
    const fix = Math.min(cur, budget);
    dmg[sub] = cur - fix;
    budget -= fix;
    repairedPoints += fix;
    bySubsystem[sub] = fix;
  }

  shipState.hullDamage = dmg.Hull;

  if ((dmg.Weapons ?? 0) === 0) {
    shipState.mountStatusDamage = {};
  } else if (shipState.mountStatusDamage && (bySubsystem.Weapons ?? 0) > 0) {
    let reduce = bySubsystem.Weapons ?? 0;
    for (const key of Object.keys(shipState.mountStatusDamage)) {
      if (reduce <= 0) break;
      const cur = Math.max(0, Math.round(shipState.mountStatusDamage[key] ?? 0));
      const fix = Math.min(cur, reduce);
      shipState.mountStatusDamage[key] = cur - fix;
      reduce -= fix;
    }
  }

  return { repairedPoints, bySubsystem };
}

export interface ShipMountAmmoStatus {
  key: string;
  weaponName: string;
  curAmmo: number;
  maxAmmo: number;
  curReloads: number;
  maxReloads: number;
  missingRounds: number;
  cost: number;
}

export interface ShipAmmoRestockSummary {
  mounts: ShipMountAmmoStatus[];
  totalMissingRounds: number;
  totalCost: number;
}

export function getShipAmmoRestockSummary(shipState: PersistentShipState): ShipAmmoRestockSummary {
  const capacities: Record<string, ShipMountAmmoCapacity> =
    shipState.mountAmmoMax && Object.keys(shipState.mountAmmoMax).length > 0
      ? shipState.mountAmmoMax
      : { ...DEFAULT_PARTY_MOUNT_CAPACITIES };

  const mounts: ShipMountAmmoStatus[] = [];
  let totalMissingRounds = 0;

  for (const [key, cap] of Object.entries(capacities)) {
    const maxAmmo = Math.max(1, Math.round(cap.ammo));
    const maxReloads = Math.max(0, Math.round(cap.reloads));
    const curAmmo =
      shipState.mountAmmo && typeof shipState.mountAmmo[key] === 'number'
        ? Math.max(0, Math.min(maxAmmo, Math.round(shipState.mountAmmo[key])))
        : maxAmmo;
    const curReloads =
      shipState.mountReloads && typeof shipState.mountReloads[key] === 'number'
        ? Math.max(0, Math.min(maxReloads, Math.round(shipState.mountReloads[key])))
        : maxReloads;

    const missingChamber = Math.max(0, maxAmmo - curAmmo);
    const missingMags = Math.max(0, maxReloads - curReloads);
    const missingRounds = missingChamber + missingMags * maxAmmo;
    const cost = missingRounds * AMMO_RESTOCK_COST_PER_ROUND;
    totalMissingRounds += missingRounds;

    mounts.push({
      key,
      weaponName: cap.weaponName,
      curAmmo,
      maxAmmo,
      curReloads,
      maxReloads,
      missingRounds,
      cost,
    });
  }

  return {
    mounts,
    totalMissingRounds,
    totalCost: totalMissingRounds * AMMO_RESTOCK_COST_PER_ROUND,
  };
}

export function restockShipAmmo(shipState: PersistentShipState): number {
  const summary = getShipAmmoRestockSummary(shipState);
  if (summary.totalMissingRounds <= 0) return 0;

  shipState.mountAmmo = shipState.mountAmmo ?? {};
  shipState.mountReloads = shipState.mountReloads ?? {};

  for (const m of summary.mounts) {
    shipState.mountAmmo[m.key] = m.maxAmmo;
    shipState.mountReloads[m.key] = m.maxReloads;
  }

  return summary.totalMissingRounds;
}

export const SHIP_UPGRADES: ShipUpgradeDef[] = [
  {
    id: 'mk2_laser_turret_array',
    name: 'MK-II Laser Turret Array',
    desc: 'Upgraded twin-linked emitter capacitors (+2 Weapon mount durability & +4 Gunnery).',
    cost: 1200,
    subsystem: 'Weapons',
    bonusMax: 2,
  },
  {
    id: 'reinforced_titanium_plating',
    name: 'Reinforced Titanium Plating',
    desc: 'Layered ceramic-titanium orbital armor bulkheads (+200 Max Hull integrity).',
    cost: 950,
    subsystem: 'Hull',
    bonusMax: 200,
  },
  {
    id: 'overclocked_plasma_thrusters',
    name: 'Overclocked Plasma Thrusters',
    desc: 'High-thrust magnetic nozzles for interception & pursuit (+150 Max Engines & +1 Speed).',
    cost: 850,
    subsystem: 'Engines',
    bonusMax: 150,
  },
  {
    id: 'deep_space_aux_fuel_tanks',
    name: 'Deep-Space Aux Fuel Tanks',
    desc: 'Pressurized external reaction-mass pods for extended inner/outer jumps (+50 Max Fuel).',
    cost: 650,
    subsystem: 'Fuel',
    bonusMax: 50,
  },
  {
    id: 'tactical_targeting_array',
    name: 'Tactical Targeting Array',
    desc: 'Long-range fire-control lidar & lock computer (+100 Max Sensors & +5 Gunnery).',
    cost: 750,
    subsystem: 'Sensors',
    bonusMax: 100,
  },
];

export function createInitialShipState(): PersistentShipState {
  return {
    shipName: 'Maelstrom Rider',
    fuel: BASE_MAX_FUEL,
    maxFuel: BASE_MAX_FUEL,
    hullDamage: 0,
    maxHull: BASE_MAX_HULL,
    installedUpgrades: [],
    subsystemDamage: createDefaultSubsystemDamage(0),
    mountAmmo: {},
    mountReloads: {},
    mountStatusDamage: {},
    medSupplies: SHIP_MAX_MED_SUPPLIES,
  };
}

/** Exact OG 0x4C63: returns current ship onboard Med-Bay supply count (0..10; defaults to 10 on older saves). */
export function getShipMedSupplies(shipState: PersistentShipState): number {
  if (typeof shipState.medSupplies !== 'number' || Number.isNaN(shipState.medSupplies)) {
    shipState.medSupplies = SHIP_MAX_MED_SUPPLIES;
  }
  return Math.max(0, Math.min(SHIP_MAX_MED_SUPPLIES, Math.floor(shipState.medSupplies)));
}

/**
 * Exact OG ECL2_B34 [37..55, 705..716] Ship Onboard Med-Bay treatment:
 * - Consumes 1 ship medical supply (0x4C63 -= 1)
 * - Restores any living party member (including Comatose, Unconscious, Dying, Poisoned) to Okay + full HP
 * - Skips Dead (3) and already-healthy operatives
 */
export function useShipMedBay(
  shipState: PersistentShipState,
  target: Character
): { treated: boolean; remaining: number; log: string } {
  const cur = getShipMedSupplies(shipState);
  if (cur <= 0) {
    return {
      treated: false,
      remaining: 0,
      log: 'Ship Med-Bay out of medical supplies (0/10) — restock at Salvation Port or Spaceport!',
    };
  }
  if (target.status === 'Dead') {
    return {
      treated: false,
      remaining: cur,
      log: `${target.name} is Dead — beyond onboard Med-Bay aid.`,
    };
  }
  if (target.status === 'Okay' && target.hpCurrent >= target.hpMax && target.effects.length === 0) {
    return {
      treated: false,
      remaining: cur,
      log: `${target.name} is already at full health (${target.hpCurrent}/${target.hpMax}).`,
    };
  }
  const next = cur - 1;
  shipState.medSupplies = next;
  const prevStatus = target.status;
  target.status = 'Okay';
  target.hpCurrent = target.hpMax;
  target.negativeHp = 0;
  target.effects = [];
  return {
    treated: true,
    remaining: next,
    log: `Ship Med-Bay treated ${target.name}${prevStatus !== 'Okay' ? ` (${prevStatus} → Okay)` : ''} to ${target.hpMax}/${target.hpMax} HP (${next}/${SHIP_MAX_MED_SUPPLIES} med supplies left).`,
  };
}

/** Exact OG ECL1_B17 [455]: Salvation Station Port refills ship Med-Bay supplies to 10/10 for free. */
export function restockShipMedSuppliesFree(shipState: PersistentShipState): number {
  const cur = getShipMedSupplies(shipState);
  const added = Math.max(0, SHIP_MAX_MED_SUPPLIES - cur);
  shipState.medSupplies = SHIP_MAX_MED_SUPPLIES;
  return added;
}

/** Exact OG ECL6_B99 [465..474]: Spaceport Drydock sells +1 ship Med-Bay charge for 2,000 CR (up to 10/10). */
export function buyShipMedSupplyUnit(
  shipState: PersistentShipState,
  party: Character[]
): { bought: boolean; remaining: number; log: string } {
  const cur = getShipMedSupplies(shipState);
  if (cur >= SHIP_MAX_MED_SUPPLIES) {
    return {
      bought: false,
      remaining: cur,
      log: `Ship Med-Bay supplies already full (${cur}/${SHIP_MAX_MED_SUPPLIES}).`,
    };
  }
  if (!deductSquadCredits(party, SHIP_MED_SUPPLY_COST)) {
    return {
      bought: false,
      remaining: cur,
      log: `Need ${SHIP_MED_SUPPLY_COST.toLocaleString()} CR to purchase 1 ship medical supply.`,
    };
  }
  const next = cur + 1;
  shipState.medSupplies = next;
  return {
    bought: true,
    remaining: next,
    log: `Loaded +1 Ship Med-Bay supply (${next}/${SHIP_MAX_MED_SUPPLIES}, -${SHIP_MED_SUPPLY_COST.toLocaleString()} CR).`,
  };
}

function normalizePlanetId(planet: string): string {
  const key = (planet || '').trim().toLowerCase();
  if (key === 'salvation' || key === 'salvation_hub' || key === 'salvation_station') {
    return 'earth';
  }
  return key;
}

const TRANSIT_FUEL_MATRIX: Record<string, number> = {
  'earth:derelict': 6,
  'earth:spaceport': 6,
  'earth:asteroid': 10,
  'earth:mars': 14,
  'earth:venus': 14,
  'earth:mercury': 20,
  'derelict:spaceport': 6,
  'derelict:asteroid': 10,
  'derelict:mars': 14,
  'derelict:venus': 14,
  'derelict:mercury': 20,
  'spaceport:asteroid': 10,
  'spaceport:mars': 12,
  'spaceport:venus': 12,
  'spaceport:mercury': 18,
  'asteroid:mars': 10,
  'asteroid:venus': 18,
  'asteroid:mercury': 22,
  'mars:venus': 16,
  'mars:mercury': 20,
  'venus:mercury': 12,
};

export function getTransitFuelCost(fromPlanet: string, toPlanet: string): number {
  const from = normalizePlanetId(fromPlanet);
  const to = normalizePlanetId(toPlanet);
  if (!from || !to || from === to) return 0;

  const direct = TRANSIT_FUEL_MATRIX[`${from}:${to}`] ?? TRANSIT_FUEL_MATRIX[`${to}:${from}`];
  if (typeof direct === 'number') return direct;

  if (to === 'spaceport' || from === 'spaceport') return 6;
  if (to === 'mercury' || from === 'mercury') return 20;
  return 12;
}

function cloneShipRecord(ship: ShipRecord): ShipRecord {
  return {
    ...ship,
    systems: Object.fromEntries(
      Object.entries(ship.systems).map(([k, v]) => [k, { ...v }])
    ),
    weapons: ship.weapons.map((w) => ({ ...w })),
  };
}

export function applyShipStateToSpaceCombat(
  shipState: PersistentShipState,
  partyShip: ShipRecord
): ShipRecord {
  const cloned = cloneShipRecord(partyShip);
  if (shipState.shipName) {
    cloned.name = shipState.shipName;
  }

  let fuelUpgradeBonus = 0;

  for (const upgId of shipState.installedUpgrades) {
    const def = SHIP_UPGRADES.find((u) => u.id === upgId);
    if (!def) continue;

    if (def.subsystem === 'Weapons') {
      for (const w of cloned.weapons) {
        w.maxStatus += def.bonusMax;
        w.status += def.bonusMax;
      }
      cloned.gunneryValue += 4;
      if (cloned.systems['Weapons']) {
        cloned.systems['Weapons'].max += def.bonusMax;
        cloned.systems['Weapons'].current += def.bonusMax;
      }
    } else if (def.subsystem === 'Fuel') {
      fuelUpgradeBonus += def.bonusMax;
    } else {
      const sys = cloned.systems[def.subsystem];
      if (sys) {
        sys.max += def.bonusMax;
        sys.current += def.bonusMax;
      }
      if (def.subsystem === 'Engines') {
        cloned.baseSpeed += 1;
      } else if (def.subsystem === 'Sensors') {
        cloned.gunneryValue += 5;
      }
    }
  }

  const effectiveMaxFuel = Math.max(shipState.maxFuel, BASE_MAX_FUEL + fuelUpgradeBonus);
  cloned.systems['Fuel'] = {
    max: effectiveMaxFuel,
    current: Math.max(0, Math.min(effectiveMaxFuel, Math.round(shipState.fuel))),
  };

  // Ensure subsystemDamage is initialized and synced with hullDamage
  const subDmg = ensureShipSubsystemDamage(shipState);
  const directSystems: ShipSubsystem[] = ['Hull', 'Control', 'Engines', 'Sensors', 'Life Support'];
  for (const sub of directSystems) {
    const sys = cloned.systems[sub];
    if (!sys) continue;
    const damage = Math.max(0, Math.round(subDmg[sub] ?? 0));
    sys.current = Math.max(0, sys.max - damage);
  }

  // Apply persistent Weapons mount damage
  let remainingWeaponDmg = Math.max(0, Math.round(subDmg.Weapons ?? 0));
  if (cloned.systems['Weapons'] && remainingWeaponDmg > 0) {
    cloned.systems['Weapons'].current = Math.max(0, cloned.systems['Weapons'].max - remainingWeaponDmg);
  }
  if (remainingWeaponDmg > 0) {
    const perSlot = shipState.mountStatusDamage;
    if (perSlot && Object.keys(perSlot).length > 0) {
      for (const w of cloned.weapons) {
        if (remainingWeaponDmg <= 0) break;
        const key = getShipMountKey(w);
        const slotDmg = Math.min(remainingWeaponDmg, Math.max(0, Math.round(perSlot[key] ?? 0)));
        if (slotDmg > 0) {
          const applied = Math.min(w.status, slotDmg);
          w.status -= applied;
          remainingWeaponDmg -= applied;
        }
      }
    }
    // Distribute any leftover weapon damage if per-slot map was absent/partial
    for (const w of cloned.weapons) {
      if (remainingWeaponDmg <= 0) break;
      const applied = Math.min(w.status, remainingWeaponDmg);
      w.status -= applied;
      remainingWeaponDmg -= applied;
    }
  }

  // Record finite-ammo capacities and apply persisted mount ammo/reloads
  shipState.mountAmmoMax = shipState.mountAmmoMax ?? {};
  for (const w of cloned.weapons) {
    if (!isFiniteAmmoWeapon(w)) continue;
    const key = getShipMountKey(w);
    const maxAmmo = Math.max(1, w.ammo);
    const maxReloads = Math.max(0, w.reloads);
    shipState.mountAmmoMax[key] = {
      weaponName: w.weaponName,
      ammo: maxAmmo,
      reloads: maxReloads,
    };
    if (shipState.mountAmmo && typeof shipState.mountAmmo[key] === 'number') {
      w.ammo = Math.max(0, Math.min(maxAmmo, Math.round(shipState.mountAmmo[key])));
    }
    if (shipState.mountReloads && typeof shipState.mountReloads[key] === 'number') {
      w.reloads = Math.max(0, Math.min(maxReloads, Math.round(shipState.mountReloads[key])));
    }
  }

  return cloned;
}

export function syncShipStateFromSpaceCombat(
  shipState: PersistentShipState,
  partyShip: ShipRecord
): void {
  const subDmg = ensureShipSubsystemDamage(shipState);

  const directSystems: ShipSubsystem[] = ['Hull', 'Control', 'Engines', 'Sensors', 'Life Support'];
  for (const sub of directSystems) {
    const sys = partyShip.systems[sub];
    if (!sys) continue;
    subDmg[sub] = Math.max(0, Math.min(sys.max, Math.round(sys.max - sys.current)));
  }

  const hullSys = partyShip.systems['Hull'];
  if (hullSys) {
    shipState.maxHull = hullSys.max;
    shipState.hullDamage = subDmg.Hull;
  }

  const fuelSys = partyShip.systems['Fuel'];
  if (fuelSys) {
    shipState.maxFuel = Math.max(shipState.maxFuel, fuelSys.max);
    shipState.fuel = Math.max(0, Math.min(shipState.maxFuel, Math.round(fuelSys.current)));
  }

  // Persist weapon mount durability damage and remaining finite ammo/reloads
  shipState.mountAmmo = shipState.mountAmmo ?? {};
  shipState.mountReloads = shipState.mountReloads ?? {};
  shipState.mountStatusDamage = {};
  shipState.mountAmmoMax = shipState.mountAmmoMax ?? {};

  let totalWeaponDamage = 0;
  for (const w of partyShip.weapons) {
    const key = getShipMountKey(w);
    const wDmg = Math.max(0, Math.round(w.maxStatus - w.status));
    if (wDmg > 0) {
      shipState.mountStatusDamage[key] = wDmg;
      totalWeaponDamage += wDmg;
    }

    if (isFiniteAmmoWeapon(w) || key in shipState.mountAmmoMax || key in shipState.mountAmmo) {
      shipState.mountAmmo[key] = Math.max(0, Math.round(w.ammo));
      shipState.mountReloads[key] = Math.max(0, Math.round(w.reloads));
      if (!shipState.mountAmmoMax[key]) {
        const defCap = WEAPON_DEFAULT_CAPACITIES[w.weaponId];
        shipState.mountAmmoMax[key] = {
          weaponName: w.weaponName,
          ammo: Math.max(w.ammo, defCap?.ammo ?? Math.max(1, w.ammo)),
          reloads: Math.max(w.reloads, defCap?.reloads ?? w.reloads),
        };
      }
    }
  }

  subDmg.Weapons = totalWeaponDamage;
}

const INTERCEPT_ZONES: Record<string, { enemyIndices: number[]; warningTitle: string }> = {
  asteroid: {
    enemyIndices: [0, 3],
    warningTitle: 'BELT RAIDER INTERCEPT — HOSTILE SENSOR LOCK',
  },
  mars: {
    enemyIndices: [0, 1, 3],
    warningTitle: 'MARTIAN ORBITAL PATROL INTERCEPT',
  },
  venus: {
    enemyIndices: [1, 3, 4, 2],
    warningTitle: 'VENUSIAN CORRIDOR CRUISER INTERCEPT',
  },
  mercury: {
    enemyIndices: [1, 4, 2],
    warningTitle: 'INNER-SYSTEM BLOCKADE WARSHIP INTERCEPT',
  },
};

export function rollTransitIntercept(
  fromPlanet: string,
  toPlanet: string
): { intercepted: boolean; enemyShipIndex: number; warningTitle: string } {
  const from = normalizePlanetId(fromPlanet);
  const to = normalizePlanetId(toPlanet);

  // Never intercept on same-planet hops or when docking at Earth / Salvation / Spaceport
  if (!to || from === to || to === 'earth' || to === 'spaceport' || to === 'derelict') {
    return { intercepted: false, enemyShipIndex: 0, warningTitle: '' };
  }

  const zone = INTERCEPT_ZONES[to];
  if (!zone) {
    return { intercepted: false, enemyShipIndex: 0, warningTitle: '' };
  }

  const INTERCEPT_CHANCE = 0.22;
  if (Math.random() >= INTERCEPT_CHANCE) {
    return { intercepted: false, enemyShipIndex: 0, warningTitle: '' };
  }

  const enemyShipIndex = zone.enemyIndices[Math.floor(Math.random() * zone.enemyIndices.length)];
  return {
    intercepted: true,
    enemyShipIndex,
    warningTitle: zone.warningTitle,
  };
}

export interface ArmorySupplyEntry {
  id: string;
  name: string;
  desc: string;
  price: number;
  item: ItemTemplate;
}

const ARMORY_SUPPLY_CATALOG: ReadonlyArray<ArmorySupplyEntry> = [
  {
    id: 'supply_antidote_vial',
    name: 'Poison Antidote',
    desc: 'Broad-spectrum antitoxin (OG itemType 31) — cures Poisoned operatives during post-combat recovery.',
    price: 400,
    item: {
      id: 31,
      itemType: 31,
      name: 'Poison Antidote',
      displayName: 'Poison Antidote',
      nameIds: [0, 0, 31],
      plus: 0,
      saveBonus: 0,
      flags: 32,
      readied: false,
      notTreasure: false,
      ammoClip: false,
      weight: 0,
      quantity: 1,
      value: 400,
      special: [0, 0, 0],
    },
  },
  {
    id: 'supply_frag_grenade',
    name: 'Explosive Grenade',
    desc: 'High-explosive fragmentation charge (OG itemType 33, 4d10 area blast).',
    price: 50,
    item: {
      id: 33,
      itemType: 33,
      name: 'Explosive Grenade',
      displayName: 'Explosive Grenade',
      nameIds: [0, 0, 33],
      plus: 0,
      saveBonus: 0,
      flags: 32,
      readied: false,
      notTreasure: false,
      ammoClip: false,
      weight: 1,
      quantity: 1,
      value: 50,
      special: [0, 0, 0],
    },
  },
  {
    id: 'supply_chaff_grenade',
    name: 'Chaff Grenade',
    desc: 'Radar-foil tactical cloud (OG itemType 37) — deflects hostile rocket fire.',
    price: 50,
    item: {
      id: 37,
      itemType: 37,
      name: 'Chaff Grenade',
      displayName: 'Chaff Grenade',
      nameIds: [0, 0, 37],
      plus: 0,
      saveBonus: 0,
      flags: 32,
      readied: false,
      notTreasure: false,
      ammoClip: false,
      weight: 1,
      quantity: 1,
      value: 50,
      special: [0, 0, 0],
    },
  },
  {
    id: 'supply_aerosol_mist',
    name: 'Aerosol Mist Grenade',
    desc: 'Prism-dispersion smoke canister (OG itemType 38) — blocks hostile laser beams.',
    price: 50,
    item: {
      id: 38,
      itemType: 38,
      name: 'Aerosol Mist Grenade',
      displayName: 'Aerosol Mist Grenade',
      nameIds: [0, 0, 38],
      plus: 0,
      saveBonus: 0,
      flags: 32,
      readied: false,
      notTreasure: false,
      ammoClip: false,
      weight: 1,
      quantity: 1,
      value: 50,
      special: [0, 0, 0],
    },
  },
];

export function getArmorySupplies(): Array<{
  id: string;
  name: string;
  desc: string;
  price: number;
  item: ItemTemplate;
}> {
  return ARMORY_SUPPLY_CATALOG.map((entry) => ({
    ...entry,
    item: {
      ...entry.item,
      nameIds: [...entry.item.nameIds],
      special: [...entry.item.special],
    },
  }));
}

export function sellCharacterItem(
  ch: Character,
  invIndex: number
): { soldName: string; creditsGained: number } | null {
  if (!Array.isArray(ch.inventory) || invIndex < 0 || invIndex >= ch.inventory.length) {
    return null;
  }
  const candidate = ch.inventory[invIndex];
  // Exact OG gear.cpp:102, 205-210: readied items cannot be sold until unreadied, and sell price is floor(value / 2) with NO minimum floor!
  if (!candidate || candidate.readied) {
    return null;
  }
  const [it] = ch.inventory.splice(invIndex, 1);
  if (!it) return null;

  const unitSell = Math.floor(Math.max(0, it.value || 0) * 0.5);
  const stackMult = !it.ammoClip && (it.quantity || 1) > 1 ? Math.floor(it.quantity) : 1;
  const creditsGained = unitSell * stackMult;
  ch.credits = Math.max(0, ch.credits || 0) + creditsGained;
  return {
    soldName: it.displayName || it.name,
    creditsGained,
  };
}

export function getSquadTotalCredits(party: Character[]): number {
  return party.reduce((sum, ch) => sum + Math.max(0, Math.floor(ch.credits || 0)), 0);
}

export function deductSquadCredits(party: Character[], amount: number): boolean {
  const cost = Math.max(0, Math.floor(amount));
  if (cost === 0) return true;
  if (getSquadTotalCredits(party) < cost) return false;

  let remaining = cost;
  const ordered = [...party].sort((a, b) => (b.credits || 0) - (a.credits || 0));
  for (const ch of ordered) {
    if (remaining <= 0) break;
    const avail = Math.max(0, Math.floor(ch.credits || 0));
    const take = Math.min(avail, remaining);
    ch.credits = avail - take;
    remaining -= take;
  }
  return true;
}
