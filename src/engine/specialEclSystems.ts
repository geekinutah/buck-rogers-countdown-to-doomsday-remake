// Special ECL Mechanics (STASH_ITEMS, ADD_NPC/REMOVE_CHAR, SKILL_DAMAGE, PARTY_HAS_ITEM/TAKE_ITEM),
// 4 Auxiliary ECL Sectors (ECL1_B18, ECL2_B33, ECL5_B83, ECL6_B95), and ECL6_B99 Spaceport Specialty Catalog.

import type {
  Character,
  GameDataBundle,
  ItemTemplate,
  MonsterRecord,
  RulesData,
} from './types';
import {
  PORTRAIT_PRESETS,
  computeSaves,
  evaluateSkillCheck,
  getSkillTotal,
  giveItemSafe,
  rollDice,
} from './rulesEngine';
import { applyDamage } from './combatEngine';

function cloneItemTemplate(item: ItemTemplate): ItemTemplate {
  return {
    ...item,
    nameIds: Array.isArray(item.nameIds) ? [...item.nameIds] : [0, 0, 0],
    special: Array.isArray(item.special) ? [...item.special] : [0, 0, 0],
  };
}

// ============================================================================
// 1. Gear Confiscation & Recovery (STASH_ITEMS opcode 0x48)
// ============================================================================

/**
 * STASH_ITEMS(0): Moves every operative's `inventory` items into `ch.stash`,
 * prepending source items at the front (matching interp.cpp line 1170),
 * clearing `inventory`, and returning total items stashed.
 */
export function stashPartyGear(party: Character[]): number {
  let total = 0;
  for (const ch of party) {
    if (!Array.isArray(ch.inventory)) ch.inventory = [];
    if (!Array.isArray(ch.stash)) ch.stash = [];
    if (ch.inventory.length === 0) continue;
    total += ch.inventory.length;
    ch.stash.unshift(...ch.inventory);
    ch.inventory = [];
  }
  return total;
}

/**
 * STASH_ITEMS(1): Moves every operative's `stash` items back into `ch.inventory`,
 * prepending stashed items at the front (matching interp.cpp line 1170),
 * clearing `stash`, and returning total items restored.
 */
export function restorePartyGear(party: Character[]): number {
  let total = 0;
  for (const ch of party) {
    if (!Array.isArray(ch.inventory)) ch.inventory = [];
    if (!Array.isArray(ch.stash)) ch.stash = [];
    if (ch.stash.length === 0) continue;
    total += ch.stash.length;
    ch.inventory.unshift(...ch.stash);
    ch.stash = [];
  }
  return total;
}

/** Returns true if any operative currently has confiscated gear held in `stash`. */
export function isPartyGearConfiscated(party: Character[]): boolean {
  return party.some((ch) => Array.isArray(ch.stash) && ch.stash.length > 0);
}

// ============================================================================
// 2. Allied NPC Companions (ADD_NPC / REMOVE_CHAR, slots 7–8)
// ============================================================================

export interface CompanionTemplate {
  id: string;
  eclKey: string;
  departEclKey: string;
  name: string;
  monsterId: number;
  careerId: number;
  raceId: number;
  portraitId: number;
  iconId: number;
  bioTag: string;
}

