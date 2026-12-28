import type {
  CutsceneEntry,
  Direction,
  DungeonEncounterRecord,
  EclBlock,
  GameDataBundle,
  GeoCell,
  GeoMap,
  MonsterRecord,
  PictureLoadRecord,
  PictureSequenceRecord,
  ZoneEventRecord,
} from './types';
import {
  applySectorDoorMutations,
  cloneGeoMap,
  type DoorMutationRecord,
  type EclDoorEventRule,
  getDoorStatusAhead,
  getEclDoorRule,
} from './eclDoorEvents';

export interface SectorInfo {
  eclKey: string;
  dataSet: number;
  blockId: number;
  geoId: number;
  label: string;
  isZeroG: boolean;
  isOutdoor: boolean;
  skyTheme: 'chicagorg_night' | 'mars_canyon' | 'venus_jungle' | 'indoor';
  wallPalette: {
    wallPrimary: number;
    wallAccent: number;
    floor: number;
    ceiling: number;
    doorGlow: number;
  };
}

// Non-spoiler structural sector registry mapped directly from parsed ECL & GEO blocks
export const SECTOR_LIST: SectorInfo[] = [
  {
    eclKey: 'ECL1_B16',
    dataSet: 1,
    blockId: 16,
    geoId: 16,
    label: 'SECTOR 1-16 // NEO HQ COMPOUND',
    isZeroG: false,
    isOutdoor: true,
    skyTheme: 'chicagorg_night',
    wallPalette: { wallPrimary: 0x64748b, wallAccent: 0x38bdf8, floor: 0x1b2130, ceiling: 0x0c0e2b, doorGlow: 0xe879f9 },
  },
  {
    eclKey: 'ECL1_B17',
    dataSet: 1,
    blockId: 17,
    geoId: 127,
    label: 'SECTOR 1-17 // SALVATION STATION',
    isZeroG: false,
    isOutdoor: false,
    skyTheme: 'indoor',
    wallPalette: { wallPrimary: 0x334155, wallAccent: 0x38bdf8, floor: 0x0f172a, ceiling: 0x020617, doorGlow: 0x38bdf8 },
  },
  {
    eclKey: 'ECL1_B18',
    dataSet: 1,
    blockId: 18,
    geoId: 16,
    label: 'SECTOR 1-18 // NEO HQ COMPOUND (RETURN)',
    isZeroG: false,
    isOutdoor: true,
    skyTheme: 'chicagorg_night',
    wallPalette: { wallPrimary: 0x64748b, wallAccent: 0x38bdf8, floor: 0x1b2130, ceiling: 0x0c0e2b, doorGlow: 0xe879f9 },
  },
  {
    eclKey: 'ECL2_B32',
    dataSet: 2,
    blockId: 32,
    geoId: 32,
    label: 'SECTOR 2-32 // ZERO-G ORBITAL HULL',
    isZeroG: true,
    isOutdoor: false,
    skyTheme: 'indoor',
    wallPalette: { wallPrimary: 0x6b2730, wallAccent: 0xe11d48, floor: 0x1b1218, ceiling: 0x2a1016, doorGlow: 0x38bdf8 },
  },
  {
    eclKey: 'ECL2_B33',
    dataSet: 2,
    blockId: 33,
    geoId: 32,
    label: 'SECTOR 2-33 // ZERO-G UPPER DECKS',
    isZeroG: true,
    isOutdoor: false,
    skyTheme: 'indoor',
    wallPalette: { wallPrimary: 0x6b2730, wallAccent: 0xe11d48, floor: 0x1b1218, ceiling: 0x2a1016, doorGlow: 0x38bdf8 },
  },
  {
    eclKey: 'ECL2_B34',
    dataSet: 2,
    blockId: 34,
    geoId: 127,
    label: 'SECTOR 2-34 // SOLAR SYSTEM TRANSIT',
    isZeroG: true,
    isOutdoor: false,
    skyTheme: 'indoor',
    wallPalette: { wallPrimary: 0x1e293b, wallAccent: 0x38bdf8, floor: 0x0f172a, ceiling: 0x020617, doorGlow: 0x38bdf8 },
  },
  {
    eclKey: 'ECL2_B35',
    dataSet: 2,
    blockId: 35,
    geoId: 35,
    label: 'SECTOR 2-35 // PSYCHE BIO-ASTEROID',
    isZeroG: true,
    isOutdoor: false,
    skyTheme: 'indoor',
    wallPalette: { wallPrimary: 0x6b2730, wallAccent: 0xe11d48, floor: 0x1b1218, ceiling: 0x2a1016, doorGlow: 0x22d3ee },
  },
  {
    eclKey: 'ECL3_B48',
    dataSet: 3,
    blockId: 48,
    geoId: 48,
    label: 'SECTOR 3-48 // CERES BASE DECK 1',
    isZeroG: false,
    isOutdoor: false,
    skyTheme: 'indoor',
    wallPalette: { wallPrimary: 0x3b388c, wallAccent: 0x38bdf8, floor: 0x1e1b4b, ceiling: 0x0f0e29, doorGlow: 0xa78bfa },
  },
  {
    eclKey: 'ECL3_B49',
    dataSet: 3,
    blockId: 49,
    geoId: 49,
    label: 'SECTOR 3-49 // CERES OBSERVATION BAY',
    isZeroG: false,
    isOutdoor: false,
    skyTheme: 'indoor',
    wallPalette: { wallPrimary: 0x312e81, wallAccent: 0x60a5fa, floor: 0x17153b, ceiling: 0x0b0a22, doorGlow: 0x38bdf8 },
  },
  {
    eclKey: 'ECL3_B50',
    dataSet: 3,
    blockId: 50,
    geoId: 50,
    label: 'SECTOR 3-50 // ASTEROID VESSEL ZERO-G',
    isZeroG: true,
    isOutdoor: false,
    skyTheme: 'indoor',
    wallPalette: { wallPrimary: 0x4b4b55, wallAccent: 0x10b981, floor: 0x18181b, ceiling: 0x09090b, doorGlow: 0x34d399 },
  },
  {
    eclKey: 'ECL3_B52',
    dataSet: 3,
    blockId: 52,
    geoId: 52,
    label: 'SECTOR 3-52 // HOSTILE CRUISER DECK',
    isZeroG: true,
    isOutdoor: false,
    skyTheme: 'indoor',
    wallPalette: { wallPrimary: 0x475569, wallAccent: 0xc084fc, floor: 0x1e1b2e, ceiling: 0x1e1036, doorGlow: 0x38bdf8 },
  },
  {
    eclKey: 'ECL4_B64',
    dataSet: 4,
    blockId: 64,
    geoId: 127,
    label: 'SECTOR 4-64 // MARS CANYON OVERLAND',
    isZeroG: false,
    isOutdoor: true,
    skyTheme: 'mars_canyon',
    wallPalette: { wallPrimary: 0x9a4626, wallAccent: 0xfbbf24, floor: 0x3b1708, ceiling: 0x1f0c14, doorGlow: 0x38bdf8 },
  },
  {
    eclKey: 'ECL4_B65',
    dataSet: 4,
    blockId: 65,
    geoId: 65,
    label: 'SECTOR 4-65 // MARS DESERT OUTPOST',
    isZeroG: false,
    isOutdoor: true,
    skyTheme: 'mars_canyon',
    wallPalette: { wallPrimary: 0x9a4626, wallAccent: 0xfbbf24, floor: 0x3b1708, ceiling: 0x1f0c14, doorGlow: 0x38bdf8 },
  },
  {
    eclKey: 'ECL4_B66',
    dataSet: 4,
    blockId: 66,
    geoId: 66,
    label: 'SECTOR 4-66 // GRADIVUS MONS BASE',
    isZeroG: false,
    isOutdoor: true,
    skyTheme: 'mars_canyon',
    wallPalette: { wallPrimary: 0x475569, wallAccent: 0xef4444, floor: 0x181c26, ceiling: 0x1c1926, doorGlow: 0x38bdf8 },
  },
  {
    eclKey: 'ECL4_B67',
    dataSet: 4,
    blockId: 67,
    geoId: 67,
    label: 'SECTOR 4-67 // JUNO ASTEROID BASE',
    isZeroG: true,
    isOutdoor: false,
    skyTheme: 'indoor',
    wallPalette: { wallPrimary: 0x52525b, wallAccent: 0xfbbf24, floor: 0x27272a, ceiling: 0x111113, doorGlow: 0x38bdf8 },
  },
  {
    eclKey: 'ECL5_B80',
    dataSet: 5,
    blockId: 80,
    geoId: 127,
    label: 'SECTOR 5-80 // VENUS LOWLANDS OVERLAND',
    isZeroG: false,
    isOutdoor: true,
    skyTheme: 'venus_jungle',
    wallPalette: { wallPrimary: 0x1e6038, wallAccent: 0xa3e635, floor: 0x0a291c, ceiling: 0x041e17, doorGlow: 0x38bdf8 },
  },
  {
    eclKey: 'ECL5_B81',
    dataSet: 5,
    blockId: 81,
    geoId: 81,
    label: 'SECTOR 5-81 // VENUS LOWLANDS ENTRY',
    isZeroG: false,
    isOutdoor: true,
    skyTheme: 'venus_jungle',
    wallPalette: { wallPrimary: 0x1e6038, wallAccent: 0xa3e635, floor: 0x0a291c, ceiling: 0x041e17, doorGlow: 0x4ade80 },
  },
  {
    eclKey: 'ECL5_B82',
    dataSet: 5,
    blockId: 82,
    geoId: 82,
    label: 'SECTOR 5-82 // VENUS MANUFACTURING CORE',
    isZeroG: false,
    isOutdoor: false,
    skyTheme: 'indoor',
    wallPalette: { wallPrimary: 0x14532d, wallAccent: 0x34d399, floor: 0x052e16, ceiling: 0x021a0c, doorGlow: 0xa3e635 },
  },
  {
    eclKey: 'ECL5_B83',
    dataSet: 5,
    blockId: 83,
    geoId: 81,
    label: 'SECTOR 5-83 // VENUS PERIMETER RETURN',
    isZeroG: false,
    isOutdoor: true,
    skyTheme: 'venus_jungle',
    wallPalette: { wallPrimary: 0x1e6038, wallAccent: 0xa3e635, floor: 0x0a291c, ceiling: 0x041e17, doorGlow: 0x4ade80 },
  },
  {
    eclKey: 'ECL6_B94',
    dataSet: 6,
    blockId: 94,
    geoId: 127,
    label: 'SECTOR 6-94 // MARIPOSA OUTER RING',
    isZeroG: false,
    isOutdoor: false,
    skyTheme: 'indoor',
    wallPalette: { wallPrimary: 0x254875, wallAccent: 0xfacc15, floor: 0x0c1b2e, ceiling: 0x060d18, doorGlow: 0x60a5fa },
  },
  {
    eclKey: 'ECL6_B95',
    dataSet: 6,
    blockId: 95,
    geoId: 99,
    label: 'SECTOR 6-95 // MERCURY ORBITAL APPROACH',
    isZeroG: true,
    isOutdoor: false,
    skyTheme: 'indoor',
    wallPalette: { wallPrimary: 0x254875, wallAccent: 0xfacc15, floor: 0x0c1b2e, ceiling: 0x060d18, doorGlow: 0x38bdf8 },
  },
  {
    eclKey: 'ECL6_B96',
    dataSet: 6,
    blockId: 96,
    geoId: 96,
    label: 'SECTOR 6-96 // MARIPOSA PROMENADE',
    isZeroG: false,
    isOutdoor: false,
    skyTheme: 'indoor',
    wallPalette: { wallPrimary: 0x2d3246, wallAccent: 0xfacc15, floor: 0x1c1714, ceiling: 0x261a0c, doorGlow: 0x38bdf8 },
  },
  {
    eclKey: 'ECL6_B97',
    dataSet: 6,
    blockId: 97,
    geoId: 97,
    label: 'SECTOR 6-97 // CITADEL THRONE COURT',
    isZeroG: true,
    isOutdoor: false,
    skyTheme: 'indoor',
    wallPalette: { wallPrimary: 0x302b48, wallAccent: 0xfde047, floor: 0x1c1614, ceiling: 0x2a1c0c, doorGlow: 0x38bdf8 },
  },
  {
    eclKey: 'ECL6_B98',
    dataSet: 6,
    blockId: 98,
    geoId: 98,
    label: 'SECTOR 6-98 // CORE REACTOR ZERO-G',
    isZeroG: true,
    isOutdoor: false,
    skyTheme: 'indoor',
    wallPalette: { wallPrimary: 0x3a2648, wallAccent: 0xfbbf24, floor: 0x1a1414, ceiling: 0x29180d, doorGlow: 0x38bdf8 },
  },
  {
    eclKey: 'ECL6_B99',
    dataSet: 6,
    blockId: 99,
    geoId: 99,
    label: 'SECTOR 6-99 // ORBITAL SPACEPORT',
    isZeroG: false,
    isOutdoor: false,
    skyTheme: 'indoor',
    wallPalette: { wallPrimary: 0x263854, wallAccent: 0xfacc15, floor: 0x171820, ceiling: 0x24190d, doorGlow: 0x22d3ee },
  },
];

