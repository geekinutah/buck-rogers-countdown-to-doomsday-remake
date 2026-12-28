import type {
  Character,
  Direction,
  GeoMap,
  ItemTemplate,
  ItemTypeDef,
  ItemsData,
  MonsterRecord,
  RulesData,
} from './types';
import { abilityLookup, clamp, evaluateSkillCheck, getSkillTotal, rollDice, rollSavingThrow } from './rulesEngine';

export const ARENA_W = 16; // Compact default tactical arena when no GEO/wilderness context is supplied
export const ARENA_H = 12;
export const GEO_WIN_W = 7; // 7 x 5 GeoMap squares * 4x4 tiles = 28 x 20 multi-room battlefield
export const GEO_WIN_H = 5;
export const GEO_TILE_SCALE = 4;
export const GEO_ARENA_W = GEO_WIN_W * GEO_TILE_SCALE; // 28
export const GEO_ARENA_H = GEO_WIN_H * GEO_TILE_SCALE; // 20
export const WILD_ARENA_W = 30;
export const WILD_ARENA_H = 20;
export const MAX_ARENA_W = 50;
export const MAX_ARENA_H = 25;

export type CombatTheme = 'indoor' | 'chicagorg_night' | 'mars_canyon' | 'venus_jungle';
export type TerrainKind = 'open' | 'door' | 'cover' | 'wall' | 'chaff' | 'gas' | 'mist';
export type AttackVisualKind =
  | 'unarmed'
  | 'melee'
  | 'laser'
  | 'bolt'
  | 'rocket'
  | 'plasma'
  | 'heat'
  | 'sonic'
  | 'microwave';
export type GrenadeKind = 'frag' | 'chaff' | 'mist' | 'stun' | 'gas' | 'dazzle';
export type DifficultyLevel = 0 | 1 | 2 | 3 | 4; // 0=Novice, 1=Cadet, 2=Trooper, 3=Veteran, 4=Ace
export const DIFFICULTY_LABELS: readonly string[] = ['Novice', 'Cadet', 'Trooper', 'Veteran', 'Ace'];
const DIFFICULTY_HIT_MODS: readonly number[] = [2, 1, 0, -1, -2];

export interface CombatEncounterContext {
  geo?: GeoMap;
  partyX?: number;
  partyY?: number;
  partyFacing?: Direction;
  skyTheme?: CombatTheme;
  approachMask?: number;
  startDistance?: number;
  isWilderness?: boolean;
  soloChampionUid?: string;
  difficulty?: DifficultyLevel;
  surpriseMask?: number; // OG v1(0x7ECB): bit 0 = party surprised, bit 1 = hostiles surprised
  enemyHitMod?: number; // OG v1(0x7F70) signed attack modifier for side 1
  partyHitMod?: number; // OG v1(0x7F71) signed attack modifier for side 0
  partyMoveMod?: number; // OG v1(0x7F72) signed move modifier for side 0
}

export interface Combatant {
  character: Character;
  x: number;
  y: number;
  facing: number; // 0..7 clockwise from N
  initiative: number;
  tiebreak: number;
  mpRemaining: number;
  attacksRemaining: number;
  hasActed: boolean;
  hasMoved: boolean;
  isGuarding: boolean;
  targetUid?: string; // OG cb_target: persistent locked AI target until downed or invalid
  isMonster?: boolean; // OG cb[0x0F] === 1 (loaded monster past partyCount; false for party members even when side===1)
  playerControlled?: boolean; // OG b(0xD7) === 0: true for party operatives & Leadership-led allies
  ledByName?: string; // Name of party operative who led this allied NPC via Leadership (skill 73)
  jetpackBoostedRound?: number;
  iconDim?: number;
  footprint?: Array<[number, number]>;
  hasFled?: boolean;
  moraleCheckedRound?: number;
  targetedCountThisRound?: number;
  unarmedAttacks?: Array<{ rof2: number; rolls: number; dice: number; bonus: number }>;
  callsign?: string;
}

export interface GuardReactionResult {
  guardUid: string;
  targetUid: string;
  guardX: number;
  guardY: number;
  hit: boolean;
  damage: number;
  soundCmd: number;
  attackKind: AttackVisualKind;
}

export interface AttackResult {
  hit: boolean;
  damage: number;
  soundCmd: number;
  attackKind: AttackVisualKind;
  weaponName: string;
}

export interface StepOrBumpResult {
  action: 'attack' | 'move' | 'blocked';
  movedFrom?: { x: number; y: number };
  movedTo?: { x: number; y: number };
  targetUid?: string;
  targetX?: number;
  targetY?: number;
  attackResult?: AttackResult;
  guardReactions: GuardReactionResult[];
}

export interface LingeringCloud {
  kind: 'chaff' | 'gas' | 'mist';
  x: number;
  y: number;
  radius: number;
  roundsLeft: number;
}

export interface CombatLogEntry {
  text: string;
  tone: 'info' | 'hit' | 'miss' | 'hazard' | 'victory';
}

export interface CombatState {
  width: number;
  height: number;
  isZeroG: boolean;
  difficulty: DifficultyLevel;
  enemyHitMod?: number;
  partyHitMod?: number;
  partyMoveMod?: number;
  theme?: CombatTheme;
  doorCells?: Set<string>;
  round: number;
  terrain: TerrainKind[][];
  clouds: LingeringCloud[];
  combatants: Combatant[];
  turnIndex: number;
  tacticsSides: [boolean, boolean]; // T3-09: both cleared on CombatDoneCleanup
  enemyInitialHp: number;
  companionsPlayerControlled: boolean;
  leadershipResults: Array<{ leaderName: string; allyName: string }>;
  unledAllies: string[];
  stalemateReached?: boolean;
  lastGuardReactions?: GuardReactionResult[];
  log: CombatLogEntry[];
  outcome: 'ongoing' | 'victory' | 'defeat' | 'fled';
  xpEarned: number;
  creditsEarned: number;
  lootItems: ItemTemplate[];
}

// Effect constants matching original Gold Box C_Effect & MON0SPC
export const EFFECT_HELPLESS = 1;
export const EFFECT_SCARED = 2;
export const EFFECT_ALLY_COVER = 3;
export const EFFECT_BLIND = 13;
export const EFFECT_STUNNED = 14;
export const EFFECT_IMMUNE_INTIMIDATE = 0x10;
export const EFFECT_IMMUNE_MICROWAVE = 0x12;
export const EFFECT_IMMUNE_GAS = 0x13;
export const EFFECT_IMMUNE_ROCKET = 0x14;
export const EFFECT_IMMUNE_DAZZLE = 0x15;
export const EFFECT_IMMUNE_STUN = 0x16;
export const EFFECT_IMMUNE_HEAT_PLASMA = 0x17;
export const EFFECT_IMMUNE_LASER = 0x18;
export const EFFECT_BOLT_DODGE = 0x19;
export const EFFECT_RESIST_RANGED = 0x1a;
export const EFFECT_RESIST_MELEE = 0x1b;
export const EFFECT_PROC_DIZZY = 0x1c;
export const EFFECT_DIZZY = 29; // 0x1D
export const EFFECT_PROC_POISON = 0x1e;
export const EFFECT_SPIT_ACID = 32; // 0x20

export function hasEffect(c: Character, effectId: number): boolean {
  return c.effects.some((e) => e.effectId === effectId);
}

function addOrExtendEffect(
  ch: Character,
  effectId: number,
  duration: number,
  strength = 0,
  callsOnRemove = false
): void {
  const existing = ch.effects.find((e) => e.effectId === effectId);
  if (existing) {
    if (existing.duration !== 0 && duration > existing.duration) {
      existing.duration = duration;
    }
    return;
  }
  ch.effects.push({ effectId, duration, strength, callsOnRemove });
}

export function getFootprintForIconDim(iconDim?: number): Array<[number, number]> {
  if (iconDim === 2) {
    return [
      [0, 0],
      [1, 0],
    ];
  }
  if (iconDim !== undefined && iconDim >= 3) {
    return [
      [0, 0],
      [1, 0],
      [0, 1],
      [1, 1],
    ];
  }
  return [[0, 0]];
}

export function getCombatantFootprintCells(
  c: Pick<Combatant, 'x' | 'y' | 'footprint' | 'iconDim'>
): Array<{ x: number; y: number }> {
  const fp = c.footprint && c.footprint.length > 0 ? c.footprint : getFootprintForIconDim(c.iconDim);
  return fp.map(([dx, dy]) => ({ x: c.x + dx, y: c.y + dy }));
}

export function getCombatantAt(
  state: CombatState,
  gx: number,
  gy: number,
  includeInactive = false
): Combatant | undefined {
  for (const c of state.combatants) {
    if (!includeInactive && (c.hasFled || !isUnitActive(c.character))) continue;
    const cells = getCombatantFootprintCells(c);
    if (cells.some((cell) => cell.x === gx && cell.y === gy)) {
      return c;
    }
  }
  return undefined;
}

export function hasBreathingMask(c: Character, items?: ItemsData): boolean {
  return c.inventory.some((i) => {
    if (!i.readied) return false;
    if (i.itemType === 28) return true;
    if (items?.itemTypes[i.itemType]?.slot === 4) return true;
    const label = i.displayName ?? i.name ?? '';
    return /breathing\s*mask/i.test(label);
  });
}

export function hasFlashGoggles(c: Character, items?: ItemsData): boolean {
  return c.inventory.some((i) => {
    if (!i.readied) return false;
    if (i.itemType === 27) return true;
    if (items?.itemTypes[i.itemType]?.slot === 3) return true;
    const label = i.displayName ?? i.name ?? '';
    return /goggles/i.test(label);
  });
}

export function hasPersonalEcm(c: Character, items?: ItemsData): boolean {
  return c.inventory.some((i) => {
    if (!i.readied) return false;
    if (i.itemType === 26) return true;
    if (items?.itemTypes[i.itemType]?.slot === 7) return true;
    const label = i.displayName ?? i.name ?? '';
    return /\becm\b|personal\s*ecm/i.test(label);
  });
}

export function hasFieldArmor(items: ItemsData, ch: Character): boolean {
  void items;
  return ch.inventory.some((i) => {
    if (!i.readied) return false;
    if (i.itemType === 24) return true;
    const label = i.displayName ?? i.name ?? '';
    return /battle\s*armor\s*w\/?\s*fields/i.test(label);
  });
}

function isJetpackItem(i: ItemTemplate, items?: ItemsData): boolean {
  if (i.itemType === 30) return true;
  if (items?.itemTypes[i.itemType]?.slot === 2) return true;
  const label = i.displayName ?? i.name ?? '';
  return /jetpack/i.test(label);
}

function hasReadiedJetpack(c: Character, items?: ItemsData): boolean {
  return c.inventory.some((i) => i.readied && isJetpackItem(i, items));
}

function hasJetpack(c: Character, items?: ItemsData): boolean {
  return c.inventory.some((i) => isJetpackItem(i, items));
}

function matchesGrenadeKind(item: ItemTemplate, kind: GrenadeKind, items?: ItemsData): boolean {
  if (kind === 'frag' && (item.itemType === 32 || item.itemType === 33)) return true;
  if (kind === 'gas' && item.itemType === 34) return true;
  if (kind === 'stun' && item.itemType === 35) return true;
  if (kind === 'dazzle' && item.itemType === 36) return true;
  if (kind === 'chaff' && item.itemType === 37) return true;
  if (kind === 'mist' && item.itemType === 38) return true;

  const def = items?.itemTypes[item.itemType];
  const label = (item.displayName ?? item.name ?? '').toLowerCase();
  const isGrenadeItem = def?.weaponClassOrArmor === 8 || label.includes('grenade');
  if (!isGrenadeItem) return false;

  if (kind === 'frag') return /\b(frag|explosive)\b/.test(label);
  if (kind === 'gas') return /\bgas\b/.test(label);
  if (kind === 'stun') return /\bstun\b/.test(label);
  if (kind === 'dazzle') return /\bdazzle\b/.test(label);
  if (kind === 'chaff') return /\bchaff\b/.test(label);
  if (kind === 'mist') return /\b(mist|aerosol)\b/.test(label);
  return false;
}

export function getGrenadeInventoryCount(items: ItemsData, ch: Character, kind: GrenadeKind): number {
  let total = 0;
  for (const item of ch.inventory) {
    if (matchesGrenadeKind(item, kind, items)) {
      total += Math.max(0, item.quantity);
    }
  }
  return total;
}

function getGrenadeThrowRange(ch: Character, items?: ItemsData): number {
  const hasLauncher = ch.inventory.some(
    (i) => i.readied && (i.itemType === 16 || items?.itemTypes[i.itemType]?.slot === 6)
  );
  if (hasLauncher) return 12;
  const str = ch.abilities[0] ?? 10;
  return Math.min(12, Math.max(4, Math.floor(str / 2) + 2));
}

export function getReadiedWeapon(c: Character, items: ItemsData): ItemTemplate | null {
  const nonGrenade = c.inventory.find((i) => {
    const def = items.itemTypes[i.itemType];
    return i.readied && def && def.slot === 0 && def.weaponClassOrArmor !== 8;
  });
  if (nonGrenade) return nonGrenade;
  return (
    c.inventory.find((i) => {
      const def = items.itemTypes[i.itemType];
      return i.readied && def && def.slot === 0;
    }) ?? null
  );
}

// OG Buck Rogers combat READY rule: switching / readying a weapon mid-combat
// consumes the character's remaining attack action for the current round.
export function switchCombatWeapon(
  items: ItemsData,
  state: CombatState,
  actor: Combatant,
  targetInvIndex: number | null
): { switched: boolean; soundCmd: number; log: string } {
  const ch = actor.character;
  if (!isUnitActive(ch)) {
    const log = `${ch.name} cannot switch weapons right now.`;
    state.log.push({ text: log, tone: 'info' });
    return { switched: false, soundCmd: 9, log };
  }
  if (actor.attacksRemaining <= 0) {
    const log = `${ch.name} has no action remaining this round to ready another weapon.`;
    state.log.push({ text: log, tone: 'info' });
    return { switched: false, soundCmd: 9, log };
  }

  let chosen: ItemTemplate | null = null;
  if (targetInvIndex !== null) {
    const cand = ch.inventory[targetInvIndex];
    const def = cand ? items.itemTypes[cand.itemType] : null;
    if (!cand || !def || def.slot !== 0 || def.weaponClassOrArmor === 8) {
      const log = `${ch.name}: Invalid weapon selection.`;
      state.log.push({ text: log, tone: 'info' });
      return { switched: false, soundCmd: 9, log };
    }
    chosen = cand;
  }

  const current = getReadiedWeapon(ch, items);
  if ((chosen === null && current === null) || (chosen !== null && current === chosen)) {
    const label = chosen ? chosen.name : 'Unarmed';
    const log = `${ch.name} already has ${label} readied.`;
    return { switched: false, soundCmd: 9, log };
  }

  // Clear readied flag on EVERY slot-0 item so no stale weapon or grenade shadows the selection
  for (const it of ch.inventory) {
    const def = items.itemTypes[it.itemType];
    if (def && def.slot === 0) {
      it.readied = false;
    }
  }
  if (chosen) {
    chosen.readied = true;
  }

  // OG combat READY cost: readying a new weapon uses this turn's attack action
  actor.attacksRemaining = 0;
  actor.hasActed = true;

  const log = chosen
    ? `${ch.name} readies ${chosen.name} (combat action used).`
    : `${ch.name} stows weapon for Unarmed combat (combat action used).`;
  state.log.push({ text: log, tone: 'info' });
  return { switched: true, soundCmd: 10, log };
}

export function getReadiedArmor(c: Character, items: ItemsData): ItemTemplate | null {
  return (
    c.inventory.find((i) => {
      const def = items.itemTypes[i.itemType];
      return i.readied && def && def.slot === 1;
    }) ?? null
  );
}

export function getWeaponRange(c: Character, items: ItemsData): number {
  const wpn = getReadiedWeapon(c, items);
  if (!wpn) return 1;
  const def = items.itemTypes[wpn.itemType];
  if (!def) return 1;
  // T1-03 safe launcher check: grenade + readied grenade launcher => range 12
  if (def.weaponClassOrArmor === 8) {
    const hasLauncher = c.inventory.some((i) => i.readied && items.itemTypes[i.itemType]?.slot === 6);
    if (hasLauncher) return 12;
  }
  return def.range || 1;
}

// T3-03 FIX + sheet.cpp:94-102 encumbrance parity:
// Exclude readied armor from carried weight, scale stackable item weights by quantity,
// and halve movement cleanly AFTER recalculating base movement when DIZZY.
export function recalcMovement(rules: RulesData, c: Character, items?: ItemsData): number {
  let move = c.baseMove || 12;
  const allowance = abilityLookup(rules.abilityTables.weightAllowance, c.abilities[0]);
  let weight = 0;
  for (const it of c.inventory) {
    const def = items?.itemTypes[it.itemType];
    const isArmor = def ? def.slot === 1 : it.itemType >= 20 && it.itemType <= 24;
    if (isArmor && it.readied) continue;
    const mult = !it.ammoClip ? Math.max(1, it.quantity) : 1;
    weight += it.weight * mult;
  }
  if (weight > Math.floor(allowance / 2)) {
    move = Math.max(2, Math.floor(move / 2));
  }
  if (c.status === 'Sprinting') move *= 2;
  if (c.status === 'FailedZeroG') move = Math.max(2, Math.floor(move / 4));
  if (hasEffect(c, EFFECT_DIZZY)) {
    move = Math.max(2, Math.floor(move / 2));
  }
  return move;
}

export function computeDerivedAC(rules: RulesData, items: ItemsData, c: Character, isRear: boolean): number {
  const armor = getReadiedArmor(c, items);
  const armorDef = armor ? items.itemTypes[armor.itemType] : null;
  const armorBonus = (armorDef?.armorBonus ?? 0) + (armor?.plus ?? 0);
  const dodgeBonus = c.status === 'Dodging' ? (c.level < 4 ? 2 : Math.floor(c.level / 2)) : 0;
  const dexBonus = abilityLookup(rules.abilityTables.dexArmorAdj, c.abilities[1]);
  const base = (c.baseAC || 50) + armorBonus + dodgeBonus;
  const front = base + dexBonus;
  const blindAcPen = hasEffect(c, EFFECT_BLIND) ? -4 : 0;
  return (isRear ? base - 2 : front) + blindAcPen;
}

export function computeAttackBonus(
  rules: RulesData,
  items: ItemsData,
  c: Character,
  tacticsWon: boolean
): number {
  const career = rules.careers.find((cr) => cr.id === c.careerId);
  const baseCombat = career
    ? career.baseCombatByLevel[clamp(c.level, 0, career.baseCombatByLevel.length - 1)]
    : 40;
  const wpn = getReadiedWeapon(c, items);
  const wpnDef = wpn ? items.itemTypes[wpn.itemType] : null;
  const isMelee = !wpnDef || wpnDef.weaponClassOrArmor === 0;
  const statAdj = isMelee
    ? abilityLookup(rules.abilityTables.strToHitAdj, c.abilities[0])
    : abilityLookup(rules.abilityTables.dexMissileAdj, c.abilities[1]);
  const specCount = wpn ? c.weaponSpecializations.filter((t) => t === wpn.itemType).length : 0;
  const wpnPlus = wpn?.plus ?? 0;
  const zeroGPen = c.status === 'FailedZeroG' ? -2 : 0;
  return baseCombat + statAdj + specCount + wpnPlus + (tacticsWon ? 1 : 0) + zeroGPen;
}

// Exact OG combat_attack.cpp:969-977: rear attack requires ALL THREE conditions:
// (1) >= 2 attackers this round (targetedCountThisRound >= 1), (2) small defender (size <= 1), AND (3) attacker behind defender facing (diff <= 1)
export function isRearAttack(attacker: Combatant, defender: Combatant): boolean {
  if ((defender.targetedCountThisRound ?? 0) < 1) {
    return false;
  }
  const dCells = getCombatantFootprintCells(defender);
  if (dCells.length > 1) {
    return false;
  }
  const aCells = getCombatantFootprintCells(attacker);
  const ax = aCells.reduce((s, p) => s + p.x, 0) / aCells.length;
  const ay = aCells.reduce((s, p) => s + p.y, 0) / aCells.length;
  const dxCenter = dCells.reduce((s, p) => s + p.x, 0) / dCells.length;
  const dyCenter = dCells.reduce((s, p) => s + p.y, 0) / dCells.length;
  const dx = dxCenter - ax;
  const dy = dyCenter - ay;
  const angle = Math.atan2(dy, dx);
  const dir = (Math.round((angle * 4) / Math.PI) + 2 + 8) % 8; // 0=N, 2=E, 4=S, 6=W
  const diff = Math.min((defender.facing - dir + 8) % 8, (dir - defender.facing + 8) % 8);
  return diff <= 1;
}

// Bresenham LOS + cover check
export function traceLineOfSight(
  state: CombatState,
  x0: number,
  y0: number,
  x1: number,
  y1: number
): { blocked: boolean; hasCover: boolean; hitChaff: boolean; hitMist: boolean } {
  let cx = x0;
  let cy = y0;
  const dx = Math.abs(x1 - x0);
  const dy = Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx - dy;
  let step = 0;
  let hasCover = false;
  let hitChaff = false;
  let hitMist = false;

  while (cx !== x1 || cy !== y1) {
    const e2 = 2 * err;
    if (e2 > -dy) {
      err -= dy;
      cx += sx;
    }
    if (e2 < dx) {
      err += dx;
      cy += sy;
    }
    step++;
    if (cx < 0 || cy < 0 || cx >= state.width || cy >= state.height) {
      return { blocked: true, hasCover, hitChaff, hitMist };
    }
    if (cx === x1 && cy === y1) break;
    const cell = state.terrain[cy][cx];
    if (cell === 'wall') return { blocked: true, hasCover, hitChaff, hitMist };
    if (cell === 'cover' && step > 1) hasCover = true;
    for (const cloud of state.clouds) {
      if (Math.abs(cx - cloud.x) <= cloud.radius && Math.abs(cy - cloud.y) <= cloud.radius) {
        if (cloud.kind === 'chaff') hitChaff = true;
        if (cloud.kind === 'mist') hitMist = true;
      }
    }
  }
  return { blocked: false, hasCover, hitChaff, hitMist };
}

// T3-04 FIX: Accumulate overkill damage onto negativeHp cleanly
export function applyDamage(target: Character, amount: number): string {
  if (amount <= 0) return 'no damage';
  if (target.hpCurrent > 0) {
    if (amount < target.hpCurrent) {
      target.hpCurrent -= amount;
      return `${amount} dmg`;
    }
    const over = amount - target.hpCurrent;
    target.hpCurrent = 0;
    target.negativeHp += over;
  } else {
    target.negativeHp += amount;
  }
  if (target.negativeHp >= 30) {
    target.status = 'Dead';
    return `${amount} dmg (DEAD!)`;
  }
  if (target.negativeHp >= 10) {
    target.status = 'Comatose';
    return `${amount} dmg (COMATOSE)`;
  }
  if (target.negativeHp > 0) {
    target.status = 'Dying';
    return `${amount} dmg (DYING)`;
  }
  target.status = 'Unconscious';
  return `${amount} dmg (UNCONSCIOUS)`;
}

const DIR4_DX = [0, 1, 0, -1] as const; // N, E, S, W
const DIR4_DY = [-1, 0, 1, 0] as const;

