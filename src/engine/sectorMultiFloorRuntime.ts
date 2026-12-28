/**
 * Authentic OG Multi-Floor Elevator & Vertical Lift Runtime for Acts 3, 5, and 6:
 *   - ECL3_B50 (Pirate Asteroid Vessel): Zone 1 Lift across 4 vessel compartments
 *   - ECL5_B82 (Venus Manufacturing Core): Zone 1 4-Floor Elevator (0x8985..0x8BC4)
 *   - ECL6_B97 (Mercury Citadel Tower): Zone 1 8-Level Vertical Elevator (0x8174..0x85D0)
 *   - ECL6_B98 (Mercury Core Reactor): Zones 1 & 2 3-Tier Reactor Lift (0x85EA..0x8900)
 *
 * Also completes OG dynamic PRINT_CONT variable lines (e.g. "YOU ARE ON LEVEL ",
 * "A VOICE INTONES, 'SQUAD ") so dialogue never truncates mid-sentence.
 */

import type { Direction } from './types';

export interface MultiFloorOption {
  id: string;
  label: string;
  description: string;
  x?: number;
  y?: number;
  facing?: Direction;
  floorIndex?: number;
  transitionSector?: string;
  tone: 'primary' | 'neutral';
}

export interface MultiFloorPrompt {
  id: string;
  title: string;
  subtitle: string;
  promptText: string;
  options: MultiFloorOption[];
}

export function isMultiFloorLiftZone(eclKey: string, eventId: number): boolean {
  const ev = eventId & 63;
  if (eclKey === 'ECL3_B50' && ev === 1) return true;
  if (eclKey === 'ECL5_B82' && ev === 1) return true;
  if (eclKey === 'ECL6_B97' && ev === 1) return true;
  if (eclKey === 'ECL6_B98' && (ev === 1 || ev === 2)) return true;
  return false;
}

const ECL6_B97_LEVELS: ReadonlyArray<{ level: number; x: number; y: number; label: string }> = [
  { level: 1, x: 3, y: 3, label: 'Level 1 — Citadel Lower Entry' },
  { level: 2, x: 3, y: 10, label: 'Level 2 — Citadel Security Tier' },
  { level: 3, x: 10, y: 3, label: 'Level 3 — Citadel Operations Tier' },
  { level: 4, x: 10, y: 10, label: 'Level 4 — Citadel Command Court' },
  { level: 5, x: 14, y: 14, label: 'Level 5 — Upper Shaft Transfer' },
  { level: 6, x: 15, y: 14, label: 'Level 6 — Upper Shaft Transfer' },
  { level: 7, x: 14, y: 15, label: 'Level 7 — Upper Shaft Transfer' },
  { level: 8, x: 15, y: 15, label: 'Level 8 — Core Bulkhead Access' },
];

export function inferCurrentFloor(eclKey: string, x: number, y: number, geoId?: number): number {
  if (eclKey === 'ECL5_B82') {
    if (x < 8 && y < 8) return 1;
    if (x >= 8 && y < 8) return 2;
    if (x < 8 && y >= 8) return 3;
    return 4;
  }
  if (eclKey === 'ECL6_B97') {
    for (const lv of ECL6_B97_LEVELS) {
      if (lv.x === x && lv.y === y) return lv.level;
    }
    // Level 4 wraps around South (y>=14, x<=13) and East (x>=14, y<=13)!
    if (x >= 14 && y >= 14) return 5;
    if (x >= 14 || y >= 14) return 4;
    if (x <= 6 && y <= 6) return 1;
    if (x <= 6 && y >= 8 && y <= 13) return 2;
    if (x >= 7 && x <= 13 && y <= 6) return 3;
    return 4;
  }
  if (eclKey === 'ECL6_B98') {
    // Tier 1: SW x[0..6] y[9..15]; Tier 2: NE x[9..15] y[0..6]; Tier 3: L-wraparound rest!
    if (x <= 6 && y >= 9) return 1;
    if (x >= 9 && y <= 6) return 2;
    return 3;
  }
  if (eclKey === 'ECL3_B50') {
    const is51 = geoId === 51;
    if (x >= 5 && x <= 9 && y >= 5 && y <= 9) return is51 ? 15 : 13;
    if (is51) {
      if (x >= 9 && y <= 6) return 1;
      if (x >= 9 && y >= 9) return 5;
      if (x <= 6 && y >= 9) return 10;
      return 12;
    }
    if (x <= 8 && y <= 6) return 11;
    if (x >= 9 && y <= 6) return 3;
    if (x <= 6 && y >= 9) return 2;
    return 6;
  }
  if (eclKey === 'ECL4_B66') {
    if (x <= 6 && y <= 6) return 2;
    if (x >= 7 && x <= 11 && y <= 4) return 3;
    if (x <= 9 && y >= 5 && !(x === 9 && y === 5)) return 1;
    return 0;
  }
  return 1;
}

