// Gold Box World & Exploration Systems:
// - Dungeon & Interplanetary Calendar Clock (game.cpp:629-650, screen.cpp:332-353, travel.cpp:151-163)
// - In-Game NEO Tactical Logbook (LOGBOOK opcode 0x3F / 30 authentic entries)
// - Passcode Security Terminals (INPUT_STRING opcode 0x10 across ECL2_B33, ECL3_B49, ECL6_B96, ECL6_B97)
// - Locked GEO Door Unlocking (BASH / PICK LOCK on barriers >= 2)
// - 16 Location-Specific OG Shops (rules.shops) & Authentic Ammo Clip/Fill Purchasing (shop.cpp:241-331)

import type {
  Character,
  Direction,
  GameDataBundle,
  GeoMap,
  ItemTemplate,
  ItemsData,
  RulesData,
} from './types';
import { clamp, getSkillTotal, rollDice } from './rulesEngine';

// ============================================================================
// 1. Dungeon & Interplanetary Calendar Clock + Transit Rest Healing
// ============================================================================

export interface GameClockState {
  year: number;
  month: number; // 1..12 (30-day Gold Box calendar months)
  day: number; // 1..30
  hour: number; // 0..23
  minute: number; // 0..59
  totalMinutes: number;
}

const START_YEAR = 2456;
const MINUTES_PER_HOUR = 60;
const HOURS_PER_DAY = 24;
const DAYS_PER_MONTH = 30;
const MONTHS_PER_YEAR = 12;
const MINUTES_PER_DAY = MINUTES_PER_HOUR * HOURS_PER_DAY;

function getCalendarDaySerial(clock: GameClockState): number {
  return (
    (clock.year - START_YEAR) * MONTHS_PER_YEAR * DAYS_PER_MONTH +
    (clock.month - 1) * DAYS_PER_MONTH +
    (clock.day - 1)
  );
}

/** Creates the initial mission calendar clock (`2456-01-01 08:00`, Day 1). */
export function createInitialGameClock(): GameClockState {
  return {
    year: START_YEAR,
    month: 1,
    day: 1,
    hour: 8,
    minute: 0,
    totalMinutes: 0,
  };
}

/**
 * Advances the Gold Box calendar clock by `minutes` using authentic radices
 * (60 min/hr, 24 hr/day, 30 days/month, 12 months/year; game.cpp:629-650).
 * Mutates `clock` in place and returns `{ daysPassed }` crossed during the advance.
 */
export function advanceGameClock(clock: GameClockState, minutes: number): { daysPassed: number } {
  const delta = Math.floor(minutes);
  if (delta <= 0) {
    return { daysPassed: 0 };
  }

  const prevDaySerial = getCalendarDaySerial(clock);
  clock.totalMinutes += delta;

  let m = clock.minute + delta;
  const addHours = Math.floor(m / MINUTES_PER_HOUR);
  clock.minute = m % MINUTES_PER_HOUR;

  let h = clock.hour + addHours;
  const addDays = Math.floor(h / HOURS_PER_DAY);
  clock.hour = h % HOURS_PER_DAY;

  let d0 = clock.day - 1 + addDays;
  const addMonths = Math.floor(d0 / DAYS_PER_MONTH);
  clock.day = (d0 % DAYS_PER_MONTH) + 1;

  let mo0 = clock.month - 1 + addMonths;
  const addYears = Math.floor(mo0 / MONTHS_PER_YEAR);
  clock.month = (mo0 % MONTHS_PER_YEAR) + 1;
  clock.year += addYears;

  const newDaySerial = getCalendarDaySerial(clock);
  return { daysPassed: Math.max(0, newDaySerial - prevDaySerial) };
}

/** Formats the clock for the HUD status strip (e.g. `08:15 • Day 1`). */
export function formatGameClock(clock: GameClockState): string {
  const hh = String(clamp(Math.floor(clock.hour), 0, 23)).padStart(2, '0');
  const mm = String(clamp(Math.floor(clock.minute), 0, 59)).padStart(2, '0');
  const dayNumber = Math.max(1, getCalendarDaySerial(clock) + 1);
  return `${hh}:${mm} • Day ${dayNumber}`;
}

/** Formats the full 25th-century mission timestamp (e.g. `2456-01-01 08:15`). */
export function formatFullGameTimestamp(clock: GameClockState): string {
  const yyyy = String(clock.year).padStart(4, '0');
  const mo = String(clamp(Math.floor(clock.month), 1, 12)).padStart(2, '0');
  const dd = String(clamp(Math.floor(clock.day), 1, 30)).padStart(2, '0');
  const hh = String(clamp(Math.floor(clock.hour), 0, 23)).padStart(2, '0');
  const mm = String(clamp(Math.floor(clock.minute), 0, 59)).padStart(2, '0');
  return `${yyyy}-${mo}-${dd} ${hh}:${mm}`;
}

/**
 * Implements authentic OG `travel.cpp:151-163` `rest(n)` interplanetary transit healing
 * (`rest(3)` per solar-map leg):
 * - Wakes `Unconscious` (status 5) operatives back to `Okay` (status 1).
 * - NEVER cures `Comatose` (8), `Dying` (4), `Poisoned` (7), or `Dead` (3) — clinics required.
 * - Heals `Okay` operatives at `1 HP/day` (up to `hpMax`).
 * - Clears transient combat stances and ticks timed effects by `days * 1440` minutes.
 */