// Deterministic PRNG (Mulberry32) matching Gold Box SeedRandomTemp behavior for battlefield scatter
function createSeededRng(seed: number): () => number {
  let a = (seed >>> 0) || 0x9e3779b9;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function geoCellEdgeKind(geo: GeoMap, gx: number, gy: number, dir: number): 0 | 1 | 3 {
  if (gx < 0 || gx >= geo.width || gy < 0 || gy >= geo.height) return 1;
  const cell = geo.grid[gy]?.[gx];
  if (!cell) return 1;
  const w = cell.walls[dir] ?? 0;
  if (w === 0) return 0;
  return cell.barriers[dir] === 1 ? 3 : 1;
}

// Matches combat.cpp field_edge: checks both sides of a GEO boundary (0=open, 1=solid wall, 3=door)
function geoEdgeKind(geo: GeoMap, gx: number, gy: number, dir: number): 0 | 1 | 3 {
  if (gx < 0 || gx >= geo.width || gy < 0 || gy >= geo.height) return 1;
  const nx = gx + DIR4_DX[dir];
  const ny = gy + DIR4_DY[dir];
  if (nx < 0 || nx >= geo.width || ny < 0 || ny >= geo.height) return 1;
  const a = geoCellEdgeKind(geo, gx, gy, dir);
  const b = geoCellEdgeKind(geo, nx, ny, (dir + 2) % 4);
  if (a === 3 || b === 3) return 3;
  if (a === 1 || b === 1) return 1;
  return 0;
}

function isWalkableTerrain(kind: TerrainKind): boolean {
  return kind !== 'wall' && kind !== 'cover';
}

// Verifies placing an obstacle at (cx, cy) preserves 4-connected reachability among its local neighbors
function wouldDisconnectLocal(terrain: TerrainKind[][], width: number, height: number, cx: number, cy: number): boolean {
  const passableNeighbors: Array<[number, number]> = [];
  for (let d = 0; d < 4; d++) {
    const nx = cx + DIR4_DX[d];
    const ny = cy + DIR4_DY[d];
    if (nx >= 0 && nx < width && ny >= 0 && ny < height && isWalkableTerrain(terrain[ny][nx])) {
      passableNeighbors.push([nx, ny]);
    }
  }
  if (passableNeighbors.length <= 1) return false;

  // BFS inside the 3x3 ring around (cx, cy) excluding (cx, cy) itself
  const visited = new Set<string>();
  const queue: Array<[number, number]> = [passableNeighbors[0]];
  visited.add(`${passableNeighbors[0][0]},${passableNeighbors[0][1]}`);

  while (queue.length > 0) {
    const [x, y] = queue.shift()!;
    for (let d = 0; d < 4; d++) {
      const nx = x + DIR4_DX[d];
      const ny = y + DIR4_DY[d];
      if (nx === cx && ny === cy) continue;
      if (Math.abs(nx - cx) > 1 || Math.abs(ny - cy) > 1) continue;
      if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
      if (!isWalkableTerrain(terrain[ny][nx])) continue;
      const key = `${nx},${ny}`;
      if (!visited.has(key)) {
        visited.add(key);
        queue.push([nx, ny]);
      }
    }
  }

  return passableNeighbors.some(([nx, ny]) => !visited.has(`${nx},${ny}`));
}

function generateGeoBattlefield(
  geo: GeoMap,
  partyX: number,
  partyY: number
): { width: number; height: number; terrain: TerrainKind[][]; doorCells: Set<string> } {
  const width = GEO_ARENA_W;
  const height = GEO_ARENA_H;
  const terrain: TerrainKind[][] = Array.from({ length: height }, () =>
    Array.from({ length: width }, () => 'open' as TerrainKind)
  );
  const halfW = Math.floor(GEO_WIN_W / 2); // 3
  const halfH = Math.floor(GEO_WIN_H / 2); // 2

  for (let by = 0; by < GEO_WIN_H; by++) {
    for (let bx = 0; bx < GEO_WIN_W; bx++) {
      const gx = partyX + (bx - halfW);
      const gy = partyY + (by - halfH);
      const x0 = bx * GEO_TILE_SCALE;
      const y0 = by * GEO_TILE_SCALE;
      const isCenterBlock = bx === halfW && by === halfH;

      // Off-map squares become solid bulkheads/rock
      if (gx < 0 || gx >= geo.width || gy < 0 || gy >= geo.height) {
        for (let ty = y0; ty < y0 + GEO_TILE_SCALE; ty++) {
          for (let tx = x0; tx < x0 + GEO_TILE_SCALE; tx++) {
            terrain[ty][tx] = 'wall';
          }
        }
        continue;
      }

      const nEdge = geoEdgeKind(geo, gx, gy, 0);
      const eEdge = geoEdgeKind(geo, gx, gy, 1);
      const sEdge = geoEdgeKind(geo, gx, gy, 2);
      const wEdge = geoEdgeKind(geo, gx, gy, 3);

      // Completely sealed solid non-party cells fill solid
      if (!isCenterBlock && nEdge === 1 && eEdge === 1 && sEdge === 1 && wEdge === 1) {
        for (let ty = y0; ty < y0 + GEO_TILE_SCALE; ty++) {
          for (let tx = x0; tx < x0 + GEO_TILE_SCALE; tx++) {
            terrain[ty][tx] = 'wall';
          }
        }
        continue;
      }

      // Paint N edge
      if (nEdge === 1) {
        for (let tx = x0; tx < x0 + GEO_TILE_SCALE; tx++) terrain[y0][tx] = 'wall';
      } else if (nEdge === 3) {
        terrain[y0][x0] = 'wall';
        terrain[y0][x0 + 1] = 'door';
        terrain[y0][x0 + 2] = 'door';
        terrain[y0][x0 + 3] = 'wall';
      }

      // Paint S edge
      if (sEdge === 1) {
        for (let tx = x0; tx < x0 + GEO_TILE_SCALE; tx++) terrain[y0 + 3][tx] = 'wall';
      } else if (sEdge === 3) {
        terrain[y0 + 3][x0] = 'wall';
        terrain[y0 + 3][x0 + 1] = 'door';
        terrain[y0 + 3][x0 + 2] = 'door';
        terrain[y0 + 3][x0 + 3] = 'wall';
      }

      // Paint W edge
      if (wEdge === 1) {
        for (let ty = y0; ty < y0 + GEO_TILE_SCALE; ty++) terrain[ty][x0] = 'wall';
      } else if (wEdge === 3) {
        terrain[y0][x0] = 'wall';
        terrain[y0 + 1][x0] = 'door';
        terrain[y0 + 2][x0] = 'door';
        terrain[y0 + 3][x0] = 'wall';
      }

      // Paint E edge
      if (eEdge === 1) {
        for (let ty = y0; ty < y0 + GEO_TILE_SCALE; ty++) terrain[ty][x0 + 3] = 'wall';
      } else if (eEdge === 3) {
        terrain[y0][x0 + 3] = 'wall';
        terrain[y0 + 1][x0 + 3] = 'door';
        terrain[y0 + 2][x0 + 3] = 'door';
        terrain[y0 + 3][x0 + 3] = 'wall';
      }
    }
  }

  // Seal outer arena border cleanly
  for (let x = 0; x < width; x++) {
    terrain[0][x] = 'wall';
    terrain[height - 1][x] = 'wall';
  }
  for (let y = 0; y < height; y++) {
    terrain[y][0] = 'wall';
    terrain[y][width - 1] = 'wall';
  }

  // Collect all doorway cells
  const doorCells = new Set<string>();
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      if (terrain[y][x] === 'door') doorCells.add(`${x},${y}`);
    }
  }

  const isNearDoor = (cx: number, cy: number): boolean => {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (doorCells.has(`${cx + dx},${cy + dy}`)) return true;
      }
    }
    return false;
  };

  // Scatter tactical crates/consoles along solid interior walls (matching ScatterTiles in combat.cpp)
  const rng = createSeededRng((geo.geoId + 1) * 73856093 ^ (partyX * 19349663) ^ (partyY * 83492791));
  for (let by = 0; by < GEO_WIN_H; by++) {
    for (let bx = 0; bx < GEO_WIN_W; bx++) {
      // Keep the squad's center deployment square clean
      if (bx === halfW && by === halfH) continue;
      const x0 = bx * GEO_TILE_SCALE;
      const y0 = by * GEO_TILE_SCALE;
      let placedInBlock = 0;

      for (let ty = y0; ty < y0 + GEO_TILE_SCALE && placedInBlock < 1; ty++) {
        for (let tx = x0; tx < x0 + GEO_TILE_SCALE && placedInBlock < 1; tx++) {
          if (tx <= 1 || tx >= width - 2 || ty <= 1 || ty >= height - 2) continue;
          if (terrain[ty][tx] !== 'open') continue;
          if (isNearDoor(tx, ty)) continue;

          // Must hug a solid wall and have roomy open space around it (never clog narrow corridors)
          let wallAdj = 0;
          let open8 = 0;
          for (let d = 0; d < 4; d++) {
            if (terrain[ty + DIR4_DY[d]][tx + DIR4_DX[d]] === 'wall') wallAdj++;
          }
          if (wallAdj === 0) continue;
          for (let oy = -1; oy <= 1; oy++) {
            for (let ox = -1; ox <= 1; ox++) {
              if (ox === 0 && oy === 0) continue;
              if (terrain[ty + oy][tx + ox] === 'open') open8++;
            }
          }
          if (open8 < 5) continue;
          if (wouldDisconnectLocal(terrain, width, height, tx, ty)) continue;
          if (rng() < 0.22) {
            terrain[ty][tx] = 'cover';
            placedInBlock++;
          }
        }
      }
    }
  }

  return { width, height, terrain, doorCells };
}

function generateWildernessBattlefield(
  theme: CombatTheme,
  seed: number,
  partyFacing: Direction
): { width: number; height: number; terrain: TerrainKind[][]; doorCells: Set<string> } {
  const width = WILD_ARENA_W;
  const height = WILD_ARENA_H;
  const terrain: TerrainKind[][] = Array.from({ length: height }, () =>
    Array.from({ length: width }, () => 'open' as TerrainKind)
  );
  const doorCells = new Set<string>();

  // Natural perimeter rim (canyon walls / dense alien canopy)
  for (let x = 0; x < width; x++) {
    terrain[0][x] = 'wall';
    terrain[height - 1][x] = 'wall';
  }
  for (let y = 0; y < height; y++) {
    terrain[y][0] = 'wall';
    terrain[y][width - 1] = 'wall';
  }

  const rng = createSeededRng(seed);
  const centerX = Math.floor(width / 2);
  const centerY = Math.floor(height / 2);
  const fdx = DIR4_DX[partyFacing];
  const fdy = DIR4_DY[partyFacing];

  // Keep a clear central tactical lane & spawn staging pocket
  const isInProtectedLane = (x: number, y: number): boolean => {
    if (Math.abs(x - centerX) <= 3 && Math.abs(y - centerY) <= 2) return true;
    // Protect primary firing corridor along facing axis
    if (fdx !== 0 && Math.abs(y - centerY) <= 1 && Math.abs(x - centerX) <= 9) return true;
    if (fdy !== 0 && Math.abs(x - centerX) <= 1 && Math.abs(y - centerY) <= 6) return true;
    return false;
  };

  // Clustered boulders/craters (Mars) or alien flora thickets (Venus) — matching combat.cpp field_feature
  const clusterCount = theme === 'venus_jungle' ? 12 : 10;
  for (let i = 0; i < clusterCount; i++) {
    const cx = 3 + Math.floor(rng() * (width - 6));
    const cy = 3 + Math.floor(rng() * (height - 6));
    const radius = 1 + Math.floor(rng() * 3);
    const featureTiles = 2 + Math.floor(rng() * 4);
    for (let n = 0; n < featureTiles; n++) {
      const angle = rng() * Math.PI * 2;
      const dist = rng() * radius;
      const tx = clamp(Math.round(cx + Math.cos(angle) * dist), 2, width - 3);
      const ty = clamp(Math.round(cy + Math.sin(angle) * dist), 2, height - 3);
      if (terrain[ty][tx] !== 'open' || isInProtectedLane(tx, ty)) continue;
      if (wouldDisconnectLocal(terrain, width, height, tx, ty)) continue;
      // Core rock spire / giant trunk pillar vs surrounding boulder/foliage cover
      const isTallCore = n === 0 && rng() < (theme === 'mars_canyon' ? 0.45 : 0.35);
      terrain[ty][tx] = isTallCore ? 'wall' : 'cover';
    }
  }

  return { width, height, terrain, doorCells };
}

function bfsReachableFrom(
  terrain: TerrainKind[][],
  width: number,
  height: number,
  startX: number,
  startY: number
): Map<string, number> {
  const dist = new Map<string, number>();
  if (startX < 0 || startX >= width || startY < 0 || startY >= height) return dist;
  if (!isWalkableTerrain(terrain[startY][startX])) return dist;
  const startKey = `${startX},${startY}`;
  dist.set(startKey, 0);
  const queue: Array<[number, number, number]> = [[startX, startY, 0]];
  let head = 0;

  while (head < queue.length) {
    const [x, y, d] = queue[head++];
    for (let dir = 0; dir < 4; dir++) {
      const nx = x + DIR4_DX[dir];
      const ny = y + DIR4_DY[dir];
      if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
      if (!isWalkableTerrain(terrain[ny][nx])) continue;
      const key = `${nx},${ny}`;
      if (!dist.has(key)) {
        dist.set(key, d + 1);
        queue.push([nx, ny, d + 1]);
      }
    }
  }
  return dist;
}

function vectorToFacing8(dx: number, dy: number, fallback: number): number {
  if (dx === 0 && dy === 0) return fallback;
  const angle = Math.atan2(dy, dx);
  return (Math.round((angle * 4) / Math.PI) + 2 + 8) % 8;
}

function collectBlockWalkableCells(
  terrain: TerrainKind[][],
  width: number,
  height: number,
  bx: number,
  by: number,
  facing: Direction
): Array<{ x: number; y: number }> {
  const cells: Array<{ x: number; y: number }> = [];
  if (bx < 0 || bx >= GEO_WIN_W || by < 0 || by >= GEO_WIN_H) return cells;
  const x0 = bx * GEO_TILE_SCALE;
  const y0 = by * GEO_TILE_SCALE;
  for (let ty = y0; ty < y0 + GEO_TILE_SCALE; ty++) {
    for (let tx = x0; tx < x0 + GEO_TILE_SCALE; tx++) {
      if (tx <= 0 || tx >= width - 1 || ty <= 0 || ty >= height - 1) continue;
      if (isWalkableTerrain(terrain[ty][tx])) {
        cells.push({ x: tx, y: ty });
      }
    }
  }
  // Sort front-to-back along facing, and centered laterally (matching classic marching order)
  const fdx = DIR4_DX[facing];
  const fdy = DIR4_DY[facing];
  const cx = x0 + 1.5;
  const cy = y0 + 1.5;
  cells.sort((a, b) => {
    const aIsDoor = terrain[a.y][a.x] === 'door' ? 1 : 0;
    const bIsDoor = terrain[b.y][b.x] === 'door' ? 1 : 0;
    if (aIsDoor !== bIsDoor) return aIsDoor - bIsDoor; // Prefer room floor before standing inside door threshold
    const projA = (a.x - cx) * fdx + (a.y - cy) * fdy;
    const projB = (b.x - cx) * fdx + (b.y - cy) * fdy;
    if (Math.abs(projB - projA) > 0.01) return projB - projA;
    const latA = Math.abs((a.x - cx) * -fdy + (a.y - cy) * fdx);
    const latB = Math.abs((b.x - cx) * -fdy + (b.y - cy) * fdx);
    return latA - latB;
  });
  return cells;
}

function buildEnemyCharacter(
  rules: RulesData,
  m: MonsterRecord,
  idx: number,
  difficulty: DifficultyLevel = 2
): Character {
  const isAlly: boolean = m.side === 0;
  const side: 0 | 1 = isAlly ? 0 : 1;
  const baseHpMax = Math.max(8, m.hpMax);
  const baseHpCur = Math.max(8, m.hpCurrent || m.hpMax);
  // OG interp.cpp:402: only side==1 (hostile) monsters scale HP by difficulty; side==0 allies keep full HP
  const scaledHpMax = isAlly ? baseHpMax : Math.max(1, Math.floor(((difficulty + 2) * baseHpMax) / 4));
  const scaledHpCur = isAlly
    ? Math.min(scaledHpMax, baseHpCur)
    : Math.min(scaledHpMax, Math.max(1, Math.floor(((difficulty + 2) * baseHpCur) / 4)));

  const skills: Record<number, number> = {};
  if (m.skills) {
    for (const [k, v] of Object.entries(m.skills)) {
      const sid = Number(k);
      if (!Number.isNaN(sid) && typeof v === 'number' && v > 0) {
        skills[sid] = v;
      }
    }
  }

  return {
    uid: `mon_${m.id}_${idx}_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
    name: `${m.name} #${idx + 1}`,
    gender: 'male',
    raceId: m.race,
    careerId: m.career,
    level: Math.max(1, m.level),
    abilities: [
      m.abilities[0] || 12,
      m.abilities[1] || 12,
      m.abilities[2] || 12,
      m.abilities[3] || 10,
      m.abilities[4] || 10,
      m.abilities[5] || 10,
      m.abilities[6] || 10,
    ],
    saves: m.saves.length === 8 ? [...m.saves] : [...rules.baseSaves],
    hpMax: scaledHpMax,
    hpCurrent: scaledHpCur,
    negativeHp: 0,
    xp: 0,
    credits: isAlly ? 0 : m.credits,
    baseMove: m.baseMove || 12,
    baseAC: 60 - (m.baseAC || 10),
    iconId: m.iconId % 36,
    cpicKey: m.cpicKey,
    portraitId: m.iconId % 36,
    portraitTheme: isAlly
      ? {
          suitPrimary: '#0c4a6e',
          suitTrim: '#38bdf8',
          hairColor: '#1e293b',
          skinTone: '#e2e8f0',
          visorAccent: '#34d399',
          callsign: `ALLY-${idx + 1}`,
          hairStyle: 0,
        }
      : {
          suitPrimary: '#7f1d1d',
          suitTrim: '#f59e0b',
          hairColor: '#111827',
          skinTone: '#cbd5e1',
          visorAccent: '#ef4444',
          callsign: `HOSTILE-${idx + 1}`,
          hairStyle: 0,
        },
    skills,
    weaponSpecializations: [],
    inventory: m.gear.map((g) => ({ ...g })),
    stash: [],
    effects: m.effects.map((e) => ({ ...e })),
    status: 'Okay',
    side,
    isNpc: isAlly,
    isCompanion: isAlly ? true : Boolean(m.isCompanion),
    xpAward: isAlly ? 0 : m.xpAward || 150,
  };
}

function rollRoundInitiativeAndTactics(
  rules: RulesData,
  combatants: Combatant[],
  round: number,
  surpriseMask = 0
): { tacticsSides: [boolean, boolean]; logs: CombatLogEntry[] } {
  const logs: CombatLogEntry[] = [];
  const activeSurprise = round === 1 ? surpriseMask & 0x03 : 0;

  if (activeSurprise & 1) {
    logs.push({
      text: 'AMBUSH! Squad is SURPRISED (-6 Round 1 Initiative)!',
      tone: 'hazard',
    });
  }
  if (activeSurprise & 2) {
    logs.push({
      text: 'SURPRISE! Hostiles are caught off guard (-6 Round 1 Initiative)!',
      tone: 'victory',
    });
  }

  // Exact OG Initiative (combat_rules.cpp:39-47, combat_turn.cpp:101-118):
  // cb1 = max(2, dex_adj + 1d10 + 1); if surprised (surprise & (side + 1)), cb1 -= 6; if cb1 <= 0 -> turn lost.
  for (const u of combatants) {
    if (u.hasFled || !isUnitActive(u.character)) {
      u.initiative = 0;
      u.tiebreak = 0;
      continue;
    }
    const dexInit = abilityLookup(rules.abilityTables.dexMissileAdj, u.character.abilities[1]);
    let init = Math.max(2, dexInit + rollDice(1, 10) + 1);
    if ((activeSurprise & (u.character.side + 1)) !== 0) {
      init -= 6;
      if (init <= 0 || init > 20) init = 0;
    }
    u.initiative = init;
    u.tiebreak = rollDice(1, 127);
  }

  // Exact OG Battle Tactics roll (combat_turn.cpp:64-97, combat_rules.cpp:129-143):
  // Checks ONLY Battle Tactics (skill 31 / 0x1F) on active Okay/Dodging/UsingJetpack units without Stun/Helpless.
  // Winning grants +1 to Hit (sheet.cpp:150) — NO +2 Initiative bonus and NO Leadership/INT fallbacks!
  const tacticsSides: [boolean, boolean] = [false, false];
  const battleTacticsSkillId =
    rules.skills.find((s) => /battle\s*tactics/i.test(s.name))?.id ?? 31;

  for (const sideIdx of [0, 1] as const) {
    const sideUnits = combatants.filter(
      (c) =>
        c.character.side === sideIdx &&
        !c.hasFled &&
        isUnitActive(c.character) &&
        (c.character.status === 'Okay' ||
          c.character.status === 'Dodging' ||
          c.character.status === 'UsingJetpack') &&
        !hasEffect(c.character, EFFECT_STUNNED) &&
        !hasEffect(c.character, EFFECT_HELPLESS)
    );
    let winnerName: string | null = null;
    for (const u of sideUnits) {
      const ch = u.character;
      if ((ch.skills[battleTacticsSkillId] ?? 0) <= 0) continue;
      const skillScore = getSkillTotal(rules, ch, battleTacticsSkillId);
      if (skillScore > 0 && evaluateSkillCheck(skillScore, 2).success) {
        tacticsSides[sideIdx] = true;
        winnerName = ch.name;
        break;
      }
    }
    if (tacticsSides[sideIdx] && winnerName) {
      logs.push({
        text:
          sideIdx === 0
            ? `${winnerName} makes a BATTLE TACTICS roll! Squad gains +1 Hit (Round ${round})!`
            : `${winnerName} makes a BATTLE TACTICS roll! Hostiles gain +1 Hit (Round ${round})!`,
        tone: sideIdx === 0 ? 'info' : 'hazard',
      });
    }
  }

  combatants.sort((a, b) => b.initiative - a.initiative || b.tiebreak - a.tiebreak);
  return { tacticsSides, logs };
}

