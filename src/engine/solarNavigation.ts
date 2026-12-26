import type { CampaignFlags } from './campaignState';
import type { PersistentShipState } from './shipSystems';

export const SOLAR_GRID_SIZE = 22;
export const SOLAR_SUN_X = 11;
export const SOLAR_SUN_Y = 10;

export type SolarBodyKind = 'planet' | 'asteroid' | 'outer';

export interface SolarLandingOption {
  id: string;
  label: string;
  subtitle: string;
  action:
    | { kind: 'salvation' }
    | { kind: 'spaceport'; portName: string; flavor: string }
    | { kind: 'overland'; planet: 'mars' | 'venus' }
    | { kind: 'sector'; eclKey: string }
    | { kind: 'auxiliary'; eclKey: string }
    | { kind: 'salvage_asteroid'; bodyId: string };
  requiresMercuryUnlock?: boolean;
}

export interface SolarBodyDef {
  id: string;
  name: string;
  kind: SolarBodyKind;
  orbitRadius: number; // in grid tiles around (11, 10)
  startAngleDeg: number;
  orbitSpeed: number; // degrees per orbitPhase tick
  color: string;
  accentColor: string;
  visualRadiusPx: number;
  still: string;
  video: string;
  hasMoon?: boolean;
  moonName?: string;
  description: string;
  options: SolarLandingOption[];
}

export interface SolarBodyPosition {
  def: SolarBodyDef;
  gx: number;
  gy: number;
  fx: number;
  fy: number;
}

export interface SolarNavState {
  shipX: number;
  shipY: number;
  heading: number; // 0=N, 1=NE, 2=E, 3=SE, 4=S, 5=SW, 6=W, 7=NW
  stepAccum: number; // OG ship(0x34): +3 per step; >31 advances orbitPhase
  orbitPhase: number; // OG ship(0x36): 0..223
  trail: Array<{ x: number; y: number }>;
  salvagedBodies: string[];
}

export interface DeepSpaceEncounter {
  kind: 'ram_patrol' | 'ram_cruiser' | 'ram_heavy' | 'civilian_freighter' | 'distress_beacon';
  title: string;
  subtitle: string;
  enemyShipIndex: number; // 0=Hubble, 1=Adder, 2=Mohave, 3=Flare, 4=Liberator
  canHail: boolean;
  canAskHelp: boolean;
}

