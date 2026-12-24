import type {
  Character,
  Direction,
  GameDataBundle,
  ItemTemplate,
  RulesData,
  ZoneEventRecord,
} from './types';
import { clamp, evaluateSkillCheck, getSkillTotal, rollDice } from './rulesEngine';
import { canStepInDirection, getCell, type ExplorationState } from './eclRunner';

// Authentic skill IDs from public/data/rules.json
export const SKILL_REPAIR_ELECTRICAL = 1;
export const SKILL_JURY_RIG = 6;
export const SKILL_BYPASS_SECURITY = 7;
export const SKILL_OPEN_LOCK = 8;
export const SKILL_SENSOR_OPERATION = 10;
export const SKILL_DIAGNOSE = 23;
export const SKILL_PROGRAMMING = 43;
export const SKILL_HIDE_IN_SHADOWS = 61;
export const SKILL_MOVE_SILENTLY = 62;
export const SKILL_MANEUVER_0G = 67;
export const SKILL_INTIMIDATE = 72;
export const SKILL_LEADERSHIP = 73;
export const SKILL_FAST_TALK = 76;
export const SKILL_ETIQUETTE = 79;
export const SKILL_NOTICE = 83;

const ABILITY_IDX: Record<string, number> = {
  DEX: 1,
  INT: 3,
  WIS: 4,
  CHA: 5,
  TCH: 6,
};

const DIR_LABELS = ['NORTH', 'EAST', 'SOUTH', 'WEST'] as const;
const DX = [0, 1, 0, -1];
const DY = [-1, 0, 1, 0];

export interface ExplorationChoiceOption {
  id: string;
  label: string;
  description: string;
  skillId?: number;
  skillName?: string;
  difficulty?: number;
  bestOperativeName?: string;
  bestChancePct?: number;
  tone: 'primary' | 'skill' | 'combat' | 'neutral';
}

export interface ExplorationChoicePrompt {
  id: string;
  title: string;
  subtitle: string;
  options: ExplorationChoiceOption[];
}

export interface ExplorationChoiceResolution {
  outcome: 'combat' | 'avoided_combat' | 'reward' | 'continue';
  log: string;
  tone: 'info' | 'hit' | 'miss' | 'hazard' | 'victory';
  bonusCredits?: number;
  bonusXp?: number;
  bonusItem?: ItemTemplate | null;
}

export interface SectorSearchResult {
  found: boolean;
  kind: 'cache' | 'secret_door' | 'nothing';
  log: string;
  credits?: number;
  xp?: number;
  item?: ItemTemplate | null;
}

function isOperativeActive(ch: Character): boolean {
  return (
    ch.status !== 'Dead' &&
    ch.status !== 'Comatose' &&
    ch.status !== 'Unconscious' &&
    ch.status !== 'Dying'
  );
}

function scaleSkillTarget(skillTotal: number, difficulty: number): number {
  if (difficulty === 0) return skillTotal * 4;
  if (difficulty === 1) return skillTotal * 2;
  if (difficulty === 3) return Math.floor(skillTotal / 2);
  if (difficulty >= 4) return Math.floor(skillTotal / 4);
  return skillTotal;
}

function getSkillName(rules: RulesData, skillId: number): string {
  return rules.skills.find((s) => s.id === skillId)?.name ?? `Skill #${skillId}`;
}

function getGoverningStat(rules: RulesData, ch: Character, skillId: number): number {
  const def = rules.skills.find((s) => s.id === skillId);
  const idx = ABILITY_IDX[def?.ability ?? 'INT'] ?? 3;
  return ch.abilities[idx] ?? 10;
}

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Finds the conscious party member with the highest trained skill total for `skillId`,
 * computing the exact live success percentage for `evaluateSkillCheck(skillTotal, difficulty)`.
 * Returns null if no conscious operative has allocated points in `skillId`.
 */