export function createCombatEncounter(
  rules: RulesData,
  items: ItemsData,
  party: Character[],
  monsterTemplates: MonsterRecord[],
  isZeroG = false,
  context?: CombatEncounterContext
): CombatState {
  const difficulty: DifficultyLevel = context?.difficulty ?? 2;
  const theme: CombatTheme = context?.skyTheme ?? 'indoor';
  const partyFacing: Direction = context?.partyFacing ?? 1; // Default East for legacy compatibility
  const partyFacing8 = partyFacing * 2;
  const useWilderness =
    Boolean(context?.isWilderness) ||
    (!context?.geo && (theme === 'mars_canyon' || theme === 'venus_jungle'));
  const useGeo = Boolean(context?.geo && !useWilderness);

  let width = ARENA_W;
  let height = ARENA_H;
  let terrain: TerrainKind[][];
  let doorCells = new Set<string>();
  const combatants: Combatant[] = [];
  const allLivingParty = party.filter((ch) => ch.status !== 'Dead');
  let livingParty = allLivingParty;
  if (context?.soloChampionUid) {
    const champion = allLivingParty.find((ch) => ch.uid === context.soloChampionUid);
    livingParty = champion ? [champion] : allLivingParty.slice(0, 1);
  }

  if (useGeo && context?.geo) {
    const geo = context.geo;
    const partyX = clamp(context.partyX ?? 5, 0, geo.width - 1);
    const partyY = clamp(context.partyY ?? 5, 0, geo.height - 1);
    const built = generateGeoBattlefield(geo, partyX, partyY);
    width = built.width;
    height = built.height;
    terrain = built.terrain;
    doorCells = built.doorCells;

    const halfW = Math.floor(GEO_WIN_W / 2); // 3
    const halfH = Math.floor(GEO_WIN_H / 2); // 2

    // Guarantee the center deployment block has open floor tiles
    const cx0 = halfW * GEO_TILE_SCALE;
    const cy0 = halfH * GEO_TILE_SCALE;
    if (!isWalkableTerrain(terrain[cy0 + 1][cx0 + 1])) terrain[cy0 + 1][cx0 + 1] = 'open';
    if (!isWalkableTerrain(terrain[cy0 + 1][cx0 + 2])) terrain[cy0 + 1][cx0 + 2] = 'open';
    if (!isWalkableTerrain(terrain[cy0 + 2][cx0 + 1])) terrain[cy0 + 2][cx0 + 1] = 'open';
    if (!isWalkableTerrain(terrain[cy0 + 2][cx0 + 2])) terrain[cy0 + 2][cx0 + 2] = 'open';

    // BFS from center square to guarantee connectivity before placing any units
    let reachableFromCenter = bfsReachableFrom(terrain, width, height, cx0 + 1, cy0 + 1);
    const minNeededTiles = livingParty.length + monsterTemplates.length + 2;
    // Safeguard: if party stands inside a completely sealed 1-square vault too small for both sides, open a doorway on an in-bounds wall
    if (reachableFromCenter.size < minNeededTiles) {
      for (const dir of [partyFacing, ((partyFacing + 1) % 4) as Direction, ((partyFacing + 3) % 4) as Direction, ((partyFacing + 2) % 4) as Direction]) {
        const ngx = partyX + DIR4_DX[dir];
        const ngy = partyY + DIR4_DY[dir];
        if (ngx < 0 || ngx >= geo.width || ngy < 0 || ngy >= geo.height) continue;
        if (dir === 0) {
          terrain[cy0][cx0 + 1] = 'door';
          terrain[cy0][cx0 + 2] = 'door';
          terrain[cy0 - 1][cx0 + 1] = 'open';
          terrain[cy0 - 1][cx0 + 2] = 'open';
        } else if (dir === 2) {
          terrain[cy0 + 3][cx0 + 1] = 'door';
          terrain[cy0 + 3][cx0 + 2] = 'door';
          terrain[cy0 + 4][cx0 + 1] = 'open';
          terrain[cy0 + 4][cx0 + 2] = 'open';
        } else if (dir === 3) {
          terrain[cy0 + 1][cx0] = 'door';
          terrain[cy0 + 2][cx0] = 'door';
          terrain[cy0 + 1][cx0 - 1] = 'open';
          terrain[cy0 + 2][cx0 - 1] = 'open';
        } else {
          terrain[cy0 + 1][cx0 + 3] = 'door';
          terrain[cy0 + 2][cx0 + 3] = 'door';
          terrain[cy0 + 1][cx0 + 4] = 'open';
          terrain[cy0 + 2][cx0 + 4] = 'open';
        }
        reachableFromCenter = bfsReachableFrom(terrain, width, height, cx0 + 1, cy0 + 1);
        if (reachableFromCenter.size >= minNeededTiles) break;
      }
      for (let y = 1; y < height - 1; y++) {
        for (let x = 1; x < width - 1; x++) {
          if (terrain[y][x] === 'door') doorCells.add(`${x},${y}`);
        }
      }
    }

    const occupied = new Set<string>();
    const claimSlot = (
      candidates: Array<{ x: number; y: number }>,
      footprint: Array<[number, number]> = [[0, 0]]
    ): { x: number; y: number } | null => {
      for (const c of candidates) {
        let fits = true;
        for (const [fx, fy] of footprint) {
          const cx = c.x + fx;
          const cy = c.y + fy;
          const key = `${cx},${cy}`;
          if (
            cx <= 0 ||
            cx >= width - 1 ||
            cy <= 0 ||
            cy >= height - 1 ||
            occupied.has(key) ||
            !reachableFromCenter.has(key) ||
            !isWalkableTerrain(terrain[cy][cx])
          ) {
            fits = false;
            break;
          }
        }
        if (fits) {
          for (const [fx, fy] of footprint) {
            occupied.add(`${c.x + fx},${c.y + fy}`);
          }
          return c;
        }
      }
      return null;
    };

    // Authentic Gold Box Party Placement + Corridor-Spill (place_one layers 0..3):
    // Layer 0: center square (partyX, partyY) ordered front-to-back along partyFacing
    // Layer 1..3: spill through passable edges behind -> right -> left -> ahead if tight corridor
    const spillOrder: Array<[number, number]> = [[halfW, halfH]];
    const spillDirs: Direction[] = [
      ((partyFacing + 2) % 4) as Direction, // rear corridor first so front ranks stay in center square
      ((partyFacing + 1) % 4) as Direction,
      ((partyFacing + 3) % 4) as Direction,
      partyFacing,
    ];
    for (const d of spillDirs) {
      if (geoEdgeKind(geo, partyX, partyY, d) !== 1) {
        spillOrder.push([halfW + DIR4_DX[d], halfH + DIR4_DY[d]]);
      }
    }
    const partyCandidates: Array<{ x: number; y: number }> = [];
    for (const [bx, by] of spillOrder) {
      partyCandidates.push(...collectBlockWalkableCells(terrain, width, height, bx, by, partyFacing));
    }
    // Fallback BFS ring sorted by distance from center
    const allReachableCoords = Array.from(reachableFromCenter.entries())
      .map(([k, dist]) => {
        const [x, y] = k.split(',').map(Number);
        return { x, y, dist };
      })
      .sort((a, b) => a.dist - b.dist);
    for (const c of allReachableCoords) {
      partyCandidates.push({ x: c.x, y: c.y });
    }

    const partyPositions: Array<{ x: number; y: number }> = [];
    livingParty.forEach((ch) => {
      const slot = claimSlot(partyCandidates) ?? { x: cx0 + 1, y: cy0 + 1 };
      partyPositions.push(slot);
      const dexInit = abilityLookup(rules.abilityTables.dexMissileAdj, ch.abilities[1]);
      combatants.push({
        character: ch,
        x: slot.x,
        y: slot.y,
        facing: partyFacing8,
        initiative: Math.max(2, dexInit + rollDice(1, 10) + 1),
        tiebreak: rollDice(1, 127),
        mpRemaining: recalcMovement(rules, ch, items) * 2,
        attacksRemaining: 1,
        hasActed: false,
        hasMoved: false,
        isGuarding: false,
        isMonster: false,
        iconDim: 1,
        footprint: [[0, 0]],
      });
    });

    const partyCenterX =
      partyPositions.length > 0
        ? partyPositions.reduce((s, p) => s + p.x, 0) / partyPositions.length
        : cx0 + 1.5;
    const partyCenterY =
      partyPositions.length > 0
        ? partyPositions.reduce((s, p) => s + p.y, 0) / partyPositions.length
        : cy0 + 1.5;

    // Multi-direction flanking approach mask (matches combat.cpp lines 692-699)
    const rawMask = (context.approachMask ?? 0) & 0x0f;
    const approachDirs: Direction[] = [];
    if (rawMask !== 0) {
      for (let d = 0; d < 4; d++) {
        if ((rawMask >> d) & 1) approachDirs.push(d as Direction);
      }
    }
    if (approachDirs.length === 0) approachDirs.push(partyFacing);

    const minDistToParty = (x: number, y: number): number => {
      if (partyPositions.length === 0) return 99;
      let best = Infinity;
      for (const p of partyPositions) {
        const d = Math.abs(x - p.x) + Math.abs(y - p.y);
        if (d < best) best = d;
      }
      return best;
    };

    const baseDist = clamp(context.startDistance ?? 1, 1, 2);
    const alliedMonsters = monsterTemplates.filter((m) => m.side === 0);
    const enemyMonsters = monsterTemplates.filter((m) => m.side !== 0);

    // Spawn side==0 combat-attached allies (e.g., NEO Warriors, Desert Runners, Lowlanders, Acid Frogs) on party flank!
    alliedMonsters.forEach((m, idx) => {
      const allyChar = buildEnemyCharacter(rules, m, idx, difficulty);
      const iconDim = m.iconDim || 1;
      const footprint = getFootprintForIconDim(iconDim);
      const slot = claimSlot(partyCandidates, footprint) ?? claimSlot(partyCandidates) ?? { x: cx0 + 1, y: cy0 + 1 };
      partyPositions.push(slot);
      const dexInit = abilityLookup(rules.abilityTables.dexMissileAdj, allyChar.abilities[1]);
      combatants.push({
        character: allyChar,
        x: slot.x,
        y: slot.y,
        facing: partyFacing8,
        initiative: Math.max(2, dexInit + rollDice(1, 10) + 1),
        tiebreak: rollDice(1, 127),
        mpRemaining: recalcMovement(rules, allyChar, items) * 2,
        attacksRemaining: 1,
        hasActed: false,
        hasMoved: false,
        isGuarding: false,
        isMonster: true,
        iconDim: footprint.length > 1 ? iconDim : 1,
        footprint,
        unarmedAttacks: m.unarmed ? m.unarmed.map((u) => ({ ...u })) : undefined,
      });
    });

    enemyMonsters.forEach((m, idx) => {
      const enemyChar = buildEnemyCharacter(rules, m, idx, difficulty);
      const iconDim = m.iconDim || 1;
      let footprint = getFootprintForIconDim(iconDim);
      const dir = approachDirs[idx % approachDirs.length];
      const oppDir = ((dir + 2) % 4) as Direction;
      const rightDir = ((dir + 1) % 4) as Direction;
      const leftDir = ((dir + 3) % 4) as Direction;

      // Primary target block 1..2 squares along approach direction, spilling to flanks/depth
      const candidateBlocks: Array<[number, number]> = [
        [halfW + DIR4_DX[dir] * baseDist, halfH + DIR4_DY[dir] * baseDist],
        [halfW + DIR4_DX[dir] * (baseDist === 1 ? 2 : 1), halfH + DIR4_DY[dir] * (baseDist === 1 ? 2 : 1)],
        [
          halfW + DIR4_DX[dir] * baseDist + DIR4_DX[rightDir],
          halfH + DIR4_DY[dir] * baseDist + DIR4_DY[rightDir],
        ],
        [
          halfW + DIR4_DX[dir] * baseDist + DIR4_DX[leftDir],
          halfH + DIR4_DY[dir] * baseDist + DIR4_DY[leftDir],
        ],
        [halfW + DIR4_DX[rightDir], halfH + DIR4_DY[rightDir]],
        [halfW + DIR4_DX[leftDir], halfH + DIR4_DY[leftDir]],
      ];

      const enemyCandidates: Array<{ x: number; y: number }> = [];
      for (const [bx, by] of candidateBlocks) {
        // Order enemy cells from deeper side of target block so they engage across the room/doorway (~4-6 tiles)
        enemyCandidates.push(...collectBlockWalkableCells(terrain, width, height, bx, by, dir));
      }

      // Filter primary candidates for clean tactical separation (>= 4 tiles from closest party member, then >= 3, then any)
      let slot =
        claimSlot(enemyCandidates.filter((c) => minDistToParty(c.x, c.y) >= 4), footprint) ??
        claimSlot(enemyCandidates.filter((c) => minDistToParty(c.x, c.y) >= 3), footprint) ??
        claimSlot(enemyCandidates.filter((c) => minDistToParty(c.x, c.y) >= 2), footprint);

      // CRITICAL ANTI-SOFTLOCK RELOCATION: if a sealed dungeon wall blocked the intended approach direction,
      // pick the best connected reachable cell in an open room/corridor aligned with the approach vector!
      if (!slot) {
        const fdx = DIR4_DX[dir];
        const fdy = DIR4_DY[dir];
        const rankedReachable = allReachableCoords
          .filter((c) => !occupied.has(`${c.x},${c.y}`) && minDistToParty(c.x, c.y) >= 3)
          .sort((a, b) => {
            // Ideal tactical range: 5..9 BFS steps from squad, biased toward intended approach direction
            const idealA = Math.abs(a.dist - 7);
            const idealB = Math.abs(b.dist - 7);
            const dirBonusA = ((a.x - partyCenterX) * fdx + (a.y - partyCenterY) * fdy) * 0.25;
            const dirBonusB = ((b.x - partyCenterX) * fdx + (b.y - partyCenterY) * fdy) * 0.25;
            return idealA - dirBonusA - (idealB - dirBonusB);
          });
        slot =
          claimSlot(rankedReachable, footprint) ??
          claimSlot(enemyCandidates, footprint) ??
          claimSlot(allReachableCoords, footprint);
        if (!slot && footprint.length > 1) {
          // Tiny corridor fallback: keep unit unclipped rather than spawning inside a wall
          footprint = [[0, 0]];
          slot = claimSlot(rankedReachable, footprint) ?? claimSlot(allReachableCoords, footprint);
        }
        slot = slot ?? { x: cx0 + 2, y: cy0 + 2 };
      }

      const dexInit = abilityLookup(rules.abilityTables.dexMissileAdj, enemyChar.abilities[1]);
      combatants.push({
        character: enemyChar,
        x: slot.x,
        y: slot.y,
        facing: vectorToFacing8(partyCenterX - slot.x, partyCenterY - slot.y, oppDir * 2),
        initiative: Math.max(2, dexInit + rollDice(1, 10) + 1),
        tiebreak: rollDice(1, 127),
        mpRemaining: recalcMovement(rules, enemyChar, items) * 2,
        attacksRemaining: 1,
        hasActed: false,
        hasMoved: false,
        isGuarding: false,
        isMonster: true,
        iconDim: footprint.length > 1 ? iconDim : 1,
        footprint,
        unarmedAttacks: m.unarmed ? m.unarmed.map((u) => ({ ...u })) : undefined,
      });
    });
  } else if (useWilderness) {
    const seed =
      (theme === 'mars_canyon' ? 0x4d415253 : 0x56454e55) ^
      ((context?.partyX ?? 7) * 2654435761) ^
      ((context?.partyY ?? 7) * 2246822519);
    const built = generateWildernessBattlefield(theme, seed, partyFacing);
    width = built.width;
    height = built.height;
    terrain = built.terrain;
    doorCells = built.doorCells;

    const fdx = DIR4_DX[partyFacing];
    const fdy = DIR4_DY[partyFacing];
    const rdx = -fdy;
    const rdy = fdx;
    const partyAnchorX = clamp(Math.floor(width / 2) - fdx * 3, 4, width - 5);
    const partyAnchorY = clamp(Math.floor(height / 2) - fdy * 2, 4, height - 5);
    // Ensure anchor is open
    terrain[partyAnchorY][partyAnchorX] = 'open';
    const reachable = bfsReachableFrom(terrain, width, height, partyAnchorX, partyAnchorY);
    const occupied = new Set<string>();

    const pickWildSlot = (
      targetX: number,
      targetY: number,
      minPartyDist = 0,
      footprint: Array<[number, number]> = [[0, 0]]
    ): { x: number; y: number } => {
      let best: { x: number; y: number } | null = null;
      let bestScore = Infinity;
      for (const [key, pDist] of reachable.entries()) {
        if (occupied.has(key) || pDist < minPartyDist) continue;
        const [x, y] = key.split(',').map(Number);
        let fits = true;
        for (const [fx, fy] of footprint) {
          const cx = x + fx;
          const cy = y + fy;
          const fKey = `${cx},${cy}`;
          if (
            cx <= 0 ||
            cx >= width - 1 ||
            cy <= 0 ||
            cy >= height - 1 ||
            occupied.has(fKey) ||
            !reachable.has(fKey) ||
            !isWalkableTerrain(terrain[cy][cx])
          ) {
            fits = false;
            break;
          }
        }
        if (!fits) continue;
        const score = Math.hypot(x - targetX, y - targetY);
        if (score < bestScore) {
          bestScore = score;
          best = { x, y };
        }
      }
      const chosen = best ?? { x: partyAnchorX, y: partyAnchorY };
      for (const [fx, fy] of footprint) {
        occupied.add(`${chosen.x + fx},${chosen.y + fy}`);
      }
      return chosen;
    };

    // Marching order: front rank (#0..#2) closest to facing, rear rank (#3..#5) behind
    livingParty.forEach((ch, idx) => {
      const rank = Math.floor(idx / 3); // 0 = front, 1 = rear
      const col = (idx % 3) - 1; // -1, 0, +1
      const tx = partyAnchorX - fdx * rank * 2 + rdx * col * 2;
      const ty = partyAnchorY - fdy * rank * 2 + rdy * col * 2;
      const slot = pickWildSlot(tx, ty, 0);
      const dexInit = abilityLookup(rules.abilityTables.dexMissileAdj, ch.abilities[1]);
      combatants.push({
        character: ch,
        x: slot.x,
        y: slot.y,
        facing: partyFacing8,
        initiative: Math.max(2, dexInit + rollDice(1, 10) + 1),
        tiebreak: rollDice(1, 127),
        mpRemaining: recalcMovement(rules, ch, items) * 2,
        attacksRemaining: 1,
        hasActed: false,
        hasMoved: false,
        isGuarding: false,
        isMonster: false,
        iconDim: 1,
        footprint: [[0, 0]],
      });
    });

    const rawMask = (context?.approachMask ?? 0) & 0x0f;
    const approachDirs: Direction[] = [];
    if (rawMask !== 0) {
      for (let d = 0; d < 4; d++) {
        if ((rawMask >> d) & 1) approachDirs.push(d as Direction);
      }
    }
    if (approachDirs.length === 0) approachDirs.push(partyFacing);
    const engDist = clamp((context?.startDistance ?? 1) * 4 + 4, 5, 10);
    const wildAllies = monsterTemplates.filter((m) => m.side === 0);
    const wildEnemies = monsterTemplates.filter((m) => m.side !== 0);

    wildAllies.forEach((m, idx) => {
      const allyChar = buildEnemyCharacter(rules, m, idx, difficulty);
      const iconDim = m.iconDim || 1;
      const footprint = getFootprintForIconDim(iconDim);
      const slotIdx = livingParty.length + idx;
      const rank = Math.floor(slotIdx / 3);
      const col = (slotIdx % 3) - 1;
      const tx = partyAnchorX - fdx * rank * 2 + rdx * col * 2;
      const ty = partyAnchorY - fdy * rank * 2 + rdy * col * 2;
      const slot = pickWildSlot(tx, ty, 0, footprint);
      const dexInit = abilityLookup(rules.abilityTables.dexMissileAdj, allyChar.abilities[1]);
      combatants.push({
        character: allyChar,
        x: slot.x,
        y: slot.y,
        facing: partyFacing8,
        initiative: Math.max(2, dexInit + rollDice(1, 10) + 1),
        tiebreak: rollDice(1, 127),
        mpRemaining: recalcMovement(rules, allyChar, items) * 2,
        attacksRemaining: 1,
        hasActed: false,
        hasMoved: false,
        isGuarding: false,
        isMonster: true,
        iconDim,
        footprint,
        unarmedAttacks: m.unarmed ? m.unarmed.map((u) => ({ ...u })) : undefined,
      });
    });

    wildEnemies.forEach((m, idx) => {
      const enemyChar = buildEnemyCharacter(rules, m, idx, difficulty);
      const iconDim = m.iconDim || 1;
      const footprint = getFootprintForIconDim(iconDim);
      const dir = approachDirs[idx % approachDirs.length];
      const edx = DIR4_DX[dir];
      const edy = DIR4_DY[dir];
      const erdx = -edy;
      const erdy = edx;
      const rank = Math.floor(idx / 3);
      const spread = ((idx % 3) - 1) * 2;
      const tx = clamp(partyAnchorX + edx * (engDist + rank * 2) + erdx * spread, 2, width - 3);
      const ty = clamp(partyAnchorY + edy * (engDist + rank * 2) + erdy * spread, 2, height - 3);
      const slot = pickWildSlot(tx, ty, 4, footprint);
      const dexInit = abilityLookup(rules.abilityTables.dexMissileAdj, enemyChar.abilities[1]);
      combatants.push({
        character: enemyChar,
        x: slot.x,
        y: slot.y,
        facing: vectorToFacing8(partyAnchorX - slot.x, partyAnchorY - slot.y, ((dir + 2) % 4) * 2),
        initiative: Math.max(2, dexInit + rollDice(1, 10) + 1),
        tiebreak: rollDice(1, 127),
        mpRemaining: recalcMovement(rules, enemyChar, items) * 2,
        attacksRemaining: 1,
        hasActed: false,
        hasMoved: false,
        isGuarding: false,
        isMonster: true,
        iconDim,
        footprint,
        unarmedAttacks: m.unarmed ? m.unarmed.map((u) => ({ ...u })) : undefined,
      });
    });
  } else {
    // 100% backward-compatible default 16x12 arena when context is omitted
    terrain = [];
    for (let y = 0; y < ARENA_H; y++) {
      const row: TerrainKind[] = [];
      for (let x = 0; x < ARENA_W; x++) {
        if (x === 0 || y === 0 || x === ARENA_W - 1 || y === ARENA_H - 1) {
          row.push('wall');
        } else if ((x === 6 || x === 9) && (y === 3 || y === 8)) {
          row.push('cover');
        } else if ((x === 7 || x === 8) && y === 5) {
          row.push('cover');
        } else {
          row.push('open');
        }
      }
      terrain.push(row);
    }

    const legacyOccupied = new Set<string>();
    const fitsLegacy = (x: number, y: number, fp: Array<[number, number]>): boolean => {
      for (const [fx, fy] of fp) {
        const cx = x + fx;
        const cy = y + fy;
        if (cx <= 0 || cx >= ARENA_W - 1 || cy <= 0 || cy >= ARENA_H - 1) return false;
        if (!isWalkableTerrain(terrain[cy][cx]) || legacyOccupied.has(`${cx},${cy}`)) return false;
      }
      return true;
    };

    livingParty.forEach((ch, idx) => {
      const dexInit = abilityLookup(rules.abilityTables.dexMissileAdj, ch.abilities[1]);
      const px = 2 + (idx % 2) * 2;
      const py = 2 + Math.floor(idx / 2) * 3;
      legacyOccupied.add(`${px},${py}`);
      combatants.push({
        character: ch,
        x: px,
        y: py,
        facing: 2, // East
        initiative: Math.max(2, dexInit + rollDice(1, 10) + 1),
        tiebreak: rollDice(1, 127),
        mpRemaining: recalcMovement(rules, ch, items) * 2,
        attacksRemaining: 1,
        hasActed: false,
        hasMoved: false,
        isGuarding: false,
        isMonster: false,
        iconDim: 1,
        footprint: [[0, 0]],
      });
    });

    const legAllies = monsterTemplates.filter((m) => m.side === 0);
    const legEnemies = monsterTemplates.filter((m) => m.side !== 0);

    legAllies.forEach((m, idx) => {
      const allyChar = buildEnemyCharacter(rules, m, idx, difficulty);
      const iconDim = m.iconDim || 1;
      const footprint = getFootprintForIconDim(iconDim);
      let ax = 4 + (idx % 2);
      let ay = 2 + Math.floor(idx / 2) * 3;
      if (!fitsLegacy(ax, ay, footprint)) {
        let found = false;
        for (let sx = 1; sx <= 7 && !found; sx++) {
          for (let sy = 1; sy < ARENA_H - 1 && !found; sy++) {
            if (fitsLegacy(sx, sy, footprint)) {
              ax = sx;
              ay = sy;
              found = true;
            }
          }
        }
      }
      for (const [fx, fy] of footprint) legacyOccupied.add(`${ax + fx},${ay + fy}`);
      const dexInit = abilityLookup(rules.abilityTables.dexMissileAdj, allyChar.abilities[1]);
      combatants.push({
        character: allyChar,
        x: ax,
        y: ay,
        facing: 2, // East
        initiative: Math.max(2, dexInit + rollDice(1, 10) + 1),
        tiebreak: rollDice(1, 127),
        mpRemaining: recalcMovement(rules, allyChar, items) * 2,
        attacksRemaining: 1,
        hasActed: false,
        hasMoved: false,
        isGuarding: false,
        isMonster: true,
        iconDim,
        footprint,
        unarmedAttacks: m.unarmed ? m.unarmed.map((u) => ({ ...u })) : undefined,
      });
    });

    legEnemies.forEach((m, idx) => {
      const enemyChar = buildEnemyCharacter(rules, m, idx, difficulty);
      const iconDim = m.iconDim || 1;
      const footprint = getFootprintForIconDim(iconDim);
      let ex = ARENA_W - 3 - (idx % 2) * 2;
      let ey = 2 + Math.floor(idx / 2) * 3;
      if (!fitsLegacy(ex, ey, footprint)) {
        let found = false;
        for (let sx = ARENA_W - 3; sx >= 8 && !found; sx--) {
          for (let sy = 1; sy < ARENA_H - 1 && !found; sy++) {
            if (fitsLegacy(sx, sy, footprint)) {
              ex = sx;
              ey = sy;
              found = true;
            }
          }
        }
      }
      for (const [fx, fy] of footprint) legacyOccupied.add(`${ex + fx},${ey + fy}`);
      const dexInit = abilityLookup(rules.abilityTables.dexMissileAdj, enemyChar.abilities[1]);
      combatants.push({
        character: enemyChar,
        x: ex,
        y: ey,
        facing: 6, // West
        initiative: Math.max(2, dexInit + rollDice(1, 10) + 1),
        tiebreak: rollDice(1, 127),
        mpRemaining: recalcMovement(rules, enemyChar, items) * 2,
        attacksRemaining: 1,
        hasActed: false,
        hasMoved: false,
        isGuarding: false,
        isMonster: true,
        iconDim,
        footprint,
        unarmedAttacks: m.unarmed ? m.unarmed.map((u) => ({ ...u })) : undefined,
      });
    });
  }

  const { tacticsSides, logs: tacticsLogs } = rollRoundInitiativeAndTactics(
    rules,
    combatants,
    1,
    context?.surpriseMask ?? 0
  );

  // Exact OG Game::leadership() pre-combat roll (combat.cpp:93-127, combat_rules.cpp:198-212):
  // - Party operatives (side==0, !isCompanion, !isNpc) start playerControlled=true (d7=0).
  // - Allied NPCs / companions (side==0, isCompanion||isNpc) & enemies (side==1) start playerControlled=false (d7=1).
  // - For each active party operative with Leadership skill points > 0 (skill 73 / 0x49),
  //   roll Difficulty 2 against every active unled allied NPC with INT > 3 and without EFFECT_ALLY_COVER (3).
  // - On success, set playerControlled=true and log "<leader> leads <NPC>."
  for (const u of combatants) {
    u.playerControlled = u.character.side === 0 && !u.character.isCompanion && !u.character.isNpc;
  }

  const leadershipResults: Array<{ leaderName: string; allyName: string }> = [];
  const unledAllies: string[] = [];
  const companionControlLogs: CombatLogEntry[] = [];
  const alliedUnits = combatants.filter(
    (u) => u.character.side === 0 && (u.character.isCompanion || u.character.isNpc) && isUnitActive(u.character)
  );

  if (alliedUnits.length > 0) {
    const leadershipSkillId = rules.skills.find((s) => /leadership/i.test(s.name))?.id ?? 73;
    const leaders = combatants.filter(
      (u) =>
        u.character.side === 0 &&
        !u.character.isCompanion &&
        !u.character.isNpc &&
        isUnitActive(u.character) &&
        (u.character.skills[leadershipSkillId] ?? 0) > 0
    );

    for (const leader of leaders) {
      const leaderTotal = getSkillTotal(rules, leader.character, leadershipSkillId);
      for (const ally of alliedUnits) {
        const n = ally.character;
        if (
          ally.playerControlled ||
          (n.abilities[3] ?? 10) <= 3 || // OG combat.cpp:106: INT <= 3 (e.g. Acid Frog) cannot be led
          hasEffect(n, EFFECT_ALLY_COVER) // OG combat.cpp:107: effect 3 (e.g. Buck Rogers) cannot be led
        ) {
          continue;
        }
        if (evaluateSkillCheck(leaderTotal, 2).success) {
          ally.playerControlled = true;
          ally.ledByName = leader.character.name;
          leadershipResults.push({
            leaderName: leader.character.name,
            allyName: n.name,
          });
        }
      }
    }

    if (leadershipResults.length > 0) {
      companionControlLogs.push({
        text: 'USING LEADERSHIP SKILL:',
        tone: 'victory',
      });
      for (const res of leadershipResults) {
        companionControlLogs.push({
          text: `${res.leaderName} leads ${res.allyName}.`,
          tone: 'victory',
        });
      }
    }

    for (const ally of alliedUnits) {
      if (!ally.playerControlled) {
        unledAllies.push(ally.character.name);
        const reason =
          (ally.character.abilities[3] ?? 10) <= 3
            ? 'instinctive ally (cannot be led)'
            : hasEffect(ally.character, EFFECT_ALLY_COVER)
              ? 'independent commander'
              : leaders.length === 0
                ? 'no operative trained in Leadership'
                : 'Leadership roll missed';
        companionControlLogs.push({
          text: `${ally.character.name} fights alongside you under AI control (${reason}).`,
          tone: 'info',
        });
      }
    }
  }
  const companionsPlayerControlled = alliedUnits.some((u) => Boolean(u.playerControlled));

  const enemyInitialHp = combatants
    .filter((c) => c.character.side === 1)
    .reduce((acc, c) => acc + Math.max(0, c.character.hpCurrent), 0);

  const baseArenaLabel = useWilderness
    ? theme === 'mars_canyon'
      ? 'MARS CANYON WILDERNESS COMBAT ENGAGED!'
      : 'VENUS JUNGLE WILDERNESS COMBAT ENGAGED!'
    : isZeroG
      ? 'ZERO-G TACTICAL COMBAT ENGAGED! Vacuum acoustics & Maneuver-in-0G active.'
      : useGeo
        ? 'MULTI-ROOM TACTICAL COMBAT ENGAGED!'
        : 'TACTICAL GROUND COMBAT ENGAGED!';

  const arenaLabel = context?.soloChampionUid
    ? `SOLO COMBAT ENGAGED! ${livingParty[0]?.name ?? 'Champion'} stands alone — ${baseArenaLabel}`
    : baseArenaLabel;

  const state: CombatState = {
    width,
    height,
    isZeroG,
    difficulty,
    enemyHitMod: context?.enemyHitMod ?? 0,
    partyHitMod: context?.partyHitMod ?? 0,
    partyMoveMod: context?.partyMoveMod ?? 0,
    theme,
    doorCells,
    round: 1,
    terrain,
    clouds: [],
    combatants,
    turnIndex: -1,
    tacticsSides,
    enemyInitialHp,
    companionsPlayerControlled,
    leadershipResults,
    unledAllies,
    log: [
      {
        text: arenaLabel,
        tone: 'info',
      },
      ...tacticsLogs,
      ...companionControlLogs,
    ],
    outcome: 'ongoing',
    xpEarned: 0,
    creditsEarned: 0,
    lootItems: [],
  };

  // Advance to the first active combatant with initiative > 0 (cleanly skipping Round-1 surprised units!)
  advanceCombatTurn(rules, items, state);
  return state;
}