export interface ExplorationState {
  sector: SectorInfo;
  geo: GeoMap;
  activeGeoId?: number;
  activeWallDefId?: number;
  ecl: EclBlock | null;
  x: number;
  y: number;
  facing: Direction; // 0=N, 1=E, 2=S, 3=W
  stepCount: number;
  explored: Set<string>;
  triggeredEvents: Set<string>;
  lastLog: string;
}

const DX = [0, 1, 0, -1];
const DY = [-1, 0, 1, 0];

export function markVisibleExplored(state: ExplorationState): void {
  state.explored.add(`${state.x},${state.y}`);
  const dir = state.facing;
  const leftDir = ((dir + 3) % 4) as Direction;
  const rightDir = ((dir + 1) % 4) as Direction;

  // Reveal immediate passable neighbors around the party
  for (let d = 0; d < 4; d++) {
    const c = canStepInDirection(state.geo, state.x, state.y, d as Direction);
    if (c.passable) {
      const nx = state.x + DX[d];
      const ny = state.y + DY[d];
      if (nx >= 0 && nx < state.geo.width && ny >= 0 && ny < state.geo.height) {
        state.explored.add(`${nx},${ny}`);
      }
    }
  }

  // Reveal straight line-of-sight cells ahead (up to 3 squares) and their immediate open sides
  let cx = state.x;
  let cy = state.y;
  for (let step = 0; step < 3; step++) {
    const fwd = canStepInDirection(state.geo, cx, cy, dir);
    if (!fwd.passable || fwd.isDoor) break;
    cx += DX[dir];
    cy += DY[dir];
    if (cx < 0 || cx >= state.geo.width || cy < 0 || cy >= state.geo.height) break;
    state.explored.add(`${cx},${cy}`);
    for (const side of [leftDir, rightDir]) {
      const sc = canStepInDirection(state.geo, cx, cy, side);
      if (sc.passable && !sc.isDoor) {
        const sx = cx + DX[side];
        const sy = cy + DY[side];
        if (sx >= 0 && sx < state.geo.width && sy >= 0 && sy < state.geo.height) {
          state.explored.add(`${sx},${sy}`);
        }
      }
    }
  }
}