export function getBestPartySkillOperative(
  rules: RulesData,
  party: Character[],
  skillId: number,
  difficulty = 2
): { operative: Character; skillTotal: number; chancePct: number } | null {
  let bestOp: Character | null = null;
  let bestTotal = 0;
  let bestStat = -1;

  for (const ch of party) {
    if (!isOperativeActive(ch)) continue;
    const total = getSkillTotal(rules, ch, skillId);
    if (total <= 0) continue;
    const stat = getGoverningStat(rules, ch, skillId);
    if (total > bestTotal || (total === bestTotal && stat > bestStat)) {
      bestOp = ch;
      bestTotal = total;
      bestStat = stat;
    }
  }

  if (!bestOp || bestTotal <= 0) return null;
  const scaled = scaleSkillTarget(bestTotal, difficulty);
  return {
    operative: bestOp,
    skillTotal: bestTotal,
    chancePct: clamp(scaled, 0, 100),
  };
}

interface CandidateSkillPick {
  operative: Character | null;
  skillId: number;
  skillName: string;
  skillTotal: number;
  difficulty: number;
  chancePct: number;
  untrained: boolean;
}

/**
 * Picks the highest-odds skill from an ordered candidate list across the live party.
 * Falls back to an untrained governing-ability check (+1 difficulty) if no operative
 * has points in any candidate skill, keeping probabilities 100% faithful to resolution.
 */
function pickBestCandidateSkill(
  rules: RulesData,
  party: Character[],
  candidateSkillIds: number[],
  difficulty: number
): CandidateSkillPick {
  let bestTrained: CandidateSkillPick | null = null;

  for (const sid of candidateSkillIds) {
    const res = getBestPartySkillOperative(rules, party, sid, difficulty);
    if (!res) continue;
    if (!bestTrained || res.chancePct > bestTrained.chancePct || (res.chancePct === bestTrained.chancePct && res.skillTotal > bestTrained.skillTotal)) {
      bestTrained = {
        operative: res.operative,
        skillId: sid,
        skillName: getSkillName(rules, sid),
        skillTotal: res.skillTotal,
        difficulty,
        chancePct: res.chancePct,
        untrained: false,
      };
    }
  }

  if (bestTrained) return bestTrained;

  // Untrained fallback using highest governing ability at +1 difficulty penalty
  const fallbackSkillId = candidateSkillIds[0];
  const fallbackDiff = Math.min(4, difficulty + 1);
  let bestOp: Character | null = null;
  let bestStat = 0;

  for (const ch of party) {
    if (!isOperativeActive(ch)) continue;
    const stat = getGoverningStat(rules, ch, fallbackSkillId);
    if (!bestOp || stat > bestStat) {
      bestOp = ch;
      bestStat = stat;
    }
  }

  const scaled = bestOp ? scaleSkillTarget(bestStat, fallbackDiff) : 0;
  return {
    operative: bestOp,
    skillId: fallbackSkillId,
    skillName: getSkillName(rules, fallbackSkillId),
    skillTotal: bestStat,
    difficulty: fallbackDiff,
    chancePct: clamp(scaled, 0, 100),
    untrained: true,
  };
}

function executeChoiceSkillRoll(
  rules: RulesData,
  party: Character[],
  skillId: number,
  difficulty: number
): {
  operativeName: string;
  skillName: string;
  result: ReturnType<typeof evaluateSkillCheck>;
} {
  const skillName = getSkillName(rules, skillId);
  const trained = getBestPartySkillOperative(rules, party, skillId, difficulty);
  if (trained) {
    return {
      operativeName: trained.operative.name,
      skillName,
      result: evaluateSkillCheck(trained.skillTotal, difficulty),
    };
  }

  // Untrained fallback matches pickBestCandidateSkill exactly (already scaled at difficulty)
  let bestOp: Character | null = null;
  let bestStat = 0;
  for (const ch of party) {
    if (!isOperativeActive(ch)) continue;
    const stat = getGoverningStat(rules, ch, skillId);
    if (!bestOp || stat > bestStat) {
      bestOp = ch;
      bestStat = stat;
    }
  }
  const statVal = bestOp ? bestStat : 0;
  return {
    operativeName: bestOp?.name ?? 'Squad',
    skillName,
    result: evaluateSkillCheck(statVal, difficulty),
  };
}

