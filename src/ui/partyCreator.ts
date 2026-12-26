import type { Character, ItemsData, RulesData, SkillDef } from '../engine/types';
import {
  abilityLookup,
  checkSkillPrerequisites,
  createDefaultNeoSquad,
  createNewCharacter,
  getDefaultIconId,
  rollAbilityScores,
  rollStartingHp,
  sanitizeCharacterName,
} from '../engine/rulesEngine';
import { computeDerivedAC } from '../engine/combatEngine';
import { getSkillInfo, SKILL_TAG_STYLES } from '../engine/skillDescriptions';
import { getIconUrl, renderCharacterPortraitSvg } from './portraitCanvas';

const ABILITY_LABELS = ['STR', 'DEX', 'CON', 'INT', 'WIS', 'CHA', 'TCH'];
const ABILITY_FULL_NAMES = [
  'Strength (melee hit/dmg & carry limit)',
  'Dexterity (ranged hit, Armor Class & initiative)',
  'Constitution (bonus Hit Points per level)',
  'Intelligence (tech & science skill base)',
  'Wisdom (medical, notice & survival skill base)',
  'Charisma (social, bluff & leadership skill base)',
  'Tech (repair, hacking & engineering skill base)',
];
const ABILITY_IDX: Record<string, number> = {
  STR: 0,
  DEX: 1,
  CON: 2,
  INT: 3,
  WIS: 4,
  CHA: 5,
  TCH: 6,
};