export function prepareRoundForCombatant(
  rules: RulesData,
  items: ItemsData,
  state: CombatState,
  c: Combatant | undefined
): void {
  if (!c) return;
  const ch = c.character;
  // Exact OG combat_turn.cpp:169: clear single-round stances AND FailedZeroG at start of each turn
  if (ch.status === 'Sprinting' || ch.status === 'Dodging' || ch.status === 'FailedZeroG') {
    ch.status = 'Okay';
  }
  if (state.isZeroG && ch.status === 'Okay') {
    // Exact OG combat_turn.cpp:191-220: Maneuver in 0G (#67) at difficulty 2 with NO artificial untrained floor!
    const total = getSkillTotal(rules, ch, 67);
    const res = total > 0 ? evaluateSkillCheck(total, 2) : { success: false };
    if (!res.success) {
      ch.status = 'FailedZeroG';
      state.log.push({ text: `${ch.name} loses footing in Zero-G! (-2 Hit, 1/4 Move)`, tone: 'hazard' });
    }
  }
  const wpn = getReadiedWeapon(ch, items);
  const wpnDef = wpn ? items.itemTypes[wpn.itemType] : null;
  let rof2: number;
  if (wpnDef) {
    rof2 = wpnDef.attacksPerTwoRounds || 2;
  } else if (c.unarmedAttacks && c.unarmedAttacks.length > 0 && c.unarmedAttacks[0].rof2 > 0) {
    rof2 = c.unarmedAttacks[0].rof2 + (c.unarmedAttacks[1]?.rof2 ?? 0);
  } else if (ch.careerId === 3) {
    // Warriors gain 2 unarmed attacks per round
    rof2 = 4;
  } else {
    rof2 = 2;
  }
  if (hasEffect(ch, EFFECT_DIZZY)) {
    rof2 = Math.max(1, Math.floor(rof2 / 2));
  }
  const attacks = Math.max(1, (rof2 + (state.round & 1)) >> 1);
  const moveMod = ch.side === 0 ? (state.partyMoveMod ?? 0) : 0;
  c.mpRemaining = Math.max(2, (recalcMovement(rules, ch, items) + moveMod) * 2);
  if ((state.isZeroG || hasReadiedJetpack(ch, items)) && ch.status === 'UsingJetpack') {
    c.mpRemaining += 8;
    c.jetpackBoostedRound = state.round;
  }
  c.attacksRemaining = attacks;
  c.hasActed = false;
  c.hasMoved = false;
  c.isGuarding = false;
  applyGasCloudHazard(state, c, items);
}

export function isUnitActive(ch: Character): boolean {
  return (
    ch.status !== 'Dead' &&
    ch.status !== 'Comatose' &&
    ch.status !== 'Unconscious' &&
    ch.status !== 'Dying' &&
    ch.status !== 'Poisoned' &&
    ch.status !== 'Fled'
  );
}

export function isCellPassable(
  state: CombatState,
  x: number,
  y: number,
  ignoreUid?: string,
  allowFlyCover = false,
  footprint?: Array<[number, number]>
): boolean {
  // T1-02 & T3-17 FIX: Strict bounds & multi-tile footprint occupancy check
  let fp = footprint;
  if (!fp && ignoreUid) {
    const self = state.combatants.find((u) => u.character.uid === ignoreUid);
    if (self) {
      fp = self.footprint && self.footprint.length > 0 ? self.footprint : getFootprintForIconDim(self.iconDim);
    }
  }
  const activeFootprint: Array<[number, number]> = fp && fp.length > 0 ? fp : [[0, 0]];

  for (const [fx, fy] of activeFootprint) {
    const cx = x + fx;
    const cy = y + fy;
    if (cx < 0 || cy < 0 || cx >= state.width || cy >= state.height) return false;
    const cell = state.terrain[cy][cx];
    if (cell === 'wall') return false;
    if (cell === 'cover' && !allowFlyCover) return false;
    const occupied = state.combatants.some((other) => {
      if (other.character.uid === ignoreUid || other.hasFled || !isUnitActive(other.character)) return false;
      const otherCells = getCombatantFootprintCells(other);
      return otherCells.some((oc) => oc.x === cx && oc.y === cy);
    });
    if (occupied) return false;
  }
  return true;
}

export function getMoveCost(fromX: number, fromY: number, toX: number, toY: number): number {
  const dx = Math.abs(toX - fromX);
  const dy = Math.abs(toY - fromY);
  const distSteps = Math.max(dx, dy);
  return dx > 0 && dy > 0 ? distSteps * 3 : distSteps * 2;
}

const STEP8_DIRS: ReadonlyArray<[number, number, number]> = [
  [0, -1, 2],
  [1, 0, 2],
  [0, 1, 2],
  [-1, 0, 2],
  [1, -1, 3],
  [1, 1, 3],
  [-1, 1, 3],
  [-1, -1, 3],
];

// Dijkstra shortest path respecting multi-room walls, doorways, cover, multi-tile footprints, and enemy occupancy
// (Allies can pass through each other in narrow corridors, but cannot end on an occupied cell.)
function computeMoveCosts(
  state: CombatState,
  c: Combatant,
  maxCost: number
): { costs: Map<string, number>; parents: Map<string, string> } {
  const costs = new Map<string, number>();
  const parents = new Map<string, string>();
  const allowFlyCover = c.character.status === 'UsingJetpack';
  const fp = c.footprint && c.footprint.length > 0 ? c.footprint : getFootprintForIconDim(c.iconDim);
  const hostileAt = new Set<string>();
  for (const other of state.combatants) {
    if (
      other.character.uid !== c.character.uid &&
      !other.hasFled &&
      isUnitActive(other.character) &&
      other.character.side !== c.character.side
    ) {
      for (const cell of getCombatantFootprintCells(other)) {
        hostileAt.add(`${cell.x},${cell.y}`);
      }
    }
  }

  const startKey = `${c.x},${c.y}`;
  costs.set(startKey, 0);
  // Small priority queue (max ~600 tiles, fast linear pop or bucketed array)
  const open: Array<{ x: number; y: number; cost: number }> = [{ x: c.x, y: c.y, cost: 0 }];

  while (open.length > 0) {
    let bestIdx = 0;
    for (let i = 1; i < open.length; i++) {
      if (open[i].cost < open[bestIdx].cost) bestIdx = i;
    }
    const cur = open[bestIdx];
    open[bestIdx] = open[open.length - 1];
    open.pop();

    const curKey = `${cur.x},${cur.y}`;
    if (cur.cost > (costs.get(curKey) ?? Infinity)) continue;

    for (const [dx, dy, stepCost] of STEP8_DIRS) {
      const nx = cur.x + dx;
      const ny = cur.y + dy;
      const nextCost = cur.cost + stepCost;
      if (nextCost > maxCost) continue;

      let stepValid = true;
      for (const [fx, fy] of fp) {
        const cx = nx + fx;
        const cy = ny + fy;
        if (cx < 0 || cy < 0 || cx >= state.width || cy >= state.height) {
          stepValid = false;
          break;
        }
        const cell = state.terrain[cy][cx];
        if (cell === 'wall' || (cell === 'cover' && !allowFlyCover) || hostileAt.has(`${cx},${cy}`)) {
          stepValid = false;
          break;
        }
        // Prevent diagonal corner-cutting through solid room walls / doorjambs
        if (dx !== 0 && dy !== 0) {
          const adj1 = state.terrain[cur.y + fy]?.[nx + fx];
          const adj2 = state.terrain[ny + fy]?.[cur.x + fx];
          if (adj1 === 'wall' || adj2 === 'wall') {
            stepValid = false;
            break;
          }
        }
      }
      if (!stepValid) continue;

      const nKey = `${nx},${ny}`;
      if (nextCost < (costs.get(nKey) ?? Infinity)) {
        costs.set(nKey, nextCost);
        parents.set(nKey, curKey);
        open.push({ x: nx, y: ny, cost: nextCost });
      }
    }
  }

  return { costs, parents };
}

export function getReachableCells(state: CombatState, c: Combatant): Set<string> {
  const out = new Set<string>();
  if (c.mpRemaining < 2) return out;
  const allowFlyCover = c.character.status === 'UsingJetpack';
  const fp = c.footprint && c.footprint.length > 0 ? c.footprint : getFootprintForIconDim(c.iconDim);
  const { costs } = computeMoveCosts(state, c, c.mpRemaining);
  for (const [key, cost] of costs.entries()) {
    if (cost <= 0 || cost > c.mpRemaining) continue;
    const [x, y] = key.split(',').map(Number);
    if (isCellPassable(state, x, y, c.character.uid, allowFlyCover, fp)) {
      out.add(key);
    }
  }
  return out;
}

function findBestFootprintEngagement(
  state: CombatState,
  attacker: Combatant,
  defender: Combatant,
  wr: number
): {
  ax: number;
  ay: number;
  dx: number;
  dy: number;
  dist: number;
  los: { blocked: boolean; hasCover: boolean; hitChaff: boolean; hitMist: boolean };
} {
  const aCells = getCombatantFootprintCells(attacker);
  const dCells = getCombatantFootprintCells(defender);
  let bestValid: {
    ax: number;
    ay: number;
    dx: number;
    dy: number;
    dist: number;
    los: { blocked: boolean; hasCover: boolean; hitChaff: boolean; hitMist: boolean };
  } | null = null;
  let closestAny: {
    ax: number;
    ay: number;
    dx: number;
    dy: number;
    dist: number;
    los: { blocked: boolean; hasCover: boolean; hitChaff: boolean; hitMist: boolean };
  } | null = null;

  for (const ac of aCells) {
    for (const dc of dCells) {
      const dist = Math.hypot(dc.x - ac.x, dc.y - ac.y);
      const los = traceLineOfSight(state, ac.x, ac.y, dc.x, dc.y);
      if (!closestAny || dist < closestAny.dist) {
        closestAny = { ax: ac.x, ay: ac.y, dx: dc.x, dy: dc.y, dist, los };
      }
      if (!los.blocked && dist <= wr + 0.5) {
        if (!bestValid || dist < bestValid.dist) {
          bestValid = { ax: ac.x, ay: ac.y, dx: dc.x, dy: dc.y, dist, los };
        }
      }
    }
  }
  return (
    bestValid ??
    closestAny ?? {
      ax: attacker.x,
      ay: attacker.y,
      dx: defender.x,
      dy: defender.y,
      dist: Math.hypot(defender.x - attacker.x, defender.y - attacker.y),
      los: traceLineOfSight(state, attacker.x, attacker.y, defender.x, defender.y),
    }
  );
}

export interface TargetPreview {
  canAttack: boolean;
  reason?: 'out_of_range' | 'los_blocked' | 'no_attacks' | 'no_ammo';
  distance: number;
  weaponRange: number;
  hitChancePct: number;
}

function isRangedOutOfAmmo(wpn: ItemTemplate | null, wpnDef: ItemTypeDef | null): boolean {
  if (!wpn || !wpnDef) return false;
  const wcls = wpnDef.weaponClassOrArmor ?? 0;
  if (wcls <= 0) return false;
  return (wpn.ammoClip || wpnDef.isConsumable) && wpn.quantity <= 0;
}

export function previewAttack(
  rules: RulesData,
  items: ItemsData,
  state: CombatState,
  attacker: Combatant,
  defender: Combatant
): TargetPreview {
  const ch = attacker.character;
  const tgt = defender.character;
  const wpn = getReadiedWeapon(ch, items);
  const wpnDef = wpn ? items.itemTypes[wpn.itemType] : null;
  const wcls = wpnDef?.weaponClassOrArmor ?? 0;
  const wr = getWeaponRange(ch, items);
  const eng = findBestFootprintEngagement(state, attacker, defender, wr);
  const dist = eng.dist;
  if (attacker.attacksRemaining <= 0) {
    return { canAttack: false, reason: 'no_attacks', distance: Math.ceil(dist), weaponRange: wr, hitChancePct: 0 };
  }
  if (isRangedOutOfAmmo(wpn, wpnDef)) {
    return { canAttack: false, reason: 'no_ammo', distance: Math.ceil(dist), weaponRange: wr, hitChancePct: 0 };
  }
  if (dist > wr + 0.5) {
    return { canAttack: false, reason: 'out_of_range', distance: Math.ceil(dist), weaponRange: wr, hitChancePct: 0 };
  }
  const los = eng.los;
  if (los.blocked) {
    return { canAttack: false, reason: 'los_blocked', distance: Math.ceil(dist), weaponRange: wr, hitChancePct: 0 };
  }
  const rear = isRearAttack(attacker, defender);
  let targetAC = computeDerivedAC(rules, items, tgt, rear);
  if (wr > 1) {
    if (dist > (3 * wr) / 4) targetAC += 5;
    else if (dist > wr / 2) targetAC += 2;
  }
  if (los.hasCover) targetAC += 2;
  const atkBonus = computeAttackBonus(rules, items, ch, state.tacticsSides[ch.side]);
  const diffMod =
    ch.side === 0
      ? DIFFICULTY_HIT_MODS[state.difficulty ?? 2] + (state.partyHitMod ?? 0)
      : (state.enemyHitMod ?? 0);
  const blindPen = hasEffect(ch, EFFECT_BLIND) ? -4 : 0;
  const needed = targetAC - (atkBonus + diffMod + blindPen);
  // Roll 1 always misses, roll 20 always hits -> 5%..95%
  const rawPct = Math.round(((21 - needed) / 20) * 100);
  const hitChancePct = Math.max(5, Math.min(95, rawPct));
  return { canAttack: true, distance: Math.ceil(dist), weaponRange: wr, hitChancePct };
}

export function checkGuardOpportunityAttacks(
  rules: RulesData,
  items: ItemsData,
  state: CombatState,
  mover: Combatant
): GuardReactionResult[] {
  const reactions: GuardReactionResult[] = [];
  if (mover.hasFled || !isUnitActive(mover.character) || state.outcome !== 'ongoing') return reactions;

  for (const guard of state.combatants) {
    if (mover.hasFled || !isUnitActive(mover.character) || state.outcome !== 'ongoing') break;
    if (!guard.isGuarding) continue;
    if (guard.character.side === mover.character.side) continue;
    if (guard.hasFled || !isUnitActive(guard.character)) continue;
    if (guard.attacksRemaining <= 0) continue;
    if (hasEffect(guard.character, EFFECT_HELPLESS) || hasEffect(guard.character, EFFECT_STUNNED)) continue;

    const preview = previewAttack(rules, items, state, guard, mover);
    if (!preview.canAttack) continue;

    guard.isGuarding = false;
    state.log.push({
      text: `GUARD REACTION! ${guard.character.name} takes a free reaction shot at ${mover.character.name}!`,
      tone: 'hazard',
    });
    const res = performAttack(rules, items, state, guard, mover, true);
    reactions.push({
      guardUid: guard.character.uid,
      targetUid: mover.character.uid,
      guardX: guard.x,
      guardY: guard.y,
      hit: res.hit,
      damage: res.damage,
      soundCmd: res.soundCmd,
      attackKind: res.attackKind,
    });
  }

  if (!isUnitActive(mover.character) || hasEffect(mover.character, EFFECT_HELPLESS)) {
    mover.mpRemaining = 0;
  }
  state.lastGuardReactions = reactions;
  return reactions;
}

export function moveCombatant(
  state: CombatState,
  c: Combatant,
  tx: number,
  ty: number,
  rules?: RulesData,
  items?: ItemsData
): boolean {
  const allowFlyCover = c.character.status === 'UsingJetpack';
  const fp = c.footprint && c.footprint.length > 0 ? c.footprint : getFootprintForIconDim(c.iconDim);
  if (!isCellPassable(state, tx, ty, c.character.uid, allowFlyCover, fp)) return false;
  const { costs } = computeMoveCosts(state, c, c.mpRemaining);
  const pathCost = costs.get(`${tx},${ty}`);
  if (pathCost === undefined || pathCost <= 0 || pathCost > c.mpRemaining) return false;
  const angle = Math.atan2(ty - c.y, tx - c.x);
  c.facing = (Math.round((angle * 4) / Math.PI) + 2 + 8) % 8;
  c.x = tx;
  c.y = ty;
  c.mpRemaining -= pathCost;
  c.hasMoved = true;
  if (rules && items) {
    checkGuardOpportunityAttacks(rules, items, state, c);
    applyGasCloudHazard(state, c, items);
  }
  return true;
}