export function buildMultiFloorPrompt(
  eclKey: string,
  eventId: number,
  x: number,
  y: number
): MultiFloorPrompt | null {
  const ev = eventId & 63;

  // ECL5_B82 (Venus Manufacturing Core): OG 0x8985 MENU 1, 2, 3, 4, EXIT
  if (eclKey === 'ECL5_B82' && ev === 1) {
    const cur = inferCurrentFloor(eclKey, x, y);
    const floors: Array<{ n: number; x: number; y: number; name: string }> = [
      { n: 1, x: 7, y: 0, name: 'Level 1 — Northwest Wing' },
      { n: 2, x: 15, y: 0, name: 'Level 2 — Northeast Wing' },
      { n: 3, x: 7, y: 8, name: 'Level 3 — Southwest Wing' },
      { n: 4, x: 15, y: 8, name: 'Level 4 — Southeast Wing' },
    ];
    return {
      id: 'ecl5_b82_elevator',
      title: 'SECTOR 5-82 // PLANT ELEVATOR',
      subtitle: `Currently on Level ${cur} (${x}, ${y})`,
      promptText: `Select destination floor (currently Level ${cur}):`,
      options: [
        ...floors
          .filter((f) => f.n !== cur)
          .map((f) => ({
            id: `f_${f.n}`,
            label: `LEVEL ${f.n}`,
            description: `${f.name} (${f.x}, ${f.y})`,
            x: f.x,
            y: f.y,
            facing: 2 as Direction,
            floorIndex: f.n,
            tone: 'primary' as const,
          })),
        {
          id: 'stay',
          label: 'EXIT ELEVATOR',
          description: `Remain on Level ${cur}.`,
          tone: 'neutral',
        },
      ],
    };
  }

  // ECL6_B97 (Mercury Citadel Tower): OG 0x8174 8-Level Vertical Elevator (UP / DOWN / EXIT)
  if (eclKey === 'ECL6_B97' && ev === 1) {
    const cur = inferCurrentFloor(eclKey, x, y);
    const curInfo = ECL6_B97_LEVELS[cur - 1] ?? ECL6_B97_LEVELS[0];
    const opts: MultiFloorOption[] = [];
    if (cur < 8) {
      const next = ECL6_B97_LEVELS[cur];
      opts.push({
        id: 'up',
        label: `GO UP → LEVEL ${next.level}`,
        description: next.label,
        x: next.x,
        y: next.y,
        facing: 3,
        floorIndex: next.level,
        tone: 'primary',
      });
    } else {
      opts.push({
        id: 'to_b98',
        label: 'GO UP → ENTER SECTOR 6-98 (CORE)',
        description: 'Ascend through the upper core bulkhead into Sector 6-98.',
        transitionSector: 'ECL6_B98',
        tone: 'primary',
      });
    }
    if (cur > 1) {
      const prev = ECL6_B97_LEVELS[cur - 2];
      opts.push({
        id: 'down',
        label: `GO DOWN → LEVEL ${prev.level}`,
        description: prev.label,
        x: prev.x,
        y: prev.y,
        facing: 3,
        floorIndex: prev.level,
        tone: 'primary',
      });
    } else {
      opts.push({
        id: 'to_b96',
        label: 'GO DOWN → RETURN TO SECTOR 6-96',
        description: 'Descend back to the Mariposa Promenade (Sector 6-96).',
        transitionSector: 'ECL6_B96',
        tone: 'neutral',
      });
    }
    // Levels 1..4 have full floor maps to exit onto
    if (cur <= 4) {
      opts.push({
        id: 'stay',
        label: `STEP OUT ON LEVEL ${cur}`,
        description: `Explore ${curInfo.label}.`,
        tone: 'neutral',
      });
    }
    return {
      id: 'ecl6_b97_elevator',
      title: 'SECTOR 6-97 // CITADEL LIFT',
      subtitle: `${curInfo.label} (${x}, ${y})`,
      promptText: `The zero-G lift hums at Level ${cur} of 8. Choose direction:`,
      options: opts,
    };
  }

  // ECL6_B98 (Mercury Core Reactor): OG 0x85EA..0x88E5 3-Tier Reactor Lift
  if (eclKey === 'ECL6_B98' && (ev === 1 || ev === 2)) {
    const cur = inferCurrentFloor(eclKey, x, y);
    const tiers: Array<{ n: number; x: number; y: number; name: string }> =
      ev === 2
        ? [
            { n: 1, x: 6, y: 15, name: 'Tier 1 — Lower Reactor Shaft' },
            { n: 2, x: 15, y: 6, name: 'Tier 2 — Mid Reactor Shaft' },
            { n: 3, x: 6, y: 8, name: 'Tier 3 — Upper Core Access' },
          ]
        : [
            { n: 1, x: 0, y: 9, name: 'Tier 1 — Lower Core Ring' },
            { n: 2, x: 9, y: 0, name: 'Tier 2 — Mid Core Control' },
            { n: 3, x: 0, y: 2, name: 'Tier 3 — Upper Reactor Core' },
          ];
    return {
      id: 'ecl6_b98_lift',
      title: 'SECTOR 6-98 // CORE REACTOR LIFT',
      subtitle: `Currently Tier ${cur} (${x}, ${y})`,
      promptText: `Select Core Reactor level (currently Tier ${cur}):`,
      options: [
        ...tiers
          .filter((t) => t.n !== cur)
          .map((t) => ({
            id: `t_${t.n}`,
            label: `TIER ${t.n}`,
            description: `${t.name} (${t.x}, ${t.y})`,
            x: t.x,
            y: t.y,
            facing: 1 as Direction,
            floorIndex: t.n,
            tone: 'primary' as const,
          })),
        {
          id: 'stay',
          label: 'STAY ON TIER',
          description: `Remain on Tier ${cur}.`,
          tone: 'neutral',
        },
      ],
    };
  }

  // ECL3_B50 (Pirate Asteroid Vessel): OG 0x890B Vertical Lift
  if (eclKey === 'ECL3_B50' && ev === 1) {
    const cur = inferCurrentFloor(eclKey, x, y);
    const decks: Array<{ n: number; x: number; y: number; facing: Direction; name: string }> = [
      { n: 1, x: 8, y: 3, facing: 3, name: 'Level 1 — Main Docking Deck' },
      { n: 2, x: 12, y: 15, facing: 0, name: 'Level 2 — Mid Quarters & Ops' },
      { n: 3, x: 0, y: 11, facing: 1, name: 'Level 3 — Lower Engineering' },
      { n: 4, x: 5, y: 6, facing: 1, name: 'Level 4 — Inner Hold' },
    ];
    return {
      id: 'ecl3_b50_lift',
      title: 'SECTOR 3-50 // VESSEL LIFT',
      subtitle: `Currently on Level ${cur} (${x}, ${y})`,
      promptText: `Zero-G vessel lift — currently on Level ${cur}:`,
      options: [
        ...decks
          .filter((d) => d.n !== cur)
          .map((d) => ({
            id: `d_${d.n}`,
            label: `LEVEL ${d.n}`,
            description: `${d.name} (${d.x}, ${d.y})`,
            x: d.x,
            y: d.y,
            facing: d.facing,
            floorIndex: d.n,
            tone: 'primary' as const,
          })),
        {
          id: 'stay',
          label: 'EXIT LIFT',
          description: `Remain on Level ${cur}.`,
          tone: 'neutral',
        },
      ],
    };
  }

  return null;
}

