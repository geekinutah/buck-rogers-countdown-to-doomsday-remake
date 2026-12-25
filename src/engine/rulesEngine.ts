import type {
  CareerDef,
  Character,
  ItemTemplate,
  ItemsData,
  PortraitStyle,
  RaceDef,
  RulesData,
} from './types';

export function rollDice(count: number, sides: number): number {
  let sum = 0;
  for (let i = 0; i < count; i++) {
    sum += 1 + Math.floor(Math.random() * sides);
  }
  return sum;
}

export function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, n));
}

export function abilityLookup(table: number[], stat: number): number {
  return table[clamp(stat, 1, table.length) - 1];
}

// T2-06: Sanitize character names against filesystem-illegal characters
export function sanitizeCharacterName(raw: string): string {
  return raw
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, '')
    .trim()
    .slice(0, 15);
}

// Roll best of six 3d6 per stat, then apply race adjustments & career minimums
export function rollAbilityScores(
  race: RaceDef,
  career: CareerDef
): [number, number, number, number, number, number, number] {
  const stats: number[] = [];
  for (let i = 0; i < 7; i++) {
    let best = 3;
    for (let attempt = 0; attempt < 6; attempt++) {
      best = Math.max(best, rollDice(3, 6));
    }
    const adjusted = Math.max(1, best + (race.statAdjust[i] ?? 0));
    stats.push(Math.max(adjusted, career.statMins[i] ?? 1));
  }
  return stats as [number, number, number, number, number, number, number];
}

export function rollStartingHp(rules: RulesData, career: CareerDef, con: number, level = 2): number {
  const rawConBonus = abilityLookup(rules.abilityTables.conLevelBonus, con);
  // Non-Warriors cap CON bonus at +2
  const conBonus = career.id === 3 ? rawConBonus : Math.min(2, rawConBonus);
  let total = 0;
  for (let lvl = 1; lvl <= level; lvl++) {
    const roll = Math.max(rollDice(1, career.hitDie), rollDice(1, career.hitDie));
    total += Math.max(1, roll + conBonus);
  }
  return total;
}

export function computeSaves(rules: RulesData, race: RaceDef, level: number): number[] {
  const tierBonus = Math.floor(level / 3); // -1 every 3rd level
  return rules.baseSaves.map((base, idx) =>
    Math.max(2, base - (race.saveAdjust[idx] ?? 0) - tierBonus)
  );
}

// T3-01 FIX: Signed saving throw calculation (Nat 1 always fails, Nat 20 always passes — combat_rules.cpp:140-144)
export function rollSavingThrow(
  targetThreshold: number,
  bonus: number,
  isBlind = false
): { roll: number; total: number; success: boolean } {
  const roll = rollDice(1, 20);
  const total = roll + bonus - (isBlind ? 4 : 0);
  const success = roll === 20 || (roll !== 1 && total >= targetThreshold);
  return { roll, total, success };
}

// T3-19 FIX: Validate prerequisites accurately (including COMPOSITION >= 20 on Art skill)
export function checkSkillPrerequisites(
  rules: RulesData,
  charSkills: Record<number, number>,
  skillId: number,
  careerId: number
): boolean {
  // Medic-exclusive skills 16..23
  if (skillId >= 16 && skillId <= 23 && careerId !== 2) {
    return false;
  }
  const req = rules.skillPrerequisites[String(skillId)];
  if (!req) return true;
  if (Array.isArray(req)) {
    return req.every((r) => (charSkills[r.skill] ?? 0) > r.gt);
  }
  if ('any' in req) {
    return req.any.some((r) => (charSkills[r.skill] ?? 0) > r.gt);
  }
  return true;
}

export function getSkillTotal(rules: RulesData, char: Character, skillId: number): number {
  const pts = char.skills[skillId] ?? 0;
  if (pts <= 0 || char.status === 'Dead' || char.status === 'Comatose') return 0;
  const def = rules.skills.find((s) => s.id === skillId);
  if (!def) return pts;
  const prereqOk = checkSkillPrerequisites(rules, char.skills, skillId, char.careerId);
  if (!prereqOk) return pts;
  const abilityIdx: Record<string, number> = {
    DEX: 1,
    INT: 3,
    WIS: 4,
    CHA: 5,
    TCH: 6,
  };
  const statVal = char.abilities[abilityIdx[def.ability] ?? 3] ?? 10;
  return Math.min(255, pts + statVal);
}

