import type { Character, RulesData, ShipRecord, ShipWeaponSlot } from './types';
import {
  abilityLookup,
  clamp,
  evaluateSkillCheck,
  getSkillTotal,
  rollDice,
  rollSavingThrow,
} from './rulesEngine';

export type ShipSubsystem =
  | 'Hull'
  | 'Sensors'
  | 'Control'
  | 'Life Support'
  | 'Fuel'
  | 'Engines'
  | 'Weapons';

export type SpaceStationRole = 'helm' | 'gunner' | 'sensors' | 'engineering' | 'medical';

export type SpaceCrewStations = Record<SpaceStationRole, string | null>;

export interface SpaceCrewProfile {
  uid: string;
  name: string;
  careerId: number;
  pilotSkill: number;
  gunneryScore: number;
  sensorSkill: number;
  engineeringSkill: number;
  medicalSkill: number;
}

export interface ShipRepairEntry {
  engineerName: string;
  subsystem: ShipSubsystem;
  pointsRepaired: number;
}

export interface SpaceCombatLog {
  text: string;
  tone: 'info' | 'hit' | 'miss' | 'hazard' | 'victory';
}

export interface SpaceCombatState {
  partyShip: ShipRecord;
  enemyShip: ShipRecord | null; // T1-04: nullable and safely guarded
  partyRef?: Character[];
  range: number; // 0=Ramming, 1-2=Short, 3-4=Medium, 5-6=Long, 7-8=Extreme, >8=Escaped
  round: number;
  targetSubsystem: ShipSubsystem;
  partyBoosts: number;
  enemyBoosts: number;
  enemyRetreating: boolean;
  scannedEnemy: boolean;
  sensorsBlinded: boolean;
  sensorLockBonus: number;
  helmSpeedBonus: number;
  helmEvasionBonus: number;
  pilotUid: string | null;
  crewStations: SpaceCrewStations;
  crewProfiles: Record<string, SpaceCrewProfile>;
  actedRolesThisRound: SpaceStationRole[];
  enemyWonInitiative?: boolean;
  juryRigUsedSubsystems: ShipSubsystem[];
  juryRigTempBonus: Partial<Record<ShipSubsystem, number>>;
  juryRigWeaponBonuses?: Record<number, number>;
  enemyXpReward: number;
  outcome: 'ongoing' | 'victory' | 'boarded' | 'escaped' | 'defeat';
  log: SpaceCombatLog[];
}

const DEFAULT_ENEMY_XP_TABLE: ReadonlyArray<number> = [300, 3000, 12600, 2500, 4600];

// Tracks active combat state per cloned partyShip so 3-arg runPostSpaceShipRepair auto-reverts temp Jury-Rig
const shipToCombatState = new WeakMap<ShipRecord, SpaceCombatState>();

function cloneShip(s: ShipRecord): ShipRecord {
  return {
    ...s,
    systems: Object.fromEntries(
      Object.entries(s.systems).map(([k, v]) => [k, { ...v }])
    ),
    weapons: s.weapons.map((w) => ({ ...w })),
  };
}

export function getRangeBandName(range: number): string {
  if (range <= 0) return 'RAMMING (0)';
  if (range <= 2) return `SHORT (${range})`;
  if (range <= 4) return `MEDIUM (${range})`;
  if (range <= 6) return `LONG (${range})`;
  if (range <= 8) return `EXTREME (${range})`;
  return 'ESCAPED';
}

export function computeShipSpeed(ship: ShipRecord, boosts: number): number {
  const ctrl = ship.systems['Control']?.current ?? 0;
  const fuel = ship.systems['Fuel']?.current ?? 0;
  const eng = ship.systems['Engines']?.current ?? 0;
  const engMax = ship.systems['Engines']?.max ?? 1;
  const hull = ship.systems['Hull']?.current ?? 0;
  const hullMax = ship.systems['Hull']?.max ?? 1;

  if (ctrl <= 0 || fuel <= 0 || eng <= 0) return 0;
  let spd = ship.baseSpeed + boosts;
  if (hull < hullMax / 2) spd = Math.floor(spd / 2);
  if (eng < engMax / 4) spd -= 3;
  else if (eng < engMax / 2) spd -= 1;
  return Math.max(1, spd);
}

function isLivingOperative(c: Character): boolean {
  return (
    c.status !== 'Dead' &&
    c.status !== 'Comatose' &&
    c.status !== 'Unconscious' &&
    c.status !== 'Dying' &&
    c.hpCurrent > 0
  );
}

function isHealthyOperative(c: Character): boolean {
  return c.status === 'Okay' && c.hpCurrent > 0;
}

function resolveParty(state: SpaceCombatState, party?: Character[]): Character[] {
  return party ?? state.partyRef ?? [];
}

function computeEnemyShipXp(enemyShip: ShipRecord | null, rules?: RulesData): number {
  if (!enemyShip) return 0;
  const xpTable =
    rules?.spaceCombat?.enemyXp && rules.spaceCombat.enemyXp.length > 0
      ? rules.spaceCombat.enemyXp
      : DEFAULT_ENEMY_XP_TABLE;
  // Original SHIPS.DAX enemy blocks are 40..44 -> indices 0..4 (space_combat.cpp:1102-1104)
  const blockIdx = enemyShip.blockId - 40;
  if (blockIdx >= 0 && blockIdx < xpTable.length) {
    return xpTable[blockIdx];
  }
  if (enemyShip.shipType >= 0 && enemyShip.shipType < xpTable.length) {
    return xpTable[enemyShip.shipType];
  }
  return xpTable[0] ?? 300;
}

export function getSpaceCombatXpReward(rules: RulesData, state: SpaceCombatState): number {
  if (!state.enemyShip) return 0;
  if (state.outcome === 'escaped' || state.outcome === 'defeat') return 0;
  const xp = computeEnemyShipXp(state.enemyShip, rules);
  state.enemyXpReward = xp;
  return xp;
}

export interface BoardingDeckProfile {
  eclKey: 'ECL3_B52';
  /** Original ECL3_B52 v0x4c61 ship class index (1=Hubble, 2=Adder, 3=Mohave, 4=Flare, 5=Liberator) */
  shipClassIndex: 1 | 2 | 3 | 4 | 5;
  shipClassLabel: string;
  factionLabel: 'RAM' | 'PIRATE' | 'MERCURIAN';
  deckTitle: string;
  bridgeObjectiveLabel: string;
  /** Exact GEO 52 lift coordinates decoded from ECL3.DAX#52 tables 0x8b5d, 0x8b63, 0x8b69 */
  bridgeLift: { x: number; y: number };
  engLift: { x: number; y: number };
  /** Authentic OG ECL3.DAX#52 crew rosters (tables 0x8adb..0x8b29) */
  boardingTubeRoster: Array<{ id: number; count: number }>;
  airlockGuardsRoster: Array<{ id: number; count: number }>;
  bridgeCrewRoster: Array<{ id: number; count: number }>;
  engCrewRoster: Array<{ id: number; count: number }>;
  /** Legacy compatibility alias pointing to authentic bridge crew garrison */
  garrisonRoster: Array<{ id: number; count: number }>;
  prizeCredits: number;
  prizeXp: number;
  isHeavyCruiser: boolean;
}

/**
 * Maps each original SHIPS.DAX hostile hull class (blocks 40..44) onto authentic
 * ECL3_B52 (GEO 52) multi-section boarding geometry, faction crew rosters, and prize salvage:
 *   Block 40 Hubble    (RAM Scout Cruiser)        -> v0x4c61=1, Bridge (7,7),  Eng (12,3)
 *   Block 41 Adder     (RAM Medium Cruiser)       -> v0x4c61=2, Bridge (2,9),  Eng (12,12)
 *   Block 42 Mohave    (RAM Heavy Cruiser)        -> v0x4c61=3, Bridge (6,12), Eng (12,3)
 *   Block 43 Flare     (Pirate Medium Cruiser)    -> v0x4c61=4, Bridge (7,7),  Eng (12,12)
 *   Block 44 Liberator (Mercurian Medium Cruiser) -> v0x4c61=5, Bridge (2,9),  Eng (12,3)
 */
