// Tile-by-Tile Planetary Overland Trekker Engine (Mars ECL4_B64 & Venus ECL5_B80)
// Inspired by the 1990 Gold Box travel stepping loop (reference/brctd-port/src/game/travel.cpp)

export const OVERLAND_GRID_WIDTH = 12;
export const OVERLAND_GRID_HEIGHT = 8;

export interface OverlandLandmark {
  id: string;
  eclKey: string;
  label: string;
  desc: string;
  gx: number;
  gy: number;
  isPrimary: boolean;
  isAuxiliary?: boolean;
}

export interface OverlandTrekState {
  planet: 'mars' | 'venus';
  width: number;
  height: number;
  x: number;
  y: number;
  hoursElapsed: number;
  stepsTaken: number;
  visitedTiles: string[];
  discoveredLandmarks: string[];
  lastLog: string;
}

export interface OverlandStepResult {
  moved: boolean;
  hoursAdded: number;
  reachedLandmark: OverlandLandmark | null;
  wildernessEncounter: boolean;
  hazardFound: boolean;
  cacheFound: boolean;
  log: string;
}

const MARS_LANDMARKS: readonly OverlandLandmark[] = [
  {
    id: 'mars_landing',
    eclKey: 'ECL4_B64',
    label: 'Landing Zone',
    desc: 'NEO lander touchdown pad • Orbital extraction & surface staging point',
    gx: 1,
    gy: 4,
    isPrimary: false,
  },
  {
    id: 'ECL4_B65',
    eclKey: 'ECL4_B65',
    label: 'Desert Runner Outpost',
    desc: 'Sector 4-65 • Surface settlement & regional recon contact',
    gx: 3,
    gy: 3,
    isPrimary: true,
  },
  {
    id: 'ECL4_B66',
    eclKey: 'ECL4_B66',
    label: 'Gradivus Mons Base',
    desc: 'Sector 4-66 • Primary Act 4 tactical command facility',
    gx: 8,
    gy: 2,
    isPrimary: true,
  },
  {
    id: 'ECL4_B67',
    eclKey: 'ECL4_B67',
    label: 'Juno Orbital Beacon',
    desc: 'Sector 4-67 • Optional orbital relay & detention sector uplink',
    gx: 7,
    gy: 6,
    isPrimary: false,
  },
];

const VENUS_LANDMARKS: readonly OverlandLandmark[] = [
  {
    id: 'venus_landing',
    eclKey: 'ECL5_B80',
    label: 'Landing Zone',
    desc: 'NEO lander touchdown pad • Lowlands extraction & staging point',
    gx: 1,
    gy: 5,
    isPrimary: false,
  },
  {
    id: 'ECL5_B81',
    eclKey: 'ECL5_B81',
    label: 'Lowlands Facility Entry',
    desc: 'Sector 5-81 • Act 5 jungle perimeter & outer complex entry',
    gx: 4,
    gy: 4,
    isPrimary: true,
  },
  {
    id: 'ECL5_B82',
    eclKey: 'ECL5_B82',
    label: 'Manufacturing Core',
    desc: 'Sector 5-82 • Primary Act 5 deep assembly complex',
    gx: 8,
    gy: 3,
    isPrimary: true,
  },
  {
    id: 'ECL5_B83',
    eclKey: 'ECL5_B83',
    label: 'Bio-Hazard Trench',
    desc: 'Sector 5-83 • Auxiliary geothermal fissure & hazardous salvage zone',
    gx: 9,
    gy: 6,
    isPrimary: false,
    isAuxiliary: true,
  },
];

const MARS_TERRAIN_FLAVOR = [
  'red canyon flats',
  'wind-scoured basalt ridge',
  'rusted dust basin',
  'fractured crater rim',
  'dry arroyo channel',
];

const VENUS_TERRAIN_FLAVOR = [
  'dense sulfuric canopy',
  'steaming lowlands mire',
  'moss-choked basalt shelf',
  'thermal mist clearing',
  'overgrown sinkhole ridge',
];

