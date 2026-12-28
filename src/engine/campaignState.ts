import type { Character, Direction, GameDataBundle, ItemTemplate, MonsterRecord, RulesData } from './types';
import type { PersistentShipState } from './shipSystems';
import type { OverlandTrekState } from './overlandTrek';
import type { SolarNavState } from './solarNavigation';
import type { GameClockState } from './logbookAndWorld';
import type { DoorMutationRecord } from './eclDoorEvents';
import type { EclVmSnapshot, EclVmYield } from './eclVm';
import type { ActiveDialogueBeat } from '../ui/dialogueOverlay';
import type { CombatState } from './combatEngine';
import { abilityLookup, rollDice } from './rulesEngine';

/** Muted looping Flow MP4s automatically paired with DAX picture keys when played in DialogueOverlay */
export const PICTURE_KEY_VIDEO_MAP: Record<string, string> = {
  'PIC1.DAX#65': '/hd_assets/cutscenes/STILL_ECL1_ORBITAL_HATCH.mp4',
  'PIC2.DAX#68': '/hd_assets/cutscenes/STILL_ECL2_HYDROPONICS_LAB.mp4',
  'PIC2.DAX#70': '/hd_assets/cutscenes/CS_ORBIT_PLANET_MERCURY.mp4',
  'PIC2.DAX#71': '/hd_assets/cutscenes/CS_ORBIT_PLANET_VENUS.mp4',
  'PIC2.DAX#73': '/hd_assets/cutscenes/CS_ORBIT_PLANET_MARS.mp4',
  'PIC2.DAX#95': '/hd_assets/cutscenes/CS_ECL2_B34_NAV_CONSOLE.mp4',
  'PIC3.DAX#75': '/hd_assets/cutscenes/CS_ECL3_B49_OBSERVATION_BAY.mp4',
  'PIC3.DAX#76': '/hd_assets/cutscenes/STILL_ECL3_SENSOR_MAST.mp4',
  'BIGPIC3.DAX#116': '/hd_assets/cutscenes/CS_ECL3_B50_VESSEL_AMBUSH.mp4',
  'BIGPIC4.DAX#117': '/hd_assets/cutscenes/CS_ECL4_B64_CANYON_VISTA.mp4',
  'PIC4.DAX#79': '/hd_assets/cutscenes/CS_ECL4_B65_OUTPOST_AIRSTRIKE.mp4',
  'PIC4.DAX#80': '/hd_assets/cutscenes/CS_ECL4_B66_DESERT_LAUNCHPAD.mp4',
  'PIC4.DAX#81': '/hd_assets/cutscenes/CS_ECL4_B66_DESERT_LAUNCHPAD.mp4',
  'PIC5.DAX#35': '/hd_assets/cutscenes/CS_ECL5_B80_SWAMP_ENCOUNTER.mp4',
  'PIC5.DAX#82': '/hd_assets/cutscenes/CS_ECL5_B80_SWAMP_ENCOUNTER.mp4',
  'PIC6.DAX#86': '/hd_assets/cutscenes/STILL_ECL6_COCKPIT_APPROACH.mp4',
  'PIC6.DAX#87': '/hd_assets/cutscenes/CS_ECL6_B99_STATION_DOCKING_SET.mp4',
  'PIC6.DAX#93': '/hd_assets/cutscenes/STILL_ECL6_ORBITAL_BEAM.mp4',
  'PIC6.DAX#96': '/hd_assets/cutscenes/STILL_ECL6_FESTIVAL_CROWD.mp4',
  'PIC7.DAX#64': '/hd_assets/cutscenes/CS_COMMS_HOLOGRAM_STATIC.mp4',
  'PIC8.DAX#72': '/hd_assets/cutscenes/CS_ECL1_B16_EARTH_LOOP.mp4',
  'PIC8.DAX#74': '/hd_assets/cutscenes/CS_ORBIT_ASTEROID_BELT.mp4',
  'PIC8.DAX#92': '/hd_assets/cutscenes/CS_ECL2_B34_NAV_CONSOLE.mp4',
};

export type HubLocation =
  | 'explore_3d'
  | 'salvation_hub'
  | 'solar_map'
  | 'mars_overland'
  | 'venus_overland';