export const SECTOR_COMPANIONS: Record<string, CompanionTemplate> = {
  ECL1_B18: {
    id: 'comp_ecl1_b18',
    eclKey: 'ECL1_B18',
    departEclKey: 'salvation_hub',
    name: 'Jason Braga',
    monsterId: 107,
    careerId: 3,
    raceId: 1,
    portraitId: 3,
    iconId: 3,
    bioTag: 'NEO Orbital Outpost Tactical Specialist (Sector 1-18 Ally)',
  },
  ECL3_B50: {
    id: 'comp_ecl3_b50',
    eclKey: 'ECL3_B50',
    departEclKey: 'solar_map',
    name: 'Buck Rogers',
    monsterId: 62,
    careerId: 1,
    raceId: 1,
    portraitId: 32,
    iconId: 32,
    bioTag: 'NEO Rocket Jock Commander (Sector 3-50 Liaison)',
  },
  ECL4_B64: {
    id: 'comp_ecl4_b64',
    eclKey: 'ECL4_B64',
    departEclKey: 'ECL4_B66',
    name: 'Tuskon',
    monsterId: 59,
    careerId: 3,
    raceId: 6,
    portraitId: 23,
    iconId: 23,
    bioTag: 'Martian Desert Runner Guide (Sector 4-64 Escort)',
  },
  ECL5_B80: {
    id: 'comp_ecl5_b80',
    eclKey: 'ECL5_B80',
    departEclKey: 'ECL5_B82',
    name: 'Leander',
    monsterId: 60,
    careerId: 3,
    raceId: 8,
    portraitId: 7,
    iconId: 7,
    bioTag: 'Venusian Lowlander Vanguard (Sector 5-80 Escort)',
  },
  ECL5_B81: {
    id: 'comp_ecl5_b81',
    eclKey: 'ECL5_B81',
    departEclKey: 'ECL5_B82',
    name: 'Zane',
    monsterId: 61,
    careerId: 5,
    raceId: 8,
    portraitId: 21,
    iconId: 21,
    bioTag: 'Venusian Facility Recon Operative (Sector 5-81 Contact)',
  },
};

function buildCompanionInventory(bundle: GameDataBundle, monster?: MonsterRecord): ItemTemplate[] {
  const inv: ItemTemplate[] = [];
  let hasWeapon = false;
  let hasArmor = false;

  if (monster && Array.isArray(monster.gear)) {
    for (const raw of monster.gear) {
      const cloned = cloneItemTemplate(raw);
      const def = bundle.items.itemTypes[cloned.itemType];
      if (def?.slot === 0 && !def.isConsumable) {
        if (!hasWeapon) {
          cloned.readied = true;
          hasWeapon = true;
        }
        if (cloned.ammoClip && cloned.quantity < 20) {
          cloned.quantity = 40;
        }
      } else if (def?.slot === 1 && !hasArmor) {
        cloned.readied = true;
        hasArmor = true;
      }
      inv.push(cloned);
    }
  }

  // Ensure lightly-equipped NPCs (e.g. Monster #61) carry basic sidearm & suit so they survive combat
  if (!hasWeapon) {
    const sidearm =
      bundle.items.templates.find((t) => t.id === 9) ??
      bundle.items.templates.find((t) => t.id === 7);
    if (sidearm) {
      const cloned = cloneItemTemplate(sidearm);
      cloned.readied = true;
      if (cloned.ammoClip) cloned.quantity = Math.max(40, cloned.quantity);
      inv.push(cloned);
    }
  }
  if (!hasArmor) {
    const suit = bundle.items.templates.find((t) => t.id === 20);
    if (suit) {
      const cloned = cloneItemTemplate(suit);
      cloned.readied = true;
      inv.push(cloned);
    }
  }

  return inv;
}

/**
 * ADD_NPC (slots 7–8): Recruits the temporary allied NPC registered for `eclKey`.
 * Appends to `party` if `party.length < 8` and no companion with the same ID is present.
 */