export function getBoardingDeckForShip(enemyShip: ShipRecord | null): BoardingDeckProfile {
  const name = enemyShip?.name?.trim() || 'Hostile Warship';
  const nameLower = name.toLowerCase();
  const typeLower = (enemyShip?.shipTypeName ?? '').toLowerCase();

  // Block 42: Mohave — RAM Heavy Cruiser (v0x4c61 = 3)
  if (
    enemyShip &&
    (enemyShip.blockId === 42 ||
      enemyShip.shipType >= 9 ||
      nameLower.includes('mohave') ||
      typeLower.includes('hv') ||
      typeLower.includes('heavy'))
  ) {
    const bridgeCrewRoster = [
      { id: 32, count: 2 }, // TERRINE LEADER
      { id: 23, count: 1 }, // RAM ASSAULT BOT
      { id: 30, count: 2 }, // RAM WARRIOR
    ];
    return {
      eclKey: 'ECL3_B52',
      shipClassIndex: 3,
      shipClassLabel: 'RAM HEAVY CRUISER',
      factionLabel: 'RAM',
      deckTitle: `RAM HEAVY CRUISER "${name.toUpperCase()}" — CAPITAL DECK`,
      bridgeObjectiveLabel: `Heavy Cruiser "${name}" Command Bridge`,
      bridgeLift: { x: 6, y: 12 },
      engLift: { x: 12, y: 3 },
      boardingTubeRoster: [
        { id: 30, count: 4 }, // RAM WARRIOR
        { id: 28, count: 1 }, // RAM H.S. ROBOT
      ],
      airlockGuardsRoster: [
        { id: 28, count: 2 }, // RAM H.S. ROBOT
        { id: 30, count: 3 }, // RAM WARRIOR
      ],
      bridgeCrewRoster,
      engCrewRoster: [
        { id: 29, count: 2 }, // RAM TECHNICIAN
        { id: 28, count: 2 }, // RAM H.S. ROBOT
        { id: 30, count: 2 }, // RAM WARRIOR
      ],
      garrisonRoster: bridgeCrewRoster,
      prizeCredits: 2500,
      prizeXp: 1200,
      isHeavyCruiser: true,
    };
  }

  // Block 43: Flare — Pirate Medium Cruiser (v0x4c61 = 4)
  if (enemyShip && (enemyShip.blockId === 43 || nameLower.includes('flare') || enemyShip.race === 1)) {
    const bridgeCrewRoster = [
      { id: 13, count: 2 }, // PIRATE LEADER
      { id: 12, count: 3 }, // PIRATE WARRIOR
    ];
    return {
      eclKey: 'ECL3_B52',
      shipClassIndex: 4,
      shipClassLabel: 'PIRATE MEDIUM CRUISER',
      factionLabel: 'PIRATE',
      deckTitle: `PIRATE CRUISER "${name.toUpperCase()}" — COMMAND DECK`,
      bridgeObjectiveLabel: `Pirate Cruiser "${name}" Bridge`,
      bridgeLift: { x: 7, y: 7 },
      engLift: { x: 12, y: 12 },
      boardingTubeRoster: [
        { id: 13, count: 1 }, // PIRATE LEADER
        { id: 12, count: 3 }, // PIRATE WARRIOR
      ],
      airlockGuardsRoster: [
        { id: 14, count: 1 }, // P. COMBAT ROBOT
        { id: 12, count: 3 }, // PIRATE WARRIOR
      ],
      bridgeCrewRoster,
      engCrewRoster: [{ id: 12, count: 4 }], // PIRATE WARRIOR
      garrisonRoster: bridgeCrewRoster,
      prizeCredits: 1250,
      prizeXp: 800,
      isHeavyCruiser: false,
    };
  }

  // Block 44: Liberator — Mercurian Medium Cruiser (v0x4c61 = 5)
  if (enemyShip && (enemyShip.blockId === 44 || nameLower.includes('liberator') || enemyShip.race === 4)) {
    const bridgeCrewRoster = [
      { id: 7, count: 2 }, // MER. LEADER
      { id: 45, count: 3 }, // MER. WARRIOR
    ];
    return {
      eclKey: 'ECL3_B52',
      shipClassIndex: 5,
      shipClassLabel: 'MERCURIAN MEDIUM CRUISER',
      factionLabel: 'MERCURIAN',
      deckTitle: `MERCURIAN CRUISER "${name.toUpperCase()}" — COMMAND DECK`,
      bridgeObjectiveLabel: `Mercurian Cruiser "${name}" Bridge`,
      bridgeLift: { x: 2, y: 9 },
      engLift: { x: 12, y: 3 },
      boardingTubeRoster: [
        { id: 7, count: 1 }, // MER. LEADER
        { id: 45, count: 3 }, // MER. WARRIOR
      ],
      airlockGuardsRoster: [
        { id: 28, count: 2 }, // RAM H.S. ROBOT
        { id: 45, count: 2 }, // MER. WARRIOR
      ],
      bridgeCrewRoster,
      engCrewRoster: [
        { id: 8, count: 2 }, // MER. TECHNICIAN
        { id: 45, count: 2 }, // MER. WARRIOR
      ],
      garrisonRoster: bridgeCrewRoster,
      prizeCredits: 1600,
      prizeXp: 950,
      isHeavyCruiser: false,
    };
  }

  // Block 41: Adder — RAM Medium Cruiser (v0x4c61 = 2)
  if (
    enemyShip &&
    (enemyShip.blockId === 41 ||
      enemyShip.shipType === 6 ||
      nameLower.includes('adder') ||
      typeLower.includes('md') ||
      typeLower.includes('medium'))
  ) {
    const bridgeCrewRoster = [
      { id: 32, count: 2 }, // TERRINE LEADER
      { id: 30, count: 2 }, // RAM WARRIOR
    ];
    return {
      eclKey: 'ECL3_B52',
      shipClassIndex: 2,
      shipClassLabel: 'RAM MEDIUM CRUISER',
      factionLabel: 'RAM',
      deckTitle: `RAM MEDIUM CRUISER "${name.toUpperCase()}" — COMMAND DECK`,
      bridgeObjectiveLabel: `Medium Cruiser "${name}" Bridge`,
      bridgeLift: { x: 2, y: 9 },
      engLift: { x: 12, y: 12 },
      boardingTubeRoster: [{ id: 30, count: 4 }], // RAM WARRIOR
      airlockGuardsRoster: [
        { id: 28, count: 2 }, // RAM H.S. ROBOT
        { id: 30, count: 2 }, // RAM WARRIOR
      ],
      bridgeCrewRoster,
      engCrewRoster: [
        { id: 29, count: 2 }, // RAM TECHNICIAN
        { id: 30, count: 3 }, // RAM WARRIOR
      ],
      garrisonRoster: bridgeCrewRoster,
      prizeCredits: 1100,
      prizeXp: 750,
      isHeavyCruiser: false,
    };
  }

  // Block 40: Hubble — RAM Scout Cruiser (v0x4c61 = 1)
  const bridgeCrewRoster = [
    { id: 32, count: 1 }, // TERRINE LEADER
    { id: 30, count: 2 }, // RAM WARRIOR
  ];
  return {
    eclKey: 'ECL3_B52',
    shipClassIndex: 1,
    shipClassLabel: 'RAM SCOUT CRUISER',
    factionLabel: 'RAM',
    deckTitle: `RAM SCOUT CRUISER "${name.toUpperCase()}" — FORWARD DECK`,
    bridgeObjectiveLabel: `Scout Cruiser "${name}" Bridge Control`,
    bridgeLift: { x: 7, y: 7 },
    engLift: { x: 12, y: 3 },
    boardingTubeRoster: [{ id: 30, count: 3 }], // RAM WARRIOR
    airlockGuardsRoster: [
      { id: 28, count: 1 }, // RAM H.S. ROBOT
      { id: 30, count: 2 }, // RAM WARRIOR
    ],
    bridgeCrewRoster,
    engCrewRoster: [
      { id: 29, count: 2 }, // RAM TECHNICIAN
      { id: 30, count: 2 }, // RAM WARRIOR
    ],
    garrisonRoster: bridgeCrewRoster,
    prizeCredits: 600,
    prizeXp: 450,
    isHeavyCruiser: false,
  };
}

function syncSensorsBlinded(state: SpaceCombatState, emitLog = true): boolean {
  const blinded = (state.partyShip.systems['Sensors']?.current ?? 0) <= 0;
  if (blinded && !state.sensorsBlinded) {
    state.scannedEnemy = false;
    state.sensorLockBonus = 0;
    if (emitLog) {
      state.log.push({
        text: 'SENSORS OFFLINE! Enemy telemetry blinded & targeting lock lost until Sensors are patched!',
        tone: 'hazard',
      });
    }
  } else if (!blinded && state.sensorsBlinded) {
    if (emitLog) {
      state.log.push({
        text: 'SENSORS RESTORED! Tactical telemetry back online.',
        tone: 'info',
      });
    }
  }
  state.sensorsBlinded = blinded;
  return blinded;
}

function toSignedByte(v: number): number {
  return v > 127 ? v - 256 : v;
}

function applyCrewDamage(c: Character, dmg: number): string {
  if (dmg <= 0) return `${c.hpCurrent}/${c.hpMax} HP`;
  if (c.hpCurrent > dmg) {
    c.hpCurrent -= dmg;
    return `${c.hpCurrent}/${c.hpMax} HP`;
  }
  const overkill = dmg - Math.max(0, c.hpCurrent);
  c.hpCurrent = 0;
  c.negativeHp = Math.max(0, c.negativeHp || 0) + overkill;
  if (c.negativeHp >= 30) {
    c.status = 'Dead';
    return 'DEAD!';
  }
  if (c.negativeHp >= 10) {
    c.status = 'Comatose';
    return `COMATOSE (-${c.negativeHp})`;
  }
  if (c.negativeHp > 0) {
    c.status = 'Dying';
    return `DYING (-${c.negativeHp}/10)`;
  }
  c.status = 'Unconscious';
  return 'UNCONSCIOUS';
}

function refreshHelmPilotStatus(
  state: SpaceCombatState,
  party?: Character[],
  logIfDowned = false
): void {
  const crew = resolveParty(state, party);
  const helmUid = state.crewStations?.helm ?? state.pilotUid;
  if (!helmUid) {
    state.helmSpeedBonus = 0;
    state.helmEvasionBonus = 0;
    return;
  }
  if (crew.length === 0) return;
  const pilot = crew.find((c) => c.uid === helmUid);
  if (!pilot || !isLivingOperative(pilot)) {
    const hadBonuses = state.helmSpeedBonus > 0 || state.helmEvasionBonus > 0;
    state.helmSpeedBonus = 0;
    state.helmEvasionBonus = 0;
    if (logIfDowned && pilot && hadBonuses) {
      state.log.push({
        text: `HELM UNMANNED: ${pilot.name} is downed — helm speed/evasion bonuses degraded to 0 until reassigned!`,
        tone: 'hazard',
      });
    }
    return;
  }
  const profile = state.crewProfiles?.[helmUid] ?? buildCrewProfile(pilot);
  const { speedBonus, evasionBonus } = computeHelmBonusesForProfile(profile);
  state.helmSpeedBonus = speedBonus;
  state.helmEvasionBonus = evasionBonus;
}