function cloneItemTemplate(tmpl: ItemTemplate, overrides?: Partial<ItemTemplate>): ItemTemplate {
  return {
    ...tmpl,
    nameIds: [...tmpl.nameIds],
    special: [...tmpl.special],
    readied: false,
    ...overrides,
  };
}

function createSupplyItem(
  bundle: GameDataBundle,
  kind: 'medkit' | 'frag_grenade' | 'stun_grenade'
): ItemTemplate {
  if (kind === 'frag_grenade') {
    const frag =
      bundle.items.templates.find((t) => t.id === 33) ??
      bundle.items.templates.find((t) => t.id === 32);
    if (frag) {
      return cloneItemTemplate(frag, {
        displayName: 'Frag Grenade',
        quantity: 1,
      });
    }
    return {
      id: 33,
      itemType: 33,
      name: 'Explosive Grenade',
      displayName: 'Frag Grenade',
      nameIds: [33],
      plus: 0,
      saveBonus: 0,
      flags: 0,
      readied: false,
      notTreasure: false,
      ammoClip: false,
      weight: 1,
      quantity: 1,
      value: 50,
      special: [0, 6, 128],
    };
  }

  if (kind === 'stun_grenade') {
    const stun = bundle.items.templates.find((t) => t.id === 35);
    if (stun) {
      return cloneItemTemplate(stun, {
        displayName: 'Stun Grenade',
        quantity: 1,
      });
    }
  }

  // Field Med-Kit (built on Misc utility itemType 31 from items.json)
  const baseMisc = bundle.items.templates.find((t) => t.id === 31);
  if (baseMisc) {
    return cloneItemTemplate(baseMisc, {
      id: 901,
      name: 'Field Med-Kit',
      displayName: 'Field Med-Kit',
      quantity: 1,
      value: 150,
      special: [17, 12, 0],
    });
  }
  return {
    id: 901,
    itemType: 31,
    name: 'Field Med-Kit',
    displayName: 'Field Med-Kit',
    nameIds: [31],
    plus: 0,
    saveBonus: 0,
    flags: 0,
    readied: false,
    notTreasure: false,
    ammoClip: false,
    weight: 2,
    quantity: 1,
    value: 150,
    special: [17, 12, 0],
  };
}

function revealAutomapRadius(state: ExplorationState, radius: number): void {
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      const nx = state.x + dx;
      const ny = state.y + dy;
      if (nx >= 0 && nx < state.geo.width && ny >= 0 && ny < state.geo.height) {
        state.explored.add(`${nx},${ny}`);
      }
    }
  }
}

/**
 * Deterministically builds an authentic Gold Box interactive choice prompt for qualifying
 * zone events (combat ambushes, locked treasure/supply caches, and tactical terminals),
 * computing live operative skill odds from the active party.
 */