export function recruitSectorCompanion(
  bundle: GameDataBundle,
  party: Character[],
  eclKey: string
): Character | null {
  const tmpl = SECTOR_COMPANIONS[eclKey];
  if (!tmpl) return null;

  const maxSlots = bundle.rules.partySize?.maxWithNpcs ?? 8;
  if (party.length >= Math.min(8, maxSlots)) return null;

  const alreadyPresent = party.some(
    (c) =>
      c.uid === tmpl.id ||
      (c.isCompanion && c.name.trim().toLowerCase() === tmpl.name.trim().toLowerCase())
  );
  if (alreadyPresent) return null;

  const monster = bundle.monsters.find((m) => m.id === tmpl.monsterId);
  const race =
    bundle.rules.races.find((r) => r.id === (monster?.race || tmpl.raceId)) ??
    bundle.rules.races[0];
  const level = Math.max(1, monster?.level ?? 4);

  const rawAbilities = monster?.abilities ?? [14, 14, 14, 12, 12, 12, 12];
  const abilities: [number, number, number, number, number, number, number] = [
    rawAbilities[0] ?? 14,
    rawAbilities[1] ?? 14,
    rawAbilities[2] ?? 14,
    rawAbilities[3] ?? 12,
    rawAbilities[4] ?? 12,
    rawAbilities[5] ?? 12,
    rawAbilities[6] ?? 12,
  ];

  const saves =
    monster?.saves && monster.saves.length >= 8
      ? monster.saves.slice(0, 8)
      : computeSaves(bundle.rules, race, level);

  const skills: Record<number, number> = {};
  if (monster?.skills) {
    for (const [k, v] of Object.entries(monster.skills)) {
      const id = Number(k);
      if (Number.isFinite(id) && v > 0) {
        skills[id] = v;
      }
    }
  }

  const hpMax = Math.max(14, monster?.hpMax ?? 30);
  const preset = PORTRAIT_PRESETS[tmpl.portraitId % PORTRAIT_PRESETS.length];

  const companion: Character = {
    uid: tmpl.id,
    name: tmpl.name,
    gender: 'male',
    raceId: tmpl.raceId,
    careerId: tmpl.careerId,
    level,
    abilities,
    saves,
    hpMax,
    hpCurrent: hpMax,
    negativeHp: 0,
    xp: 0,
    credits: monster?.credits ?? 0,
    baseMove: Math.max(8, monster?.baseMove ?? race.baseMove ?? 12),
    baseAC: monster?.baseAC ?? 50,
    iconId: tmpl.iconId,
    portraitId: tmpl.portraitId,
    portraitTheme: {
      ...preset,
      callsign: `ALLY-${tmpl.eclKey.slice(-3)}`,
    },
    skills,
    weaponSpecializations: [],
    inventory: buildCompanionInventory(bundle, monster),
    stash: [],
    effects: monster?.effects ? monster.effects.map((e) => ({ ...e })) : [],
    status: 'Okay',
    side: 0,
    isNpc: true,
    isCompanion: true,
  };

  party.push(companion);
  return companion;
}

/**
 * REMOVE_CHAR: Removes temporary allied companions whose `departEclKey === eclKey`.
 * Never removes player characters (`!c.isCompanion`). Returns departed companion names.
 */
export function departSectorCompanions(party: Character[], eclKey: string): string[] {
  const matchingTemplates = Object.values(SECTOR_COMPANIONS).filter(
    (t) => t.departEclKey === eclKey
  );
  if (matchingTemplates.length === 0) return [];

  const departIds = new Set(matchingTemplates.map((t) => t.id));
  const departNames = new Set(matchingTemplates.map((t) => t.name.trim().toLowerCase()));
  const departed: string[] = [];

  for (let i = party.length - 1; i >= 0; i--) {
    const ch = party[i];
    if (!ch.isCompanion) continue;
    if (departIds.has(ch.uid) || departNames.has(ch.name.trim().toLowerCase())) {
      departed.push(ch.name);
      party.splice(i, 1);
    }
  }

  return departed.reverse();
}

// ============================================================================
// 3. SKILL_DAMAGE Environmental Hazards (ECL2_B32, ECL5_B83)
// ============================================================================

export function resolveSkillDamageHazard(
  rules: RulesData,
  party: Character[],
  opts: {
    skillId: number;
    skillName: string;
    difficulty: number;
    diceCount: number;
    diceSides: number;
    bonus: number;
    hazardLabel: string;
  }
): {
  results: Array<{ name: string; passed: boolean; damage: number }>;
  log: string;
} {
  const results: Array<{ name: string; passed: boolean; damage: number }> = [];
  const damagedNotes: string[] = [];
  let passedCount = 0;

  for (const ch of party) {
    if (ch.status === 'Dead') continue;
    const total = getSkillTotal(rules, ch, opts.skillId);
    const check = evaluateSkillCheck(total, opts.difficulty);
    if (check.success) {
      passedCount++;
      results.push({ name: ch.name, passed: true, damage: 0 });
    } else {
      const dmg = Math.max(
        1,
        rollDice(Math.max(1, opts.diceCount), Math.max(2, opts.diceSides)) + opts.bonus
      );
      const outcome = applyDamage(ch, dmg);
      results.push({ name: ch.name, passed: false, damage: dmg });
      damagedNotes.push(`${ch.name} (${outcome})`);
    }
  }

  const testedCount = results.length;
  const log =
    damagedNotes.length === 0
      ? `${opts.hazardLabel} [${opts.skillName}]: All ${testedCount} operatives cleared the hazard unscathed!`
      : `${opts.hazardLabel} [${opts.skillName}]: ${passedCount}/${testedCount} passed; injured: ${damagedNotes.join(', ')}.`;

  return { results, log };
}