export interface CampaignFlags {
  act1CompoundCleared: boolean;
  act2DerelictCleared: boolean;
  act3AsteroidCleared: boolean;
  act4MarsCleared: boolean;
  act5VenusCleared: boolean;
  act6SpaceportVisited: boolean;
  act6FinaleCleared: boolean;
  clearedObjectives: string[];
  totalCombatsWon: number;
  currentShipPlanet: 'earth' | 'derelict' | 'asteroid' | 'mars' | 'venus' | 'spaceport' | 'mercury';
  bankOfLunaCredits?: number;
  psycheAsteroidDestroyed?: boolean;
  act1GiveXpBackfilled?: boolean;
}

export interface SectorObjective {
  eclKey: string;
  x: number;
  y: number;
  label: string;
  actionButtonLabel: string;
  completionLog: string;
  /** Optional boss/final guard roster to fight before objective completes */
  guardMonsterIds?: Array<{ id: number; count: number }>;
  /** Optional lip-synced Flow MP4 or still picture beat played on reaching objective */
  npcVideoUrl?: string;
  npcVideoTitle?: string;
  npcStillKey?: string;
  completionLineIds?: string[];
  /** Optional BIGPIC/cutscene played after clearing */
  postCutsceneId?: string;
  /** Destination after clearing this floor's objective */
  nextDestination:
    | { kind: 'sector'; eclKey: string }
    | { kind: 'hub'; hub: Exclude<HubLocation, 'explore_3d'> }
    | { kind: 'campaign_victory' };
  /** Campaign flag to mark true when completed */
  setsFlag?: keyof Pick<
    CampaignFlags,
    | 'act1CompoundCleared'
    | 'act2DerelictCleared'
    | 'act3AsteroidCleared'
    | 'act4MarsCleared'
    | 'act5VenusCleared'
    | 'act6SpaceportVisited'
    | 'act6FinaleCleared'
  >;
  rewardXp?: number;
  rewardCredits?: number;
}

export interface SaveSlotSummary {
  slot: number;
  label: string;
  savedAt: string;
  locationLabel: string;
  partySummary: string;
  actsCleared: number;
}

export interface SerializedCombatSnapshot {
  state: Omit<CombatState, 'doorCells'> & { doorCells?: string[] };
  pendingEclVmCombat: boolean;
  pendingEclVmLoot: { credits: number; itemTypes: number[] } | null;
  pendingObjectiveEclKey?: string | null;
  pendingAuxId?: string | null;
  lastCombatMonsters?: MonsterRecord[];
}

export interface SerializedDialogSnapshot {
  kind: 'ecl_yield' | 'standalone_beat';
  pendingYield?: EclVmYield;
  stage?: 'dialogue' | 'prompt';
  activePictureKey?: string | null;
  beat?: ActiveDialogueBeat | null;
  lineIndex?: number;
}

export interface SavedCampaignPayload {
  version: 1;
  savedAt: string;
  locationLabel: string;
  hubLocation: HubLocation;
  sectorEclKey: string;
  activeGeoId?: number;
  x: number;
  y: number;
  facing: Direction;
  stepCount: number;
  explored: string[];
  triggeredEvents: string[];
  party: Character[];
  flags: CampaignFlags;
  shipState?: PersistentShipState;
  overlandStates?: {
    mars: OverlandTrekState;
    venus: OverlandTrekState;
  };
  solarNav?: SolarNavState;
  gameClock?: GameClockState;
  unlockedLogbookIds?: number[];
  unreadLogbookIds?: number[];
  solvedPasscodes?: string[];
  doorMutations?: DoorMutationRecord[];
  unlockedDoorZones?: string[];
  eclVmSnapshot?: EclVmSnapshot;
  coreReactorCountdown?: number | null;
  psycheCountdown?: number | null;
  combatSnapshot?: SerializedCombatSnapshot | null;
  dialogSnapshot?: SerializedDialogSnapshot | null;
}

export function createInitialCampaignFlags(): CampaignFlags {
  return {
    act1CompoundCleared: false,
    act2DerelictCleared: false,
    act3AsteroidCleared: false,
    act4MarsCleared: false,
    act5VenusCleared: false,
    act6SpaceportVisited: false,
    act6FinaleCleared: false,
    clearedObjectives: [],
    totalCombatsWon: 0,
    currentShipPlanet: 'earth',
    act1GiveXpBackfilled: true,
  };
}

export function isMercuryUnlocked(flags: CampaignFlags): boolean {
  return flags.act3AsteroidCleared && flags.act4MarsCleared && flags.act5VenusCleared;
}