export function tileKey(gx: number, gy: number): string {
  return `${gx},${gy}`;
}

export function isLandingZoneLandmark(lm: OverlandLandmark): boolean {
  return lm.id === 'mars_landing' || lm.id === 'venus_landing';
}

export function getPlanetLandmarks(planet: 'mars' | 'venus'): OverlandLandmark[] {
  const source = planet === 'mars' ? MARS_LANDMARKS : VENUS_LANDMARKS;
  return source.map((lm) => ({ ...lm }));
}

export function getLandmarkAt(
  planet: 'mars' | 'venus',
  gx: number,
  gy: number
): OverlandLandmark | null {
  const source = planet === 'mars' ? MARS_LANDMARKS : VENUS_LANDMARKS;
  const found = source.find((lm) => lm.gx === gx && lm.gy === gy);
  return found ? { ...found } : null;
}

export function formatOverlandClock(hoursElapsed: number): string {
  const safeHours = Math.max(0, Math.floor(hoursElapsed));
  const day = Math.floor(safeHours / 24) + 1;
  const hour = safeHours % 24;
  return `Day ${day} • ${String(hour).padStart(2, '0')}:00`;
}

export function computeStepToward(
  fromX: number,
  fromY: number,
  toX: number,
  toY: number
): { dx: number; dy: number } {
  const deltaX = toX - fromX;
  const deltaY = toY - fromY;
  if (deltaX === 0 && deltaY === 0) return { dx: 0, dy: 0 };
  if (Math.abs(deltaX) >= Math.abs(deltaY)) {
    return { dx: Math.sign(deltaX), dy: 0 };
  }
  return { dx: 0, dy: Math.sign(deltaY) };
}

export function revealAroundTile(state: OverlandTrekState, cx: number, cy: number): void {
  const visited = new Set(state.visitedTiles);
  const offsets: ReadonlyArray<[number, number]> = [
    [0, 0],
    [0, -1],
    [1, 0],
    [0, 1],
    [-1, 0],
  ];
  for (const [ox, oy] of offsets) {
    const nx = cx + ox;
    const ny = cy + oy;
    if (nx >= 0 && nx < state.width && ny >= 0 && ny < state.height) {
      visited.add(tileKey(nx, ny));
    }
  }
  state.visitedTiles = Array.from(visited);

  const discovered = new Set(state.discoveredLandmarks);
  for (const lm of getPlanetLandmarks(state.planet)) {
    const manhattan = Math.abs(lm.gx - cx) + Math.abs(lm.gy - cy);
    if (manhattan <= 1) {
      discovered.add(lm.id);
    }
  }
  state.discoveredLandmarks = Array.from(discovered);
}

export function createOverlandTrekState(planet: 'mars' | 'venus'): OverlandTrekState {
  const startX = 1;
  const startY = planet === 'mars' ? 4 : 5;
  const eclCode = planet === 'mars' ? 'ECL4_B64' : 'ECL5_B80';
  const planetLabel = planet === 'mars' ? 'Mars' : 'Venus';

  const state: OverlandTrekState = {
    planet,
    width: OVERLAND_GRID_WIDTH,
    height: OVERLAND_GRID_HEIGHT,
    x: startX,
    y: startY,
    hoursElapsed: 0,
    stepsTaken: 0,
    visitedTiles: [],
    discoveredLandmarks: [],
    lastLog: `NEO Lander deployed at ${planetLabel} Landing Zone (${startX}, ${startY}). Surface telemetry active across ${eclCode}.`,
  };

  revealAroundTile(state, startX, startY);
  return state;
}

