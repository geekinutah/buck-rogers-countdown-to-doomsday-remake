/**
 * Authentic OG Ship Boarding Runtime for ECL3_B52 (GEO3#52).
 *
 * Implements the exact 1990 SSI Gold Box boarding loop decoded directly from
 * ECL3.DAX#52 (0x8054..0x8B70) for all 5 SHIPS.DAX hostile hull classes:
 *   1 = Hubble    (Block 40 — RAM Scout Cruiser)        Bridge (7,7)  / Eng (12,3)
 *   2 = Adder     (Block 41 — RAM Medium Cruiser)       Bridge (2,9)  / Eng (12,12)
 *   3 = Mohave    (Block 42 — RAM Heavy Cruiser)        Bridge (6,12) / Eng (12,3)
 *   4 = Flare     (Block 43 — Pirate Medium Cruiser)    Bridge (7,7)  / Eng (12,12)
 *   5 = Liberator (Block 44 — Mercurian Medium Cruiser) Bridge (2,9)  / Eng (12,3)
 *
 * Authentic OG mechanics preserved:
 *  - Boarding Tube entry at (8, 3) facing West -> immediate initial zero-G assault (0x80CD).
 *  - Space Combat subsystem damage carryover (v0x4d70 Control==0 -> bits 1|2 pre-cleared;
 *    v0x4d76 Engines==0 -> bits 4|8 pre-cleared).
 *  - Ship Lift (Zone 1 at all 6 lift cells): travel between AIRLOCK, BRIDGE, ENGINEERING.
 *  - 4-bit capture bitmask (v0x4c0d == 15):
 *      bit 1 (Zone 10): Main Bridge Controls
 *      bit 2 (Zone 11): Secondary Bridge Controls
 *      bit 4 (Zone 12): Primary Engineering Controls
 *      bit 8 (Zone 13): Secondary Engineering Controls
 *    Neutralizing all 4 banks captures the ship (0x8815), awards prize salvage, and returns
 *    cleanly to the Solar System Helm.
 *  - Airlock Escape (Zone 2 at (8, 3)): undock and return to Maelstrom Rider at any time.
 */

import type { Direction, GameDataBundle, MonsterRecord } from './types';
import type { BoardingDeckProfile } from './spaceCombatEngine';

export type ShipDeckSection = 'airlock' | 'bridge' | 'engineering';

export interface ShipBoardingState {
  active: boolean;
  shipName: string;
  profile: BoardingDeckProfile;
  section: ShipDeckSection;
  /** OG v0x4c0d 4-bit ship control capture mask (bit1=BrMain, bit2=BrAux, bit4=EngMain, bit8=EngAux) */
  controlBitmask: number;
  enemyControlDown: boolean;
  enemyEnginesDown: boolean;
  introPlayed: boolean;
  clearedCombats: {
    tube: boolean;
    airlockGuards: boolean;
    bridgeCrew: boolean;
    engCrew: boolean;
  };
  captured: boolean;
}

export interface ShipBoardingAction {
  kind:
    | 'none'
    | 'lift_menu'
    | 'airlock_escape'
    | 'combat'
    | 'control_bank'
    | 'flavor'
    | 'captured';
  title?: string;
  lineIds?: string[];
  fallbackText?: string;
  monsters?: MonsterRecord[];
  combatSlot?: keyof ShipBoardingState['clearedCombats'];
  bitAdded?: number;
  logText?: string;
}

export const AIRLOCK_LIFT_POS: { x: number; y: number; facing: Direction } = {
  x: 3,
  y: 3,
  facing: 0,
};

export const BOARDING_TUBE_START: { x: number; y: number; facing: Direction } = {
  x: 8,
  y: 3,
  facing: 3, // Facing West into enemy airlock corridor (0x8054..0x8060)
};

export function createShipBoardingState(
  shipName: string,
  profile: BoardingDeckProfile,
  enemyControlDown: boolean,
  enemyEnginesDown: boolean
): ShipBoardingState {
  // Exact OG init 0x8075..0x808C: pre-set bits 3 if Control==0, bits 12 if Engines==0
  let mask = 0;
  if (enemyControlDown) mask |= 3;
  if (enemyEnginesDown) mask |= 12;

  return {
    active: true,
    shipName,
    profile,
    section: 'airlock',
    controlBitmask: mask,
    enemyControlDown,
    enemyEnginesDown,
    introPlayed: false,
    clearedCombats: {
      tube: false,
      airlockGuards: false,
      bridgeCrew: false,
      engCrew: false,
    },
    captured: false,
  };
}

export function getShipSectionLabel(section: ShipDeckSection): string {
  if (section === 'bridge') return 'BRIDGE DECK';
  if (section === 'engineering') return 'ENGINEERING DECK';
  return 'AIRLOCK DECK';
}