export const SOLAR_BODIES: SolarBodyDef[] = [
  {
    id: 'mercury',
    name: 'MERCURY',
    kind: 'planet',
    orbitRadius: 2.35,
    startAngleDeg: 35,
    orbitSpeed: 6.0,
    color: '#a89f91',
    accentColor: '#f59e0b',
    visualRadiusPx: 10,
    still: '/hd_assets/stills/PIC2_70.png',
    video: '/hd_assets/cutscenes/CS_ORBIT_PLANET_MERCURY.mp4',
    description: 'Sun-scorched inner world — Hielo Spaceport & Act 6 Citadel.',
    options: [
      {
        id: 'hielo',
        label: 'HIELO SPACEPORT',
        subtitle: 'Dock for trade, med-clinic & ship refit',
        action: {
          kind: 'spaceport',
          portName: 'HIELO SPACEPORT (MERCURY)',
          flavor: 'Sub-surface thermal domes shielding merchants from Mercury’s glare.',
        },
      },
      {
        id: 'mariposa',
        label: 'MARIPOSA THREE',
        subtitle: 'Act 6 Finale • Infiltrate Sectors 6-96 → 6-98',
        action: { kind: 'sector', eclKey: 'ECL6_B96' },
        requiresMercuryUnlock: true,
      },
    ],
  },
  {
    id: 'venus',
    name: 'VENUS',
    kind: 'planet',
    orbitRadius: 3.9,
    startAngleDeg: 145,
    orbitSpeed: 4.2,
    color: '#e6b85c',
    accentColor: '#34d399',
    visualRadiusPx: 13,
    still: '/hd_assets/stills/PIC2_71.png',
    video: '/hd_assets/cutscenes/CS_ORBIT_PLANET_VENUS.mp4',
    description: 'Cloud-shrouded jungle world — New Elysium & Venusian Lowlands.',
    options: [
      {
        id: 'new_elysium',
        label: 'NEW ELYSIUM',
        subtitle: 'Dock at Venusian aerostat spaceport',
        action: {
          kind: 'spaceport',
          portName: 'NEW ELYSIUM (VENUS)',
          flavor: 'High-altitude cloud-deck trade ring suspended above the jungles.',
        },
      },
      {
        id: 'venus_lowlands',
        label: 'VENUS LOWLANDS',
        subtitle: 'Act 5 • Land for Venus Overland Trek (ECL5_B80)',
        action: { kind: 'overland', planet: 'venus' },
      },
    ],
  },
  {
    id: 'earth',
    name: 'EARTH & LUNA',
    kind: 'planet',
    orbitRadius: 5.5,
    startAngleDeg: 225,
    orbitSpeed: 3.0,
    color: '#38bdf8',
    accentColor: '#22c55e',
    visualRadiusPx: 15,
    hasMoon: true,
    moonName: 'Luna',
    still: '/hd_assets/stills/PIC8_72.png',
    video: '/hd_assets/cutscenes/CS_ECL1_B16_EARTH_LOOP.mp4',
    description: 'NEO Home Sector — Salvation Station HQ & Tycho Lunar Port.',
    options: [
      {
        id: 'salvation',
        label: 'SALVATION STATION',
        subtitle: 'Dock at Secret NEO Orbital HQ (Bar, Clinic, Depot, HQ, Port)',
        action: { kind: 'salvation' },
      },
      {
        id: 'tycho',
        label: 'TYCHO (LUNA)',
        subtitle: 'Dock at Lunar Crater Spaceport & Specialty Districts',
        action: {
          kind: 'spaceport',
          portName: 'TYCHO CRATER PORT (LUNA)',
          flavor: 'Bustling 25th-century lunar trade dome overlooking Earthrise.',
        },
      },
      {
        id: 'orbital_spaceport',
        label: 'ORBITAL SPACEPORT (6-99)',
        subtitle: 'Explore Sector 6-99 Promenade & Wilma Deering Rendezvous',
        action: { kind: 'sector', eclKey: 'ECL6_B99' },
      },
    ],
  },
  {
    id: 'mars',
    name: 'MARS',
    kind: 'planet',
    orbitRadius: 7.1,
    startAngleDeg: 315,
    orbitSpeed: 2.2,
    color: '#e05a3b',
    accentColor: '#fb923c',
    visualRadiusPx: 13,
    still: '/hd_assets/stills/PIC2_73.png',
    video: '/hd_assets/cutscenes/CS_ORBIT_PLANET_MARS.mp4',
    description: 'Red frontier world — Pavonis Port & Mars High Desert.',
    options: [
      {
        id: 'pavonis',
        label: 'PAVONIS',
        subtitle: 'Dock at Martian orbital & canyon spaceport',
        action: {
          kind: 'spaceport',
          portName: 'PAVONIS SPACEPORT (MARS)',
          flavor: 'Red-dust frontier bazaar frequented by Desert Runners and smugglers.',
        },
      },
      {
        id: 'mars_desert',
        label: 'MARS HIGH DESERT',
        subtitle: 'Act 4 • Land for Mars Overland Trek (ECL4_B64)',
        action: { kind: 'overland', planet: 'mars' },
      },
    ],
  },
  // 8 Authentic Orbiting Belt Asteroids from ECL2_B34 + travel.cpp
  {
    id: 'ceres',
    name: 'CERES',
    kind: 'asteroid',
    orbitRadius: 8.65,
    startAngleDeg: 18,
    orbitSpeed: 1.4,
    color: '#94a3b8',
    accentColor: '#fbbf24',
    visualRadiusPx: 9,
    still: '/hd_assets/stills/PIC8_74.png',
    video: '/hd_assets/cutscenes/CS_ORBIT_ASTEROID_BELT.mp4',
    description: 'Largest Belt dwarf world — Ceres Port & Act 3 Asteroid Base.',
    options: [
      {
        id: 'ceres_port',
        label: 'CERES PORT',
        subtitle: 'Dock at Belt miner trading hub',
        action: {
          kind: 'spaceport',
          portName: 'CERES MINING PORT',
          flavor: 'Zero-G rockhopper docks carved straight into Ceres’s regolith.',
        },
      },
      {
        id: 'asteroid_base',
        label: 'ASTEROID BASE',
        subtitle: 'Act 3 • Breach Hostile Belt Base (Sectors 3-48 → 3-50)',
        action: { kind: 'sector', eclKey: 'ECL3_B48' },
      },
    ],
  },
  {
    id: 'vesta',
    name: 'VESTA',
    kind: 'asteroid',
    orbitRadius: 8.75,
    startAngleDeg: 63,
    orbitSpeed: 1.4,
    color: '#9ca3af',
    accentColor: '#38bdf8',
    visualRadiusPx: 7,
    still: '/hd_assets/stills/PIC8_74.png',
    video: '/hd_assets/cutscenes/CS_ORBIT_ASTEROID_BELT.mp4',
    description: 'Rocky Belt refueling & supply outpost.',
    options: [
      {
        id: 'vesta_port',
        label: 'VESTA OUTPOST',
        subtitle: 'Dock for fuel, ship repairs & Belt traders',
        action: {
          kind: 'spaceport',
          portName: 'VESTA BELT OUTPOST',
          flavor: 'Independent prospectors trading refined propellant and spare parts.',
        },
      },
    ],
  },
  {
    id: 'fortuna',
    name: 'FORTUNA',
    kind: 'asteroid',
    orbitRadius: 8.8,
    startAngleDeg: 108,
    orbitSpeed: 1.4,
    color: '#a1a1aa',
    accentColor: '#c084fc',
    visualRadiusPx: 7,
    still: '/hd_assets/stills/PIC8_74.png',
    video: '/hd_assets/cutscenes/CS_ORBIT_ASTEROID_BELT.mp4',
    description: 'Gambler & free-trader rock in the inner belt.',
    options: [
      {
        id: 'fortuna_port',
        label: 'FORTUNA STATION',
        subtitle: 'Dock at free-port bazaar & repair bay',
        action: {
          kind: 'spaceport',
          portName: 'FORTUNA FREE-PORT',
          flavor: 'Neon-lit asteroid dome famous for high-stakes salvage auctions.',
        },
      },
    ],
  },
  {
    id: 'pallas',
    name: 'PALLAS',
    kind: 'asteroid',
    orbitRadius: 8.7,
    startAngleDeg: 153,
    orbitSpeed: 1.4,
    color: '#94a3b8',
    accentColor: '#60a5fa',
    visualRadiusPx: 8,
    still: '/hd_assets/stills/PIC8_74.png',
    video: '/hd_assets/cutscenes/CS_ORBIT_ASTEROID_BELT.mp4',
    description: 'Heavy-ore Belt foundry & drydock rock.',
    options: [
      {
        id: 'pallas_port',
        label: 'PALLAS FOUNDRY',
        subtitle: 'Dock for ordnance, repairs & medical bay',
        action: {
          kind: 'spaceport',
          portName: 'PALLAS ORE FOUNDRY',
          flavor: 'Massive smelters forging titanium hull plating for Belt vessels.',
        },
      },
    ],
  },
  {
    id: 'psyche',
    name: 'PSYCHE',
    kind: 'asteroid',
    orbitRadius: 8.85,
    startAngleDeg: 198,
    orbitSpeed: 1.4,
    color: '#cbd5e1',
    accentColor: '#f472b6',
    visualRadiusPx: 8,
    still: '/hd_assets/stills/PIC8_74.png',
    video: '/hd_assets/cutscenes/CS_ORBIT_ASTEROID_BELT.mp4',
    description: 'Metallic nickel-iron asteroid — faint distress signal detected.',
    options: [
      {
        id: 'psyche_port',
        label: 'PSYCHE DOCK',
        subtitle: 'Dock at metallic-core mining port',
        action: {
          kind: 'spaceport',
          portName: 'PSYCHE METALLIC DOCK',
          flavor: 'Magnetic mooring clamps gripping a solid nickel-iron core.',
        },
      },
      {
        id: 'psyche_bio_asteroid',
        label: 'BIO-ASTEROID (2-35)',
        subtitle: 'Optional Op • Psyche Bio-Asteroid Interior (ECL2_B35)',
        action: { kind: 'sector', eclKey: 'ECL2_B35' },
      },
      {
        id: 'psyche_distress',
        label: 'INVESTIGATE SIGNAL',
        subtitle: 'Scan weak distress beacon on small nearby rock',
        action: { kind: 'salvage_asteroid', bodyId: 'psyche' },
      },
    ],
  },
  {
    id: 'juno',
    name: 'JUNO',
    kind: 'asteroid',
    orbitRadius: 8.7,
    startAngleDeg: 243,
    orbitSpeed: 1.4,
    color: '#9ca3af',
    accentColor: '#fbbf24',
    visualRadiusPx: 8,
    still: '/hd_assets/stills/PIC8_74.png',
    video: '/hd_assets/cutscenes/CS_ORBIT_ASTEROID_BELT.mp4',
    description: 'Deep-belt waystation & orbital detention rendezvous.',
    options: [
      {
        id: 'juno_port',
        label: 'JUNO WAYSTATION',
        subtitle: 'Dock for supplies & ship service',
        action: {
          kind: 'spaceport',
          portName: 'JUNO WAYSTATION',
          flavor: 'Quiet transit rock serving long-haul Belt freighters.',
        },
      },
      {
        id: 'juno_rendezvous',
        label: 'RENDEZVOUS (4-67)',
        subtitle: 'Optional Raid • Orbital Detention Block (ECL4_B67)',
        action: { kind: 'sector', eclKey: 'ECL4_B67' },
      },
    ],
  },
  {
    id: 'hygeia',
    name: 'HYGEIA',
    kind: 'asteroid',
    orbitRadius: 8.85,
    startAngleDeg: 288,
    orbitSpeed: 1.4,
    color: '#94a3b8',
    accentColor: '#22d3ee',
    visualRadiusPx: 8,
    still: '/hd_assets/stills/PIC3_76.png',
    video: '/hd_assets/cutscenes/STILL_ECL3_SENSOR_MAST.mp4',
    description: 'Dark carbonaceous asteroid — Comm Relay Center detected.',
    options: [
      {
        id: 'hygeia_port',
        label: 'HYGEIA PORT',
        subtitle: 'Dock at outer-belt relay station',
        action: {
          kind: 'spaceport',
          portName: 'HYGEIA RELAY PORT',
          flavor: 'Deep-space listening post ringed by high-gain dish arrays.',
        },
      },
      {
        id: 'hygeia_comm',
        label: 'COMM CENTER (6-95)',
        subtitle: 'Bonus Ops • Zero-G Relay Intercept (ECL6_B95)',
        action: { kind: 'auxiliary', eclKey: 'ECL6_B95' },
      },
    ],
  },
  {
    id: 'aurora',
    name: 'AURORA',
    kind: 'asteroid',
    orbitRadius: 8.7,
    startAngleDeg: 333,
    orbitSpeed: 1.4,
    color: '#a8a29e',
    accentColor: '#34d399',
    visualRadiusPx: 8,
    still: '/hd_assets/stills/PIC3_75.png',
    video: '/hd_assets/cutscenes/CS_ECL3_B49_OBSERVATION_BAY.mp4',
    description: 'Shadowed Belt rock — hidden covert listening post.',
    options: [
      {
        id: 'aurora_port',
        label: 'AURORA ANCHORAGE',
        subtitle: 'Dock at covert Belt outpost',
        action: {
          kind: 'spaceport',
          portName: 'AURORA ANCHORAGE',
          flavor: 'Dimly lit smuggling cove hidden behind ice-veined crags.',
        },
      },
      {
        id: 'aurora_base',
        label: "TALON'S BASE",
        subtitle: 'Scan hidden Belt cache & observation logs',
        action: { kind: 'salvage_asteroid', bodyId: 'aurora' },
      },
    ],
  },
  {
    id: 'thule',
    name: 'THULE',
    kind: 'outer',
    orbitRadius: 9.85,
    startAngleDeg: 132,
    orbitSpeed: 0.9,
    color: '#67e8f9',
    accentColor: '#f43f5e',
    visualRadiusPx: 9,
    still: '/hd_assets/stills/PIC6_87.png',
    video: '/hd_assets/cutscenes/CS_ECL2_B34_NAV_CONSOLE.mp4',
    description: 'Distant outer-orbit ice station & high-security detention rock.',
    options: [
      {
        id: 'thule_port',
        label: 'THULE STATION',
        subtitle: 'Dock at outer-rim station',
        action: {
          kind: 'spaceport',
          portName: 'THULE OUTER STATION',
          flavor: 'Cold frontier outpost on the far edge of the inner system.',
        },
      },
      {
        id: 'thule_prison',
        label: 'PRISON LOCKDOWN (2-33)',
        subtitle: 'Bonus Ops • High-Security Detention Raid (ECL2_B33)',
        action: { kind: 'auxiliary', eclKey: 'ECL2_B33' },
      },
    ],
  },
];