export function applyTransitRestHealing(
  party: Character[],
  days: number
): { healedTotal: number; revivedCount: number } {
  const safeDays = Math.max(0, Math.floor(days));
  if (safeDays <= 0) {
    return { healedTotal: 0, revivedCount: 0 };
  }

  const elapsedMinutes = safeDays * MINUTES_PER_DAY;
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
      revivedCount += 1;
    } else if (
      ch.status === 'Dodging' ||
      ch.status === 'Sprinting' ||
      ch.status === 'FailedZeroG' ||
      ch.status === 'UsingJetpack'
    ) {
      ch.status = 'Okay';
    }

    if (ch.status === 'Okay') {
      const missing = Math.max(0, ch.hpMax - ch.hpCurrent);
      if (missing > 0) {
        const gain = Math.min(missing, safeDays);
        ch.hpCurrent += gain;
        healedTotal += gain;
      }
    }

    if (Array.isArray(ch.effects) && ch.effects.length > 0) {
      ch.effects = ch.effects.filter((ef) => {
        if (ef.duration === 0) return true;
        ef.duration -= elapsedMinutes;
        return ef.duration > 0;
      });
    }
  }

  return { healedTotal, revivedCount };
}

// ============================================================================
// 2. In-Game NEO Tactical Logbook (LOGBOOK opcode, 30 authentic slots)
// ============================================================================

export interface LogbookEntry {
  id: number;
  code: string;
  sectorTag: string;
  title: string;
  body: string;
}