export function getActiveMissionSummary(flags: CampaignFlags): {
  actLabel: string;
  title: string;
  guidance: string;
  intelCount: number;
} {
  if (!flags.act1CompoundCleared) {
    return {
      actLabel: 'ACT 1 // SECTOR 1-16',
      title: 'Defend Compound & Reach Defense Control (15, 10)',
      guidance:
        'Navigate the NEO HQ Compound to the East Wing Control Room at (15, 10), stop the hostile raid, and board the shuttle to Salvation Station.',
      intelCount: 0,
    };
  }
  if (!flags.act2DerelictCleared) {
    return {
      actLabel: 'ACT 2 // ORBITAL SALVAGE',
      title: 'Board & Secure the Derelict Orbital Vessel (Sector 2-32)',
      guidance:
        'Heal and gear up at Salvation Station, then launch from the Launch Bay to investigate the Zero-G Derelict Vessel and recover its navigation logs.',
      intelCount: 0,
    };
  }
  const intel =
    (flags.act3AsteroidCleared ? 1 : 0) +
    (flags.act4MarsCleared ? 1 : 0) +
    (flags.act5VenusCleared ? 1 : 0);

  if (intel < 3) {
    const remaining: string[] = [];
    if (!flags.act3AsteroidCleared) remaining.push('Asteroid Belt (Ceres Base)');
    if (!flags.act4MarsCleared) remaining.push('Mars (Gradivus Mons)');
    if (!flags.act5VenusCleared) remaining.push('Venus (Lowlands Facility)');
    return {
      actLabel: `ACT 3–5 // SOLAR SYSTEM INTEL (${intel}/3)`,
      title: `Investigate Hostile Sites: ${remaining.join(' • ')}`,
      guidance:
        'Use Solar System Navigation to investigate all three hostile operational sites and recover the coordinates of the final weapon facility.',
      intelCount: intel,
    };
  }
  if (!flags.act6FinaleCleared) {
    return {
      actLabel: 'ACT 6 // MERCURY FINALE',
      title: 'Infiltrate Mercury Citadel & Neutralize the Core Reactor',
      guidance:
        'All 3 intelligence packages secured! Optionally rendezvous at the Orbital Spaceport, then fly to Mercury, breach Sectors 6-96 → 6-97 → 6-98, and destroy the Core.',
      intelCount: 3,
    };
  }
  return {
    actLabel: 'CAMPAIGN COMPLETE',
    title: 'Earth & The Solar System Are Saved!',
    guidance:
      'All primary objectives cleared. Continue exploring any sector or visit Salvation Station.',
    intelCount: 3,
  };
}