export function computeSolarBodyPositions(orbitPhase: number): SolarBodyPosition[] {
  const used = new Set<string>([`${SOLAR_SUN_X},${SOLAR_SUN_Y}`]);
  const out: SolarBodyPosition[] = [];

  for (const def of SOLAR_BODIES) {
    const rad = ((def.startAngleDeg + orbitPhase * def.orbitSpeed) * Math.PI) / 180;
    const fx = SOLAR_SUN_X + Math.cos(rad) * def.orbitRadius;
    const fy = SOLAR_SUN_Y + Math.sin(rad) * def.orbitRadius * 0.92;
    let gx = Math.max(0, Math.min(SOLAR_GRID_SIZE - 1, Math.round(fx)));
    let gy = Math.max(0, Math.min(SOLAR_GRID_SIZE - 1, Math.round(fy)));

    if (used.has(`${gx},${gy}`)) {
      const nudges = [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
        [1, 1],
        [-1, -1],
      ];
      for (const [nx, ny] of nudges) {
        const cx = Math.max(0, Math.min(SOLAR_GRID_SIZE - 1, gx + nx));
        const cy = Math.max(0, Math.min(SOLAR_GRID_SIZE - 1, gy + ny));
        if (!used.has(`${cx},${cy}`)) {
          gx = cx;
          gy = cy;
          break;
        }
      }
    }
    used.add(`${gx},${gy}`);
    out.push({ def, gx, gy, fx, fy });
  }
  return out;
}