function escapeHtmlAttr(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function formatSigned(n: number): string {
  return n >= 0 ? `+${n}` : String(n);
}

const RACE_GENDER_NAMES: Record<number, { female: string[]; male: string[] }> = {
  1: {
    // Terran
    female: ['Kira', 'Elena', 'Tessa', 'Nadia', 'Sora', 'Rina', 'Celine', 'Maya'],
    male: ['Vance', 'Cole', 'Marcus', 'Grant', 'Rico', 'Jace', 'Devon', 'Kemp'],
  },
  2: {
    // Martian
    female: ['Zara', 'Sable', 'Asha', 'Lyra', 'Talia', 'Kaelin', 'Vexa', 'Rhea'],
    male: ['Kade', 'Orin', 'Thane', 'Bram', 'Tarek', 'Soren', 'Dax', 'Corvus'],
  },
  3: {
    // Venusian
    female: ['Liana', 'Seren', 'Mirela', 'Sylvi', 'Vela', 'Nysa', 'Cleo', 'Iris'],
    male: ['Lucian', 'Dorian', 'Ronan', 'Torin', 'Kellan', 'Cass', 'Ario', 'Beno'],
  },
  4: {
    // Mercurian
    female: ['Nova', 'Helia', 'Vesper', 'Sienna', 'Echo', 'Cinder', 'Riva', 'Solis'],
    male: ['Sol', 'Cyrus', 'Flint', 'Baird', 'Valk', 'Pyro', 'Kael', 'Roux'],
  },
  5: {
    // Tinker
    female: ['Pip', 'Trix', 'Bina', 'Kiki', 'Wren', 'Zizi', 'Mina', 'Fay'],
    male: ['Jax', 'Kip', 'Bix', 'Toby', 'Fizz', 'Nib', 'Zed', 'Wick'],
  },
  6: {
    // Desert Runner
    female: ['Kora', 'Shara', 'Rakka', 'Sura', 'Valka', 'Dara', 'Tazra', 'Nara'],
    male: ['Korak', 'Garr', 'Rokk', 'Krag', 'Drak', 'Borr', 'Taz', 'Vorn'],
  },
};

const CAREER_CALLSIGN_FLAVOR: Record<number, { prefixes: string[]; tags: string[] }> = {
  1: {
    // Rocket Jock
    prefixes: ['Ace', 'Jet', 'Capt'],
    tags: ['Star', 'Viper', 'Comet', 'Wing', 'Mach'],
  },
  2: {
    // Medic
    prefixes: ['Dr.', 'Doc', 'Med'],
    tags: ['Pulse', 'Vita', 'Patch', 'Cure', 'Mercy'],
  },
  3: {
    // Warrior
    prefixes: ['Sgt', 'Vang'],
    tags: ['Iron', 'Blade', 'Grit', 'Fang', 'Steel'],
  },
  4: {
    // Engineer
    prefixes: ['Tech', 'Eng'],
    tags: ['Volt', 'Bolt', 'Spark', 'Coil', 'Gear'],
  },
  5: {
    // Rogue
    prefixes: ['Sly', 'Jinx'],
    tags: ['Shade', 'Ghost', 'Lynx', 'Vex', 'Fox'],
  },
};

function generateOperativeCallsign(
  raceId: number,
  careerId: number,
  gender: 'male' | 'female',
  usedNames: Set<string>
): string {
  const pool = RACE_GENDER_NAMES[raceId]?.[gender] ?? RACE_GENDER_NAMES[1][gender];
  const flavor = CAREER_CALLSIGN_FLAVOR[careerId] ?? CAREER_CALLSIGN_FLAVOR[1];

  const candidates: string[] = [];
  for (const first of pool) {
    for (const prefix of flavor.prefixes) {
      const full = sanitizeCharacterName(`${prefix} ${first}`);
      if (full.length <= 15) candidates.push(full);
    }
    for (const tag of flavor.tags) {
      const full = sanitizeCharacterName(`${first} ${tag}`);
      if (full.length <= 15) candidates.push(full);
    }
  }

  const fresh = candidates.filter((c) => !usedNames.has(c.toLowerCase()));
  const pickFrom = fresh.length > 0 ? fresh : candidates;
  return pickFrom[Math.floor(Math.random() * pickFrom.length)] ?? 'Vance';
}

function formatSkillPrerequisiteHint(rules: RulesData, skillId: number, careerId: number): string {
  if (skillId >= 16 && skillId <= 23 && careerId !== 2) {
    return 'Requires Medic career';
  }
  const req = rules.skillPrerequisites[String(skillId)];
  if (!req) return '';
  const fmt = (r: { skill: number; gt: number }) => {
    const name = rules.skills.find((s) => s.id === r.skill)?.name ?? `Skill #${r.skill}`;
    return `${name} ≥ ${r.gt + 1}`;
  };
  if (Array.isArray(req)) {
    return `Requires ${req.map(fmt).join(' & ')}`;
  }
  if ('any' in req) {
    return `Requires ${req.any.map(fmt).join(' or ')}`;
  }
  return '';
}

interface IconCatalogEntry {
  id: number;
  label: string;
  defaultRace: number;
  gender: string;
  archetype: string;
}

export interface PartyCreatorCallbacks {
  onBackToTitle: () => void;
  onLaunchCampaign: (party: Character[]) => void;
}

interface WeaponSpecGuide {
  roleTag: string;
  availability: 'Starts in Kit' | 'Shop / Loot';
  strengths: string;
  weaknesses: string;
}

const WEAPON_SPEC_GUIDES: Record<number, WeaponSpecGuide> = {
  1: {
    roleTag: 'LIGHT MELEE',
    availability: 'Shop / Loot',
    strengths: 'Ultra-cheap backup blade; uses STR hit/damage bonus and never needs ammo.',
    weaknesses: 'Lowest damage (1d3) and strictly adjacent range; outclassed immediately by Mono Sword.',
  },
  2: {
    roleTag: 'COMPACT MELEE',
    availability: 'Shop / Loot',
    strengths: 'Monofilament edge deals 1d6 × 2/rd with full STR bonus and zero ammo cost.',
    weaknesses: 'Melee-only (range 1) and weaker per swing than Sword (1d8) or Mono Sword (1d10).',
  },
  3: {
    roleTag: 'MELEE BLADE',
    availability: 'Shop / Loot',
    strengths: 'Reliable 1d6 × 2/rd boarding blade; scales with STR and ignores Zero-G recoil.',
    weaknesses: 'Adjacent range only; outdamaged by Mono Sword which Warriors already start with.',
  },
  4: {
    roleTag: 'HEAVY MELEE',
    availability: 'Shop / Loot',
    strengths: 'Solid 1d8 × 2/rd melee damage plus full STR bonus; never runs dry on long missions.',
    weaknesses: 'Requires closing to adjacent tiles and still lags behind the starting Mono Sword (1d10).',
  },
  5: {
    roleTag: 'HEAVY SLUG',
    availability: 'Shop / Loot',
    strengths: 'Respectable 1d8 single-bolt punch at short range (8 tiles); slow 2/rd shot burn lasts between camps.',
    weaknesses: 'Slow 2/rd fire rate, short 8-tile range, and outclassed by Rocket Pistol & Laser Pistol.',
  },
  6: {
    roleTag: 'RAPID SLUG',
    availability: 'Shop / Loot',
    strengths: 'Highest fire rate in the game (6/rd!) — multiplies +1 Spec damage 6× per round vs low-AC foes.',
    weaknesses: 'Tiny 1d3 base damage struggles against heavy armor and burns through its ammo counter very fast between camps.',
  },
  7: {
    roleTag: 'RAPID SLUG',
    availability: 'Starts in Kit',
    strengths: 'High 4/rd fire rate multiplies +1 Spec damage cleanly; medium range (16) and already in your starting kit (100 rds).',
    weaknesses: 'Modest 1d4 base damage per bolt falls off late-game against heavily armored RAM bots.',
  },
  8: {
    roleTag: 'ELITE MELEE',
    availability: 'Shop / Loot',
    strengths: 'Best melee weapon in the game (1d10 × 2/rd + STR dmg + Spec bonus); zero ammo, great in Zero-G.',
    weaknesses: 'Range 1 only — you must close distance while enemy gunners fire first (buy at Armory or salvage).',
  },
  9: {
    roleTag: 'ENERGY PISTOL',
    availability: 'Shop / Loot',
    strengths: 'Strong 3/rd fire rate, long 32-tile range, reliable 1d8 energy hits, and steady ammo economy.',
    weaknesses: 'Not in your starting kit (buy at Salvation) and lower burst than Rocket Pistol or Microwave Gun.',
  },
  10: {
    roleTag: 'ASSAULT PISTOL',
    availability: 'Shop / Loot',
    strengths: 'Top-tier all-rounder: huge 1d10 × 4/rd burst (4× Spec damage!) and range 16 — worth buying early at Salvation.',
    weaknesses: 'Not in starting kit (starts with Bolt Gun); medium range (16) and burns ammo quickly during long firefights.',
  },
  11: {
    roleTag: 'HEAVY RIFLE',
    availability: 'Shop / Loot',
    strengths: 'Massive 2d8 per shot at extreme 80-tile range — dominates wide outdoor Mars & Venus battlefields.',
    weaknesses: 'Slower 2/rd fire rate (less Spec bonus per round) and must be bought or salvaged after Act 1.',
  },
  12: {
    roleTag: 'ENERGY BURST',
    availability: 'Shop / Loot',
    strengths: 'Devastating 1d10 × 4/rd rapid microwave fire — matches Rocket Pistol burst with microwave damage.',
    weaknesses: 'Not in starting kit; shorter 16-tile range than rifles and burns ammo quickly at 4 shots/round.',
  },
  13: {
    roleTag: 'SNIPER RIFLE',
    availability: 'Shop / Loot',
    strengths: 'Longest reach in the game (120 tiles) with crisp 1d12 laser hits and zero ballistic drop.',
    weaknesses: 'Only 2/rd fire rate, must be purchased later, and lower raw burst than Rocket Pistol up close.',
  },
  14: {
    roleTag: 'CLOSE THERMAL',
    availability: 'Shop / Loot',
    strengths: 'Heavy 2d6 thermal blasts melt biological enemies in tight ship corridors and cramped bunkers.',
    weaknesses: 'Very short 6-tile range, slow 2/rd fire rate, and weak in wide outdoor skirmishes.',
  },
  15: {
    roleTag: 'NON-LETHAL',
    availability: 'Shop / Loot',
    strengths: 'Incapacitates organic targets without lethal damage (Spec adds +1 Hit).',
    weaknesses: 'Deals 0 HP damage (no +1 Spec damage bonus), tiny 4-tile range, and useless against robots.',
  },
};

type InspectedBriefingItem =
  | { kind: 'skill'; id: number }
  | { kind: 'ability'; index: number }
  | { kind: 'vital'; id: 'hp' | 'ac' | 'thac0' | 'move' }
  | { kind: 'weapon'; itemType: number };

export class PartyCreatorUI {
  private party: Character[] = [];
  private savedCustomRoster: Character[] = [];
  private iconCatalog: IconCatalogEntry[] = [];
  private draftName = '';
  private draftGender: 'male' | 'female' = 'female';
  private draftRaceId = 1;
  private draftCareerId = 1;
  private draftIconId = 33; // Default Female Rocket Jock from OG chargen.cpp
  private draftWeaponSpec = 7; // Default Bolt Gun (authentic OG starting weapon)
  private draftAbilities: [number, number, number, number, number, number, number] = [14, 16, 14, 14, 13, 15, 13];
  private draftHpMax = 12;
  private draftSkills: Record<number, number> = {};
  private careerPointsLeft = 80;
  private generalPointsLeft = 40;
  private generalSlotsUsed = 0; // T3-18 FIX: strictly tracks General skills only!
  private generalSkillFilter = '';
  private inspectedItem: InspectedBriefingItem | null = null;
  private inspectedSkillId: number | null = null;

  constructor(
    private container: HTMLElement,
    private rules: RulesData,
    private items: ItemsData,
    private cbs: PartyCreatorCallbacks
  ) {
    this.resetDraft();
    this.loadSavedRoster();
    void this.loadIconCatalog();
  }

  private async loadIconCatalog(): Promise<void> {
    try {
      const res = await fetch('/data/icons_catalog.json');
      if (res.ok) {
        this.iconCatalog = (await res.json()) as IconCatalogEntry[];
        this.render();
      }
    } catch {
      // fallback labels if catalog unavailable
    }
  }

  public getParty(): Character[] {
    return this.party;
  }

  public setParty(p: Character[]): void {
    this.party = p;
    this.saveRoster();
  }

  private loadSavedRoster(): void {
    // Always open Create 6-Person Party with a blank 0/6 squad; keep any prior custom roster opt-in only.
    this.party = [];
    try {
      const raw = localStorage.getItem('brctd_remake_custom_party_v2');
      if (raw) {
        const parsed = JSON.parse(raw) as Character[];
        if (Array.isArray(parsed) && parsed.length > 0) {
          this.savedCustomRoster = parsed.slice(0, 6);
          return;
        }
      }
    } catch {
      // T2-06: safely ignore damaged saved roster
    }
    this.savedCustomRoster = [];
  }

  private saveRoster(): void {
    try {
      if (this.party.length > 0) {
        this.savedCustomRoster = [...this.party];
        localStorage.setItem('brctd_remake_custom_party_v2', JSON.stringify(this.party));
      } else {
        localStorage.removeItem('brctd_remake_custom_party_v2');
      }
    } catch {
      // ignore storage quota error
    }
  }

  private resetDraft(): void {
    const race = this.rules.races.find((r) => r.id === this.draftRaceId) ?? this.rules.races[0];
    if (!race.allowedCareers.includes(this.draftCareerId)) {
      this.draftCareerId = race.allowedCareers[0] ?? 1;
    }
    const career = this.rules.careers.find((c) => c.id === this.draftCareerId) ?? this.rules.careers[0];
    this.draftAbilities = rollAbilityScores(race, career);
    this.draftHpMax = rollStartingHp(this.rules, career, this.draftAbilities[2], 2);
    this.draftIconId = getDefaultIconId(race.id, this.draftGender, career.id);
    this.draftSkills = {};
    this.careerPointsLeft = 80;
    this.generalPointsLeft = 40;
    this.generalSlotsUsed = 0;
    this.generalSkillFilter = '';
    this.inspectedSkillId = career.careerSkills[0] ?? null;
    this.inspectedItem = this.inspectedSkillId !== null ? { kind: 'skill', id: this.inspectedSkillId } : null;
  }

  private buildDraftPreview(): Character {
    return createNewCharacter(this.rules, this.items, {
      name: this.draftName || 'Operative',
      gender: this.draftGender,
      raceId: this.draftRaceId,
      careerId: this.draftCareerId,
      abilities: [...this.draftAbilities],
      skills: { ...this.draftSkills },
      iconId: this.draftIconId,
      portraitIndex: this.draftIconId,
      weaponSpec: this.draftWeaponSpec,
      hpMaxOverride: this.draftHpMax,
    });
  }

  private computeLiveSkillTotal(def: SkillDef, bonusSkillSet: Set<number>): number {
    const pts = (this.draftSkills[def.id] ?? 0) + (bonusSkillSet.has(def.id) ? 10 : 0);
    if (pts <= 0) return 0;
    const statVal = this.draftAbilities[ABILITY_IDX[def.ability] ?? 3] ?? 10;
    return Math.min(255, pts + statVal);
  }

  private computeCharacterSkillTotal(ch: Character, def: SkillDef): { pts: number; total: number } {
    const pts = ch.skills[def.id] ?? 0;
    if (pts <= 0) return { pts: 0, total: 0 };
    const statVal = ch.abilities[ABILITY_IDX[def.ability] ?? 3] ?? 10;
    return { pts, total: Math.min(255, pts + statVal) };
  }

  private renderSquadSkillCoverageHtml(
    skillId: number | null,
    activeCareer: RulesData['careers'][number],
    bonusSkillSet: Set<number>
  ): string {
    const def =
      (skillId !== null ? this.rules.skills.find((s) => s.id === skillId) : null) ??
      this.rules.skills.find((s) => s.id === activeCareer.careerSkills[0]) ??
      null;
    if (!def) {
      return `
        <div class="text-xs font-mono text-slate-400">
          Hover over any Career or General skill on the right to see your squad's coverage.
        </div>
      `;
    }

    const info = getSkillInfo(def.id);
    const tagCls = SKILL_TAG_STYLES[info.tag];

    const memberRows = this.party.map((ch) => {
      const { pts, total } = this.computeCharacterSkillTotal(ch, def);
      const careerName = this.rules.careers.find((c) => c.id === ch.careerId)?.name ?? '';
      return { ch, pts, total, careerName };
    });

    const maxEnlisted = memberRows.reduce((m, r) => Math.max(m, r.total), 0);
    const trainedCount = memberRows.filter((r) => r.total > 0).length;
    const draftPts = (this.draftSkills[def.id] ?? 0) + (bonusSkillSet.has(def.id) ? 10 : 0);
    const draftTotal = this.computeLiveSkillTotal(def, bonusSkillSet);
    const draftLabel = this.draftName.trim() || 'Current Draft';
    const bestEnlisted = maxEnlisted > 0 ? memberRows.find((r) => r.total === maxEnlisted) : null;

    return `
      <div class="space-y-2.5">
        <div class="flex items-start justify-between gap-2 border-b border-slate-800 pb-2">
          <div class="min-w-0">
            <div class="text-[10px] font-mono tracking-[0.22em] text-sky-400 uppercase">SQUAD SKILL COVERAGE</div>
            <div class="flex flex-wrap items-center gap-1.5 mt-0.5">
              <span class="text-sm font-mono font-black text-amber-300 leading-tight">${escapeHtmlAttr(def.name)}</span>
              <span class="text-[10px] font-mono text-slate-400">${def.ability}</span>
              <span class="px-1.5 py-0.2 rounded border text-[9px] font-mono font-bold ${tagCls}">${info.tag}</span>
            </div>
          </div>
          <div class="shrink-0 text-right font-mono">
            <div class="text-[9px] text-slate-400 uppercase">TRAINED</div>
            <div class="text-xs font-black ${trainedCount > 0 ? 'text-emerald-300' : 'text-amber-300'}">${trainedCount}/${this.party.length || 6}</div>
          </div>
        </div>

        ${
          this.party.length === 0
            ? `<div class="rounded-lg bg-slate-950/70 border border-dashed border-slate-700/90 px-3 py-2.5 text-[11px] font-mono text-slate-400">
                No operatives enlisted yet. As you build your 6-person squad, each member's level in <span class="text-amber-200">${escapeHtmlAttr(def.name)}</span> appears here.
              </div>`
            : `
              <div class="px-2.5 py-1.5 rounded-md font-mono text-[11px] border ${
                bestEnlisted
                  ? 'bg-emerald-950/35 border-emerald-500/40 text-emerald-200'
                  : 'bg-amber-950/35 border-amber-500/45 text-amber-200'
              }">
                ${
                  bestEnlisted
                    ? `★ TOP SPECIALIST: <strong>${escapeHtmlAttr(bestEnlisted.ch.name)}</strong> (${bestEnlisted.total}%)`
                    : `⚠ NO ENLISTED SQUAD MEMBER HAS THIS SKILL YET`
                }
              </div>

              <div class="space-y-1.5">
                ${memberRows
                  .map(({ ch, pts, total, careerName }) => {
                    const isBest = total > 0 && total === maxEnlisted;
                    const barPct = Math.min(100, Math.round((total / 80) * 100));
                    return `
                      <div class="flex items-center gap-2 rounded-md px-2 py-1.5 border ${
                        isBest
                          ? 'bg-emerald-950/30 border-emerald-400/50'
                          : total > 0
                          ? 'bg-slate-950/80 border-sky-400/30'
                          : 'bg-slate-950/45 border-slate-800/80'
                      }">
                        <div class="w-7 h-7 rounded overflow-hidden shrink-0 border ${
                          isBest ? 'border-emerald-400' : 'border-slate-700'
                        }">${renderCharacterPortraitSvg(ch)}</div>
                        <div class="min-w-0 flex-1 space-y-1">
                          <div class="flex items-center justify-between gap-1.5 font-mono">
                            <span class="text-xs font-bold truncate ${total > 0 ? 'text-slate-100' : 'text-slate-500'}">${escapeHtmlAttr(ch.name)}</span>
                            <span class="text-[10px] shrink-0 ${
                              isBest ? 'text-emerald-300 font-black' : total > 0 ? 'text-sky-300 font-bold' : 'text-slate-600'
                            }">
                              ${total > 0 ? `${total}%` : '—'}
                            </span>
                          </div>
                          <div class="flex items-center gap-2">
                            <div class="flex-1 h-1.5 rounded-full bg-slate-800 overflow-hidden">
                              <div class="h-full rounded-full ${
                                isBest ? 'bg-emerald-400' : total > 0 ? 'bg-sky-400' : 'bg-slate-700'
                              }" style="width: ${barPct}%"></div>
                            </div>
                            <span class="text-[9px] font-mono text-slate-500 shrink-0">${
                              pts > 0 ? `${pts}pt` : escapeHtmlAttr(careerName.slice(0, 6))
                            }</span>
                          </div>
                        </div>
                      </div>
                    `;
                  })
                  .join('')}
              </div>
            `
        }

        ${
          this.party.length < 6
            ? (() => {
                const draftBarPct = Math.min(100, Math.round((draftTotal / 80) * 100));
                return `
                  <div class="pt-2 border-t border-slate-800/90">
                    <div class="text-[9px] font-mono uppercase tracking-wider text-amber-300/90 mb-1">ACTIVE RECRUIT (IN PROGRESS)</div>
                    <div class="flex items-center justify-between gap-2 rounded-md px-2.5 py-1.5 bg-amber-950/25 border border-amber-400/45 font-mono">
                      <div class="min-w-0 flex-1 space-y-1">
                        <div class="flex items-center justify-between gap-2">
                          <span id="squad-coverage-draft-name" class="text-xs font-bold text-amber-200 truncate">${escapeHtmlAttr(draftLabel)}</span>
                          <span class="text-xs font-black ${draftTotal > 0 ? 'text-amber-300' : 'text-slate-500'}">
                            ${draftTotal > 0 ? `${draftTotal}%` : 'UNTRAINED'}
                          </span>
                        </div>
                        <div class="flex items-center gap-2">
                          <div class="flex-1 h-1.5 rounded-full bg-slate-800 overflow-hidden">
                            <div class="h-full rounded-full bg-amber-400" style="width: ${draftBarPct}%"></div>
                          </div>
                          <span class="text-[9px] text-slate-400 shrink-0">${draftPts > 0 ? `${draftPts}pt` : '0pt'}</span>
                        </div>
                      </div>
                    </div>
                  </div>
                `;
              })()
            : ''
        }
      </div>
    `;
  }

  private renderBriefingHtml(
    item: InspectedBriefingItem | null,
    ctx: {
      activeRace: RulesData['races'][number];
      activeCareer: RulesData['careers'][number];
      bonusSkillSet: Set<number>;
      conHpPerLevel: number;
      minStartingHp: number;
      maxStartingHp: number;
      dexAcAdj: number;
      unarmoredAc: number;
      armoredAc: number;
      armorName: string;
      armorBonus: number;
      strHit: number;
      strDmg: number;
      dexHit: number;
      thac0: number;
      weightAllowance: number;
    }
  ): string {
    if (!item) {
      return `
        <div class="text-xs font-mono text-slate-400">
          Hover or click any Attribute, Combat Stat (HP / AC / THAC0 / Move), or Skill to see how it works in combat, space flight, and exploration.
        </div>
      `;
    }

    if (item.kind === 'ability') {
      const i = item.index;
      const val = this.draftAbilities[i] ?? 10;
      const raceAdj = ctx.activeRace.statAdjust[i] ?? 0;
      const careerMin = ctx.activeCareer.statMins[i] ?? 3;
      const meta: Array<{ title: string; tag: string; desc: string; readoutLabel: string; readoutVal: string; readoutSub: string }> = [
        {
          title: 'STRENGTH (STR)',
          tag: 'ATTRIBUTE',
          desc: 'Determines melee attack accuracy, melee weapon & unarmed damage bonus, and maximum carried weight before encumbrance slows combat movement.',
          readoutLabel: 'MELEE / CARRY',
          readoutVal: `${formatSigned(ctx.strHit)} Hit / ${formatSigned(ctx.strDmg)} Dmg`,
          readoutSub: `Carry cap: ${ctx.weightAllowance} wt`,
        },
        {
          title: 'DEXTERITY (DEX)',
          tag: 'ATTRIBUTE',
          desc: 'Crucial for almost every operative: improves ranged weapon accuracy (pistols, rifles, grenades), lowers your Armor Class (harder to hit), and boosts Pilot Rocket, Zero-G, Stealth, and Lockpicking.',
          readoutLabel: 'AC / RANGED',
          readoutVal: `${formatSigned(-ctx.dexAcAdj)} AC • ${formatSigned(ctx.dexHit)} Rng`,
          readoutSub: `Adds +${val}% to DEX skills`,
        },
        {
          title: 'CONSTITUTION (CON)',
          tag: 'ATTRIBUTE',
          desc: 'Adds bonus Hit Points at every level (starting at Level 2 and on every promotion). Warriors get the full CON bonus; other careers cap at +2 HP per level.',
          readoutLabel: 'HP BONUS',
          readoutVal: `${formatSigned(ctx.conHpPerLevel)} HP / LVL`,
          readoutSub: ctx.activeCareer.id === 3 ? 'Warrior uncapped' : 'Non-Warrior max +2',
        },
        {
          title: 'INTELLIGENCE (INT)',
          tag: 'ATTRIBUTE',
          desc: 'Base attribute added directly to scientific, hacking, and tactical skills including Battle Tactics (combat initiative), Programming, Cryptography, Astrogation, and Ship Lore.',
          readoutLabel: 'SKILL BASE',
          readoutVal: `+${val}%`,
          readoutSub: 'Added to trained INT skills',
        },
        {
          title: 'WISDOM (WIS)',
          tag: 'ATTRIBUTE',
          desc: 'Base attribute added to perception, survival, and medical judgment skills including Notice (spotting traps & hidden caches), Diagnose, Tracking, and Planetary Survival.',
          readoutLabel: 'SKILL BASE',
          readoutVal: `+${val}%`,
          readoutSub: 'Added to trained WIS skills',
        },
        {
          title: 'CHARISMA (CHA)',
          tag: 'ATTRIBUTE',
          desc: 'Base attribute added to social and command skills including Fast Talk/Convince (bluffing space patrols & checkpoints), Intimidate (rattling enemies), and Leadership (controlling allied NPCs).',
          readoutLabel: 'SKILL BASE',
          readoutVal: `+${val}%`,
          readoutSub: 'Added to trained CHA skills',
        },
        {
          title: 'TECH (TCH)',
          tag: 'ATTRIBUTE',
          desc: '25th-century technical aptitude added directly to engineering, medical, and shipboard skills: Jury Rig, Repair Hull/Engines/Sensors, Bypass Security, Commo & Sensor Operation, and all Medic Treat skills.',
          readoutLabel: 'SKILL BASE',
          readoutVal: `+${val}%`,
          readoutSub: 'Added to trained TCH skills',
        },
      ];
      const m = meta[i] ?? meta[0];
      return `
        <div class="flex flex-wrap items-start justify-between gap-2">
          <div class="space-y-1 min-w-0 flex-1">
            <div class="flex flex-wrap items-center gap-2">
              <span class="text-xs font-mono font-black text-amber-300">${m.title}</span>
              <span class="px-1.5 py-0.5 rounded border text-[9px] font-mono font-bold bg-sky-500/20 text-sky-300 border-sky-400/50">${m.tag}</span>
              <span class="text-[10px] font-mono text-slate-300">Score: <strong class="text-white">${val}</strong></span>
              <span class="text-[10px] font-mono text-sky-300">${escapeHtmlAttr(ctx.activeRace.name)} Adj: ${formatSigned(raceAdj)}</span>
              <span class="text-[10px] font-mono text-slate-400">${escapeHtmlAttr(ctx.activeCareer.name)} Min: ${careerMin}</span>
            </div>
            <p class="text-xs text-slate-200 leading-relaxed">${m.desc}</p>
          </div>
          <div class="shrink-0 rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-right font-mono">
            <div class="text-[9px] text-slate-400 uppercase">${m.readoutLabel}</div>
            <div class="text-sm font-black text-emerald-300">${m.readoutVal}</div>
            <div class="text-[9px] text-slate-400">${m.readoutSub}</div>
          </div>
        </div>
      `;
    }

    if (item.kind === 'vital') {
      const vitals: Record<
        'hp' | 'ac' | 'thac0' | 'move',
        { title: string; tag: string; tagCls: string; desc: string; label: string; val: string; sub: string }
      > = {
        hp: {
          title: 'STARTING HIT POINTS (HP)',
          tag: 'SURVIVABILITY',
          tagCls: 'bg-emerald-500/20 text-emerald-300 border-emerald-400/50',
          desc: `All NEO recruits start at Level 2. HP is rolled using the classic Gold Box "best of two" d${ctx.activeCareer.hitDie} roll per level plus CON modifier (${formatSigned(ctx.conHpPerLevel)}/lvl). Clicking REROLL STATS & HP re-rolls both attributes and HP, and Enlist locks in this exact number.`,
          label: 'HP RANGE',
          val: `${this.draftHpMax} HP`,
          sub: `Possible: ${ctx.minStartingHp}–${ctx.maxStartingHp}`,
        },
        ac: {
          title: 'ARMOR CLASS (CLASSIC GOLD BOX AC)',
          tag: 'DEFENSE',
          tagCls: 'bg-sky-500/20 text-sky-300 border-sky-400/50',
          desc: `Classic descending Armor Class — LOWER is harder to hit (AC 2 beats AC 6; AC 10 is unarmored baseline). Calculated from Base 10 minus worn ${ctx.armorName} (-${ctx.armorBonus}) and DEX defense bonus (${formatSigned(-ctx.dexAcAdj)}). Upgrading to Combat or Powered Armor lowers AC further.`,
          label: 'ARMORED / BASE',
          val: `AC ${ctx.armoredAc}`,
          sub: `Unarmored: AC ${ctx.unarmoredAc}`,
        },
        thac0: {
          title: 'THAC0 & ATTACK MODIFIERS',
          tag: 'OFFENSE',
          tagCls: 'bg-amber-500/20 text-amber-300 border-amber-400/50',
          desc: `THAC0 ("To Hit Armor Class 0") is the d20 roll needed to hit AC 0 — LOWER is better (Warriors improve fastest). To hit a target, roll + hit bonuses must reach (THAC0 − target AC). Melee uses STR (${formatSigned(ctx.strHit)} Hit / ${formatSigned(ctx.strDmg)} Dmg); firearms use DEX (${formatSigned(ctx.dexHit)} Hit).${
            ctx.activeCareer.id === 3 ? ' Warriors also get +1 Hit / +1 Dmg with their Specialized Weapon!' : ''
          }`,
          label: 'LEVEL 2 THAC0',
          val: `${ctx.thac0}`,
          sub: `Melee ${formatSigned(ctx.strHit)}/${formatSigned(ctx.strDmg)} • Rng ${formatSigned(ctx.dexHit)}`,
        },
        move: {
          title: 'MOVEMENT RATE & STARTING KIT',
          tag: 'MOBILITY & GEAR',
          tagCls: 'bg-purple-500/20 text-purple-300 border-purple-400/50',
          desc: `Tactical tiles this operative can move per combat round (${ctx.activeRace.name} base MV ${ctx.activeRace.baseMove}). Carrying more than half your STR weight allowance (${Math.floor(ctx.weightAllowance / 2)} wt) halves combat speed (worn armor does not count against carry weight). Every recruit starts with the authentic 1990 NEO issue kit: 1,000 CR, Bolt Gun (100 rds), and ${ctx.armorName}.`,
          label: 'BASE SPEED',
          val: `MV ${ctx.activeRace.baseMove}`,
          sub: `Half MV > ${Math.floor(ctx.weightAllowance / 2)} wt`,
        },
      };
      const v = vitals[item.id];
      return `
        <div class="flex flex-wrap items-start justify-between gap-2">
          <div class="space-y-1 min-w-0 flex-1">
            <div class="flex flex-wrap items-center gap-2">
              <span class="text-xs font-mono font-black text-amber-300">${v.title}</span>
              <span class="px-1.5 py-0.5 rounded border text-[9px] font-mono font-bold ${v.tagCls}">${v.tag}</span>
            </div>
            <p class="text-xs text-slate-200 leading-relaxed">${escapeHtmlAttr(v.desc)}</p>
          </div>
          <div class="shrink-0 rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-right font-mono">
            <div class="text-[9px] text-slate-400 uppercase">${v.label}</div>
            <div class="text-sm font-black text-amber-200">${v.val}</div>
            <div class="text-[9px] text-slate-400">${v.sub}</div>
          </div>
        </div>
      `;
    }

    if (item.kind === 'weapon') {
      const tmpl = this.items.templates.find((t) => t.itemType === item.itemType && t.id <= 15);
      const def = this.items.itemTypes[item.itemType];
      const guide = WEAPON_SPEC_GUIDES[item.itemType];
      if (!tmpl || !def || !guide) return '';
      const rof = Math.max(1, Math.round((def.attacksPerTwoRounds || 2) / 2));
      const dmgStr = def.diceSides > 0 ? `${def.diceCount}d${def.diceSides}` : 'Stun (0 HP)';
      const specBonusNote = item.itemType === 15 ? '+1 Hit (Stun only)' : `+1 Hit / +${rof} Dmg/rd`;
      return `
        <div class="flex flex-wrap items-start justify-between gap-2">
          <div class="space-y-1 min-w-0 flex-1">
            <div class="flex flex-wrap items-center gap-2">
              <span class="text-xs font-mono font-black text-amber-300">SPECIALIZATION: ${escapeHtmlAttr(tmpl.name.toUpperCase())}</span>
              <span class="px-1.5 py-0.5 rounded border text-[9px] font-mono font-bold bg-amber-500/20 text-amber-200 border-amber-400/50">${guide.roleTag}</span>
              <span class="px-1.5 py-0.5 rounded border text-[9px] font-mono font-bold ${
                guide.availability === 'Starts in Kit'
                  ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/50'
                  : 'bg-slate-800 text-slate-300 border-slate-600'
              }">${guide.availability}</span>
              <span class="text-[10px] font-mono text-sky-300">${escapeHtmlAttr(def.weaponClassName || 'Weapon')} • Range ${def.range || 1}</span>
            </div>
            <p class="text-xs text-emerald-200 leading-snug"><strong class="text-emerald-400">Strengths:</strong> ${escapeHtmlAttr(guide.strengths)}</p>
            <p class="text-xs text-rose-200/90 leading-snug"><strong class="text-rose-400">Weaknesses:</strong> ${escapeHtmlAttr(guide.weaknesses)}</p>
          </div>
          <div class="shrink-0 rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-right font-mono">
            <div class="text-[9px] text-slate-400 uppercase">DMG × ROF</div>
            <div class="text-sm font-black text-amber-200">${dmgStr} × ${rof}/rd</div>
            <div class="text-[9px] text-emerald-300">${specBonusNote}</div>
          </div>
        </div>
      `;
    }

    const def = this.rules.skills.find((s) => s.id === item.id);
    if (!def) return '';
    const info = getSkillInfo(def.id);
    const tagCls = SKILL_TAG_STYLES[info.tag];
    const prereqOk = checkSkillPrerequisites(this.rules, this.draftSkills, def.id, ctx.activeCareer.id);
    const prereqHint = formatSkillPrerequisiteHint(this.rules, def.id, ctx.activeCareer.id);
    const statVal = this.draftAbilities[ABILITY_IDX[def.ability] ?? 3] ?? 10;
    const alloc = this.draftSkills[def.id] ?? 0;
    const freeBonus = ctx.bonusSkillSet.has(def.id) ? 10 : 0;
    const effTotal = alloc + freeBonus > 0 ? Math.min(255, alloc + freeBonus + statVal) : 0;

    return `
      <div class="flex flex-wrap items-start justify-between gap-2">
        <div class="space-y-1 min-w-0 flex-1">
          <div class="flex flex-wrap items-center gap-2">
            <span class="text-xs font-mono font-black text-amber-300">${escapeHtmlAttr(def.name)}</span>
            <span class="px-1.5 py-0.5 rounded border text-[9px] font-mono font-bold ${tagCls}">${info.tag}</span>
            <span class="text-[10px] font-mono text-sky-300">Base Stat: ${def.ability} (${statVal})</span>
            ${
              freeBonus > 0
                ? `<span class="text-[10px] font-mono text-emerald-400 font-bold">Career Bonus +10</span>`
                : ''
            }
            ${
              prereqHint
                ? `<span class="text-[10px] font-mono ${prereqOk ? 'text-emerald-300' : 'text-amber-300 font-bold'}">${
                    prereqOk ? '✓' : '⚠'
                  } ${escapeHtmlAttr(prereqHint)}</span>`
                : ''
            }
          </div>
          <p class="text-xs text-slate-200 leading-relaxed">${escapeHtmlAttr(info.description)}</p>
        </div>
        <div class="shrink-0 rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-right font-mono">
          <div class="text-[9px] text-slate-400 uppercase">EFFECTIVE ROLL</div>
          <div class="text-sm font-black ${effTotal > 0 ? 'text-emerald-300' : 'text-slate-500'}">
            ${effTotal > 0 ? `${effTotal}%` : 'UNTRAINED'}
          </div>
          <div class="text-[9px] text-slate-400">
            ${alloc + freeBonus > 0 ? `${alloc + freeBonus} pts + ${statVal} ${def.ability}` : `Add +5 to train`}
          </div>
        </div>
      </div>
    `;
  }

  public render(resetSkillScroll = false): void {
    const prevCareerScroll = resetSkillScroll
      ? 0
      : this.container.querySelector<HTMLElement>('#career-skills-scroll')?.scrollTop ?? 0;
    const prevGeneralScroll = resetSkillScroll
      ? 0
      : this.container.querySelector<HTMLElement>('#general-skills-scroll')?.scrollTop ?? 0;
    const prevContainerScroll = this.container.scrollTop;
    const prevWindowX = window.scrollX;
    const prevWindowY = window.scrollY;

    const playableRaces = this.rules.races.filter((r) => r.playable);
    const activeRace = playableRaces.find((r) => r.id === this.draftRaceId) ?? playableRaces[0];
    const allowedCareers = this.rules.careers.filter(
      (c) => c.playable && activeRace.allowedCareers.includes(c.id)
    );
    const activeCareer = allowedCareers.find((c) => c.id === this.draftCareerId) ?? allowedCareers[0];
    const preview = this.buildDraftPreview();

    // Classic Gold Box derived combat preview (matching OG Character Sheet)
    const rawConBonus = abilityLookup(this.rules.abilityTables.conLevelBonus, this.draftAbilities[2]);
    const conHpPerLevel = activeCareer.id === 3 ? rawConBonus : Math.min(2, rawConBonus);
    const minStartingHp = Math.max(2, (1 + conHpPerLevel) * 2);
    const maxStartingHp = Math.max(2, (activeCareer.hitDie + conHpPerLevel) * 2);
    const dexAcAdj = abilityLookup(this.rules.abilityTables.dexArmorAdj, this.draftAbilities[1]);
    const unarmoredAc = 10 - dexAcAdj;
    const armoredAc = 60 - computeDerivedAC(this.rules, this.items, preview, false);
    const readiedArmor = preview.inventory.find(
      (it) => it.readied && this.items.itemTypes[it.itemType]?.slot === 1
    );
    const armorDef = readiedArmor ? this.items.itemTypes[readiedArmor.itemType] : null;
    const armorBonus = (armorDef?.armorBonus ?? 0) + (readiedArmor?.plus ?? 0);
    const strHit = abilityLookup(this.rules.abilityTables.strToHitAdj, this.draftAbilities[0]);
    const strDmg = abilityLookup(this.rules.abilityTables.strDamageAdj, this.draftAbilities[0]);
    const dexHit = abilityLookup(this.rules.abilityTables.dexMissileAdj, this.draftAbilities[1]);
    const weightAllowance = abilityLookup(this.rules.abilityTables.weightAllowance, this.draftAbilities[0]);
    const thac0 = 60 - (activeCareer.baseCombatByLevel[2] ?? 41);

    const careerSkillIds = activeCareer.careerSkills;
    const bonusSkillSet = new Set<number>(activeCareer.bonusSkills ?? []);
    if (this.inspectedSkillId === null && careerSkillIds[0] !== undefined) {
      this.inspectedSkillId = careerSkillIds[0];
    }
    const totalSkillPointsLeft = this.careerPointsLeft + this.generalPointsLeft;
    const canEnlist = this.party.length < 6 && totalSkillPointsLeft === 0;
    const remainingParts: string[] = [];
    if (this.careerPointsLeft > 0) remainingParts.push(`${this.careerPointsLeft} Career`);
    if (this.generalPointsLeft > 0) remainingParts.push(`${this.generalPointsLeft} General`);
    const briefingCtx = {
      activeRace,
      activeCareer,
      bonusSkillSet,
      conHpPerLevel,
      minStartingHp,
      maxStartingHp,
      dexAcAdj,
      unarmoredAc,
      armoredAc,
      armorName: readiedArmor?.name ?? 'Standard Armor',
      armorBonus,
      strHit,
      strDmg,
      dexHit,
      thac0,
      weightAllowance,
    };
    const allGeneralSkills = this.rules.skills
      .filter((s) => s.offered && !careerSkillIds.includes(s.id) && (s.id < 16 || s.id > 23 || activeCareer.id === 2))
      .sort((a, b) => a.name.localeCompare(b.name));
    const filterTerm = this.generalSkillFilter.trim().toLowerCase();
    const generalSkills = filterTerm
      ? allGeneralSkills.filter((s) => {
          const info = getSkillInfo(s.id);
          return (
            s.name.toLowerCase().includes(filterTerm) ||
            s.ability.toLowerCase().includes(filterTerm) ||
            info.tag.toLowerCase().includes(filterTerm) ||
            info.shortHint.toLowerCase().includes(filterTerm)
          );
        })
      : allGeneralSkills;

    const iconMeta = this.iconCatalog[this.draftIconId];
    const weaponChoices = this.items.templates.filter((t) => {
      const def = this.items.itemTypes[t.itemType];
      return def && def.slot === 0 && t.itemType >= 1 && t.itemType <= 15 && t.id <= 15;
    });

    this.container.innerHTML = `
      <div class="max-w-7xl mx-auto p-4 sm:p-6 space-y-5">
        <header class="flex flex-wrap items-center justify-between gap-4 border-b border-amber-400/35 pb-4">
          <div class="flex items-center gap-3">
            <button id="btn-back-title" type="button" class="px-3 py-2 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 hover:border-amber-400/60 text-xs font-mono font-bold text-slate-200 transition cursor-pointer">
              ← BACK TO TITLE
            </button>
            <div>
              <div class="text-xs font-mono tracking-[0.3em] text-sky-400 uppercase">NEO PERSONNEL REGISTRY // GOLD BOX SUITE</div>
              <h1 class="text-2xl sm:text-3xl font-black tracking-wide text-amber-300">6-PERSON SQUAD CREATION</h1>
            </div>
          </div>
          <div class="flex flex-wrap gap-2">
            ${
              this.party.length === 0 && this.savedCustomRoster.length > 0
                ? `<button id="btn-load-last-squad" type="button" class="px-3.5 py-2 rounded bg-slate-800 hover:bg-slate-700 border border-emerald-400/50 text-xs font-mono text-emerald-200 cursor-pointer">
                    LOAD SAVED SQUAD (${this.savedCustomRoster.length})
                  </button>`
                : ''
            }
            <button id="btn-quick-squad" type="button" class="px-3.5 py-2 rounded bg-slate-800 hover:bg-slate-700 border border-sky-400/50 text-xs font-mono text-sky-200 cursor-pointer">
              QUICK-FILL NEO SQUAD (6)
            </button>
            <button id="btn-launch-game" type="button" ${this.party.length === 0 ? 'disabled' : ''} class="px-5 py-2 rounded bg-amber-400 hover:bg-amber-300 disabled:opacity-40 text-slate-950 font-mono font-black text-xs tracking-wider uppercase shadow-lg shadow-amber-500/25 cursor-pointer">
              DEPLOY SQUAD (${this.party.length}/6) →
            </button>
          </div>
        </header>

        <div class="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <!-- Left: Active 6-Person Party Roster + Live Squad Skill Coverage -->
          <div class="lg:col-span-4 space-y-4">
            <section class="bg-slate-900/90 border border-amber-400/30 rounded-xl p-4 space-y-3">
              <div class="flex items-center justify-between">
                <h2 class="text-sm font-mono font-bold text-amber-300 uppercase tracking-wider">ACTIVE SQUAD (${this.party.length}/6)</h2>
                <button id="btn-clear-party" type="button" class="text-[11px] font-mono text-rose-400 hover:text-rose-300 cursor-pointer">CLEAR ALL</button>
              </div>
              <div class="space-y-2">
                ${Array.from({ length: 6 }, (_, i) => {
                  const ch = this.party[i];
                  if (!ch) {
                    return `<div class="rounded-lg border border-dashed border-slate-700 px-3 py-3 text-xs font-mono text-slate-500">SLOT ${i + 1} — OPEN</div>`;
                  }
                  const rName = this.rules.races.find((r) => r.id === ch.raceId)?.name ?? '';
                  const cName = this.rules.careers.find((c) => c.id === ch.careerId)?.name ?? '';
                  const chAc = 60 - computeDerivedAC(this.rules, this.items, ch, false);
                  return `
                    <div class="flex items-center gap-2.5 rounded-lg bg-slate-950/80 border border-sky-400/30 p-2">
                      <div class="w-12 h-12 rounded overflow-hidden shrink-0 border border-amber-400/60">${renderCharacterPortraitSvg(ch)}</div>
                      <img src="${getIconUrl(ch.iconId ?? ch.portraitId, 'ready')}" alt="" class="w-9 h-9 shrink-0 bg-slate-900/80 rounded border border-slate-700 p-0.5" style="image-rendering:pixelated"/>
                      <div class="min-w-0 flex-1">
                        <div class="font-bold text-sm text-amber-200 truncate">${escapeHtmlAttr(ch.name)}</div>
                        <div class="text-[11px] font-mono text-sky-300">${rName} ${cName} • L${ch.level}</div>
                        <div class="text-[10px] font-mono text-emerald-400">HP ${ch.hpMax} • AC ${chAc} • ${ch.credits} CR</div>
                      </div>
                      <button data-remove-idx="${i}" type="button" class="px-2 py-1 rounded bg-rose-950/80 hover:bg-rose-800 text-rose-200 text-[10px] font-mono cursor-pointer">DROP</button>
                    </div>
                  `;
                }).join('')}
              </div>
            </section>

            <!-- Live Squad Skill Coverage (replaces noisy hover tooltips on skills) -->
            <section id="squad-skill-coverage" class="lg:sticky lg:top-4 bg-slate-900/90 border border-sky-400/35 rounded-xl p-4 shadow-lg shadow-slate-950/60">
              ${this.renderSquadSkillCoverageHtml(this.inspectedSkillId, activeCareer, bonusSkillSet)}
            </section>
          </div>

          <!-- Right: Operative Builder -->
          <section class="lg:col-span-8 bg-slate-900/90 border border-sky-400/30 rounded-xl p-4 sm:p-5 space-y-4">
            <!-- Top Row: High-Res OVA Portrait + Form Fields -->
            <div class="flex flex-wrap items-start gap-4">
              <div class="flex flex-col items-center gap-2 shrink-0">
                <div class="w-36 h-36 rounded-lg overflow-hidden border-2 border-amber-400 shadow-lg shadow-amber-500/15">
                  ${renderCharacterPortraitSvg(preview)}
                </div>
                <div class="text-[10px] font-mono text-amber-300 uppercase tracking-wider text-center max-w-[144px] truncate">
                  #${String(this.draftIconId).padStart(2, '0')} ${iconMeta?.label ?? 'Operative'}
                </div>
              </div>

              <div class="flex-1 min-w-[230px] grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div class="block">
                  <label for="inp-name" class="text-[11px] font-mono text-sky-300 uppercase">Callsign / Name</label>
                  <div class="mt-1 flex items-center gap-1.5">
                    <input id="inp-name" type="text" maxlength="15" value="${escapeHtmlAttr(this.draftName)}" placeholder="Enter callsign..." class="min-w-0 flex-1 rounded bg-slate-950 border border-slate-700 focus:border-amber-400 px-2.5 py-1.5 text-sm text-white placeholder:text-slate-500 outline-none"/>
                    <button id="btn-auto-name" type="button" title="Generate a callsign tailored to Race, Career & Gender" class="shrink-0 px-2.5 py-1.5 rounded bg-sky-900/80 hover:bg-sky-700 border border-sky-400/60 text-[11px] font-mono font-bold text-sky-200 cursor-pointer">
                      🎲 AUTO
                    </button>
                  </div>
                </div>
                <label class="block">
                  <span class="text-[11px] font-mono text-sky-300 uppercase">Gender</span>
                  <select id="sel-gender" class="mt-1 w-full rounded bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-sm text-white">
                    <option value="female" ${this.draftGender === 'female' ? 'selected' : ''}>Female</option>
                    <option value="male" ${this.draftGender === 'male' ? 'selected' : ''}>Male</option>
                  </select>
                </label>
                <label class="block">
                  <span class="text-[11px] font-mono text-sky-300 uppercase">Race (Gold Box)</span>
                  <select id="sel-race" class="mt-1 w-full rounded bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-sm text-white">
                    ${playableRaces.map((r) => `<option value="${r.id}" ${r.id === this.draftRaceId ? 'selected' : ''}>${r.name} (Move ${r.baseMove})</option>`).join('')}
                  </select>
                </label>
                <label class="block">
                  <span class="text-[11px] font-mono text-sky-300 uppercase">Career</span>
                  <select id="sel-career" class="mt-1 w-full rounded bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-sm text-white">
                    ${allowedCareers.map((c) => `<option value="${c.id}" ${c.id === this.draftCareerId ? 'selected' : ''}>${c.name} (d${c.hitDie} HP)</option>`).join('')}
                  </select>
                </label>
                ${
                  activeCareer.id === 3
                    ? (() => {
                        const selDef = this.items.itemTypes[this.draftWeaponSpec];
                        const selGuide = WEAPON_SPEC_GUIDES[this.draftWeaponSpec];
                        const selRof = Math.max(1, Math.round((selDef?.attacksPerTwoRounds || 2) / 2));
                        const selDmg =
                          selDef && selDef.diceSides > 0
                            ? `${selDef.diceCount}d${selDef.diceSides}`
                            : 'Stun (0 HP)';
                        return `<div class="block sm:col-span-2 space-y-1.5">
                        <div class="flex flex-wrap items-center justify-between gap-2">
                          <label for="sel-wpn-spec" class="text-[11px] font-mono text-amber-300 uppercase">Warrior Weapon Specialization (+1 Hit / +1 Dmg per Attack)</label>
                          ${
                            selGuide
                              ? `<span class="px-1.5 py-0.5 rounded border text-[9px] font-mono font-bold ${
                                  selGuide.availability === 'Starts in Kit'
                                    ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/50'
                                    : 'bg-slate-800 text-slate-300 border-slate-600'
                                }">${selGuide.availability}</span>`
                              : ''
                          }
                        </div>
                        <select id="sel-wpn-spec" class="w-full rounded bg-slate-950 border border-amber-400/50 px-2.5 py-1.5 text-xs font-mono text-amber-200">
                          ${weaponChoices
                            .map((w) => {
                              const wd = this.items.itemTypes[w.itemType];
                              const wg = WEAPON_SPEC_GUIDES[w.itemType];
                              const rof = Math.max(1, Math.round((wd?.attacksPerTwoRounds || 2) / 2));
                              const dmg = wd && wd.diceSides > 0 ? `${wd.diceCount}d${wd.diceSides}` : 'Stun';
                              const rng = wd?.range === 1 ? 'Melee' : `Rng ${wd?.range ?? 1}`;
                              const kitTag = wg?.availability === 'Starts in Kit' ? ' ★ Kit' : '';
                              return `<option value="${w.itemType}" ${w.itemType === this.draftWeaponSpec ? 'selected' : ''}>${escapeHtmlAttr(w.name)} — ${dmg} × ${rof}/rd • ${rng} (${escapeHtmlAttr(wd?.weaponClassName ?? 'Weapon')})${kitTag}</option>`;
                            })
                            .join('')}
                        </select>
                        ${
                          selDef && selGuide
                            ? `<div id="wpn-spec-summary" class="rounded-md bg-slate-950/90 border border-amber-400/30 px-2.5 py-2 text-[11px] space-y-1">
                                <div class="flex flex-wrap items-center gap-2 font-mono text-[10px]">
                                  <span class="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-400/40 text-amber-200 font-bold">${selGuide.roleTag}</span>
                                  <span class="text-sky-300">DMG <strong class="text-white">${selDmg}</strong></span>
                                  <span class="text-sky-300">ROF <strong class="text-white">${selRof}/rd</strong></span>
                                  <span class="text-sky-300">RNG <strong class="text-white">${selDef.range === 1 ? 'Melee (1)' : `${selDef.range} tiles`}</strong></span>
                                  <span class="text-emerald-300">${this.draftWeaponSpec === 15 ? '+1 Hit' : `+1 Hit / +${selRof} Dmg/rd`}</span>
                                </div>
                                <div class="text-emerald-200/95 leading-snug"><span class="font-mono font-bold text-emerald-400">+ PRO:</span> ${escapeHtmlAttr(selGuide.strengths)}</div>
                                <div class="text-rose-200/90 leading-snug"><span class="font-mono font-bold text-rose-400">− CON:</span> ${escapeHtmlAttr(selGuide.weaknesses)}</div>
                              </div>`
                            : ''
                        }
                      </div>`;
                      })()
                    : ''
                }
              </div>
            </div>

            <!-- OG 6x6 CHARS.DAX Icon Picker + Live Ready / Action Preview -->
            <div class="bg-slate-950/85 border border-amber-400/35 rounded-lg p-3.5">
              <div class="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                <div>
                  <span class="text-xs font-mono font-bold text-amber-300 uppercase">OG ICON SELECT (CHARS.DAX 6×6)</span>
                  <span class="text-[11px] font-mono text-slate-400 ml-2">Selects both combat pixel sprite &amp; matching 1988 OVA portrait</span>
                </div>
                <button id="btn-default-icon" type="button" class="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-600 text-[10px] font-mono text-sky-200 cursor-pointer">
                  AUTO-MATCH RACE/CAREER
                </button>
              </div>

              <div class="grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
                <!-- Authentic Ready / Action Two-Frame Preview Box (matching icons.cpp DrawIconPair) -->
                <div class="md:col-span-4 rounded-lg bg-slate-900/90 border border-sky-400/35 p-3 flex flex-col items-center gap-2">
                  <div class="text-[10px] font-mono text-sky-300 uppercase tracking-widest">READY / ACTION FRAMES</div>
                  <div class="flex items-center gap-3">
                    <div class="flex flex-col items-center gap-1">
                      <div class="w-16 h-16 rounded bg-slate-950 border border-amber-400/60 flex items-center justify-center p-1">
                        <img src="${getIconUrl(this.draftIconId, 'ready')}" alt="Ready frame" class="w-14 h-14 object-contain" style="image-rendering:pixelated"/>
                      </div>
                      <span class="text-[10px] font-mono text-slate-400">READY</span>
                    </div>
                    <div class="flex flex-col items-center gap-1">
                      <div class="w-16 h-16 rounded bg-slate-950 border border-rose-400/60 flex items-center justify-center p-1">
                        <img src="${getIconUrl(this.draftIconId, 'action')}" alt="Action frame" class="w-14 h-14 object-contain" style="image-rendering:pixelated"/>
                      </div>
                      <span class="text-[10px] font-mono text-rose-300">ACTION</span>
                    </div>
                  </div>
                  <div class="text-[10px] font-mono text-slate-300 text-center leading-snug">
                    ${iconMeta?.label ?? `Icon #${this.draftIconId}`}
                  </div>
                </div>

                <!-- 6x6 Pixel Icon Grid (IDs 0..35) -->
                <div class="md:col-span-8 grid grid-cols-6 sm:grid-cols-9 md:grid-cols-9 gap-1.5">
                  ${Array.from({ length: 36 }, (_, idx) => {
                    const selected = idx === this.draftIconId;
                    const label = this.iconCatalog[idx]?.label ?? `Icon #${idx}`;
                    return `
                      <button
                        data-icon-id="${idx}"
                        type="button"
                        title="#${idx}: ${escapeHtmlAttr(label)}"
                        class="group relative aspect-square rounded p-1 flex items-center justify-center border transition cursor-pointer ${
                          selected
                            ? 'bg-amber-400/25 border-amber-300 ring-2 ring-amber-400 shadow-md shadow-amber-500/25'
                            : 'bg-slate-900/90 border-slate-700/80 hover:border-sky-400 hover:bg-slate-800'
                        }"
                      >
                        <img
                          src="${getIconUrl(idx, 'ready')}"
                          alt="${escapeHtmlAttr(label)}"
                          class="w-9 h-9 object-contain"
                          style="image-rendering:pixelated"
                        />
                      </button>
                    `;
                  }).join('')}
                </div>
              </div>
            </div>

            <!-- Ability Scores + Live Combat Sheet Preview (HP, AC, THAC0, Move) -->
            <div class="bg-slate-950/75 border border-slate-800 rounded-lg p-3.5 space-y-3">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <span class="text-xs font-mono font-bold text-amber-300 uppercase">Attributes &amp; Live Combat Stats (Level 2 Starting Roll)</span>
                <button id="btn-reroll" type="button" class="px-2.5 py-1 rounded bg-sky-900/70 hover:bg-sky-800 border border-sky-400/50 text-[11px] font-mono text-sky-200 cursor-pointer">
                  🎲 REROLL STATS &amp; HP
                </button>
              </div>
              <div class="grid grid-cols-7 gap-2 text-center">
                ${ABILITY_LABELS.map(
                  (lbl, i) => `
                    <div data-ability-inspect="${i}" tabindex="0" aria-label="${escapeHtmlAttr(ABILITY_FULL_NAMES[i])}" class="rounded bg-slate-900 border border-slate-700/80 hover:border-amber-400/75 focus:border-amber-400 py-1.5 cursor-help transition">
                      <div class="text-[10px] font-mono text-slate-400">${lbl}</div>
                      <div class="text-lg font-black text-white">${this.draftAbilities[i]}</div>
                    </div>
                  `
                ).join('')}
              </div>

              <!-- Classic Gold Box Derived Vitals (HP, AC, THAC0, Move, Modifiers) -->
              <div class="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1 border-t border-slate-800/80 font-mono">
                <div data-vital-inspect="hp" tabindex="0" class="rounded-lg bg-emerald-950/40 border border-emerald-500/45 hover:border-emerald-300 focus:border-emerald-300 px-3 py-2 cursor-help transition">
                  <div class="text-[10px] text-emerald-300 uppercase tracking-wider">Starting HP</div>
                  <div class="text-xl font-black text-emerald-200">${this.draftHpMax} <span class="text-[10px] font-normal text-emerald-400/90">(${minStartingHp}–${maxStartingHp})</span></div>
                  <div class="text-[10px] text-slate-400">2×d${activeCareer.hitDie} ${formatSigned(conHpPerLevel * 2)} CON</div>
                </div>
                <div data-vital-inspect="ac" tabindex="0" class="rounded-lg bg-sky-950/40 border border-sky-500/45 hover:border-sky-300 focus:border-sky-300 px-3 py-2 cursor-help transition">
                  <div class="text-[10px] text-sky-300 uppercase tracking-wider">Armor Class</div>
                  <div class="text-xl font-black text-sky-200">AC ${armoredAc} <span class="text-[10px] font-normal text-slate-400">(Unarm. ${unarmoredAc})</span></div>
                  <div class="text-[10px] text-slate-400">Lower = harder to hit</div>
                </div>
                <div data-vital-inspect="thac0" tabindex="0" class="rounded-lg bg-amber-950/35 border border-amber-500/45 hover:border-amber-300 focus:border-amber-300 px-3 py-2 cursor-help transition">
                  <div class="text-[10px] text-amber-300 uppercase tracking-wider">THAC0 / Hit</div>
                  <div class="text-xl font-black text-amber-200">${thac0}</div>
                  <div class="text-[10px] text-slate-400">Melee ${formatSigned(strHit)}/${formatSigned(strDmg)} • Rng ${formatSigned(dexHit)}</div>
                </div>
                <div data-vital-inspect="move" tabindex="0" class="rounded-lg bg-slate-900 border border-slate-700/80 hover:border-amber-400/75 focus:border-amber-400 px-3 py-2 cursor-help transition">
                  <div class="text-[10px] text-slate-300 uppercase tracking-wider">Move / Gear</div>
                  <div class="text-xl font-black text-white">MV ${activeRace.baseMove}</div>
                  <div class="text-[10px] text-slate-400">1000 CR • ${escapeHtmlAttr(readiedArmor?.name ?? 'Std Armor')}</div>
                </div>
              </div>
            </div>

            <!-- Live Stat & Skill Briefing Inspector (updates on hover/focus of Attributes, Vitals & Skills) -->
            <div id="skill-briefing-bar" class="rounded-lg bg-slate-950/90 border border-amber-400/45 px-3.5 py-2.5">
              ${this.renderBriefingHtml(this.inspectedItem, briefingCtx)}
            </div>

            <!-- Skills Allocation (Full non-truncated names + inline role hints + tooltips) -->
            <div class="grid grid-cols-1 xl:grid-cols-12 gap-3">
              <!-- Career Skills -->
              <div class="xl:col-span-5 bg-slate-950/75 border border-slate-800 rounded-lg p-3 space-y-2">
                <div class="flex items-center justify-between gap-2 text-xs font-mono border-b border-slate-800 pb-1.5">
                  <span class="text-amber-300 font-bold">CAREER SKILLS</span>
                  <span class="${this.careerPointsLeft === 0 ? 'text-emerald-400' : 'text-sky-300'} font-bold">${
                    this.careerPointsLeft === 0 ? '✓ 0 PTS LEFT' : `${this.careerPointsLeft} PTS LEFT`
                  }</span>
                </div>
                <div id="career-skills-scroll" class="space-y-1.5 max-h-80 overflow-y-auto pr-1">
                  ${careerSkillIds
                    .map((sid) => {
                      const def = this.rules.skills.find((s) => s.id === sid);
                      if (!def) return '';
                      const info = getSkillInfo(sid);
                      const tagCls = SKILL_TAG_STYLES[info.tag];
                      const val = this.draftSkills[sid] ?? 0;
                      const freeBonus = bonusSkillSet.has(sid) ? 10 : 0;
                      const effTotal = this.computeLiveSkillTotal(def, bonusSkillSet);
                      const prereqOk = checkSkillPrerequisites(this.rules, this.draftSkills, sid, activeCareer.id);
                      const canInc = prereqOk && val < 30 && this.careerPointsLeft >= 5;
                      const canDec = val >= 5;
                      return `
                        <div
                          data-skill-inspect="${sid}"
                          tabindex="0"
                          class="flex items-start justify-between gap-2 px-2 py-1.5 rounded-md border transition ${
                            val > 0
                              ? 'bg-amber-950/25 border-amber-400/45'
                              : 'bg-slate-900/50 border-slate-800/80 hover:border-sky-400/50'
                          }"
                        >
                          <div class="min-w-0 flex-1 space-y-0.5">
                            <div class="flex flex-wrap items-center gap-1.5 leading-snug">
                              <span class="text-xs font-semibold ${prereqOk ? 'text-slate-100' : 'text-slate-500'}">
                                ${escapeHtmlAttr(def.name)}
                              </span>
                              <span class="text-[9px] font-mono text-slate-400">${def.ability}</span>
                              <span class="px-1 py-0.2 rounded border text-[8px] font-mono font-bold ${tagCls}">${info.tag}</span>
                              ${freeBonus > 0 ? '<span class="text-[9px] font-mono text-emerald-400 font-bold">+10</span>' : ''}
                              ${
                                !prereqOk
                                  ? `<span class="px-1 py-0.2 rounded bg-amber-500/20 border border-amber-400/50 text-amber-300 text-[9px] font-mono font-bold">REQ</span>`
                                  : ''
                              }
                            </div>
                            <div class="text-[10px] text-slate-400 leading-snug">${escapeHtmlAttr(info.shortHint)}</div>
                          </div>
                          <div class="flex flex-col items-end gap-0.5 shrink-0 font-mono">
                            <div class="flex items-center gap-1">
                              <button data-sk-dec="${sid}" data-sk-pool="career" type="button" aria-label="Decrease ${escapeHtmlAttr(def.name)}" ${
                                canDec ? '' : 'disabled'
                              } class="w-5 h-5 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer text-xs">-</button>
                              <span class="w-6 text-center text-xs ${val > 0 ? 'text-amber-300 font-bold' : 'text-slate-400'}">${val}</span>
                              <button data-sk-inc="${sid}" data-sk-pool="career" type="button" aria-label="Increase ${escapeHtmlAttr(def.name)}" ${
                                canInc ? '' : 'disabled'
                              } class="w-5 h-5 rounded bg-slate-800 hover:bg-sky-700 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer text-xs">+</button>
                            </div>
                            <div class="text-[9px] ${effTotal > 0 ? 'text-emerald-400' : 'text-slate-600'}">
                              ${effTotal > 0 ? `${effTotal}%` : '—'}
                            </div>
                          </div>
                        </div>
                      `;
                    })
                    .join('')}
                </div>
              </div>

              <!-- General Skills (Full-width non-truncated rows with inline utility hints) -->
              <div class="xl:col-span-7 bg-slate-950/75 border border-slate-800 rounded-lg p-3 space-y-2">
                <div class="flex flex-wrap items-center justify-between gap-2 text-xs font-mono border-b border-slate-800 pb-1.5">
                  <span class="text-sky-300 font-bold">GENERAL SKILLS (${this.generalSlotsUsed}/7 SLOTS • ${generalSkills.length}/${allGeneralSkills.length})</span>
                  <span class="${this.generalPointsLeft === 0 ? 'text-emerald-400' : 'text-amber-300'} font-bold">${
                    this.generalPointsLeft === 0 ? '✓ 0 PTS LEFT' : `${this.generalPointsLeft} PTS LEFT`
                  }</span>
                </div>
                <input
                  id="inp-general-skill-filter"
                  type="search"
                  value="${escapeHtmlAttr(this.generalSkillFilter)}"
                  placeholder="Filter ${allGeneralSkills.length} general skills by name, stat (DEX/INT), or role (combat, space, explore)..."
                  aria-label="Filter general skills"
                  class="w-full rounded bg-slate-900 border border-slate-700 focus:border-sky-400 px-2.5 py-1.5 text-xs font-mono text-slate-100 outline-none"
                />
                <div id="general-skills-scroll" class="max-h-80 overflow-y-auto pr-1 space-y-1.5">
                  ${
                    generalSkills.length === 0
                      ? `<div class="text-center text-xs font-mono text-slate-500 py-6">No matching general skills.</div>`
                      : generalSkills
                          .map((def) => {
                            const info = getSkillInfo(def.id);
                            const tagCls = SKILL_TAG_STYLES[info.tag];
                            const val = this.draftSkills[def.id] ?? 0;
                            const freeBonus = bonusSkillSet.has(def.id) ? 10 : 0;
                            const effTotal = this.computeLiveSkillTotal(def, bonusSkillSet);
                            const prereqOk = checkSkillPrerequisites(this.rules, this.draftSkills, def.id, activeCareer.id);
                            const prereqHint = prereqOk ? '' : formatSkillPrerequisiteHint(this.rules, def.id, activeCareer.id);
                            const slotBlocked = val === 0 && this.generalSlotsUsed >= 7;
                            const canInc = prereqOk && !slotBlocked && val < 30 && this.generalPointsLeft >= 5;
                            const canDec = val >= 5;
                            return `
                              <div
                                data-skill-inspect="${def.id}"
                                tabindex="0"
                                class="flex items-start justify-between gap-2 px-2.5 py-1.5 rounded-md border transition ${
                                  val > 0
                                    ? 'bg-sky-950/40 border-sky-400/50'
                                    : 'bg-slate-900/45 border-slate-800/80 hover:border-sky-400/50'
                                }"
                              >
                                <div class="min-w-0 flex-1 space-y-0.5">
                                  <div class="flex flex-wrap items-center gap-1.5 leading-snug">
                                    <span class="text-xs font-semibold ${prereqOk ? 'text-slate-100' : 'text-slate-500'}">
                                      ${escapeHtmlAttr(def.name)}
                                    </span>
                                    <span class="text-[9px] font-mono text-slate-400">${def.ability}</span>
                                    <span class="px-1 py-0.2 rounded border text-[8px] font-mono font-bold ${tagCls}">${info.tag}</span>
                                    ${
                                      freeBonus > 0
                                        ? '<span class="text-[9px] font-mono text-emerald-400 font-bold">+10</span>'
                                        : ''
                                    }
                                    ${
                                      !prereqOk
                                        ? `<span class="px-1 py-0.2 rounded bg-amber-500/20 border border-amber-400/50 text-amber-300 text-[9px] font-mono font-bold">REQ</span>`
                                        : ''
                                    }
                                  </div>
                                  <div class="text-[10px] text-slate-400 leading-snug">
                                    ${escapeHtmlAttr(info.shortHint)}${
                                      !prereqOk && prereqHint
                                        ? ` <span class="text-amber-300/90">(${escapeHtmlAttr(prereqHint)})</span>`
                                        : ''
                                    }
                                  </div>
                                </div>
                                <div class="flex flex-col items-end gap-0.5 shrink-0 font-mono">
                                  <div class="flex items-center gap-1">
                                    <button data-sk-dec="${def.id}" data-sk-pool="general" type="button" aria-label="Decrease ${escapeHtmlAttr(def.name)}" ${
                                      canDec ? '' : 'disabled'
                                    } class="w-5 h-5 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer text-xs">-</button>
                                    <span class="w-6 text-center text-xs ${val > 0 ? 'text-amber-300 font-bold' : 'text-sky-200/80'}">${val}</span>
                                    <button data-sk-inc="${def.id}" data-sk-pool="general" type="button" aria-label="Increase ${escapeHtmlAttr(def.name)}" ${
                                      canInc ? '' : 'disabled'
                                    } class="w-5 h-5 rounded bg-slate-800 hover:bg-sky-700 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer text-xs">+</button>
                                  </div>
                                  <div class="text-[9px] ${effTotal > 0 ? 'text-emerald-400' : 'text-slate-600'}">
                                    ${effTotal > 0 ? `${effTotal}%` : '—'}
                                  </div>
                                </div>
                              </div>
                            `;
                          })
                          .join('')
                  }
                </div>
              </div>
            </div>

            <div class="flex flex-wrap items-center justify-between gap-3 pt-1 border-t border-slate-800/80">
              <div id="enlist-training-status" class="text-xs font-mono ${
                this.party.length >= 6
                  ? 'text-emerald-300 font-bold'
                  : totalSkillPointsLeft > 0
                  ? 'text-amber-300'
                  : 'text-emerald-300 font-bold'
              }">
                ${
                  this.party.length >= 6
                    ? '✓ SQUAD FULL (6/6) — READY TO DEPLOY'
                    : totalSkillPointsLeft > 0
                    ? `⚠ FINISH TRAINING TO ENLIST: ${remainingParts.join(' • ')} pts remaining`
                    : '✓ ALL SKILL POINTS ALLOCATED — READY TO ENLIST'
                }
              </div>
              <button id="btn-add-member" type="button" ${canEnlist ? '' : 'disabled'} class="px-5 py-2 rounded bg-sky-500 hover:bg-sky-400 disabled:opacity-40 disabled:cursor-not-allowed text-slate-950 font-mono font-black text-xs uppercase tracking-wider cursor-pointer">
                + ENLIST OPERATIVE TO SQUAD (${this.party.length}/6)
              </button>
            </div>
          </section>
        </div>
      </div>
    `;

    this.bindEvents(briefingCtx);

    // Preserve scroll positions across re-renders so clicking + / - on a scrolled skill never jumps back to top
    const nextCareerScroll = this.container.querySelector<HTMLElement>('#career-skills-scroll');
    if (nextCareerScroll && prevCareerScroll > 0) {
      nextCareerScroll.scrollTop = prevCareerScroll;
    }
    const nextGeneralScroll = this.container.querySelector<HTMLElement>('#general-skills-scroll');
    if (nextGeneralScroll && prevGeneralScroll > 0) {
      nextGeneralScroll.scrollTop = prevGeneralScroll;
    }
    if (this.container.scrollTop !== prevContainerScroll) {
      this.container.scrollTop = prevContainerScroll;
    }
    if (window.scrollY !== prevWindowY || window.scrollX !== prevWindowX) {
      window.scrollTo(prevWindowX, prevWindowY);
    }
  }

  private bindEvents(briefingCtx: Parameters<PartyCreatorUI['renderBriefingHtml']>[1]): void {
    this.container.querySelector('#inp-name')?.addEventListener('input', (e) => {
      this.draftName = sanitizeCharacterName((e.target as HTMLInputElement).value);
      const draftLbl = this.container.querySelector<HTMLElement>('#squad-coverage-draft-name');
      if (draftLbl) draftLbl.textContent = this.draftName.trim() || 'Current Draft';
    });
    this.container.querySelector('#btn-auto-name')?.addEventListener('click', () => {
      const used = new Set<string>(this.party.map((c) => c.name.toLowerCase()));
      if (this.draftName.trim()) used.add(this.draftName.trim().toLowerCase());
      this.draftName = generateOperativeCallsign(
        this.draftRaceId,
        this.draftCareerId,
        this.draftGender,
        used
      );
      const inp = this.container.querySelector<HTMLInputElement>('#inp-name');
      if (inp) {
        inp.value = this.draftName;
        inp.focus();
      }
      const draftLbl = this.container.querySelector<HTMLElement>('#squad-coverage-draft-name');
      if (draftLbl) draftLbl.textContent = this.draftName.trim() || 'Current Draft';
    });
    this.container.querySelector('#sel-gender')?.addEventListener('change', (e) => {
      this.draftGender = (e.target as HTMLSelectElement).value as 'male' | 'female';
      this.draftIconId = getDefaultIconId(this.draftRaceId, this.draftGender, this.draftCareerId);
      this.render();
    });
    this.container.querySelector('#sel-race')?.addEventListener('change', (e) => {
      this.draftRaceId = Number((e.target as HTMLSelectElement).value);
      this.resetDraft();
      this.render(true);
    });
    this.container.querySelector('#sel-career')?.addEventListener('change', (e) => {
      this.draftCareerId = Number((e.target as HTMLSelectElement).value);
      this.resetDraft();
      this.render(true);
    });
    const wpnSel = this.container.querySelector<HTMLSelectElement>('#sel-wpn-spec');
    wpnSel?.addEventListener('change', (e) => {
      this.draftWeaponSpec = Number((e.target as HTMLSelectElement).value);
      this.inspectedItem = { kind: 'weapon', itemType: this.draftWeaponSpec };
      this.render();
    });
    wpnSel?.addEventListener('focus', () => {
      updateBriefing({ kind: 'weapon', itemType: this.draftWeaponSpec });
    });
    wpnSel?.addEventListener('mouseenter', () => {
      updateBriefing({ kind: 'weapon', itemType: this.draftWeaponSpec });
    });
    this.container.querySelector<HTMLElement>('#wpn-spec-summary')?.addEventListener('mouseenter', () => {
      updateBriefing({ kind: 'weapon', itemType: this.draftWeaponSpec });
    });

    this.container.querySelectorAll<HTMLButtonElement>('[data-icon-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.draftIconId = Number(btn.dataset.iconId);
        this.render();
      });
    });

    this.container.querySelector('#btn-default-icon')?.addEventListener('click', () => {
      this.draftIconId = getDefaultIconId(this.draftRaceId, this.draftGender, this.draftCareerId);
      this.render();
    });

    this.container.querySelector('#btn-reroll')?.addEventListener('click', () => {
      const race = this.rules.races.find((r) => r.id === this.draftRaceId) ?? this.rules.races[0];
      const career = this.rules.careers.find((c) => c.id === this.draftCareerId) ?? this.rules.careers[0];
      this.draftAbilities = rollAbilityScores(race, career);
      this.draftHpMax = rollStartingHp(this.rules, career, this.draftAbilities[2], 2);
      this.render();
    });

    // Live Stat, Vital & Skill Briefing + Left-Column Squad Skill Coverage update (no full re-render needed!)
    const briefingEl = this.container.querySelector<HTMLElement>('#skill-briefing-bar');
    const coverageEl = this.container.querySelector<HTMLElement>('#squad-skill-coverage');
    const updateBriefing = (next: InspectedBriefingItem) => {
      if (next.kind === 'skill' && this.inspectedSkillId !== next.id) {
        this.inspectedSkillId = next.id;
        if (coverageEl) {
          coverageEl.innerHTML = this.renderSquadSkillCoverageHtml(
            next.id,
            briefingCtx.activeCareer,
            briefingCtx.bonusSkillSet
          );
        }
      }
      if (
        this.inspectedItem &&
        this.inspectedItem.kind === next.kind &&
        ((next.kind === 'ability' && this.inspectedItem.kind === 'ability' && this.inspectedItem.index === next.index) ||
          (next.kind === 'vital' && this.inspectedItem.kind === 'vital' && this.inspectedItem.id === next.id) ||
          (next.kind === 'skill' && this.inspectedItem.kind === 'skill' && this.inspectedItem.id === next.id) ||
          (next.kind === 'weapon' && this.inspectedItem.kind === 'weapon' && this.inspectedItem.itemType === next.itemType))
      ) {
        return;
      }
      this.inspectedItem = next;
      if (briefingEl) {
        briefingEl.innerHTML = this.renderBriefingHtml(next, briefingCtx);
      }
    };
    this.container.querySelectorAll<HTMLElement>('[data-ability-inspect]').forEach((el) => {
      const idx = Number(el.dataset.abilityInspect);
      const item: InspectedBriefingItem = { kind: 'ability', index: idx };
      el.addEventListener('mouseenter', () => updateBriefing(item));
      el.addEventListener('focus', () => updateBriefing(item));
      el.addEventListener('click', () => updateBriefing(item));
    });
    this.container.querySelectorAll<HTMLElement>('[data-vital-inspect]').forEach((el) => {
      const vid = el.dataset.vitalInspect as 'hp' | 'ac' | 'thac0' | 'move';
      const item: InspectedBriefingItem = { kind: 'vital', id: vid };
      el.addEventListener('mouseenter', () => updateBriefing(item));
      el.addEventListener('focus', () => updateBriefing(item));
      el.addEventListener('click', () => updateBriefing(item));
    });
    this.container.querySelectorAll<HTMLElement>('[data-skill-inspect]').forEach((row) => {
      const sid = Number(row.dataset.skillInspect);
      const item: InspectedBriefingItem = { kind: 'skill', id: sid };
      row.addEventListener('mouseenter', () => updateBriefing(item));
      row.addEventListener('focus', () => updateBriefing(item));
      row.addEventListener('click', () => updateBriefing(item));
    });

    // Skill point buttons (T3-18 FIX: generalSlotsUsed ONLY modified on general pool!)
    this.container.querySelectorAll<HTMLButtonElement>('[data-sk-inc]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const sid = Number(btn.dataset.skInc);
        const pool = btn.dataset.skPool;
        const cur = this.draftSkills[sid] ?? 0;
        if (cur >= 30) return;
        if (!checkSkillPrerequisites(this.rules, this.draftSkills, sid, this.draftCareerId)) return;
        this.inspectedSkillId = sid;
        this.inspectedItem = { kind: 'skill', id: sid };
        if (pool === 'career') {
          if (this.careerPointsLeft < 5) return;
          this.careerPointsLeft -= 5;
          this.draftSkills[sid] = cur + 5;
        } else {
          if (this.generalPointsLeft < 5) return;
          if (cur === 0 && this.generalSlotsUsed >= 7) return;
          if (cur === 0) this.generalSlotsUsed++;
          this.generalPointsLeft -= 5;
          this.draftSkills[sid] = cur + 5;
        }
        this.render();
      });
    });

    const genFilterInput = this.container.querySelector<HTMLInputElement>('#inp-general-skill-filter');
    genFilterInput?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') e.preventDefault();
    });
    genFilterInput?.addEventListener('input', () => {
      const caret = genFilterInput.selectionStart ?? genFilterInput.value.length;
      this.generalSkillFilter = genFilterInput.value;
      this.render();
      const restored = this.container.querySelector<HTMLInputElement>('#inp-general-skill-filter');
      if (restored) {
        restored.focus();
        restored.setSelectionRange(caret, caret);
      }
    });

    this.container.querySelectorAll<HTMLButtonElement>('[data-sk-dec]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const sid = Number(btn.dataset.skDec);
        const pool = btn.dataset.skPool;
        const cur = this.draftSkills[sid] ?? 0;
        if (cur < 5) return;
        this.inspectedSkillId = sid;
        this.inspectedItem = { kind: 'skill', id: sid };
        const next = cur - 5;
        if (next === 0) {
          delete this.draftSkills[sid];
        } else {
          this.draftSkills[sid] = next;
        }
        if (pool === 'career') {
          this.careerPointsLeft += 5;
        } else {
          this.generalPointsLeft += 5;
          if (next === 0) this.generalSlotsUsed = Math.max(0, this.generalSlotsUsed - 1);
        }
        // OG skills.cpp:200-232: cascade-refund any dependent skills whose prerequisites are no longer met
        const activeCareer = this.rules.careers.find((c) => c.id === this.draftCareerId) ?? this.rules.careers[0];
        let changed = true;
        while (changed) {
          changed = false;
          for (const depKey of Object.keys(this.draftSkills)) {
            const depId = Number(depKey);
            const depVal = this.draftSkills[depId] ?? 0;
            if (depVal > 0 && !checkSkillPrerequisites(this.rules, this.draftSkills, depId, this.draftCareerId)) {
              delete this.draftSkills[depId];
              if (activeCareer.careerSkills.includes(depId)) {
                this.careerPointsLeft += depVal;
              } else {
                this.generalPointsLeft += depVal;
                this.generalSlotsUsed = Math.max(0, this.generalSlotsUsed - 1);
              }
              changed = true;
            }
          }
        }
        this.render();
      });
    });

    this.container.querySelector('#btn-add-member')?.addEventListener('click', () => {
      if (this.party.length >= 6 || this.careerPointsLeft > 0 || this.generalPointsLeft > 0) return;
      if (!this.draftName.trim()) {
        this.draftName = `Operative-${this.party.length + 1}`;
      }
      const char = this.buildDraftPreview();
      this.party.push(char);
      this.saveRoster();
      this.draftName = '';
      this.resetDraft();
      this.render(true);
    });

    this.container.querySelectorAll<HTMLButtonElement>('[data-remove-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.removeIdx);
        this.party.splice(idx, 1);
        this.saveRoster();
        this.render();
      });
    });

    this.container.querySelector('#btn-clear-party')?.addEventListener('click', () => {
      this.party = [];
      this.saveRoster();
      this.render();
    });

    this.container.querySelector('#btn-load-last-squad')?.addEventListener('click', () => {
      if (this.savedCustomRoster.length === 0) return;
      this.party = structuredClone(this.savedCustomRoster).slice(0, 6);
      this.render();
    });

    this.container.querySelector('#btn-quick-squad')?.addEventListener('click', () => {
      this.party = createDefaultNeoSquad(this.rules, this.items);
      this.saveRoster();
      this.render();
    });

    this.container.querySelector('#btn-back-title')?.addEventListener('click', () => {
      this.cbs.onBackToTitle();
    });

    this.container.querySelector('#btn-launch-game')?.addEventListener('click', () => {
      if (this.party.length > 0) this.cbs.onLaunchCampaign(this.party);
    });
  }
}