// CrewHit ovl3 +0x0762 (space_combat.cpp:487-540): (dmg / 5)% chance per active crew, Save vs Blast or 1d9+1 shrapnel
function applyBridgeCasualties(
  state: SpaceCombatState,
  party: Character[],
  shipDmg: number
): void {
  const chance = clamp(Math.floor(shipDmg / 5), 0, 100);
  if (chance <= 0 || party.length === 0) return;

  for (const member of party) {
    if (!isLivingOperative(member)) continue;
    if (rollDice(1, 100) > chance) continue;

    const blastSave = rollSavingThrow(member.saves[2] ?? 14, 0);
    if (blastSave.success && chance < 100) {
      state.log.push({
        text: `${member.name} leaps clear of hull-breach shrapnel!`,
        tone: 'info',
      });
      continue;
    }

    const shrapnelDmg = rollDice(1, 9) + 1;
    const statusNote = applyCrewDamage(member, shrapnelDmg);
    state.log.push({
      text: `BRIDGE CASUALTY: ${member.name} hit by hull-breach shrapnel (-${shrapnelDmg} HP → ${statusNote})!`,
      tone: 'hazard',
    });
  }

  refreshHelmPilotStatus(state, party, true);
}

function rawSkillTotal(c: Character, skillId: number, abilityIdx: number): number {
  const pts = c.skills[skillId] ?? 0;
  if (pts <= 0 || c.status === 'Dead' || c.status === 'Comatose') return 0;
  return Math.min(255, pts + (c.abilities[abilityIdx] ?? 10));
}

function buildCrewProfile(c: Character): SpaceCrewProfile {
  const dex = c.abilities[1] ?? 10;
  const intel = c.abilities[3] ?? 10;
  const tch = c.abilities[6] ?? 10;

  const pilotSkill = rawSkillTotal(c, 51, 1);
  const gunneryScore =
    (c.careerId === 3 ? 25 : c.careerId === 1 ? 10 : 0) +
    dex * 2 +
    c.level * 2 +
    (c.skills[31] ?? 0) +
    Math.floor((c.skills[14] ?? 0) * 0.5);
  const sensorSkill = Math.max(
    rawSkillTotal(c, 10, 6),
    Math.floor(rawSkillTotal(c, 43, 3) * 0.85),
    Math.floor((tch + intel) * 0.5)
  );
  const engineeringSkill = Math.max(
    rawSkillTotal(c, 6, 6),
    rawSkillTotal(c, 1, 6),
    rawSkillTotal(c, 3, 6),
    rawSkillTotal(c, 5, 6),
    c.careerId === 4 ? tch + 15 : 0
  );
  const medicalSkill = Math.max(
    rawSkillTotal(c, 19, 6),
    rawSkillTotal(c, 18, 6),
    rawSkillTotal(c, 17, 6),
    rawSkillTotal(c, 13, 6),
    c.careerId === 2 ? tch + 15 : 0
  );

  return {
    uid: c.uid,
    name: c.name,
    careerId: c.careerId,
    pilotSkill,
    gunneryScore,
    sensorSkill,
    engineeringSkill,
    medicalSkill,
  };
}

function computeHelmBonusesForProfile(_profile: SpaceCrewProfile | null): {
  speedBonus: number;
  evasionBonus: number;
} {
  // Exact OG space_combat.cpp:47-57: ship speed/evasion use base stats + engine boosts - damage only (no passive helm buffs)
  return { speedBonus: 0, evasionBonus: 0 };
}

function resolveHelmBonuses(
  state: SpaceCombatState,
  party?: Character[],
  rules?: RulesData
): { pilotName: string | null; speedBonus: number; evasionBonus: number } {
  const helmUid = state.crewStations?.helm ?? state.pilotUid;
  if (!helmUid) {
    state.helmSpeedBonus = 0;
    state.helmEvasionBonus = 0;
    return { pilotName: null, speedBonus: 0, evasionBonus: 0 };
  }

  const crew = resolveParty(state, party);
  if (crew.length > 0) {
    const assigned = crew.find((c) => c.uid === helmUid);
    if (assigned) {
      if (!isLivingOperative(assigned)) {
        state.helmSpeedBonus = 0;
        state.helmEvasionBonus = 0;
        return { pilotName: null, speedBonus: 0, evasionBonus: 0 };
      }
      const pilotTotal = rules ? getSkillTotal(rules, assigned, 51) : rawSkillTotal(assigned, 51, 1);
      const isRocketJock = assigned.careerId === 1;
      const speedBonus = pilotTotal >= 65 ? 2 : isRocketJock || pilotTotal >= 25 ? 1 : 0;
      const evasionBonus = clamp(Math.floor(pilotTotal / 20) + (isRocketJock ? 1 : 0), 0, 4);
      state.helmSpeedBonus = speedBonus;
      state.helmEvasionBonus = evasionBonus;
      return { pilotName: assigned.name, speedBonus, evasionBonus };
    }
  }

  const profile = state.crewProfiles?.[helmUid] ?? null;
  if (profile) {
    const { speedBonus, evasionBonus } = computeHelmBonusesForProfile(profile);
    state.helmSpeedBonus = speedBonus;
    state.helmEvasionBonus = evasionBonus;
    return { pilotName: profile.name, speedBonus, evasionBonus };
  }

  return {
    pilotName: null,
    speedBonus: state.helmSpeedBonus ?? 0,
    evasionBonus: state.helmEvasionBonus ?? 0,
  };
}

function autoAssignSpaceCrewStations(party: Character[]): SpaceCrewStations {
  const active = party.filter(isLivingOperative);
  const candidates = active.length > 0 ? active : party.filter((c) => c.status !== 'Dead');
  if (candidates.length === 0) {
    return { helm: null, gunner: null, sensors: null, engineering: null, medical: null };
  }

  const assigned = new Set<string>();
  const pickBest = (scoreFn: (c: Character) => number, preferDistinct = false): string | null => {
    let best: Character | null = null;
    let bestScore = -Infinity;
    for (const c of candidates) {
      const base = scoreFn(c);
      const spreadPenalty = preferDistinct && candidates.length > 1 && assigned.has(c.uid) ? 8 : 0;
      const score = base - spreadPenalty;
      if (score > bestScore) {
        bestScore = score;
        best = c;
      }
    }
    if (best) assigned.add(best.uid);
    return best?.uid ?? null;
  };

  // Helm: Pilot Rocket #51 / Rocket Jock (careerId === 1)
  const helm = pickBest(
    (c) => (c.skills[51] ?? 0) * 3 + (c.careerId === 1 ? 30 : 0) + (c.abilities[1] ?? 10)
  );

  // Engineering: Jury-Rig #6 / Repair Electrical #1 / Engineer (careerId === 4)
  const engineering = pickBest(
    (c) =>
      (c.skills[6] ?? 0) * 3 +
      (c.skills[1] ?? 0) * 2 +
      (c.skills[2] ?? 0) +
      (c.skills[3] ?? 0) +
      (c.skills[5] ?? 0) +
      (c.careerId === 4 ? 35 : 0) +
      (c.abilities[6] ?? 10),
    true
  );

  // Medical: Medic (careerId === 2) / Treat Wounds (#17/#18/#19) / First Aid (#13)
  const medical = pickBest(
    (c) =>
      (c.careerId === 2 ? 40 : 0) +
      (c.skills[19] ?? 0) * 2 +
      (c.skills[18] ?? 0) * 2 +
      (c.skills[17] ?? 0) * 2 +
      (c.skills[13] ?? 0) * 1.5 +
      (c.abilities[6] ?? 10),
    true
  );

  // Gunner: Gunnery / DEX / Warrior (careerId === 3)
  const gunner = pickBest(
    (c) =>
      (c.careerId === 3 ? 25 : c.careerId === 1 ? 10 : 0) +
      (c.abilities[1] ?? 10) * 2 +
      c.level * 2 +
      (c.skills[31] ?? 0) +
      (c.skills[14] ?? 0) * 0.5,
    true
  );

  // Sensors: Sensor Operation #10 / Programming #43
  const sensors = pickBest(
    (c) =>
      (c.skills[10] ?? 0) * 3 +
      (c.skills[43] ?? 0) * 2 +
      (c.skills[9] ?? 0) +
      (c.skills[83] ?? 0) * 0.5 +
      (c.abilities[6] ?? 10) +
      (c.abilities[3] ?? 10),
    true
  );

  return { helm, gunner, sensors, engineering, medical };
}

export function assignSpaceCrewStation(
  state: SpaceCombatState,
  role: SpaceStationRole,
  charUid: string
): void {
  const nextUid = charUid || null;
  const prevUid = state.crewStations[role];
  state.crewStations[role] = nextUid;
  if (role === 'helm') {
    state.pilotUid = nextUid;
    const crew = resolveParty(state);
    const livePilot = nextUid ? crew.find((c) => c.uid === nextUid) : undefined;
    if (livePilot && !isLivingOperative(livePilot)) {
      state.helmSpeedBonus = 0;
      state.helmEvasionBonus = 0;
    } else {
      const helmProfile = nextUid ? state.crewProfiles?.[nextUid] ?? null : null;
      const { speedBonus, evasionBonus } = computeHelmBonusesForProfile(helmProfile);
      state.helmSpeedBonus = speedBonus;
      state.helmEvasionBonus = evasionBonus;
    }
  }
  if (prevUid !== nextUid) {
    const label = role.toUpperCase();
    const crewName = nextUid ? state.crewProfiles?.[nextUid]?.name ?? nextUid : 'UNASSIGNED';
    state.log.push({
      text: `Bridge station ${label} assigned to ${crewName}.`,
      tone: 'info',
    });
  }
}

function resolveStationOperative(
  state: SpaceCombatState,
  party: Character[],
  role: SpaceStationRole,
  fallbackSkillId?: number
): Character | null {
  const assignedUid = state.crewStations?.[role] ?? (role === 'helm' ? state.pilotUid : null);
  if (assignedUid) {
    const assigned = party.find((c) => c.uid === assignedUid && isLivingOperative(c));
    if (assigned) return assigned;
  }
  const living = party.filter(isLivingOperative);
  if (living.length === 0) return party.find((c) => c.status !== 'Dead') ?? party[0] ?? null;
  if (fallbackSkillId !== undefined) {
    return [...living].sort((a, b) => (b.skills[fallbackSkillId] ?? 0) - (a.skills[fallbackSkillId] ?? 0))[0];
  }
  return living[0];
}