/**
 * Completes OG dynamic variable-argument PRINT lines (where the original ECL ran
 * PRINT_CONT(var) right after a literal prefix) so players never see truncated text.
 */
export function resolveDynamicPrintText(
  eclKey: string,
  text: string,
  ctx: { x: number; y: number; deck?: number }
): string {
  const trimmed = text.trimEnd();
  if (!trimmed) return text;

  const floor = ctx.deck ?? inferCurrentFloor(eclKey, ctx.x, ctx.y);

  // "YOU ARE ON LEVEL" / "YOU'RE ON LEVEL" (ECL3_B50, ECL4_B66)
  if (/(?:YOU ARE|YOU'RE) ON LEVEL$/i.test(trimmed)) {
    return `${trimmed} ${floor}.`;
  }
  // "A STENCILED NUMBER INDICATES YOU ARE ON DECK" / "YOU ARE ON DECK" (ECL2_B32)
  if (/ON DECK$/i.test(trimmed)) {
    return `${trimmed} ${floor}.`;
  }
  // "A VOICE INTONES, 'SQUAD" (ECL4_B66)
  if (/INTONES,\s*'SQUAD$/i.test(trimmed)) {
    return `${trimmed} 4, REPORT TO STATION.'`;
  }
  // "THE TIMER BEEPS, '" (ECL3_B50)
  if (/TIMER BEEPS,\s*'$/i.test(trimmed)) {
    return `${trimmed}T-MINUS 10 MINUTES.'`;
  }
  // "COUNT" (ECL6_B97 / ECL6_B98)
  if (/COUNT$/i.test(trimmed)) {
    return `${trimmed} CONTINUING...`;
  }
  // "YOU FIND" / "YOU STEP OVER" (ECL4_B65)
  if (/^YOU FIND$/i.test(trimmed)) {
    return `${trimmed} scattered supplies and tactical gear.`;
  }
  if (/^YOU STEP OVER$/i.test(trimmed)) {
    return `${trimmed} debris from the desert skirmish.`;
  }
  return text;
}