export function createInitialSolarNavState(): SolarNavState {
  const positions = computeSolarBodyPositions(0);
  const earth = positions.find((p) => p.def.id === 'earth');
  const startX = earth?.gx ?? 7;
  const startY = earth?.gy ?? 14;
  return {
    shipX: startX,
    shipY: startY,
    heading: 1,
    stepAccum: 0,
    orbitPhase: 0,
    trail: [{ x: startX, y: startY }],
    salvagedBodies: [],
  };
}

export function placeShipAtBody(state: SolarNavState, bodyId: string): void {
  const positions = computeSolarBodyPositions(state.orbitPhase);
  const match = positions.find((p) => p.def.id === bodyId);
  if (!match) return;
  state.shipX = match.gx;
  state.shipY = match.gy;
  state.trail = [{ x: match.gx, y: match.gy }];
}

export function headingFromDelta(dx: number, dy: number): number {
  const sx = Math.sign(dx);
  const sy = Math.sign(dy);
  if (sx === 0 && sy < 0) return 0; // N
  if (sx > 0 && sy < 0) return 1; // NE
  if (sx > 0 && sy === 0) return 2; // E
  if (sx > 0 && sy > 0) return 3; // SE
  if (sx === 0 && sy > 0) return 4; // S
  if (sx < 0 && sy > 0) return 5; // SW
  if (sx < 0 && sy === 0) return 6; // W
  return 7; // NW
}