export function buildZoneChoicePrompt(
  bundle: GameDataBundle,
  state: ExplorationState,
  party: Character[],
  eventId: number,
  zone: ZoneEventRecord
): ExplorationChoicePrompt | null {
  // Skip timed alerts (eventId 0) and pure floor/ECL transitions
  if (eventId <= 0) return null;
  if (zone.eclTransition !== null && !zone.hasCombat && !zone.hasTreasure) return null;

  const promptId = `choice:${state.sector.eclKey}:${eventId}`;

  // 1. Combat Encounter Zone -> Engage vs Parley/De-Escalate vs Evasive Disengage
  if (zone.hasCombat) {
    const hostileCount = Math.max(
      1,
      zone.monsters.reduce((sum, m) => sum + Math.max(1, m.count), 0)
    );
    const parleyDiff = hostileCount >= 4 || state.sector.dataSet >= 5 ? 2 : 1;
    const evadeDiff = state.sector.isZeroG ? 1 : state.sector.dataSet >= 4 ? 2 : 1;

    const parleyPick = pickBestCandidateSkill(
      bundle.rules,
      party,
      [SKILL_FAST_TALK, SKILL_LEADERSHIP, SKILL_ETIQUETTE, SKILL_INTIMIDATE],
      parleyDiff
    );
    const evadeCandidates = state.sector.isZeroG
      ? [SKILL_MOVE_SILENTLY, SKILL_HIDE_IN_SHADOWS, SKILL_MANEUVER_0G]
      : [SKILL_MOVE_SILENTLY, SKILL_HIDE_IN_SHADOWS];
    const evadePick = pickBestCandidateSkill(bundle.rules, party, evadeCandidates, evadeDiff);

    return {
      id: promptId,
      title: `HOSTILE CONTACT — ZONE ${eventId}`,
      subtitle: `${state.sector.label} (${state.x}, ${state.y}) • ${hostileCount} Target${hostileCount === 1 ? '' : 's'} Detected`,
      options: [
        {
          id: 'engage',
          label: 'TACTICAL AMBUSH / ENGAGE',
          description: `Weapons free! Engage ${hostileCount} hostile contact${hostileCount === 1 ? '' : 's'} in tactical combat immediately.`,
          tone: 'combat',
        },
        {
          id: 'parley',
          label: 'PARLEY / DE-ESCALATE',
          description: 'Open comms hail or bluff security clearance to stand hostiles down (+120 XP on success).',
          skillId: parleyPick.skillId,
          skillName: parleyPick.skillName,
          difficulty: parleyPick.difficulty,
          bestOperativeName: parleyPick.operative?.name,
          bestChancePct: parleyPick.chancePct,
          tone: 'skill',
        },
        {
          id: 'evade',
          label: 'EVASIVE DISENGAGE',
          description: 'Mask thermal signatures and slip past the patrol undetected (+90 XP on success).',
          skillId: evadePick.skillId,
          skillName: evadePick.skillName,
          difficulty: evadePick.difficulty,
          bestOperativeName: evadePick.operative?.name,
          bestChancePct: evadePick.chancePct,
          tone: 'skill',
        },
      ],
    };
  }

  // 2. Treasure / Supply Cache Zone -> Bypass Security Lock (2x CR + bonus gear) vs Force Open
  if (zone.hasTreasure) {
    const lockDiff = state.sector.dataSet >= 5 ? 2 : 1;
    const bypassPick = pickBestCandidateSkill(
      bundle.rules,
      party,
      [SKILL_BYPASS_SECURITY, SKILL_OPEN_LOCK, SKILL_JURY_RIG],
      lockDiff
    );

    return {
      id: promptId,
      title: `SECURED SUPPLY CACHE — ZONE ${eventId}`,
      subtitle: `${state.sector.label} (${state.x}, ${state.y}) • Electronic Interlock Active`,
      options: [
        {
          id: 'bypass_cache',
          label: 'BYPASS SECURITY LOCK',
          description:
            'Disarm tamper circuit for 2× salvage (500 CR), +125 XP, and a bonus Med-Kit or Frag Grenade.',
          skillId: bypassPick.skillId,
          skillName: bypassPick.skillName,
          difficulty: bypassPick.difficulty,
          bestOperativeName: bypassPick.operative?.name,
          bestChancePct: bypassPick.chancePct,
          tone: 'skill',
        },
        {
          id: 'force_cache',
          label: 'FORCE OPEN',
          description: 'Crack the bulkhead casing manually for guaranteed standard salvage (250 CR).',
          tone: 'primary',
        },
      ],
    };
  }

  // 3. Qualifying Non-Combat Terminal / Console Zones -> Hack / Interface Terminal vs Inspect & Continue
  if (zone.lineIds.length === 0 && !zone.pictureKey) return null;
  const seed = hashSeed(`${state.sector.eclKey}:${eventId}`);
  const qualifiesAsTerminal = zone.pictureKey !== null || seed % 2 === 0;
  if (!qualifiesAsTerminal) return null;

  const termDiff = state.sector.dataSet >= 5 ? 2 : 1;
  const primaryTechPick = pickBestCandidateSkill(
    bundle.rules,
    party,
    [SKILL_PROGRAMMING, SKILL_JURY_RIG, SKILL_REPAIR_ELECTRICAL, SKILL_SENSOR_OPERATION],
    termDiff
  );
  const hackPick = primaryTechPick.untrained
    ? pickBestCandidateSkill(
        bundle.rules,
        party,
        [SKILL_BYPASS_SECURITY, SKILL_DIAGNOSE, SKILL_PROGRAMMING],
        termDiff
      )
    : primaryTechPick;

  return {
    id: promptId,
    title: `TACTICAL TERMINAL — ZONE ${eventId}`,
    subtitle: `${state.sector.label} (${state.x}, ${state.y}) • Auxiliary Data Port Online`,
    options: [
      {
        id: 'hack_terminal',
        label: 'HACK / INTERFACE TERMINAL',
        description:
          'Tap the sector data bus for +150 XP, +100 CR encrypted scrip, and expanded automap intel.',
        skillId: hackPick.skillId,
        skillName: hackPick.skillName,
        difficulty: hackPick.difficulty,
        bestOperativeName: hackPick.operative?.name,
        bestChancePct: hackPick.chancePct,
        tone: 'skill',
      },
      {
        id: 'inspect_continue',
        label: 'INSPECT & CONTINUE',
        description: 'Log surface telemetry without tripping security alarms and move on.',
        tone: 'neutral',
      },
    ],
  };
}