const SPACE_STATION_ROLES: ReadonlyArray<SpaceStationRole> = [
  'helm',
  'gunner',
  'sensors',
  'engineering',
  'medical',
];

export function markStationActed(state: SpaceCombatState, role: SpaceStationRole): void {
  if (!state.actedRolesThisRound) {
    state.actedRolesThisRound = [];
  }
  if (!state.actedRolesThisRound.includes(role)) {
    state.actedRolesThisRound.push(role);
  }
}

export function getAvailableStationActions(
  state: SpaceCombatState,
  party: Character[]
): SpaceStationRole[] {
  if (state.outcome !== 'ongoing') return [];
  const crew = resolveParty(state, party);
  const actedRoles = state.actedRolesThisRound ?? [];

  // Track operatives who already acted this round so dual-station crew only get 1 action/round
  const actedUids = new Set<string>();
  for (const actedRole of actedRoles) {
    const uid = state.crewStations?.[actedRole] ?? (actedRole === 'helm' ? state.pilotUid : null);
    if (uid) actedUids.add(uid);
  }

  const seenUids = new Set<string>();
  const available: SpaceStationRole[] = [];

  for (const role of SPACE_STATION_ROLES) {
    if (actedRoles.includes(role)) continue;
    const uid = state.crewStations?.[role] ?? (role === 'helm' ? state.pilotUid : null);
    if (!uid) continue;
    if (actedUids.has(uid) || seenUids.has(uid)) continue;
    const operative = crew.find((c) => c.uid === uid);
    if (!operative || !isLivingOperative(operative)) continue;
    seenUids.add(uid);
    available.push(role);
  }

  return available;
}

export function isPlayerSpaceRoundComplete(
  state: SpaceCombatState,
  party: Character[]
): boolean {
  return state.outcome !== 'ongoing' || getAvailableStationActions(state, party).length === 0;
}

export function canSafelyDisengageSpaceCombat(state: SpaceCombatState): boolean {
  if (state.range >= 10) return true;
  const enemy = state.enemyShip;
  if (!enemy) return true;
  if (computeShipSpeed(enemy, state.enemyBoosts) <= 0) return true;
  const hasOperationalWeapons = enemy.weapons.some(
    (w) => w.status > 0 && (w.weaponId <= 2 || w.ammo > 0 || w.reloads > 0)
  );
  return !hasOperationalWeapons;
}

export function createSpaceCombat(
  partyShipTemplate: ShipRecord,
  enemyShipTemplate: ShipRecord,
  party: Character[],
  rules?: RulesData
): SpaceCombatState {
  const crewStations = autoAssignSpaceCrewStations(party);
  const crewProfiles: Record<string, SpaceCrewProfile> = {};
  for (const member of party) {
    crewProfiles[member.uid] = buildCrewProfile(member);
  }
  const liveHelm = crewStations.helm
    ? party.find((c) => c.uid === crewStations.helm && isLivingOperative(c))
    : undefined;
  const helmProfile = liveHelm ? crewProfiles[liveHelm.uid] ?? null : null;
  const { speedBonus: helmSpeedBonus, evasionBonus: helmEvasionBonus } =
    computeHelmBonusesForProfile(helmProfile);

  const partyShip = cloneShip(partyShipTemplate);
  const enemyShip = cloneShip(enemyShipTemplate);
  const sensorsBlinded = (partyShip.systems['Sensors']?.current ?? 0) <= 0;
  const enemyXpReward = computeEnemyShipXp(enemyShip, rules);

  // Round 1 ship initiative roll (space_combat.cpp:1132-1133): partySpeed + d10 vs enemySpeed + d10
  const partyBaseSpeed = computeShipSpeed(partyShip, 0);
  const partyInitSpeed = partyBaseSpeed > 0 ? partyBaseSpeed + helmSpeedBonus : 0;
  const enemyInitSpeed = computeShipSpeed(enemyShip, 0);
  const partyInitTotal = partyInitSpeed + rollDice(1, 10);
  const enemyInitTotal = enemyInitSpeed + rollDice(1, 10);
  const enemyWonInitiative = enemyInitTotal > partyInitTotal;

  const state: SpaceCombatState = {
    partyShip,
    enemyShip,
    partyRef: party,
    range: 8,
    round: 1,
    targetSubsystem: 'Hull',
    partyBoosts: 0,
    enemyBoosts: 0,
    enemyRetreating: false,
    scannedEnemy: false,
    sensorsBlinded,
    sensorLockBonus: 0,
    helmSpeedBonus,
    helmEvasionBonus,
    pilotUid: crewStations.helm,
    crewStations,
    crewProfiles,
    actedRolesThisRound: [],
    enemyWonInitiative,
    juryRigUsedSubsystems: [],
    juryRigTempBonus: {},
    juryRigWeaponBonuses: {},
    enemyXpReward,
    outcome: 'ongoing',
    log: [
      {
        text: `RED ALERT! Hostile ${enemyShipTemplate.shipTypeName} "${enemyShipTemplate.name}" detected at range 8!`,
        tone: 'hazard',
      },
      enemyWonInitiative
        ? {
            text: `INITIATIVE: ${enemyShip.name} gains Round 1 tactical initiative (${enemyInitTotal} vs ${partyInitTotal})!`,
            tone: 'hazard',
          }
        : {
            text: `INITIATIVE: ${partyShip.name} gains Round 1 tactical initiative (${partyInitTotal} vs ${enemyInitTotal})!`,
            tone: 'info',
          },
    ],
  };

  if (sensorsBlinded) {
    state.log.push({
      text: 'WARNING: Ship Sensors are offline! Targeting telemetry is degraded until Sensors are patched.',
      tone: 'hazard',
    });
  }

  shipToCombatState.set(partyShip, state);
  return state;
}

function pickRandomSubsystem(rules: RulesData): ShipSubsystem {
  const r = rollDice(1, 100);
  const names: ShipSubsystem[] = ['Hull', 'Sensors', 'Control', 'Life Support', 'Fuel', 'Engines', 'Weapons'];
  let acc = 0;
  for (let i = 0; i < rules.spaceCombat.systemHitChances.length; i++) {
    acc += rules.spaceCombat.systemHitChances[i];
    if (r <= acc) return names[i];
  }
  return 'Hull';
}

function applyShipDamage(
  rules: RulesData,
  ship: ShipRecord,
  subsystem: ShipSubsystem,
  dmg: number
): string {
  const safeDmg = Math.max(0, dmg);
  if (subsystem === 'Weapons') {
    const activeWpns = ship.weapons.filter((w) => w.status > 0);
    if (activeWpns.length > 0) {
      // Match space_combat.cpp:547-558: select operational mount weighted by status, reduce status by 1
      const totalStatus = activeWpns.reduce((sum, w) => sum + w.status, 0);
      let roll = rollDice(1, totalStatus);
      let hitWpn = activeWpns[activeWpns.length - 1];
      for (const w of activeWpns) {
        roll -= w.status;
        if (roll <= 0) {
          hitWpn = w;
          break;
        }
      }
      hitWpn.status = Math.max(0, hitWpn.status - 1);
      return `${hitWpn.weaponName} (${hitWpn.status}/${hitWpn.maxStatus})`;
    }
    const hull = ship.systems['Hull'];
    if (hull) {
      hull.current = Math.max(0, hull.current - safeDmg);
      return `Weapons (0/0), Hull (-${safeDmg} → ${hull.current}/${hull.max}) (overflow -> Hull!)`;
    }
    return 'Hull';
  }
  const sys = ship.systems[subsystem];
  const hull = ship.systems['Hull'];
  if (!sys) {
    if (hull) {
      hull.current = Math.max(0, hull.current - safeDmg);
      return `Hull (-${safeDmg} → ${hull.current}/${hull.max})`;
    }
    return 'Hull';
  }
  // Match space_combat.cpp:563: damaged/destroyed subsystem damage overflows into Hull
  if (subsystem !== 'Hull' && (sys.current <= 0 || safeDmg > sys.current)) {
    const absorbed = Math.max(0, sys.current);
    const overflow = safeDmg - absorbed;
    sys.current = 0;
    if (hull) {
      hull.current = Math.max(0, hull.current - overflow);
      if (absorbed <= 0) {
        return `${subsystem} (0/${sys.max}), Hull (-${overflow} → ${hull.current}/${hull.max}) (overflow -> Hull!)`;
      }
      return `${subsystem} (-${absorbed} → 0/${sys.max}), Hull (-${overflow} → ${hull.current}/${hull.max}) (overflow -> Hull!)`;
    }
    return `${subsystem} (-${absorbed} → 0/${sys.max}) (overflow -> Hull!)`;
  }
  sys.current = Math.max(0, sys.current - safeDmg);
  return `${subsystem} (-${safeDmg} → ${sys.current}/${sys.max})`;
}