export function loadSector(
  bundle: GameDataBundle,
  eclKey: string,
  doorMutations: DoorMutationRecord[] = []
): ExplorationState {
  const sector = SECTOR_LIST.find((s) => s.eclKey === eclKey) ?? SECTOR_LIST[0];
  const dsKey = `dataset_${sector.dataSet}`;
  const rawGeo =
    bundle.maps[dsKey]?.geoBlocks[String(sector.geoId)] ??
    Object.values(bundle.maps['dataset_1'].geoBlocks)[0];
  // Always clone GEO map per sector load so door unlocks & battle-seals never mutate shared bundle.maps!
  const geo = cloneGeoMap(rawGeo);
  applySectorDoorMutations(geo, sector.eclKey, doorMutations);
  const ecl = bundle.eventTrees[sector.eclKey] ?? null;
  const secData = bundle.sectorEvents?.sectors?.[sector.eclKey];

  let sx = secData?.startX ?? 5;
  let sy = secData?.startY ?? 5;
  const sf: Direction = (secData?.startFacing ?? 0) as Direction;

  if (secData === undefined) {
    outer: for (let y = 1; y < 15; y++) {
      for (let x = 1; x < 15; x++) {
        const cell = geo.grid[y][x];
        const openSides = [0, 1, 2, 3].filter((d) => cell.walls[d] === 0 || cell.barriers[d] === 1).length;
        if (openSides >= 2) {
          sx = x;
          sy = y;
          break outer;
        }
      }
    }
  }

  const state: ExplorationState = {
    sector,
    geo,
    activeGeoId: sector.geoId,
    activeWallDefId: 0,
    ecl,
    x: sx,
    y: sy,
    facing: sf,
    stepCount: 0,
    explored: new Set<string>([`${sx},${sy}`]),
    triggeredEvents: new Set<string>(),
    lastLog: `Entered ${sector.label} at (${sx}, ${sy}).`,
  };
  markVisibleExplored(state);
  return state;
}