export function tryStepOrBumpAttack(
  rules: RulesData,
  items: ItemsData,
  state: CombatState,
  actor: Combatant,
  dx: number,
  dy: number
): StepOrBumpResult {
  if (!isUnitActive(actor.character) || state.outcome !== 'ongoing') {
    return { action: 'blocked', guardReactions: [] };
  }
  const tx = actor.x + dx;
  const ty = actor.y + dy;
  if (dx !== 0 || dy !== 0) {
    actor.facing = vectorToFacing8(dx, dy, actor.facing);
  }

  // Check if any shifted footprint tile bumps an active enemy (combat_move.cpp Bump ovl6 +0x124D)
  const fp = actor.footprint && actor.footprint.length > 0 ? actor.footprint : getFootprintForIconDim(actor.iconDim);
  let bumpedEnemy: Combatant | undefined;
  for (const [fx, fy] of fp) {
    const hitUnit = getCombatantAt(state, tx + fx, ty + fy);
    if (hitUnit && hitUnit.character.uid !== actor.character.uid && hitUnit.character.side !== actor.character.side) {
      bumpedEnemy = hitUnit;
      break;
    }
  }

  if (bumpedEnemy) {
    if (actor.character.status === 'Sprinting' || actor.attacksRemaining <= 0) {
      state.log.push({
        text: `${actor.character.name} cannot bump-attack right now.`,
        tone: 'info',
      });
      return { action: 'blocked', guardReactions: [] };
    }
    const attackResult = performAttack(rules, items, state, actor, bumpedEnemy);
    return {
      action: 'attack',
      targetUid: bumpedEnemy.character.uid,
      targetX: bumpedEnemy.x,
      targetY: bumpedEnemy.y,
      attackResult,
      guardReactions: [],
    };
  }

  const fromX = actor.x;
  const fromY = actor.y;
  if (!moveCombatant(state, actor, tx, ty)) {
    return { action: 'blocked', guardReactions: [] };
  }
  const guardReactions = checkGuardOpportunityAttacks(rules, items, state, actor);
  applyGasCloudHazard(state, actor, items);
  return {
    action: 'move',
    movedFrom: { x: fromX, y: fromY },
    movedTo: { x: actor.x, y: actor.y },
    guardReactions,
  };
}

function shatterCoverInBlast(state: CombatState, cx: number, cy: number, radius = 1): number {
  let shattered = 0;
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      const x = cx + dx;
      const y = cy + dy;
      if (x <= 0 || y <= 0 || x >= state.width - 1 || y >= state.height - 1) continue;
      if (state.terrain[y][x] === 'cover' && rollDice(1, 4) === 1) {
        state.terrain[y][x] = 'open';
        shattered++;
      }
    }
  }
  if (shattered > 0) {
    state.log.push({ text: 'Cover shattered by blast!', tone: 'hazard' });
  }
  return shattered;
}

function applyGasCloudHazard(state: CombatState, target: Combatant, items?: ItemsData): void {
  if (target.hasFled || !isUnitActive(target.character) || state.outcome !== 'ongoing') return;
  const targetCells = getCombatantFootprintCells(target);
  const inGas = state.clouds.some(
    (cl) =>
      cl.kind === 'gas' &&
      targetCells.some((tc) => Math.abs(tc.x - cl.x) <= cl.radius && Math.abs(tc.y - cl.y) <= cl.radius)
  );
  if (!inGas) return;

  if (hasEffect(target.character, EFFECT_IMMUNE_GAS) || hasEffect(target.character, EFFECT_ALLY_COVER)) {
    state.log.push({
      text: `${target.character.name} is IMMUNE to toxic gas!`,
      tone: 'info',
    });
    return;
  }

  if (hasBreathingMask(target.character, items)) {
    state.log.push({
      text: `${target.character.name}'s Breathing Mask filters out the toxic gas.`,
      tone: 'info',
    });
    return;
  }

  const save = rollSavingThrow(target.character.saves[1] ?? 14, 0, hasEffect(target.character, EFFECT_BLIND));
  if (!save.success) {
    const wasActive = isUnitActive(target.character);
    target.character.hpCurrent = 0;
    target.character.status = 'Poisoned';
    target.mpRemaining = 0;
    target.attacksRemaining = 0;
    state.log.push({
      text: `${target.character.name} inhales toxic GAS and is POISONED!`,
      tone: 'hazard',
    });
    if (wasActive && !isUnitActive(target.character) && target.character.side === 1) {
      collectDefeatedEnemyLoot(state, target);
    }
    checkCombatOutcome(state);
  }
}

function collectDefeatedEnemyLoot(state: CombatState, target: Combatant): void {
  // Exact OG combat_after.cpp:211 / postcbt.pas:113:
  // Only spawned monsters (cb[0x0F] === 1 / isMonster === true) on hostile side (side === 1)
  // award XP, credits, and dropped gear. Party members turned hostile (isMonster === false)
  // NEVER drop/clone their gear, credits, or XP!
  if (!target.isMonster) return;
  const tgt = target.character;
  if (tgt.side !== 1) return;
  state.xpEarned += Math.max(45, tgt.xpAward ?? 75);
  state.creditsEarned += Math.max(20, tgt.credits ?? 0);
  for (const it of tgt.inventory) {
    // Original Gold Box xp_total() (ovl5 +0x005B): skip items flagged 0x40 (notTreasure)
    if (it.notTreasure || (it.flags & 0x40) !== 0) continue;
    if (!it.name || it.name.trim().length === 0) continue;
    state.lootItems.push({
      ...it,
      displayName: undefined,
      readied: false,
      flags: it.flags & 0x7f,
      quantity: it.ammoClip ? Math.max(20, Math.min(100, it.quantity || 40)) : Math.max(1, it.quantity || 1),
    });
  }
}

function hasAdjacentAllyThreatening(state: CombatState, attacker: Combatant, defender: Combatant): boolean {
  const dCells = getCombatantFootprintCells(defender);
  for (const ally of state.combatants) {
    if (ally === attacker || ally.character.uid === attacker.character.uid) continue;
    if (ally.character.side !== attacker.character.side || ally.hasFled || !isUnitActive(ally.character)) continue;
    if (hasEffect(ally.character, EFFECT_HELPLESS) || hasEffect(ally.character, EFFECT_STUNNED)) continue;
    const aCells = getCombatantFootprintCells(ally);
    for (const ac of aCells) {
      for (const dc of dCells) {
        if (Math.max(Math.abs(ac.x - dc.x), Math.abs(ac.y - dc.y)) <= 1) {
          return true;
        }
      }
    }
  }
  return false;
}

function tryBackstabCheck(
  rules: RulesData,
  state: CombatState,
  attacker: Combatant,
  defender: Combatant,
  isRear: boolean
): boolean {
  if ((defender.iconDim ?? 1) !== 1) return false;
  if (!isRear && !hasAdjacentAllyThreatening(state, attacker, defender)) return false;
  const ch = attacker.character;
  const diff = ch.careerId === 5 ? 1 : 2;
  // Check Move Silently (62), Shadowing (81), Distract (78), and legacy ID 60 if trained
  const stealthSkillIds = [62, 81, 78, 60];
  for (const sid of stealthSkillIds) {
    if ((ch.skills[sid] ?? 0) <= 0) continue;
    const total = getSkillTotal(rules, ch, sid);
    if (evaluateSkillCheck(total, diff).success) {
      return true;
    }
  }
  return false;
}

export function performAttack(
  rules: RulesData,
  items: ItemsData,
  state: CombatState,
  attacker: Combatant,
  defender: Combatant,
  isGuardReaction = false
): AttackResult {
  const ch = attacker.character;
  const tgt = defender.character;
  const wpn = getReadiedWeapon(ch, items);
  const wpnDef = wpn ? items.itemTypes[wpn.itemType] : null;
  const wr = getWeaponRange(ch, items);
  const wcls = wpnDef?.weaponClassOrArmor ?? 0;
  const eng = findBestFootprintEngagement(state, attacker, defender, wr);
  const dist = eng.dist;

  // Pick authentic SFX command + visual animation kind strictly matching equipped weapon class
  let soundCmd = 7;
  let attackKind: AttackVisualKind = wpn && wpnDef ? 'melee' : 'unarmed';
  if (wpnDef && wcls !== 0) {
    if (wcls === 3) {
      soundCmd = 14;
      attackKind = 'laser';
    } else if (wcls === 2 || wcls === 7) {
      soundCmd = 16;
      attackKind = 'rocket';
    } else if (wcls === 9) {
      soundCmd = 11;
      attackKind = 'plasma';
    } else if (wcls === 4) {
      soundCmd = 18;
      attackKind = 'microwave';
    } else if (wcls === 5) {
      soundCmd = 13;
      attackKind = 'heat';
    } else if (wcls === 6) {
      soundCmd = 6;
      attackKind = 'sonic';
    } else {
      soundCmd = 12;
      attackKind = 'bolt';
    }
  }
  const weaponName = wpn?.name ?? 'unarmed';

  if (isRangedOutOfAmmo(wpn, wpnDef)) {
    state.log.push({ text: `${ch.name}: ${weaponName} is out of ammo!`, tone: 'miss' });
    return { hit: false, damage: 0, soundCmd: 9, attackKind, weaponName };
  }

  if (dist > wr + 0.5) {
    state.log.push({ text: `${ch.name}: Target out of range (${Math.ceil(dist)} > ${wr}).`, tone: 'miss' });
    return { hit: false, damage: 0, soundCmd: 9, attackKind, weaponName };
  }

  const los = eng.los;
  if (los.blocked) {
    state.log.push({ text: `${ch.name}: Line of sight blocked!`, tone: 'miss' });
    return { hit: false, damage: 0, soundCmd: 9, attackKind, weaponName };
  }

  // Consume ammo if ranged/consumable; remove depleted consumable/thrown weapon from inventory
  // Exact OG combat_attack.cpp:884-891: ammo and attack action are consumed even if deflected by Chaff/Mist!
  if (wpn && wcls > 0 && (wpn.ammoClip || wpnDef?.isConsumable)) {
    wpn.quantity = Math.max(0, wpn.quantity - 1);
    if (wpn.quantity <= 0 && (wpnDef?.isConsumable || wcls === 8)) {
      const invIdx = ch.inventory.indexOf(wpn);
      if (invIdx >= 0) ch.inventory.splice(invIdx, 1);
    }
  }

  // Weapon vs cloud defenses (consumes attack + ammo just like OG combat_attack.cpp:884-891)
  if ((wcls === 2 || wcls === 7) && los.hitChaff) {
    attacker.attacksRemaining = Math.max(0, attacker.attacksRemaining - 1);
    attacker.hasActed = true;
    state.log.push({ text: `${ch.name}'s rocket is deflected by Chaff!`, tone: 'miss' });
    return { hit: false, damage: 0, soundCmd: 9, attackKind, weaponName };
  }
  if (wcls === 3 && los.hitMist) {
    attacker.attacksRemaining = Math.max(0, attacker.attacksRemaining - 1);
    attacker.hasActed = true;
    state.log.push({ text: `${ch.name}'s laser disperses in Aerosol Mist!`, tone: 'miss' });
    return { hit: false, damage: 0, soundCmd: 9, attackKind, weaponName };
  }

  const rear = isRearAttack(attacker, defender);
  defender.targetedCountThisRound = (defender.targetedCountThisRound ?? 0) + 1;
  let targetAC = computeDerivedAC(rules, items, tgt, rear);
  // Range band penalties (+0 short, +2 medium, +5 long)
  if (wr > 1) {
    if (dist > (3 * wr) / 4) targetAC += 5;
    else if (dist > wr / 2) targetAC += 2;
  }
  if (los.hasCover) targetAC += 2;
  // OG combat_attack.cpp:995-1002: ranged Guard opportunity shot adds +5 to target AC (-5 to shooter)
  if (isGuardReaction && wr > 1) targetAC += 5;

  const atkBonus = computeAttackBonus(rules, items, ch, state.tacticsSides[ch.side]);
  const diffMod =
    ch.side === 0
      ? DIFFICULTY_HIT_MODS[state.difficulty ?? 2] + (state.partyHitMod ?? 0)
      : (state.enemyHitMod ?? 0);
  const roll = rollDice(1, 20);
  const blindPen = hasEffect(ch, EFFECT_BLIND) ? -4 : 0;
  const hit =
    hasEffect(tgt, EFFECT_HELPLESS) ||
    (roll !== 1 && (roll === 20 || roll + atkBonus + diffMod + blindPen >= targetAC));

  attacker.attacksRemaining = Math.max(0, attacker.attacksRemaining - 1);
  attacker.hasActed = true;

  // Exact OG combat_area.cpp:80-135, 282: Heavy explosive weapons (Rocket Launcher / Plasma Thrower)
  // shatter cover, splash adjacent units in a 1-tile radius, end the turn, and UNREADY after firing!
  if (wcls === 7 || wcls === 9) {
    shatterCoverInBlast(state, eng.dx, eng.dy, 1);
    attacker.attacksRemaining = 0;
    if (wpn) wpn.readied = false;
    const splashDice = Math.max(1, wpnDef?.diceCount ?? 3);
    const splashSides = Math.max(4, wpnDef?.diceSides ?? 6);
    for (const nearby of state.combatants) {
      if (nearby === defender || !isUnitActive(nearby.character)) continue;
      if (Math.max(Math.abs(nearby.x - defender.x), Math.abs(nearby.y - defender.y)) <= 1) {
        const sdmg = Math.max(1, Math.floor(rollDice(splashDice, splashSides) / 2));
        applyDamage(nearby.character, sdmg);
        state.log.push({
          text: `${weaponName} blast splashes ${nearby.character.name} for ${sdmg} dmg!`,
          tone: 'hazard',
        });
      }
    }
  }

  if (!hit) {
    const missAction =
      attackKind === 'unarmed'
        ? `swings unarmed at ${tgt.name}`
        : attackKind === 'melee'
          ? `strikes with ${weaponName} at ${tgt.name}`
          : `fires ${weaponName} at ${tgt.name}`;
    state.log.push({
      text: `${ch.name} ${missAction} — MISS!`,
      tone: 'miss',
    });
    return { hit: false, damage: 0, soundCmd: 9, attackKind, weaponName };
  }

  // Sonic Stunner (itemType === 15): 0 HP damage, Save vs Stun or STUNNED for 1d4+4 rounds
  if (wpn?.itemType === 15) {
    if (hasEffect(tgt, EFFECT_IMMUNE_STUN) || hasEffect(tgt, EFFECT_ALLY_COVER)) {
      state.log.push({ text: `${tgt.name} is IMMUNE to ${weaponName}!`, tone: 'miss' });
      return { hit: true, damage: 0, soundCmd: 9, attackKind, weaponName };
    }
    const save = rollSavingThrow(tgt.saves[0] ?? 14, 0, hasEffect(tgt, EFFECT_BLIND));
    if (!save.success) {
      const dur = rollDice(1, 4) + 4;
      addOrExtendEffect(tgt, EFFECT_STUNNED, dur);
      state.log.push({
        text: `${ch.name} zaps ${tgt.name} with ${weaponName} — STUNNED for ${dur} rounds!`,
        tone: 'hazard',
      });
    } else {
      state.log.push({
        text: `${ch.name} hits ${tgt.name} with ${weaponName}, but ${tgt.name} resists the stun!`,
        tone: 'info',
      });
    }
    return { hit: true, damage: 0, soundCmd, attackKind, weaponName };
  }

  // MON0SPC Weapon-class immunities on defender (combat_turn.cpp:696-705)
  const immuneToWeapon =
    (wcls === 4 && hasEffect(tgt, EFFECT_IMMUNE_MICROWAVE)) ||
    ((wcls === 2 || wcls === 7) && hasEffect(tgt, EFFECT_IMMUNE_ROCKET)) ||
    ((wcls === 5 || wcls === 9) && hasEffect(tgt, EFFECT_IMMUNE_HEAT_PLASMA)) ||
    (wcls === 3 && hasEffect(tgt, EFFECT_IMMUNE_LASER));
  if (immuneToWeapon) {
    state.log.push({ text: `${tgt.name} is IMMUNE to ${weaponName}!`, tone: 'miss' });
    return { hit: true, damage: 0, soundCmd: 9, attackKind, weaponName };
  }

  // Microwave Gun (wcls === 4): blocked completely by any readied armor (combat_attack.cpp:1037-1039)
  if (wcls === 4 && getReadiedArmor(tgt, items) !== null) {
    state.log.push({ text: `${tgt.name}'s armor blocks the microwave beam!`, tone: 'miss' });
    return { hit: true, damage: 0, soundCmd: 9, attackKind, weaponName };
  }

  // Rocket Counter-Gear (combat_attack.cpp:1030-1034):
  // Readied Battle Armor w/ Fields = 75% cancel; Readied Personal ECM = 50% cancel
  if (wcls === 2 || wcls === 7) {
    if (hasFieldArmor(items, tgt) && rollDice(1, 100) <= 75) {
      state.log.push({
        text: `${tgt.name}'s Battle Armor w/ Fields intercepts ${ch.name}'s rocket!`,
        tone: 'miss',
      });
      return { hit: false, damage: 0, soundCmd: 9, attackKind, weaponName };
    }
    if (hasPersonalEcm(tgt, items) && rollDice(1, 100) <= 50) {
      state.log.push({
        text: `${tgt.name}'s Personal ECM scrambles ${ch.name}'s rocket!`,
        tone: 'miss',
      });
      return { hit: false, damage: 0, soundCmd: 9, attackKind, weaponName };
    }
  }

  // MON0SPC 0x19: 50% bolt-dodge on needle/bolt projectile attacks (combat_turn.cpp:714)
  if (
    hasEffect(tgt, EFFECT_BOLT_DODGE) &&
    dist > 1 &&
    wcls === 1 &&
    rollDice(1, 100) <= 50
  ) {
    state.log.push({ text: `${tgt.name} dodges ${ch.name}'s ${weaponName} bolt!`, tone: 'miss' });
    return { hit: false, damage: 0, soundCmd: 9, attackKind, weaponName };
  }

  // Direct rocket impacts also have a 25% chance to shatter adjacent cover
  if (wcls === 2) {
    shatterCoverInBlast(state, eng.dx, eng.dy, 1);
  }

  // Damage roll (equipped weapon OR monster unarmed[0..1] / Desert Runner 1d3+1 / standard 1d4)
  let dmg: number;
  if (wpnDef) {
    dmg =
      rollDice(Math.max(1, wpnDef.diceCount), Math.max(2, wpnDef.diceSides)) +
      wpnDef.damageBonus +
      (wpn?.plus ?? 0);
  } else if (attacker.unarmedAttacks && attacker.unarmedAttacks.length > 0 && attacker.unarmedAttacks[0].dice > 0) {
    const useSecond =
      attacker.unarmedAttacks.length > 1 &&
      attacker.unarmedAttacks[1].rolls > 0 &&
      attacker.unarmedAttacks[1].dice > 0 &&
      attacker.attacksRemaining === 0;
    const ua = useSecond ? attacker.unarmedAttacks[1] : attacker.unarmedAttacks[0];
    dmg = rollDice(Math.max(1, ua.rolls), Math.max(2, ua.dice)) + ua.bonus;
  } else if (ch.raceId === 6) {
    // Desert Runner natural unarmed override: 1d3+1
    dmg = rollDice(1, 3) + 1;
  } else if (ch.careerId === 3) {
    // OG sheet.cpp:133-135: Warrior unarmed = 1d3
    dmg = rollDice(1, 3);
  } else {
    // OG sheet.cpp:133-135: non-Warrior unarmed = 1d2
    dmg = rollDice(1, 2);
  }

  if (wcls === 0) {
    dmg += abilityLookup(rules.abilityTables.strDamageAdj, ch.abilities[0]);
  }

  // Warrior Specialization Damage Bonus (sheet.cpp:138-139, all non-Sonic Stunner weapons)
  if (wpn && wpn.itemType !== 15) {
    const specCount = ch.weaponSpecializations.filter((t) => t === wpn.itemType).length;
    dmg += specCount;
  }

  dmg = Math.max(1, dmg);

  // Backstab (combat_attack.cpp:915-922, 969-992): melee vs flanked small unit + stealth skill check
  let isBackstab = false;
  if (wcls === 0 && tryBackstabCheck(rules, state, attacker, defender, rear)) {
    const backstabMult = ch.careerId === 5 ? Math.max(2, Math.floor((ch.level + 7) / 4)) : 2;
    dmg = Math.max(1, dmg * backstabMult);
    isBackstab = true;
  }

  // MON0SPC Resists: 0x1A halves ranged damage, 0x1B halves melee damage
  if (wcls > 0 && dist > 1 && hasEffect(tgt, EFFECT_RESIST_RANGED)) {
    dmg = Math.max(1, Math.floor(dmg / 2));
  }
  if (wcls === 0 && hasEffect(tgt, EFFECT_RESIST_MELEE)) {
    dmg = Math.max(1, Math.floor(dmg / 2));
  }

  // Effect 0x03 (Allied NPC cover): cap single-hit damage on isCompanion allies so they cannot be killed outright
  if (hasEffect(tgt, EFFECT_ALLY_COVER) && tgt.isCompanion && dmg > tgt.hpCurrent) {
    dmg = Math.max(0, tgt.hpCurrent);
  }

  const wasActive = isUnitActive(tgt);
  const dmgNote = applyDamage(tgt, dmg);
  state.log.push({
    text: `${isBackstab ? 'BACKSTAB! ' : ''}${ch.name} ${attackKind === 'melee' ? 'slashes' : 'hits'} ${tgt.name} with ${weaponName} for ${dmgNote}!`,
    tone: 'hit',
  });

  // Monster on-hit procs (combat_turn.cpp:606-630): 0x1C -> DIZZY, 0x1E -> Poisoned
  if (ch.side === 1 && dmg > 0 && isUnitActive(tgt) && !hasEffect(tgt, EFFECT_ALLY_COVER)) {
    if (hasEffect(ch, EFFECT_PROC_DIZZY)) {
      const fx = ch.effects.find((e) => e.effectId === EFFECT_PROC_DIZZY);
      const save = rollSavingThrow(tgt.saves[1] ?? 14, fx?.strength ?? 0, hasEffect(tgt, EFFECT_BLIND));
      if (!save.success) {
        addOrExtendEffect(tgt, EFFECT_DIZZY, 0);
        state.log.push({
          text: `${tgt.name} is overcome with DIZZINESS! (1/2 Move & ROF)`,
          tone: 'hazard',
        });
      }
    }
    if (hasEffect(ch, EFFECT_PROC_POISON)) {
      const fx = ch.effects.find((e) => e.effectId === EFFECT_PROC_POISON);
      const save = rollSavingThrow(tgt.saves[1] ?? 14, fx?.strength ?? 0, hasEffect(tgt, EFFECT_BLIND));
      if (!save.success) {
        tgt.hpCurrent = 0;
        tgt.status = 'Poisoned';
        defender.mpRemaining = 0;
        defender.attacksRemaining = 0;
        state.log.push({
          text: `${tgt.name} is POISONED by ${ch.name} and collapses!`,
          tone: 'hazard',
        });
      }
    }
  }

  if (wasActive && !isUnitActive(tgt)) {
    collectDefeatedEnemyLoot(state, defender);
  }

  checkCombatOutcome(state);
  return { hit: true, damage: dmg, soundCmd, attackKind, weaponName };
}

export interface GrenadeAffectedUnit {
  uid: string;
  x: number;
  y: number;
  label: string;
  color: string;
  affected: boolean;
}

export interface GrenadeThrowResult {
  soundCmd: number;
  thrown: boolean;
  aimedX: number;
  aimedY: number;
  landX: number;
  landY: number;
  scattered: boolean;
  interceptedByChaff: boolean;
  affectedUnits: GrenadeAffectedUnit[];
}