// ============================================================================
// 4. Key-Item Helpers (PARTY_HAS_ITEM / TAKE_ITEM)
// ============================================================================

function matchesKeyItem(item: ItemTemplate, nameOrId: string | number): boolean {
  if (typeof nameOrId === 'number') {
    return item.id === nameOrId || item.itemType === nameOrId;
  }
  const needle = nameOrId.trim().toLowerCase();
  if (!needle) return false;
  if (item.name.trim().toLowerCase() === needle) return true;
  if (item.displayName && item.displayName.trim().toLowerCase() === needle) return true;
  return false;
}

/** PARTY_HAS_ITEM (opcode 0x32): True if any operative carries the target key item in inventory. */
export function partyHasKeyItem(party: Character[], nameOrId: string | number): boolean {
  for (const ch of party) {
    if (!Array.isArray(ch.inventory)) continue;
    if (ch.inventory.some((it) => matchesKeyItem(it, nameOrId))) {
      return true;
    }
  }
  return false;
}

/** Places a key item into the first living operative's pack with available capacity. */
export function givePartyKeyItem(party: Character[], item: ItemTemplate): boolean {
  const livingPcs = party.filter((c) => !c.isNpc && c.status !== 'Dead');
  const livingAll = party.filter((c) => c.status !== 'Dead');
  const ordered = [...livingPcs, ...livingAll.filter((c) => c.isNpc)];

  for (const ch of ordered) {
    if (giveItemSafe(ch, item, 16)) {
      return true;
    }
  }

  // Anti-softlock fallback for mandatory mission key items when every 16-slot pack is full
  if (item.notTreasure && ordered.length > 0) {
    return giveItemSafe(ordered[0], item, 24);
  }
  return false;
}

/** TAKE_ITEM: Removes 1 unit of the matching key item from the first operative holding it. */
export function takePartyKeyItem(party: Character[], nameOrId: string | number): boolean {
  for (const ch of party) {
    if (!Array.isArray(ch.inventory)) continue;
    const idx = ch.inventory.findIndex((it) => matchesKeyItem(it, nameOrId));
    if (idx === -1) continue;
    const target = ch.inventory[idx];
    if (!target.ammoClip && target.quantity > 1) {
      target.quantity -= 1;
    } else {
      ch.inventory.splice(idx, 1);
    }
    return true;
  }
  return false;
}

// ============================================================================
// 5. Four Auxiliary Playable Encounters / Sectors
// ============================================================================

export interface AuxiliaryMissionDef {
  eclKey: string;
  hubParent: 'salvation_hub' | 'solar_map' | 'venus_overland';
  title: string;
  subtitle: string;
  flagKey: string;
  hasSoloDuel?: boolean;
  hasCaptureSequence?: boolean;
  hasSkillHazard?: boolean;
  hasSpaceCombat?: boolean;
  companionRecruitKey?: string;
  guardMonsterIds: Array<{ id: number; count: number }>;
  rewardXp: number;
  rewardCredits: number;
  keyItemReward?: ItemTemplate;
}

function makeKeyItemTemplate(
  id: number,
  itemType: number,
  name: string,
  value = 0,
  notTreasure = true
): ItemTemplate {
  return {
    id,
    itemType,
    name,
    displayName: name,
    nameIds: [0, 0, 0],
    plus: 0,
    saveBonus: 0,
    flags: 0,
    readied: false,
    notTreasure,
    ammoClip: false,
    weight: 1,
    quantity: 1,
    value,
    special: [0, 0, 0],
  };
}