export function getCell(geo: GeoMap, x: number, y: number): GeoCell {
  const wx = ((x % geo.width) + geo.width) % geo.width;
  const wy = ((y % geo.height) + geo.height) % geo.height;
  return geo.grid[wy][wx];
}

export function canStepInDirection(
  geo: GeoMap,
  x: number,
  y: number,
  dir: Direction,
  eclKey?: string
): {
  passable: boolean;
  isDoor: boolean;
  wallType: number;
} {
  const cell = getCell(geo, x, y);
  const w = cell.walls[dir];
  const b = cell.barriers[dir];
  // Prevent stepping outside the 0..15 grid boundary
  const nx = x + DX[dir];
  const ny = y + DY[dir];
  if (nx < 0 || nx >= geo.width || ny < 0 || ny >= geo.height) {
    return { passable: false, isDoor: false, wallType: w || 5 };
  }
  if (w === 0) return { passable: true, isDoor: false, wallType: 0 };
  if (b === 1) return { passable: true, isDoor: true, wallType: w };
  // Authentic OG ECL3_B48 & ECL3_B49 preInput (0x80DF/0x80EA & 0x8067/0x8072):
  // Ceres Base bulkhead doors (wall 7 & wall 13) have barrier=0 and are stepped through via script!
  if ((eclKey === 'ECL3_B48' || eclKey === 'ECL3_B49') && (w === 7 || w === 13)) {
    return { passable: true, isDoor: true, wallType: w };
  }
  return { passable: false, isDoor: false, wallType: w };
}