export function evaluateSkillCheck(
  skillTotal: number,
  difficulty: number
): { roll: number; scaledTarget: number; margin: number; tier: 0 | 1 | 2 | 3; success: boolean } {
  let scaled = skillTotal;
  if (difficulty === 0) scaled = skillTotal * 4;
  else if (difficulty === 1) scaled = skillTotal * 2;
  else if (difficulty === 3) scaled = Math.floor(skillTotal / 2);
  else if (difficulty >= 4) scaled = Math.floor(skillTotal / 4);

  const roll = rollDice(1, 100);
  const margin = scaled - roll;
  let tier: 0 | 1 | 2 | 3;
  if (margin >= 0) {
    tier = margin >= Math.floor(scaled / 2) ? 3 : 2;
  } else {
    tier = -margin <= scaled ? 1 : 0;
  }
  return { roll, scaledTarget: scaled, margin, tier, success: tier >= 2 };
}

// T3-06 FIX: Party-wide skill check compares best margin against the WINNING member's scaled target
export function partySkillCheck(
  rules: RulesData,
  party: Character[],
  skillId: number,
  difficulty: number
): { winner: Character | null; result: ReturnType<typeof evaluateSkillCheck> } {
  let bestChar: Character | null = null;
  let bestRes: ReturnType<typeof evaluateSkillCheck> | null = null;
  for (const ch of party) {
    if (ch.status === 'Dead' || ch.status === 'Comatose' || ch.status === 'Unconscious') continue;
    const total = getSkillTotal(rules, ch, skillId);
    const res = evaluateSkillCheck(total, difficulty);
    if (!bestRes || res.margin > bestRes.margin) {
      bestRes = res;
      bestChar = ch;
    }
  }
  return {
    winner: bestChar,
    result: bestRes ?? { roll: 100, scaledTarget: 0, margin: -100, tier: 0, success: false },
  };
}

// T3-21 FIX: Divvy matches divisor strictly to paid recipients (no lost NPC shares)
export function divvyCredits(party: Character[], totalCredits: number): number {
  const eligible = party.filter((c) => !c.isNpc && c.status !== 'Dead');
  if (eligible.length === 0 || totalCredits <= 0) return 0;
  const share = Math.floor(totalCredits / eligible.length);
  const remainder = totalCredits % eligible.length;
  eligible.forEach((c, idx) => {
    c.credits += share + (idx === 0 ? remainder : 0);
  });
  return share;
}

// T3-22 FIX: Full 32-bit credit transfer (no 16-bit 65,535 truncation)
export function transferCredits(from: Character, to: Character, amount: number): boolean {
  const clean = Math.floor(amount);
  if (clean <= 0 || clean > from.credits) return false;
  from.credits -= clean;
  to.credits += clean;
  return true;
}

// T3-20 FIX: Safe item addition checking 16-slot capacity BEFORE merging partial stacks
export function giveItemSafe(char: Character, item: ItemTemplate, maxSlots = 16): boolean {
  const clone: ItemTemplate = { ...item, special: [...item.special], nameIds: [...item.nameIds] };
  if (!clone.ammoClip && clone.quantity > 0) {
    const existing = char.inventory.find(
      (i) => !i.ammoClip && i.itemType === clone.itemType && i.name === clone.name
    );
    if (existing) {
      existing.quantity = Math.min(255, existing.quantity + clone.quantity);
      return true;
    }
  }
  if (char.inventory.length >= maxSlots) {
    return false;
  }
  char.inventory.push(clone);
  return true;
}

const SINGLE_EQUIP_SLOTS = new Set([0, 1, 2, 3, 4, 6, 7]);

function isStackableItem(it: ItemTemplate): boolean {
  return !it.ammoClip && (it.flags & 0x20) === 0;
}