/**
 * Resolves a player's selected `ExplorationChoiceOption` using live party skill checks.
 * Note: Returns `bonusCredits`, `bonusXp`, and `bonusItem` payloads without mutating party
 * credits/XP/inventory directly so the caller can apply rewards once via `divvyCredits` / `giveItemSafe`.
 */
export function resolveExplorationChoice(
  bundle: GameDataBundle,
  state: ExplorationState,
  party: Character[],
  opt: ExplorationChoiceOption,
  zone: ZoneEventRecord
): ExplorationChoiceResolution {
  if (opt.id === 'engage') {
    return {
      outcome: 'combat',
      tone: 'hazard',
      log: `Weapons hot! Squad moves to engage hostile contacts in ${state.sector.label}.`,
    };
  }

  if (opt.id === 'parley') {
    const check = executeChoiceSkillRoll(
      bundle.rules,
      party,
      opt.skillId ?? SKILL_FAST_TALK,
      opt.difficulty ?? 1
    );
    if (check.result.success) {
      return {
        outcome: 'avoided_combat',
        tone: 'victory',
        bonusXp: 120,
        log: `${check.operativeName} succeeds at ${check.skillName} (${check.result.roll} ≤ ${check.result.scaledTarget}%) — hostiles stand down and yield the corridor! (+120 XP)`,
      };
    }
    return {
      outcome: 'combat',
      tone: 'hazard',
      log: `${check.operativeName} fails ${check.skillName} (${check.result.roll} > ${check.result.scaledTarget}%) — comms hail rejected! Hostiles open fire!`,
    };
  }

  if (opt.id === 'evade') {
    const check = executeChoiceSkillRoll(
      bundle.rules,
      party,
      opt.skillId ?? SKILL_MOVE_SILENTLY,
      opt.difficulty ?? 1
    );
    if (check.result.success) {
      return {
        outcome: 'avoided_combat',
        tone: 'victory',
        bonusXp: 90,
        log: `${check.operativeName} succeeds at ${check.skillName} (${check.result.roll} ≤ ${check.result.scaledTarget}%) — squad slips past hostile sensors undetected! (+90 XP)`,
      };
    }
    return {
      outcome: 'combat',
      tone: 'hazard',
      log: `${check.operativeName} fails ${check.skillName} (${check.result.roll} > ${check.result.scaledTarget}%) — patrol locks onto squad signature! Combat initiated!`,
    };
  }

  if (opt.id === 'bypass_cache') {
    const check = executeChoiceSkillRoll(
      bundle.rules,
      party,
      opt.skillId ?? SKILL_BYPASS_SECURITY,
      opt.difficulty ?? 1
    );
    if (check.result.success) {
      const bonusItem =
        rollDice(1, 2) === 1
          ? createSupplyItem(bundle, 'medkit')
          : createSupplyItem(bundle, 'frag_grenade');
      const itemLabel = bonusItem.displayName ?? bonusItem.name;
      return {
        outcome: 'reward',
        tone: 'victory',
        bonusCredits: 500,
        bonusXp: 125,
        bonusItem,
        log: `${check.operativeName} bypasses the lock (${check.skillName} ${check.result.roll} ≤ ${check.result.scaledTarget}%)! Secured 500 CR, +125 XP, and ${itemLabel}!`,
      };
    }
    return {
      outcome: 'reward',
      tone: 'miss',
      bonusCredits: 125,
      bonusItem: null,
      log: `${check.operativeName} trips the tamper relay (${check.skillName} ${check.result.roll} > ${check.result.scaledTarget}%) — inner vault seals; salvaged 125 CR from outer tray.`,
    };
  }

  if (opt.id === 'force_cache') {
    return {
      outcome: 'reward',
      tone: 'info',
      bonusCredits: 250,
      bonusItem: null,
      log: `Squad forces the supply casing open and recovers 250 CR in standard salvage.`,
    };
  }

  if (opt.id === 'hack_terminal') {
    const check = executeChoiceSkillRoll(
      bundle.rules,
      party,
      opt.skillId ?? SKILL_JURY_RIG,
      opt.difficulty ?? 1
    );
    if (check.result.success) {
      revealAutomapRadius(state, 2);
      return {
        outcome: 'reward',
        tone: 'victory',
        bonusXp: 150,
        bonusCredits: 100,
        bonusItem: null,
        log: `${check.operativeName} interfaces with the console (${check.skillName} ${check.result.roll} ≤ ${check.result.scaledTarget}%) — sector intel downloaded (+150 XP, +100 CR, automap expanded)!`,
      };
    }
    return {
      outcome: 'continue',
      tone: 'miss',
      log: `${check.operativeName} fails ${check.skillName} (${check.result.roll} > ${check.result.scaledTarget}%) — terminal purges buffer and locks out.`,
    };
  }

  if (zone.hasCombat) {
    return {
      outcome: 'combat',
      tone: 'hazard',
      log: `Hostile forces close in at (${state.x}, ${state.y})!`,
    };
  }
  return {
    outcome: 'continue',
    tone: 'info',
    log: `Squad logs sector readings at (${state.x}, ${state.y}) and continues.`,
  };
}