export const LOGBOOK_ENTRIES: LogbookEntry[] = [
  {
    id: 1,
    code: 'LOG_01',
    sectorTag: 'ECL1_B17',
    title: 'Salvation Station Commander Briefing',
    body: 'Commander Carlton Turabian welcomes the NEO squad aboard Salvation Station following the Chicagorg compound evacuation. Your orbital tug is fueled and cleared for departure to investigate distress telemetry from the drifting orbital vessel in Sector 2-32.',
  },
  {
    id: 2,
    code: 'LOG_02',
    sectorTag: 'ECL2_B32',
    title: 'Specimen Bay Containment Failure',
    body: 'Audio playback recovered beside ruptured stasis cylinders on the derelict hull. Crew telemetry confirms an onboard bio-containment breach triggered cascading bulkhead lockdowns across the zero-gravity decks.',
  },
  {
    id: 3,
    code: 'LOG_03',
    sectorTag: 'ECL2_B32',
    title: 'Hydroponics Field Generator Note',
    body: 'A torn lab sheet salvaged beside a shattered containment emitter warns that the experimental botanical specimen emits a sedative aerosol. Keep respirators ready and neutralize the root cluster before handling samples.',
  },
  {
    id: 4,
    code: 'LOG_04',
    sectorTag: 'ECL2_B32',
    title: 'Hidden Cargo Alcove Diary',
    body: 'Handwritten pages found inside a makeshift shelter lashed between cargo crates describe a rapidly spreading dermal rash among surviving crew. Entries stop abruptly before medical assistance could reach the lower bay.',
  },
  {
    id: 5,
    code: 'LOG_05',
    sectorTag: 'ECL2_B33',
    title: 'Dr. Conchitez Medical Research Log',
    body: 'Laboratory notes recovered from Dr. Conchitez detail a protective protein salve synthesized from extracted biological specimens. Automated surgeon overrides require a valid RAM Sigma personnel code (verified active records include A22151 and A95151).',
  },
  {
    id: 6,
    code: 'LOG_06',
    sectorTag: 'ECL2_B33',
    title: 'Executive Quarters Magnetized Folder',
    body: 'An immaculate dossier lifted from the officer desk lists shipboard Sigma clearance numbers (A22151, A95151; retired code A10151 flagged on death registry) alongside transfer orders linking the vessel to inner-system research outposts.',
  },
  {
    id: 7,
    code: 'LOG_07',
    sectorTag: 'ECL2_B33',
    title: 'Ransacked Crew Quarters Diary',
    body: 'Scattered personal logs confirm crew members attempted an emergency purge of navigation tapes when security protocols locked down the upper deck. Several cargo manifests were rerouted toward the Asteroid Belt.',
  },
  {
    id: 8,
    code: 'LOG_08',
    sectorTag: 'ECL2_B33',
    title: 'Drained Laser & Security Defense Log',
    body: 'Recovered from the last defender in the forward compartment. The final timestamp records hostile boarding activity and urges any NEO recovery team to secure the central holographic archive.',
  },
  {
    id: 9,
    code: 'LOG_09',
    sectorTag: 'ECL2_B33',
    title: 'SCOT.DOS Digital Personality Brief',
    body: 'Holographic AI SCOT.DOS activates inside the shielded terminal node and uploads partial flight telemetry. Cross-checking shipboard beacons identifies three active hostile logistics nodes: Ceres Base, Mars, and the Venusian Lowlands.',
  },
  {
    id: 10,
    code: 'LOG_10',
    sectorTag: 'ECL3_B49',
    title: 'Ceres Observation Bay Holomessage',
    body: 'Intercepted terminal dispatch addressed to outpost technician Milo confirms weekly bio-lab access rotates on a three-letter genetic acronym (DNA). Attached freight schedules reference heavily guarded vessels docked at Sector 3-50.',
  },
  {
    id: 11,
    code: 'LOG_11',
    sectorTag: 'ECL3_B50',
    title: 'Docked Vessel Structural Schematics',
    body: 'Extracted deck blueprints for the asteroid-docked vessel highlight main security and communications conduits running directly beneath the galley deck. Placed demolitions in that compartment can disable internal alarms.',
  },
  {
    id: 12,
    code: 'LOG_12',
    sectorTag: 'ECL3_B50',
    title: 'Talon Single-Combat Protocol',
    body: 'Tactical transcript of the confrontation with heavy-armored commander Talon. Operating under warrior challenge protocol, Talon permits one champion to step forward in hand-to-hand duel before garrison forces engage.',
  },
  {
    id: 13,
    code: 'LOG_13',
    sectorTag: 'ECL3_B50',
    title: 'Captain Buck Rogers Liaison Record',
    body: 'Airlock rendezvous debrief with Captain Buck Rogers aboard the secured asteroid vessel. Joint NEO reconnaissance confirms the Ceres operation is one leg of a wider inner-system weapons logistics network.',
  },
  {
    id: 14,
    code: 'LOG_14',
    sectorTag: 'ECL4_B64',
    title: 'Mars Atmospheric Descent Telemetry',
    body: 'Orbital entry logs record touch-down across rusted Martian canyon plains. Dust storms degrade long-range sensors, requiring ground reconnaissance to locate allied Desert Runner camps.',
  },
  {
    id: 15,
    code: 'LOG_15',
    sectorTag: 'ECL4_B64',
    title: 'Martian Canyon Patrol Observation',
    body: 'Field scouting notes track automated patrol sweeps along ridge lines surrounding the desert outpost. Staying inside canyon washes reduces exposure to high-altitude recon flights.',
  },
  {
    id: 16,
    code: 'LOG_16',
    sectorTag: 'ECL4_B64',
    title: 'Highlands Sensor Relay Survey',
    body: 'Perimeter bearings logged along the Martian plateau indicate underground supply shafts leading toward Gradivus Mons. Heavy blast doors seal the main surface entrances against unauthorized vehicles.',
  },
  {
    id: 17,
    code: 'LOG_17',
    sectorTag: 'ECL4_B64',
    title: 'Tuskon & Desert Runner Pact',
    body: 'Following the desert camp rendezvous, Tuskon shares hidden canyon bearings to the Gradivus Mons installation and bids the NEO squad safe passage before the Runners disperse across the dunes.',
  },
  {
    id: 18,
    code: 'LOG_18',
    sectorTag: 'ECL4_B64',
    title: 'Martian Extraction Advisory',
    body: 'Updated orbit-window warning issued after Martian reconnaissance confirms hostile alerts are escalating. Squad advised to resupply, verify thruster fuel reserves, and launch promptly upon completing surface objectives.',
  },
  {
    id: 19,
    code: 'LOG_19',
    sectorTag: 'ECL4_B66',
    title: 'Gradivus Mons Administrative Dossier',
    body: 'Office records recovered inside the Martian bunker catalog specialist personnel rotations, high-energy component deliveries, and encrypted transit authorizations bound for inner-system orbits.',
  },
  {
    id: 20,
    code: 'LOG_20',
    sectorTag: 'ECL4_B66',
    title: 'Installation Lift Directory',
    body: 'Automated intercom directory mapping the subterranean levels of Gradivus Mons: surface staging, barracks and stores, operations command, and Level 4 heavy energy-weapons testing.',
  },
  {
    id: 21,
    code: 'LOG_21',
    sectorTag: 'ECL4_B66',
    title: 'Level 4 Heavy Laser Platform Recon',
    body: 'Visual report from Level 4 notes technicians stationed beside a heavy fixed-mount laser emitter on an elevating platform. Rapid intervention is essential before the platform locks into firing elevation.',
  },
  {
    id: 22,
    code: 'LOG_22',
    sectorTag: 'ECL4_B66',
    title: 'Red-Priority Command Core Alert',
    body: 'Intercepted flash bulletin scrolling across the Gradivus Mons command terminal carries an immediate destruct clearance flag. Decoded routing headers align with high-priority manufacturing queues on Venus.',
  },
  {
    id: 23,
    code: 'LOG_23',
    sectorTag: 'ECL5_B81',
    title: 'Lowlander Informant Testimony',
    body: 'A cautious Venusian Lowlander contact details coerced supply agreements imposed on local settlements and warns that heavy patrols monitor every approach to the lowland perimeter.',
  },
  {
    id: 24,
    code: 'LOG_24',
    sectorTag: 'ECL5_B81',
    title: 'Venusian Mountain Approach Map',
    body: 'Hand-drawn terrain chart provided by Lowlander resistance fighters marks a concealed base carved into a southern mountain ridge, several marches south and slightly east across the swamp lowlands.',
  },
  {
    id: 25,
    code: 'LOG_25',
    sectorTag: 'ECL5_B82',
    title: 'Detained Scientists Debrief',
    body: 'Imprisoned Lowlander researchers inside the manufacturing complex confirm precision optical and reactor components were assembled under duress and shipped off-world ahead of schedule.',
  },
  {
    id: 26,
    code: 'LOG_26',
    sectorTag: 'ECL5_B83',
    title: 'SCOT.DOS Venusian Database Audit',
    body: 'SCOT.DOS cross-indexes the Venusian computer core against earlier derelict and Martian manifests. All final cargo trajectories converge on Mercury and the Mariposa orbital/citadel complex.',
  },
  {
    id: 27,
    code: 'LOG_27',
    sectorTag: 'ECL6_B96',
    title: 'Col. Wilma Deering Insertion Orders',
    body: 'Colonel Wilma Deering briefs the squad immediately past Mariposa lower security: NEO diversion teams will draw off checkpoint patrols while your operatives bypass security gates and locate an unguarded shaft toward the Core.',
  },
  {
    id: 28,
    code: 'LOG_28',
    sectorTag: 'ECL6_B96',
    title: 'Promenade Undercover Contact Whisper',
    body: 'A covert contact along the lower promenade confirms a shuttered shop conceals a safe-house access route. The prearranged lantern countersign to open the back room is "TWO IF BY SEA".',
  },
  {
    id: 29,
    code: 'LOG_29',
    sectorTag: 'ECL6_B96',
    title: 'Citadel Office Security Ledger',
    body: 'Captured administrative files from the lower citadel document eccentric historical themes throughout the upper court, including a wardrobe chess contact using the revolutionary fortress watchword "BASTILLE".',
  },
  {
    id: 30,
    code: 'LOG_30',
    sectorTag: 'ECL6_B97',
    title: 'Citadel Audience Chamber Reconnaissance',
    body: 'Visual intelligence logged upon entering the upper Mariposa court. Ornate historical regalia masks reinforced security bulkheads guarding direct elevator access into the Sector 6-98 Zero-G Core Reactor.',
  },
];