function isSameStackItem(a: ItemTemplate, b: ItemTemplate): boolean {
  if (!isStackableItem(a) || !isStackableItem(b)) return false;
  if (a.itemType !== b.itemType) return false;
  if ((a.plus ?? 0) !== (b.plus ?? 0)) return false;
  return a.name === b.name || (a.id > 0 && a.id === b.id);
}

// sheet.cpp:94-102 — Carried weight excludes worn/readied armor (slot 1) and multiplies stackable weight by qty
export function computeCarriedWeight(items: ItemsData, ch: Character): number {
  let total = 0;
  for (const it of ch.inventory) {
    const def = items.itemTypes[it.itemType];
    if (def?.slot === 1 && it.readied) continue;
    const unitWeight = Math.max(0, it.weight || 0);
    const qty = isStackableItem(it) ? Math.max(1, it.quantity || 1) : 1;
    total += unitWeight * qty;
  }
  return total;
}

// sheet.cpp:72-73 (CalcMove): matches OG combat recalcMovement single threshold (half MV when > 1/2 allowance)
export function computeEffectiveMove(rules: RulesData, items: ItemsData, ch: Character): number {
  const baseMove = Math.max(1, ch.baseMove || 12);
  const allowance = Math.max(
    1,
    abilityLookup(rules.abilityTables.weightAllowance, ch.abilities[0] ?? 10)
  );
  const carried = computeCarriedWeight(items, ch);
  if (carried > allowance) {
    return Math.max(1, Math.floor(baseMove / 4));
  }
  if (carried > Math.floor(allowance / 2)) {
    return Math.max(1, Math.floor(baseMove / 2));
  }
  return baseMove;
}

// combat_ai.cpp (ready_toggle): enforce single-slot readying across ALL equippable slots
// (0=Weapon, 1=Armor, 2=Jetpack, 3=Goggles, 4=Mask, 6=Grenade Launcher, 7=ECM)
export function toggleReadyItem(items: ItemsData, ch: Character, invIndex: number): boolean {
  const item = ch.inventory[invIndex];
  if (!item) return false;
  if (item.readied) {
    item.readied = false;
    return true;
  }
  const slot = items.itemTypes[item.itemType]?.slot;
  if (slot !== undefined && SINGLE_EQUIP_SLOTS.has(slot)) {
    for (const other of ch.inventory) {
      if (other !== item && items.itemTypes[other.itemType]?.slot === slot) {
        other.readied = false;
      }
    }
  }
  item.readied = true;
  return true;
}

// gear.cpp:174-196 (halve): split a stackable item with quantity >= 2 into two stacks when slots < 16
export function halveInventoryStack(ch: Character, invIndex: number): boolean {
  const item = ch.inventory[invIndex];
  if (!item || !isStackableItem(item)) return false;
  if (ch.inventory.length >= 16) return false;
  const half = Math.floor((item.quantity || 0) / 2);
  if (half < 1) return false;

  const splitCopy: ItemTemplate = {
    ...item,
    special: [...item.special],
    nameIds: [...item.nameIds],
    readied: false,
    quantity: half,
  };
  item.quantity = item.quantity - half;
  ch.inventory.splice(invIndex + 1, 0, splitCopy);
  return true;
}

// gear.cpp / combat_after.cpp:693-731 (merge_stack): merge matching stackable items in inventory
export function joinInventoryStacks(ch: Character, invIndex: number): boolean {
  const target = ch.inventory[invIndex];
  if (!target || !isStackableItem(target)) return false;
  if (target.quantity <= 0) target.quantity = 1;

  const maxStack = Math.max(100, target.quantity);
  let merged = false;
  let targetIdx = invIndex;

  for (let j = 0; j < ch.inventory.length; ) {
    if (j === targetIdx) {
      j++;
      continue;
    }
    const other = ch.inventory[j];
    const current = ch.inventory[targetIdx];
    if (!other || !current || !isSameStackItem(current, other)) {
      j++;
      continue;
    }
    const otherQty = Math.max(1, other.quantity || 1);
    if (current.quantity + otherQty <= maxStack) {
      current.quantity += otherQty;
      ch.inventory.splice(j, 1);
      if (targetIdx > j) targetIdx--;
      merged = true;
      continue;
    }
    if (current.quantity < maxStack) {
      const space = maxStack - current.quantity;
      current.quantity = maxStack;
      other.quantity = otherQty - space;
      merged = true;
    }
    j++;
  }

  return merged;
}