export function getBoardingProgressSummary(st: ShipBoardingState): string {
  const bridgeDone = (st.controlBitmask & 3) === 3;
  const engDone = (st.controlBitmask & 12) === 12;
  const bStr = bridgeDone ? 'BRIDGE SECURED' : `BRIDGE ${((st.controlBitmask & 1) ? 1 : 0) + ((st.controlBitmask & 2) ? 1 : 0)}/2`;
  const eStr = engDone ? 'ENG SECURED' : `ENG ${((st.controlBitmask & 4) ? 1 : 0) + ((st.controlBitmask & 8) ? 1 : 0)}/2`;
  return `${getShipSectionLabel(st.section)} • ${bStr} • ${eStr}`;
}

export function resolveBoardingRoster(
  bundle: GameDataBundle,
  roster: Array<{ id: number; count: number }>
): MonsterRecord[] {
  const out: MonsterRecord[] = [];
  for (const spec of roster) {
    const tmpl = bundle.monsters.find((m) => m.id === spec.id);
    if (!tmpl) continue;
    for (let i = 0; i < spec.count; i++) {
      out.push(tmpl);
    }
  }
  if (out.length === 0) {
    const fallback = bundle.monsters.find((m) => m.id === 30) ?? bundle.monsters.find((m) => m.side !== 0);
    if (fallback) out.push(fallback, fallback);
  }
  return out.slice(0, 6);
}

/**
 * Computes destination tile when riding the Ship Lift (ECL3_B52 Zone 1: 0x82A6..0x833B).
 */
export function getShipLiftDestination(
  st: ShipBoardingState,
  target: ShipDeckSection
): { x: number; y: number; facing: Direction; damageNotice?: string } {
  if (target === 'airlock') {
    return { ...AIRLOCK_LIFT_POS };
  }
  if (target === 'bridge') {
    return {
      x: st.profile.bridgeLift.x,
      y: st.profile.bridgeLift.y,
      facing: 0,
      damageNotice: st.enemyControlDown ? "IT'S BADLY DAMAGED UP THERE..." : undefined,
    };
  }
  return {
    x: st.profile.engLift.x,
    y: st.profile.engLift.y,
    facing: 0,
    damageNotice: st.enemyEnginesDown ? "IT'S BADLY DAMAGED DOWN THERE..." : undefined,
  };
}

/**
 * Evaluates a step onto a GEO 52 event cell while aboard a boarded hostile warship.
 * Returns the exact OG ECL3_B52 zone outcome (lift menu, crew combat, control bank shutdown,
 * airlock escape, or ship capture victory when bitmask === 15).
 */