export function fireShipMount(
  rules: RulesData,
  state: SpaceCombatState,
  party: Character[],
  mount: 'pilot' | 'crew'
): { fired: boolean; soundCmd: number } {
  const enemy = state.enemyShip;
  if (!enemy || state.outcome !== 'ongoing') return { fired: false, soundCmd: 0 };

  state.partyRef = party;
  state.enemyXpReward = computeEnemyShipXp(enemy, rules);
  const blinded = syncSensorsBlinded(state, false);

  const weapons = state.partyShip.weapons.filter((w) => w.mount === mount && w.status > 0);
  if (weapons.length === 0) {
    state.log.push({ text: `No operational ${mount} weapons available!`, tone: 'miss' });
    return { fired: false, soundCmd: 9 };
  }

  const stationRole: SpaceStationRole = mount === 'pilot' ? 'helm' : 'gunner';
  const gunner = resolveStationOperative(state, party, stationRole, mount === 'pilot' ? 51 : undefined);
  const lockBonus = blinded ? 0 : state.sensorLockBonus ?? 0;
  const sensorBlindPen = blinded ? 4 : 0;
  let lastSound = 19;

  for (const wSlot of weapons) {
    const wDef = rules.spaceCombat.weapons.find((w) => w.id === wSlot.weaponId);
    if (!wDef) continue;
    if (!wDef.infiniteAmmo && wSlot.ammo <= 0) {
      state.log.push({ text: `${wDef.name} needs reload!`, tone: 'miss' });
      continue;
    }
    if (state.range > wDef.range) {
      state.log.push({ text: `${wDef.name} out of range (${state.range} > ${wDef.range}).`, tone: 'miss' });
      continue;
    }

    if (!wDef.infiniteAmmo) wSlot.ammo -= 1;
    lastSound = wDef.id === 6 ? 16 : wDef.id <= 2 ? 19 : 11;

    // Gunnery formula from spec (T3-14 safe when gunner is null)
    const career = gunner ? rules.careers.find((c) => c.id === gunner.careerId) : null;
    const baseVal = gunner
      ? abilityLookup(rules.abilityTables.dexMissileAdj, gunner.abilities[1]) +
        (career?.baseCombatByLevel[clamp(gunner.level, 0, 9)] ?? 40) +
        (gunner.careerId === 1 ? gunner.level : 0)
      : state.partyShip.gunneryValue;

    const rangePen = state.range > 4 ? 5 : state.range > 2 ? 2 : 0;
    const atkCtrlPen = (state.partyShip.systems['Control']?.current ?? 0) === 0 ? 5 : 0;
    const tgtCtrlBonus = (enemy.systems['Control']?.current ?? 0) === 0 ? 3 : 0;
    const enemyManeuver = toSignedByte(enemy.maneuver);
    const val =
      baseVal +
      3 +
      wDef.targetBonus +
      lockBonus -
      sensorBlindPen -
      rangePen -
      atkCtrlPen +
      tgtCtrlBonus +
      enemyManeuver;
    const needed = clamp(60 - enemy.armorClass - val, 2, 20);

    const roll = rollDice(1, 20);
    const shooterTag = gunner ? `${gunner.name} (${stationRole.toUpperCase()})` : `${mount.toUpperCase()}`;
    // Exact OG space_combat.cpp:620-640: targeting ANY specific subsystem rolls a 50% pre-check;
    // failing the targeted lock causes the shot to MISS completely (never falls back to free Hull hit)!
    const targetedAimPassed = blinded ? true : rollDice(1, 100) <= 50;
    if (targetedAimPassed && roll >= needed) {
      const hitSub = !blinded ? state.targetSubsystem : pickRandomSubsystem(rules);
      const report = applyShipDamage(rules, enemy, hitSub, wDef.damage);
      state.log.push({
        text: `${shooterTag} fires ${wDef.name} — HITS ${enemy.name} → ${report}!`,
        tone: 'hit',
      });
    } else {
      state.log.push({
        text: `${shooterTag}'s ${wDef.name} misses ${enemy.name}${!targetedAimPassed ? ' (targeted subsystem lock failed)' : ''}.`,
        tone: 'miss',
      });
    }
  }

  markStationActed(state, stationRole);
  checkSpaceOutcome(state, party);
  return { fired: true, soundCmd: lastSound };
}

// T3-16 FIX: Only reload weapons that actually need reload
export function reloadShipWeapons(rules: RulesData, state: SpaceCombatState): boolean {
  const needsReload = state.partyShip.weapons.filter((w) => {
    const def = rules.spaceCombat.weapons.find((d) => d.id === w.weaponId);
    return def && !def.infiniteAmmo && w.reloads > 0 && w.ammo < def.reloadSize;
  });
  if (needsReload.length === 0) {
    state.log.push({ text: 'All limited-ammo ship weapons are already loaded (or out of reloads).', tone: 'info' });
    return false;
  }
  const slot: ShipWeaponSlot = needsReload[0];
  const def = rules.spaceCombat.weapons.find((d) => d.id === slot.weaponId)!;
  slot.ammo = def.reloadSize;
  slot.reloads -= 1;
  state.log.push({
    text: `Crew reloads ${def.name} (${slot.ammo} rounds, ${slot.reloads} reloads left).`,
    tone: 'info',
  });
  markStationActed(state, 'gunner');
  return true;
}

// Dodge & Ram matching space_combat.cpp:674-699 (Pilot Rocket #51 + speed differential * 10)
function attemptRamAttack(
  state: SpaceCombatState,
  rammerSide: 'party' | 'enemy',
  party?: Character[],
  rules?: RulesData
): { hit: boolean; dodged: boolean } {
  const enemy = state.enemyShip;
  if (!enemy || state.outcome !== 'ongoing') return { hit: false, dodged: false };

  const crew = resolveParty(state, party);
  const { pilotName, speedBonus } = resolveHelmBonuses(state, crew, rules);
  const partyBaseSpeed = computeShipSpeed(state.partyShip, state.partyBoosts);
  const partySpeed = partyBaseSpeed > 0 ? partyBaseSpeed + speedBonus : 0;
  const enemySpeed = computeShipSpeed(enemy, state.enemyBoosts);

  const rammer = rammerSide === 'party' ? state.partyShip : enemy;
  const victim = rammerSide === 'party' ? enemy : state.partyShip;
  const rammerSpeed = rammerSide === 'party' ? partySpeed : enemySpeed;
  const victimSpeed = rammerSide === 'party' ? enemySpeed : partySpeed;

  const rammerLabel =
    rammerSide === 'party' ? (pilotName ? `${pilotName} at Helm` : state.partyShip.name) : enemy.name;
  const victimLabel =
    rammerSide === 'party' ? enemy.name : pilotName ? `${pilotName} at Helm` : state.partyShip.name;

  // Victim attempts Pilot Rocket (#51) dodge if capable of maneuvering
  if (victimSpeed > 0) {
    let victimPilotSkill = 0;
    if (rammerSide === 'party') {
      victimPilotSkill = enemy.pilotSkill || 45;
    } else {
      const helmUid = state.crewStations?.helm ?? state.pilotUid;
      const livePilot = helmUid
        ? crew.find((c) => c.uid === helmUid && isLivingOperative(c))
        : undefined;
      if (livePilot) {
        const basePilot = rules
          ? getSkillTotal(rules, livePilot, 51)
          : rawSkillTotal(livePilot, 51, 1);
        victimPilotSkill = basePilot + (livePilot.careerId === 1 ? 15 : 0);
      } else {
        victimPilotSkill = 0;
      }
    }

    const speedDiffBonus = (victimSpeed - rammerSpeed) * 10;
    const dodgeTarget = clamp(victimPilotSkill + speedDiffBonus, 5, 95);
    const dodgeCheck = evaluateSkillCheck(dodgeTarget, 2);
    if (dodgeCheck.success) {
      state.log.push({
        text: `${victimLabel} executes Pilot Rocket evasive roll and DODGES ${rammerLabel}'s ramming run!`,
        tone: rammerSide === 'party' ? 'miss' : 'info',
      });
      return { hit: false, dodged: true };
    }
  }

  // Ram impact: both ships take the opposing vessel's tonnage as Hull damage (space_combat.cpp:696-697)
  const dmgToVictim = Math.max(10, rammer.tonnage);
  const dmgToRammer = Math.max(10, victim.tonnage);
  victim.systems['Hull'].current = Math.max(0, victim.systems['Hull'].current - dmgToVictim);
  rammer.systems['Hull'].current = Math.max(0, rammer.systems['Hull'].current - dmgToRammer);

  const partyHullDmg = rammerSide === 'party' ? dmgToRammer : dmgToVictim;
  const enemyHullDmg = rammerSide === 'party' ? dmgToVictim : dmgToRammer;
  state.log.push({
    text: `COLLISION! ${rammerLabel} rams ${victim.name}: ${enemy.name} took ${enemyHullDmg} Hull dmg; ${state.partyShip.name} took ${partyHullDmg} Hull dmg!`,
    tone: 'hazard',
  });

  applyBridgeCasualties(state, crew, partyHullDmg);
  checkSpaceOutcome(state, crew);
  return { hit: true, dodged: false };
}