/**
 * Automatic sector-to-logbook mapping so entering or clearing sectors
 * unlocks their authentic Gold Box `LOGBOOK` slots (1..30).
 */
export const SECTOR_LOGBOOK_MAP: Record<string, number[]> = {
  ECL1_B16: [1],
  ECL1_B17: [1],
  salvation_hub: [1],
  ECL2_B32: [2, 3, 4],
  ECL2_B33: [5, 6, 7, 8, 9],
  ECL3_B48: [10],
  ECL3_B49: [10],
  ECL3_B50: [11, 12, 13],
  ECL4_B64: [14, 15, 16, 17, 18],
  ECL4_B65: [14, 15, 17],
  ECL4_B66: [19, 20, 21, 22],
  ECL5_B81: [23, 24],
  ECL5_B82: [25],
  ECL5_B83: [26],
  ECL6_B96: [27, 28, 29],
  ECL6_B97: [30],
  ECL6_B98: [30],
  ECL6_B99: [27],
};

/**
 * Exact 1:1 mapping from 1990 OG ECL `LOGBOOK` opcode entry numbers (printed manual logbook IDs)
 * to our sequential `LOGBOOK_ENTRIES` IDs (1..30).
 */
export const OG_LOGBOOK_NUM_TO_ID: Record<number, number> = {
  41: 1, // ECL1_B17 0x80B3
  38: 2, // ECL2_B32 0x8CB1
  50: 3, // ECL2_B32 0x97AB
  21: 4, // ECL2_B32 0x9CA4
  28: 5, // ECL2_B33 0x908E
  7: 6,  // ECL2_B33 0x963A
  17: 7, // ECL2_B33 0x96A3
  60: 8, // ECL2_B33 0x9728
  54: 9, // ECL2_B33 0x9AD7
  39: 10, // ECL3_B49 0x924D
  14: 11, // ECL3_B50 0x8FD3
  44: 12, // ECL3_B50 0x9AD6
  27: 13, // ECL3_B50 0xA244
  55: 14, // ECL4_B64 0x814A
  70: 15, // ECL4_B64 0x9105
  10: 16, // ECL4_B64 0x94C7
  34: 17, // ECL4_B64 0x95AE
  68: 18, // ECL4_B64 0x9C0E
  66: 19, // ECL4_B66 0x8D29
  35: 20, // ECL4_B66 0x9326
  71: 21, // ECL4_B66 0x972C
  63: 22, // ECL4_B66 0xA0B8
  45: 23, // ECL5_B81 0x931B
  46: 24, // ECL5_B81 0x9754
  52: 25, // ECL5_B82 0x9137
  30: 26, // ECL5_B83 0x8F08
  4: 27,  // ECL6_B96 0x857D
  22: 28, // ECL6_B96 0x8714
  8: 29,  // ECL6_B96 0x9773
  29: 30, // ECL6_B97 0x872A
};

export function resolveOgLogbookId(ogEntryNum: number): number | null {
  const mapped = OG_LOGBOOK_NUM_TO_ID[Math.floor(ogEntryNum)];
  if (mapped !== undefined) return mapped;
  return null;
}

export function getLogbookEntryById(id: number): LogbookEntry | undefined {
  return LOGBOOK_ENTRIES.find((e) => e.id === id);
}

/**
 * Unlocks any valid `1..30` logbook IDs not already present in `unlockedIds`.
 * Mutates `unlockedIds` in place (keeping it sorted ascending) and returns only
 * the newly unlocked entry IDs.
 */