export interface ActiveDebuffBadge {
  key: 'blind' | 'stun' | 'dizzy' | 'scared' | 'helpless' | 'poison' | 'zerog';
  label: string;
  color: string;
  bgColor: number;
  strokeColor: number;
  rounds?: number;
}

export function getCombatantCallsignMap(state: CombatState): Map<string, string> {
  const used = new Set<string>();
  for (const c of state.combatants) {
    if (c.callsign) used.add(c.callsign);
  }
  let partyIdx = 1;
  let allyIdx = 1;
  let enemyIdx = 1;
  const out = new Map<string, string>();
  for (const c of state.combatants) {
    if (!c.callsign) {
      let tag = '';
      if (c.character.side === 1) {
        while (used.has(`E${enemyIdx}`)) enemyIdx++;
        tag = `E${enemyIdx++}`;
      } else if (c.character.isCompanion || c.character.isNpc) {
        while (used.has(`A${allyIdx}`)) allyIdx++;
        tag = `A${allyIdx++}`;
      } else {
        while (used.has(`P${partyIdx}`)) partyIdx++;
        tag = `P${partyIdx++}`;
      }
      c.callsign = tag;
      used.add(tag);
    }
    out.set(c.character.uid, c.callsign);
  }
  return out;
}

export function getActiveDebuffBadges(ch: Character): ActiveDebuffBadge[] {
  const out: ActiveDebuffBadge[] = [];
  const blindEff = ch.effects.find((e) => e.effectId === EFFECT_BLIND);
  if (blindEff) {
    const r = blindEff.duration > 0 ? blindEff.duration : undefined;
    out.push({
      key: 'blind',
      label: r ? `✦BLIND(${r})` : '✦BLIND',
      color: '#fde047',
      bgColor: 0x422006,
      strokeColor: 0xfacc15,
      rounds: r,
    });
  }
  const stunEff = ch.effects.find((e) => e.effectId === EFFECT_STUNNED);
  if (stunEff) {
    const r = stunEff.duration > 0 ? stunEff.duration : undefined;
    out.push({
      key: 'stun',
      label: r ? `⚡STUN(${r})` : '⚡STUN',
      color: '#e9d5ff',
      bgColor: 0x3b0764,
      strokeColor: 0xc084fc,
      rounds: r,
    });
  }
  const dizzyEff = ch.effects.find((e) => e.effectId === EFFECT_DIZZY);
  if (dizzyEff) {
    const r = dizzyEff.duration > 0 ? dizzyEff.duration : undefined;
    out.push({
      key: 'dizzy',
      label: r ? `◎DIZZY(${r})` : '◎DIZZY',
      color: '#bae6fd',
      bgColor: 0x082f49,
      strokeColor: 0x38bdf8,
      rounds: r,
    });
  }
  const scaredEff = ch.effects.find((e) => e.effectId === EFFECT_SCARED);
  if (scaredEff) {
    const r = scaredEff.duration > 0 ? scaredEff.duration : undefined;
    out.push({
      key: 'scared',
      label: r ? `⚠SCARED(${r})` : '⚠SCARED',
      color: '#fecdd3',
      bgColor: 0x4c0519,
      strokeColor: 0xfb7185,
      rounds: r,
    });
  }
  const helplessEff = ch.effects.find((e) => e.effectId === EFFECT_HELPLESS);
  if (helplessEff) {
    out.push({
      key: 'helpless',
      label: '✖HELPLESS',
      color: '#fecaca',
      bgColor: 0x450a0a,
      strokeColor: 0xf87171,
    });
  }
  if (ch.status === 'Poisoned') {
    out.push({
      key: 'poison',
      label: '☠POISON',
      color: '#bbf7d0',
      bgColor: 0x052e16,
      strokeColor: 0x4ade80,
    });
  } else if (ch.status === 'FailedZeroG') {
    out.push({
      key: 'zerog',
      label: '0G-SLIP',
      color: '#a5f3fc',
      bgColor: 0x083344,
      strokeColor: 0x22d3ee,
    });
  }
  return out;
}

export function throwGrenadeArea(
  state: CombatState,
  attacker: Combatant,
  tx: number,
  ty: number,
  kind: GrenadeKind,
  items?: ItemsData
): GrenadeThrowResult {
  // T1-02 & T2-10 FIX: Strict bounds check on arena blast cells
  const aimedX = clamp(tx, 0, state.width - 1);
  const aimedY = clamp(ty, 0, state.height - 1);
  let cx = aimedX;
  let cy = aimedY;
  const affectedUnits: GrenadeAffectedUnit[] = [];

  // Finite grenade inventory check when items data is supplied
  let invIdx = -1;
  if (items) {
    invIdx = attacker.character.inventory.findIndex(
      (it) => matchesGrenadeKind(it, kind, items) && it.quantity > 0
    );
    if (attacker.character.side === 0 && invIdx < 0) {
      state.log.push({
        text: `${attacker.character.name} has no ${kind} grenades!`,
        tone: 'miss',
      });
      return {
        soundCmd: 9,
        thrown: false,
        aimedX,
        aimedY,
        landX: aimedX,
        landY: aimedY,
        scattered: false,
        interceptedByChaff: false,
        affectedUnits,
      };
    }
  }

  // Enforce max throw range (launcher = 12, else clamp(floor(STR/2)+2, 4, 12))
  const maxRange = getGrenadeThrowRange(attacker.character, items);
  const throwDist = Math.hypot(cx - attacker.x, cy - attacker.y);
  if (throwDist > maxRange) {
    state.log.push({
      text: `Target out of throw range! (${Math.ceil(throwDist)} > ${maxRange})`,
      tone: 'miss',
    });
    return {
      soundCmd: 9,
      thrown: false,
      aimedX,
      aimedY,
      landX: aimedX,
      landY: aimedY,
      scattered: false,
      interceptedByChaff: false,
      affectedUnits,
    };
  }

  // Consume 1 grenade from inventory (removing stack when depleted)
  let thrownItem: ItemTemplate | undefined;
  if (invIdx >= 0) {
    const item = attacker.character.inventory[invIdx];
    thrownItem = item;
    item.quantity -= 1;
    if (item.quantity <= 0) {
      attacker.character.inventory.splice(invIdx, 1);
    }
  }

  attacker.attacksRemaining = 0;
  attacker.hasActed = true;

  // Mid-flight chaff interception (combat_area.cpp:125):
  // Trace trajectory tiles from attacker to target; 50% early deflection on lingering chaff cloud
  let interceptedByChaff = false;
  if (state.clouds.some((cl) => cl.kind === 'chaff')) {
    let lx = attacker.x;
    let ly = attacker.y;
    const ldx = Math.abs(cx - lx);
    const ldy = Math.abs(cy - ly);
    const lsx = lx < cx ? 1 : -1;
    const lsy = ly < cy ? 1 : -1;
    let lerr = ldx - ldy;

    while (lx !== cx || ly !== cy) {
      const e2 = 2 * lerr;
      if (e2 > -ldy) {
        lerr -= ldy;
        lx += lsx;
      }
      if (e2 < ldx) {
        lerr += ldx;
        ly += lsy;
      }
      if (lx < 0 || ly < 0 || lx >= state.width || ly >= state.height) break;
      const inChaff = state.clouds.some(
        (cl) =>
          cl.kind === 'chaff' &&
          Math.abs(lx - cl.x) <= cl.radius &&
          Math.abs(ly - cl.y) <= cl.radius
      );
      if (inChaff) {
        if (rollDice(1, 100) <= 50) {
          cx = lx;
          cy = ly;
          interceptedByChaff = true;
          state.log.push({
            text: 'Grenade deflected by chaff cloud!',
            tone: 'miss',
          });
        }
        break;
      }
    }
  }

  // Authentic Scatter-on-Miss (combat_area.cpp:161-172):
  // Allow 1-tile scatter on missed DEX check at ANY range > 1
  let scattered = false;
  if (!interceptedByChaff && throwDist > 1) {
    const dexMod = Math.floor(((attacker.character.abilities[1] ?? 10) - 10) / 2);
    const rangePen = throwDist > (3 * maxRange) / 4 ? 5 : throwDist > maxRange / 2 ? 2 : 0;
    const blindPen = hasEffect(attacker.character, EFFECT_BLIND) ? -4 : 0;
    const accuracyRoll = rollDice(1, 20) + dexMod + blindPen - rangePen;
    if (accuracyRoll < 10) {
      for (let tries = 0; tries < 4; tries++) {
        const [sdx, sdy] = STEP8_DIRS[rollDice(1, STEP8_DIRS.length) - 1];
        const nx = cx + sdx;
        const ny = cy + sdy;
        if (nx > 0 && ny > 0 && nx < state.width - 1 && ny < state.height - 1 && state.terrain[ny][nx] !== 'wall') {
          cx = nx;
          cy = ny;
          scattered = cx !== aimedX || cy !== aimedY;
          state.log.push({
            text: `${attacker.character.name}'s ${kind.toUpperCase()} throw goes astray — scatters to (${cx},${cy})!`,
            tone: 'miss',
          });
          break;
        }
      }
    }
  }

  if (kind === 'chaff' || kind === 'mist') {
    state.clouds.push({
      kind,
      x: cx,
      y: cy,
      radius: 1,
      roundsLeft: state.isZeroG ? 1 : 4,
    });
    state.log.push({
      text: `${attacker.character.name} deploys ${kind.toUpperCase()} cloud at (${cx},${cy})!`,
      tone: 'hazard',
    });
    return {
      soundCmd: 4,
      thrown: true,
      aimedX,
      aimedY,
      landX: cx,
      landY: cy,
      scattered,
      interceptedByChaff,
      affectedUnits,
    };
  }

  if (kind === 'gas') {
    state.clouds.push({
      kind: 'gas',
      x: cx,
      y: cy,
      radius: 1,
      roundsLeft: state.isZeroG ? 1 : 4,
    });
    state.log.push({
      text: `${attacker.character.name} deploys toxic GAS cloud at (${cx},${cy})!`,
      tone: 'hazard',
    });
    for (const target of state.combatants) {
      if (target.hasFled || !isUnitActive(target.character)) continue;
      const tCells = getCombatantFootprintCells(target);
      if (!tCells.some((tc) => Math.abs(tc.x - cx) <= 1 && Math.abs(tc.y - cy) <= 1)) continue;
      if (hasEffect(target.character, EFFECT_IMMUNE_GAS) || hasEffect(target.character, EFFECT_ALLY_COVER)) {
        state.log.push({
          text: `${target.character.name} is IMMUNE to toxic GAS!`,
          tone: 'info',
        });
        affectedUnits.push({ uid: target.character.uid, x: target.x, y: target.y, label: 'IMMUNE', color: '#94a3b8', affected: false });
        continue;
      }
      if (hasBreathingMask(target.character, items)) {
        state.log.push({
          text: `${target.character.name}'s Breathing Mask grants immunity to toxic GAS!`,
          tone: 'info',
        });
        affectedUnits.push({ uid: target.character.uid, x: target.x, y: target.y, label: 'MASK', color: '#38bdf8', affected: false });
        continue;
      }
      const save = rollSavingThrow(target.character.saves[1] ?? 14, 0, hasEffect(target.character, EFFECT_BLIND));
      if (!save.success) {
        const wasActive = isUnitActive(target.character);
        target.character.hpCurrent = 0;
        target.character.status = 'Poisoned';
        target.mpRemaining = 0;
        target.attacksRemaining = 0;
        state.log.push({
          text: `${target.character.name} inhales toxic GAS and is POISONED!`,
          tone: 'hazard',
        });
        affectedUnits.push({ uid: target.character.uid, x: target.x, y: target.y, label: '☠ POISONED!', color: '#4ade80', affected: true });
        if (wasActive && !isUnitActive(target.character) && target.character.side === 1) {
          collectDefeatedEnemyLoot(state, target);
        }
      } else {
        state.log.push({ text: `${target.character.name} resists the toxic gas cloud.`, tone: 'info' });
        affectedUnits.push({ uid: target.character.uid, x: target.x, y: target.y, label: 'RESISTED', color: '#94a3b8', affected: false });
      }
    }
    checkCombatOutcome(state);
    return {
      soundCmd: 4,
      thrown: true,
      aimedX,
      aimedY,
      landX: cx,
      landY: cy,
      scattered,
      interceptedByChaff,
      affectedUnits,
    };
  }

  if (kind === 'frag') {
    shatterCoverInBlast(state, cx, cy, 1);
  }

  const thrownDef = thrownItem && items ? items.itemTypes[thrownItem.itemType] : undefined;
  const fragDiceCount = thrownDef && thrownDef.diceCount > 0 ? thrownDef.diceCount : 3;
  const fragDiceSides = thrownDef && thrownDef.diceSides > 1 ? thrownDef.diceSides : 6;
  const fragDamageBonus = (thrownDef?.damageBonus ?? 0) + (thrownItem?.plus ?? 0);

  let hits = 0;
  for (const target of state.combatants) {
    // Exact OG combat.cpp:706 & combat_area.cpp:613: downed/Comatose/Unconscious/Dying/Dead
    // units have isEnabled === 0 (passive body tiles) and are never hit by AoE blasts.
    if (target.hasFled || !isUnitActive(target.character)) continue;
    const tCells = getCombatantFootprintCells(target);
    if (tCells.some((tc) => Math.abs(tc.x - cx) <= 1 && Math.abs(tc.y - cy) <= 1)) {
      hits++;
      if (kind === 'dazzle') {
        if (hasEffect(target.character, EFFECT_IMMUNE_DAZZLE) || hasEffect(target.character, EFFECT_ALLY_COVER)) {
          state.log.push({
            text: `${target.character.name} is IMMUNE to DAZZLE!`,
            tone: 'info',
          });
          affectedUnits.push({ uid: target.character.uid, x: target.x, y: target.y, label: 'IMMUNE', color: '#94a3b8', affected: false });
          continue;
        }
        if (hasFlashGoggles(target.character, items)) {
          state.log.push({
            text: `${target.character.name}'s Goggles shield against the DAZZLE flash!`,
            tone: 'info',
          });
          affectedUnits.push({ uid: target.character.uid, x: target.x, y: target.y, label: 'GOGGLES', color: '#38bdf8', affected: false });
          continue;
        }
        const save = rollSavingThrow(target.character.saves[0] ?? 14, 0, hasEffect(target.character, EFFECT_BLIND));
        if (!save.success) {
          const dur = rollDice(1, 6) + 1;
          addOrExtendEffect(target.character, EFFECT_BLIND, dur);
          state.log.push({
            text: `${target.character.name} is BLINDED by DAZZLE flash! (-4 Hit, -4 AC, ${dur} rds)`,
            tone: 'hazard',
          });
          affectedUnits.push({ uid: target.character.uid, x: target.x, y: target.y, label: `✦ BLINDED! (${dur}r)`, color: '#fde047', affected: true });
        } else {
          state.log.push({ text: `${target.character.name} shields eyes from the Dazzle flash.`, tone: 'info' });
          affectedUnits.push({ uid: target.character.uid, x: target.x, y: target.y, label: 'RESISTED', color: '#94a3b8', affected: false });
        }
      } else if (kind === 'stun') {
        if (hasEffect(target.character, EFFECT_IMMUNE_STUN) || hasEffect(target.character, EFFECT_ALLY_COVER)) {
          state.log.push({
            text: `${target.character.name} is IMMUNE to STUN!`,
            tone: 'info',
          });
          affectedUnits.push({ uid: target.character.uid, x: target.x, y: target.y, label: 'IMMUNE', color: '#94a3b8', affected: false });
          continue;
        }
        const save = rollSavingThrow(target.character.saves[0] ?? 14, 0, hasEffect(target.character, EFFECT_BLIND));
        if (!save.success) {
          const dur = rollDice(1, 4) + 2;
          addOrExtendEffect(target.character, EFFECT_STUNNED, dur);
          state.log.push({ text: `${target.character.name} is STUNNED for ${dur} rounds!`, tone: 'hazard' });
          affectedUnits.push({ uid: target.character.uid, x: target.x, y: target.y, label: `⚡ STUNNED! (${dur}r)`, color: '#e9d5ff', affected: true });
        } else {
          state.log.push({ text: `${target.character.name} resists the Stun blast.`, tone: 'info' });
          affectedUnits.push({ uid: target.character.uid, x: target.x, y: target.y, label: 'RESISTED', color: '#94a3b8', affected: false });
        }
      } else {
        const wasActive = isUnitActive(target.character);
        const save = rollSavingThrow(target.character.saves[2] ?? 14, 0, hasEffect(target.character, EFFECT_BLIND));
        const raw = Math.max(1, rollDice(fragDiceCount, fragDiceSides) + fragDamageBonus);
        let dmg = save.success ? Math.floor(raw / 2) : raw;
        if (hasEffect(target.character, EFFECT_ALLY_COVER) && target.character.isCompanion && dmg > target.character.hpCurrent) {
          dmg = Math.max(0, target.character.hpCurrent);
        }
        const note = applyDamage(target.character, dmg);
        state.log.push({
          text: `Blast hits ${target.character.name} (${save.success ? 'saved half' : 'direct'}): ${note}`,
          tone: 'hit',
        });
        affectedUnits.push({
          uid: target.character.uid,
          x: target.x,
          y: target.y,
          label: save.success ? `-${dmg} (HALF)` : `-${dmg}!`,
          color: '#fb923c',
          affected: dmg > 0,
        });
        if (wasActive && !isUnitActive(target.character) && target.character.side === 1) {
          collectDefeatedEnemyLoot(state, target);
        }
      }
    }
  }
  if (hits === 0) {
    state.log.push({ text: `${attacker.character.name}'s ${kind.toUpperCase()} grenade detonates at (${cx},${cy}).`, tone: 'info' });
  }
  checkCombatOutcome(state);
  return {
    soundCmd: kind === 'dazzle' ? 8 : 11,
    thrown: true,
    aimedX,
    aimedY,
    landX: cx,
    landY: cy,
    scattered,
    interceptedByChaff,
    affectedUnits,
  };
}

function tryEnemyMoraleBreak(state: CombatState, enemy: Combatant): boolean {
  if (enemy.hasFled || enemy.character.side !== 1 || !isUnitActive(enemy.character)) return false;
  if (enemy.moraleCheckedRound === state.round) return false;

  const activeParty = state.combatants.filter((c) => c.character.side === 0 && !c.hasFled && isUnitActive(c.character));
  const activeHostiles = state.combatants.filter((c) => c.character.side === 1 && !c.hasFled && isUnitActive(c.character));
  const initialHp =
    state.enemyInitialHp > 0
      ? state.enemyInitialHp
      : state.combatants
          .filter((c) => c.character.side === 1)
          .reduce((acc, c) => acc + Math.max(0, c.character.hpMax), 0);
  const enemyCurHp = activeHostiles.reduce((acc, c) => acc + Math.max(0, c.character.hpCurrent), 0);

  // Authentic morale break condition: total enemy HP < 25% of initial HP AND enemies are outnumbered
  if (initialHp <= 0 || enemyCurHp * 4 >= initialHp || activeHostiles.length >= activeParty.length) {
    return false;
  }

  enemy.moraleCheckedRound = state.round;
  const woundedPen = enemy.character.hpCurrent * 2 < enemy.character.hpMax ? 15 : 0;
  const holdThreshold = clamp(35 + enemy.character.level * 3 - woundedPen, 15, 70);
  if (rollDice(1, 100) <= holdThreshold) {
    return false;
  }

  enemy.character.status = 'Fled';
  enemy.hasFled = true;
  enemy.mpRemaining = 0;
  enemy.attacksRemaining = 0;
  enemy.isGuarding = false;
  // Exact OG combat_rules.cpp:176: fleeing enemies award 0 XP!
  state.log.push({
    text: `${enemy.character.name} breaks morale and flees the battlefield! (0 XP)`,
    tone: 'info',
  });
  return true;
}

export function isCombatStalemate(state: CombatState): boolean {
  return Boolean(state.stalemateReached) || state.round > 15;
}

export function canUnitFleeCombat(state: CombatState, c: Combatant): boolean {
  if (c.hasFled || !isUnitActive(c.character)) return false;
  return c.x <= 1 || c.y <= 1 || c.x >= state.width - 2 || c.y >= state.height - 2;
}

export function fleeCombatant(state: CombatState, c: Combatant): boolean {
  if (state.outcome !== 'ongoing' || !canUnitFleeCombat(state, c)) return false;
  c.hasFled = true;
  c.mpRemaining = 0;
  c.attacksRemaining = 0;
  c.isGuarding = false;
  c.hasActed = true;
  state.log.push({
    text: `${c.character.name} flees from the battlefield!`,
    tone: 'info',
  });
  checkCombatOutcome(state);
  return true;
}

export function checkCombatOutcome(state: CombatState): void {
  if (state.outcome !== 'ongoing') return;

  const activeParty = state.combatants.filter(
    (c) => c.character.side === 0 && !c.hasFled && isUnitActive(c.character)
  );
  let activeHostiles = state.combatants.filter(
    (c) => c.character.side === 1 && !c.hasFled && isUnitActive(c.character)
  );

  // T3-08 FIX: 32-bit HP morale sum (no 16-bit overflow past 3,276 HP) + Morale Break check
  if (activeHostiles.length > 0 && activeParty.length > 0) {
    for (const enemy of activeHostiles) {
      tryEnemyMoraleBreak(state, enemy);
    }
    activeHostiles = state.combatants.filter(
      (c) => c.character.side === 1 && !c.hasFled && isUnitActive(c.character)
    );
  }

  if (activeHostiles.length === 0) {
    state.outcome = 'victory';
    state.log.push({
      text: `VICTORY! Earned ${state.xpEarned} XP and ${state.creditsEarned} credits.`,
      tone: 'victory',
    });
  } else if (activeParty.length === 0) {
    const anyPartyFled = state.combatants.some((c) => c.character.side === 0 && c.hasFled);
    if (anyPartyFled) {
      state.outcome = 'fled';
      state.log.push({ text: 'SQUAD DISENGAGED — RETREATED FROM COMBAT.', tone: 'info' });
    } else {
      state.outcome = 'defeat';
      state.log.push({ text: 'SQUAD INCAPACITATED — MISSION FAILED.', tone: 'hazard' });
    }
  }
}