// T2-07 & T3-07 FIX: Safe timed effect tick with proper segment->minute conversion (10 seg = 1 min)
export function advanceGameTimeEffects(
  party: Character[],
  amount: number,
  unit: 'segments' | 'minutes' | 'hours'
): void {
  const minutes =
    unit === 'segments' ? amount / 10 : unit === 'hours' ? amount * 60 : amount;
  for (const ch of party) {
    ch.effects = ch.effects.filter((ef) => {
      if (ef.duration === 0) return true; // permanent
      ef.duration -= minutes;
      return ef.duration > 0;
    });
  }
}

export const PORTRAIT_PRESETS: PortraitStyle[] = [
  {
    suitPrimary: '#1e4ea8',
    suitTrim: '#eab308',
    hairColor: '#f3d06b',
    skinTone: '#f5cfa8',
    visorAccent: '#38bdf8',
    callsign: 'NEO-01',
    hairStyle: 0,
  },
  {
    suitPrimary: '#8c4b27',
    suitTrim: '#f59e0b',
    hairColor: '#5c3317',
    skinTone: '#eec39a',
    visorAccent: '#22d3ee',
    callsign: 'NEO-02',
    hairStyle: 1,
  },
  {
    suitPrimary: '#991b1b',
    suitTrim: '#facc15',
    hairColor: '#1f2937',
    skinTone: '#d99b66',
    visorAccent: '#fb7185',
    callsign: 'NEO-03',
    hairStyle: 2,
  },
  {
    suitPrimary: '#0f766e',
    suitTrim: '#fde047',
    hairColor: '#b91c1c',
    skinTone: '#f7d5b5',
    visorAccent: '#34d399',
    callsign: 'NEO-04',
    hairStyle: 3,
  },
  {
    suitPrimary: '#4338ca',
    suitTrim: '#fbbf24',
    hairColor: '#e2e8f0',
    skinTone: '#e8b98a',
    visorAccent: '#a78bfa',
    callsign: 'NEO-05',
    hairStyle: 4,
  },
  {
    suitPrimary: '#7c2d12',
    suitTrim: '#fcd34d',
    hairColor: '#78350f',
    skinTone: '#c68642',
    visorAccent: '#f97316',
    callsign: 'NEO-06',
    hairStyle: 5,
  },
];

// Exact OG DOS default icon mapping from chargen.cpp (SetDefaultIcon)
export function getDefaultIconId(raceId: number, gender: 'male' | 'female', careerId: number): number {
  if (raceId === 5) return 17; // Tinker
  if (raceId === 6) {
    // Desert Runner (16=X-Bow, 23=Sword, 24=Brawler, 31=Rocketeer)
    if (gender === 'female') return 24;
    if (careerId === 3) return 23;
    if (careerId === 4) return 31;
    return 16;
  }
  const maleByCareer: Record<number, number> = { 1: 32, 2: 0, 3: 3, 4: 7, 5: 21 };
  const femaleByCareer: Record<number, number> = { 1: 33, 2: 1, 3: 6, 4: 15, 5: 25 };
  return (gender === 'male' ? maleByCareer : femaleByCareer)[careerId] ?? 0;
}