export const AUXILIARY_MISSIONS: AuxiliaryMissionDef[] = [
  {
    eclKey: 'ECL1_B18',
    hubParent: 'salvation_hub',
    title: 'NEO Orbital Outpost (Sector 1-18)',
    subtitle: 'Clear forward relay intruders and link up with an allied NEO specialist.',
    flagKey: 'aux_ecl1_b18_cleared',
    companionRecruitKey: 'ECL1_B18',
    guardMonsterIds: [
      { id: 41, count: 4 },
      { id: 32, count: 1 },
    ],
    rewardXp: 350,
    rewardCredits: 320,
    keyItemReward: makeKeyItemTemplate(9101, 25, 'NEO Relay Passcard', 0, true),
  },
  {
    eclKey: 'ECL2_B33',
    hubParent: 'solar_map',
    title: 'Derelict Auxiliary Deck (Sector 2-33)',
    subtitle: 'Zero-G lower engineering bays with lockdown recovery, hazard vents, and containment sweep.',
    flagKey: 'aux_ecl2_b33_cleared',
    hasCaptureSequence: true,
    hasSkillHazard: true,
    guardMonsterIds: [
      { id: 10, count: 3 },
      { id: 11, count: 2 },
      { id: 42, count: 2 },
    ],
    rewardXp: 550,
    rewardCredits: 500,
    keyItemReward: makeKeyItemTemplate(25, 25, 'Demo Charge', 100, false),
  },
  {
    eclKey: 'ECL5_B83',
    hubParent: 'venus_overland',
    title: 'Venusian Bio-Hazard Trench (Sector 5-83)',
    subtitle: 'Unstable ridge footing (Acrobatics hazard), champion duel challenge, and hostile patrol sweep.',
    flagKey: 'aux_ecl5_b83_cleared',
    hasSoloDuel: true,
    hasSkillHazard: true,
    guardMonsterIds: [
      { id: 28, count: 2 },
      { id: 30, count: 3 },
      { id: 34, count: 2 },
    ],
    rewardXp: 700,
    rewardCredits: 650,
    keyItemReward: makeKeyItemTemplate(9103, 29, 'Trench Override Key', 0, true),
  },
  {
    eclKey: 'ECL6_B95',
    hubParent: 'solar_map',
    title: 'Mercury Outer Defense Perimeter (Sector 6-95)',
    subtitle: 'Intercept blockade picket craft in orbit and clear the outer boarding garrison.',
    flagKey: 'aux_ecl6_b95_cleared',
    hasSpaceCombat: true,
    guardMonsterIds: [
      { id: 30, count: 4 },
      { id: 38, count: 2 },
    ],
    rewardXp: 950,
    rewardCredits: 1000,
    keyItemReward: makeKeyItemTemplate(9104, 25, 'Perimeter Clearance Cipher', 0, true),
  },
];

// ============================================================================
// 6. Spaceport (ECL6_B99) Specialty Gear Catalog
// ============================================================================

export interface SpaceportCatalogEntry {
  name: string;
  category: 'specialty' | 'heavy_weapon' | 'armor';
  desc: string;
  price: number;
  item: ItemTemplate;
}

interface CatalogBlueprint {
  templateId: number;
  itemType: number;
  name: string;
  category: 'specialty' | 'heavy_weapon' | 'armor';
  desc: string;
  fallbackPrice: number;
  fallbackWeight: number;
  fallbackAmmoClip: boolean;
  fallbackQty: number;
}