export interface StepResult {
  moved: boolean;
  passedDoor: boolean;
  prevX?: number;
  prevY?: number;
  enteredFacing?: Direction;
  doorRule?: EclDoorEventRule | null;
  blockedDoorStatus?: 'open' | 'open_door' | 'one_way_door' | 'locked_door' | 'sealed_door' | 'wall';
  eventId: number;
  triggeredCutscene: CutsceneEntry | null;
  triggeredPictureLoad: PictureLoadRecord | null;
  triggeredZoneEvent: {
    eventId: number;
    record: ZoneEventRecord;
    spriteEncounter: {
      record: DungeonEncounterRecord;
      startDistance: number;
      advanceSteps: number;
    } | null;
    monsters: MonsterRecord[];
  } | null;
  triggeredEncounter: {
    record: DungeonEncounterRecord;
    startDistance: number;
    advanceSteps: number;
  } | null;
  triggerEncounter: boolean;
  message: string;
}

// OG DOS steps_ahead: counts open passable squares straight ahead in current facing (max 5)
export function countStepsAhead(geo: GeoMap, x: number, y: number, facing: Direction): number {
  let cx = x;
  let cy = y;
  let steps = 0;
  for (let i = 0; i < 5; i++) {
    const check = canStepInDirection(geo, cx, cy, facing);
    if (!check.passable || check.isDoor) break;
    cx += DX[facing];
    cy += DY[facing];
    steps++;
  }
  return steps;
}