export function handleShipBoardingZone(
  bundle: GameDataBundle,
  st: ShipBoardingState,
  eventId: number
): ShipBoardingAction {
  const ev = eventId & 63;

  // Zone 1: Ship Lift (all 6 lift coordinates across Airlock, 3 Bridge layouts, 2 Engineering layouts)
  if (ev === 1) {
    return {
      kind: 'lift_menu',
      title: `${st.profile.shipClassLabel} "${st.shipName.toUpperCase()}" // LIFT`,
      lineIds: ['ECL3_B52_8202'],
      fallbackText: 'WHAT LEVEL?',
    };
  }

  // Zone 2: Airlock back to Maelstrom Rider (8, 3)
  if (ev === 2) {
    return {
      kind: 'airlock_escape',
      title: 'BOARDING TUBE AIRLOCK',
      lineIds: ['ECL3_B52_8351'],
      fallbackText: 'THE AIRLOCK TO YOUR SHIP LIES TO THE EAST.',
    };
  }

  // Zone 3: In front of enemy airlock (7, 3)
  if (ev === 3) {
    return {
      kind: 'flavor',
      title: 'ENEMY AIRLOCK',
      lineIds: ['ECL3_B52_8386'],
      fallbackText: 'YOU ARE STANDING IN FRONT OF THE ENEMY AIRLOCK.',
      logText: 'Entered enemy ship airlock corridor.',
    };
  }

  // Zone 4: Airlock Security Ambush (6, 3) -> slot 2
  if (ev === 4) {
    if (st.clearedCombats.airlockGuards) {
      return { kind: 'none' };
    }
    return {
      kind: 'combat',
      title: `${st.profile.shipClassLabel} // AIRLOCK SECURITY`,
      lineIds: ['ECL3_B52_83E5'],
      fallbackText: 'GUARDS ATTACK FROM BOTH SIDES.',
      monsters: resolveBoardingRoster(bundle, st.profile.airlockGuardsRoster),
      combatSlot: 'airlockGuards',
      logText: 'Airlock security squad attacks from both sides!',
    };
  }

  // Zone 5: Corridor capture check (5, 3)
  if (ev === 5) {
    if (st.controlBitmask === 15 && !st.captured) {
      st.captured = true;
      return {
        kind: 'captured',
        title: `${st.profile.shipClassLabel} CAPTURED`,
        lineIds: ['ECL3_B52_8815'],
        fallbackText: 'YOU HAVE CAPTURED THEIR SHIP.',
      };
    }
    return { kind: 'none' };
  }

  // Zones 6, 7, 8: Crew Quarters / Cabins on Airlock Deck
  if (ev === 6) {
    return {
      kind: 'flavor',
      title: 'CREW QUARTERS',
      lineIds: ['ECL3_B52_843A'],
      fallbackText: 'YOU HAVE ENTERED A CREW QUARTERS AREA.',
    };
  }
  if (ev === 7) {
    return {
      kind: 'flavor',
      title: "CREWMAN'S CABIN",
      lineIds: ['ECL3_B52_8467'],
      fallbackText: "YOU ARE IN A CREWMAN'S CABIN.",
    };
  }
  if (ev === 8) {
    return {
      kind: 'flavor',
      title: "OFFICER'S CABIN",
      lineIds: ['ECL3_B52_8492'],
      fallbackText: "YOU HAVE ENTERED AN OFFICER'S CABIN.",
    };
  }

  // Zone 9: Bridge Crew Defense (7,6 / 2,8 / 6,11) -> slot 3
  if (ev === 9) {
    if (st.clearedCombats.bridgeCrew) {
      return { kind: 'none' };
    }
    return {
      kind: 'combat',
      title: `${st.profile.shipClassLabel} // BRIDGE DEFENSE`,
      lineIds: ['ECL3_B52_84E8'],
      fallbackText: 'THE BRIDGE CREW ATTACKS.',
      monsters: resolveBoardingRoster(bundle, st.profile.bridgeCrewRoster),
      combatSlot: 'bridgeCrew',
      logText: 'Enemy bridge crew opens fire!',
    };
  }

  // Zone 10: Main Bridge Controls (bit 1)
  if (ev === 10) {
    return applyControlBankBit(
      st,
      1,
      'MAIN BRIDGE CONTROLS',
      'ECL3_B52_8532',
      'YOU HAVE LOCATED MANY OF THE MAIN BRIDGE CONTROLS.'
    );
  }

  // Zone 11: Secondary Bridge Controls (bit 2)
  if (ev === 11) {
    return applyControlBankBit(
      st,
      2,
      'BRIDGE AUXILIARY CONTROLS',
      'ECL3_B52_8576',
      'YOU HAVE FOUND SOME BRIDGE CONTROLS.'
    );
  }

  // Zone 12: Primary Engineering Controls (bit 4)
  if (ev === 12) {
    return applyControlBankBit(
      st,
      4,
      'ENGINEERING PRIMARY CONTROLS',
      'ECL3_B52_85AF',
      'YOU FIND MANY ENGINEERING CONTROLS.'
    );
  }

  // Zone 13: Secondary Engineering Controls (bit 8)
  if (ev === 13) {
    return applyControlBankBit(
      st,
      8,
      'ENGINEERING REACTOR CONTROLS',
      'ECL3_B52_85E8',
      'YOU ARE IN FRONT OF MANY OF THE ENGINEERING CONTROLS.'
    );
  }

  // Zone 14: Engineering Emergency Airlock
  if (ev === 14) {
    return {
      kind: 'flavor',
      title: 'ENGINEERING EMERGENCY AIRLOCK',
      lineIds: ['ECL3_B52_8625'],
      fallbackText: 'YOU ARE AT THE ENGINEERING EMERGENCY AIRLOCK.',
    };
  }

  // Zone 15: Engineering Crew Defense (12,2 / 12,11) -> slot 4
  if (ev === 15) {
    if (st.clearedCombats.engCrew) {
      return { kind: 'none' };
    }
    return {
      kind: 'combat',
      title: `${st.profile.shipClassLabel} // ENGINEERING DEFENSE`,
      lineIds: ['ECL3_B52_8682'],
      fallbackText: 'THE ENGINEERING CREW ATTACKS.',
      monsters: resolveBoardingRoster(bundle, st.profile.engCrewRoster),
      combatSlot: 'engCrew',
      logText: 'Enemy engineering crew attacks!',
    };
  }

  return { kind: 'none' };
}

function applyControlBankBit(
  st: ShipBoardingState,
  bit: number,
  title: string,
  lineId: string,
  fallbackText: string
): ShipBoardingAction {
  if ((st.controlBitmask & bit) !== 0) {
    return {
      kind: 'flavor',
      title,
      lineIds: ['ECL3_B52_86B9'],
      fallbackText: 'YOU SEE MANY CONTROLS, BUT THEY ARE EITHER DAMAGED OR SHUT DOWN.',
    };
  }
  st.controlBitmask |= bit;
  if (st.controlBitmask === 15 && !st.captured) {
    st.captured = true;
    return {
      kind: 'captured',
      title: `${st.profile.shipClassLabel} CAPTURED!`,
      lineIds: [lineId, 'ECL3_B52_86F5', 'ECL3_B52_8815'],
      fallbackText: `${fallbackText} YOU SHUT THEM DOWN. YOU HAVE CAPTURED THEIR SHIP.`,
      bitAdded: bit,
      logText: `${title} shut down — ALL SHIP CONTROLS NEUTRALIZED! Ship captured!`,
    };
  }
  return {
    kind: 'control_bank',
    title,
    lineIds: [lineId, 'ECL3_B52_86F5'],
    fallbackText: `${fallbackText} YOU SHUT THEM DOWN.`,
    bitAdded: bit,
    logText: `${title} shut down! (${getBoardingProgressSummary(st)})`,
  };
}
