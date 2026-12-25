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
  ogOutcome?: 'combat' | 'avoided_combat' | 'reward' | 'hazard' | 'continue';
  ogResponseText?: string;
  ogXp?: number;
  ogCredits?: number;
}

export interface ExplorationChoicePrompt {
  id: string;
  title: string;
  subtitle: string;
  promptText?: string;
  badgeLabel?: string;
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
 * Builds an interactive exploration prompt ONLY when the original Gold Box ECL bytecode
 * (`public/data/ecl_choices.json`) contains a genuine MENU (0x2B), ACTION_MENU (0x31),
 * YES_NO (0x2C), or SKILL_CHECK (0x22/0x23) opcode for `(eclKey, eventId)`.
 *
 * Returns `null` for all normal ambushes, signs, and room events so zero synthetic popups appear.
 */
export function buildZoneChoicePrompt(
  bundle: GameDataBundle,
  state: ExplorationState,
  party: Character[],
  eventId: number,
  zone: ZoneEventRecord
): ExplorationChoicePrompt | null {
  void zone;
  if (eventId <= 0) return null;

  const ogChoice = bundle.eclChoices?.sectors?.[state.sector.eclKey]?.[String(eventId)];
  if (!ogChoice || ogChoice.options.length === 0) {
    return null;
  }

  // If this zone is gated by a passive OG SKILL_CHECK_QUIET (e.g., Notice 83 spotting an airshaft),
  // check live party skill odds first; if it fails, the secret prompt does not appear!
  let skillPrefixText = '';
  if (ogChoice.skillCheck && ogChoice.kind !== 'skill_check' && ogChoice.kind !== 'skill_check_quiet') {
    const sc = ogChoice.skillCheck;
    const trained = getBestPartySkillOperative(bundle.rules, party, sc.skillId, sc.difficulty);
    if (sc.kind === 'skill_check_quiet') {
      if (!trained) return null;
      const roll = evaluateSkillCheck(trained.skillTotal, sc.difficulty);
      if (!roll.success) return null;
      skillPrefixText = `${trained.operative.name} succeeds at ${sc.skillName}! `;
    }
  }

  const badgeLabel =
    ogChoice.kind === 'yes_no'
      ? 'DECISION'
      : ogChoice.kind === 'skill_check' || ogChoice.kind === 'skill_check_quiet'
        ? 'SKILL CHECK'
        : 'ACTION';

  const options: ExplorationChoiceOption[] = ogChoice.options.map((o, idx) => {
    const hasSkill = typeof o.skillId === 'number' && o.skillId > 0;
    let bestOperativeName: string | undefined;
    let bestChancePct: number | undefined;
    let skillName = o.skillName;
    let difficulty = o.difficulty;
    if (hasSkill && o.skillId) {
      const pick = pickBestCandidateSkill(bundle.rules, party, [o.skillId], o.difficulty ?? 2);
      bestOperativeName = pick.operative?.name;
      bestChancePct = pick.chancePct;
      skillName = pick.skillName;
      difficulty = pick.difficulty;
    }

    const tone: ExplorationChoiceOption['tone'] = hasSkill
      ? 'skill'
      : o.outcome === 'combat'
        ? 'combat'
        : idx === 0
          ? 'primary'
          : 'neutral';

    const desc = hasSkill
      ? `Test ${skillName ?? 'Skill'} (OG difficulty ${difficulty ?? 2}).`
      : o.outcome === 'combat'
        ? 'Engage in combat.'
        : o.outcome === 'avoided_combat'
          ? 'Pull back or disengage.'
          : o.outcome === 'reward'
            ? 'Inspect and proceed.'
            : o.outcome === 'hazard'
              ? 'Take direct action (risk of fire).'
              : 'Proceed with this option.';

    return {
      id: `og_${eventId}_${idx}`,
      label: o.label,
      description: desc,
      skillId: o.skillId,
      skillName,
      difficulty,
      bestOperativeName,
      bestChancePct,
      tone,
      ogOutcome: o.outcome,
      ogResponseText: o.responseText,
      ogXp: o.xp,
      ogCredits: o.credits,
    };
  });

  return {
    id: `og_choice:${state.sector.eclKey}:${eventId}`,
    title: state.sector.label,
    subtitle: `(${state.x}, ${state.y})`,
    promptText: `${skillPrefixText}${ogChoice.prompt || ''}`.trim() || undefined,
    badgeLabel,
    options,
  };
}

/**
 * Resolves a player's selected authentic OG ECL choice option using live party skill checks
 * and original ECL branch outcomes.
 */
export function resolveExplorationChoice(
  bundle: GameDataBundle,
  state: ExplorationState,
  party: Character[],
  opt: ExplorationChoiceOption,
  zone: ZoneEventRecord
): ExplorationChoiceResolution {
  // Authentic OG SKILL_CHECK option
  if (typeof opt.skillId === 'number' && opt.skillId > 0) {
    const check = executeChoiceSkillRoll(
      bundle.rules,
      party,
      opt.skillId,
      opt.difficulty ?? 2
    );
    if (check.result.success) {
      const resp = opt.ogResponseText ? ` ${opt.ogResponseText}` : '';
      return {
        outcome: opt.ogOutcome === 'combat' ? 'combat' : opt.ogOutcome === 'avoided_combat' ? 'avoided_combat' : 'reward',
        tone: 'victory',
        bonusXp: opt.ogXp || 100,
        bonusCredits: opt.ogCredits || 0,
        log: `${check.operativeName} succeeds at ${check.skillName} (${check.result.roll} ≤ ${check.result.scaledTarget}%).${resp}`,
      };
    }
    return {
      outcome: zone.hasCombat ? 'combat' : 'continue',
      tone: 'miss',
      log: `${check.operativeName} fails ${check.skillName} (${check.result.roll} > ${check.result.scaledTarget}%).`,
    };
  }

  // Authentic OG MENU / ACTION_MENU / YES_NO branch outcome
  const response = opt.ogResponseText?.trim();
  if (opt.ogOutcome === 'combat') {
    return {
      outcome: 'combat',
      tone: 'hazard',
      log: response || `${opt.label}: Hostiles engage!`,
    };
  }
  if (opt.ogOutcome === 'avoided_combat') {
    return {
      outcome: 'avoided_combat',
      tone: 'info',
      log: response || `${opt.label}: Squad holds back.`,
    };
  }
  if (opt.ogOutcome === 'reward') {
    return {
      outcome: 'reward',
      tone: 'victory',
      bonusXp: opt.ogXp || 0,
      bonusCredits: opt.ogCredits || 0,
      log: response || `${opt.label}: Action succeeded.`,
    };
  }
  if (opt.ogOutcome === 'hazard') {
    return {
      outcome: zone.hasCombat ? 'combat' : 'continue',
      tone: 'hazard',
      log: response || `${opt.label}: Squad pushes forward under fire!`,
    };
  }

  return {
    outcome: 'continue',
    tone: 'info',
    log: response || `${opt.label}: Squad proceeds at (${state.x}, ${state.y}).`,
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