export function unlockLogbookEntries(unlockedIds: number[], ids: number[]): number[] {
  const existing = new Set<number>(unlockedIds);
  const newlyUnlocked: number[] = [];

  for (const rawId of ids) {
    const id = Math.floor(rawId);
    if (id < 1 || id > LOGBOOK_ENTRIES.length) continue;
    if (existing.has(id)) continue;
    existing.add(id);
    unlockedIds.push(id);
    newlyUnlocked.push(id);
  }

  if (newlyUnlocked.length > 0) {
    unlockedIds.sort((a, b) => a - b);
  }
  return newlyUnlocked;
}

// ============================================================================
// 3. Passcode Security Terminals (INPUT_STRING opcode across 4 OG sectors)
// ============================================================================

export interface PasscodeTerminalDef {
  id: string;
  eclKey: string;
  title: string;
  promptText: string;
  hintText: string;
  acceptedCodes: string[];
  rewardXp: number;
  rewardCredits: number;
  unlockLogbookId?: number;
}

export const SECTOR_PASSCODE_TERMINALS: Record<string, PasscodeTerminalDef> = {
  ECL2_B33: {
    id: 'term_ecl2_b33',
    eclKey: 'ECL2_B33',
    title: 'Automated Surgeon — Sigma Auth Terminal',
    promptText:
      'A mechanical voice echoes from the med-bay console: "SUBJECT NOT COVERED BY RAM INSURANCE. INPUT VALID SIGMA NUMBER:"',
    hintText:
      'Recovered medical notes (LOG_05 / LOG_06) list active Sigma clearance codes A22151 and A95151.',
    acceptedCodes: ['A22151', 'A95151', 'A10151'],
    rewardXp: 250,
    rewardCredits: 200,
    unlockLogbookId: 5,
  },
  ECL3_B49: {
    id: 'term_ecl3_b49',
    eclKey: 'ECL3_B49',
    title: 'Ceres Observation Bay — Keycard Terminal',
    promptText:
      'The holoscreen flashes amber: "KEYCARD VERIFIED. INPUT THIS WEEK\'S 3-LETTER BIO-LAB PASSCODE:"',
    hintText:
      'The Ceres terminal rotates on a 3-letter genetic sequence acronym found in lab logs (LOG_10): DNA.',
    acceptedCodes: ['DNA'],
    rewardXp: 300,
    rewardCredits: 250,
    unlockLogbookId: 10,
  },
  ECL6_B96: {
    id: 'term_ecl6_b96',
    eclKey: 'ECL6_B96',
    title: 'Mariposa Shuttered Shop — Watchword Lock',
    promptText:
      'A recessed intercom grille crackles behind the closed storefront: "SPEAK THE LANTERN COUNTERSIGN:"',
    hintText:
      'The promenade undercover contact (LOG_28) passed the historic lantern phrase: TWO IF BY SEA.',
    acceptedCodes: ['TWO IF BY SEA', '2 IF BY SEA'],
    rewardXp: 400,
    rewardCredits: 350,
    unlockLogbookId: 28,
  },
  ECL6_B97: {
    id: 'term_ecl6_b97',
    eclKey: 'ECL6_B97',
    title: 'Citadel Wardrobe — Chess Contact Cipher',
    promptText:
      'Beside a chessboard of RAM officers and revolutionary soldiers, a quiet voice asks: "WHAT IS THE PASSWORD?"',
    hintText:
      'Citadel security records (LOG_29) reference the famous 1789 French Revolutionary fortress prison: BASTILLE.',
    acceptedCodes: ['BASTILLE'],
    rewardXp: 450,
    rewardCredits: 400,
    unlockLogbookId: 29,
  },
};

/** Normalizes and validates user terminal input against a passcode definition. */
export function validatePasscodeInput(term: PasscodeTerminalDef, rawInput: string): boolean {
  const normalized = rawInput.trim().replace(/\s+/g, ' ').toUpperCase();
  if (!normalized) return false;
  return term.acceptedCodes.some(
    (code) => code.trim().replace(/\s+/g, ' ').toUpperCase() === normalized
  );
}

// ============================================================================
// 4. Locked GEO Door Unlocking (BASH / PICK LOCK on barriers >= 2)
// ============================================================================

const DX: readonly number[] = [0, 1, 0, -1];
const DY: readonly number[] = [-1, 0, 1, 0];
const OPPOSITE_DIR: readonly Direction[] = [2, 3, 0, 1];
const DIR_NAMES: readonly string[] = ['North', 'East', 'South', 'West'];

const SKILL_BYPASS_SECURITY = 7;
const SKILL_OPEN_LOCK = 8;

function isConsciousOperative(ch: Character): boolean {
  return (
    ch.hpCurrent > 0 &&
    ch.status !== 'Dead' &&
    ch.status !== 'Dying' &&
    ch.status !== 'Unconscious' &&
    ch.status !== 'Comatose'
  );
}

export interface LockedDoorCandidate {
  actor: Character | null;
  actorName: string;
  skillLabel: string;
  chancePct: number;
  statValue: number;
}