const SPACEPORT_BLUEPRINTS: CatalogBlueprint[] = [
  // Authentic OG Counter-Gear & Tactical Grenades
  {
    templateId: 28,
    itemType: 28,
    name: 'Breathing Mask',
    category: 'specialty',
    desc: 'Counter-gear: sealed respirator neutralizing Gas Grenades and toxic atmospheric hazards.',
    fallbackPrice: 40,
    fallbackWeight: 1,
    fallbackAmmoClip: true,
    fallbackQty: 0,
  },
  {
    templateId: 27,
    itemType: 27,
    name: 'Flash Goggles',
    category: 'specialty',
    desc: 'Counter-gear: auto-polarizing optics protecting operatives from Dazzle Grenade blindness.',
    fallbackPrice: 25,
    fallbackWeight: 1,
    fallbackAmmoClip: true,
    fallbackQty: 0,
  },
  {
    templateId: 26,
    itemType: 26,
    name: 'Personal ECM Unit',
    category: 'specialty',
    desc: 'Counter-gear: belt-mounted jammer piercing Chaff clouds and disrupting hostile lock-on.',
    fallbackPrice: 50,
    fallbackWeight: 1,
    fallbackAmmoClip: true,
    fallbackQty: 0,
  },
  {
    templateId: 30,
    itemType: 30,
    name: 'Zero-G Jetpack',
    category: 'specialty',
    desc: 'Thruster pack eliminating Zero-G movement penalties and enabling high-mobility combat boosts.',
    fallbackPrice: 1000,
    fallbackWeight: 10,
    fallbackAmmoClip: true,
    fallbackQty: 0,
  },
  {
    templateId: 34,
    itemType: 34,
    name: 'Gas Grenade',
    category: 'specialty',
    desc: 'Area chemical canister deploying a lingering toxic gas cloud (countered by Breathing Mask).',
    fallbackPrice: 50,
    fallbackWeight: 1,
    fallbackAmmoClip: false,
    fallbackQty: 1,
  },
  {
    templateId: 36,
    itemType: 36,
    name: 'Dazzle Grenade',
    category: 'specialty',
    desc: 'Optical flash charge blinding targets in blast radius (countered by Flash Goggles).',
    fallbackPrice: 50,
    fallbackWeight: 1,
    fallbackAmmoClip: false,
    fallbackQty: 1,
  },
  {
    templateId: 35,
    itemType: 35,
    name: 'Stun Grenade',
    category: 'specialty',
    desc: 'Concussive shock grenade dealing 1d4+2 and inflicting Stunned status on failed saves.',
    fallbackPrice: 50,
    fallbackWeight: 1,
    fallbackAmmoClip: false,
    fallbackQty: 1,
  },
  {
    templateId: 37,
    itemType: 37,
    name: 'Chaff Grenade',
    category: 'specialty',
    desc: 'Metallic foil cloud scrambling ranged optics (countered by Personal ECM Unit).',
    fallbackPrice: 50,
    fallbackWeight: 1,
    fallbackAmmoClip: false,
    fallbackQty: 1,
  },
  {
    templateId: 25,
    itemType: 25,
    name: 'Demo Charge',
    category: 'specialty',
    desc: 'Shaped breaching explosive required to force sealed blast doors and security vaults.',
    fallbackPrice: 100,
    fallbackWeight: 1,
    fallbackAmmoClip: false,
    fallbackQty: 1,
  },
  {
    templateId: 31,
    itemType: 31,
    name: 'Poison Antidote',
    category: 'specialty',
    desc: 'Broad-spectrum medical injector purging Poisoned status and bio-toxins immediately.',
    fallbackPrice: 400,
    fallbackWeight: 0,
    fallbackAmmoClip: false,
    fallbackQty: 1,
  },

  // Late-Game Heavy & Exotic Weapons
  {
    templateId: 17,
    itemType: 17,
    name: 'Plasma Thrower',
    category: 'heavy_weapon',
    desc: 'HEAVY • DMG 4d10 • RNG 20 • Superheated plasma projector tearing through armored targets.',
    fallbackPrice: 1600,
    fallbackWeight: 75,
    fallbackAmmoClip: true,
    fallbackQty: 10,
  },
  {
    templateId: 15,
    itemType: 15,
    name: 'Sonic Stunner',
    category: 'heavy_weapon',
    desc: 'EXOTIC • RNG 4 • Non-lethal acoustic wave projector incapacitating targets on failed save.',
    fallbackPrice: 380,
    fallbackWeight: 2,
    fallbackAmmoClip: true,
    fallbackQty: 10,
  },
  {
    templateId: 12,
    itemType: 12,
    name: 'Microwave Gun',
    category: 'heavy_weapon',
    desc: 'ENERGY • DMG 1d10 • RNG 16 • Directed-beam emitter effective against armored suits.',
    fallbackPrice: 400,
    fallbackWeight: 2,
    fallbackAmmoClip: true,
    fallbackQty: 10,
  },
  {
    templateId: 14,
    itemType: 14,
    name: 'Heat Gun',
    category: 'heavy_weapon',
    desc: 'THERMAL • DMG 2d6 • RNG 6 • Close-quarters thermal projector with high burst damage.',
    fallbackPrice: 500,
    fallbackWeight: 2,
    fallbackAmmoClip: true,
    fallbackQty: 10,
  },
  {
    templateId: 16,
    itemType: 16,
    name: 'Grenade Launcher',
    category: 'heavy_weapon',
    desc: 'HEAVY LAUNCHER • Extends all thrown grenades to Range 12 when readied in Launcher slot.',
    fallbackPrice: 500,
    fallbackWeight: 3,
    fallbackAmmoClip: true,
    fallbackQty: 0,
  },
  {
    templateId: 18,
    itemType: 18,
    name: 'Rocket Launcher',
    category: 'heavy_weapon',
    desc: 'HEAVY • DMG 5d10 • RNG 40 • Anti-armor warhead tube for high-priority assault targets.',
    fallbackPrice: 2000,
    fallbackWeight: 50,
    fallbackAmmoClip: true,
    fallbackQty: 10,
  },
  {
    templateId: 13,
    itemType: 13,
    name: 'Laser Rifle',
    category: 'heavy_weapon',
    desc: 'ENERGY • DMG 1d12 • RNG 120 • Long-range precision carbine with pinpoint accuracy.',
    fallbackPrice: 635,
    fallbackWeight: 5,
    fallbackAmmoClip: true,
    fallbackQty: 10,
  },

  // High-Tier Spaceport Armor
  {
    templateId: 22,
    itemType: 22,
    name: 'Heavy Body Armor',
    category: 'armor',
    desc: 'ARMOR +8 AC • Reinforced ballistic-composite combat plating.',
    fallbackPrice: 1700,
    fallbackWeight: 35,
    fallbackAmmoClip: true,
    fallbackQty: 0,
  },
  {
    templateId: 23,
    itemType: 23,
    name: 'Battle Armor',
    category: 'armor',
    desc: 'ARMOR +10 AC • Sealed powered-frame tactical battle suit.',
    fallbackPrice: 2500,
    fallbackWeight: 75,
    fallbackAmmoClip: true,
    fallbackQty: 0,
  },
  {
    templateId: 24,
    itemType: 24,
    name: 'Battle Armor w/ Fields',
    category: 'armor',
    desc: 'ARMOR +12 AC • Top-grade powered battle armor integrated with defensive force fields.',
    fallbackPrice: 3000,
    fallbackWeight: 80,
    fallbackAmmoClip: true,
    fallbackQty: 0,
  },
  {
    templateId: 79,
    itemType: 23,
    name: 'Martian Battle Armor',
    category: 'armor',
    desc: 'ARMOR +11 AC • Master-forged Martian heavy battle suit (+1 enhancement).',
    fallbackPrice: 5000,
    fallbackWeight: 75,
    fallbackAmmoClip: true,
    fallbackQty: 0,
  },
];