// 100% BFS-verified reachable objective/exit beacons across all 16 dungeon GEO maps
export const SECTOR_OBJECTIVES: Record<string, SectorObjective> = {
  ECL1_B16: {
    eclKey: 'ECL1_B16',
    x: 15,
    y: 10,
    label: 'Compound Defense Control & Shuttle Pad',
    actionButtonLabel: 'ACTIVATE DEFENSE & EVACUATE TO SALVATION',
    completionLog: 'Defense grid activated! Shuttle lifts off for Salvation Station HQ.',
    guardMonsterIds: [
      { id: 41, count: 2 },
      { id: 32, count: 1 },
    ],
    completionLineIds: ['ECL1_B16_9767', 'ECL1_B16_983D'],
    postCutsceneId: 'CS_ECL1_B17_ORBITAL_LAUNCH',
    nextDestination: { kind: 'hub', hub: 'salvation_hub' },
    setsFlag: 'act1CompoundCleared',
    rewardXp: 400,
    rewardCredits: 350,
  },
  ECL2_B32: {
    eclKey: 'ECL2_B32',
    x: 9,
    y: 6,
    label: 'Deck 10 Command Room & Emergency Airlock',
    actionButtonLabel: 'OVERRIDE COMMAND CONSOLE & SECURE SHIP',
    completionLog: 'Derelict vessel secured! Flight logs pinpoint three hostile sites across the solar system.',
    guardMonsterIds: [{ id: 42, count: 1 }],
    postCutsceneId: 'CS_ECL2_B32_AIRLOCK_HAZARD',
    nextDestination: { kind: 'hub', hub: 'salvation_hub' },
    setsFlag: 'act2DerelictCleared',
    rewardXp: 1000,
    rewardCredits: 500,
  },
  ECL2_B35: {
    eclKey: 'ECL2_B35',
    x: 9,
    y: 4,
    label: 'Psyche Bio-Asteroid Reactor Core',
    actionButtonLabel: 'PURGE ASTEROID NEST & RETURN TO SOLAR MAP',
    completionLog: 'Psyche bio-asteroid cleared! Salvaged credits and returned to helm.',
    guardMonsterIds: [
      { id: 11, count: 2 }, // LG. E.C. GENNIE
      { id: 42, count: 1 }, // STAGE 3 ECG
    ],
    nextDestination: { kind: 'hub', hub: 'solar_map' },
    rewardXp: 550,
    rewardCredits: 600,
  },
  ECL3_B48: {
    eclKey: 'ECL3_B48',
    x: 12,
    y: 3,
    label: 'Ceres Base Inner Airlock (Deck 2)',
    actionButtonLabel: 'ENTER DECK 2 (OBSERVATION BAY)',
    completionLog: 'Breached Ceres Base Deck 1 into the Observation Bay level.',
    guardMonsterIds: [
      { id: 30, count: 2 }, // RAM WARRIOR
      { id: 27, count: 1 }, // RAM L.S. ROBOT
    ],
    nextDestination: { kind: 'sector', eclKey: 'ECL3_B49' },
    rewardXp: 350,
    rewardCredits: 250,
  },
  ECL3_B49: {
    eclKey: 'ECL3_B49',
    x: 3,
    y: 4,
    label: 'Docking Umbilical to Asteroid Vessel',
    actionButtonLabel: 'CROSS TO DOCKED VESSEL (SECTOR 3-50)',
    completionLog: 'Observation Bay intel logged — crossing umbilical to Sector 3-50.',
    guardMonsterIds: [
      { id: 17, count: 2 }, // HYPERCRAB
      { id: 18, count: 1 }, // HYPERSCORP
    ],
    npcVideoUrl: '/hd_assets/cutscenes/CS_NPC_TALON_INTRO.mp4',
    npcVideoTitle: 'TALON // CERES OBSERVATION BAY',
    npcStillKey: 'PIC3.DAX#75',
    nextDestination: { kind: 'sector', eclKey: 'ECL3_B50' },
    rewardXp: 400,
    rewardCredits: 300,
  },
  ECL3_B50: {
    eclKey: 'ECL3_B50',
    x: 15,
    y: 3,
    label: 'Vessel Command Bridge (Buck Rogers Contact)',
    actionButtonLabel: 'BREACH BRIDGE & EXTRACT CERES INTEL',
    completionLog: 'Asteroid Belt objective complete! Ceres intelligence uploaded to SCOT.DOS.',
    guardMonsterIds: [
      { id: 12, count: 2 }, // PIRATE WARRIOR
      { id: 13, count: 1 }, // PIRATE LEADER
      { id: 14, count: 1 }, // P. COMBAT ROBOT
    ],
    npcVideoUrl: '/hd_assets/cutscenes/CS_NPC_BUCK_INTRO.mp4',
    npcVideoTitle: 'CAPTAIN BUCK ROGERS // TACTICAL BRIEFING',
    npcStillKey: 'PIC9.DAX#62',
    nextDestination: { kind: 'hub', hub: 'solar_map' },
    setsFlag: 'act3AsteroidCleared',
    rewardXp: 700,
    rewardCredits: 650,
  },
  ECL3_B52: {
    eclKey: 'ECL3_B52',
    x: 4,
    y: 0,
    label: 'Boarded Warship Command Deck',
    actionButtonLabel: 'UNDOCK TO SOLAR SYSTEM',
    completionLog: 'Hostile warship neutralized and salvaged.',
    guardMonsterIds: [
      { id: 30, count: 2 }, // RAM WARRIOR
      { id: 28, count: 1 }, // RAM H.S. ROBOT
    ],
    nextDestination: { kind: 'hub', hub: 'solar_map' },
    rewardXp: 500,
    rewardCredits: 550,
  },
  ECL4_B65: {
    eclKey: 'ECL4_B65',
    x: 15,
    y: 15,
    label: 'Desert Runner Camp Rendezvous',
    actionButtonLabel: 'MEET RUNNER LEADERS & RETURN TO MARS MAP',
    completionLog: 'Allied with the Martian Desert Runners and located the secret route to Gradivus Mons!',
    guardMonsterIds: [
      { id: 20, count: 2 }, // RAM MAR CGENNIE
      { id: 30, count: 2 }, // RAM WARRIOR
    ],
    npcVideoUrl: '/hd_assets/cutscenes/CS_NPC_TUSKON_INTRO.mp4',
    npcVideoTitle: 'TUSKON // MARTIAN DESERT RUNNERS',
    npcStillKey: 'PIC4.DAX#59',
    nextDestination: { kind: 'hub', hub: 'mars_overland' },
    rewardXp: 450,
    rewardCredits: 400,
  },
  ECL4_B66: {
    eclKey: 'ECL4_B66',
    x: 10,
    y: 13,
    label: 'Gradivus Mons Command Core',
    actionButtonLabel: 'EXTRACT MARS INTEL & RETURN TO ORBIT',
    completionLog: 'Mars Base infiltrated! Tactical schematics uploaded to Salvation Station.',
    guardMonsterIds: [
      { id: 20, count: 2 }, // RAM MAR CGENNIE
      { id: 23, count: 1 }, // RAM ASSAULT BOT
      { id: 16, count: 1 }, // RAM G.D. GENNIE
    ],
    npcVideoUrl: '/hd_assets/cutscenes/CS_NPC_ATHA_INTRO.mp4',
    npcVideoTitle: 'ATHA // GRADIVUS MONS CONTACT',
    npcStillKey: 'PIC4.DAX#94',
    nextDestination: { kind: 'hub', hub: 'solar_map' },
    setsFlag: 'act4MarsCleared',
    rewardXp: 800,
    rewardCredits: 750,
  },
  ECL4_B67: {
    eclKey: 'ECL4_B67',
    x: 14,
    y: 0,
    label: 'Belt Outpost Detention Block',
    actionButtonLabel: 'COMPLETE OUTPOST OP & RETURN TO ORBIT',
    completionLog: 'Outpost garrison cleared! Returning to orbital helm.',
    guardMonsterIds: [
      { id: 20, count: 2 }, // RAM MAR CGENNIE
      { id: 24, count: 1 }, // RAM COMBAT BOT
      { id: 30, count: 2 }, // RAM WARRIOR
    ],
    nextDestination: { kind: 'hub', hub: 'solar_map' },
    rewardXp: 650,
    rewardCredits: 550,
  },
  ECL5_B81: {
    eclKey: 'ECL5_B81',
    x: 14,
    y: 0,
    label: 'Lowlands Inner Facility Access',
    actionButtonLabel: 'DESCEND TO INNER PLANT (SECTOR 5-82)',
    completionLog: 'Cleared the Venusian perimeter complex; descending to the manufacturing level.',
    guardMonsterIds: [
      { id: 22, count: 2 }, // RAM VEN CGENNIE
      { id: 15, count: 1 }, // RAM ASSASSIN
      { id: 30, count: 1 }, // RAM WARRIOR
    ],
    npcVideoUrl: '/hd_assets/cutscenes/CS_NPC_LEANDER_INTRO.mp4',
    npcVideoTitle: 'LEANDER // VENUSIAN LOWLANDS',
    npcStillKey: 'PIC5.DAX#60',
    nextDestination: { kind: 'sector', eclKey: 'ECL5_B82' },
    rewardXp: 500,
    rewardCredits: 400,
  },
  ECL5_B82: {
    eclKey: 'ECL5_B82',
    x: 1,
    y: 2,
    label: 'Venusian Assembly Control Core',
    actionButtonLabel: 'SABOTAGE PLANT & RETURN TO ORBIT',
    completionLog: 'Venusian manufacturing core neutralized! Final coordinates decoded.',
    guardMonsterIds: [
      { id: 22, count: 2 }, // RAM VEN CGENNIE
      { id: 28, count: 1 }, // RAM H.S. ROBOT
      { id: 15, count: 1 }, // RAM ASSASSIN
    ],
    nextDestination: { kind: 'hub', hub: 'solar_map' },
    setsFlag: 'act5VenusCleared',
    rewardXp: 850,
    rewardCredits: 800,
  },
  ECL5_B83: {
    eclKey: 'ECL5_B83',
    x: 0,
    y: 0,
    label: 'Venus Perimeter Extraction Point',
    actionButtonLabel: 'RETURN TO VENUS OVERLAND',
    completionLog: 'Venus perimeter secured! Returning to overland map.',
    guardMonsterIds: [
      { id: 28, count: 1 }, // RAM H.S. ROBOT
      { id: 30, count: 2 }, // RAM WARRIOR
      { id: 34, count: 1 }, // URSADDER
    ],
    nextDestination: { kind: 'hub', hub: 'venus_overland' },
    rewardXp: 550,
    rewardCredits: 450,
  },
  ECL6_B99: {
    eclKey: 'ECL6_B99',
    x: 2,
    y: 3,
    label: 'Spaceport Concourse (Wilma Deering Rendezvous)',
    actionButtonLabel: 'RENDEZVOUS WITH WILMA DEERING',
    completionLog: 'Colonel Wilma Deering delivered tactical clearance codes for the final assault!',
    npcVideoUrl: '/hd_assets/cutscenes/CS_ECL6_WILMA_BRIEFING.mp4',
    npcVideoTitle: 'COLONEL WILMA DEERING // RENDEZVOUS',
    npcStillKey: 'PIC6.DAX#91',
    nextDestination: { kind: 'hub', hub: 'solar_map' },
    setsFlag: 'act6SpaceportVisited',
    rewardXp: 500,
    rewardCredits: 600,
  },
  ECL6_B96: {
    eclKey: 'ECL6_B96',
    x: 15,
    y: 2,
    label: 'Mariposa Citadel Lift (Upper Level)',
    actionButtonLabel: 'ASCEND TO CITADEL COURT (SECTOR 6-97)',
    completionLog: 'Cleared Mariposa Lower Promenade; ascending to the Citadel Court.',
    guardMonsterIds: [
      { id: 45, count: 2 }, // MER. WARRIOR
      { id: 7, count: 1 }, // MER. LEADER
      { id: 9, count: 1 }, // MER. H.S. ROBOT
    ],
    npcVideoUrl: '/hd_assets/cutscenes/CS_NPC_MARAT_GREETING.mp4',
    npcVideoTitle: 'LORD MARAT // MARIPOSA CITADEL',
    npcStillKey: 'PIC6.DAX#85',
    nextDestination: { kind: 'sector', eclKey: 'ECL6_B97' },
    rewardXp: 650,
    rewardCredits: 600,
  },
  ECL6_B97: {
    eclKey: 'ECL6_B97',
    x: 0,
    y: 5,
    label: 'Core Reactor Security Bulkhead',
    actionButtonLabel: 'BREACH ZERO-G CORE (SECTOR 6-98)',
    completionLog: 'Passed the Citadel Court into the Zero-G Core Reactor!',
    guardMonsterIds: [
      { id: 9, count: 2 }, // MER. H.S. ROBOT
      { id: 23, count: 1 }, // RAM ASSAULT BOT
      { id: 24, count: 1 }, // RAM COMBAT BOT
    ],
    npcVideoUrl: '/hd_assets/cutscenes/CS_NPC_SUN_KING_INTRO.mp4',
    npcVideoTitle: 'MERCURY CITADEL // COURT AUDIENCE',
    npcStillKey: 'PIC6.DAX#97',
    nextDestination: { kind: 'sector', eclKey: 'ECL6_B98' },
    rewardXp: 750,
    rewardCredits: 700,
  },
  ECL6_B98: {
    eclKey: 'ECL6_B98',
    x: 0,
    y: 9,
    label: 'Doomsday Core Reactor Console',
    actionButtonLabel: 'OVERLOAD CORE & LAUNCH ESCAPE POD',
    completionLog: 'CORE REACTOR DESTROYED! Escaping to Salvation Station for Hero’s Welcome!',
    guardMonsterIds: [
      { id: 7, count: 1 }, // MER. LEADER
      { id: 21, count: 2 }, // RAM MER CGENNIE
      { id: 23, count: 1 }, // RAM ASSAULT BOT
      { id: 45, count: 1 }, // MER. WARRIOR
    ],
    npcStillKey: 'BIGPIC6.DAX#119',
    postCutsceneId: 'CS_ECL6_B98_TOWER_DESTRUCTION',
    nextDestination: { kind: 'campaign_victory' },
    setsFlag: 'act6FinaleCleared',
    rewardXp: 2000,
    rewardCredits: 2500,
  },
};