export function advanceCombatTurn(
  rules: RulesData,
  items: ItemsData,
  state: CombatState
): Combatant | null {
  if (state.outcome !== 'ongoing') return null;

  for (let attempts = 0; attempts < state.combatants.length * 3 + 2; attempts++) {
    state.turnIndex++;
    if (state.turnIndex >= state.combatants.length) {
      state.turnIndex = 0;
      state.round++;
      if (state.round > 15 && state.outcome === 'ongoing' && !state.stalemateReached) {
        state.stalemateReached = true;
        state.log.push({
          text: 'Tactical stalemate (Round 15) — press FLEE to disengage cleanly!',
          tone: 'info',
        });
      }
      // Tick lingering clouds
      state.clouds = state.clouds
        .map((cl) => ({ ...cl, roundsLeft: cl.roundsLeft - 1 }))
        .filter((cl) => cl.roundsLeft > 0);
      // Reset per-round attack targeting counters, tick timed combat effects (preserving duration === 0 permanent effects!), and Dying bleed tick
      for (const combatant of state.combatants) {
        combatant.targetedCountThisRound = 0;
        const ch = combatant.character;
        if (ch.effects.length > 0) {
          ch.effects = ch.effects.reduce<typeof ch.effects>((acc, e) => {
            if (e.duration === 0) {
              acc.push(e);
            } else if (e.duration > 1) {
              acc.push({ ...e, duration: e.duration - 1 });
            }
            return acc;
          }, []);
        }
        if (ch.status !== 'Dying') continue;
        ch.negativeHp += 1;
        const isFriendly = ch.side === 0;
        if (ch.negativeHp >= 30) {
          ch.status = 'Dead';
          if (isFriendly) {
            state.log.push({
              text: `${ch.name} has bled out and died!`,
              tone: 'hazard',
            });
          }
        } else if (ch.negativeHp >= 10) {
          ch.status = 'Comatose';
          if (isFriendly) {
            state.log.push({
              text: `${ch.name} is bleeding out — slipped into a coma! Requires a Med-Clinic!`,
              tone: 'hazard',
            });
          }
        } else if (isFriendly) {
          state.log.push({
            text: `${ch.name} is bleeding out — stabilize with a Medic!`,
            tone: 'hazard',
          });
        }
      }
      checkCombatOutcome(state);
      if (state.outcome !== 'ongoing') return null;

      // Round-by-round Battle Tactics & Initiative re-roll (combat_turn.cpp ovl6 +0x00EF)
      const roundInit = rollRoundInitiativeAndTactics(rules, state.combatants, state.round);
      state.tacticsSides = roundInit.tacticsSides;
      if (roundInit.logs.length > 0) {
        state.log.push(...roundInit.logs);
      }
    }
    const next = state.combatants[state.turnIndex];
    if (
      next &&
      next.initiative > 0 &&
      !next.hasFled &&
      isUnitActive(next.character) &&
      !hasEffect(next.character, EFFECT_STUNNED) &&
      !hasEffect(next.character, EFFECT_HELPLESS)
    ) {
      if (hasEffect(next.character, EFFECT_SCARED) && next.character.side === 0) {
        state.log.push({
          text: `${next.character.name} is SCARED and loses their turn!`,
          tone: 'hazard',
        });
        continue;
      }
      prepareRoundForCombatant(rules, items, state, next);
      if (state.outcome !== 'ongoing') return null;
      if (next.hasFled || !isUnitActive(next.character) || hasEffect(next.character, EFFECT_HELPLESS)) continue;
      return next;
    }
  }
  return null;
}

// Exact 1990 OG FindPatients / TreatPatients (viewchar.pas:956-1015, combat_turn.cpp:370-429):
// - Skill #13 (First Aid) or #17 (Treat Light Wounds): bandages adjacent Dying (4) -> Unconscious (5) (no roll, 0 HP)
// - Skill #21 (Treat Stun/Paralysis): treats adjacent active Dizzy/Stunned allies (diff 2 check)
// - NEVER cures Comatose (8), wakes Unconscious (5), cures Poisoned (7), or heals HP mid-combat!
const COMBAT_AID_BANDAGE_SKILLS = [13, 17] as const;
const COMBAT_AID_STUN_SKILL = 21;

export function getAdjacentHealTargets(state: CombatState, actor: Combatant): Combatant[] {
  const med = actor.character;
  const canBandage = COMBAT_AID_BANDAGE_SKILLS.some((sid) => (med.skills[sid] ?? 0) > 0);
  const canTreatStun = (med.skills[COMBAT_AID_STUN_SKILL] ?? 0) > 0;
  if (!canBandage && !canTreatStun) return [];

  const urgency = (c: Combatant): number => (c.character.status === 'Dying' ? 0 : 1);

  return state.combatants
    .filter((c) => {
      const ch = c.character;
      if (c.hasFled || c.isMonster) return false;
      if (ch.side !== actor.character.side) return false;
      const chebyshev = Math.max(Math.abs(c.x - actor.x), Math.abs(c.y - actor.y));
      if (chebyshev > 1) return false;
      const wantsBandage = canBandage && ch.status === 'Dying';
      const wantsStun =
        canTreatStun &&
        isUnitActive(ch) &&
        (hasEffect(ch, EFFECT_STUNNED) || hasEffect(ch, EFFECT_DIZZY));
      return wantsBandage || wantsStun;
    })
    .sort((a, b) => urgency(a) - urgency(b));
}

export function canPerformCombatMedic(rules: RulesData, actor: Combatant): boolean {
  void rules;
  if (actor.attacksRemaining <= 0) return false;
  const ch = actor.character;
  if (!isUnitActive(ch)) return false;
  return (
    COMBAT_AID_BANDAGE_SKILLS.some((sid) => (ch.skills[sid] ?? 0) > 0) ||
    (ch.skills[COMBAT_AID_STUN_SKILL] ?? 0) > 0
  );
}

function clearStunAndDizzyEffects(ch: Character): boolean {
  const before = ch.effects.length;
  ch.effects = ch.effects.filter((e) => e.effectId !== EFFECT_STUNNED && e.effectId !== EFFECT_DIZZY);
  return ch.effects.length < before;
}

export function performCombatMedicAction(
  rules: RulesData,
  state: CombatState,
  medic: Combatant,
  patient?: Combatant
): { success: boolean; healed: number; stabilized: boolean; soundCmd: number; log: string } {
  const med = medic.character;

  if (!canPerformCombatMedic(rules, medic)) {
    const log = `${med.name} has no First Aid, Treat Light Wounds, or Treat Stun/Paralysis skill ready.`;
    state.log.push({ text: log, tone: 'info' });
    return { success: false, healed: 0, stabilized: false, soundCmd: 9, log };
  }

  // Exact OG TreatPatients (viewchar.pas:989-1015, combat_turn.cpp:399-429):
  // Treats ALL qualifying adjacent patients in one Aid action.
  const patients = getAdjacentHealTargets(state, medic);
  const targetsToTreat = patient && patients.includes(patient) ? [patient] : patients;
  if (patients.length === 0 && patient) {
    const ch = patient.character;
    if (ch.status === 'Comatose' || ch.status === 'Dead') {
      const log = `${med.name}: ${ch.name} (${ch.status}) cannot be treated in the field — visit a Med-Clinic.`;
      state.log.push({ text: log, tone: 'hazard' });
      return { success: false, healed: 0, stabilized: false, soundCmd: 9, log };
    }
  }
  if (patients.length === 0) {
    const log = `${med.name}: No adjacent Dying or Stunned/Dizzy squadmates to Aid.`;
    state.log.push({ text: log, tone: 'info' });
    return { success: false, healed: 0, stabilized: false, soundCmd: 9, log };
  }

  medic.attacksRemaining = 0;
  medic.hasActed = true;

  const canBandage = COMBAT_AID_BANDAGE_SKILLS.some((sid) => (med.skills[sid] ?? 0) > 0);
  const canTreatStun = (med.skills[COMBAT_AID_STUN_SKILL] ?? 0) > 0;
  const stunTotal = canTreatStun ? getSkillTotal(rules, med, COMBAT_AID_STUN_SKILL) : 0;

  let anySuccess = false;
  const logs: string[] = [];

  for (const target of targetsToTreat) {
    const pat = target.character;
    if (pat.status === 'Dying' && canBandage) {
      // Exact OG Aid: no skill roll — bandages Dying (4) -> Unconscious (5), clears dying counter, stays at 0 HP
      pat.status = 'Unconscious';
      pat.negativeHp = 0;
      pat.hpCurrent = 0;
      anySuccess = true;
      const msg = `${pat.name} is bandaged by ${med.name} (stabilized — Unconscious).`;
      state.log.push({ text: msg, tone: 'info' });
      logs.push(msg);
    } else if (
      canTreatStun &&
      isUnitActive(pat) &&
      (hasEffect(pat, EFFECT_STUNNED) || hasEffect(pat, EFFECT_DIZZY))
    ) {
      // Exact OG Aid: SkillCheck(skill 21, diff 2) clears both Dizzy (0x1D) and Stunned (0x0E)
      if (evaluateSkillCheck(stunTotal, 2).success) {
        clearStunAndDizzyEffects(pat);
        anySuccess = true;
        const msg = `${med.name} treats ${pat.name} — Stun and Dizziness cleared!`;
        state.log.push({ text: msg, tone: 'info' });
        logs.push(msg);
      } else {
        const msg = `${med.name}'s Treat Stun/Paralysis on ${pat.name} fails!`;
        state.log.push({ text: msg, tone: 'miss' });
        logs.push(msg);
      }
    }
  }

  return {
    success: anySuccess,
    healed: 0,
    stabilized: anySuccess,
    soundCmd: anySuccess ? 10 : 9,
    log: logs.join(' '),
  };
}

export function getAdjacentIntimidateTargets(state: CombatState, actor: Combatant): Combatant[] {
  if (!isUnitActive(actor.character) || actor.attacksRemaining <= 0) return [];
  const aCells = getCombatantFootprintCells(actor);
  return state.combatants.filter((c) => {
    if (c.hasFled || c.character.side === actor.character.side || !isUnitActive(c.character)) return false;
    const tCells = getCombatantFootprintCells(c);
    return aCells.some((ac) =>
      tCells.some((tc) => Math.max(Math.abs(ac.x - tc.x), Math.abs(ac.y - tc.y)) <= 1)
    );
  });
}

// Intimidate combat action (combat_turn.cpp:432-455, skill 72 / 0x48):
// Rolls Intimidate vs an adjacent enemy; unless immune (0x10), target saves or becomes SCARED for 10 rounds.
export function performCombatIntimidate(
  rules: RulesData,
  state: CombatState,
  actor: Combatant,
  target: Combatant
): { success: boolean; soundCmd: number; log: string } {
  const ch = actor.character;
  const tgt = target.character;

  if (!isUnitActive(ch) || actor.attacksRemaining <= 0) {
    const log = `${ch.name} cannot intimidate right now.`;
    state.log.push({ text: log, tone: 'info' });
    return { success: false, soundCmd: 9, log };
  }
  if (!isUnitActive(tgt) || tgt.side === ch.side) {
    const log = `${ch.name}: Invalid intimidate target.`;
    state.log.push({ text: log, tone: 'info' });
    return { success: false, soundCmd: 9, log };
  }

  const aCells = getCombatantFootprintCells(actor);
  const tCells = getCombatantFootprintCells(target);
  const isAdjacent = aCells.some((ac) =>
    tCells.some((tc) => Math.max(Math.abs(ac.x - tc.x), Math.abs(ac.y - tc.y)) <= 1)
  );
  if (!isAdjacent) {
    const log = `${ch.name} must be adjacent to ${tgt.name} to Intimidate!`;
    state.log.push({ text: log, tone: 'info' });
    return { success: false, soundCmd: 9, log };
  }

  actor.attacksRemaining = 0;
  actor.hasActed = true;

  const skillTotal = getSkillTotal(rules, ch, 72); // Intimidate (0x48)
  const check = evaluateSkillCheck(skillTotal, 2);
  if (!check.success) {
    const log = `${ch.name} fails to intimidate ${tgt.name}.`;
    state.log.push({ text: log, tone: 'miss' });
    return { success: false, soundCmd: 9, log };
  }

  if (
    hasEffect(tgt, EFFECT_IMMUNE_INTIMIDATE) ||
    hasEffect(tgt, EFFECT_ALLY_COVER) ||
    hasEffect(tgt, EFFECT_HELPLESS)
  ) {
    const log = `${tgt.name} is IMMUNE to Intimidate!`;
    state.log.push({ text: log, tone: 'miss' });
    return { success: false, soundCmd: 9, log };
  }

  const save = rollSavingThrow(tgt.saves[0] ?? 14, 0, hasEffect(tgt, EFFECT_BLIND));
  if (save.success) {
    const log = `${tgt.name} resists ${ch.name}'s menacing glare!`;
    state.log.push({ text: log, tone: 'info' });
    return { success: false, soundCmd: 9, log };
  }

  addOrExtendEffect(tgt, EFFECT_SCARED, 10);
  const log = `${ch.name} INTIMIDATES ${tgt.name}! (SCARED for 10 rounds)`;
  state.log.push({ text: log, tone: 'info' });
  return { success: true, soundCmd: 10, log };
}

export function classifyConsumable(
  item: ItemTemplate,
  def?: ItemTypeDef
): 'antidote' | null {
  // Exclude weapons and grenades
  if (def && (def.slot === 0 || def.weaponClassOrArmor === 8)) return null;
  const label = (item.displayName ?? item.name ?? '').toLowerCase();
  // Exact 1990 OG consumable: itemType 31 is Poison Antidote (postcbt.pas:78 ANTIDOTE_TYPE = 31)
  if (/antidote|detox|anti-?toxin/.test(label) || item.itemType === 31) return 'antidote';
  return null;
}

export function getUsableConsumables(
  items: ItemsData,
  actor: Character
): Array<{ invIndex: number; item: ItemTemplate; kind: 'antidote' }> {
  const out: Array<{ invIndex: number; item: ItemTemplate; kind: 'antidote' }> = [];
  actor.inventory.forEach((item, invIndex) => {
    const def = items.itemTypes[item.itemType];
    const kind = classifyConsumable(item, def);
    if (kind) {
      out.push({ invIndex, item, kind });
    }
  });
  return out;
}

export function getConsumableValidTargets(
  state: CombatState,
  actor: Combatant,
  kind: 'antidote'
): Combatant[] {
  void kind;
  if (!isUnitActive(actor.character) || actor.attacksRemaining <= 0) return [];
  return state.combatants.filter((c) => {
    const ch = c.character;
    if (c.hasFled || c.isMonster || ch.side !== actor.character.side) return false;
    if (ch.status !== 'Poisoned') return false;
    const chebyshev = Math.max(Math.abs(c.x - actor.x), Math.abs(c.y - actor.y));
    return chebyshev <= 1;
  });
}

export function useCombatConsumable(
  state: CombatState,
  actor: Combatant,
  invIndex: number,
  target?: Combatant
): { used: boolean; soundCmd: number; log: string } {
  const inv = actor.character.inventory;
  if (invIndex < 0 || invIndex >= inv.length) {
    const log = `${actor.character.name}: Invalid consumable slot.`;
    state.log.push({ text: log, tone: 'info' });
    return { used: false, soundCmd: 9, log };
  }
  if (actor.attacksRemaining <= 0) {
    const log = `${actor.character.name} has no actions remaining this round.`;
    state.log.push({ text: log, tone: 'info' });
    return { used: false, soundCmd: 9, log };
  }

  const item = inv[invIndex];
  const kind = classifyConsumable(item);
  if (!kind) {
    const log = `${item.displayName ?? item.name} is not a usable combat consumable.`;
    state.log.push({ text: log, tone: 'info' });
    return { used: false, soundCmd: 9, log };
  }

  const recipient = target ?? actor;
  const recCh = recipient.character;
  if (recCh.status === 'Dead' || recCh.status === 'Comatose') {
    const log = `${actor.character.name}: ${recCh.name} (${recCh.status}) cannot be treated with field supplies — visit a Med-Clinic.`;
    state.log.push({ text: log, tone: 'hazard' });
    return { used: false, soundCmd: 9, log };
  }

  const itemName = item.displayName ?? item.name;

  if (recCh.status !== 'Poisoned') {
    const log = `${actor.character.name}: ${recCh.name} is not poisoned.`;
    state.log.push({ text: log, tone: 'info' });
    return { used: false, soundCmd: 9, log };
  }
  if (item.quantity <= 1) inv.splice(invIndex, 1);
  else item.quantity -= 1;
  actor.attacksRemaining = 0;
  actor.hasActed = true;
  // Exact OG postcbt.pas:616-618: Antidote transitions Poisoned (7) -> Unconscious (5) at 0 HP
  recCh.status = 'Unconscious';
  recCh.hpCurrent = 0;
  const log = `${actor.character.name} administers ${itemName} to ${recCh.name} — Poison neutralized (Unconscious)!`;
  state.log.push({ text: log, tone: 'info' });
  return { used: true, soundCmd: 10, log };
}

export function useOutOfCombatConsumable(
  items: ItemsData,
  actor: Character,
  invIndex: number,
  target?: Character
): { used: boolean; log: string } {
  const inv = actor.inventory;
  if (invIndex < 0 || invIndex >= inv.length) {
    return { used: false, log: `${actor.name}: Invalid item slot.` };
  }
  const item = inv[invIndex];
  const def = items.itemTypes[item.itemType];
  const kind = classifyConsumable(item, def);
  if (!kind) {
    return { used: false, log: `${item.name} is not a usable consumable.` };
  }
  const recipient = target ?? actor;
  if (recipient.status === 'Dead' || recipient.status === 'Comatose') {
    return { used: false, log: `${recipient.name} (${recipient.status}) cannot be treated with field supplies — visit a Med-Clinic.` };
  }

  const itemName = item.displayName ?? item.name;
  if (recipient.status !== 'Poisoned') {
    return { used: false, log: `${recipient.name} is not poisoned.` };
  }
  if (item.quantity <= 1) inv.splice(invIndex, 1);
  else item.quantity -= 1;
  // Exact OG postcbt.pas:616-618: Antidote cures Poisoned (7) -> Unconscious (5) at 0 HP
  recipient.status = 'Unconscious';
  recipient.hpCurrent = 0;
  return {
    used: true,
    log: `${actor.name} administered ${itemName} to ${recipient.name} — Poison neutralized (Unconscious)!`,
  };
}

export function performCombatSprint(
  rules: RulesData,
  state: CombatState,
  actor: Combatant
): { movedBonus: number; log: string } {
  void rules;
  if (actor.character.status === 'Sprinting') {
    const log = `${actor.character.name} is already sprinting this round.`;
    state.log.push({ text: log, tone: 'info' });
    return { movedBonus: 0, log };
  }
  if (actor.attacksRemaining <= 0) {
    const log = `${actor.character.name} cannot sprint after acting.`;
    state.log.push({ text: log, tone: 'info' });
    return { movedBonus: 0, log };
  }
  const prevMp = actor.mpRemaining;
  actor.mpRemaining = Math.max(4, actor.mpRemaining * 2);
  const movedBonus = Math.max(0, actor.mpRemaining - prevMp);
  actor.character.status = 'Sprinting';
  actor.attacksRemaining = 0;
  actor.hasActed = true;
  const log = `${actor.character.name} SPRINTS! (+${movedBonus} MP -> ${actor.mpRemaining} MP, attack forfeited)`;
  state.log.push({ text: log, tone: 'info' });
  return { movedBonus, log };
}

export function performCombatDelay(
  state: CombatState,
  actor: Combatant
): { delayed: boolean; log: string } {
  const idx = state.combatants.findIndex(
    (c) => c === actor || c.character.uid === actor.character.uid
  );
  if (idx < 0 || idx >= state.combatants.length - 1) {
    const log = `${actor.character.name} is already last in initiative order this round.`;
    state.log.push({ text: log, tone: 'info' });
    return { delayed: false, log };
  }

  const hasLaterActive = state.combatants
    .slice(idx + 1)
    .some((c) => !c.hasFled && isUnitActive(c.character) && !hasEffect(c.character, EFFECT_STUNNED));
  if (!hasLaterActive) {
    const log = `${actor.character.name} is already the last active operative this round.`;
    state.log.push({ text: log, tone: 'info' });
    return { delayed: false, log };
  }

  const [moved] = state.combatants.splice(idx, 1);
  state.combatants.push(moved);
  if (idx <= state.turnIndex) {
    state.turnIndex = Math.max(-1, state.turnIndex - 1);
  }
  const log = `${actor.character.name} waits until later in Round ${state.round}.`;
  state.log.push({ text: log, tone: 'info' });
  return { delayed: true, log };
}

export function toggleCombatJetpack(
  rules: RulesData,
  state: CombatState,
  actor: Combatant,
  items?: ItemsData
): { active: boolean; log: string } {
  if (actor.character.status === 'UsingJetpack') {
    actor.character.status = 'Okay';
    const log = `${actor.character.name} disengages Jetpack thrusters.`;
    state.log.push({ text: log, tone: 'info' });
    return { active: false, log };
  }

  if (!state.isZeroG) {
    if (!hasReadiedJetpack(actor.character, items)) {
      const log = hasJetpack(actor.character, items)
        ? 'Ready your Jetpack in Gear to activate flight!'
        : `${actor.character.name}: No Jetpack equipped (requires readied Jetpack or Zero-G environment).`;
      state.log.push({ text: log, tone: 'info' });
      return { active: false, log };
    }
    const themeStr: string | undefined = state.theme;
    const isFlightArena =
      themeStr === 'mars_canyon' ||
      themeStr === 'venus_jungle' ||
      themeStr === 'space_station';
    if (!isFlightArena) {
      const log = `${actor.character.name}: Jetpack flight unavailable indoors (requires Zero-G or outdoor/wilderness arena).`;
      state.log.push({ text: log, tone: 'info' });
      return { active: false, log };
    }
  }

  actor.character.status = 'UsingJetpack';
  let log: string;
  if (actor.jetpackBoostedRound !== state.round) {
    const skillScore = getSkillTotal(rules, actor.character, 56); // Use Jetpack (0x38)
    const check = evaluateSkillCheck(skillScore, 2);
    actor.jetpackBoostedRound = state.round;
    if (check.success) {
      actor.mpRemaining += 8;
      log = `${actor.character.name} engages Jetpack thrusters! (+8 MP flight boost, fly over cover)`;
    } else {
      actor.mpRemaining += 2;
      log = `${actor.character.name}'s Jetpack sputters and drifts! (+2 MP, fly over cover)`;
    }
  } else {
    log = `${actor.character.name} re-engages Jetpack thrusters! (fly over cover)`;
  }
  state.log.push({ text: log, tone: 'info' });
  return { active: true, log };
}

export interface EnemyAiActionResult {
  movedFrom?: { x: number; y: number };
  movedTo?: { x: number; y: number };
  targetUid?: string;
  targetX?: number;
  targetY?: number;
  attackKind?: AttackVisualKind;
  hit?: boolean;
  damage?: number;
  soundCmd: number;
  guardReactions?: GuardReactionResult[];
  fled?: boolean;
  grenadeResult?: GrenadeThrowResult;
  grenadeKind?: GrenadeKind;
}

function tryAiAutoSwitchOutOfAmmo(state: CombatState, actor: Combatant, items: ItemsData): void {
  const ch = actor.character;
  const wpn = getReadiedWeapon(ch, items);
  const wpnDef = wpn ? items.itemTypes[wpn.itemType] : null;
  if (!isRangedOutOfAmmo(wpn, wpnDef)) return;

  if (wpn) wpn.readied = false;
  // Prefer a melee weapon in inventory; otherwise fall back to unarmed combat
  const meleeWpn = ch.inventory.find((it) => {
    const def = items.itemTypes[it.itemType];
    return def && def.slot === 0 && def.weaponClassOrArmor === 0;
  });
  if (meleeWpn) {
    meleeWpn.readied = true;
    state.log.push({
      text: `${ch.name} is out of ammo and switches to ${meleeWpn.displayName ?? meleeWpn.name}!`,
      tone: 'info',
    });
  } else {
    state.log.push({
      text: `${ch.name} is out of ammo and switches to unarmed combat!`,
      tone: 'info',
    });
  }
}