export function maneuverShip(
  state: SpaceCombatState,
  action: 'close' | 'withdraw' | 'ram' | 'board',
  party?: Character[],
  rules?: RulesData
): number {
  const enemy = state.enemyShip;
  if (!enemy || state.outcome !== 'ongoing') return 0;

  const crew = resolveParty(state, party);
  const baseSpeed = computeShipSpeed(state.partyShip, state.partyBoosts);
  const { pilotName, speedBonus, evasionBonus } = resolveHelmBonuses(state, crew, rules);
  const mySpeed = baseSpeed > 0 ? baseSpeed + speedBonus : 0;
  const enemySpeed = computeShipSpeed(enemy, state.enemyBoosts);
  const helmLabel = pilotName ? `${pilotName} at Helm` : 'Helm';
  const bonusNote = speedBonus > 0 ? ` (+${speedBonus} helm speed)` : '';

  if (action === 'board') {
    if (state.range <= 1 && enemySpeed === 0) {
      state.outcome = 'boarded';
      markStationActed(state, 'helm');
      state.log.push({
        text: `DOCKING CLAMPS LOCKED! ${helmLabel} aligns Zero-G boarding breach onto ${enemy.name}!`,
        tone: 'victory',
      });
      return 3;
    }
    state.log.push({
      text: `Cannot board yet: requires Range <= 1 (now ${state.range}) and disabled enemy Engines/Control/Fuel.`,
      tone: 'miss',
    });
    return 9;
  }

  if (mySpeed <= 0) {
    state.log.push({ text: 'Ship cannot maneuver! Engines, Control, or Fuel offline.', tone: 'hazard' });
    return 9;
  }

  if (action === 'close') {
    state.range = Math.max(0, state.range - mySpeed);
    // Exact OG space_combat.cpp:654-671: combat maneuvers cost 0 fuel!
    markStationActed(state, 'helm');
    state.log.push({
      text: `${helmLabel} closes on ${enemy.name} — Range now ${getRangeBandName(state.range)}.`,
      tone: 'info',
    });
    return 10;
  }

  if (action === 'withdraw') {
    state.range += mySpeed;
    // Exact OG space_combat.cpp:654-671: combat maneuvers cost 0 fuel!
    markStationActed(state, 'helm');
    if (state.range > 8) {
      state.outcome = 'escaped';
      state.log.push({ text: `${helmLabel} breaks sensor lock — safely disengaged from enemy vessel!`, tone: 'victory' });
    } else {
      state.log.push({
        text: `${helmLabel} withdraws — Range now ${getRangeBandName(state.range)}.`,
        tone: 'info',
      });
    }
    return 10;
  }

  if (action === 'ram') {
    if (state.range > 1) {
      state.log.push({ text: 'Must be at Range <= 1 to ram!', tone: 'miss' });
      return 9;
    }
    const ramRes = attemptRamAttack(state, 'party', crew, rules);
    markStationActed(state, 'helm');
    return ramRes.hit ? 11 : 10;
  }

  return 0;
}

export function revertTempJuryRig(state: SpaceCombatState): void {
  const bonuses = state.juryRigTempBonus;
  if (!bonuses) return;

  for (const [subKey, amount] of Object.entries(bonuses)) {
    const bonus = Math.max(0, Math.round(amount ?? 0));
    if (bonus <= 0) continue;

    if (subKey === 'Weapons') {
      if (state.juryRigWeaponBonuses) {
        for (const [slotStr, wBonus] of Object.entries(state.juryRigWeaponBonuses)) {
          const slotIdx = Number(slotStr);
          const w = state.partyShip.weapons.find((s) => s.slot === slotIdx);
          if (w && wBonus > 0) {
            w.status = Math.max(0, w.status - wBonus);
          }
        }
        state.juryRigWeaponBonuses = {};
      }
      continue;
    }

    const sys = state.partyShip.systems[subKey];
    if (!sys) continue;
    // Match space_combat.cpp:1157 (RemoveJuryRigs): revert temp bonus without destroying a surviving hull
    if (subKey === 'Hull' && sys.current > 0 && state.outcome !== 'defeat') {
      sys.current = Math.max(1, sys.current - bonus);
    } else {
      sys.current = Math.max(0, sys.current - bonus);
    }
  }

  state.juryRigTempBonus = {};
  state.sensorsBlinded = (state.partyShip.systems['Sensors']?.current ?? 0) <= 0;
}

export function crewSpecialAction(
  rules: RulesData,
  state: SpaceCombatState,
  party: Character[],
  action: 'jury_rig' | 'boost' | 'scan' | 'aid'
): void {
  state.partyRef = party;

  if (action === 'scan') {
    if (syncSensorsBlinded(state, false)) {
      state.scannedEnemy = false;
      state.sensorLockBonus = 0;
      state.log.push({
        text: 'SENSORS OFFLINE! Cannot acquire telemetry or targeting lock until Sensors are patched.',
        tone: 'hazard',
      });
      return;
    }
    const sensorOp = resolveStationOperative(state, party, 'sensors', 10);
    const opName = sensorOp ? sensorOp.name : 'Sensors';
    const sensorTotal = sensorOp
      ? Math.max(
          getSkillTotal(rules, sensorOp, 10),
          Math.floor(getSkillTotal(rules, sensorOp, 43) * 0.85),
          (sensorOp.abilities[6] ?? 10) + 10,
          25
        )
      : 25;
    const res = evaluateSkillCheck(sensorTotal, 1);
    if (res.success) {
      state.scannedEnemy = true;
      const lockGain = res.tier >= 3 ? 3 : 2;
      state.sensorLockBonus = Math.max(state.sensorLockBonus ?? 0, lockGain);
      state.log.push({
        text: `${opName} completes sensor scan! Enemy telemetry unlocked (+${state.sensorLockBonus} targeting lock).`,
        tone: 'info',
      });
    } else {
      state.log.push({ text: `${opName}'s sensor scan jammed by interference.`, tone: 'miss' });
    }
    markStationActed(state, 'sensors');
  } else if (action === 'boost') {
    if (state.partyBoosts >= 2) {
      state.log.push({ text: 'Engines already at maximum +2 overdrive!', tone: 'info' });
      return;
    }
    const engOp = resolveStationOperative(state, party, 'engineering', 3);
    const engName = engOp ? engOp.name : 'Engineering';
    const boostSkill = engOp
      ? Math.max(
          getSkillTotal(rules, engOp, 3),
          Math.floor(getSkillTotal(rules, engOp, 6) * 0.8),
          engOp.careerId === 4 ? 35 : 25
        )
      : 25;
    const res = evaluateSkillCheck(boostSkill, 3);
    if (res.success) {
      state.partyBoosts += 1;
      state.log.push({ text: `${engName} boosts engines! Speed +${state.partyBoosts}.`, tone: 'info' });
    } else {
      const dmg = rollDice(1, 40);
      state.partyShip.systems['Engines'].current = Math.max(0, state.partyShip.systems['Engines'].current - dmg);
      state.log.push({ text: `${engName}'s engine overdrive backfires! Engines took ${dmg} damage!`, tone: 'hazard' });
    }
    markStationActed(state, 'engineering');
  } else if (action === 'jury_rig') {
    const engOp = resolveStationOperative(state, party, 'engineering', 6);
    const engName = engOp ? engOp.name : 'Engineering';
    const used = state.juryRigUsedSubsystems ?? (state.juryRigUsedSubsystems = []);
    const tempBonus = state.juryRigTempBonus ?? (state.juryRigTempBonus = {});

    // Prioritize critical offline subsystems first (Life Support -> Sensors -> Control -> Engines -> Hull)
    const priorityOrder: ShipSubsystem[] = ['Life Support', 'Sensors', 'Control', 'Engines', 'Hull'];
    const eligibleSystems = priorityOrder
      .map((sub) => [sub, state.partyShip.systems[sub]] as const)
      .filter(([, v]) => Boolean(v) && v.current < v.max);

    const unriggedSystems = eligibleSystems.filter(([sub]) => !used.includes(sub));
    const damagedSys =
      unriggedSystems.find(([, v]) => v.current <= 0) ?? unriggedSystems[0] ?? undefined;

    const damagedWpn =
      !damagedSys && !used.includes('Weapons')
        ? state.partyShip.weapons.find((w) => w.status < w.maxStatus && w.maxStatus > 0)
        : undefined;

    if (!damagedSys && !damagedWpn) {
      const anyDamaged =
        eligibleSystems.length > 0 ||
        state.partyShip.weapons.some((w) => w.status < w.maxStatus && w.maxStatus > 0);
      state.log.push({
        text: anyDamaged
          ? 'All damaged subsystems have already been jury-rigged once this battle.'
          : 'All repairable ship systems and weapon mounts at 100%.',
        tone: 'info',
      });
      return;
    }

    const rigSkill = engOp
      ? Math.max(
          getSkillTotal(rules, engOp, 6),
          Math.floor(getSkillTotal(rules, engOp, 1) * 0.8),
          engOp.careerId === 4 ? 35 : 25
        )
      : 25;
    const res = evaluateSkillCheck(rigSkill, 2);
    if (res.success) {
      if (damagedSys) {
        const [subName, sysVal] = damagedSys;
        const heal = Math.min(rollDice(2, 10), sysVal.max - sysVal.current);
        sysVal.current += heal;
        used.push(subName);
        tempBonus[subName] = (tempBonus[subName] ?? 0) + heal;
        state.log.push({
          text: `${engName} temporarily jury-rigs ${subName} (+${heal} → ${sysVal.current}/${sysVal.max}).`,
          tone: 'info',
        });
        if (subName === 'Sensors') {
          syncSensorsBlinded(state, true);
        }
      } else if (damagedWpn) {
        damagedWpn.status = Math.min(damagedWpn.maxStatus, damagedWpn.status + 1);
        used.push('Weapons');
        tempBonus['Weapons'] = (tempBonus['Weapons'] ?? 0) + 1;
        state.juryRigWeaponBonuses = state.juryRigWeaponBonuses ?? {};
        state.juryRigWeaponBonuses[damagedWpn.slot] =
          (state.juryRigWeaponBonuses[damagedWpn.slot] ?? 0) + 1;
        state.log.push({
          text: `${engName} temporarily jury-rigs ${damagedWpn.weaponName} (${damagedWpn.status}/${damagedWpn.maxStatus}).`,
          tone: 'info',
        });
      }
    } else {
      state.log.push({ text: `${engName}'s Jury-Rig attempt failed under fire.`, tone: 'miss' });
    }
    markStationActed(state, 'engineering');
  } else if (action === 'aid') {
    // Exact 1990 OG shipcbt.pas:1074, 1100 -> TreatPatients:
    // - Bandages Dying (4) -> Unconscious (5) at 0 HP (no roll; requires First Aid #13 or Treat Light #17)
    // - Clears Dizzy (0x1D) / Stunned (0x0E) on active crew via Treat Stun (#21, diff 2)
    // - NEVER heals HP mid-combat, NEVER wakes Unconscious, NEVER cures Comatose!
    const medOp =
      resolveStationOperative(state, party, 'medical', 17) ??
      party.find(
        (c) =>
          c.status === 'Okay' &&
          ((c.skills[13] ?? 0) > 0 || (c.skills[17] ?? 0) > 0 || (c.skills[21] ?? 0) > 0)
      ) ??
      null;
    const medName = medOp ? medOp.name : 'Medical';
    if (!medOp) {
      state.log.push({ text: `${medName}: No active crew member with First Aid / Treat Light / Treat Stun.`, tone: 'info' });
      return;
    }
    const canBandage = (medOp.skills[13] ?? 0) > 0 || (medOp.skills[17] ?? 0) > 0;
    const canTreatStun = (medOp.skills[21] ?? 0) > 0;
    const dyingCrew = canBandage ? party.filter((c) => c.status === 'Dying') : [];
    const stunnedCrew = canTreatStun
      ? party.filter(
          (c) =>
            c.status === 'Okay' &&
            c.effects.some((e) => e.effectId === 0x0e || e.effectId === 0x1d)
        )
      : [];

    if (dyingCrew.length === 0 && stunnedCrew.length === 0) {
      state.log.push({
        text: `${medName}: No Dying or Stunned/Dizzy bridge crew require field Aid (wounds & Comatose are treated after combat / at a Med-Clinic).`,
        tone: 'info',
      });
      return;
    }

    for (const pat of dyingCrew) {
      pat.status = 'Unconscious';
      pat.negativeHp = 0;
      pat.hpCurrent = 0;
      state.log.push({
        text: `${medName} bandages ${pat.name} — bleeding stopped (Unconscious).`,
        tone: 'info',
      });
    }
    const stunTotal = getSkillTotal(rules, medOp, 21);
    for (const pat of stunnedCrew) {
      if (evaluateSkillCheck(stunTotal, 2).success) {
        pat.effects = pat.effects.filter((e) => e.effectId !== 0x0e && e.effectId !== 0x1d);
        state.log.push({
          text: `${medName} treats ${pat.name} — Stun/Dizziness cleared!`,
          tone: 'info',
        });
      } else {
        state.log.push({
          text: `${medName}'s Treat Stun/Paralysis on ${pat.name} fails!`,
          tone: 'miss',
        });
      }
    }
    refreshHelmPilotStatus(state, party, false);
    markStationActed(state, 'medical');
  }
}