export function resolveObjectiveMonsters(
  bundle: GameDataBundle,
  obj: SectorObjective
): MonsterRecord[] {
  const out: MonsterRecord[] = [];
  for (const g of obj.guardMonsterIds ?? []) {
    const tmpl = bundle.monsters.find((m) => m.id === g.id) ?? bundle.monsters[0];
    if (!tmpl) continue;
    for (let i = 0; i < g.count; i++) out.push(tmpl);
  }
  return out;
}

export interface ShopListing {
  template: ItemTemplate;
  price: number;
  category: 'weapon' | 'armor' | 'supply';
  desc: string;
}

export function getShopCatalog(bundle: GameDataBundle): ShopListing[] {
  const weapons: ShopListing[] = [];
  const armors: ShopListing[] = [];
  const seen = new Set<string>();
  for (const t of bundle.items.templates) {
    if (!t.name || seen.has(t.name)) continue;
    const def = bundle.items.itemTypes[t.itemType];
    if (!def) continue;
    const isWpn = def.slot === 0 && (def.diceSides > 0 || def.range > 0);
    const isArmor = def.slot === 1 && (def.armorBonus ?? 0) > 0;
    if (!isWpn && !isArmor) continue;
    // Authentic Act 1 Salvation Depot parity: standard un-enhanced NEO issue only (no endgame +2/+3/+4 or 12,000 CR powered armor!)
    if ((t.plus ?? 0) > 0 || t.value <= 0 || t.value > 1200) continue;
    seen.add(t.name);
    const entry: ShopListing = {
      template: t,
      price: Math.max(25, t.value),
      category: isWpn ? 'weapon' : 'armor',
      desc: isWpn
        ? `DMG ${Math.max(1, def.diceCount)}d${Math.max(2, def.diceSides)}${def.damageBonus ? `+${def.damageBonus}` : ''} • RNG ${def.range || 1} • ROF ${Math.max(1, Math.floor((def.attacksPerTwoRounds || 2) / 2))}`
        : `ARMOR +${def.armorBonus ?? 0} AC`,
    };
    if (isWpn) weapons.push(entry);
    else armors.push(entry);
  }
  weapons.sort((a, b) => a.price - b.price);
  armors.sort((a, b) => a.price - b.price);

  // Sample evenly across low, mid, and high tiers so late-game rifles & powered armor are stocked!
  const pickTiers = (arr: ShopListing[], maxCount: number): ShopListing[] => {
    if (arr.length <= maxCount) return arr;
    const out: ShopListing[] = [];
    for (let i = 0; i < maxCount; i++) {
      const idx = Math.round((i * (arr.length - 1)) / (maxCount - 1));
      if (!out.includes(arr[idx])) out.push(arr[idx]);
    }
    return out;
  };

  return [...pickTiers(weapons, 12), ...pickTiers(armors, 9)].sort((a, b) => a.price - b.price);
}