export function getOrbitingBody(state: SolarNavState): SolarBodyPosition | null {
  const positions = computeSolarBodyPositions(state.orbitPhase);
  // Exact tile match first
  const exact = positions.find((p) => p.gx === state.shipX && p.gy === state.shipY);
  return exact ?? null;
}

export function getNearestBodyWithin(
  state: SolarNavState,
  maxChebyshevDist: number
): SolarBodyPosition | null {
  const positions = computeSolarBodyPositions(state.orbitPhase);
  let best: SolarBodyPosition | null = null;
  let bestDist = Infinity;
  for (const p of positions) {
    const d = Math.max(Math.abs(p.gx - state.shipX), Math.abs(p.gy - state.shipY));
    if (d <= maxChebyshevDist && d < bestDist) {
      bestDist = d;
      best = p;
    }
  }
  return best;
}

export interface SolarStepOutcome {
  moved: boolean;
  blockedBySun: boolean;
  lowFuelWarning: boolean;
  orbitsAdvanced: boolean;
  orbitingBody: SolarBodyPosition | null;
  encounter: DeepSpaceEncounter | null;
}

/**
 * Steps the ship 1 square in 8 directions (exact 1990 travel.cpp mechanics):
 * - Clamps to 0..21
 * - Blocks flying into the Sun at (11, 10)
 * - Burns 1 fuel (emergency solar reserves allow slow coasting back to Earth if 0)
 * - Advances orbit accumulator (+3 per step; >31 ticks orbitPhase so planets & asteroids orbit!)
 * - Rolls deep-space ship encounters in open space
 */