/** Computes the squad's best Open Lock / Bypass Security specialist for a locked GEO door. */
export function getBestLockpickOperative(
  rules: RulesData,
  party: Character[],
  barrierCode = 2
): LockedDoorCandidate {
  const penalty = barrierCode >= 3 ? 15 : 0;
  let bestActor: Character | null = null;
  let bestSkillLabel = 'Open Lock';
  let bestRawScore = -1;
  let bestTch = 10;

  for (const ch of party) {
    if (!isConsciousOperative(ch)) continue;
    const openLock = getSkillTotal(rules, ch, SKILL_OPEN_LOCK);
    const bypassSec = getSkillTotal(rules, ch, SKILL_BYPASS_SECURITY);
    const topSkill = Math.max(openLock, bypassSec);
    const label = bypassSec > openLock ? 'Bypass Security' : 'Open Lock';
    const tch = ch.abilities[6] ?? 10;

    if (topSkill > bestRawScore || (topSkill === bestRawScore && tch > bestTch)) {
      bestActor = ch;
      bestRawScore = topSkill;
      bestSkillLabel = label;
      bestTch = tch;
    }
  }

  if (!bestActor) {
    return {
      actor: null,
      actorName: 'Squad',
      skillLabel: 'Open Lock',
      chancePct: 0,
      statValue: 0,
    };
  }

  // Trained skill uses full total; untrained fallback uses TCH * 2 so any living squad has a chance
  const basePct = bestRawScore > 0 ? bestRawScore : Math.max(12, bestTch * 2);
  const label = bestRawScore > 0 ? bestSkillLabel : 'Tech Improvisation';
  return {
    actor: bestActor,
    actorName: bestActor.name,
    skillLabel: label,
    chancePct: clamp(Math.round(basePct - penalty), 5, 95),
    statValue: bestRawScore > 0 ? bestRawScore : bestTch,
  };
}

/** Computes the squad's strongest operative for bashing a locked GEO door. */
export function getBestBashOperative(party: Character[], barrierCode = 2): LockedDoorCandidate {
  const penalty = barrierCode >= 3 ? 15 : 0;
  let bestActor: Character | null = null;
  let bestStr = -1;

  for (const ch of party) {
    if (!isConsciousOperative(ch)) continue;
    const str = ch.abilities[0] ?? 10;
    if (str > bestStr) {
      bestActor = ch;
      bestStr = str;
    }
  }

  if (!bestActor) {
    return {
      actor: null,
      actorName: 'Squad',
      skillLabel: 'STR Bash',
      chancePct: 0,
      statValue: 0,
    };
  }

  // Scales smoothly across Gold Box STR range (STR 10 -> 27%, STR 14 -> 51%, STR 18 -> 75%)
  const chancePct = clamp(Math.round(15 + (bestStr - 8) * 6 - penalty), 10, 90);
  return {
    actor: bestActor,
    actorName: bestActor.name,
    skillLabel: `STR ${bestStr}`,
    chancePct,
    statValue: bestStr,
  };
}

/**
 * Checks if the wall directly ahead of `(x, y)` in `facing` is a locked GEO door (`barriers[facing] >= 2`).
 */
export function findLockedDoorAhead(
  geo: GeoMap,
  x: number,
  y: number,
  facing: Direction
): { x: number; y: number; dir: Direction; barrierCode: number } | null {
  if (y < 0 || y >= geo.height || x < 0 || x >= geo.width) return null;
  const cell = geo.grid[y]?.[x];
  if (!cell) return null;
  const barrierCode = cell.barriers[facing] ?? 0;
  if (barrierCode < 2) return null;
  return { x, y, dir: facing, barrierCode };
}

/**
 * Permanently unlocks a GEO door by setting both `cell.barriers[dir] = 1`
 * and the adjacent cell's opposite wall barrier to `1`.
 */
export function unlockGeoDoor(geo: GeoMap, x: number, y: number, dir: Direction): void {
  const cell = geo.grid[y]?.[x];
  if (cell) {
    cell.barriers[dir] = 1;
  }

  const nx = x + DX[dir];
  const ny = y + DY[dir];
  if (nx >= 0 && nx < geo.width && ny >= 0 && ny < geo.height) {
    const neighbor = geo.grid[ny]?.[nx];
    if (neighbor) {
      neighbor.barriers[OPPOSITE_DIR[dir]] = 1;
    }
  }
}

/**
 * Resolves a `pick` or `bash` attempt on the locked GEO door directly ahead.
 * Unlocks both sides of the GEO door on success; loud failed attempts may trigger a sector alarm.
 */