export function runEnemySpaceTurn(
  rules: RulesData,
  state: SpaceCombatState,
  party?: Character[]
): number {
  const enemy = state.enemyShip;
  if (!enemy || state.outcome !== 'ongoing') return 0;

  if (party) state.partyRef = party;
  const crew = resolveParty(state, party);
  state.enemyXpReward = computeEnemyShipXp(enemy, rules);
  state.round++;

  const runEndOfRoundChecks = (): void => {
    state.actedRolesThisRound = [];
    if (state.outcome !== 'ongoing') return;

    // Life Support offline: 1d4 suffocation damage to living crew per round
    if ((state.partyShip.systems['Life Support']?.current ?? 0) <= 0 && crew.length > 0) {
      state.log.push({
        text: 'LIFE SUPPORT CRITICAL! Atmosphere venting — living crew taking suffocation damage!',
        tone: 'hazard',
      });
      for (const member of crew) {
        if (!isLivingOperative(member)) continue;
        const suffDmg = rollDice(1, 4);
        const statusNote = applyCrewDamage(member, suffDmg);
        state.log.push({
          text: `${member.name} suffers ${suffDmg} suffocation dmg (${statusNote}).`,
          tone: 'hazard',
        });
      }
    }

    // Tick Dying crew -1 HP/round up to -10 Comatose / -30 Dead unless stabilized by Medical aid
    for (const member of crew) {
      if (member.status !== 'Dying') continue;
      member.negativeHp = Math.max(0, member.negativeHp || 0) + 1;
      if (member.negativeHp >= 30) {
        member.status = 'Dead';
        state.log.push({
          text: `${member.name} has succumbed (-30) and is DEAD!`,
          tone: 'hazard',
        });
      } else if (member.negativeHp >= 10) {
        member.status = 'Comatose';
        state.log.push({
          text: `${member.name} slipped into a COMA (-10) — requires a Med-Clinic!`,
          tone: 'hazard',
        });
      } else {
        state.log.push({
          text: `${member.name} is DYING (-${member.negativeHp}/10) — needs Medical aid!`,
          tone: 'hazard',
        });
      }
    }

    refreshHelmPilotStatus(state, crew, true);
    syncSensorsBlinded(state, true);
    checkSpaceOutcome(state, crew);
  };

  // T3-13 FIX: Unsigned firepower calculation (heavy ships never sign-extend negative and blindly ram)
  const firepower = enemy.weapons.reduce((sum, w) => {
    if (w.status <= 0) return sum;
    const def = rules.spaceCombat.weapons.find((d) => d.id === w.weaponId);
    if (!def) return sum;
    if (!def.infiniteAmmo && w.ammo <= 0 && w.reloads <= 0) return sum;
    return sum + def.damage;
  }, 0);

  const enemySpeed = computeShipSpeed(enemy, state.enemyBoosts);
  const hullCur = enemy.systems['Hull']?.current ?? 0;
  const hullMax = Math.max(1, enemy.systems['Hull']?.max ?? 1);
  const hullRatio = hullCur / hullMax;
  const weaponsDestroyed = firepower === 0;
  const maxWpnRange = Math.max(
    ...enemy.weapons
      .filter((w) => {
        if (w.status <= 0) return false;
        const def = rules.spaceCombat.weapons.find((d) => d.id === w.weaponId);
        return Boolean(def && (def.infiniteAmmo || w.ammo > 0 || w.reloads > 0));
      })
      .map((w) => rules.spaceCombat.weapons.find((d) => d.id === w.weaponId)?.range ?? 0),
    0
  );

  let sound = 0;

  // T3-15 FIX: Cleanly initialized enemy jury-rig check if engines & weapons both disabled
  if (weaponsDestroyed && enemySpeed === 0) {
    const dmgSys = Object.entries(enemy.systems).find(([k, v]) => k !== 'Fuel' && v.current === 0);
    if (dmgSys && rollDice(1, 100) <= 35) {
      dmgSys[1].current = Math.min(dmgSys[1].max, rollDice(2, 8));
      state.log.push({ text: `${enemy.name} jury-rigs its ${dmgSys[0]}!`, tone: 'hazard' });
    } else {
      state.log.push({ text: `${enemy.name} is adrift and vulnerable to boarding!`, tone: 'info' });
    }
    runEndOfRoundChecks();
    return 0;
  }

  // Smarter Enemy Maneuver AI (space_combat.cpp:859-922)
  if (weaponsDestroyed && enemySpeed > 0) {
    // Weapons destroyed: ram if at range 0, or withdraw if critically damaged, else close to ram
    if (state.range <= 0) {
      const ramRes = attemptRamAttack(state, 'enemy', crew, rules);
      sound = ramRes.hit ? 11 : 10;
    } else if (hullRatio < 0.25) {
      state.enemyRetreating = true;
      state.range += enemySpeed;
      enemy.systems['Fuel'].current = Math.max(0, (enemy.systems['Fuel']?.current ?? 0) - 2);
      if (state.range > 8) {
        state.outcome = 'escaped';
        state.log.push({ text: `${enemy.name} breaks contact and escapes!`, tone: 'info' });
      } else {
        state.log.push({
          text: `${enemy.name} disengages toward ${getRangeBandName(state.range)}!`,
          tone: 'info',
        });
      }
    } else {
      state.range = Math.max(0, state.range - enemySpeed);
      enemy.systems['Fuel'].current = Math.max(0, (enemy.systems['Fuel']?.current ?? 0) - 2);
      state.log.push({
        text: `${enemy.name} accelerates on a ramming vector — ${getRangeBandName(state.range)}!`,
        tone: 'hazard',
      });
    }
  } else if (hullRatio < 0.25 && enemySpeed > 0) {
    // Critical hull (< 25%): attempt engine overdrive boost & withdraw
    state.enemyRetreating = true;
    if (state.enemyBoosts < 2) {
      const boostRes = evaluateSkillCheck(enemy.repairSkill || 45, 3);
      if (boostRes.success) {
        state.enemyBoosts += 1;
        state.log.push({
          text: `${enemy.name} overdrives engines (+${state.enemyBoosts} speed) to withdraw!`,
          tone: 'hazard',
        });
      } else {
        const backfire = rollDice(1, 25);
        enemy.systems['Engines'].current = Math.max(0, enemy.systems['Engines'].current - backfire);
        state.log.push({
          text: `${enemy.name}'s engine overdrive backfires (-${backfire} Engines)!`,
          tone: 'info',
        });
      }
    }
    const retreatSpeed = computeShipSpeed(enemy, state.enemyBoosts);
    if (retreatSpeed > 0) {
      state.range += retreatSpeed;
      enemy.systems['Fuel'].current = Math.max(0, (enemy.systems['Fuel']?.current ?? 0) - 2);
      if (state.range > 8) {
        state.outcome = 'escaped';
        state.log.push({
          text: `${enemy.name} breaks sensor lock and retreats into deep space!`,
          tone: 'info',
        });
      } else {
        state.log.push({
          text: `${enemy.name} withdraws under heavy damage — ${getRangeBandName(state.range)}.`,
          tone: 'info',
        });
      }
    }
  } else if (state.range > maxWpnRange && enemySpeed > 0 && maxWpnRange > 0) {
    // Close range if outside weapon range
    state.range = Math.max(1, state.range - enemySpeed);
    enemy.systems['Fuel'].current = Math.max(0, (enemy.systems['Fuel']?.current ?? 0) - 2);
    state.log.push({ text: `${enemy.name} closes to ${getRangeBandName(state.range)}!`, tone: 'hazard' });
  }

  if (state.outcome !== 'ongoing') {
    runEndOfRoundChecks();
    return sound;
  }

  // Reload empty enemy weapon mounts before firing (space_combat.cpp:891-892)
  let reloadedSlotId: number | null = null;
  const emptyMount = enemy.weapons.find((w) => {
    if (w.status <= 0) return false;
    const def = rules.spaceCombat.weapons.find((d) => d.id === w.weaponId);
    return Boolean(def && !def.infiniteAmmo && w.ammo <= 0 && w.reloads > 0);
  });
  if (emptyMount) {
    const def = rules.spaceCombat.weapons.find((d) => d.id === emptyMount.weaponId)!;
    emptyMount.ammo = def.reloadSize;
    emptyMount.reloads -= 1;
    reloadedSlotId = emptyMount.slot;
    state.log.push({
      text: `${enemy.name} reloads ${def.name} (${emptyMount.ammo} rounds, ${emptyMount.reloads} reloads left).`,
      tone: 'hazard',
    });
  }

  // Apply assigned Helm pilot's evasive maneuver bonus (only if ship can maneuver & pilot is active)
  const canEvade = computeShipSpeed(state.partyShip, state.partyBoosts) > 0;
  const { evasionBonus } = resolveHelmBonuses(state, crew, rules);
  const helmEvasion = canEvade ? evasionBonus : 0;

  // Fire operational loaded enemy weapons
  for (const wSlot of enemy.weapons) {
    if (state.outcome !== 'ongoing') break;
    if (wSlot.status <= 0 || wSlot.slot === reloadedSlotId) continue;
    const def = rules.spaceCombat.weapons.find((d) => d.id === wSlot.weaponId);
    if (!def || state.range > def.range) continue;
    if (!def.infiniteAmmo) {
      if (wSlot.ammo <= 0) continue;
      wSlot.ammo -= 1;
    }

    sound = def.id === 6 ? 16 : def.id <= 2 ? 19 : 11;
    const roll = rollDice(1, 20);
    // OG space_combat.cpp:367-371: signed party maneuver, range-band penalty, weapon targetBonus, Control=0 mods
    const enemyRangePen = state.range > 4 ? 5 : state.range > 2 ? 2 : 0;
    const enemyCtrlPen = (enemy.systems['Control']?.current ?? 0) === 0 ? 5 : 0;
    const partyCtrlBonus = (state.partyShip.systems['Control']?.current ?? 0) === 0 ? 3 : 0;
    const partyManeuver = toSignedByte(state.partyShip.maneuver);
    const enemyGunBase = clamp(45 - Math.floor(Math.max(0, 60 - enemy.gunneryValue) / 2), 36, 46);
    const enemyVal =
      enemyGunBase +
      def.targetBonus -
      enemyRangePen -
      enemyCtrlPen +
      partyCtrlBonus +
      partyManeuver -
      helmEvasion;
    const needed = clamp(60 - state.partyShip.armorClass - enemyVal, 2, 20);
    if (roll >= needed) {
      const sub = pickRandomSubsystem(rules);
      const dealt = Math.max(5, Math.floor(def.damage * 0.7));
      const report = applyShipDamage(rules, state.partyShip, sub, dealt);
      state.log.push({ text: `${enemy.name} fires ${def.name} — HITS your ${report}!`, tone: 'hazard' });
      syncSensorsBlinded(state, true);
      applyBridgeCasualties(state, crew, dealt);
      checkSpaceOutcome(state, crew);
    } else {
      state.log.push({ text: `${enemy.name}'s ${def.name} misses.`, tone: 'info' });
    }
  }

  runEndOfRoundChecks();
  return sound;
}

