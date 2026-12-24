import type { Character, ItemsData, RulesData } from '../engine/types';
import {
  checkSkillPrerequisites,
  createDefaultNeoSquad,
  createNewCharacter,
  getDefaultIconId,
  rollAbilityScores,
  sanitizeCharacterName,
} from '../engine/rulesEngine';
import { getIconUrl, renderCharacterPortraitSvg } from './portraitCanvas';

const ABILITY_LABELS = ['STR', 'DEX', 'CON', 'INT', 'WIS', 'CHA', 'TCH'];

function escapeHtmlAttr(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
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

export class PartyCreatorUI {
  private party: Character[] = [];
  private iconCatalog: IconCatalogEntry[] = [];
  private draftName = 'Starling';
  private draftGender: 'male' | 'female' = 'female';
  private draftRaceId = 1;
  private draftCareerId = 1;
  private draftIconId = 33; // Default Female Rocket Jock from OG chargen.cpp
  private draftWeaponSpec = 7; // Default Bolt Gun for Warriors
  private draftAbilities: [number, number, number, number, number, number, number] = [14, 16, 14, 14, 13, 15, 13];
  private draftSkills: Record<number, number> = {};
  private careerPointsLeft = 80;
  private generalPointsLeft = 40;
  private generalSlotsUsed = 0; // T3-18 FIX: strictly tracks General skills only!
  private generalSkillFilter = '';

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
    try {
      const raw = localStorage.getItem('brctd_remake_custom_party_v2');
      if (raw) {
        const parsed = JSON.parse(raw) as Character[];
        if (Array.isArray(parsed)) {
          this.party = parsed.slice(0, 6);
          return;
        }
      }
    } catch {
      // T2-06: safely ignore damaged saved roster
    }
    this.party = [];
  }

  private saveRoster(): void {
    try {
      localStorage.setItem('brctd_remake_custom_party_v2', JSON.stringify(this.party));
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
    this.draftIconId = getDefaultIconId(race.id, this.draftGender, career.id);
    this.draftSkills = {};
    this.careerPointsLeft = 80;
    this.generalPointsLeft = 40;
    this.generalSlotsUsed = 0;
    this.generalSkillFilter = '';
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
    });
  }

  public render(): void {
    const playableRaces = this.rules.races.filter((r) => r.playable);
    const activeRace = playableRaces.find((r) => r.id === this.draftRaceId) ?? playableRaces[0];
    const allowedCareers = this.rules.careers.filter(
      (c) => c.playable && activeRace.allowedCareers.includes(c.id)
    );
    const activeCareer = allowedCareers.find((c) => c.id === this.draftCareerId) ?? allowedCareers[0];
    const preview = this.buildDraftPreview();

    const careerSkillIds = activeCareer.careerSkills;
    const bonusSkillSet = new Set<number>(activeCareer.bonusSkills ?? []);
    const allGeneralSkills = this.rules.skills
      .filter((s) => s.offered && !careerSkillIds.includes(s.id) && (s.id < 16 || s.id > 23 || activeCareer.id === 2))
      .sort((a, b) => a.name.localeCompare(b.name));
    const filterTerm = this.generalSkillFilter.trim().toLowerCase();
    const generalSkills = filterTerm
      ? allGeneralSkills.filter(
          (s) => s.name.toLowerCase().includes(filterTerm) || s.ability.toLowerCase().includes(filterTerm)
        )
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
            <button id="btn-quick-squad" type="button" class="px-3.5 py-2 rounded bg-slate-800 hover:bg-slate-700 border border-sky-400/50 text-xs font-mono text-sky-200 cursor-pointer">
              QUICK-FILL NEO SQUAD (6)
            </button>
            <button id="btn-launch-game" type="button" ${this.party.length === 0 ? 'disabled' : ''} class="px-5 py-2 rounded bg-amber-400 hover:bg-amber-300 disabled:opacity-40 text-slate-950 font-mono font-black text-xs tracking-wider uppercase shadow-lg shadow-amber-500/25 cursor-pointer">
              DEPLOY SQUAD (${this.party.length}/6) →
            </button>
          </div>
        </header>

        <div class="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <!-- Left: Active 6-Person Party Roster -->
          <section class="lg:col-span-4 bg-slate-900/90 border border-amber-400/30 rounded-xl p-4 space-y-3">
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
                return `
                  <div class="flex items-center gap-2.5 rounded-lg bg-slate-950/80 border border-sky-400/30 p-2">
                    <div class="w-12 h-12 rounded overflow-hidden shrink-0 border border-amber-400/60">${renderCharacterPortraitSvg(ch)}</div>
                    <img src="${getIconUrl(ch.iconId ?? ch.portraitId, 'ready')}" alt="" class="w-9 h-9 shrink-0 bg-slate-900/80 rounded border border-slate-700 p-0.5" style="image-rendering:pixelated"/>
                    <div class="min-w-0 flex-1">
                      <div class="font-bold text-sm text-amber-200 truncate">${ch.name}</div>
                      <div class="text-[11px] font-mono text-sky-300">${rName} ${cName} • L${ch.level}</div>
                      <div class="text-[10px] font-mono text-emerald-400">HP ${ch.hpMax} • ${ch.credits} CR</div>
                    </div>
                    <button data-remove-idx="${i}" type="button" class="px-2 py-1 rounded bg-rose-950/80 hover:bg-rose-800 text-rose-200 text-[10px] font-mono cursor-pointer">DROP</button>
                  </div>
                `;
              }).join('')}
            </div>
          </section>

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
                <label class="block">
                  <span class="text-[11px] font-mono text-sky-300 uppercase">Callsign / Name</span>
                  <input id="inp-name" type="text" maxlength="15" value="${this.draftName}" class="mt-1 w-full rounded bg-slate-950 border border-slate-700 focus:border-amber-400 px-2.5 py-1.5 text-sm text-white outline-none"/>
                </label>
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
                    ? `<label class="block sm:col-span-2">
                        <span class="text-[11px] font-mono text-amber-300 uppercase">Warrior Weapon Specialization (+1 Hit / +1 Dmg)</span>
                        <select id="sel-wpn-spec" class="mt-1 w-full rounded bg-slate-950 border border-amber-400/50 px-2.5 py-1.5 text-xs font-mono text-amber-200">
                          ${weaponChoices
                            .map(
                              (w) =>
                                `<option value="${w.itemType}" ${w.itemType === this.draftWeaponSpec ? 'selected' : ''}>${w.name}</option>`
                            )
                            .join('')}
                        </select>
                      </label>`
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
                        title="#${idx}: ${label}"
                        class="group relative aspect-square rounded p-1 flex items-center justify-center border transition cursor-pointer ${
                          selected
                            ? 'bg-amber-400/25 border-amber-300 ring-2 ring-amber-400 shadow-md shadow-amber-500/25'
                            : 'bg-slate-900/90 border-slate-700/80 hover:border-sky-400 hover:bg-slate-800'
                        }"
                      >
                        <img
                          src="${getIconUrl(idx, 'ready')}"
                          alt="${label}"
                          class="w-9 h-9 object-contain"
                          style="image-rendering:pixelated"
                        />
                      </button>
                    `;
                  }).join('')}
                </div>
              </div>
            </div>

            <!-- Ability Scores (Best of six 3d6) -->
            <div class="bg-slate-950/75 border border-slate-800 rounded-lg p-3">
              <div class="flex items-center justify-between mb-2">
                <span class="text-xs font-mono font-bold text-amber-300 uppercase">Attributes (Best of Six 3d6 + Race Adj)</span>
                <button id="btn-reroll" type="button" class="px-2.5 py-1 rounded bg-sky-900/70 hover:bg-sky-800 border border-sky-400/50 text-[11px] font-mono text-sky-200 cursor-pointer">
                  REROLL STATS
                </button>
              </div>
              <div class="grid grid-cols-7 gap-2 text-center">
                ${ABILITY_LABELS.map(
                  (lbl, i) => `
                    <div class="rounded bg-slate-900 border border-slate-700/80 py-1.5">
                      <div class="text-[10px] font-mono text-slate-400">${lbl}</div>
                      <div class="text-lg font-black text-white">${this.draftAbilities[i]}</div>
                    </div>
                  `
                ).join('')}
              </div>
            </div>

            <!-- Skills Allocation (T3-18 & T3-19 verified) -->
            <div class="grid grid-cols-1 md:grid-cols-12 gap-3">
              <div class="md:col-span-5 bg-slate-950/75 border border-slate-800 rounded-lg p-3 space-y-1.5">
                <div class="flex justify-between text-xs font-mono">
                  <span class="text-amber-300 font-bold">CAREER SKILLS</span>
                  <span class="text-sky-300">${this.careerPointsLeft} PTS LEFT</span>
                </div>
                ${careerSkillIds
                  .map((sid) => {
                    const def = this.rules.skills.find((s) => s.id === sid);
                    const val = this.draftSkills[sid] ?? 0;
                    const freeBonus = bonusSkillSet.has(sid) ? 10 : 0;
                    const prereqOk = checkSkillPrerequisites(this.rules, this.draftSkills, sid, activeCareer.id);
                    const prereqHint = prereqOk ? '' : formatSkillPrerequisiteHint(this.rules, sid, activeCareer.id);
                    const canInc = prereqOk && val < 30 && this.careerPointsLeft >= 5;
                    const canDec = val >= 5;
                    const labelTitle = prereqOk
                      ? def?.name ?? String(sid)
                      : `${def?.name ?? sid} — ${prereqHint}`;
                    const incTitle = prereqOk
                      ? val >= 30
                        ? 'Max starting allocation (30)'
                        : this.careerPointsLeft < 5
                        ? 'No career skill points remaining'
                        : 'Add +5 skill points'
                      : prereqHint;
                    return `
                      <div class="flex items-center justify-between gap-1 text-xs py-0.5 border-b border-slate-800/70">
                        <div class="flex items-center gap-1 min-w-0">
                          <span class="truncate ${prereqOk ? 'text-slate-200' : 'text-slate-500'}" title="${escapeHtmlAttr(labelTitle)}">
                            ${def?.name ?? sid}${freeBonus > 0 ? ' <span class="text-[9px] font-mono text-emerald-400">+10</span>' : ''}
                          </span>
                          ${
                            !prereqOk
                              ? `<span class="px-1 py-0.2 rounded bg-amber-500/20 border border-amber-400/50 text-amber-300 text-[9px] font-mono font-bold shrink-0" title="${escapeHtmlAttr(prereqHint)}">REQ</span>`
                              : ''
                          }
                        </div>
                        <div class="flex items-center gap-1.5 font-mono shrink-0">
                          <button data-sk-dec="${sid}" data-sk-pool="career" type="button" ${
                            canDec ? '' : 'disabled'
                          } class="w-5 h-5 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-35 disabled:hover:bg-slate-800 disabled:cursor-not-allowed cursor-pointer">-</button>
                          <span class="w-6 text-center text-amber-200">${val}</span>
                          <button data-sk-inc="${sid}" data-sk-pool="career" type="button" ${
                            canInc ? '' : 'disabled'
                          } title="${escapeHtmlAttr(incTitle)}" class="w-5 h-5 rounded bg-slate-800 hover:bg-sky-700 disabled:opacity-35 disabled:hover:bg-slate-800 disabled:cursor-not-allowed cursor-pointer">+</button>
                        </div>
                      </div>
                    `;
                  })
                  .join('')}
              </div>

              <div class="md:col-span-7 bg-slate-950/75 border border-slate-800 rounded-lg p-3 space-y-2">
                <div class="flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
                  <span class="text-sky-300 font-bold">GENERAL SKILLS (${this.generalSlotsUsed}/7 • ${generalSkills.length}/${allGeneralSkills.length})</span>
                  <span class="text-amber-300">${this.generalPointsLeft} PTS LEFT</span>
                </div>
                <input
                  id="inp-general-skill-filter"
                  type="search"
                  value="${this.generalSkillFilter.replace(/"/g, '&quot;')}"
                  placeholder="Filter all ${allGeneralSkills.length} general skills (name or ability)..."
                  aria-label="Filter general skills"
                  class="w-full rounded bg-slate-900 border border-slate-700 focus:border-sky-400 px-2.5 py-1 text-[11px] font-mono text-slate-100 outline-none"
                />
                <div class="max-h-60 overflow-y-auto pr-1 grid grid-cols-1 sm:grid-cols-2 gap-x-2 gap-y-1">
                  ${
                    generalSkills.length === 0
                      ? `<div class="sm:col-span-2 text-center text-[11px] font-mono text-slate-500 py-4">No matching general skills.</div>`
                      : generalSkills
                          .map((def) => {
                            const val = this.draftSkills[def.id] ?? 0;
                            const freeBonus = bonusSkillSet.has(def.id) ? 10 : 0;
                            const prereqOk = checkSkillPrerequisites(this.rules, this.draftSkills, def.id, activeCareer.id);
                            const prereqHint = prereqOk ? '' : formatSkillPrerequisiteHint(this.rules, def.id, activeCareer.id);
                            const slotBlocked = val === 0 && this.generalSlotsUsed >= 7;
                            const canInc = prereqOk && !slotBlocked && val < 30 && this.generalPointsLeft >= 5;
                            const canDec = val >= 5;
                            const labelTitle = prereqOk
                              ? `${def.name} (${def.ability})`
                              : `${def.name} (${def.ability}) — ${prereqHint}`;
                            const incTitle = prereqOk
                              ? slotBlocked
                                ? 'All 7 general skill slots used'
                                : val >= 30
                                ? 'Max starting allocation (30)'
                                : this.generalPointsLeft < 5
                                ? 'No general skill points remaining'
                                : 'Add +5 skill points'
                              : prereqHint;
                            return `
                              <div class="flex items-center justify-between gap-1 text-[11px] py-0.5 px-1.5 rounded border ${
                                val > 0 ? 'bg-sky-950/40 border-sky-400/40' : 'border-slate-800/70'
                              }">
                                <div class="flex items-center gap-1 min-w-0">
                                  <span class="truncate ${prereqOk ? 'text-slate-200' : 'text-slate-500'}" title="${escapeHtmlAttr(labelTitle)}">
                                    ${def.name} <span class="text-[9px] text-slate-500">${def.ability}</span>${
                                      freeBonus > 0 ? ' <span class="text-[9px] font-mono text-emerald-400">+10</span>' : ''
                                    }
                                  </span>
                                  ${
                                    !prereqOk
                                      ? `<span class="px-1 py-0.2 rounded bg-amber-500/20 border border-amber-400/50 text-amber-300 text-[9px] font-mono font-bold shrink-0" title="${escapeHtmlAttr(prereqHint)}">REQ</span>`
                                      : ''
                                  }
                                </div>
                                <div class="flex items-center gap-1 font-mono shrink-0">
                                  <button data-sk-dec="${def.id}" data-sk-pool="general" type="button" ${
                                    canDec ? '' : 'disabled'
                                  } class="w-5 h-5 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-35 disabled:hover:bg-slate-800 disabled:cursor-not-allowed cursor-pointer">-</button>
                                  <span class="w-5 text-center ${val > 0 ? 'text-amber-300 font-bold' : 'text-sky-200'}">${val}</span>
                                  <button data-sk-inc="${def.id}" data-sk-pool="general" type="button" ${
                                    canInc ? '' : 'disabled'
                                  } title="${escapeHtmlAttr(incTitle)}" class="w-5 h-5 rounded bg-slate-800 hover:bg-sky-700 disabled:opacity-35 disabled:hover:bg-slate-800 disabled:cursor-not-allowed cursor-pointer">+</button>
                                </div>
                              </div>
                            `;
                          })
                          .join('')
                  }
                </div>
              </div>
            </div>

            <div class="flex justify-end">
              <button id="btn-add-member" type="button" ${this.party.length >= 6 ? 'disabled' : ''} class="px-5 py-2 rounded bg-sky-500 hover:bg-sky-400 disabled:opacity-40 text-slate-950 font-mono font-black text-xs uppercase tracking-wider cursor-pointer">
                + ENLIST OPERATIVE TO SQUAD (${this.party.length}/6)
              </button>
            </div>
          </section>
        </div>
      </div>
    `;

    this.bindEvents();
  }

  private bindEvents(): void {
    this.container.querySelector('#inp-name')?.addEventListener('input', (e) => {
      this.draftName = sanitizeCharacterName((e.target as HTMLInputElement).value);
    });
    this.container.querySelector('#sel-gender')?.addEventListener('change', (e) => {
      this.draftGender = (e.target as HTMLSelectElement).value as 'male' | 'female';
      this.draftIconId = getDefaultIconId(this.draftRaceId, this.draftGender, this.draftCareerId);
      this.render();
    });
    this.container.querySelector('#sel-race')?.addEventListener('change', (e) => {
      this.draftRaceId = Number((e.target as HTMLSelectElement).value);
      this.resetDraft();
      this.render();
    });
    this.container.querySelector('#sel-career')?.addEventListener('change', (e) => {
      this.draftCareerId = Number((e.target as HTMLSelectElement).value);
      this.resetDraft();
      this.render();
    });
    this.container.querySelector('#sel-wpn-spec')?.addEventListener('change', (e) => {
      this.draftWeaponSpec = Number((e.target as HTMLSelectElement).value);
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
      this.render();
    });

    // Skill point buttons (T3-18 FIX: generalSlotsUsed ONLY modified on general pool!)
    this.container.querySelectorAll<HTMLButtonElement>('[data-sk-inc]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sid = Number(btn.dataset.skInc);
        const pool = btn.dataset.skPool;
        const cur = this.draftSkills[sid] ?? 0;
        if (cur >= 30) return;
        if (!checkSkillPrerequisites(this.rules, this.draftSkills, sid, this.draftCareerId)) return;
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
      btn.addEventListener('click', () => {
        const sid = Number(btn.dataset.skDec);
        const pool = btn.dataset.skPool;
        const cur = this.draftSkills[sid] ?? 0;
        if (cur < 5) return;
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
        this.render();
      });
    });

    this.container.querySelector('#btn-add-member')?.addEventListener('click', () => {
      if (this.party.length >= 6) return;
      const char = this.buildDraftPreview();
      this.party.push(char);
      this.saveRoster();
      this.draftName = `Operative-${this.party.length + 1}`;
      this.resetDraft();
      this.render();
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