function buildStartingGrenade(items: ItemsData, careerId: number): ItemTemplate {
  // Warriors (3), Rocket Jocks (1), Scouts (6) start with 2x Frag Grenade (itemType 33)
  if (careerId === 1 || careerId === 3 || careerId === 6) {
    const tmpl = items.templates.find((t) => t.id === 33 || t.itemType === 33);
    if (tmpl) {
      return {
        ...tmpl,
        name: 'Frag Grenade',
        displayName: 'Frag Grenade',
        nameIds: [...tmpl.nameIds],
        special: [...tmpl.special],
        flags: 0,
        ammoClip: false,
        readied: false,
        quantity: 2,
      };
    }
    return {
      id: 33,
      itemType: 33,
      name: 'Frag Grenade',
      displayName: 'Frag Grenade',
      nameIds: [0, 16, 29],
      plus: 0,
      saveBonus: 0,
      flags: 0,
      readied: false,
      notTreasure: false,
      ammoClip: false,
      weight: 1,
      quantity: 2,
      value: 50,
      special: [0, 6, 128],
    };
  }

  // Engineers (4) and Rogues (5) start with 1x Chaff Grenade (itemType 37)
  if (careerId === 4 || careerId === 5) {
    const tmpl = items.templates.find((t) => t.id === 37 || t.itemType === 37);
    if (tmpl) {
      return {
        ...tmpl,
        name: 'Chaff Grenade',
        displayName: 'Chaff Grenade',
        nameIds: [...tmpl.nameIds],
        special: [...tmpl.special],
        flags: 0,
        ammoClip: false,
        readied: false,
        quantity: 1,
      };
    }
    return {
      id: 37,
      itemType: 37,
      name: 'Chaff Grenade',
      displayName: 'Chaff Grenade',
      nameIds: [0, 16, 33],
      plus: 0,
      saveBonus: 0,
      flags: 0,
      readied: false,
      notTreasure: false,
      ammoClip: false,
      weight: 1,
      quantity: 1,
      value: 50,
      special: [0, 8, 128],
    };
  }

  // Medics (2) and other careers start with 1x Stun Grenade (itemType 35)
  const tmpl = items.templates.find((t) => t.id === 35 || t.itemType === 35);
  if (tmpl) {
    return {
      ...tmpl,
      name: 'Stun Grenade',
      displayName: 'Stun Grenade',
      nameIds: [...tmpl.nameIds],
      special: [...tmpl.special],
      flags: 0,
      ammoClip: false,
      readied: false,
      quantity: 1,
    };
  }
  return {
    id: 35,
    itemType: 35,
    name: 'Stun Grenade',
    displayName: 'Stun Grenade',
    nameIds: [0, 16, 31],
    plus: 0,
    saveBonus: 0,
    flags: 0,
    readied: false,
    notTreasure: false,
    ammoClip: false,
    weight: 1,
    quantity: 1,
    value: 50,
    special: [0, 12, 128],
  };
}