export function checkSpaceOutcome(state: SpaceCombatState, party?: Character[]): void {
  if (state.outcome !== 'ongoing') return;

  const enemy = state.enemyShip;
  const crew = resolveParty(state, party);

  if (enemy && enemy.systems['Hull'].current <= 0) {
    state.outcome = 'victory';
    // Exact OG space_combat.cpp:1395-1410 fuel plunder: (((2d4 + 7) * enemyFuel) >> 4) + 1d16
    const enemyFuel = enemy.systems['Fuel']?.current ?? 0;
    const rawPlunder = (((rollDice(2, 4) + 7) * enemyFuel) >> 4) + rollDice(1, 16);
    const plunderFuel = Math.min(
      rawPlunder,
      state.partyShip.systems['Fuel'].max - state.partyShip.systems['Fuel'].current
    );
    if (plunderFuel > 0) {
      state.partyShip.systems['Fuel'].current += plunderFuel;
      enemy.systems['Fuel'].current = 0;
    }
    state.log.push({
      text: `${enemy.name} DESTROYED! Salvaged +${plunderFuel} Fuel (${state.enemyXpReward} XP value) — initiating post-combat ship repair checks.`,
      tone: 'victory',
    });
  } else if (state.partyShip.systems['Hull'].current <= 0) {
    state.outcome = 'defeat';
    // Exact OG space_combat.cpp:497, 575-591: Hull reaching 0 deals lethal 5d20 + hpMax crew_hit!
    for (const member of crew) {
      if (member.status !== 'Dead') {
        const blast = rollDice(5, 20) + member.hpMax;
        member.hpCurrent = 0;
        member.negativeHp = Math.max(30, blast);
        member.status = 'Dead';
      }
    }
    refreshHelmPilotStatus(state, crew, false);
    state.log.push({
      text: 'YOUR VESSEL HAS BEEN DESTROYED! Catastrophic hull breach — all hands lost. Reload a saved slot.',
      tone: 'hazard',
    });
  } else if (crew.length > 0 && crew.every((c) => !isLivingOperative(c))) {
    state.outcome = 'defeat';
    for (const member of crew) {
      if (member.status === 'Dying') {
        member.hpCurrent = 0;
        member.negativeHp = 0;
        member.status = 'Unconscious';
      }
    }
    refreshHelmPilotStatus(state, crew, false);
    state.log.push({
      text: 'ALL BRIDGE CREW INCAPACITATED! Automated emergency jump engaged.',
      tone: 'hazard',
    });
  }
}

// Post-space-combat ShipRepair phase matching combat_after.cpp / space_combat.cpp ship_repair() (ovl5 +0x0CFE)
export function runPostSpaceShipRepair(
  rules: RulesData,
  party: Character[],
  partyShip: ShipRecord,
  state?: SpaceCombatState
): ShipRepairEntry[] {
  // Always revert temporary Jury-Rig patches BEFORE permanent ShipRepair runs (space_combat.cpp:1155-1161)
  const combatState = state ?? shipToCombatState.get(partyShip);
  if (combatState) {
    revertTempJuryRig(combatState);
  }

  const entries: ShipRepairEntry[] = [];
  const healthyCrew = party.filter(isHealthyOperative);
  if (healthyCrew.length === 0) return entries;

  // Exact OG space_combat.cpp:1357-1410: only the exact subsystem repair skill (DS:0572[i])
  // may attempt repair, and break immediately after the FIRST successful repair per subsystem!
  const isRepairCapable = (c: Character, specificSkillId: number | null): boolean =>
    specificSkillId !== null && getSkillTotal(rules, c, specificSkillId) > 0;

  const getRepairRollTotal = (c: Character, specificSkillId: number | null): number =>
    specificSkillId !== null ? getSkillTotal(rules, c, specificSkillId) : 0;

  // Repairable subsystems (Fuel is never repaired, matching ovl5 +0x0CFE i != 4)
  const repairableSubsystems: Array<{ subsystem: ShipSubsystem; index: number }> = [
    { subsystem: 'Hull', index: 0 },
    { subsystem: 'Control', index: 2 },
    { subsystem: 'Engines', index: 5 },
    { subsystem: 'Sensors', index: 1 },
    { subsystem: 'Life Support', index: 3 },
  ];

  for (const { subsystem, index } of repairableSubsystems) {
    const sys = partyShip.systems[subsystem];
    if (!sys || sys.current >= sys.max) continue;

    const specificSkillId = rules.spaceCombat.repairSkills[index] ?? null;
    const diceCount = rules.spaceCombat.repairDice[index] ?? 4;

    for (const op of healthyCrew) {
      if (sys.current >= sys.max) break;
      if (!isRepairCapable(op, specificSkillId)) continue;
      const skillTotal = getRepairRollTotal(op, specificSkillId);
      if (skillTotal <= 0) continue;

      const check = evaluateSkillCheck(skillTotal, 2);
      if (!check.success) continue;

      const rolled = rollDice(Math.max(1, diceCount), 10);
      const pointsRepaired = Math.min(rolled, sys.max - sys.current);
      if (pointsRepaired > 0) {
        sys.current += pointsRepaired;
        entries.push({
          engineerName: op.name,
          subsystem,
          pointsRepaired,
        });
        break; // Exact OG space_combat.cpp:1375 — max 1 repair roll succeeds per subsystem per fight!
      }
    }
  }

  // Repair damaged ship weapon mounts (rules.spaceCombat.repairSkills[6] = Repair Weapon #14)
  const weaponSkillId = rules.spaceCombat.repairSkills[6] ?? 14;
  const weaponRepairByEngineer = new Map<string, number>();

  for (const wSlot of partyShip.weapons) {
    if (wSlot.maxStatus <= 0 || wSlot.status >= wSlot.maxStatus) continue;
    for (const op of healthyCrew) {
      if (wSlot.status >= wSlot.maxStatus) break;
      if (!isRepairCapable(op, weaponSkillId)) continue;
      const skillTotal = getRepairRollTotal(op, weaponSkillId);
      if (skillTotal <= 0) continue;

      const check = evaluateSkillCheck(skillTotal, 2);
      if (!check.success) continue;

      wSlot.status = Math.min(wSlot.maxStatus, wSlot.status + 1);
      weaponRepairByEngineer.set(op.name, (weaponRepairByEngineer.get(op.name) ?? 0) + 1);
    }
  }

  for (const [engineerName, pointsRepaired] of weaponRepairByEngineer.entries()) {
    entries.push({
      engineerName,
      subsystem: 'Weapons',
      pointsRepaired,
    });
  }

  return entries;
}
