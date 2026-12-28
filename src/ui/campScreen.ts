import type { Character, GameDataBundle, ItemTemplate, SkillDef } from '../engine/types';
import {
  abilityLookup,
  advanceGameTimeEffects,
  checkSkillPrerequisites,
  computeCarriedWeight,
  computeEffectiveMove,
  computeSaves,
  getSkillTotal,
  giveItemSafe,
  halveInventoryStack,
  joinInventoryStacks,
  toggleReadyItem,
  transferCredits,
} from '../engine/rulesEngine';
import {
  classifyConsumable,
  computeAttackBonus,
  computeDerivedAC,
  getReadiedWeapon,
  runPostCombatMedicalPhase,
  useOutOfCombatConsumable,
} from '../engine/combatEngine';
import {
  campRestSquad,
  canCharacterLevelUp,
  xpNeededForNextLevel,
} from '../engine/campaignState';
import { getSkillInfo } from '../engine/skillDescriptions';
import { renderCharacterPortraitSvg } from './portraitCanvas';

export interface CampScreenContext {
  locationLabel: string;
  isSafeZone: boolean;
  isZeroG: boolean;
  initialTab?: CampTab;
  initialCharIdx?: number;
  dossierOnly?: boolean;
  readOnlyInventory?: boolean;
}

export interface CampScreenCallbacks {
  onUpdated: () => void;
  onOpenSaveLoad: () => void;
  onTriggerAmbush: () => void;
  onLog: (msg: string, tone: 'info' | 'hit' | 'miss' | 'hazard' | 'victory') => void;
  onToast: (msg: string) => void;
}

type CampTab = 'rest' | 'view' | 'order';

interface CampActivityEntry {
  text: string;
  tone: 'info' | 'heal' | 'warn';
}

const ABILITY_LABELS = ['STR', 'DEX', 'CON', 'INT', 'WIS', 'CHA', 'TCH'] as const;
const SAVE_LABELS = ['STUN', 'POISON', 'BLAST', 'SHOCK', 'RAD', 'VACUUM', 'HEAT', 'COLD'] as const;
const MAX_INVENTORY_SLOTS = 16;
const LEVEL_UP_CAREER_POINTS = 40;
const LEVEL_UP_GENERAL_POINTS = 20;
const LEVEL_UP_MAX_PER_SKILL = 15;
const SKILL_STEP = 5;
const CAREER_SKILL_CAP = 95;
const GENERAL_SKILL_CAP = 80;
const MAX_WEAPON_SPEC_PER_TYPE = 3;
const EQUIP_SLOT_SET = new Set([0, 1, 2, 3, 4, 6, 7]);
const SHORT_REST_AMBUSH_CHANCE = 0.05;
const LONG_REST_AMBUSH_CHANCE = 0.18;

function isStackableCampItem(it: ItemTemplate): boolean {
  return !it.ammoClip && (it.flags & 0x20) === 0;
}

function hasDuplicateStackInInventory(ch: Character, idx: number): boolean {
  const cur = ch.inventory[idx];
  if (!cur || !isStackableCampItem(cur)) return false;
  return ch.inventory.some(
    (other, j) =>
      j !== idx &&
      isStackableCampItem(other) &&
      other.itemType === cur.itemType &&
      (other.plus ?? 0) === (cur.plus ?? 0) &&
      (other.name === cur.name || (cur.id > 0 && other.id === cur.id))
  );
}