// train.cpp:18-23 — Career XP thresholds with authentic Gold Box Level 8 cap.
// rules.json xpTable is 0-based: [lv2, lv3, lv4, lv5, lv6, lv7, lv8, lv9],
// so advancing from `level` to `level + 1` requires xpTable[level - 1].
export function xpNeededForNextLevel(level: number, rules?: RulesData, careerId?: number): number {
  if (level >= 8) return Infinity;
  if (rules && careerId !== undefined) {
    const career = rules.careers.find((c) => c.id === careerId);
    if (career && career.xpTable.length > 0) {
      const idx = Math.max(0, Math.min(career.xpTable.length - 1, level - 1));
      const threshold = career.xpTable[idx];
      if (typeof threshold === 'number' && threshold > 0) return threshold;
    }
  }
  return Math.max(500, level * 750);
}

export function canCharacterLevelUp(ch: Character, rules?: RulesData): boolean {
  if (ch.status === 'Dead' || ch.level >= 8) return false;
  return ch.xp >= xpNeededForNextLevel(ch.level, rules, ch.careerId);
}

export function levelUpCharacter(bundle: GameDataBundle, ch: Character): {
  newLevel: number;
  hpGain: number;
} {
  if (ch.level >= 8) {
    return { newLevel: ch.level, hpGain: 0 };
  }
  const career = bundle.rules.careers.find((c) => c.id === ch.careerId);
  const hd = career?.hitDie ?? 8;
  // train.cpp:25-42 (RollHPLevel): best of two hit dice + CON bonus (non-Warriors capped at +2), min +1
  const bestRoll = Math.max(rollDice(1, hd), rollDice(1, hd));
  const rawConBonus = abilityLookup(bundle.rules.abilityTables.conLevelBonus, ch.abilities[2] ?? 10);
  const conBonus = ch.careerId === 3 ? rawConBonus : Math.min(2, rawConBonus);
  const hpGain = Math.max(1, bestRoll + conBonus);

  ch.level += 1;
  ch.hpMax += hpGain;
  ch.hpCurrent = ch.hpMax;
  ch.negativeHp = 0;
  ch.status = 'Okay';

  // train.cpp:57-58: cap excess XP at nextLevelXp - 1 so a single promotion never skips levels
  if (ch.level < 8) {
    const nextLevelXp = xpNeededForNextLevel(ch.level, bundle.rules, ch.careerId);
    if (Number.isFinite(nextLevelXp) && ch.xp >= nextLevelXp) {
      ch.xp = nextLevelXp - 1;
    }
  }

  return { newLevel: ch.level, hpGain };
}