export function stepOverlandTrek(
  state: OverlandTrekState,
  dx: number,
  dy: number
): OverlandStepResult {
  const stepDx = Math.max(-1, Math.min(1, Math.trunc(dx)));
  const stepDy = Math.max(-1, Math.min(1, Math.trunc(dy)));

  const nextX = Math.max(0, Math.min(state.width - 1, state.x + stepDx));
  const nextY = Math.max(0, Math.min(state.height - 1, state.y + stepDy));

  if (nextX === state.x && nextY === state.y) {
    const log = `Sector perimeter reached at (${state.x}, ${state.y}) — unable to advance further in that direction.`;
    state.lastLog = log;
    return {
      moved: false,
      hoursAdded: 0,
      reachedLandmark: null,
      wildernessEncounter: false,
      hazardFound: false,
      cacheFound: false,
      log,
    };
  }

  state.x = nextX;
  state.y = nextY;
  const hoursAdded = 2;
  state.hoursElapsed += hoursAdded;
  state.stepsTaken += 1;

  revealAroundTile(state, nextX, nextY);

  const reachedLandmark = getLandmarkAt(state.planet, nextX, nextY);
  if (reachedLandmark) {
    if (!state.discoveredLandmarks.includes(reachedLandmark.id)) {
      state.discoveredLandmarks.push(reachedLandmark.id);
    }
    const log = `Arrived at ${reachedLandmark.label} (${nextX}, ${nextY}) [+${hoursAdded}h • ${formatOverlandClock(state.hoursElapsed)}].`;
    state.lastLog = log;
    return {
      moved: true,
      hoursAdded,
      reachedLandmark,
      wildernessEncounter: false,
      hazardFound: false,
      cacheFound: false,
      log,
    };
  }

  // Mutually exclusive wilderness event roll:
  // ~16% Wilderness Patrol Encounter | ~8% Overland Supply Cache | ~6% Environmental Hazard
  const roll = Math.random();
  if (roll < 0.16) {
    const log =
      state.planet === 'mars'
        ? `HOSTILE CONTACT! Martian wilderness patrol intercepted rover at grid (${nextX}, ${nextY}) [+${hoursAdded}h]!`
        : `HOSTILE CONTACT! Venusian lowlands patrol emerged from the mist at grid (${nextX}, ${nextY}) [+${hoursAdded}h]!`;
    state.lastLog = log;
    return {
      moved: true,
      hoursAdded,
      reachedLandmark: null,
      wildernessEncounter: true,
      hazardFound: false,
      cacheFound: false,
      log,
    };
  }

  if (roll < 0.24) {
    const log =
      state.planet === 'mars'
        ? `SUPPLY CACHE! Surface sweep located a sealed NEO emergency drop pod at (${nextX}, ${nextY}) [+${hoursAdded}h].`
        : `SUPPLY CACHE! Thermal sensors uncovered an intact expedition locker at (${nextX}, ${nextY}) [+${hoursAdded}h].`;
    state.lastLog = log;
    return {
      moved: true,
      hoursAdded,
      reachedLandmark: null,
      wildernessEncounter: false,
      hazardFound: false,
      cacheFound: true,
      log,
    };
  }

  if (roll < 0.30) {
    const log =
      state.planet === 'mars'
        ? `ENVIRONMENTAL HAZARD! Martian dust squall & rockslide battered the squad at (${nextX}, ${nextY}) [+${hoursAdded}h]!`
        : `ENVIRONMENTAL HAZARD! Corrosive thermal vent & acidic mist surged across (${nextX}, ${nextY}) [+${hoursAdded}h]!`;
    state.lastLog = log;
    return {
      moved: true,
      hoursAdded,
      reachedLandmark: null,
      wildernessEncounter: false,
      hazardFound: true,
      cacheFound: false,
      log,
    };
  }

  const terrainList = state.planet === 'mars' ? MARS_TERRAIN_FLAVOR : VENUS_TERRAIN_FLAVOR;
  const terrain = terrainList[(nextX * 5 + nextY * 3) % terrainList.length];
  const log = `Rover crossed ${terrain} to (${nextX}, ${nextY}) [+${hoursAdded}h • ${formatOverlandClock(state.hoursElapsed)}]. Perimeter clear.`;
  state.lastLog = log;
  return {
    moved: true,
    hoursAdded,
    reachedLandmark: null,
    wildernessEncounter: false,
    hazardFound: false,
    cacheFound: false,
    log,
  };
}