export function getSectorEncounters(
  bundle: GameDataBundle,
  eclKey: string
): DungeonEncounterRecord[] {
  return bundle.dungeonEncounters.encounters.filter(
    (enc) => enc.ecl === eclKey && Boolean(enc.canonical_sprite)
  );
}

export function getSectorPictureLoads(bundle: GameDataBundle, eclKey: string): PictureLoadRecord[] {
  return bundle.cutsceneBeats.picture_loads.filter(
    (pl) => pl.ecl === eclKey && pl.picture_key && pl.picture_kind !== 'none'
  );
}

export function getSectorPictureSequences(
  bundle: GameDataBundle,
  eclKey: string
): PictureSequenceRecord[] {
  return bundle.cutsceneBeats.picture_sequences.filter(
    (seq) => seq.ecl === eclKey && seq.picture_key && seq.cutscene_candidate
  );
}

// Exact OG ECL2_B32 (Derelict Vessel) multi-deck coordinate tables from ECL2.DAX#32 (0xA3CD & 0xA3E1)
export const ECL2_AIRSHAFT_COORDS: Record<number, { x: number; y: number }> = {
  1: { x: 5, y: 5 },
  2: { x: 0, y: 10 },
  3: { x: 0, y: 0 },
  4: { x: 10, y: 10 },
  5: { x: 11, y: 5 },
  6: { x: 11, y: 0 },
  7: { x: 6, y: 0 },
  8: { x: 6, y: 12 },
  9: { x: 0, y: 6 },
};

export const ECL2_LADDER_COORDS: Record<number, { x: number; y: number }> = {
  1: { x: 5, y: 10 },
  2: { x: 0, y: 15 },
  3: { x: 0, y: 5 },
  4: { x: 10, y: 15 },
};

/**
 * Resolves the exact OG deck number (1..9) on ECL2_B32 from the squad's current GEO2#32 tile.
 * Deck regions match the exact ECL2.DAX#32 airshaft & ladder coordinate tables.
 */
export function getEcl2DeckNumber(x: number, y: number): number {
  for (const [deckStr, pos] of Object.entries(ECL2_AIRSHAFT_COORDS)) {
    if ((pos.x === x && pos.y === y) || (pos.x + 1 === x && pos.y === y)) {
      return Number(deckStr);
    }
  }
  for (const [deckStr, pos] of Object.entries(ECL2_LADDER_COORDS)) {
    if (pos.x === x && pos.y === y) return Number(deckStr);
  }
  // Nearest airshaft region on the 16x16 multi-deck GEO2#32 map
  let bestDeck = 2;
  let bestDist = Infinity;
  for (const [deckStr, pos] of Object.entries(ECL2_AIRSHAFT_COORDS)) {
    const d = Math.abs(x - (pos.x + 1)) + Math.abs(y - pos.y);
    if (d < bestDist) {
      bestDist = d;
      bestDeck = Number(deckStr);
    }
  }
  return bestDeck;
}

export function resolveZoneMonsters(
  bundle: GameDataBundle,
  zone: ZoneEventRecord,
  maxTotal = 4
): MonsterRecord[] {
  const enemies: MonsterRecord[] = [];
  const allies: MonsterRecord[] = [];
  for (const sp of zone.monsters) {
    const tmpl =
      bundle.monsters.find((m) => m.id === sp.monsterId) ??
      bundle.monsters[sp.monsterId % Math.max(1, bundle.monsters.length)];
    if (!tmpl) continue;
    const isAlly = tmpl.side === 0;
    const count = Math.max(1, Math.min(isAlly ? 3 : maxTotal, sp.count));
    for (let i = 0; i < count; i++) {
      if (isAlly) allies.push(tmpl);
      else enemies.push(tmpl);
    }
  }
  if (enemies.length === 0 && zone.hasCombat) {
    return bundle.monsters.filter((m) => m.side !== 0).slice(0, 3);
  }
  return [...enemies.slice(0, maxTotal), ...allies.slice(0, 3)];
}