export function createNewCharacter(
  rules: RulesData,
  items: ItemsData,
  opts: {
    name: string;
    gender: 'male' | 'female';
    raceId: number;
    careerId: number;
    abilities?: [number, number, number, number, number, number, number];
    skills?: Record<number, number>;
    iconId?: number;
    portraitIndex?: number;
    weaponSpec?: number;
    hpMaxOverride?: number;
  }
): Character {
  const race = rules.races.find((r) => r.id === opts.raceId) ?? rules.races[0];
  const career = rules.careers.find((c) => c.id === opts.careerId) ?? rules.careers[0];
  const abilities = opts.abilities ?? rollAbilityScores(race, career);
  const hpMax =
    typeof opts.hpMaxOverride === 'number' && opts.hpMaxOverride >= 1
      ? Math.round(opts.hpMaxOverride)
      : rollStartingHp(rules, career, abilities[2], 2);

  const startingSkills: Record<number, number> = { ...(opts.skills ?? {}) };
  if (Object.keys(startingSkills).length === 0) {
    // Apply default career allocation (80 pts distributed across career skills)
    career.careerSkills.forEach((sid, idx) => {
      startingSkills[sid] = (startingSkills[sid] ?? 0) + (idx < 4 ? 15 : 5);
    });
  }
  // Always apply career free +10 bonuses (Rocket Jock 51..59, Rogue stealth/security),
  // even when custom starting skills are provided (chargen.cpp / skills.cpp FreeSkillLevel).
  if (career.bonusSkills) {
    for (const sid of career.bonusSkills) {
      startingSkills[sid] = Math.min(95, (startingSkills[sid] ?? 0) + 10);
    }
  }

  // Starting free gear from ITEM0 (#10 Rocket Pistol readied for reliable ROF, #7 Bolt Gun, #20 Armor, #4 Sword)
  const boltGun = items.templates.find((t) => t.id === 7);
  const armor = items.templates.find((t) => t.id === 20);
  const rocketPistol = items.templates.find((t) => t.id === 10);
  const monoSword = items.templates.find((t) => t.id === 4);
  const inventory: ItemTemplate[] = [];
  if (rocketPistol) {
    inventory.push({
      ...rocketPistol,
      nameIds: [...rocketPistol.nameIds],
      special: [...rocketPistol.special],
      quantity: 60,
      readied: true,
    });
  }
  if (boltGun) {
    inventory.push({
      ...boltGun,
      nameIds: [...boltGun.nameIds],
      special: [...boltGun.special],
      quantity: 100,
      readied: !rocketPistol,
    });
  }
  if (armor) {
    inventory.push({
      ...armor,
      nameIds: [...armor.nameIds],
      special: [...armor.special],
      readied: true,
    });
  }
  if (monoSword) {
    inventory.push({
      ...monoSword,
      nameIds: [...monoSword.nameIds],
      special: [...monoSword.special],
      readied: false,
    });
  }
  // Authentic career-appropriate tactical grenades from Act 1
  inventory.push(buildStartingGrenade(items, career.id));
  // Starting Field Med-Kit (2 charges) so every operative can stabilize/heal in tactical combat
  inventory.push({
    id: 9001,
    itemType: 31,
    name: 'Field Med-Kit',
    nameIds: [0, 0, 0],
    plus: 0,
    saveBonus: 0,
    flags: 0,
    readied: false,
    notTreasure: false,
    ammoClip: false,
    weight: 1,
    quantity: 2,
    value: 80,
    special: [0, 0, 0],
  });

  const chosenIcon = opts.iconId ?? getDefaultIconId(race.id, opts.gender, career.id);
  const chosenPortrait = opts.portraitIndex ?? chosenIcon;
  const preset = PORTRAIT_PRESETS[chosenIcon % PORTRAIT_PRESETS.length];

  const created: Character & { age?: number } = {
    uid: `char_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    name: sanitizeCharacterName(opts.name) || 'Operative',
    gender: opts.gender,
    raceId: race.id,
    careerId: career.id,
    level: 2,
    age: 18 + rollDice(1, 6),
    abilities,
    saves: computeSaves(rules, race, 2),
    hpMax,
    hpCurrent: hpMax,
    negativeHp: 0,
    xp: career.xpTable[0] ?? 1250,
    credits: 1000,
    baseMove: race.baseMove,
    baseAC: 50,
    iconId: chosenIcon,
    portraitId: chosenPortrait,
    portraitTheme: { ...preset },
    skills: startingSkills,
    weaponSpecializations: career.id === 3 ? [opts.weaponSpec ?? 7] : [],
    inventory,
    stash: [],
    effects: [],
    status: 'Okay',
    side: 0,
  };
  return created;
}

export function createDefaultNeoSquad(rules: RulesData, items: ItemsData): Character[] {
  const templates = [
    { name: 'Vance', gender: 'male' as const, raceId: 1, careerId: 1, iconId: 32, portraitIndex: 32 },
    { name: 'Kira', gender: 'female' as const, raceId: 2, careerId: 3, iconId: 6, portraitIndex: 6 },
    { name: 'Dr. Solis', gender: 'female' as const, raceId: 3, careerId: 2, iconId: 1, portraitIndex: 1 },
    { name: 'Jax', gender: 'male' as const, raceId: 5, careerId: 4, iconId: 17, portraitIndex: 17 },
    { name: 'Talia', gender: 'female' as const, raceId: 4, careerId: 5, iconId: 28, portraitIndex: 28 },
    { name: 'Korak', gender: 'male' as const, raceId: 6, careerId: 3, iconId: 23, portraitIndex: 23 },
  ];
  return templates.map((t) => createNewCharacter(rules, items, t));
}