function formatReadiedCombatBreakdown(
  bundle: GameDataBundle,
  ch: Character
): {
  thac0: number;
  weaponLabel: string;
  damageLabel: string;
  detailText: string;
} {
  const wpn = getReadiedWeapon(ch, bundle.items);
  const wpnDef = wpn ? bundle.items.itemTypes[wpn.itemType] : null;
  const attackRating = computeAttackBonus(bundle.rules, bundle.items, ch, false);
  const thac0 = 60 - attackRating;
  const isMelee = !wpnDef || wpnDef.weaponClassOrArmor === 0;
  const strHit = abilityLookup(bundle.rules.abilityTables.strToHitAdj, ch.abilities[0] ?? 10);
  const strDmg = abilityLookup(bundle.rules.abilityTables.strDamageAdj, ch.abilities[0] ?? 10);
  const dexHit = abilityLookup(bundle.rules.abilityTables.dexMissileAdj, ch.abilities[1] ?? 10);
  const statHit = isMelee ? strHit : dexHit;
  const specCount = wpn ? ch.weaponSpecializations.filter((t) => t === wpn.itemType).length : 0;
  const wpnPlus = wpn?.plus ?? 0;

  let damageLabel = '1d2';
  if (wpn && wpnDef) {
    if (wpn.itemType === 15) {
      damageLabel = 'STUN (Save)';
    } else if (wpnDef.diceSides > 0) {
      const dmgBonus = (wpnDef.damageBonus || 0) + (isMelee ? strDmg : 0) + specCount + wpnPlus;
      damageLabel = `${Math.max(1, wpnDef.diceCount)}d${wpnDef.diceSides}${
        dmgBonus > 0 ? `+${dmgBonus}` : dmgBonus < 0 ? `${dmgBonus}` : ''
      }`;
    } else {
      damageLabel = 'Special';
    }
  } else {
    const race = bundle.rules.races.find((r) => r.id === ch.raceId);
    const rolls = race?.unarmedOverride?.rolls ?? 1;
    const dice = race?.unarmedOverride?.dice ?? (ch.careerId === 3 ? 3 : 2);
    const baseBonus = race?.unarmedOverride?.bonus ?? 0;
    const totalBonus = baseBonus + strDmg;
    damageLabel = `${rolls}d${dice}${
      totalBonus > 0 ? `+${totalBonus}` : totalBonus < 0 ? `${totalBonus}` : ''
    }`;
  }

  const parts: string[] = [];
  parts.push(`${isMelee ? 'STR' : 'DEX'} ${statHit >= 0 ? `+${statHit}` : statHit} Hit`);
  if (isMelee && strDmg !== 0) {
    parts.push(`STR ${strDmg > 0 ? `+${strDmg}` : strDmg} Dmg`);
  }
  if (specCount > 0) {
    parts.push(`SPEC +${specCount}/+${specCount}`);
  }
  if (wpnPlus !== 0) {
    parts.push(`GEAR ${wpnPlus > 0 ? `+${wpnPlus}` : wpnPlus}`);
  }
  if (wpnDef) {
    const rof = Math.max(1, Math.floor((wpnDef.attacksPerTwoRounds || 2) / 2));
    parts.push(`RNG ${wpnDef.range || 1}`);
    parts.push(`ROF ${rof}`);
  }

  return {
    thac0,
    weaponLabel: wpn ? wpn.name : 'Unarmed',
    damageLabel,
    detailText: parts.join(' • '),
  };
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getRaceName(bundle: GameDataBundle, raceId: number): string {
  return bundle.rules.races.find((r) => r.id === raceId)?.name ?? 'Unknown';
}

function getCareerName(bundle: GameDataBundle, careerId: number): string {
  return bundle.rules.careers.find((c) => c.id === careerId)?.name ?? 'Operative';
}

function formatClassicAC(derivedAC: number): string {
  const classic = 60 - derivedAC;
  return classic < 0 ? `${classic}` : `${classic}`;
}

function formatItemMeta(bundle: GameDataBundle, it: ItemTemplate): string {
  const def = bundle.items.itemTypes[it.itemType];
  if (!def) {
    return `GEAR${it.quantity > 1 ? ` ×${it.quantity}` : ''} • ${it.weight} wt • ${it.value || 0} CR`;
  }
  if (def.slot === 0) {
    const dice = `${Math.max(1, def.diceCount)}d${Math.max(2, def.diceSides)}${
      def.damageBonus ? `+${def.damageBonus}` : ''
    }${it.plus ? ` (+${it.plus})` : ''}`;
    const rof = Math.max(1, Math.floor((def.attacksPerTwoRounds || 2) / 2));
    return `WEAPON • ${dice} • RNG ${def.range || 1} • ROF ${rof}${
      it.ammoClip ? ` • ${it.quantity} rds` : ''
    } • ${it.weight} wt`;
  }
  if (def.slot === 1) {
    const acBonus = (def.armorBonus ?? 0) + (it.plus ?? 0);
    return `ARMOR • +${acBonus} AC • ${it.weight} wt • ${it.value || 0} CR`;
  }
  return `${(def.slotName || 'GEAR').toUpperCase()}${
    it.ammoClip ? ` • ${it.quantity} rds` : it.quantity > 1 ? ` ×${it.quantity}` : ''
  } • ${it.weight} wt • ${it.value || 0} CR`;
}

function getReadiedWeaponLabel(bundle: GameDataBundle, ch: Character): string {
  const wpn = ch.inventory.find((i) => i.readied && bundle.items.itemTypes[i.itemType]?.slot === 0);
  return wpn ? wpn.name : 'Unarmed';
}

function getStatusBadgeClass(status: Character['status']): string {
  switch (status) {
    case 'Okay':
      return 'bg-emerald-500/20 border-emerald-400/60 text-emerald-200';
    case 'Poisoned':
      return 'bg-lime-500/20 border-lime-400/60 text-lime-200';
    case 'Unconscious':
    case 'Comatose':
      return 'bg-amber-500/20 border-amber-400/60 text-amber-200';
    case 'Dying':
    case 'Dead':
      return 'bg-rose-500/25 border-rose-400/70 text-rose-200';
    default:
      return 'bg-sky-500/20 border-sky-400/60 text-sky-200';
  }
}

function refillAmmoClips(party: Character[]): number {
  let refilled = 0;
  for (const ch of party) {
    if (ch.status === 'Dead') continue;
    for (const it of ch.inventory) {
      if (it.ammoClip && it.quantity < 60) {
        it.quantity = 60;
        refilled++;
      }
    }
  }
  return refilled;
}

function formatSkillPrerequisiteHint(
  rules: GameDataBundle['rules'],
  skillId: number,
  careerId: number
): string {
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

function getWeaponTypeOptions(bundle: GameDataBundle): Array<{ itemType: number; label: string }> {
  const byType = new Map<number, string>();
  for (const tmpl of bundle.items.templates) {
    // skills.cpp:415: Warrior weapon specialization is restricted to ITEM0 weapon types 1..15 (excluding launchers/grenades)
    if (tmpl.itemType < 1 || tmpl.itemType > 15) continue;
    const def = bundle.items.itemTypes[tmpl.itemType];
    if (!def || def.slot !== 0) continue;
    if (!tmpl.name || byType.has(tmpl.itemType)) continue;
    byType.set(tmpl.itemType, tmpl.name);
  }
  return Array.from(byType.entries())
    .map(([itemType, label]) => ({ itemType, label }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

function getWeaponTypeName(bundle: GameDataBundle, itemType: number): string {
  const match = bundle.items.templates.find((t) => t.itemType === itemType && t.name);
  return match?.name ?? `Weapon Type #${itemType}`;
}

export function openCampScreenDialog(
  bundle: GameDataBundle,
  party: Character[],
  ctx: CampScreenContext,
  cb: CampScreenCallbacks
): void {
  document.querySelector('#camp-screen-dialog')?.remove();
  if (party.length === 0) return;

  const dlg = document.createElement('dialog');
  dlg.id = 'camp-screen-dialog';
  dlg.className = 'ova-dialog';
  dlg.setAttribute('aria-labelledby', 'camp-screen-title');

  let activeTab: CampTab = ctx.dossierOnly ? 'view' : (ctx.initialTab ?? 'rest');
  let selectedCharIdx = Math.max(0, Math.min(party.length - 1, ctx.initialCharIdx ?? 0));
  const isReadOnlyInv = Boolean(ctx.readOnlyInventory);
  let showUntrainedSkills = false;
  let pendingDropIdx: number | null = null;
  let tradeTargetsByItem: Record<number, number> = {};
  let creditTransferTargetIdx: number | null = null;
  let creditTransferAmount = '';
  let activityLog: CampActivityEntry[] = [
    {
      text: ctx.isSafeZone
        ? 'Perimeter secured. Squad can conduct medical triage, gear transfers, and full rest safely.'
        : 'Field bivouac established in hostile territory. Short rest carries ~5% patrol risk; long rest carries ~18% patrol risk.',
      tone: ctx.isSafeZone ? 'info' : 'warn',
    },
  ];

  const closeDialog = () => {
    if (dlg.open) dlg.close();
    dlg.remove();
  };

  dlg.addEventListener('close', () => {
    dlg.remove();
  });

  const renderRestTab = (): string => {
    const anyInjured = party.some(
      (c) => c.status !== 'Dead' && (c.hpCurrent < c.hpMax || c.status !== 'Okay')
    );
    const aliveCount = party.filter((c) => c.status !== 'Dead').length;
    const totalCredits = party.reduce((sum, c) => sum + (c.credits || 0), 0);

    return `
      <div class="space-y-4">
        <!-- Location & Perimeter Status Banner -->
        <div class="rounded-xl border ${
          ctx.isSafeZone
            ? 'border-emerald-400/50 bg-emerald-950/30'
            : 'border-amber-400/60 bg-amber-950/25'
        } p-3.5 flex flex-wrap items-center justify-between gap-3">
          <div class="space-y-1">
            <div class="flex flex-wrap items-center gap-2">
              <span class="px-2 py-0.5 rounded text-[10px] font-black tracking-wider uppercase ${
                ctx.isSafeZone
                  ? 'bg-emerald-400 text-slate-950'
                  : 'bg-amber-400 text-slate-950'
              }">${
                ctx.isSafeZone
                  ? 'SAFE ZONE'
                  : 'HOSTILE TERRITORY — ~18% PATROL RISK ON LONG REST'
              }</span>
              ${
                ctx.isZeroG
                  ? '<span class="px-2 py-0.5 rounded bg-sky-500/25 border border-sky-400/60 text-sky-200 text-[10px] font-bold uppercase">ZERO-G</span>'
                  : ''
              }
            </div>
            <div class="text-sm font-bold text-amber-200">${escapeHtml(ctx.locationLabel)}</div>
          </div>
          <div class="text-right text-[11px] space-y-0.5">
            <div class="text-sky-300 font-bold">ACTIVE SQUAD: ${aliveCount}/${party.length}</div>
            <div class="text-amber-300">SQUAD CREDITS: ${totalCredits} CR</div>
          </div>
        </div>

        <!-- Primary Camp Commands (FIX / REST 1H / REST 8H) -->
        <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <button id="camp-medic-fix" type="button" class="rounded-xl p-3.5 text-left border transition cursor-pointer ${
            anyInjured
              ? 'bg-emerald-500/20 hover:bg-emerald-500/35 border-emerald-400 shadow-lg shadow-emerald-500/15'
              : 'bg-slate-900 hover:bg-slate-800 border-slate-700'
          }">
            <div class="text-xs font-black text-emerald-300 tracking-wide">✚ MEDIC FIX</div>
            <div class="text-[11px] text-slate-300 mt-1 leading-snug">
              Run Gold Box field triage (Cure Poison &amp; 4-tier Wound Treatment rolls). Zero time risk.
            </div>
          </button>

          <button id="camp-rest-short" type="button" class="rounded-xl p-3.5 text-left border border-sky-400/60 bg-sky-500/15 hover:bg-sky-500/30 transition cursor-pointer">
            <div class="flex items-center justify-between gap-2">
              <span class="text-xs font-black text-sky-200 tracking-wide">REST 1 DAY</span>
              <span class="text-[10px] font-bold ${
                ctx.isSafeZone ? 'text-emerald-300' : 'text-amber-300'
              }">${ctx.isSafeZone ? '0% RISK' : '~5% RISK'}</span>
            </div>
            <div class="text-[11px] text-slate-300 mt-1 leading-snug">
              1990s rest(1): wakes Unconscious operatives &amp; heals +1 HP. Never cures Comatose/Dying/Dead.
            </div>
          </button>

          <button id="camp-rest-full" type="button" class="rounded-xl p-3.5 text-left border border-amber-400/70 bg-amber-500/15 hover:bg-amber-500/30 transition cursor-pointer">
            <div class="flex items-center justify-between gap-2">
              <span class="text-xs font-black text-amber-200 tracking-wide">REST 7 DAYS</span>
              <span class="text-[10px] font-bold ${
                ctx.isSafeZone ? 'text-emerald-300' : 'text-rose-300'
              }">${ctx.isSafeZone ? '0% RISK' : '~18% RISK'}</span>
            </div>
            <div class="text-[11px] text-slate-300 mt-1 leading-snug">
              1990s rest(7): wakes Unconscious operatives &amp; heals +7 HP (+1 HP/day). Visit a Clinic for Comatose.
            </div>
          </button>
        </div>

        <!-- Squad HP & Status Grid -->
        <div class="space-y-2">
          <div class="flex items-center justify-between text-[11px] text-sky-300 uppercase tracking-wider">
            <span>SQUAD STATUS SUMMARY (CLICK OPERATIVE TO VIEW SHEET)</span>
            <span class="text-slate-400">ORDER: FRONT #1–3 • REAR #4–6</span>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            ${party
              .map((ch, idx) => {
                const hpPct = ch.hpMax > 0 ? Math.max(0, Math.min(100, Math.round((ch.hpCurrent / ch.hpMax) * 100))) : 0;
                const hpBarColor =
                  hpPct >= 70 ? 'bg-emerald-400' : hpPct >= 35 ? 'bg-amber-400' : 'bg-rose-500';
                const canLvl = canCharacterLevelUp(ch, bundle.rules);
                return `
                  <button data-jump-view="${idx}" type="button" class="text-left rounded-xl bg-slate-900/95 hover:bg-slate-800/90 border border-slate-800 hover:border-amber-400/60 p-2.5 flex items-center gap-2.5 transition cursor-pointer">
                    <div class="relative w-12 h-12 rounded-lg overflow-hidden border border-amber-400/50 shrink-0">
                      ${renderCharacterPortraitSvg(ch)}
                      <span class="absolute bottom-0 right-0 px-1 bg-slate-950/90 text-[9px] font-bold text-amber-300">#${idx + 1}</span>
                    </div>
                    <div class="min-w-0 flex-1 space-y-1">
                      <div class="flex items-center justify-between gap-1">
                        <span class="text-xs font-bold text-amber-200 truncate">${escapeHtml(ch.name)}</span>
                        <span class="px-1.5 py-0.5 rounded border text-[9px] font-bold shrink-0 ${getStatusBadgeClass(
                          ch.status
                        )}">${ch.status.toUpperCase()}</span>
                      </div>
                      <div class="text-[10px] text-slate-400 truncate">
                        ${escapeHtml(getRaceName(bundle, ch.raceId))} ${escapeHtml(
                  getCareerName(bundle, ch.careerId)
                )} • Lv ${ch.level}${canLvl ? ' <span class="text-emerald-300 font-bold">★ TRAIN</span>' : ''}
                      </div>
                      <div class="space-y-0.5">
                        <div class="flex justify-between text-[10px]">
                          <span class="text-slate-400">HP</span>
                          <span class="font-bold ${
                            hpPct < 50 ? 'text-amber-300' : 'text-emerald-300'
                          }">${ch.hpCurrent}/${ch.hpMax}</span>
                        </div>
                        <div class="h-1.5 rounded-full bg-slate-950 overflow-hidden border border-slate-800">
                          <div class="h-full ${hpBarColor}" style="width:${hpPct}%"></div>
                        </div>
                      </div>
                    </div>
                  </button>
                `;
              })
              .join('')}
          </div>
        </div>

        <!-- Camp Activity & Medical Roll Log -->
        <div class="rounded-xl border border-slate-800 bg-slate-900/80 p-3 space-y-1.5">
          <div class="text-[10px] font-bold tracking-widest text-sky-300 uppercase">CAMP &amp; MEDICAL LOG</div>
          <div data-scroll-key="rest-log" class="max-h-36 overflow-y-auto dialogue-scrollbox space-y-1 pr-1 text-[11px]">
            ${activityLog
              .map((entry) => {
                const cls =
                  entry.tone === 'heal'
                    ? 'text-emerald-300 border-emerald-500/30 bg-emerald-950/30'
                    : entry.tone === 'warn'
                    ? 'text-amber-200 border-amber-500/35 bg-amber-950/30'
                    : 'text-slate-200 border-slate-800 bg-slate-950/60';
                return `<div class="px-2.5 py-1.5 rounded border ${cls}">${escapeHtml(entry.text)}</div>`;
              })
              .join('')}
          </div>
        </div>
      </div>
    `;
  };

  const renderViewTab = (): string => {
    selectedCharIdx = Math.max(0, Math.min(party.length - 1, selectedCharIdx));
    const ch = party[selectedCharIdx];
    const raceName = getRaceName(bundle, ch.raceId);
    const careerName = getCareerName(bundle, ch.careerId);
    const nextXp = xpNeededForNextLevel(ch.level, bundle.rules, ch.careerId);
    const readyToTrain = canCharacterLevelUp(ch, bundle.rules);
    const frontDerivedAC = computeDerivedAC(bundle.rules, bundle.items, ch, false);
    const rearDerivedAC = computeDerivedAC(bundle.rules, bundle.items, ch, true);
    const totalWeight = computeCarriedWeight(bundle.items, ch);
    const weightLimit = abilityLookup(bundle.rules.abilityTables.weightAllowance, ch.abilities[0]);
    const effectiveMove = computeEffectiveMove(bundle.rules, bundle.items, ch);
    const charAge = (ch as Character & { age?: number }).age || 24;
    const combatBreakdown = formatReadiedCombatBreakdown(bundle, ch);
    const loadStatus =
      totalWeight > weightLimit
        ? 'OVERLOADED'
        : effectiveMove < ch.baseMove
        ? 'ENCUMBERED'
        : 'NORMAL';
    const readiedAccessories = ch.inventory.filter((it) => {
      const slot = bundle.items.itemTypes[it.itemType]?.slot;
      return it.readied && (slot === 2 || slot === 3 || slot === 4 || slot === 6 || slot === 7);
    });

    const careerDef = bundle.rules.careers.find((c) => c.id === ch.careerId);
    const careerSkillSet = new Set<number>(careerDef?.careerSkills ?? []);

    const trainedSkills = bundle.rules.skills
      .map((sk) => ({
        def: sk,
        pts: ch.skills[sk.id] ?? 0,
        total: getSkillTotal(bundle.rules, ch, sk.id),
        isCareer: careerSkillSet.has(sk.id),
      }))
      .filter((entry) => showUntrainedSkills || entry.pts > 0)
      .sort((a, b) => b.total - a.total || Number(b.isCareer) - Number(a.isCareer));

    const otherRecipients = party
      .map((member, idx) => ({ member, idx }))
      .filter(({ idx }) => idx !== selectedCharIdx);
    const hasValidTradeTarget = otherRecipients.some(
      ({ member }) => member.inventory.length < MAX_INVENTORY_SLOTS
    );

    return `
      <div class="space-y-4">
        <!-- Operative Selector Bar -->
        <div class="flex flex-wrap gap-1.5">
          ${party
            .map(
              (member, idx) => `
            <button data-view-char="${idx}" type="button" class="px-2.5 py-1.5 rounded-lg text-xs border transition cursor-pointer flex items-center gap-1.5 ${
                idx === selectedCharIdx
                  ? 'bg-amber-400 text-slate-950 border-amber-300 font-black shadow-md shadow-amber-500/20'
                  : 'bg-slate-900 border-slate-700 text-slate-200 hover:border-sky-400/60'
              }">
              <span>#${idx + 1} ${escapeHtml(member.name)}</span>
              <span class="text-[10px] ${
                idx === selectedCharIdx ? 'text-slate-900' : 'text-slate-400'
              }">Lv${member.level} (${member.inventory.length}/${MAX_INVENTORY_SLOTS})</span>
            </button>`
            )
            .join('')}
        </div>

        <!-- Character Sheet Two-Column Grid -->
        <div class="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <!-- Left: Portrait, Identity, Core Combat Metrics, 7 Abilities, 8 Saving Throws -->
          <div class="lg:col-span-5 space-y-3">
            <div class="rounded-xl bg-slate-900/95 border border-amber-400/40 p-3.5 space-y-3">
              <div class="flex items-start gap-3">
                <div class="w-24 h-24 rounded-lg overflow-hidden border-2 border-amber-400/70 shrink-0 shadow-md shadow-amber-500/15">
                  ${renderCharacterPortraitSvg(ch)}
                </div>
                <div class="min-w-0 flex-1 space-y-1">
                  <div class="flex items-center justify-between gap-2">
                    <h2 class="text-base font-black text-amber-200 truncate">${escapeHtml(ch.name)}</h2>
                    <span class="px-1.5 py-0.5 rounded border text-[9px] font-bold shrink-0 ${getStatusBadgeClass(
                      ch.status
                    )}">${ch.status.toUpperCase()}</span>
                  </div>
                  <div class="text-xs text-sky-300 font-bold">
                    ${escapeHtml(raceName)} ${escapeHtml(careerName)}
                  </div>
                  <div class="text-[11px] text-slate-300">
                    Level <span class="text-white font-bold">${ch.level}</span> • ${
      ch.gender === 'female' ? 'Female' : 'Male'
    } • Age <span class="text-white font-bold">${charAge}</span>
                  </div>
                  <div class="text-[11px] flex flex-wrap items-center gap-2 pt-0.5">
                    <span class="text-emerald-300 font-bold">HP ${ch.hpCurrent}/${ch.hpMax}</span>
                    <span class="text-amber-300 font-bold">${ch.credits} CR</span>
                  </div>
                </div>
              </div>

              <!-- Derived Combat Stats -->
              <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center border-t border-slate-800 pt-2.5">
                <div class="rounded-lg bg-slate-950 border border-slate-800 p-2">
                  <div class="text-[9px] text-slate-400 uppercase">ARMOR CLASS</div>
                  <div class="text-sm font-black text-sky-300">AC ${formatClassicAC(frontDerivedAC)}</div>
                  <div class="text-[9px] text-slate-500">Rear ${formatClassicAC(rearDerivedAC)}</div>
                </div>
                <div class="rounded-lg bg-slate-950 border border-slate-800 p-2">
                  <div class="text-[9px] text-slate-400 uppercase">THAC0</div>
                  <div class="text-sm font-black text-rose-300">${combatBreakdown.thac0}</div>
                  <div class="text-[9px] text-slate-400 truncate" title="${escapeHtml(combatBreakdown.damageLabel)}">DMG ${escapeHtml(combatBreakdown.damageLabel)}</div>
                </div>
                <div class="rounded-lg bg-slate-950 border border-slate-800 p-2">
                  <div class="text-[9px] text-slate-400 uppercase">EXPERIENCE</div>
                  <div class="text-xs font-bold text-amber-200">${ch.xp}</div>
                  <div class="text-[9px] ${
                    readyToTrain ? 'text-emerald-300 font-bold' : 'text-slate-500'
                  }">${
      ch.level >= 8 ? 'MAX LEVEL' : readyToTrain ? '★ TRAIN READY' : `Next ${nextXp}`
    }</div>
                </div>
                <div class="rounded-lg bg-slate-950 border border-slate-800 p-2">
                  <div class="text-[9px] text-slate-400 uppercase">MOVE / LOAD</div>
                  <div class="text-xs font-bold ${
                    loadStatus === 'OVERLOADED'
                      ? 'text-rose-300'
                      : loadStatus === 'ENCUMBERED'
                      ? 'text-amber-300'
                      : 'text-white'
                  }">MV ${effectiveMove}${effectiveMove < ch.baseMove ? `/${ch.baseMove}` : ''}</div>
                  <div class="text-[9px] ${
                    loadStatus === 'OVERLOADED'
                      ? 'text-rose-400 font-bold'
                      : loadStatus === 'ENCUMBERED'
                      ? 'text-amber-300'
                      : 'text-slate-500'
                  }" title="Carried weight excludes worn/readied armor">${totalWeight}/${weightLimit} wt</div>
                </div>
              </div>

              <!-- Readied Weapon To-Hit & Damage Breakdown -->
              <div class="rounded-lg bg-slate-950/90 border border-sky-400/25 px-2.5 py-1.5 space-y-0.5 text-[10px]">
                <div class="flex items-center justify-between gap-2">
                  <span class="text-sky-300 font-bold uppercase truncate">READIED: ${escapeHtml(
                    combatBreakdown.weaponLabel
                  )}</span>
                  <span class="text-amber-200 font-bold shrink-0">${escapeHtml(combatBreakdown.damageLabel)}</span>
                </div>
                <div class="text-slate-400 truncate">${escapeHtml(combatBreakdown.detailText)}</div>
              </div>

              ${
                readiedAccessories.length > 0
                  ? `<div class="text-[10px] text-emerald-300 bg-emerald-950/25 border border-emerald-400/30 rounded-lg px-2.5 py-1.5">
                      <span class="font-bold uppercase">COUNTER-GEAR:</span>
                      ${readiedAccessories.map((a) => escapeHtml(a.name)).join(', ')}
                    </div>`
                  : ''
              }

              ${
                ch.weaponSpecializations.length > 0
                  ? `<div class="text-[10px] text-amber-300 bg-amber-950/30 border border-amber-400/35 rounded-lg px-2.5 py-1.5">
                      <span class="font-bold uppercase">WEAPON SPEC:</span>
                      ${ch.weaponSpecializations
                        .map((wt) => escapeHtml(getWeaponTypeName(bundle, wt)))
                        .join(', ')}
                    </div>`
                  : ''
              }
            </div>

            <!-- All 7 Abilities -->
            <div class="rounded-xl bg-slate-900/90 border border-slate-800 p-3 space-y-2">
              <div class="text-[10px] font-bold tracking-widest text-amber-300 uppercase">ATTRIBUTES (STR–TCH)</div>
              <div class="grid grid-cols-7 gap-1.5 text-center">
                ${ABILITY_LABELS.map((lbl, idx) => {
                  const abTips = [
                    'Strength: Melee hit/damage bonus & max carried weight',
                    'Dexterity: Ranged accuracy, initiative & Armor Class bonus',
                    'Constitution: Bonus HP per level & poison/shock resilience',
                    'Intelligence: Technical & command skills; mind-affecting saves',
                    'Wisdom: Awareness, field judgment & medical/willpower checks',
                    'Charisma: Leadership (command allies in combat), Bluff & Diplomacy',
                    'Tech: Jury-Rig, Bypass Security, Programming & engineering systems',
                  ];
                  return `
                  <div title="${abTips[idx]}" class="rounded-lg bg-slate-950 border border-slate-800 hover:border-amber-400/50 py-1.5 cursor-help">
                    <div class="text-[9px] text-slate-400">${lbl}</div>
                    <div class="text-sm font-black text-white">${ch.abilities[idx] ?? 10}</div>
                  </div>`;
                }).join('')}
              </div>
            </div>

            <!-- All 8 Saving Throws -->
            <div class="rounded-xl bg-slate-900/90 border border-slate-800 p-3 space-y-2">
              <div class="flex items-center justify-between text-[10px]">
                <span class="font-bold tracking-widest text-sky-300 uppercase">SAVING THROWS (d20 ≥ TARGET)</span>
                <span class="text-slate-500">Lower = Better</span>
              </div>
              <div class="grid grid-cols-4 gap-1.5 text-center">
                ${SAVE_LABELS.map((lbl, idx) => {
                  const val = ch.saves[idx] ?? bundle.rules.baseSaves[idx] ?? 14;
                  return `
                    <div class="rounded-lg bg-slate-950 border border-slate-800 py-1.5 px-1">
                      <div class="text-[9px] text-slate-400">${lbl}</div>
                      <div class="text-xs font-black text-emerald-300">${val}</div>
                    </div>`;
                }).join('')}
              </div>
            </div>
          </div>

          <!-- Right: Top Trained Skills + Full Inventory (Equip / Trade / Drop) -->
          <div class="lg:col-span-7 space-y-3">
            <!-- Trained Skills (All, with Hover Tooltips) -->
            <div class="rounded-xl bg-slate-900/90 border border-slate-800 p-3 space-y-2">
              <div class="flex flex-wrap items-center justify-between gap-2 text-[10px]">
                <span class="font-bold tracking-widest text-amber-300 uppercase">${
                  showUntrainedSkills ? 'ALL SKILLS (LIVE TOTALS)' : `TRAINED SKILLS (${trainedSkills.length})`
                }</span>
                <div class="flex items-center gap-2">
                  <span class="text-slate-400 hidden sm:inline">Hover skill for details</span>
                  <button id="camp-toggle-untrained" type="button" class="px-2 py-0.5 rounded bg-slate-950 hover:bg-slate-800 border border-slate-700 text-[9px] font-bold text-sky-300 cursor-pointer">${
                    showUntrainedSkills ? 'TRAINED ONLY' : 'SHOW ALL 84'
                  }</button>
                </div>
              </div>
              ${
                trainedSkills.length === 0
                  ? `<div class="text-xs text-slate-500 py-2">No trained skills recorded.</div>`
                  : `<div data-scroll-key="view-skills" class="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-44 overflow-y-auto dialogue-scrollbox pr-1">
                      ${trainedSkills
                        .map((sk) => {
                          const skInfo = getSkillInfo(sk.def.id);
                          const tip = `${sk.def.name} (${sk.def.ability}): ${skInfo.description} (${sk.pts} pts + stat = ${sk.total}%)`;
                          return `
                        <div title="${escapeHtml(tip)}" class="flex items-center justify-between gap-2 px-2.5 py-1 rounded bg-slate-950 border ${
                            sk.isCareer
                              ? 'border-amber-400/35'
                              : sk.pts === 0
                                ? 'border-slate-900 opacity-65'
                                : 'border-slate-800'
                          } hover:border-sky-400/50 text-[11px] cursor-help">
                          <span class="truncate text-slate-200">${escapeHtml(sk.def.name)} <span class="text-[9px] text-slate-500">${sk.def.ability}</span></span>
                          <span class="font-black ${sk.pts > 0 ? 'text-sky-300' : 'text-slate-500'} shrink-0">${sk.total}%</span>
                        </div>`;
                        })
                        .join('')}
                    </div>`
              }
            </div>

            <!-- Full Inventory (X/16) with Equip / Use / Halve / Join / Trade / Drop + Credit Transfer -->
            <div class="rounded-xl bg-slate-900/90 border border-sky-400/35 p-3 space-y-2.5">
              <div class="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <span class="font-bold tracking-widest text-sky-300 uppercase">INVENTORY &amp; EQUIPMENT${
                  isReadOnlyInv ? ' (IN-COMBAT VIEW)' : ''
                }</span>
                <span class="font-bold ${
                  ch.inventory.length >= MAX_INVENTORY_SLOTS ? 'text-rose-400' : 'text-amber-300'
                }">${ch.inventory.length}/${MAX_INVENTORY_SLOTS} SLOTS • ${totalWeight}/${weightLimit} WT</span>
              </div>
              ${
                isReadOnlyInv
                  ? `<div class="rounded-lg bg-amber-950/35 border border-amber-400/40 px-2.5 py-1.5 text-[10px] text-amber-200">
                      Tactical combat in progress — inspecting loadout in read-only mode. Use Combat HUD controls on your turn to swap weapons or use consumables.
                    </div>`
                  : ''
              }

              ${
                !isReadOnlyInv && otherRecipients.length > 0
                  ? (() => {
                      const validCreditTarget =
                        creditTransferTargetIdx !== null &&
                        creditTransferTargetIdx !== selectedCharIdx &&
                        party[creditTransferTargetIdx] !== undefined
                          ? creditTransferTargetIdx
                          : otherRecipients[0].idx;
                      const defaultAmt =
                        creditTransferAmount !== ''
                          ? creditTransferAmount
                          : String(Math.min(100, ch.credits));
                      return `
                        <div class="rounded-lg bg-slate-950/90 border border-amber-400/30 p-2 flex flex-wrap items-center gap-1.5 text-[10px]">
                          <span class="text-amber-300 font-bold uppercase">CREDITS (${ch.credits} CR):</span>
                          <select id="camp-cr-target" aria-label="Credit transfer recipient" class="rounded bg-slate-900 border border-slate-700 px-1.5 py-1 text-[10px] text-slate-200 max-w-[140px]">
                            ${otherRecipients
                              .map(
                                ({ member, idx }) =>
                                  `<option value="${idx}" ${
                                    idx === validCreditTarget ? 'selected' : ''
                                  }>${escapeHtml(member.name)} (${member.credits} CR)</option>`
                              )
                              .join('')}
                          </select>
                          <input id="camp-cr-amount" type="number" min="1" max="${Math.max(
                            1,
                            ch.credits
                          )}" value="${escapeHtml(
                        defaultAmt
                      )}" aria-label="Credits amount to send" class="w-20 rounded bg-slate-900 border border-slate-700 focus:border-amber-400 px-2 py-1 text-[10px] text-amber-100 outline-none" />
                          <button id="camp-cr-send" type="button" ${
                            ch.credits <= 0 ? 'disabled' : ''
                          } class="px-2.5 py-1 rounded text-[10px] font-black border transition cursor-pointer ${
                        ch.credits > 0
                          ? 'bg-amber-400/20 hover:bg-amber-400 hover:text-slate-950 border-amber-400/70 text-amber-200'
                          : 'bg-slate-900 border-slate-800 text-slate-600 cursor-not-allowed'
                      }">SEND CR →</button>
                        </div>
                      `;
                    })()
                  : ''
              }

              <div data-scroll-key="view-inventory" class="space-y-2 max-h-[300px] overflow-y-auto dialogue-scrollbox pr-1">
                ${
                  ch.inventory.length === 0
                    ? `<div class="rounded-lg bg-slate-950 border border-slate-800 p-5 text-center text-xs text-slate-500">Inventory is empty.</div>`
                    : ch.inventory
                        .map((it, itemIdx) => {
                          const def = bundle.items.itemTypes[it.itemType];
                          const isEquippable = def !== undefined && EQUIP_SLOT_SET.has(def.slot);
                          const consumableKind = classifyConsumable(it, def);
                          const isStackable = isStackableCampItem(it);
                          const showHalve = !isReadOnlyInv && isStackable && (it.quantity || 0) >= 2;
                          const canHalve = showHalve && ch.inventory.length < MAX_INVENTORY_SLOTS;
                          const showJoin = !isReadOnlyInv && hasDuplicateStackInInventory(ch, itemIdx);
                          const defaultRecipient =
                            otherRecipients.find(
                              ({ member }) => member.inventory.length < MAX_INVENTORY_SLOTS
                            )?.idx ?? otherRecipients[0]?.idx ?? -1;
                          const chosenTargetIdx =
                            tradeTargetsByItem[itemIdx] !== undefined &&
                            tradeTargetsByItem[itemIdx] !== selectedCharIdx
                              ? tradeTargetsByItem[itemIdx]
                              : defaultRecipient;
                          const targetMember = party[chosenTargetIdx];
                          const canTradeItem =
                            hasValidTradeTarget &&
                            targetMember !== undefined &&
                            targetMember.inventory.length < MAX_INVENTORY_SLOTS;
                          const confirmingDrop = pendingDropIdx === itemIdx;

                          return `
                            <div class="rounded-lg bg-slate-950/95 border ${
                              it.readied ? 'border-emerald-400/70' : 'border-slate-800'
                            } p-2.5 space-y-2">
                              <div class="flex flex-wrap items-start justify-between gap-2">
                                <div class="min-w-0">
                                  <div class="flex items-center gap-1.5">
                                    <span class="text-xs font-bold ${
                                      it.readied ? 'text-emerald-300' : 'text-amber-100'
                                    }">${escapeHtml(it.name)}</span>
                                    ${
                                      it.readied
                                        ? '<span class="px-1.5 py-0.2 rounded bg-emerald-500/20 border border-emerald-400/60 text-emerald-200 text-[9px] font-bold">READY</span>'
                                        : ''
                                    }
                                  </div>
                                  <div class="text-[10px] text-slate-400 mt-0.5">${escapeHtml(
                                    formatItemMeta(bundle, it)
                                  )}</div>
                                </div>
                              </div>

                              ${
                                isReadOnlyInv
                                  ? ''
                                  : `<div class="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-900">
                                <button data-item-ready="${itemIdx}" type="button" class="px-2.5 py-1 rounded text-[10px] font-bold border transition cursor-pointer ${
                            it.readied
                              ? 'bg-emerald-500/20 hover:bg-slate-800 border-emerald-400/70 text-emerald-200'
                              : isEquippable
                              ? 'bg-sky-500/20 hover:bg-sky-400 hover:text-slate-950 border-sky-400/60 text-sky-200'
                              : 'bg-slate-900 hover:bg-slate-800 border-slate-700 text-slate-300'
                          }">${it.readied ? 'UNREADY' : 'EQUIP / READY'}</button>

                                ${
                                  consumableKind === 'antidote'
                                    ? `<button data-item-use="${itemIdx}" type="button" class="px-2.5 py-1 rounded text-[10px] font-bold border transition cursor-pointer bg-emerald-500/20 hover:bg-emerald-400 hover:text-slate-950 border-emerald-400/70 text-emerald-200">USE</button>`
                                    : ''
                                }

                                ${
                                  showHalve
                                    ? `<button data-item-halve="${itemIdx}" type="button" ${
                                        canHalve ? '' : 'disabled'
                                      } title="${
                                        canHalve
                                          ? 'Split stack in half (gear.cpp HALVE)'
                                          : 'Pack full (16/16 slots)'
                                      }" class="px-2 py-1 rounded text-[10px] font-bold border transition cursor-pointer ${
                                        canHalve
                                          ? 'bg-indigo-500/20 hover:bg-indigo-400 hover:text-slate-950 border-indigo-400/60 text-indigo-200'
                                          : 'bg-slate-900 border-slate-800 text-slate-600 cursor-not-allowed'
                                      }">HALVE</button>`
                                    : ''
                                }

                                ${
                                  showJoin
                                    ? `<button data-item-join="${itemIdx}" type="button" title="Merge matching stacks (gear.cpp JOIN)" class="px-2 py-1 rounded text-[10px] font-bold border transition cursor-pointer bg-teal-500/20 hover:bg-teal-400 hover:text-slate-950 border-teal-400/60 text-teal-200">JOIN</button>`
                                    : ''
                                }

                                ${
                                  otherRecipients.length > 0
                                    ? `
                                  <div class="flex items-center gap-1 ml-auto">
                                    <select data-trade-select="${itemIdx}" aria-label="Trade target for ${escapeHtml(
                                        it.name
                                      )}" class="rounded bg-slate-900 border border-slate-700 px-1.5 py-1 text-[10px] text-slate-200 max-w-[140px]">
                                      ${otherRecipients
                                        .map(({ member, idx }) => {
                                          const full = member.inventory.length >= MAX_INVENTORY_SLOTS;
                                          return `<option value="${idx}" ${
                                            idx === chosenTargetIdx ? 'selected' : ''
                                          } ${full ? 'disabled' : ''}>${escapeHtml(member.name)} (${
                                            member.inventory.length
                                          }/${MAX_INVENTORY_SLOTS})${full ? ' FULL' : ''}</option>`;
                                        })
                                        .join('')}
                                    </select>
                                    <button data-item-trade="${itemIdx}" type="button" ${
                                        canTradeItem ? '' : 'disabled'
                                      } class="px-2 py-1 rounded text-[10px] font-bold border transition cursor-pointer ${
                                        canTradeItem
                                          ? 'bg-amber-400/20 hover:bg-amber-400 hover:text-slate-950 border-amber-400/70 text-amber-200'
                                          : 'bg-slate-900 border-slate-800 text-slate-600 cursor-not-allowed'
                                      }">TRADE →</button>
                                  </div>`
                                    : ''
                                }

                                ${
                                  confirmingDrop
                                    ? `<button data-item-drop-confirm="${itemIdx}" type="button" class="px-2 py-1 rounded bg-rose-500 hover:bg-rose-400 text-slate-950 text-[10px] font-black cursor-pointer">CONFIRM DROP</button>
                                       <button data-item-drop-cancel type="button" class="px-1.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 text-[10px] cursor-pointer">✕</button>`
                                    : `<button data-item-drop="${itemIdx}" type="button" class="px-2 py-1 rounded bg-rose-950/70 hover:bg-rose-700 border border-rose-500/40 text-rose-200 text-[10px] font-bold cursor-pointer">DROP</button>`
                                }
                              </div>`
                              }
                            </div>
                          `;
                        })
                        .join('')
                }
              </div>
            </div>
          </div>
        </div>
      </div>
    `;
  };

  const renderOrderTab = (): string => {
    return `
      <div class="space-y-3">
        <div class="rounded-xl bg-slate-900/90 border border-sky-400/40 p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div>
            <span class="font-bold text-amber-300 uppercase">GOLD BOX MARCHING FORMATION</span>
            <p class="text-[11px] text-slate-300 mt-0.5">
              Reorder operatives with ▲ / ▼. Slots <span class="text-amber-200 font-bold">#1–#3</span> deploy on the Front Rank vanguard; Slots <span class="text-sky-200 font-bold">#4–#6</span> hold the Rear Rank support line.
            </p>
          </div>
        </div>

        <div class="space-y-2">
          ${party
            .map((ch, idx) => {
              const isFront = idx < 3;
              const rankLabel =
                idx === 0
                  ? 'POINT / LEADER'
                  : isFront
                  ? 'FRONT RANK'
                  : idx === party.length - 1
                  ? 'REAR GUARD'
                  : 'REAR RANK';
              const derivedAC = computeDerivedAC(bundle.rules, bundle.items, ch, false);
              return `
                <div class="rounded-xl bg-slate-900/95 border ${
                  isFront ? 'border-amber-400/45' : 'border-sky-400/35'
                } p-3 flex flex-wrap items-center gap-3">
                  <div class="w-16 text-center shrink-0">
                    <div class="text-lg font-black ${
                      isFront ? 'text-amber-300' : 'text-sky-300'
                    }">#${idx + 1}</div>
                    <div class="text-[9px] font-bold uppercase ${
                      isFront ? 'text-amber-200/80' : 'text-sky-200/80'
                    }">${rankLabel}</div>
                  </div>

                  <div class="w-12 h-12 rounded-lg overflow-hidden border border-amber-400/60 shrink-0">
                    ${renderCharacterPortraitSvg(ch)}
                  </div>

                  <div class="min-w-0 flex-1 space-y-0.5">
                    <div class="flex flex-wrap items-center gap-2">
                      <span class="text-sm font-black text-amber-200">${escapeHtml(ch.name)}</span>
                      <span class="text-[11px] text-sky-300">${escapeHtml(
                        getRaceName(bundle, ch.raceId)
                      )} ${escapeHtml(getCareerName(bundle, ch.careerId))} • Lv ${ch.level}</span>
                      <span class="px-1.5 py-0.5 rounded border text-[9px] font-bold ${getStatusBadgeClass(
                        ch.status
                      )}">${ch.status.toUpperCase()}</span>
                    </div>
                    <div class="text-[11px] text-slate-300 flex flex-wrap items-center gap-3">
                      <span class="text-emerald-300 font-bold">HP ${ch.hpCurrent}/${ch.hpMax}</span>
                      <span>AC ${formatClassicAC(derivedAC)}</span>
                      <span class="text-slate-400">Readied: <span class="text-slate-200">${escapeHtml(
                        getReadiedWeaponLabel(bundle, ch)
                      )}</span></span>
                    </div>
                  </div>

                  <div class="flex items-center gap-1.5 shrink-0">
                    <button data-order-up="${idx}" type="button" ${
                idx === 0 ? 'disabled' : ''
              } aria-label="Move ${escapeHtml(ch.name)} up" class="px-3 py-2 rounded-lg text-xs font-black border transition cursor-pointer ${
                idx === 0
                  ? 'bg-slate-950 border-slate-800 text-slate-600 cursor-not-allowed'
                  : 'bg-slate-800 hover:bg-amber-400 hover:text-slate-950 border-amber-400/50 text-amber-200'
              }">▲</button>
                    <button data-order-down="${idx}" type="button" ${
                idx === party.length - 1 ? 'disabled' : ''
              } aria-label="Move ${escapeHtml(ch.name)} down" class="px-3 py-2 rounded-lg text-xs font-black border transition cursor-pointer ${
                idx === party.length - 1
                  ? 'bg-slate-950 border-slate-800 text-slate-600 cursor-not-allowed'
                  : 'bg-slate-800 hover:bg-sky-400 hover:text-slate-950 border-sky-400/50 text-sky-200'
              }">▼</button>
                  </div>
                </div>
              `;
            })
            .join('')}
        </div>
      </div>
    `;
  };

  const render = (isFirstRender = false, resetScroll = false) => {
    const savedScrolls = new Map<string, number>();
    if (!isFirstRender && !resetScroll) {
      dlg.querySelectorAll<HTMLElement>('[data-scroll-key]').forEach((el) => {
        const key = el.dataset.scrollKey;
        if (key) savedScrolls.set(key, el.scrollTop);
      });
    }
    dlg.innerHTML = `
      <div class="bg-slate-950 border-2 border-amber-400/90 rounded-2xl p-4 sm:p-5 w-[min(96vw,980px)] max-h-[90vh] flex flex-col gap-4 text-slate-100 font-mono shadow-2xl shadow-amber-500/20">
        <!-- Header -->
        <div class="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3 shrink-0">
          <div>
            <div class="text-[10px] tracking-[0.28em] text-sky-300 uppercase">${
              ctx.dossierOnly
                ? 'OPERATIVE DOSSIER // STATS • SKILLS • INVENTORY & EQUIPMENT'
                : 'GOLD BOX BIVOUAC // REST • FIX • VIEW • ORDER'
            }</div>
            <h1 id="camp-screen-title" class="text-xl sm:text-2xl font-black italic text-amber-300">${
              ctx.dossierOnly ? 'CHARACTER SHEET &amp; GEAR' : 'CAMP SCREEN'
            }</h1>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            ${
              ctx.dossierOnly
                ? ''
                : `<button id="camp-save-load" type="button" class="px-3.5 py-2 rounded-lg bg-sky-500/20 hover:bg-sky-500/35 border border-sky-400/70 text-sky-200 text-xs font-bold cursor-pointer">
              SAVE / LOAD
            </button>`
            }
            <button id="camp-exit" type="button" ${
              isFirstRender ? 'autofocus' : ''
            } class="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-amber-400 hover:text-slate-950 border border-slate-600 text-slate-100 text-xs font-bold cursor-pointer">
              ${ctx.dossierOnly ? 'CLOSE [ESC]' : 'EXIT CAMP [ESC]'}
            </button>
          </div>
        </div>

        ${
          ctx.dossierOnly
            ? ''
            : `<!-- Tab Navigation -->
        <div class="flex flex-wrap items-center gap-2 shrink-0">
          <button data-camp-tab="rest" type="button" class="px-3.5 py-2 rounded-lg text-xs font-bold border transition cursor-pointer ${
            activeTab === 'rest'
              ? 'bg-amber-400 text-slate-950 border-amber-300 shadow-md shadow-amber-500/20'
              : 'bg-slate-900 border-slate-700 text-slate-300 hover:border-amber-400/50'
          }">CAMP &amp; REST</button>
          <button data-camp-tab="view" type="button" class="px-3.5 py-2 rounded-lg text-xs font-bold border transition cursor-pointer ${
            activeTab === 'view'
              ? 'bg-sky-400 text-slate-950 border-sky-300 shadow-md shadow-sky-500/20'
              : 'bg-slate-900 border-slate-700 text-slate-300 hover:border-sky-400/50'
          }">VIEW &amp; TRADE GEAR</button>
          <button data-camp-tab="order" type="button" class="px-3.5 py-2 rounded-lg text-xs font-bold border transition cursor-pointer ${
            activeTab === 'order'
              ? 'bg-emerald-400 text-slate-950 border-emerald-300 shadow-md shadow-emerald-500/20'
              : 'bg-slate-900 border-slate-700 text-slate-300 hover:border-emerald-400/50'
          }">MARCHING ORDER</button>
        </div>`
        }

        <!-- Scrollable Tab Body -->
        <div data-scroll-key="tab-body" class="flex-1 min-h-0 overflow-y-auto dialogue-scrollbox pr-1">
          ${
            activeTab === 'rest'
              ? renderRestTab()
              : activeTab === 'view'
              ? renderViewTab()
              : renderOrderTab()
          }
        </div>
      </div>
    `;

    // Restore scroll positions so trading, equipping, or changing dropdowns never jumps to top
    if (savedScrolls.size > 0) {
      dlg.querySelectorAll<HTMLElement>('[data-scroll-key]').forEach((el) => {
        const key = el.dataset.scrollKey;
        const prevTop = key ? savedScrolls.get(key) : undefined;
        if (prevTop !== undefined) el.scrollTop = prevTop;
      });
    }

    // Header actions
    dlg.querySelector('#camp-save-load')?.addEventListener('click', () => {
      cb.onOpenSaveLoad();
    });
    dlg.querySelector('#camp-exit')?.addEventListener('click', () => {
      closeDialog();
    });

    // Tab switches
    dlg.querySelectorAll<HTMLButtonElement>('[data-camp-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeTab = btn.dataset.campTab as CampTab;
        pendingDropIdx = null;
        render(false, true);
      });
    });

    // Jump from Rest squad card to View sheet
    dlg.querySelectorAll<HTMLButtonElement>('[data-jump-view]').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedCharIdx = Number(btn.dataset.jumpView);
        activeTab = 'view';
        pendingDropIdx = null;
        tradeTargetsByItem = {};
        render();
      });
    });

    // Tab A: MEDIC FIX
    dlg.querySelector('#camp-medic-fix')?.addEventListener('click', () => {
      const report = runPostCombatMedicalPhase(bundle.rules, party);
      const newLines: CampActivityEntry[] = [];

      if (report.entries.length > 0) {
        for (const entry of report.entries) {
          let detail = `${entry.medicName} used ${entry.skillName} on ${entry.patientName}`;
          if (entry.curedPoison) detail += ' — neutralized poison!';
          else if (entry.hpHealed > 0) {
            detail += ` — restored +${entry.hpHealed} HP${entry.revived ? ' (Revived!)' : ''}.`;
          }
          newLines.push({ text: detail, tone: 'heal' });
          cb.onLog(`MEDIC FIX: ${detail}`, 'victory');
        }
        const totalHealed = Object.values(report.healedByUid).reduce((s, n) => s + n, 0);
        cb.onToast(
          totalHealed > 0
            ? `MEDIC FIX: Restored +${totalHealed} total HP across the squad.`
            : 'MEDIC FIX: Field treatment completed.'
        );
      } else if (!report.hadInjuries) {
        const msg = 'MEDIC FIX: All active squad members are already at full HP.';
        newLines.push({ text: msg, tone: 'info' });
        cb.onToast(msg);
      } else if (!report.hadMedics) {
        const msg = 'MEDIC FIX: No healthy operative with medical skills available.';
        newLines.push({ text: msg, tone: 'warn' });
        cb.onLog(msg, 'miss');
        cb.onToast(msg);
      } else {
        const msg = 'MEDIC FIX: Field triage skill checks missed. Try resting or re-attempting triage.';
        newLines.push({ text: msg, tone: 'warn' });
        cb.onLog(msg, 'miss');
        cb.onToast(msg);
      }

      activityLog = [...newLines, ...activityLog].slice(0, 12);
      cb.onUpdated();
      render();
    });

    // Tab A: REST 1 HOUR
    dlg.querySelector('#camp-rest-short')?.addEventListener('click', () => {
      if (!ctx.isSafeZone && Math.random() < SHORT_REST_AMBUSH_CHANCE) {
        cb.onLog('CAMP AMBUSH! A hostile patrol discovered the squad during short rest!', 'hazard');
        cb.onToast('AMBUSH! Hostile patrol interrupted 1-hour rest!');
        closeDialog();
        cb.onTriggerAmbush();
        return;
      }

      // Exact OG rest(n) parity (travel.cpp:150-161): 1-day rest wakes Unconscious -> Okay & heals +1 HP/day.
      // Never heals Dying/Comatose/Dead and NEVER refills ammo for free!
      advanceGameTimeEffects(party, 24, 'hours');
      const restRes = campRestSquad(party, 1);
      const summary = `Rest (1 Day): Restored +${restRes.healedTotal} HP${
        restRes.revivedCount > 0 ? `, revived ${restRes.revivedCount} unconscious operative(s)` : ''
      }. (Visit a Med-Clinic for critical trauma; buy ammo at a Supply Depot.)`;
      activityLog = [{ text: summary, tone: 'heal' as const }, ...activityLog].slice(0, 12);
      cb.onLog(summary, 'info');
      cb.onToast(`REST 1 DAY: +${restRes.healedTotal} HP recovered.`);
      cb.onUpdated();
      render();
    });

    // Tab A: REST 7 DAYS (OG 1 HP/day pacing, never free ammo or full-revive cheat!)
    dlg.querySelector('#camp-rest-full')?.addEventListener('click', () => {
      if (!ctx.isSafeZone && Math.random() < LONG_REST_AMBUSH_CHANCE) {
        cb.onLog('PATROL AMBUSH! Hostile forces struck the camp during extended rest!', 'hazard');
        cb.onToast('AMBUSH! Hostile patrol discovered the camp!');
        closeDialog();
        cb.onTriggerAmbush();
        return;
      }

      advanceGameTimeEffects(party, 168, 'hours');
      const baseRest = campRestSquad(party, 7);
      const summary = `Extended Rest (7 Days): Restored +${baseRest.healedTotal} HP (+1 HP/day)${
        baseRest.revivedCount > 0 ? `, woke ${baseRest.revivedCount} unconscious operative(s)` : ''
      }.`;
      activityLog = [{ text: summary, tone: 'heal' as const }, ...activityLog].slice(0, 12);
      cb.onLog(summary, 'victory');
      cb.onToast(`REST 7 DAYS: +${baseRest.healedTotal} HP (+1 HP/day).`);
      cb.onUpdated();
      render();
    });

    // Tab B: Operative selection & skill toggle
    dlg.querySelector('#camp-toggle-untrained')?.addEventListener('click', () => {
      showUntrainedSkills = !showUntrainedSkills;
      render();
    });
    dlg.querySelectorAll<HTMLButtonElement>('[data-view-char]').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedCharIdx = Number(btn.dataset.viewChar);
        pendingDropIdx = null;
        tradeTargetsByItem = {};
        creditTransferTargetIdx = null;
        creditTransferAmount = '';
        render();
      });
    });

    // Tab B: Use consumable (Poison Antidote) out of combat
    dlg.querySelectorAll<HTMLButtonElement>('[data-item-use]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const ch = party[selectedCharIdx];
        const idx = Number(btn.dataset.itemUse);
        if (!ch) return;
        const res = useOutOfCombatConsumable(bundle.items, ch, idx, ch);
        cb.onToast(res.log);
        if (res.used) {
          cb.onLog(res.log, 'victory');
          cb.onUpdated();
          render();
        }
      });
    });

    // Tab B: Equip / Ready toggle (single-slot enforcement across weapons, armor & counter-gear)
    dlg.querySelectorAll<HTMLButtonElement>('[data-item-ready]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const ch = party[selectedCharIdx];
        const idx = Number(btn.dataset.itemReady);
        const item = ch?.inventory[idx];
        if (!ch || !item) return;

        if (toggleReadyItem(bundle.items, ch, idx)) {
          cb.onToast(
            item.readied ? `${ch.name} readied ${item.name}.` : `${ch.name} unreadied ${item.name}.`
          );
          pendingDropIdx = null;
          cb.onUpdated();
          render();
        }
      });
    });

    // Tab B: Halve stackable item (gear.cpp HALVE)
    dlg.querySelectorAll<HTMLButtonElement>('[data-item-halve]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const ch = party[selectedCharIdx];
        const idx = Number(btn.dataset.itemHalve);
        const item = ch?.inventory[idx];
        if (!ch || !item) return;

        if (!halveInventoryStack(ch, idx)) {
          cb.onToast(`Cannot halve ${item.name} (pack full or quantity < 2).`);
          return;
        }
        pendingDropIdx = null;
        tradeTargetsByItem = {};
        const msg = `${ch.name} halved ${item.name} stack.`;
        cb.onLog(msg, 'info');
        cb.onToast(msg);
        cb.onUpdated();
        render();
      });
    });

    // Tab B: Join matching item stacks (gear.cpp JOIN)
    dlg.querySelectorAll<HTMLButtonElement>('[data-item-join]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const ch = party[selectedCharIdx];
        const idx = Number(btn.dataset.itemJoin);
        const item = ch?.inventory[idx];
        if (!ch || !item) return;
        const itemName = item.name;

        if (!joinInventoryStacks(ch, idx)) {
          cb.onToast(`No matching ${itemName} stacks to join.`);
          return;
        }
        pendingDropIdx = null;
        tradeTargetsByItem = {};
        const msg = `${ch.name} joined matching ${itemName} stacks.`;
        cb.onLog(msg, 'info');
        cb.onToast(msg);
        cb.onUpdated();
        render();
      });
    });

    // Tab B: Individual Credit Transfer (gear.cpp ViewTrade -> transferCredits)
    dlg.querySelector<HTMLSelectElement>('#camp-cr-target')?.addEventListener('change', (e) => {
      creditTransferTargetIdx = Number((e.target as HTMLSelectElement).value);
    });
    dlg.querySelector<HTMLInputElement>('#camp-cr-amount')?.addEventListener('input', (e) => {
      creditTransferAmount = (e.target as HTMLInputElement).value;
    });
    dlg.querySelector<HTMLButtonElement>('#camp-cr-send')?.addEventListener('click', () => {
      const giver = party[selectedCharIdx];
      if (!giver) return;
      const targetSel = dlg.querySelector<HTMLSelectElement>('#camp-cr-target');
      const amtInput = dlg.querySelector<HTMLInputElement>('#camp-cr-amount');
      const targetIdx = targetSel ? Number(targetSel.value) : creditTransferTargetIdx ?? -1;
      const recipient = party[targetIdx];
      const amount = Math.floor(Number(amtInput?.value ?? creditTransferAmount));

      if (!recipient || recipient === giver) {
        cb.onToast('Select another squad operative to receive credits.');
        return;
      }
      if (!Number.isFinite(amount) || amount <= 0 || amount > giver.credits) {
        cb.onToast(`Enter a valid amount between 1 and ${giver.credits} CR.`);
        return;
      }
      if (!transferCredits(giver, recipient, amount)) {
        cb.onToast('Credit transfer failed.');
        return;
      }
      creditTransferTargetIdx = targetIdx;
      creditTransferAmount = String(Math.min(amount, giver.credits));
      const msg = `${giver.name} sent ${amount} CR → ${recipient.name}.`;
      cb.onLog(msg, 'info');
      cb.onToast(msg);
      cb.onUpdated();
      render();
    });

    // Tab B: Trade dropdown selection
    dlg.querySelectorAll<HTMLSelectElement>('[data-trade-select]').forEach((sel) => {
      sel.addEventListener('change', () => {
        const itemIdx = Number(sel.dataset.tradeSelect);
        tradeTargetsByItem[itemIdx] = Number(sel.value);
        render();
      });
    });

    // Tab B: Trade item execution
    dlg.querySelectorAll<HTMLButtonElement>('[data-item-trade]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const giver = party[selectedCharIdx];
        const itemIdx = Number(btn.dataset.itemTrade);
        const item = giver?.inventory[itemIdx];
        if (!giver || !item) return;

        const selEl = dlg.querySelector<HTMLSelectElement>(`[data-trade-select="${itemIdx}"]`);
        const targetIdx = selEl ? Number(selEl.value) : tradeTargetsByItem[itemIdx];
        const recipient = party[targetIdx];
        if (!recipient || recipient === giver) return;

        if (recipient.inventory.length >= MAX_INVENTORY_SLOTS) {
          cb.onToast(`${recipient.name}'s pack is full (${MAX_INVENTORY_SLOTS}/${MAX_INVENTORY_SLOTS}).`);
          return;
        }

        const transferred: ItemTemplate = {
          ...item,
          readied: false,
          special: [...item.special],
          nameIds: [...item.nameIds],
        };
        const added = giveItemSafe(recipient, transferred, MAX_INVENTORY_SLOTS);
        if (!added) {
          cb.onToast(`${recipient.name} cannot carry more items.`);
          return;
        }
        giver.inventory.splice(itemIdx, 1);
        pendingDropIdx = null;
        tradeTargetsByItem = {};
        const msg = `${giver.name} traded ${item.name} → ${recipient.name}.`;
        cb.onLog(msg, 'info');
        cb.onToast(msg);
        cb.onUpdated();
        render();
      });
    });

    // Tab B: Drop item (inline 2-step confirmation)
    dlg.querySelectorAll<HTMLButtonElement>('[data-item-drop]').forEach((btn) => {
      btn.addEventListener('click', () => {
        pendingDropIdx = Number(btn.dataset.itemDrop);
        render();
      });
    });
    dlg.querySelector('[data-item-drop-cancel]')?.addEventListener('click', () => {
      pendingDropIdx = null;
      render();
    });
    dlg.querySelectorAll<HTMLButtonElement>('[data-item-drop-confirm]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const ch = party[selectedCharIdx];
        const idx = Number(btn.dataset.itemDropConfirm);
        const [removed] = ch ? ch.inventory.splice(idx, 1) : [];
        pendingDropIdx = null;
        if (!ch || !removed) return;
        const msg = `${ch.name} dropped ${removed.name}.`;
        cb.onLog(msg, 'info');
        cb.onToast(msg);
        cb.onUpdated();
        render();
      });
    });

    // Tab C: Marching Order Up / Down
    dlg.querySelectorAll<HTMLButtonElement>('[data-order-up]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.orderUp);
        if (idx <= 0 || idx >= party.length) return;
        [party[idx - 1], party[idx]] = [party[idx], party[idx - 1]];
        if (selectedCharIdx === idx) selectedCharIdx = idx - 1;
        else if (selectedCharIdx === idx - 1) selectedCharIdx = idx;
        cb.onUpdated();
        cb.onToast(`Moved ${party[idx - 1].name} up to Rank #${idx}.`);
        render();
      });
    });
    dlg.querySelectorAll<HTMLButtonElement>('[data-order-down]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.orderDown);
        if (idx < 0 || idx >= party.length - 1) return;
        [party[idx], party[idx + 1]] = [party[idx + 1], party[idx]];
        if (selectedCharIdx === idx) selectedCharIdx = idx + 1;
        else if (selectedCharIdx === idx + 1) selectedCharIdx = idx;
        cb.onUpdated();
        cb.onToast(`Moved ${party[idx + 1].name} down to Rank #${idx + 2}.`);
        render();
      });
    });
  };

  document.body.appendChild(dlg);
  render(true);
  dlg.showModal();
}