export function healSquadFull(party: Character[]): void {
  // OG Clinics (ECL1_B16/B17, ECL2_B33/B34, ECL3_B48/B50, ECL6_B99): restore all living operatives
  // (including Comatose) to Okay + full HP, skip Dead (3), and NEVER refill weapon ammo for free.
  for (const ch of party) {
    if (ch.status === 'Dead') continue;
    ch.hpCurrent = ch.hpMax;
    ch.negativeHp = 0;
    ch.status = 'Okay';
    ch.effects = [];
  }
}

export function campRestSquad(party: Character[], days = 1): { healedTotal: number; revivedCount: number } {
  // Exact OG travel.cpp:150-161 rest(n): wakes Unconscious (5) -> Okay (1), heals 1 HP/day for Okay.
  // Does NOT revive Dying/Comatose/Poisoned/Dead and NEVER refills ammo for free!
  const restDays = Math.max(1, Math.floor(days));
  let healedTotal = 0;
  let revivedCount = 0;
  for (const ch of party) {
    if (
      ch.status === 'Dead' ||
      ch.status === 'Comatose' ||
      ch.status === 'Dying' ||
      ch.status === 'Poisoned'
    ) {
      continue;
    }
    if (ch.status === 'Unconscious') {
      ch.status = 'Okay';
      ch.negativeHp = 0;
      revivedCount++;
    }
    if (ch.status === 'Okay') {
      const missing = Math.max(0, ch.hpMax - ch.hpCurrent);
      if (missing > 0) {
        const gain = Math.min(missing, restDays);
        ch.hpCurrent += gain;
        healedTotal += gain;
      }
    }
  }
  return { healedTotal, revivedCount };
}