export function attemptLockedDoorAction(
  rules: RulesData,
  party: Character[],
  geo: GeoMap,
  x: number,
  y: number,
  facing: Direction,
  method: 'pick' | 'bash'
): { success: boolean; actorName: string; skillPct: number; log: string; alarmTriggered: boolean } {
  const door = findLockedDoorAhead(geo, x, y, facing);
  if (!door) {
    return {
      success: false,
      actorName: 'Squad',
      skillPct: 0,
      log: 'No locked bulkhead or security door detected directly ahead.',
      alarmTriggered: false,
    };
  }

  const candidate =
    method === 'pick'
      ? getBestLockpickOperative(rules, party, door.barrierCode)
      : getBestBashOperative(party, door.barrierCode);

  if (!candidate.actor || candidate.chancePct <= 0) {
    return {
      success: false,
      actorName: 'Squad',
      skillPct: 0,
      log: 'No conscious operative is available to breach the locked door.',
      alarmTriggered: false,
    };
  }

  const roll = rollDice(1, 100);
  const dirLabel = DIR_NAMES[facing] ?? 'Forward';

  if (roll <= candidate.chancePct) {
    unlockGeoDoor(geo, x, y, facing);
    const log =
      method === 'pick'
        ? `${candidate.actorName} bypasses the ${dirLabel} security lock (${candidate.skillLabel} ${candidate.chancePct}%, rolled ${roll}) — door unlocked!`
        : `${candidate.actorName} forces the ${dirLabel} bulkhead open (${candidate.skillLabel}, ${candidate.chancePct}%, rolled ${roll}) — door breached!`;
    return {
      success: true,
      actorName: candidate.actorName,
      skillPct: candidate.chancePct,
      log,
      alarmTriggered: false,
    };
  }

  const alarmTriggered =
    method === 'bash'
      ? roll >= Math.max(70, candidate.chancePct + 15)
      : roll >= 92;

  const log =
    method === 'pick'
      ? `${candidate.actorName} fails to bypass the ${dirLabel} lock (${candidate.skillLabel} ${candidate.chancePct}%, rolled ${roll}).${
          alarmTriggered ? ' TAMPER SENSOR TRIPPED — SECTOR ALARM!' : ' Mechanism holds.'
        }`
      : `${candidate.actorName}'s shoulder charge bounces off the ${dirLabel} bulkhead (${candidate.skillLabel}, ${candidate.chancePct}%, rolled ${roll}).${
          alarmTriggered ? ' The loud impact echoes down the corridor — SECTOR ALARM!' : ''
        }`;

  return {
    success: false,
    actorName: candidate.actorName,
    skillPct: candidate.chancePct,
    log,
    alarmTriggered,
  };
}

// ============================================================================
// 5. 16 Location-Specific OG Shops (rules.shops) + Ammo Clip/Fill Purchasing
// ============================================================================

export interface LocationShopListing {
  template: ItemTemplate;
  price: number;
  category: 'weapon' | 'armor' | 'gear';
  desc: string;
}

function describeShopItem(t: ItemTemplate, items: ItemsData): {
  category: 'weapon' | 'armor' | 'gear';
  desc: string;
} {
  const def = items.itemTypes[t.itemType];
  if (!def) {
    return { category: 'gear', desc: `TACTICAL GEAR • WT ${t.weight}` };
  }

  if (def.slot === 1) {
    const ac = (def.armorBonus ?? 0) + (t.plus || 0);
    return {
      category: 'armor',
      desc: `ARMOR +${ac} AC • WT ${t.weight}${t.plus > 0 ? ` • +${t.plus} ENHANCED` : ''}`,
    };
  }

  if (def.slot === 6) {
    return {
      category: 'weapon',
      desc: `HEAVY LAUNCHER • Extends grenade range • WT ${t.weight}`,
    };
  }

  if (def.slot === 0 && !def.isConsumable) {
    const diceStr =
      def.diceSides > 0
        ? `${Math.max(1, def.diceCount)}d${def.diceSides}${def.damageBonus + (t.plus || 0) > 0 ? `+${def.damageBonus + (t.plus || 0)}` : ''}`
        : 'STUN';
    const rof = Math.max(1, Math.floor((def.attacksPerTwoRounds || 2) / 2));
    const cls = def.weaponClassName ? `${def.weaponClassName.toUpperCase()} • ` : '';
    return {
      category: 'weapon',
      desc: `${cls}DMG ${diceStr} • RNG ${def.range || 1} • ROF ${rof}`,
    };
  }

  if (def.isConsumable && def.weaponClassOrArmor === 8) {
    const dmgStr =
      def.diceSides > 0
        ? `DMG ${Math.max(1, def.diceCount)}d${def.diceSides}${def.damageBonus ? `+${def.damageBonus}` : ''}`
        : 'TACTICAL EFFECT';
    return {
      category: 'gear',
      desc: `GRENADE • ${dmgStr} • RNG ${def.range || 3}`,
    };
  }

  return {
    category: 'gear',
    desc: `${def.slotName.toUpperCase()} • WT ${t.weight}${t.quantity > 1 ? ` • QTY ${t.quantity}` : ''}`,
  };
}

/**
 * Builds an authentic location-specific shop inventory from `bundle.rules.shops[shopId]`
 * (1..16 in `public/data/rules.json`, matching `shop.cpp:36-64`), falling back gracefully
 * to shop `1` if the requested shop ID is missing or empty.
 */
export function getLocationShopCatalog(
  bundle: GameDataBundle,
  shopId: number,
  priceMult = 1
): LocationShopListing[] {
  const shops = bundle.rules.shops ?? {};
  const rawIds =
    shops[String(shopId)] ??
    shops['1'] ??
    Object.values(shops).find((arr) => Array.isArray(arr) && arr.length > 0) ??
    [];

  const mult = Number.isFinite(priceMult) && priceMult > 0 ? priceMult : 1;
  const byId = new Map<number, ItemTemplate>();
  for (const tmpl of bundle.items.templates) {
    byId.set(tmpl.id, tmpl);
  }

  const listings: LocationShopListing[] = [];
  const seenIds = new Set<number>();

  for (const tid of rawIds) {
    if (seenIds.has(tid)) continue;
    const tmpl = byId.get(tid);
    if (!tmpl) continue;
    seenIds.add(tid);

    // shop.cpp:179: a template value of 0 becomes 1 before multiplier
    const baseVal = tmpl.value > 0 ? tmpl.value : 1;
    const price = Math.max(1, Math.round(baseVal * mult));
    const { category, desc } = describeShopItem(tmpl, bundle.items);

    listings.push({
      template: tmpl,
      price,
      category,
      desc,
    });
  }

  return listings;
}