export function openCharacterSheetDialog(
  bundle: GameDataBundle,
  party: Character[],
  initialCharIdx: number,
  opts: {
    locationLabel: string;
    isZeroG?: boolean;
    readOnlyInventory?: boolean;
  },
  cb: {
    onUpdated: () => void;
    onLog: (msg: string, tone: 'info' | 'hit' | 'miss' | 'hazard' | 'victory') => void;
    onToast: (msg: string) => void;
  }
): void {
  openCampScreenDialog(
    bundle,
    party,
    {
      locationLabel: opts.locationLabel,
      isSafeZone: true,
      isZeroG: Boolean(opts.isZeroG),
      initialTab: 'view',
      initialCharIdx,
      dossierOnly: true,
      readOnlyInventory: opts.readOnlyInventory,
    },
    {
      onUpdated: cb.onUpdated,
      onOpenSaveLoad: () => {},
      onTriggerAmbush: () => {},
      onLog: cb.onLog,
      onToast: cb.onToast,
    }
  );
}

export function openLevelUpSkillDialog(
  bundle: GameDataBundle,
  ch: Character,
  hpGain: number,
  onDone: () => void
): void {
  document.querySelector('#level-up-dialog')?.remove();

  const dlg = document.createElement('dialog');
  dlg.id = 'level-up-dialog';
  dlg.className = 'ova-dialog';
  dlg.setAttribute('aria-labelledby', 'level-up-title');

  const race = bundle.rules.races.find((r) => r.id === ch.raceId) ?? bundle.rules.races[0];
  const career = bundle.rules.careers.find((c) => c.id === ch.careerId) ?? bundle.rules.careers[0];
  const careerSkillIds = career.careerSkills;
  const careerSkillSet = new Set<number>(careerSkillIds);

  const generalSkills: SkillDef[] = bundle.rules.skills
    .filter(
      (s) =>
        s.offered &&
        !careerSkillSet.has(s.id) &&
        (s.id < 16 || s.id > 23 || ch.careerId === 2)
    )
    .sort((a, b) => {
      const aPts = ch.skills[a.id] ?? 0;
      const bPts = ch.skills[b.id] ?? 0;
      if (aPts !== bPts) return bPts - aPts;
      return a.name.localeCompare(b.name);
    });

  const isWarrior = ch.careerId === 3;
  // train.cpp:56: Warriors gain weapon specialization ONLY on even levels (Lv 4, 6, 8)
  const canPickWeaponSpec = isWarrior && ch.level % 2 === 0;
  const weaponOptions = canPickWeaponSpec ? getWeaponTypeOptions(bundle) : [];

  const stagedDelta: Record<number, number> = {};
  let careerPointsLeft = LEVEL_UP_CAREER_POINTS;
  let generalPointsLeft = LEVEL_UP_GENERAL_POINTS;
  let selectedWeaponSpec: number | null = null;
  let generalFilter = '';
  let generalTrainedOnly = false;
  let doneCalled = false;

  const finishOnce = () => {
    if (doneCalled) return;
    doneCalled = true;
    onDone();
  };

  const buildPreviewSkills = (): Record<number, number> => {
    const merged: Record<number, number> = { ...ch.skills };
    for (const [sidStr, delta] of Object.entries(stagedDelta)) {
      if (delta <= 0) continue;
      const sid = Number(sidStr);
      merged[sid] = (merged[sid] ?? 0) + delta;
    }
    return merged;
  };

  const buildPreviewChar = (previewSkills: Record<number, number>): Character => ({
    ...ch,
    skills: previewSkills,
  });

  // skills.cpp:327: At most 1 previously-untrained general skill (baseVal === 0) may be learned per level-up
  const getChosenNewGeneralSkillId = (): number | null => {
    for (const sk of generalSkills) {
      if ((ch.skills[sk.id] ?? 0) === 0 && (stagedDelta[sk.id] ?? 0) > 0) {
        return sk.id;
      }
    }
    return null;
  };

  const autoAssignRecommended = () => {
    for (const key of Object.keys(stagedDelta)) {
      delete stagedDelta[Number(key)];
    }
    careerPointsLeft = LEVEL_UP_CAREER_POINTS;
    generalPointsLeft = LEVEL_UP_GENERAL_POINTS;

    // Distribute all 40 career points in +5 steps (max +15 per skill) across eligible Career skills
    let guard = 0;
    while (careerPointsLeft >= SKILL_STEP && guard < 40) {
      guard++;
      const previewSkills = buildPreviewSkills();
      const eligible = careerSkillIds
        .filter((sid) => {
          const added = stagedDelta[sid] ?? 0;
          const cur = previewSkills[sid] ?? 0;
          return (
            added + SKILL_STEP <= LEVEL_UP_MAX_PER_SKILL &&
            cur + SKILL_STEP <= CAREER_SKILL_CAP &&
            checkSkillPrerequisites(bundle.rules, previewSkills, sid, ch.careerId)
          );
        })
        .sort((a, b) => (previewSkills[a] ?? 0) - (previewSkills[b] ?? 0));

      const pick = eligible[0];
      if (pick === undefined) break;
      stagedDelta[pick] = (stagedDelta[pick] ?? 0) + SKILL_STEP;
      careerPointsLeft -= SKILL_STEP;
    }

    // Distribute all 20 general points in +5 steps (max +15 per skill, max 1 new untrained general skill)
    guard = 0;
    while (generalPointsLeft >= SKILL_STEP && guard < 40) {
      guard++;
      const previewSkills = buildPreviewSkills();
      const chosenNewGenId = getChosenNewGeneralSkillId();
      const eligible = generalSkills.filter((sk) => {
        const baseVal = ch.skills[sk.id] ?? 0;
        const added = stagedDelta[sk.id] ?? 0;
        const cur = previewSkills[sk.id] ?? 0;
        const newGenLocked =
          baseVal === 0 && chosenNewGenId !== null && chosenNewGenId !== sk.id;
        return (
          !newGenLocked &&
          added + SKILL_STEP <= LEVEL_UP_MAX_PER_SKILL &&
          cur + SKILL_STEP <= GENERAL_SKILL_CAP &&
          checkSkillPrerequisites(bundle.rules, previewSkills, sk.id, ch.careerId)
        );
      });
      const pick = eligible[0];
      if (!pick) break;
      stagedDelta[pick.id] = (stagedDelta[pick.id] ?? 0) + SKILL_STEP;
      generalPointsLeft -= SKILL_STEP;
    }

    // For even-level Warriors, recommend readied weapon type (ITEM0 1..15) if below 3x cap
    if (canPickWeaponSpec && selectedWeaponSpec === null) {
      const countSpec = (wt: number) => ch.weaponSpecializations.filter((x) => x === wt).length;
      const readiedWpn = ch.inventory.find(
        (i) =>
          i.readied &&
          i.itemType >= 1 &&
          i.itemType <= 15 &&
          bundle.items.itemTypes[i.itemType]?.slot === 0
      );
      if (readiedWpn && countSpec(readiedWpn.itemType) < MAX_WEAPON_SPEC_PER_TYPE) {
        selectedWeaponSpec = readiedWpn.itemType;
      } else {
        const firstEligible = weaponOptions.find(
          (opt) => countSpec(opt.itemType) < MAX_WEAPON_SPEC_PER_TYPE
        );
        if (firstEligible) {
          selectedWeaponSpec = firstEligible.itemType;
        }
      }
    }
  };

  const commitPromotion = () => {
    for (const [sidStr, delta] of Object.entries(stagedDelta)) {
      if (delta <= 0) continue;
      const sid = Number(sidStr);
      const cap = careerSkillSet.has(sid) ? CAREER_SKILL_CAP : GENERAL_SKILL_CAP;
      ch.skills[sid] = Math.min(cap, (ch.skills[sid] ?? 0) + delta);
    }
    if (
      canPickWeaponSpec &&
      selectedWeaponSpec !== null &&
      selectedWeaponSpec >= 1 &&
      selectedWeaponSpec <= 15
    ) {
      const existingCount = ch.weaponSpecializations.filter((w) => w === selectedWeaponSpec).length;
      if (existingCount < MAX_WEAPON_SPEC_PER_TYPE) {
        ch.weaponSpecializations.push(selectedWeaponSpec);
      }
    }
    ch.saves = computeSaves(bundle.rules, race, ch.level);
  };

  dlg.addEventListener('close', () => {
    const val = dlg.returnValue;
    dlg.returnValue = '';
    if (val === 'confirm') {
      commitPromotion();
    }
    dlg.remove();
    finishOnce();
  });

  const renderSkillRow = (
    sk: SkillDef,
    pool: 'career' | 'general',
    previewSkills: Record<number, number>,
    previewChar: Character,
    accentClass: string,
    chosenNewGeneralSkillId: number | null
  ): string => {
    const basePts = ch.skills[sk.id] ?? 0;
    const added = stagedDelta[sk.id] ?? 0;
    const nextPts = basePts + added;
    const prereqOk = checkSkillPrerequisites(bundle.rules, previewSkills, sk.id, ch.careerId);
    const prereqHint = prereqOk
      ? ''
      : formatSkillPrerequisiteHint(bundle.rules, sk.id, ch.careerId);
    const liveTotal = getSkillTotal(bundle.rules, previewChar, sk.id);
    const poolPointsLeft = pool === 'career' ? careerPointsLeft : generalPointsLeft;
    const skillCap = pool === 'career' ? CAREER_SKILL_CAP : GENERAL_SKILL_CAP;
    const isNewGeneral = pool === 'general' && basePts === 0;
    const newGeneralLocked =
      isNewGeneral && chosenNewGeneralSkillId !== null && chosenNewGeneralSkillId !== sk.id;
    const canInc =
      prereqOk &&
      !newGeneralLocked &&
      poolPointsLeft >= SKILL_STEP &&
      added + SKILL_STEP <= LEVEL_UP_MAX_PER_SKILL &&
      nextPts + SKILL_STEP <= skillCap;
    const canDec = added >= SKILL_STEP;
    const incTitle = !prereqOk
      ? prereqHint
      : newGeneralLocked
      ? 'Max 1 new untrained general skill per level-up (decrement the selected NEW skill to 0 to switch)'
      : added + SKILL_STEP > LEVEL_UP_MAX_PER_SKILL
      ? `Max +${LEVEL_UP_MAX_PER_SKILL} per skill per level-up`
      : nextPts + SKILL_STEP > skillCap
      ? `Skill cap (${skillCap}) reached`
      : poolPointsLeft < SKILL_STEP
      ? `No ${pool} skill points remaining`
      : 'Add +5 skill points';

    const skInfo = getSkillInfo(sk.id);
    const fullTip = prereqOk
      ? `${sk.name} (${sk.ability}) — ${skInfo.description}`
      : `${sk.name} (${sk.ability}) — ${prereqHint}. ${skInfo.description}`;

    return `
      <div title="${escapeHtml(fullTip)}" class="flex items-start justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-slate-950 border ${
        added > 0 ? 'border-emerald-400/60' : 'border-slate-800/90'
      } text-xs">
        <div class="min-w-0 flex-1 space-y-0.5">
          <div class="flex flex-wrap items-center gap-1.5">
            <span class="font-bold leading-snug ${
              prereqOk && !newGeneralLocked ? 'text-slate-100' : 'text-slate-500'
            }">${escapeHtml(sk.name)}</span>
            <span class="text-[9px] text-slate-500 uppercase">${sk.ability}</span>
            ${
              isNewGeneral && added > 0
                ? '<span class="text-[9px] px-1 rounded bg-sky-500/20 text-sky-300 border border-sky-400/40">NEW</span>'
                : ''
            }
            ${
              !prereqOk
                ? `<span class="text-[9px] px-1 rounded bg-amber-500/20 text-amber-300 border border-amber-400/50 font-bold" title="${escapeHtml(
                    prereqHint
                  )}">REQ</span>`
                : newGeneralLocked
                ? '<span class="text-[9px] px-1 rounded bg-slate-800 text-slate-400 border border-slate-700" title="Max 1 new untrained general skill per level-up">1 NEW MAX</span>'
                : ''
            }
          </div>
          <div class="text-[10px] text-slate-400 leading-snug">${escapeHtml(skInfo.shortHint)}</div>
          <div class="text-[10px] text-slate-400">
            Pts: ${basePts}${
              added > 0
                ? ` <span class="text-emerald-300 font-bold">+${added}/${LEVEL_UP_MAX_PER_SKILL}</span>`
                : ''
            } • Total: <span class="${accentClass} font-bold">${liveTotal}%</span>
          </div>
        </div>
        <div class="flex items-center gap-1 shrink-0">
          <button data-lvl-dec="${sk.id}" data-lvl-pool="${pool}" type="button" ${
      canDec ? '' : 'disabled'
    } class="px-2 py-1 rounded text-[11px] font-black border cursor-pointer ${
      canDec
        ? 'bg-slate-800 hover:bg-rose-500 hover:text-slate-950 border-slate-600 text-slate-200'
        : 'bg-slate-900 border-slate-800 text-slate-600 cursor-not-allowed'
    }">-5</button>
          <button data-lvl-inc="${sk.id}" data-lvl-pool="${pool}" type="button" ${
      canInc ? '' : 'disabled'
    } title="${escapeHtml(incTitle)}" class="px-2 py-1 rounded text-[11px] font-black border cursor-pointer ${
      canInc
        ? 'bg-slate-800 hover:bg-emerald-400 hover:text-slate-950 border-emerald-400/50 text-emerald-200'
        : 'bg-slate-900 border-slate-800 text-slate-600 cursor-not-allowed'
    }">+5</button>
        </div>
      </div>
    `;
  };

  const render = (isFirstRender = false) => {
    const savedScrolls = new Map<string, number>();
    if (!isFirstRender) {
      dlg.querySelectorAll<HTMLElement>('[data-scroll-key]').forEach((el) => {
        const key = el.dataset.scrollKey;
        if (key) savedScrolls.set(key, el.scrollTop);
      });
    }
    const previewSkills = buildPreviewSkills();
    const previewChar = buildPreviewChar(previewSkills);
    const chosenNewGeneralSkillId = getChosenNewGeneralSkillId();
    const q = generalFilter.trim().toLowerCase();
    const filteredGeneral = generalSkills.filter((s) => {
      if (generalTrainedOnly && (ch.skills[s.id] ?? 0) === 0 && (stagedDelta[s.id] ?? 0) === 0) {
        return false;
      }
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        getSkillInfo(s.id).shortHint.toLowerCase().includes(q)
      );
    });
    const trainedGeneral = filteredGeneral.filter((s) => (ch.skills[s.id] ?? 0) > 0);
    const untrainedGeneral = filteredGeneral.filter((s) => (ch.skills[s.id] ?? 0) === 0);

    const careerDefs: SkillDef[] = careerSkillIds
      .map((sid) => bundle.rules.skills.find((s) => s.id === sid))
      .filter((s): s is SkillDef => s !== undefined);

    const specCountByType = new Map<number, number>();
    for (const wt of ch.weaponSpecializations) {
      specCountByType.set(wt, (specCountByType.get(wt) ?? 0) + 1);
    }

    const totalPointsLeft = careerPointsLeft + generalPointsLeft;

    dlg.innerHTML = `
      <form method="dialog" class="bg-slate-950 border-2 border-emerald-400/90 rounded-2xl p-4 sm:p-5 w-[min(96vw,1080px)] h-[min(92vh,840px)] flex flex-col gap-3.5 text-slate-100 font-mono shadow-2xl shadow-emerald-500/20">
        <!-- Promotion Header -->
        <div class="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3 shrink-0">
          <div class="flex items-center gap-3">
            <div class="w-16 h-16 rounded-xl overflow-hidden border-2 border-amber-400 shrink-0 shadow-lg shadow-amber-500/20">
              ${renderCharacterPortraitSvg(ch)}
            </div>
            <div class="space-y-0.5">
              <div class="text-[10px] tracking-[0.28em] text-emerald-300 uppercase">TRAINING HALL // PROMOTION CONFIRMED</div>
              <h1 id="level-up-title" class="text-xl sm:text-2xl font-black italic text-amber-300">
                ${escapeHtml(ch.name)} → LEVEL ${ch.level} ${escapeHtml(career.name.toUpperCase())}
              </h1>
              <div class="text-xs text-sky-300">
                ${escapeHtml(race.name)} • <span class="text-emerald-300 font-bold">+${hpGain} Max HP</span> (Now ${ch.hpMax} HP)${
      ch.level % 3 === 0 ? ' • <span class="text-amber-200 font-bold">Saving Throws Improved (-1)</span>' : ''
    }
              </div>
            </div>
          </div>

          <div class="flex flex-col items-end gap-1.5">
            <div class="flex flex-wrap items-center justify-end gap-1.5">
              <div class="px-2.5 py-1 rounded-lg border text-[11px] font-black ${
                careerPointsLeft === 0
                  ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                  : 'bg-amber-400/20 border-amber-400 text-amber-200'
              }">
                CAREER: ${careerPointsLeft}/${LEVEL_UP_CAREER_POINTS}
              </div>
              <div class="px-2.5 py-1 rounded-lg border text-[11px] font-black ${
                generalPointsLeft === 0
                  ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                  : 'bg-sky-500/20 border-sky-400 text-sky-200'
              }">
                GENERAL: ${generalPointsLeft}/${LEVEL_UP_GENERAL_POINTS}
              </div>
            </div>
            <div class="flex items-center gap-2">
              <span class="text-[10px] text-slate-400">Max +${LEVEL_UP_MAX_PER_SKILL} per skill</span>
              <button id="lvl-auto-assign" type="button" class="px-3 py-1 rounded bg-sky-500/20 hover:bg-sky-500/35 border border-sky-400/60 text-sky-200 text-[11px] font-bold cursor-pointer">
                AUTO-ASSIGN RECOMMENDED
              </button>
            </div>
          </div>
        </div>

        <!-- Skill Allocation Columns (Full Matched Height) -->
        <div class="flex-1 min-h-0 flex flex-col gap-3">
          <div class="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-2 gap-4">
            <!-- Career Skills -->
            <div class="rounded-xl bg-slate-900/90 border border-amber-400/40 p-3 flex flex-col gap-2 min-h-0">
              <div class="flex items-center justify-between text-[11px] shrink-0">
                <span class="font-bold text-amber-300 uppercase">CAREER SKILLS (${careerDefs.length})</span>
                <span class="text-amber-200 font-bold">${careerPointsLeft} PTS LEFT</span>
              </div>
              <div data-scroll-key="lvl-career" class="flex-1 min-h-0 overflow-y-auto dialogue-scrollbox pr-1 space-y-1.5">
                ${careerDefs
                  .map((sk) =>
                    renderSkillRow(
                      sk,
                      'career',
                      previewSkills,
                      previewChar,
                      'text-amber-300',
                      chosenNewGeneralSkillId
                    )
                  )
                  .join('')}
              </div>
            </div>

            <!-- General Skills -->
            <div class="rounded-xl bg-slate-900/90 border border-sky-400/40 p-3 flex flex-col gap-2 min-h-0">
              <div class="flex flex-wrap items-center justify-between gap-2 text-[11px] shrink-0">
                <span class="font-bold text-sky-300 uppercase">GENERAL SKILLS (${generalPointsLeft} PTS • ${
                  chosenNewGeneralSkillId !== null ? '1/1' : '0/1'
                } NEW)</span>
                <div class="flex items-center gap-1.5">
                  <button id="lvl-general-trained-toggle" type="button" class="px-2 py-0.5 rounded border text-[10px] font-bold cursor-pointer ${
                    generalTrainedOnly
                      ? 'bg-sky-400 text-slate-950 border-sky-300'
                      : 'bg-slate-950 text-slate-300 border-slate-700 hover:border-sky-400'
                  }">${generalTrainedOnly ? 'TRAINED ONLY' : 'ALL SKILLS'}</button>
                  <input id="lvl-general-filter" type="search" value="${escapeHtml(
                    generalFilter
                  )}" placeholder="Filter skills..." aria-label="Filter general skills" class="w-36 sm:w-44 rounded bg-slate-950 border border-slate-700 focus:border-sky-400 px-2 py-0.5 text-[11px] text-slate-100 outline-none" />
                </div>
              </div>
              <div data-scroll-key="lvl-general" class="flex-1 min-h-0 overflow-y-auto dialogue-scrollbox pr-1 space-y-1.5">
                ${
                  filteredGeneral.length === 0
                    ? `<div class="text-xs text-slate-500 py-6 text-center">No matching general skills.</div>`
                    : `${
                        trainedGeneral.length > 0
                          ? `<div class="text-[10px] font-bold tracking-wider text-sky-300/90 uppercase px-1 pt-0.5">ALREADY TRAINED (${trainedGeneral.length})</div>
                             ${trainedGeneral
                               .map((sk) =>
                                 renderSkillRow(
                                   sk,
                                   'general',
                                   previewSkills,
                                   previewChar,
                                   'text-sky-300',
                                   chosenNewGeneralSkillId
                                 )
                               )
                               .join('')}`
                          : ''
                      }
                      ${
                        untrainedGeneral.length > 0
                          ? `<div class="text-[10px] font-bold tracking-wider text-slate-400 uppercase px-1 ${
                              trainedGeneral.length > 0 ? 'pt-2.5 border-t border-slate-800/90 mt-2' : 'pt-0.5'
                            }">LEARN NEW SKILL — MAX 1 PER LEVEL (${untrainedGeneral.length})</div>
                             ${untrainedGeneral
                               .map((sk) =>
                                 renderSkillRow(
                                   sk,
                                   'general',
                                   previewSkills,
                                   previewChar,
                                   'text-sky-300',
                                   chosenNewGeneralSkillId
                                 )
                               )
                               .join('')}`
                          : ''
                      }`
                }
              </div>
            </div>
          </div>

          ${
            canPickWeaponSpec
              ? `
            <!-- Warrior Even-Level Weapon Specialization (max 3x per weapon) -->
            <div class="rounded-xl bg-amber-950/25 border border-amber-400/50 p-3 space-y-2 shrink-0">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div class="text-xs font-black text-amber-300 uppercase">WARRIOR WEAPON SPECIALIZATION (EVEN LEVEL ${ch.level})</div>
                  <div class="text-[11px] text-slate-300">Grant +1 To-Hit &amp; +1 Damage with a chosen weapon class (max ${MAX_WEAPON_SPEC_PER_TYPE}× per weapon).</div>
                </div>
                <div class="text-[10px] text-amber-200">
                  Current: ${
                    ch.weaponSpecializations.length > 0
                      ? Array.from(specCountByType.entries())
                          .map(([wt, cnt]) => `${escapeHtml(getWeaponTypeName(bundle, wt))}${cnt > 1 ? ` ×${cnt}` : ''}`)
                          .join(', ')
                      : 'None'
                  }
                </div>
              </div>
              <select id="lvl-wpn-spec" aria-label="Warrior weapon specialization" class="w-full rounded-lg bg-slate-950 border border-amber-400/60 px-3 py-2 text-xs text-amber-100">
                <option value="" ${selectedWeaponSpec === null ? 'selected' : ''}>— Optional: Skip / Keep Current Specializations —</option>
                ${weaponOptions
                  .map((opt) => {
                    const count = specCountByType.get(opt.itemType) ?? 0;
                    const maxed = count >= MAX_WEAPON_SPEC_PER_TYPE;
                    const suffix = maxed
                      ? ` (MAX ×${count})`
                      : count > 0
                      ? ` (Specialized ×${count}/${MAX_WEAPON_SPEC_PER_TYPE})`
                      : '';
                    return `<option value="${opt.itemType}" ${
                      selectedWeaponSpec === opt.itemType ? 'selected' : ''
                    } ${maxed ? 'disabled' : ''}>${escapeHtml(opt.label)}${suffix}</option>`;
                  })
                  .join('')}
              </select>
            </div>`
              : isWarrior
              ? `<div class="rounded-xl bg-slate-900/75 border border-slate-800 px-3.5 py-2 text-[11px] text-slate-400">
                  Warrior Weapon Specialization unlocks on even levels (next specialization available at Level ${Math.min(
                    8,
                    ch.level + 1
                  )}).
                </div>`
              : ''
          }
        </div>

        <!-- Footer Confirmation Bar -->
        <div class="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 pt-3 shrink-0">
          <div class="text-[11px] ${
            totalPointsLeft === 0 ? 'text-emerald-300' : 'text-amber-300'
          }">
            ${
              totalPointsLeft === 0
                ? 'All 40 Career & 20 General skill points allocated. Ready to finalize promotion!'
                : `${careerPointsLeft} Career + ${generalPointsLeft} General point(s) remaining (max +${LEVEL_UP_MAX_PER_SKILL} per skill).`
            }
          </div>
          <button id="lvl-confirm" type="submit" value="confirm" ${
            isFirstRender ? 'autofocus' : ''
          } class="px-5 py-2.5 rounded-lg font-black text-xs tracking-wider uppercase transition cursor-pointer shadow-lg ${
            totalPointsLeft === 0
              ? 'bg-emerald-400 hover:bg-emerald-300 text-slate-950 shadow-emerald-500/25'
              : 'bg-amber-400 hover:bg-amber-300 text-slate-950 shadow-amber-500/25'
          }">CONFIRM PROMOTION [ENTER]</button>
        </div>
      </form>
    `;

    if (savedScrolls.size > 0) {
      dlg.querySelectorAll<HTMLElement>('[data-scroll-key]').forEach((el) => {
        const key = el.dataset.scrollKey;
        const prevTop = key ? savedScrolls.get(key) : undefined;
        if (prevTop !== undefined) el.scrollTop = prevTop;
      });
    }

    dlg.querySelector('#lvl-auto-assign')?.addEventListener('click', () => {
      autoAssignRecommended();
      render();
      dlg.querySelector<HTMLButtonElement>('#lvl-confirm')?.focus();
    });

    dlg.querySelectorAll<HTMLButtonElement>('[data-lvl-inc]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sid = Number(btn.dataset.lvlInc);
        const pool = btn.dataset.lvlPool === 'career' ? 'career' : 'general';
        const baseVal = ch.skills[sid] ?? 0;
        const added = stagedDelta[sid] ?? 0;
        const cur = baseVal + added;
        const cap = pool === 'career' ? CAREER_SKILL_CAP : GENERAL_SKILL_CAP;
        const poolLeft = pool === 'career' ? careerPointsLeft : generalPointsLeft;
        const currentPreviewSkills = buildPreviewSkills();
        if (!checkSkillPrerequisites(bundle.rules, currentPreviewSkills, sid, ch.careerId)) {
          return;
        }
        if (pool === 'general' && baseVal === 0) {
          const chosenNewGenId = getChosenNewGeneralSkillId();
          if (chosenNewGenId !== null && chosenNewGenId !== sid) {
            return;
          }
        }
        if (
          poolLeft < SKILL_STEP ||
          added + SKILL_STEP > LEVEL_UP_MAX_PER_SKILL ||
          cur + SKILL_STEP > cap
        ) {
          return;
        }
        stagedDelta[sid] = added + SKILL_STEP;
        if (pool === 'career') {
          careerPointsLeft -= SKILL_STEP;
        } else {
          generalPointsLeft -= SKILL_STEP;
        }
        render();
      });
    });

    dlg.querySelectorAll<HTMLButtonElement>('[data-lvl-dec]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sid = Number(btn.dataset.lvlDec);
        const pool = btn.dataset.lvlPool === 'career' ? 'career' : 'general';
        const added = stagedDelta[sid] ?? 0;
        if (added < SKILL_STEP) return;
        stagedDelta[sid] = added - SKILL_STEP;
        if (stagedDelta[sid] === 0) delete stagedDelta[sid];
        if (pool === 'career') {
          careerPointsLeft += SKILL_STEP;
        } else {
          generalPointsLeft += SKILL_STEP;
        }
        render();
      });
    });

    dlg.querySelector('#lvl-general-trained-toggle')?.addEventListener('click', () => {
      generalTrainedOnly = !generalTrainedOnly;
      render();
    });

    const filterInput = dlg.querySelector<HTMLInputElement>('#lvl-general-filter');
    filterInput?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') e.preventDefault();
    });
    filterInput?.addEventListener('input', () => {
      const caret = filterInput.selectionStart ?? filterInput.value.length;
      generalFilter = filterInput.value;
      render();
      const restored = dlg.querySelector<HTMLInputElement>('#lvl-general-filter');
      if (restored) {
        restored.focus();
        restored.setSelectionRange(caret, caret);
      }
    });

    dlg.querySelector<HTMLSelectElement>('#lvl-wpn-spec')?.addEventListener('change', (e) => {
      const raw = (e.target as HTMLSelectElement).value;
      selectedWeaponSpec = raw === '' ? null : Number(raw);
    });
  };

  document.body.appendChild(dlg);
  render(true);
  dlg.showModal();
}