export function getSpaceportSpecialtyCatalog(
  bundle: GameDataBundle
): Array<{
  name: string;
  category: 'specialty' | 'heavy_weapon' | 'armor';
  desc: string;
  price: number;
  item: ItemTemplate;
}> {
  const out: SpaceportCatalogEntry[] = [];

  for (const bp of SPACEPORT_BLUEPRINTS) {
    const found = bundle.items.templates.find((t) => t.id === bp.templateId);
    const item: ItemTemplate = found
      ? {
          ...cloneItemTemplate(found),
          name: bp.name,
          displayName: bp.name,
        }
      : {
          id: bp.templateId,
          itemType: bp.itemType,
          name: bp.name,
          displayName: bp.name,
          nameIds: [0, 0, 0],
          plus: 0,
          saveBonus: 0,
          flags: bp.fallbackAmmoClip ? 32 : 0,
          readied: false,
          notTreasure: false,
          ammoClip: bp.fallbackAmmoClip,
          weight: bp.fallbackWeight,
          quantity: bp.fallbackQty,
          value: bp.fallbackPrice,
          special: [0, 0, 0],
        };

    const price = Math.max(10, found?.value || bp.fallbackPrice);
    out.push({
      name: bp.name,
      category: bp.category,
      desc: bp.desc,
      price,
      item,
    });
  }

  return out;
}