export function stepSolarShip(
  state: SolarNavState,
  dx: number,
  dy: number,
  shipState: PersistentShipState,
  flags: CampaignFlags,
  suppressEncounter = false
): SolarStepOutcome {
  const sdx = Math.sign(dx);
  const sdy = Math.sign(dy);
  if (sdx === 0 && sdy === 0) {
    return {
      moved: false,
      blockedBySun: false,
      lowFuelWarning: false,
      orbitsAdvanced: false,
      orbitingBody: getOrbitingBody(state),
      encounter: null,
    };
  }

  state.heading = headingFromDelta(sdx, sdy);
  const nx = Math.max(0, Math.min(SOLAR_GRID_SIZE - 1, state.shipX + sdx));
  const ny = Math.max(0, Math.min(SOLAR_GRID_SIZE - 1, state.shipY + sdy));

  if (nx === SOLAR_SUN_X && ny === SOLAR_SUN_Y) {
    return {
      moved: false,
      blockedBySun: true,
      lowFuelWarning: false,
      orbitsAdvanced: false,
      orbitingBody: null,
      encounter: null,
    };
  }

  let lowFuelWarning = false;
  if (shipState.fuel > 0) {
    shipState.fuel = Math.max(0, shipState.fuel - 1);
  } else {
    lowFuelWarning = true;
  }

  state.shipX = nx;
  state.shipY = ny;
  state.trail.push({ x: nx, y: ny });
  if (state.trail.length > 14) state.trail.shift();

  // Exact travel.cpp:179-184 orbit tick cadence (+3 per step, >31 advances phase)
  let orbitsAdvanced = false;
  state.stepAccum += 3;
  if (state.stepAccum > 31) {
    state.stepAccum -= 32;
    state.orbitPhase = (state.orbitPhase + 1) % 224;
    orbitsAdvanced = true;
  }

  const orbitingBody = getOrbitingBody(state);
  let encounter: DeepSpaceEncounter | null = null;

  // Roll deep-space ship encounter in open space (not when arriving directly in a body's orbit)
  if (!suppressEncounter && !orbitingBody && Math.random() < 0.11) {
    const distFromSun = Math.hypot(nx - SOLAR_SUN_X, ny - SOLAR_SUN_Y);
    const intel =
      (flags.act3AsteroidCleared ? 1 : 0) +
      (flags.act4MarsCleared ? 1 : 0) +
      (flags.act5VenusCleared ? 1 : 0);
    const roll = Math.random();

    if (roll < 0.22) {
      encounter = {
        kind: 'civilian_freighter',
        title: 'INDEPENDENT BELT FREIGHTER ON SENSORS',
        subtitle: 'Unarmed cargo hauler broadcasting civil transponder ID. Open channel?',
        enemyShipIndex: 0,
        canHail: true,
        canAskHelp: true,
      };
    } else if (roll < 0.52) {
      encounter = {
        kind: 'ram_patrol',
        title: 'HOSTILE SCOUT CRUISER "HUBBLE" INTERCEPT',
        subtitle: 'Fast RAM picket vessel closing on intercept vector. Weapons arming.',
        enemyShipIndex: 0,
        canHail: true,
        canAskHelp: false,
      };
    } else if (roll < 0.82 || (intel === 0 && distFromSun < 7.5)) {
      const medPool = [1, 3, 4];
      const chosen = medPool[Math.floor(Math.random() * medPool.length)];
      const shipNames: Record<number, string> = { 1: 'ADDER', 3: 'FLARE', 4: 'LIBERATOR' };
      encounter = {
        kind: 'ram_cruiser',
        title: `HOSTILE MEDIUM CRUISER "${shipNames[chosen]}" DETECTED`,
        subtitle: 'Heavy orbital patrol demands transponder clearance. Bluff, intimidate, or engage!',
        enemyShipIndex: chosen,
        canHail: true,
        canAskHelp: false,
      };
    } else {
      encounter = {
        kind: 'ram_heavy',
        title: '★ RAM HEAVY CRUISER "MOHAVE" ON INTERCEPT!',
        subtitle: 'Capital warship (2,000 Hull, 135 Crew) locking main batteries — boardable at Range 0!',
        enemyShipIndex: 2,
        canHail: true,
        canAskHelp: false,
      };
    }
  }

  return {
    moved: true,
    blockedBySun: false,
    lowFuelWarning,
    orbitsAdvanced,
    orbitingBody,
    encounter,
  };
}