// Per-clip (10-rd) or per-warhead (1-rd heavy launcher) unit prices by itemType (shop.cpp:255)
const AMMO_UNIT_PRICE_BY_TYPE: Record<number, number> = {
  5: 10, // D.R. X-bow bolts (10-rd)
  6: 15, // Needle Gun needles (10-rd)
  7: 15, // Bolt Gun bolts (10-rd)
  9: 25, // Laser Pistol energy pack (10-rd)
  10: 30, // Rocket Pistol micro-rockets (10-rd)
  11: 45, // Rocket Rifle rockets (10-rd)
  12: 35, // Microwave Gun cell (10-rd)
  13: 40, // Laser Rifle power pack (10-rd)
  14: 40, // Heat Gun fuel cell (10-rd)
  15: 25, // Sonic Stunner cell (10-rd)
  16: 50, // Grenade Launcher shell (1-rd)
  17: 100, // Plasma Thrower canister (1-rd)
  18: 120, // Rocket Launcher warhead (1-rd)
};

export interface AmmoQuote {
  weaponName: string;
  currentAmmo: number;
  maxAmmo: number;
  clipSize: number;
  amount: number;
  cost: number;
  isHeavyLauncher: boolean;
}

/**
 * Calculates authentic `shop.cpp:241-256` ammo clip/fill capacity and price for an item,
 * or returns `null` if the item is not an ammo-fed weapon.
 */
export function getWeaponAmmoQuote(
  weapon: ItemTemplate,
  items: ItemsData,
  fillToMax = false
): AmmoQuote | null {
  const def = items.itemTypes[weapon.itemType];
  if (!def) return null;

  const kind = def.weaponClassOrArmor;
  const isGrenadeLauncher = def.slot === 6;
  const isAmmoWeapon =
    (def.slot === 0 && kind !== 0 && kind !== 8 && weapon.ammoClip) ||
    (isGrenadeLauncher && weapon.ammoClip);

  if (!isAmmoWeapon) return null;

  // shop.cpp:247-249: kinds 7 (Rocket Launcher) and 9 (Plasma Thrower) — plus Grenade Launcher —
  // hold up to 10 rounds (1-rd clip); standard ranged weapons hold up to 250 rounds (10-rd clip).
  const isHeavyLauncher = kind === 7 || kind === 9 || isGrenadeLauncher;
  const maxAmmo = isHeavyLauncher ? 10 : 250;
  const clipSize = isHeavyLauncher ? 1 : 10;
  const currentAmmo = Math.max(0, Math.floor(weapon.quantity || 0));
  const room = Math.max(0, maxAmmo - currentAmmo);
  const amount = fillToMax ? room : Math.min(room, clipSize);
  const units = isHeavyLauncher ? amount : Math.ceil(amount / 10);
  const unitPrice = AMMO_UNIT_PRICE_BY_TYPE[weapon.itemType] ?? (isHeavyLauncher ? 60 : 20);

  return {
    weaponName: weapon.displayName || weapon.name,
    currentAmmo,
    maxAmmo,
    clipSize,
    amount,
    cost: units * unitPrice,
    isHeavyLauncher,
  };
}

/**
 * Implements authentic `shop.cpp:241-331` weapon ammo clip/fill purchase:
 * - Standard ranged weapons: `10-rd` clips up to `250` rounds.
 * - Rocket / Plasma / Grenade launchers: `1-rd` reloads up to `10` rounds.
 * Returns `null` if `ch.inventory[wpnIndex]` is not a valid ammo-using weapon.
 */
export function buyAmmoClipForWeapon(
  ch: Character,
  wpnIndex: number,
  items: ItemsData,
  fillToMax = false
): { purchased: number; cost: number; log: string } | null {
  const weapon = ch.inventory[wpnIndex];
  if (!weapon) return null;

  const quote = getWeaponAmmoQuote(weapon, items, fillToMax);
  if (!quote) return null;

  if (quote.amount <= 0) {
    return {
      purchased: 0,
      cost: 0,
      log: `${quote.weaponName} is already at full ammo capacity (${quote.currentAmmo}/${quote.maxAmmo}).`,
    };
  }

  if (ch.credits < quote.cost) {
    return {
      purchased: 0,
      cost: 0,
      log: `${ch.name} lacks credits for ${quote.weaponName} ammo (needs ${quote.cost} cr, has ${ch.credits} cr).`,
    };
  }

  ch.credits -= quote.cost;
  weapon.quantity = Math.min(quote.maxAmmo, quote.currentAmmo + quote.amount);

  return {
    purchased: quote.amount,
    cost: quote.cost,
    log: `${ch.name} ${fillToMax ? 'filled' : 'loaded'} ${quote.amount} rd(s) into ${quote.weaponName} (${weapon.quantity}/${quote.maxAmmo}) for ${quote.cost} cr.`,
  };
}