const SAVE_PREFIX = 'brctd_remake_save_slot_';

export function saveCampaignSlot(slot: number, payload: SavedCampaignPayload): void {
  try {
    localStorage.setItem(`${SAVE_PREFIX}${slot}`, JSON.stringify(payload));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function loadCampaignSlot(slot: number): SavedCampaignPayload | null {
  try {
    const raw = localStorage.getItem(`${SAVE_PREFIX}${slot}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SavedCampaignPayload;
    if (!parsed || parsed.version !== 1 || !Array.isArray(parsed.party)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function deleteCampaignSlot(slot: number): boolean {
  try {
    const key = `${SAVE_PREFIX}${slot}`;
    if (localStorage.getItem(key) === null) return false;
    localStorage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

const SAVE_SLOT_LETTERS = ['AUTO', 'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I'] as const;

export function listSaveSlots(): Array<{ slot: number; summary: SaveSlotSummary | null }> {
  return [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((slot) => {
    const p = loadCampaignSlot(slot);
    if (!p) return { slot, summary: null };
    const actsCleared =
      (p.flags.act1CompoundCleared ? 1 : 0) +
      (p.flags.act2DerelictCleared ? 1 : 0) +
      (p.flags.act3AsteroidCleared ? 1 : 0) +
      (p.flags.act4MarsCleared ? 1 : 0) +
      (p.flags.act5VenusCleared ? 1 : 0) +
      (p.flags.act6FinaleCleared ? 1 : 0);
    return {
      slot,
      summary: {
        slot,
        label: slot === 0 ? 'AUTO-SAVE' : `SLOT ${slot} (${SAVE_SLOT_LETTERS[slot]})`,
        savedAt: p.savedAt,
        locationLabel: p.locationLabel,
        partySummary: `${p.party.length} Squad • Lv ${Math.max(...p.party.map((c) => c.level))}`,
        actsCleared,
      },
    };
  });
}