/**
 * Performs a 1990 Gold Box `SEARCH [X]` sweep on the squad's current square,
 * rolling once per square (`search:<eclKey>:<x>,<y>` in `state.triggeredEvents`)
 * using the party's best Notice / Bypass Security / Sensor Operation skill to
 * uncover hidden supply caches (Med-Kits, Frag Grenades, 75–220 CR) or detect
 * concealed / sealed doors nearby.
 *
 * Note: Mutates `state.triggeredEvents` (and `state.explored` on secret door discovery),
 * while returning `credits`, `xp`, and `item` for the caller to award to `party`.
 */
export function performSectorSearch(
  bundle: GameDataBundle,
  state: ExplorationState,
  party: Character[]
): SectorSearchResult {
  const searchKey = `search:${state.sector.eclKey}:${state.x},${state.y}`;
  if (state.triggeredEvents.has(searchKey)) {
    return {
      found: false,
      kind: 'nothing',
      log: `Search (${state.x}, ${state.y}): Square already swept.`,
    };
  }
  state.triggeredEvents.add(searchKey);

  const cell = getCell(state.geo, state.x, state.y);
  const pick = pickBestCandidateSkill(
    bundle.rules,
    party,
    [SKILL_NOTICE, SKILL_BYPASS_SECURITY, SKILL_SENSOR_OPERATION, SKILL_OPEN_LOCK],
    1
  );
  const opName = pick.operative?.name ?? 'Squad';

  // Count dead-end / alcove walls (dead ends have higher hidden cache density like OG Gold Box)
  let blockedSides = 0;
  let sealedDir: Direction | null = null;
  let sideDoorDir: Direction | null = null;

  for (let d = 0; d < 4; d++) {
    const dir = d as Direction;
    const step = canStepInDirection(state.geo, state.x, state.y, dir);
    if (!step.passable) blockedSides += 1;
    if (cell.barriers[dir] >= 2 && sealedDir === null) {
      sealedDir = dir;
    } else if (step.isDoor && dir !== state.facing && sideDoorDir === null) {
      sideDoorDir = dir;
    }
  }

  const seed = hashSeed(searchKey);
  const hasHiddenCache = blockedSides >= 3 ? seed % 5 < 2 : seed % 11 < 2;

  if (hasHiddenCache) {
    const check = evaluateSkillCheck(pick.skillTotal, pick.difficulty);
    if (check.success) {
      const credits = 75 + (rollDice(1, 146) - 1); // 75..220 CR
      const xp = check.tier >= 3 ? 75 : 50;
      const itemRoll = rollDice(1, 10);
      let item: ItemTemplate | null = null;
      if (blockedSides >= 3 || itemRoll <= 7) {
        if (itemRoll <= 4) item = createSupplyItem(bundle, 'medkit');
        else if (itemRoll <= 8) item = createSupplyItem(bundle, 'frag_grenade');
        else item = createSupplyItem(bundle, 'stun_grenade');
      }
      const itemNote = item ? ` + ${item.displayName ?? item.name}` : '';
      return {
        found: true,
        kind: 'cache',
        credits,
        xp,
        item,
        log: `SEARCH: ${opName} uncovers a hidden supply cache at (${state.x}, ${state.y}) (${pick.skillName} ${check.roll} ≤ ${check.scaledTarget}%)! Found ${credits} CR${itemNote} (+${xp} XP)!`,
      };
    }
    return {
      found: false,
      kind: 'nothing',
      log: `SEARCH: ${opName} scans (${state.x}, ${state.y}) (${pick.skillName} ${check.roll} > ${check.scaledTarget}%) — no compartments located.`,
    };
  }

  const detectedDoorDir = sealedDir ?? sideDoorDir;
  if (detectedDoorDir !== null) {
    const check = evaluateSkillCheck(pick.skillTotal, pick.difficulty);
    if (check.success) {
      const nx = state.x + DX[detectedDoorDir];
      const ny = state.y + DY[detectedDoorDir];
      if (nx >= 0 && nx < state.geo.width && ny >= 0 && ny < state.geo.height) {
        state.explored.add(`${nx},${ny}`);
      }
      const doorKind = sealedDir !== null ? 'sealed secret bulkhead' : 'concealed side doorway';
      return {
        found: true,
        kind: 'secret_door',
        xp: 40,
        item: null,
        log: `SEARCH: ${opName} detects a ${doorKind} to the ${DIR_LABELS[detectedDoorDir]} (${pick.skillName} ${check.roll} ≤ ${check.scaledTarget}%)! Automap updated (+40 XP).`,
      };
    }
  }

  return {
    found: false,
    kind: 'nothing',
    log: `SEARCH: ${opName} sweeps (${state.x}, ${state.y}) — corridor clear.`,
  };
}