export function stepParty(
  bundle: GameDataBundle,
  state: ExplorationState,
  forward: boolean,
  unlockedDoorZones?: Set<string>
): StepResult {
  const dir = (forward ? state.facing : (state.facing + 2) % 4) as Direction;
  const prevX = state.x;
  const prevY = state.y;
  const check = canStepInDirection(state.geo, state.x, state.y, dir, state.sector.eclKey);
  if (!check.passable) {
    const blockedDoorStatus = getDoorStatusAhead(state.geo, state.x, state.y, dir);
    const blockMsg =
      blockedDoorStatus === 'sealed_door'
        ? 'Bulkhead door is blast-sealed from this side (one-way seal)!'
        : blockedDoorStatus === 'locked_door'
        ? 'Security door is locked!'
        : 'Bulkhead blocks movement.';
    return {
      moved: false,
      passedDoor: false,
      prevX,
      prevY,
      enteredFacing: dir,
      blockedDoorStatus,
      doorRule: null,
      eventId: 0,
      triggeredCutscene: null,
      triggeredPictureLoad: null,
      triggeredZoneEvent: null,
      triggeredEncounter: null,
      triggerEncounter: false,
      message: blockMsg,
    };
  }

  state.x += DX[dir];
  state.y += DY[dir];
  state.stepCount += 1;
  markVisibleExplored(state);

  const cell = getCell(state.geo, state.x, state.y);
  let triggeredZoneEvent: StepResult['triggeredZoneEvent'] = null;
  let doorRule: EclDoorEventRule | null = null;
  let message = check.isDoor
    ? `Passed through doorway to (${state.x}, ${state.y}).`
    : `Moved to (${state.x}, ${state.y}).`;

  if (cell.event > 0) {
    const maskedEvent = cell.event & 63;
    const zoneKey = `zone:${state.sector.eclKey}:${cell.event}`;
    const secondVisitKey = `zone2:${state.sector.eclKey}:${cell.event}`;
    const secData = bundle.sectorEvents?.sectors?.[state.sector.eclKey];
    const zoneRec =
      secData?.events?.[String(cell.event)] ??
      (maskedEvent > 0 ? secData?.events?.[String(maskedEvent)] : undefined) ??
      null;
    const matchedDoorRule = getEclDoorRule(bundle.doorEvents, state.sector.eclKey, cell.event, dir);
    const isLockedDoorActive = Boolean(
      matchedDoorRule &&
        matchedDoorRule.kind === 'step_back_locked' &&
        !unlockedDoorZones?.has(zoneKey)
    );
    const isOneShotPush = Boolean(matchedDoorRule?.kind === 'step_back_forced' && matchedDoorRule.oneShotPush);
    const alreadyTriggeredFirst = state.triggeredEvents.has(zoneKey);
    // Dedicated multi-deck / multi-floor / ship-boarding runtimes manage their own repeatable lifts & flags!
    const isRepeatableDeckTransit =
      (state.sector.eclKey === 'ECL2_B32' && cell.event >= 2 && cell.event <= 37) ||
      (state.sector.eclKey === 'ECL3_B52' && maskedEvent >= 1 && maskedEvent <= 15) ||
      ((state.sector.eclKey === 'ECL3_B50' ||
        state.sector.eclKey === 'ECL5_B82' ||
        state.sector.eclKey === 'ECL6_B97') &&
        maskedEvent === 1) ||
      (state.sector.eclKey === 'ECL6_B98' && (maskedEvent === 1 || maskedEvent === 2));

    if (isOneShotPush && alreadyTriggeredFirst) {
      // Authentic OG two-stage one-shot pushback (e.g., ECL1_B16 Zone 18 -> 0x9A6C second-visit aftermath,
      // ECL6_B96 Zone 15 -> 0x935E ambush if re-entered). Do NOT push back again!
      if (!state.triggeredEvents.has(secondVisitKey)) {
        state.triggeredEvents.add(secondVisitKey);
        const lineIds = (matchedDoorRule?.secondVisitLineIds ?? []).filter((id) =>
          bundle.dialogueLineById.has(id)
        );
        const triggersCombat = Boolean(matchedDoorRule?.secondVisitTriggersCombat);
        if (lineIds.length > 0 || triggersCombat) {
          const maxMob = state.sector.eclKey === 'ECL1_B16' ? 3 : 4;
          const monsters = triggersCombat && zoneRec ? resolveZoneMonsters(bundle, zoneRec, maxMob) : [];
          triggeredZoneEvent = {
            eventId: cell.event,
            record: {
              handlerAddr: zoneRec?.handlerAddr ?? '0x0000',
              lineIds,
              spriteEncId: null,
              pictureKey: null,
              monsters: triggersCombat ? zoneRec?.monsters ?? [] : [],
              hasCombat: triggersCombat,
              hasTreasure: false,
              eclTransition: null,
            },
            spriteEncounter: null,
            monsters,
          };
          message = triggersCombat
            ? `ZONE ${cell.event}: Ambush triggered upon re-entry!`
            : `ZONE ${cell.event}: Aftermath discovered at (${state.x}, ${state.y}).`;
        }
      }
    } else {
      const isRepeatablePushOrTeleport = Boolean(
        isRepeatableDeckTransit ||
          (matchedDoorRule &&
            (isLockedDoorActive ||
              (matchedDoorRule.kind === 'step_back_forced' && !isOneShotPush) ||
              matchedDoorRule.kind === 'teleport'))
      );

      if ((zoneRec || matchedDoorRule) && (isRepeatablePushOrTeleport || !alreadyTriggeredFirst)) {
        if (!isRepeatablePushOrTeleport) {
          state.triggeredEvents.add(zoneKey);
        }
        doorRule = isLockedDoorActive || matchedDoorRule?.kind !== 'step_back_locked' ? matchedDoorRule : null;

        if (zoneRec) {
          let spriteEncounter: NonNullable<StepResult['triggeredZoneEvent']>['spriteEncounter'] = null;
          if (zoneRec.spriteEncId) {
            const enc = bundle.dungeonEncounters.encounters.find(
              (e) => e.id === zoneRec.spriteEncId && Boolean(e.canonical_sprite)
            );
            if (enc) {
              const stepsAhead = countStepsAhead(state.geo, state.x, state.y, state.facing);
              const maxDist = enc.max_dist ?? 0;
              const startDistance = Math.min(2, Math.min(maxDist, stepsAhead));
              spriteEncounter = {
                record: enc,
                startDistance,
                advanceSteps: enc.advance_steps,
              };
            }
          }

          const maxMob = state.sector.eclKey === 'ECL1_B16' ? 3 : 4;
          const monsters = zoneRec.hasCombat ? resolveZoneMonsters(bundle, zoneRec, maxMob) : [];
          triggeredZoneEvent = {
            eventId: cell.event,
            record: zoneRec,
            spriteEncounter,
            monsters,
          };
          message = zoneRec.hasCombat
            ? `ZONE ${cell.event}: Hostile contact engaged (${monsters.length} targets)!`
            : doorRule?.logMessage || `ZONE ${cell.event}: Sector event logged.`;
        } else if (doorRule) {
          message = doorRule.logMessage;
        }
      }
    }
  }

  state.lastLog = message;
  return {
    moved: true,
    passedDoor: check.isDoor,
    prevX,
    prevY,
    enteredFacing: dir,
    doorRule,
    eventId: cell.event,
    triggeredCutscene: null,
    triggeredPictureLoad: null,
    triggeredZoneEvent,
    triggeredEncounter: null,
    triggerEncounter: false,
    message,
  };
}