function tryAiSpitAcid(
  state: CombatState,
  actor: Combatant,
  targets: Combatant[],
  movedFrom?: { x: number; y: number },
  movedTo?: { x: number; y: number },
  guardReactions: GuardReactionResult[] = []
): EnemyAiActionResult | null {
  if (actor.character.side !== 1 || !hasEffect(actor.character, EFFECT_SPIT_ACID)) return null;
  if (actor.attacksRemaining <= 0) return null;

  let bestTarget: Combatant | null = null;
  let bestDist = Infinity;
  for (const t of targets) {
    const d = Math.hypot(t.x - actor.x, t.y - actor.y);
    if (d > 5.5) continue;
    if (traceLineOfSight(state, actor.x, actor.y, t.x, t.y).blocked) continue;
    if (d < bestDist) {
      bestDist = d;
      bestTarget = t;
    }
  }
  if (!bestTarget) return null;
  // Prefer acid spit whenever target is past melee range, or 50% of the time at close range
  if (bestDist <= 1.5 && rollDice(1, 100) > 50) return null;

  actor.facing = vectorToFacing8(bestTarget.x - actor.x, bestTarget.y - actor.y, actor.facing);
  actor.attacksRemaining = Math.max(0, actor.attacksRemaining - 1);
  actor.hasActed = true;

  const tgt = bestTarget.character;
  const save = rollSavingThrow(tgt.saves[2] ?? 14, 0, hasEffect(tgt, EFFECT_BLIND));
  const raw = rollDice(2, 8);
  let dmg = save.success ? Math.floor(raw / 2) : raw;
  if (hasEffect(tgt, EFFECT_ALLY_COVER) && tgt.isCompanion && dmg > tgt.hpCurrent) {
    dmg = Math.max(0, tgt.hpCurrent);
  }
  // T3-02 FIX: Spit Acid deals damage ONCE, never doubled
  const note = applyDamage(tgt, dmg);
  state.log.push({
    text: `${actor.character.name} SPITS ACID at ${tgt.name} (${save.success ? 'saved half' : 'direct'}): ${note}!`,
    tone: 'hazard',
  });
  checkCombatOutcome(state);
  return {
    movedFrom,
    movedTo,
    targetUid: tgt.uid,
    targetX: bestTarget.x,
    targetY: bestTarget.y,
    attackKind: 'plasma',
    hit: true,
    damage: dmg,
    soundCmd: 3,
    guardReactions,
  };
}

function tryAiEnemyGrenadeThrow(
  state: CombatState,
  actor: Combatant,
  targets: Combatant[],
  items: ItemsData
): EnemyAiActionResult | null {
  if (actor.character.side !== 1 || actor.attacksRemaining <= 0 || targets.length < 2) return null;

  const offensiveKinds: GrenadeKind[] = ['frag', 'gas', 'stun', 'dazzle'];
  const availableKind = offensiveKinds.find((k) => getGrenadeInventoryCount(items, actor.character, k) > 0);
  if (!availableKind) return null;

  const maxRange = getGrenadeThrowRange(actor.character, items);
  const allies = state.combatants.filter(
    (c) => c.character.side === actor.character.side && !c.hasFled && isUnitActive(c.character)
  );

  let bestCell: { x: number; y: number; hits: number } | null = null;
  for (const t of targets) {
    const dist = Math.hypot(t.x - actor.x, t.y - actor.y);
    if (dist < 2 || dist > maxRange) continue;
    const partyHits = targets.filter(
      (p) => Math.abs(p.x - t.x) <= 1 && Math.abs(p.y - t.y) <= 1
    ).length;
    if (partyHits < 2) continue;
    const friendlyHits = allies.filter(
      (a) => Math.abs(a.x - t.x) <= 1 && Math.abs(a.y - t.y) <= 1
    ).length;
    if (friendlyHits > 0) continue;
    if (!bestCell || partyHits > bestCell.hits) {
      bestCell = { x: t.x, y: t.y, hits: partyHits };
    }
  }
  if (!bestCell || rollDice(1, 100) > 40) return null;

  const gRes = throwGrenadeArea(state, actor, bestCell.x, bestCell.y, availableKind, items);
  if (!gRes.thrown) return null;
  return {
    targetX: gRes.landX,
    targetY: gRes.landY,
    attackKind: 'rocket',
    hit: true,
    damage: 0,
    soundCmd: gRes.soundCmd,
    guardReactions: [],
    grenadeResult: gRes,
    grenadeKind: availableKind,
  };
}

// Authentic OG-aligned tactical AI turn (combat_ai.cpp: pick_target random selection + persistent cb_target,
// range-closing when outside short range with MP remaining, no mid-volley re-movement/re-grenade).
export function runUnitAiTurn(
  rules: RulesData,
  items: ItemsData,
  state: CombatState,
  actor: Combatant
): EnemyAiActionResult {
  const isMidVolley = actor.hasActed;

  // Check authentic enemy morale break at turn start only (combat_ai.cpp ovl7 +0x1281)
  if (!isMidVolley && actor.character.side === 1 && tryEnemyMoraleBreak(state, actor)) {
    checkCombatOutcome(state);
    return { soundCmd: 10, fled: true };
  }

  const enemySide = actor.character.side === 0 ? 1 : 0;
  const targets = state.combatants.filter(
    (c) => c.character.side === enemySide && !c.hasFled && isUnitActive(c.character)
  );
  if (targets.length === 0) return { soundCmd: 0 };

  // Scared units (EFFECT_SCARED from Intimidate) skip attacking and attempt to retreat
  if (!isMidVolley && hasEffect(actor.character, EFFECT_SCARED)) {
    let movedFrom: { x: number; y: number } | undefined;
    let movedTo: { x: number; y: number } | undefined;
    let guardReactions: GuardReactionResult[] = [];
    const actorFp =
      actor.footprint && actor.footprint.length > 0 ? actor.footprint : getFootprintForIconDim(actor.iconDim);
    const allowFlyCover = actor.character.status === 'UsingJetpack';
    if (actor.mpRemaining >= 2) {
      const { costs } = computeMoveCosts(state, actor, Math.min(actor.mpRemaining, 10));
      let bestRetreat: { x: number; y: number; dist: number } | null = null;
      const curNearest = Math.min(...targets.map((t) => Math.hypot(t.x - actor.x, t.y - actor.y)));
      for (const [key, cost] of costs.entries()) {
        if (cost <= 0 || cost > actor.mpRemaining) continue;
        const [rx, ry] = key.split(',').map(Number);
        if (!isCellPassable(state, rx, ry, actor.character.uid, allowFlyCover, actorFp)) continue;
        const nearest = Math.min(...targets.map((t) => Math.hypot(t.x - rx, t.y - ry)));
        if (nearest > curNearest && (!bestRetreat || nearest > bestRetreat.dist)) {
          bestRetreat = { x: rx, y: ry, dist: nearest };
        }
      }
      if (bestRetreat) {
        const sx = actor.x;
        const sy = actor.y;
        if (moveCombatant(state, actor, bestRetreat.x, bestRetreat.y)) {
          movedFrom = { x: sx, y: sy };
          movedTo = { x: actor.x, y: actor.y };
          guardReactions = checkGuardOpportunityAttacks(rules, items, state, actor);
          applyGasCloudHazard(state, actor, items);
        }
      }
    }
    actor.attacksRemaining = 0;
    actor.hasActed = true;
    state.log.push({
      text: movedTo
        ? `${actor.character.name} is SCARED and retreats!`
        : `${actor.character.name} is SCARED and skips its turn!`,
      tone: 'info',
    });
    return { movedFrom, movedTo, soundCmd: movedTo ? 10 : 0, guardReactions };
  }

  // Auto-switch off an empty ranged weapon to melee or unarmed
  tryAiAutoSwitchOutOfAmmo(state, actor, items);

  // Turn-start special actions only (never re-rolled mid-volley!)
  if (!isMidVolley) {
    // Enemy clustered grenade opportunity
    const grenadeRes = tryAiEnemyGrenadeThrow(state, actor, targets, items);
    if (grenadeRes) return grenadeRes;

    // Special MON0SPC 0x20 Spit Acid attack before moving if target already within 5 tiles
    const preMoveSpit = tryAiSpitAcid(state, actor, targets);
    if (preMoveSpit) return preMoveSpit;
  }

  // Exact OG PickTarget (combat_ai.cpp:156-195):
  // Keep persistent cb_target while active; otherwise pick a RANDOM visible/attackable target
  // (or random active target if none are in sight/range), avoiding non-OG nearest-unit focus-fire!
  const pickRandom = (pool: Combatant[]): Combatant =>
    pool[rollDice(1, pool.length) - 1] ?? pool[0];

  const attackableNow = targets.filter(
    (t) => previewAttack(rules, items, state, actor, t).canAttack
  );

  let lockedTarget: Combatant | null =
    (actor.targetUid ? targets.find((t) => t.character.uid === actor.targetUid) : null) ?? null;

  if (!lockedTarget) {
    lockedTarget = attackableNow.length > 0 ? pickRandom(attackableNow) : pickRandom(targets);
    actor.targetUid = lockedTarget.character.uid;
  }

  // Mid-volley continuation (combat_attack.cpp:949-970): fire remaining shots without re-moving!
  // Keeps lockedTarget if attackable; if previous target dropped, switches to a random attackable target in LOS/range.
  if (isMidVolley) {
    const volleyTarget = previewAttack(rules, items, state, actor, lockedTarget).canAttack
      ? lockedTarget
      : attackableNow.length > 0
      ? pickRandom(attackableNow)
      : null;

    if (!volleyTarget) {
      actor.attacksRemaining = 0;
      return { soundCmd: 0 };
    }
    actor.targetUid = volleyTarget.character.uid;
    const res = performAttack(rules, items, state, actor, volleyTarget);
    return {
      targetUid: volleyTarget.character.uid,
      targetX: volleyTarget.x,
      targetY: volleyTarget.y,
      attackKind: res.attackKind,
      hit: res.hit,
      damage: res.damage,
      soundCmd: res.soundCmd,
      guardReactions: [],
    };
  }

  // Start-of-turn engagement (combat_ai.cpp:415-438):
  // Attack lockedTarget immediately if in LOS & range AND (melee OR within short range <= wr/2 OR low MP < 4 OR heavy weapon).
  const wpn = getReadiedWeapon(actor.character, items);
  const wpnDef = wpn ? items.itemTypes[wpn.itemType] : null;
  const wr = getWeaponRange(actor.character, items);
  const lockedPreview = previewAttack(rules, items, state, actor, lockedTarget);
  const lockedWithinShortRange =
    wr <= 1 || lockedPreview.distance <= Math.max(1, Math.floor(wr / 2));
  const shouldMoveBeforeFiring =
    actor.mpRemaining >= 2 &&
    (!lockedPreview.canAttack ||
      (!lockedWithinShortRange && actor.mpRemaining >= 4 && !wpnDef?.isHeavy));

  let movedFrom: { x: number; y: number } | undefined;
  let movedTo: { x: number; y: number } | undefined;
  let guardReactions: GuardReactionResult[] = [];
  const actorFp =
    actor.footprint && actor.footprint.length > 0 ? actor.footprint : getFootprintForIconDim(actor.iconDim);

  if (shouldMoveBeforeFiring) {
    const { costs, parents } = computeMoveCosts(state, actor, 1000);
    const allowFlyCover = actor.character.status === 'UsingJetpack';
    const maxBudget = Math.min(actor.mpRemaining, 14);

    // Compute shortest path toward an adjacent cell of lockedTarget (routed around walls/doorways)
    let goalKey: string | null = null;
    let goalCost = Infinity;
    for (const tc of getCombatantFootprintCells(lockedTarget)) {
      for (const [dx, dy] of STEP8_DIRS) {
        const ax = tc.x + dx;
        const ay = tc.y + dy;
        const k = `${ax},${ay}`;
        const c = costs.get(k);
        if (c !== undefined && c < goalCost) {
          goalCost = c;
          goalKey = k;
        }
      }
    }

    // Fallback: if lockedTarget is unreachable, try another random reachable target
    if (!goalKey && targets.length > 1) {
      const otherTargets = targets.filter((t) => t !== lockedTarget);
      const alt = pickRandom(otherTargets);
      for (const tc of getCombatantFootprintCells(alt)) {
        for (const [dx, dy] of STEP8_DIRS) {
          const ax = tc.x + dx;
          const ay = tc.y + dy;
          const k = `${ax},${ay}`;
          const c = costs.get(k);
          if (c !== undefined && c < goalCost) {
            goalCost = c;
            goalKey = k;
            lockedTarget = alt;
            actor.targetUid = alt.character.uid;
          }
        }
      }
    }

    if (goalKey) {
      const path: string[] = [];
      let cur: string | undefined = goalKey;
      const startKey = `${actor.x},${actor.y}`;
      let guard = 0;
      while (cur && cur !== startKey && guard++ < 500) {
        path.push(cur);
        cur = parents.get(cur);
      }
      path.reverse();

      const tgtCells = getCombatantFootprintCells(lockedTarget);
      const shortRangeCap = wr <= 1 ? 1.5 : Math.max(1.5, Math.floor(wr / 2) + 0.5);
      const canShootTargetFrom = (tx: number, ty: number, maxRange: number): boolean => {
        for (const [afx, afy] of actorFp) {
          for (const tc of tgtCells) {
            const d = Math.hypot(tc.x - (tx + afx), tc.y - (ty + afy));
            if (d <= maxRange && !traceLineOfSight(state, tx + afx, ty + afy, tc.x, tc.y).blocked) {
              return true;
            }
          }
        }
        return false;
      };

      // Walk along the path up to maxBudget, stopping as soon as we enter short-range LOS on lockedTarget
      let dest: { x: number; y: number } | null = null;
      for (const stepKey of path) {
        const stepCost = costs.get(stepKey) ?? Infinity;
        if (stepCost > maxBudget) break;
        const [sx, sy] = stepKey.split(',').map(Number);
        if (!isCellPassable(state, sx, sy, actor.character.uid, allowFlyCover, actorFp)) continue;
        dest = { x: sx, y: sy };
        if (canShootTargetFrom(sx, sy, shortRangeCap)) {
          break;
        }
      }

      if (dest) {
        const startX = actor.x;
        const startY = actor.y;
        if (moveCombatant(state, actor, dest.x, dest.y)) {
          movedFrom = { x: startX, y: startY };
          movedTo = { x: actor.x, y: actor.y };
          guardReactions = checkGuardOpportunityAttacks(rules, items, state, actor);
          applyGasCloudHazard(state, actor, items);
        }
      }
    }
  }

  // If a Guard Reaction or gas hazard downed the moving unit, end its turn immediately
  if (!isUnitActive(actor.character) || state.outcome !== 'ongoing' || hasEffect(actor.character, EFFECT_HELPLESS)) {
    return { movedFrom, movedTo, soundCmd: movedTo ? 10 : 0, guardReactions };
  }

  // Post-move Spit Acid opportunity if target is now within 5 tiles
  const postMoveSpit = tryAiSpitAcid(state, actor, targets, movedFrom, movedTo, guardReactions);
  if (postMoveSpit) return postMoveSpit;

  // Prefer lockedTarget if now attackable; otherwise pick a random target currently in LOS/range (OG collect_enemies fallback)
  let target: Combatant | null = previewAttack(rules, items, state, actor, lockedTarget).canAttack
    ? lockedTarget
    : null;
  if (!target) {
    const postMoveAttackable = targets.filter(
      (t) => previewAttack(rules, items, state, actor, t).canAttack
    );
    if (postMoveAttackable.length > 0) {
      target = pickRandom(postMoveAttackable);
      actor.targetUid = target.character.uid;
    }
  }

  if (!target) {
    actor.isGuarding = true;
    state.log.push({ text: `${actor.character.name} advances and holds position.`, tone: 'info' });
    return { movedFrom, movedTo, soundCmd: movedTo ? 10 : 0, guardReactions };
  }

  const res = performAttack(rules, items, state, actor, target);
  return {
    movedFrom,
    movedTo,
    targetUid: target.character.uid,
    targetX: target.x,
    targetY: target.y,
    attackKind: res.attackKind,
    hit: res.hit,
    damage: res.damage,
    soundCmd: res.soundCmd,
    guardReactions,
  };
}

export function runEnemyAiTurn(
  rules: RulesData,
  items: ItemsData,
  state: CombatState,
  enemy: Combatant
): EnemyAiActionResult {
  return runUnitAiTurn(rules, items, state, enemy);
}

// T1-01 & T3-09 FIX: Strip BLIND/HELPLESS/STUNNED/SCARED/DIZZY & clear BOTH tacticsSides flags
export function combatDoneCleanup(state: CombatState, party: Character[]): void {
  state.tacticsSides = [false, false];
  for (const ch of party) {
    if (
      ch.status === 'Dodging' ||
      ch.status === 'Sprinting' ||
      ch.status === 'FailedZeroG' ||
      ch.status === 'UsingJetpack'
    ) {
      ch.status = 'Okay';
    }
    ch.effects = ch.effects.filter(
      (e) =>
        e.effectId !== EFFECT_BLIND &&
        e.effectId !== EFFECT_HELPLESS &&
        e.effectId !== EFFECT_STUNNED &&
        e.effectId !== EFFECT_SCARED &&
        e.effectId !== EFFECT_DIZZY
    );
  }
}

export interface MedicalTreatmentEntry {
  medicName: string;
  patientUid: string;
  patientName: string;
  skillName: string;
  hpHealed: number;
  curedPoison?: boolean;
  revived?: boolean;
}

export interface MedicalPhaseReport {
  entries: MedicalTreatmentEntry[];
  healedByUid: Record<string, number>;
  hadInjuries: boolean;
  hadMedics: boolean;
  comatoseUids?: string[];
}

// Authentic 1990 Gold Box Post-Combat Medical Phase (combat_after.cpp ovl5 +0x1449):
// Stabilizes surviving Dying teammates to Unconscious, then every healthy operative with
// medical skills automatically rolls Cure Poison (with Antidote fallback or Coma) & 4-tier
// Wound Treatment (First Aid -> Treat Critical -> Treat Serious -> Treat Light Wounds).
export function runPostCombatMedicalPhase(
  rules: RulesData,
  party: Character[]
): MedicalPhaseReport {
  const entries: MedicalTreatmentEntry[] = [];
  const healedByUid: Record<string, number> = {};
  const comatoseUids: string[] = [];
  let hadInjuries = false;
  let hadMedics = false;

  // Step 1: Winning the fight halts active bleeding (Dying -> Unconscious, ready for Medic)
  for (const p of party) {
    if (p.status === 'Dying') {
      p.status = 'Unconscious';
      p.negativeHp = 0;
    }
  }

  // Step 2: Treat Poisoning (skill 20 / 0x14, Medics careerId === 2) + Antidote / Coma fallback (combat_after.cpp:307-337)
  for (const p of party) {
    if (p.side !== 0 || p.status !== 'Poisoned') continue;
    hadInjuries = true;
    let cured = false;
    for (const m of party) {
      if (m.side !== 0 || m.careerId !== 2 || m.status !== 'Okay' || m.hpCurrent <= 0) continue;
      hadMedics = true;
      const total = getSkillTotal(rules, m, 20);
      if (total > 0 && evaluateSkillCheck(total, 2).success) {
        // Exact OG postcbt.pas:602-604 / combat_after.cpp:299-301: cured -> Unconscious at 0 HP
        p.status = 'Unconscious';
        p.hpCurrent = 0;
        entries.push({
          medicName: m.name,
          patientUid: p.uid,
          patientName: p.name,
          skillName: 'Treat Poisoning',
          hpHealed: 0,
          curedPoison: true,
        });
        cured = true;
        break;
      }
    }
    if (!cured) {
      let antidoteHolder: Character | null = null;
      let antidoteIdx = -1;
      for (const h of party) {
        if (h.side !== 0 || h.status === 'Dead') continue;
        const idx = h.inventory.findIndex((it) => {
          const lbl = (it.displayName ?? it.name ?? '').toLowerCase();
          return /antidote|detox|anti-?toxin/.test(lbl) || it.itemType === 31;
        });
        if (idx >= 0) {
          antidoteHolder = h;
          antidoteIdx = idx;
          break;
        }
      }
      if (antidoteHolder && antidoteIdx >= 0) {
        const item = antidoteHolder.inventory[antidoteIdx];
        const itemName = item.displayName ?? item.name ?? 'Poison Antidote';
        if (item.quantity <= 1) {
          antidoteHolder.inventory.splice(antidoteIdx, 1);
        } else {
          item.quantity -= 1;
        }
        p.status = 'Unconscious';
        p.hpCurrent = 0;
        entries.push({
          medicName: antidoteHolder.name,
          patientUid: p.uid,
          patientName: p.name,
          skillName: itemName,
          hpHealed: 0,
          curedPoison: true,
        });
      } else {
        // Exact OG combat_after.cpp:334-335: uncured Poisoned slips into Comatose (clinic only)
        p.status = 'Comatose';
        comatoseUids.push(p.uid);
      }
    }
  }

  // Step 3: 4-tier Wound Treatment (First Aid #13 -> Critical #19 -> Serious #18 -> Light #17)
  const tiers: Array<{
    tier: number;
    skillId: number;
    skillName: string;
    rollHeal: (curHp: number) => number;
  }> = [
    {
      tier: 0,
      skillId: 13,
      skillName: 'First Aid',
      rollHeal: (curHp) => Math.max(0, Math.min(rollDice(1, 6), 6 - curHp)),
    },
    {
      tier: 1,
      skillId: 19,
      skillName: 'Treat Critical Wounds',
      rollHeal: () => (rollDice(3, 8) + 3) * 2,
    },
    {
      tier: 2,
      skillId: 18,
      skillName: 'Treat Serious Wounds',
      rollHeal: () => (rollDice(2, 8) + 1) * 2,
    },
    {
      tier: 3,
      skillId: 17,
      skillName: 'Treat Light Wounds',
      rollHeal: () => rollDice(1, 8) * 2,
    },
  ];

  for (const p of party) {
    // Exact OG combat_after.cpp:344 / postcbt.pas:633-634:
    // Only team-side (side === 0) Okay/Unconscious/Dying members are treated (NEVER Comatose or hostile!)
    const eligible =
      p.side === 0 &&
      (p.status === 'Okay' || p.status === 'Unconscious' || p.status === 'Dying') &&
      p.hpCurrent < p.hpMax;
    if (!eligible) continue;
    hadInjuries = true;
    let done = false;

    for (const t of tiers) {
      if (done) break;
      for (const m of party) {
        if (done) break;
        if (m.side !== 0 || m.status !== 'Okay' || m.hpCurrent <= 0) continue;
        // Exact OG combat_after.cpp:365-383: requires actual skill_total > 0 (respecting prerequisites, NO free 35% floor!)
        const total = getSkillTotal(rules, m, t.skillId);
        if (total <= 0) continue;
        hadMedics = true;

        const room = Math.max(0, p.hpMax - p.hpCurrent);
        const h = Math.min(room, t.rollHeal(p.hpCurrent));
        if (h <= 0) continue;

        const diff = t.tier === 1 && m === p ? 4 : 2;
        if (!evaluateSkillCheck(total, diff).success) continue;

        const wasDown = p.status !== 'Okay';
        p.hpCurrent = Math.min(p.hpMax, p.hpCurrent + h);
        p.negativeHp = 0;
        p.status = 'Okay';
        healedByUid[p.uid] = (healedByUid[p.uid] ?? 0) + h;
        entries.push({
          medicName: m.name,
          patientUid: p.uid,
          patientName: p.name,
          skillName: t.skillName,
          hpHealed: h,
          revived: wasDown,
        });
        if (t.tier !== 0) done = true;
      }
    }
  }

  // Step 4: Post-combat EFFECT_ALLY_COVER (0x03) companion auto-heal up to min(45, hpMax) (combat_after.cpp:398-408)
  for (const p of party) {
    if (p.side !== 0 || !p.isCompanion || p.status === 'Dead' || p.status === 'Comatose') continue;
    if (!hasEffect(p, EFFECT_ALLY_COVER)) continue;
    const capHp = Math.min(45, p.hpMax);
    if (p.hpCurrent < capHp) {
      const wasDown = p.status !== 'Okay';
      const healed = capHp - p.hpCurrent;
      p.hpCurrent = capHp;
      p.negativeHp = 0;
      p.status = 'Okay';
      hadInjuries = true;
      healedByUid[p.uid] = (healedByUid[p.uid] ?? 0) + healed;
      entries.push({
        medicName: p.name,
        patientUid: p.uid,
        patientName: p.name,
        skillName: 'Ally Cover Recovery',
        hpHealed: healed,
        revived: wasDown,
      });
    }
  }

  return { entries, healedByUid, hadInjuries, hadMedics, comatoseUids };
}
