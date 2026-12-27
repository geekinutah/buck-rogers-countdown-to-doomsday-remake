import type { CareerDef, Character, GameDataBundle, PortraitStyle, RaceDef } from '../engine/types';
import {
  PORTRAIT_PRESETS,
  abilityLookup,
  clamp,
  computeSaves,
  createNewCharacter,
  getDefaultIconId,
  rollAbilityScores,
  sanitizeCharacterName,
} from '../engine/rulesEngine';
import {
  type SavedCampaignPayload,
  levelUpCharacter,
  loadCampaignSlot,
  saveCampaignSlot,
  xpNeededForNextLevel,
} from '../engine/campaignState';
import { getIconUrl, renderCharacterPortraitSvg } from './portraitCanvas';

const SETTINGS_STORAGE_KEY = 'brctd_remake_settings_v1';
const MAX_PLAYER_OPERATIVES = 6;
const ABILITY_LABELS = ['STR', 'DEX', 'CON', 'INT', 'WIS', 'CHA', 'TCH'] as const;
const RECRUIT_CALLSIGNS = [
  'Valkyrie',
  'Orion',
  'Nova',
  'Riker',
  'Lyra',
  'Dax',
  'Sora',
  'Kestrel',
  'Vega',
  'Atlas',
];

interface IconCatalogEntry {
  id: number;
  label: string;
  defaultRace: number;
  gender: string;
  archetype: string;
}

let cachedIconCatalog: IconCatalogEntry[] | null = null;

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function clampUnit(value: unknown, fallback: number): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(0, Math.min(1, Math.round(num * 100) / 100));
}

function attachLightDismissFallback(dlg: HTMLDialogElement): void {
  if ('closedBy' in HTMLDialogElement.prototype) return;
  const isOutside = (e: PointerEvent): boolean => {
    const r = dlg.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };
  let pressedOutside = false;
  dlg.addEventListener('pointerdown', (e) => {
    pressedOutside = isOutside(e);
  });
  dlg.addEventListener('pointerup', (e) => {
    if (pressedOutside && isOutside(e)) dlg.close();
  });
}

// ============================================================================
// 1. PERSISTENT GAME SETTINGS
// ============================================================================

export type DifficultyLevel = 0 | 1 | 2 | 3 | 4;

export const DIFFICULTY_LABELS = ['NOVICE', 'CADET', 'TROOPER', 'VETERAN', 'ACE'] as const;

const DIFFICULTY_TIERS: ReadonlyArray<{
  level: DifficultyLevel;
  label: (typeof DIFFICULTY_LABELS)[number];
  shortTag: string;
  description: string;
}> = [
  {
    level: 0,
    label: 'NOVICE',
    shortTag: '50% HP / +2',
    description: 'Novice: 50% Enemy HP, +2 Hit',
  },
  {
    level: 1,
    label: 'CADET',
    shortTag: '75% HP / +1',
    description: 'Cadet: 75% Enemy HP, +1 Hit',
  },
  {
    level: 2,
    label: 'TROOPER',
    shortTag: '100% HP / ±0',
    description: 'Trooper: 100% Enemy HP, +0 Hit (Standard)',
  },
  {
    level: 3,
    label: 'VETERAN',
    shortTag: '125% HP / -1',
    description: 'Veteran: 125% Enemy HP, -1 Hit',
  },
  {
    level: 4,
    label: 'ACE',
    shortTag: '150% HP / -2',
    description: 'Ace: 150% Enemy HP, -2 Hit',
  },
];

export interface GameSettings {
  musicVolume: number;
  voiceVolume: number;
  sfxEnabled: boolean;
  combatSpeed: 'normal' | 'fast' | 'instant';
  audioMode: 'remaster' | 'opl2';
  difficulty: DifficultyLevel;
  textSpeed: 'typewriter' | 'instant';
  devDebug: boolean;
}

const DEFAULT_GAME_SETTINGS: GameSettings = {
  musicVolume: 0.75,
  voiceVolume: 1.0,
  sfxEnabled: true,
  combatSpeed: 'normal',
  audioMode: 'remaster',
  difficulty: 2,
  textSpeed: 'typewriter',
  devDebug: false,
};

function normalizeDifficultyLevel(value: unknown, fallback: DifficultyLevel): DifficultyLevel {
  const num = typeof value === 'number' ? Math.trunc(value) : Number.NaN;
  if (num === 0 || num === 1 || num === 2 || num === 3 || num === 4) {
    return num;
  }
  return fallback;
}

function normalizeGameSettings(raw: Partial<GameSettings> | null | undefined): GameSettings {
  const combatSpeed: GameSettings['combatSpeed'] =
    raw?.combatSpeed === 'fast' || raw?.combatSpeed === 'instant' || raw?.combatSpeed === 'normal'
      ? raw.combatSpeed
      : DEFAULT_GAME_SETTINGS.combatSpeed;

  const audioMode: GameSettings['audioMode'] =
    raw?.audioMode === 'opl2' || raw?.audioMode === 'remaster'
      ? raw.audioMode
      : DEFAULT_GAME_SETTINGS.audioMode;

  const difficulty = normalizeDifficultyLevel(raw?.difficulty, DEFAULT_GAME_SETTINGS.difficulty);

  const textSpeed: GameSettings['textSpeed'] =
    raw?.textSpeed === 'instant' || raw?.textSpeed === 'typewriter'
      ? raw.textSpeed
      : DEFAULT_GAME_SETTINGS.textSpeed;

  return {
    musicVolume: clampUnit(raw?.musicVolume, DEFAULT_GAME_SETTINGS.musicVolume),
    voiceVolume: clampUnit(raw?.voiceVolume, DEFAULT_GAME_SETTINGS.voiceVolume),
    sfxEnabled: typeof raw?.sfxEnabled === 'boolean' ? raw.sfxEnabled : DEFAULT_GAME_SETTINGS.sfxEnabled,
    combatSpeed,
    audioMode,
    difficulty,
    textSpeed,
    devDebug: typeof raw?.devDebug === 'boolean' ? raw.devDebug : DEFAULT_GAME_SETTINGS.devDebug,
  };
}

export function loadGameSettings(): GameSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_GAME_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<GameSettings>;
    if (!parsed || typeof parsed !== 'object') return { ...DEFAULT_GAME_SETTINGS };
    return normalizeGameSettings(parsed);
  } catch {
    return { ...DEFAULT_GAME_SETTINGS };
  }
}

export function saveGameSettings(s: GameSettings): void {
  try {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(normalizeGameSettings(s)));
  } catch {
    // Ignore storage quota or restricted storage errors gracefully
  }
}

export function getCombatStepDelayMs(speed: GameSettings['combatSpeed'], isQuick: boolean): number {
  switch (speed) {
    case 'instant':
      return isQuick ? 45 : 80;
    case 'fast':
      return isQuick ? 130 : 220;
    case 'normal':
    default:
      return isQuick ? 240 : 400;
  }
}

export function openSettingsDialog(
  current: GameSettings,
  cb: { onApply: (next: GameSettings) => void }
): void {
  document.querySelector('#settings-dialog')?.remove();

  const dlg = document.createElement('dialog');
  dlg.id = 'settings-dialog';
  dlg.className = 'ova-dialog';
  dlg.setAttribute('aria-labelledby', 'settings-dialog-title');
  dlg.setAttribute('closedby', 'any');

  const draft: GameSettings = normalizeGameSettings(current);

  const commitDraft = () => {
    const snapshot = normalizeGameSettings(draft);
    saveGameSettings(snapshot);
    cb.onApply(snapshot);
  };

  dlg.addEventListener('close', () => {
    dlg.returnValue = '';
    dlg.remove();
  });

  attachLightDismissFallback(dlg);

  const musicPct = Math.round(draft.musicVolume * 100);
  const voicePct = Math.round(draft.voiceVolume * 100);

  dlg.innerHTML = `
    <div class="bg-slate-950 border-2 border-amber-400/90 rounded-2xl p-5 w-[min(95vw,640px)] max-h-[88vh] flex flex-col gap-4 text-slate-100 font-mono shadow-2xl shadow-amber-500/20 overflow-y-auto">
      <!-- Header -->
      <div class="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
        <div>
          <div class="text-[10px] tracking-[0.28em] text-sky-300 uppercase">NEO FLIGHT DECK // SYSTEM CONFIGURATION</div>
          <h1 id="settings-dialog-title" class="text-xl sm:text-2xl font-black italic text-amber-300 tracking-wide">
            SYSTEM SETTINGS
          </h1>
          <div class="text-[11px] text-slate-400 mt-0.5">
            Changes apply immediately and persist locally across sessions.
          </div>
        </div>
        <button id="settings-close-top" type="button" class="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-bold text-slate-300 cursor-pointer">
          ✕ ESC
        </button>
      </div>

      <!-- Audio Mixer Section -->
      <section class="rounded-xl bg-slate-900/90 border border-sky-400/35 p-4 space-y-4">
        <div class="flex items-center justify-between gap-2">
          <span class="text-xs font-bold tracking-wider text-sky-300 uppercase">AUDIO SYNTHESIS &amp; MIXER</span>
          <span class="text-[10px] text-slate-400">HOTKEY: [F9] AUDIO ENGINE</span>
        </div>

        <!-- Music Volume -->
        <div class="space-y-1.5">
          <div class="flex items-center justify-between text-xs">
            <label for="set-music-vol" class="font-bold text-amber-200">MUSIC VOLUME</label>
            <span id="set-music-vol-label" class="px-2 py-0.5 rounded bg-slate-950 border border-amber-400/40 text-amber-300 font-bold tabular-nums">${musicPct}%</span>
          </div>
          <input
            id="set-music-vol"
            type="range"
            min="0"
            max="100"
            step="1"
            value="${musicPct}"
            class="w-full h-2 rounded-lg bg-slate-800 accent-amber-400 cursor-pointer"
          />
        </div>

        <!-- Voice Volume -->
        <div class="space-y-1.5">
          <div class="flex items-center justify-between text-xs">
            <label for="set-voice-vol" class="font-bold text-sky-200">VOICE / DIALOGUE VOLUME</label>
            <span id="set-voice-vol-label" class="px-2 py-0.5 rounded bg-slate-950 border border-sky-400/40 text-sky-300 font-bold tabular-nums">${voicePct}%</span>
          </div>
          <input
            id="set-voice-vol"
            type="range"
            min="0"
            max="100"
            step="1"
            value="${voicePct}"
            class="w-full h-2 rounded-lg bg-slate-800 accent-sky-400 cursor-pointer"
          />
        </div>

        <!-- Audio Engine Toggle -->
        <fieldset class="space-y-1.5">
          <legend class="text-xs font-bold text-slate-200 uppercase">AUDIO ENGINE [F9]</legend>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <label class="cursor-pointer">
              <input type="radio" name="settings-audio-mode" value="remaster" ${draft.audioMode === 'remaster' ? 'checked' : ''} class="sr-only peer" />
              <span class="flex flex-col items-center justify-center rounded-lg px-3 py-2.5 border text-center transition bg-slate-950 border-slate-700 text-slate-300 hover:border-amber-400/60 peer-checked:bg-amber-400/20 peer-checked:border-amber-300 peer-checked:text-amber-200 peer-focus-visible:ring-2 peer-focus-visible:ring-amber-400">
                <span class="text-xs font-black tracking-wide">25TH-C SYNTH REMASTER</span>
                <span class="text-[10px] text-slate-400 mt-0.5">Sub-bass, chorus &amp; space reverb</span>
              </span>
            </label>
            <label class="cursor-pointer">
              <input type="radio" name="settings-audio-mode" value="opl2" ${draft.audioMode === 'opl2' ? 'checked' : ''} class="sr-only peer" />
              <span class="flex flex-col items-center justify-center rounded-lg px-3 py-2.5 border text-center transition bg-slate-950 border-slate-700 text-slate-300 hover:border-sky-400/60 peer-checked:bg-sky-500/20 peer-checked:border-sky-300 peer-checked:text-sky-200 peer-focus-visible:ring-2 peer-focus-visible:ring-sky-400">
                <span class="text-xs font-black tracking-wide">1990 ADLIB OPL2</span>
                <span class="text-[10px] text-slate-400 mt-0.5">Authentic vintage FM synthesis</span>
              </span>
            </label>
          </div>
        </fieldset>

        <!-- Tactical SFX Toggle -->
        <div class="flex items-center justify-between gap-3 pt-2 border-t border-slate-800">
          <div>
            <div class="text-xs font-bold text-slate-200">TACTICAL SOUND EFFECTS</div>
            <div class="text-[10px] text-slate-400">Laser sweeps, UI chimes &amp; combat impact cues</div>
          </div>
          <button
            id="set-sfx-toggle"
            type="button"
            aria-pressed="${draft.sfxEnabled ? 'true' : 'false'}"
            class="px-3.5 py-1.5 rounded-lg border text-xs font-black tracking-wider uppercase cursor-pointer transition ${
              draft.sfxEnabled
                ? 'bg-emerald-500/25 border-emerald-400 text-emerald-200'
                : 'bg-slate-950 border-slate-700 text-slate-400'
            }"
          >${draft.sfxEnabled ? 'SFX: ON' : 'SFX: MUTED'}</button>
        </div>
      </section>

      <!-- Tactical Difficulty & Pacing Section -->
      <section class="rounded-xl bg-slate-900/90 border border-amber-400/35 p-4 space-y-4">
        <!-- 5-Level OG Difficulty Selector -->
        <fieldset class="space-y-2">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <legend class="text-xs font-bold tracking-wider text-amber-300 uppercase">DIFFICULTY LEVEL (OG CHANGE)</legend>
            <span id="set-difficulty-desc" class="text-[11px] font-bold text-sky-300">${escapeHtml(
              DIFFICULTY_TIERS[draft.difficulty].description
            )}</span>
          </div>
          <div class="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
            ${DIFFICULTY_TIERS.map(
              (tier) => `
              <label class="cursor-pointer" title="${escapeHtml(tier.description)}">
                <input type="radio" name="settings-difficulty" value="${tier.level}" ${draft.difficulty === tier.level ? 'checked' : ''} class="sr-only peer" />
                <span class="flex flex-col items-center justify-center rounded-lg px-2 py-2 border text-center transition bg-slate-950 border-slate-700 text-slate-300 hover:border-amber-400/60 peer-checked:bg-amber-400 peer-checked:border-amber-300 peer-checked:text-slate-950 peer-focus-visible:ring-2 peer-focus-visible:ring-amber-400">
                  <span class="text-[11px] font-black tracking-wider">${tier.label}</span>
                  <span class="text-[9px] opacity-80 mt-0.5 tabular-nums">${tier.shortTag}</span>
                </span>
              </label>`
            ).join('')}
          </div>
        </fieldset>

        <!-- Combat Speed -->
        <fieldset class="space-y-2 pt-2 border-t border-slate-800">
          <legend class="text-xs font-bold tracking-wider text-amber-300 uppercase">COMBAT AI SPEED</legend>
          <div class="grid grid-cols-3 gap-2">
            ${(
              [
                ['normal', 'NORMAL', '400ms / 240ms'],
                ['fast', 'FAST', '220ms / 130ms'],
                ['instant', 'INSTANT', '80ms / 45ms'],
              ] as const
            )
              .map(
                ([val, label, timing]) => `
              <label class="cursor-pointer">
                <input type="radio" name="settings-combat-speed" value="${val}" ${draft.combatSpeed === val ? 'checked' : ''} class="sr-only peer" />
                <span class="flex flex-col items-center justify-center rounded-lg px-2.5 py-2 border text-center transition bg-slate-950 border-slate-700 text-slate-300 hover:border-amber-400/60 peer-checked:bg-amber-400 peer-checked:border-amber-300 peer-checked:text-slate-950 peer-focus-visible:ring-2 peer-focus-visible:ring-amber-400">
                  <span class="text-xs font-black tracking-wider">${label}</span>
                  <span class="text-[10px] opacity-75 mt-0.5">${timing}</span>
                </span>
              </label>`
              )
              .join('')}
          </div>
        </fieldset>

        <!-- Text Pace Toggle -->
        <fieldset class="space-y-2 pt-2 border-t border-slate-800">
          <legend class="text-xs font-bold tracking-wider text-sky-300 uppercase">TEXT PACE</legend>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <label class="cursor-pointer">
              <input type="radio" name="settings-text-speed" value="typewriter" ${draft.textSpeed === 'typewriter' ? 'checked' : ''} class="sr-only peer" />
              <span class="flex flex-col items-center justify-center rounded-lg px-3 py-2 border text-center transition bg-slate-950 border-slate-700 text-slate-300 hover:border-sky-400/60 peer-checked:bg-sky-500/25 peer-checked:border-sky-300 peer-checked:text-sky-100 peer-focus-visible:ring-2 peer-focus-visible:ring-sky-400">
                <span class="text-xs font-black tracking-wider">TYPEWRITER</span>
                <span class="text-[10px] text-slate-400 mt-0.5">Classic Gold Box character feed</span>
              </span>
            </label>
            <label class="cursor-pointer">
              <input type="radio" name="settings-text-speed" value="instant" ${draft.textSpeed === 'instant' ? 'checked' : ''} class="sr-only peer" />
              <span class="flex flex-col items-center justify-center rounded-lg px-3 py-2 border text-center transition bg-slate-950 border-slate-700 text-slate-300 hover:border-amber-400/60 peer-checked:bg-amber-400/20 peer-checked:border-amber-300 peer-checked:text-amber-100 peer-focus-visible:ring-2 peer-focus-visible:ring-amber-400">
                <span class="text-xs font-black tracking-wider">INSTANT</span>
                <span class="text-[10px] text-slate-400 mt-0.5">Display dialogue &amp; logs immediately</span>
              </span>
            </label>
          </div>
        </fieldset>
      </section>

      <!-- Diagnostics Section -->
      <section class="rounded-xl bg-slate-900/90 border border-slate-800 p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div class="text-xs font-bold text-slate-200 uppercase">DEV DEBUG OVERLAY [F10]</div>
          <div class="text-[10px] text-slate-400">Display sector coordinates, ECL telemetry &amp; diagnostic HUD</div>
        </div>
        <button
          id="set-debug-toggle"
          type="button"
          aria-pressed="${draft.devDebug ? 'true' : 'false'}"
          class="px-3.5 py-1.5 rounded-lg border text-xs font-black tracking-wider uppercase cursor-pointer transition ${
            draft.devDebug
              ? 'bg-sky-500/25 border-sky-400 text-sky-200'
              : 'bg-slate-950 border-slate-700 text-slate-400'
          }"
        >${draft.devDebug ? 'DEBUG: ON' : 'DEBUG: OFF'}</button>
      </section>

      <!-- Footer -->
      <div class="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800">
        <button id="settings-reset" type="button" class="px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-bold text-slate-300 cursor-pointer">
          RESET DEFAULTS
        </button>
        <button id="settings-save-close" type="button" autofocus class="px-5 py-2 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-black tracking-wider uppercase shadow-lg shadow-amber-500/25 cursor-pointer">
          SAVE &amp; CLOSE [ESC]
        </button>
      </div>
    </div>
  `;

  const musicInput = dlg.querySelector<HTMLInputElement>('#set-music-vol');
  const musicLabel = dlg.querySelector<HTMLElement>('#set-music-vol-label');
  const voiceInput = dlg.querySelector<HTMLInputElement>('#set-voice-vol');
  const voiceLabel = dlg.querySelector<HTMLElement>('#set-voice-vol-label');
  const sfxBtn = dlg.querySelector<HTMLButtonElement>('#set-sfx-toggle');
  const debugBtn = dlg.querySelector<HTMLButtonElement>('#set-debug-toggle');
  const difficultyDescEl = dlg.querySelector<HTMLElement>('#set-difficulty-desc');

  const syncToggleVisuals = () => {
    if (sfxBtn) {
      sfxBtn.setAttribute('aria-pressed', draft.sfxEnabled ? 'true' : 'false');
      sfxBtn.textContent = draft.sfxEnabled ? 'SFX: ON' : 'SFX: MUTED';
      sfxBtn.className = `px-3.5 py-1.5 rounded-lg border text-xs font-black tracking-wider uppercase cursor-pointer transition ${
        draft.sfxEnabled
          ? 'bg-emerald-500/25 border-emerald-400 text-emerald-200'
          : 'bg-slate-950 border-slate-700 text-slate-400'
      }`;
    }
    if (debugBtn) {
      debugBtn.setAttribute('aria-pressed', draft.devDebug ? 'true' : 'false');
      debugBtn.textContent = draft.devDebug ? 'DEBUG: ON' : 'DEBUG: OFF';
      debugBtn.className = `px-3.5 py-1.5 rounded-lg border text-xs font-black tracking-wider uppercase cursor-pointer transition ${
        draft.devDebug
          ? 'bg-sky-500/25 border-sky-400 text-sky-200'
          : 'bg-slate-950 border-slate-700 text-slate-400'
      }`;
    }
  };

  musicInput?.addEventListener('input', () => {
    const pct = Math.max(0, Math.min(100, Number(musicInput.value) || 0));
    draft.musicVolume = Math.round(pct) / 100;
    if (musicLabel) musicLabel.textContent = `${Math.round(pct)}%`;
    commitDraft();
  });

  voiceInput?.addEventListener('input', () => {
    const pct = Math.max(0, Math.min(100, Number(voiceInput.value) || 0));
    draft.voiceVolume = Math.round(pct) / 100;
    if (voiceLabel) voiceLabel.textContent = `${Math.round(pct)}%`;
    commitDraft();
  });

  dlg.querySelectorAll<HTMLInputElement>('input[name="settings-audio-mode"]').forEach((radio) => {
    radio.addEventListener('change', () => {
      if (!radio.checked) return;
      draft.audioMode = radio.value === 'opl2' ? 'opl2' : 'remaster';
      commitDraft();
    });
  });

  dlg.querySelectorAll<HTMLInputElement>('input[name="settings-difficulty"]').forEach((radio) => {
    radio.addEventListener('change', () => {
      if (!radio.checked) return;
      draft.difficulty = normalizeDifficultyLevel(Number(radio.value), DEFAULT_GAME_SETTINGS.difficulty);
      if (difficultyDescEl) {
        difficultyDescEl.textContent = DIFFICULTY_TIERS[draft.difficulty].description;
      }
      commitDraft();
    });
  });

  dlg.querySelectorAll<HTMLInputElement>('input[name="settings-combat-speed"]').forEach((radio) => {
    radio.addEventListener('change', () => {
      if (!radio.checked) return;
      draft.combatSpeed =
        radio.value === 'fast' || radio.value === 'instant' ? radio.value : 'normal';
      commitDraft();
    });
  });

  dlg.querySelectorAll<HTMLInputElement>('input[name="settings-text-speed"]').forEach((radio) => {
    radio.addEventListener('change', () => {
      if (!radio.checked) return;
      draft.textSpeed = radio.value === 'instant' ? 'instant' : 'typewriter';
      commitDraft();
    });
  });

  sfxBtn?.addEventListener('click', () => {
    draft.sfxEnabled = !draft.sfxEnabled;
    syncToggleVisuals();
    commitDraft();
  });

  debugBtn?.addEventListener('click', () => {
    draft.devDebug = !draft.devDebug;
    syncToggleVisuals();
    commitDraft();
  });

  dlg.querySelector('#settings-reset')?.addEventListener('click', () => {
    Object.assign(draft, DEFAULT_GAME_SETTINGS);
    const mPct = Math.round(draft.musicVolume * 100);
    const vPct = Math.round(draft.voiceVolume * 100);
    if (musicInput) musicInput.value = String(mPct);
    if (musicLabel) musicLabel.textContent = `${mPct}%`;
    if (voiceInput) voiceInput.value = String(vPct);
    if (voiceLabel) voiceLabel.textContent = `${vPct}%`;
    dlg.querySelectorAll<HTMLInputElement>('input[name="settings-audio-mode"]').forEach((r) => {
      r.checked = r.value === draft.audioMode;
    });
    dlg.querySelectorAll<HTMLInputElement>('input[name="settings-difficulty"]').forEach((r) => {
      r.checked = Number(r.value) === draft.difficulty;
    });
    if (difficultyDescEl) {
      difficultyDescEl.textContent = DIFFICULTY_TIERS[draft.difficulty].description;
    }
    dlg.querySelectorAll<HTMLInputElement>('input[name="settings-combat-speed"]').forEach((r) => {
      r.checked = r.value === draft.combatSpeed;
    });
    dlg.querySelectorAll<HTMLInputElement>('input[name="settings-text-speed"]').forEach((r) => {
      r.checked = r.value === draft.textSpeed;
    });
    syncToggleVisuals();
    commitDraft();
  });

  const saveAndClose = () => {
    commitDraft();
    dlg.close();
  };

  dlg.querySelector('#settings-close-top')?.addEventListener('click', saveAndClose);
  dlg.querySelector('#settings-save-close')?.addEventListener('click', saveAndClose);

  document.body.appendChild(dlg);
  dlg.showModal();
}

// ============================================================================
// 2. SAVE JSON EXPORT / IMPORT
// ============================================================================

export function exportSaveSlotToFile(slot: number): boolean {
  const payload = loadCampaignSlot(slot);
  if (!payload) return false;
  try {
    const json = JSON.stringify(payload, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `buck-rogers-slot-${slot}.json`;
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  } catch {
    return false;
  }
}

export function promptImportSaveFile(
  targetSlot: number,
  onImported: (payload: SavedCampaignPayload) => void,
  onError: (msg: string) => void
): void {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.json,application/json';
  input.style.display = 'none';

  const cleanup = () => {
    input.remove();
  };

  input.addEventListener('cancel', cleanup);
  input.addEventListener('change', () => {
    const file = input.files?.[0];
    cleanup();
    if (!file) return;

    if (file.size > 5 * 1024 * 1024) {
      onError('Save file exceeds the 5 MB safety limit.');
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => {
      onError('Failed to read the selected save file.');
    };
    reader.onload = () => {
      try {
        const text = typeof reader.result === 'string' ? reader.result : '';
        const parsed = JSON.parse(text) as Partial<SavedCampaignPayload> | null;
        if (
          !parsed ||
          typeof parsed !== 'object' ||
          parsed.version !== 1 ||
          !Array.isArray(parsed.party) ||
          !parsed.flags ||
          typeof parsed.flags !== 'object'
        ) {
          onError('Invalid save file format: expected version 1 campaign JSON with party and flags.');
          return;
        }
        if (parsed.party.length === 0) {
          onError('Invalid save file: party roster cannot be empty.');
          return;
        }
        const validated = parsed as SavedCampaignPayload;
        saveCampaignSlot(targetSlot, validated);
        onImported(validated);
      } catch {
        onError('Could not parse JSON save file. Verify the file is not corrupted.');
      }
    };
    reader.readAsText(file);
  });

  document.body.appendChild(input);
  input.click();
}

// ============================================================================
// 2B. SINGLE-OPERATIVE .WHO CHARACTER EXPORT / IMPORT
// ============================================================================

const WHO_FILE_FORMAT = 'brctd_who_v1' as const;

const VALID_CHARACTER_STATUSES: ReadonlySet<Character['status']> = new Set([
  'Okay',
  'Dead',
  'Dying',
  'Unconscious',
  'Comatose',
  'Poisoned',
  'Dodging',
  'Sprinting',
  'FailedZeroG',
  'UsingJetpack',
]);

interface WhoCharacterFilePayload {
  format: typeof WHO_FILE_FORMAT;
  character: Character;
}

function sanitizeWhoFileStem(rawName: string): string {
  const stem = sanitizeCharacterName(rawName)
    .replace(/\s+/g, '_')
    .replace(/[^a-zA-Z0-9_-]/g, '');
  return stem.toLowerCase() || 'operative';
}

function generateFreshCharacterUid(): string {
  return `char_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function normalizeImportedPortraitTheme(raw: unknown, iconId: number): PortraitStyle {
  const fallback = getPresetForIcon(iconId);
  if (!raw || typeof raw !== 'object') return fallback;
  const src = raw as Partial<PortraitStyle>;
  return {
    suitPrimary: typeof src.suitPrimary === 'string' && src.suitPrimary ? src.suitPrimary : fallback.suitPrimary,
    suitTrim: typeof src.suitTrim === 'string' && src.suitTrim ? src.suitTrim : fallback.suitTrim,
    hairColor: typeof src.hairColor === 'string' && src.hairColor ? src.hairColor : fallback.hairColor,
    skinTone: typeof src.skinTone === 'string' && src.skinTone ? src.skinTone : fallback.skinTone,
    visorAccent: typeof src.visorAccent === 'string' && src.visorAccent ? src.visorAccent : fallback.visorAccent,
    callsign: typeof src.callsign === 'string' && src.callsign ? src.callsign : fallback.callsign,
    hairStyle:
      typeof src.hairStyle === 'number' && Number.isFinite(src.hairStyle)
        ? Math.max(0, Math.trunc(src.hairStyle))
        : fallback.hairStyle,
  };
}

function normalizeImportedSkills(raw: unknown): Record<number, number> {
  const out: Record<number, number> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const id = Number(k);
    const pts = typeof v === 'number' ? v : Number(v);
    if (Number.isInteger(id) && id >= 0 && Number.isFinite(pts) && pts >= 0) {
      out[id] = Math.min(255, Math.trunc(pts));
    }
  }
  return out;
}

export function exportCharacterToWhoFile(ch: Character): void {
  try {
    const payload: WhoCharacterFilePayload = {
      format: WHO_FILE_FORMAT,
      character: ch,
    };
    const json = JSON.stringify(payload, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${sanitizeWhoFileStem(ch.name)}.who.json`;
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch {
    // Ignore browser download restrictions gracefully
  }
}

export function promptImportWhoCharacterFile(
  onImported: (ch: Character) => void,
  onError: (msg: string) => void
): void {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.who.json,.json,application/json';
  input.style.display = 'none';

  const cleanup = () => {
    input.remove();
  };

  input.addEventListener('cancel', cleanup);
  input.addEventListener('change', () => {
    const file = input.files?.[0];
    cleanup();
    if (!file) return;

    if (file.size > 2 * 1024 * 1024) {
      onError('Character .WHO file exceeds the 2 MB safety limit.');
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => {
      onError('Failed to read the selected .WHO character file.');
    };
    reader.onload = () => {
      try {
        const text = typeof reader.result === 'string' ? reader.result : '';
        const parsed = JSON.parse(text) as Partial<WhoCharacterFilePayload> | null;
        if (
          !parsed ||
          typeof parsed !== 'object' ||
          parsed.format !== WHO_FILE_FORMAT ||
          !parsed.character ||
          typeof parsed.character !== 'object'
        ) {
          onError('Invalid .WHO file format: expected brctd_who_v1 character JSON.');
          return;
        }

        const raw = parsed.character as Partial<Character>;
        const cleanName = typeof raw.name === 'string' ? sanitizeCharacterName(raw.name) : '';
        if (!cleanName) {
          onError('Invalid .WHO file: operative name is missing or empty.');
          return;
        }
        if (
          typeof raw.raceId !== 'number' ||
          !Number.isInteger(raw.raceId) ||
          typeof raw.careerId !== 'number' ||
          !Number.isInteger(raw.careerId) ||
          typeof raw.level !== 'number' ||
          !Number.isFinite(raw.level) ||
          raw.level < 1
        ) {
          onError('Invalid .WHO file: operative race, career, or level metadata is invalid.');
          return;
        }
        if (
          !Array.isArray(raw.abilities) ||
          raw.abilities.length !== 7 ||
          !raw.abilities.every((v) => typeof v === 'number' && Number.isFinite(v) && v >= 1 && v <= 30)
        ) {
          onError('Invalid .WHO file: expected 7 valid ability scores (STR–TCH).');
          return;
        }
        if (
          typeof raw.hpMax !== 'number' ||
          !Number.isFinite(raw.hpMax) ||
          raw.hpMax < 1 ||
          typeof raw.hpCurrent !== 'number' ||
          !Number.isFinite(raw.hpCurrent)
        ) {
          onError('Invalid .WHO file: operative HP values are invalid.');
          return;
        }

        const hpMax = Math.max(1, Math.trunc(raw.hpMax));
        const hpCurrent = clamp(Math.trunc(raw.hpCurrent), 0, hpMax);
        const iconId = clamp(
          Math.trunc(typeof raw.iconId === 'number' ? raw.iconId : typeof raw.portraitId === 'number' ? raw.portraitId : 0),
          0,
          35
        );
        const portraitId = clamp(
          Math.trunc(typeof raw.portraitId === 'number' ? raw.portraitId : iconId),
          0,
          35
        );
        const abilities = raw.abilities.map((v) => clamp(Math.trunc(v), 1, 30)) as [
          number,
          number,
          number,
          number,
          number,
          number,
          number,
        ];
        const saves =
          Array.isArray(raw.saves) && raw.saves.length === 8
            ? raw.saves.map((s) => Math.max(2, Math.trunc(Number(s) || 15)))
            : [15, 15, 15, 15, 15, 15, 15, 15];
        const status: Character['status'] =
          typeof raw.status === 'string' && VALID_CHARACTER_STATUSES.has(raw.status as Character['status'])
            ? (raw.status as Character['status'])
            : 'Okay';

        const imported: Character = {
          uid: generateFreshCharacterUid(),
          name: cleanName,
          gender: raw.gender === 'male' ? 'male' : 'female',
          raceId: Math.trunc(raw.raceId),
          careerId: Math.trunc(raw.careerId),
          level: Math.max(1, Math.trunc(raw.level)),
          abilities,
          saves,
          hpMax,
          hpCurrent,
          negativeHp:
            typeof raw.negativeHp === 'number' && Number.isFinite(raw.negativeHp)
              ? Math.max(0, Math.trunc(raw.negativeHp))
              : 0,
          xp: typeof raw.xp === 'number' && Number.isFinite(raw.xp) ? Math.max(0, Math.trunc(raw.xp)) : 0,
          credits:
            typeof raw.credits === 'number' && Number.isFinite(raw.credits)
              ? Math.max(0, Math.trunc(raw.credits))
              : 0,
          baseMove:
            typeof raw.baseMove === 'number' && Number.isFinite(raw.baseMove)
              ? Math.max(1, Math.trunc(raw.baseMove))
              : 12,
          baseAC:
            typeof raw.baseAC === 'number' && Number.isFinite(raw.baseAC) ? Math.trunc(raw.baseAC) : 50,
          iconId,
          portraitId,
          portraitTheme: normalizeImportedPortraitTheme(raw.portraitTheme, iconId),
          skills: normalizeImportedSkills(raw.skills),
          weaponSpecializations: Array.isArray(raw.weaponSpecializations)
            ? raw.weaponSpecializations.filter((n): n is number => typeof n === 'number' && Number.isFinite(n))
            : [],
          inventory: Array.isArray(raw.inventory) ? raw.inventory : [],
          stash: Array.isArray(raw.stash) ? raw.stash : [],
          effects: Array.isArray(raw.effects) ? raw.effects : [],
          status,
          side: 0,
          isNpc: false,
          isCompanion: false,
        };

        onImported(imported);
      } catch {
        onError('Could not parse .WHO character JSON file. Verify the file is not corrupted.');
      }
    };
    reader.readAsText(file);
  });

  document.body.appendChild(input);
  input.click();
}

// ============================================================================
// 3. SALVATION STATION MID-CAMPAIGN ROSTER MANAGEMENT (MODIFY / RECRUIT / PURGE)
// ============================================================================

function isPlayerOperative(ch: Character): boolean {
  return !ch.isNpc && !ch.isCompanion;
}

function getSquadAverageLevel(party: Character[]): number {
  const players = party.filter(isPlayerOperative);
  const source = players.length > 0 ? players : party;
  if (source.length === 0) return 2;
  const total = source.reduce((sum, ch) => sum + Math.max(2, ch.level || 2), 0);
  return Math.max(2, Math.round(total / source.length));
}

function pickUnusedCallsign(party: Character[]): string {
  const used = new Set(party.map((c) => c.name.toLowerCase()));
  for (const candidate of RECRUIT_CALLSIGNS) {
    if (!used.has(candidate.toLowerCase())) return candidate;
  }
  return `NEO-${party.length + 1}`;
}

function getPresetForIcon(iconId: number): PortraitStyle {
  const safe = Math.max(0, Math.min(35, Math.floor(iconId || 0)));
  return { ...PORTRAIT_PRESETS[safe % PORTRAIT_PRESETS.length] };
}

function isZeroXpTunable(ch: Character, rules?: GameDataBundle['rules']): boolean {
  if (ch.isCompanion || ch.isNpc) return false;
  if (ch.level <= 1 && ch.xp === 0) return true;
  // OG chargen starts fresh recruits at Level 2 with xp == career.xpTable[0] (modify.cpp:67)
  if (ch.level <= 2 && rules) {
    const career = rules.careers.find((c) => c.id === ch.careerId);
    const startXp = career?.xpTable?.[0] ?? 1250;
    return ch.xp <= startXp;
  }
  return false;
}

function getAbilityModifyBounds(
  race: RaceDef | undefined,
  career: CareerDef | undefined,
  statIdx: number
): { min: number; max: number } {
  const raceAdj = race?.statAdjust[statIdx] ?? 0;
  const careerMin = career?.statMins[statIdx] ?? 1;
  const min = Math.max(1, 3 + raceAdj, careerMin);
  const max = Math.max(min, 18 + raceAdj);
  return { min, max };
}

function getZeroXpHpBounds(
  rules: GameDataBundle['rules'],
  career: CareerDef | undefined,
  con: number,
  level: number
): { min: number; max: number; conBonus: number; hitDie: number } {
  const hitDie = career?.hitDie ?? 6;
  const careerId = career?.id ?? 1;
  const rawConBonus = abilityLookup(rules.abilityTables.conLevelBonus, con);
  // Non-Warriors cap CON HP bonus at +2 (modify.cpp MinHP / MaxHP)
  const conBonus = careerId === 3 ? rawConBonus : Math.min(2, rawConBonus);
  const lvl = Math.max(1, Math.trunc(level || 1));
  const minPerLevel = Math.max(1, careerId === 3 ? conBonus + 1 : Math.min(3, conBonus + 1));
  const maxPerLevel = Math.max(minPerLevel, hitDie + conBonus);
  return {
    min: lvl * minPerLevel,
    max: lvl * maxPerLevel,
    conBonus,
    hitDie,
  };
}

export function openRosterManagementDialog(
  bundle: GameDataBundle,
  party: Character[],
  cb: {
    onUpdated: () => void;
    onLog: (msg: string, tone: 'info' | 'hit' | 'miss' | 'hazard' | 'victory') => void;
    onToast: (msg: string) => void;
  }
): void {
  document.querySelector('#roster-mgmt-dialog')?.remove();

  const dlg = document.createElement('dialog');
  dlg.id = 'roster-mgmt-dialog';
  dlg.className = 'ova-dialog';
  dlg.setAttribute('aria-labelledby', 'roster-mgmt-title');
  dlg.setAttribute('closedby', 'any');

  dlg.addEventListener('close', () => {
    dlg.returnValue = '';
    dlg.remove();
  });

  attachLightDismissFallback(dlg);

  const playableRaces = bundle.rules.races.filter((r) => r.playable);
  const defaultRace = playableRaces[0] ?? bundle.rules.races[0];
  const defaultCareers = bundle.rules.careers.filter(
    (c) => c.playable && defaultRace.allowedCareers.includes(c.id)
  );
  const defaultCareer = defaultCareers[0] ?? bundle.rules.careers[0];

  const weaponChoices = bundle.items.templates.filter((t) => {
    const def = bundle.items.itemTypes[t.itemType];
    return def && def.slot === 0 && t.id <= 18;
  });

  let activeMode: 'modify' | 'recruit' = 'modify';
  let selectedIdx = party.findIndex(isPlayerOperative);
  if (selectedIdx < 0) selectedIdx = 0;

  // Modify draft state
  let editName = '';
  let editGender: 'male' | 'female' = 'female';
  let editIconId = 0;
  let editAbilities: [number, number, number, number, number, number, number] = [10, 10, 10, 10, 10, 10, 10];
  let editHpMax = 10;
  let purgeStep: 0 | 1 | 2 = 0;
  let feedbackBanner = '';
  let feedbackTone: 'ok' | 'error' = 'ok';

  const loadEditDraftFromSelected = () => {
    const ch = party[selectedIdx];
    if (!ch || !isPlayerOperative(ch)) {
      const firstIdx = party.findIndex(isPlayerOperative);
      selectedIdx = firstIdx >= 0 ? firstIdx : 0;
    }
    const target = party[selectedIdx];
    if (target) {
      editName = target.name;
      editGender = target.gender;
      editIconId = Math.max(0, Math.min(35, target.iconId ?? target.portraitId ?? 0));
      editAbilities = [
        target.abilities[0],
        target.abilities[1],
        target.abilities[2],
        target.abilities[3],
        target.abilities[4],
        target.abilities[5],
        target.abilities[6],
      ];
      editHpMax = Math.max(1, Math.trunc(target.hpMax));
    }
    purgeStep = 0;
  };
  loadEditDraftFromSelected();

  // Recruit draft state
  let recruitName = pickUnusedCallsign(party);
  let recruitGender: 'male' | 'female' = 'female';
  let recruitRaceId = defaultRace.id;
  let recruitCareerId = defaultCareer.id;
  let recruitIconId = getDefaultIconId(recruitRaceId, recruitGender, recruitCareerId);
  let recruitWeaponSpec = 7;
  let recruitAbilities: [number, number, number, number, number, number, number] = rollAbilityScores(
    defaultRace,
    defaultCareer
  );

  const resetRecruitDraft = () => {
    const race = playableRaces.find((r) => r.id === recruitRaceId) ?? defaultRace;
    if (!race.allowedCareers.includes(recruitCareerId)) {
      recruitCareerId = race.allowedCareers[0] ?? defaultCareer.id;
    }
    const career =
      bundle.rules.careers.find((c) => c.id === recruitCareerId) ?? defaultCareer;
    recruitName = pickUnusedCallsign(party);
    recruitIconId = getDefaultIconId(race.id, recruitGender, career.id);
    recruitAbilities = rollAbilityScores(race, career);
  };

  let iconCatalog: IconCatalogEntry[] = cachedIconCatalog ?? [];
  if (!cachedIconCatalog) {
    void fetch('/data/icons_catalog.json')
      .then((res) => (res.ok ? (res.json() as Promise<IconCatalogEntry[]>) : null))
      .then((data) => {
        if (Array.isArray(data)) {
          cachedIconCatalog = data;
          iconCatalog = data;
          if (dlg.open) render();
        }
      })
      .catch(() => {
        // Fallback labels remain active
      });
  }

  const renderIconGrid = (activeIconId: number): string => `
    <div class="grid grid-cols-6 sm:grid-cols-9 gap-1.5">
      ${Array.from({ length: 36 }, (_, idx) => {
        const selected = idx === activeIconId;
        const label = iconCatalog[idx]?.label ?? `Icon #${idx}`;
        return `
          <button
            data-pick-icon="${idx}"
            type="button"
            title="#${String(idx).padStart(2, '0')}: ${escapeHtml(label)}"
            aria-label="Portrait ${idx}: ${escapeHtml(label)}"
            aria-pressed="${selected ? 'true' : 'false'}"
            class="aspect-square rounded p-1 flex items-center justify-center border transition cursor-pointer ${
              selected
                ? 'bg-amber-400/25 border-amber-300 ring-2 ring-amber-400 shadow-md shadow-amber-500/25'
                : 'bg-slate-900/90 border-slate-700/80 hover:border-sky-400 hover:bg-slate-800'
            }"
          >
            <img
              src="${getIconUrl(idx, 'ready')}"
              alt=""
              class="w-8 h-8 object-contain"
              style="image-rendering:pixelated"
            />
          </button>`;
      }).join('')}
    </div>
  `;

  const render = () => {
    const playerIndices = party
      .map((ch, idx) => (isPlayerOperative(ch) ? idx : -1))
      .filter((idx) => idx >= 0);
    const playerCount = playerIndices.length;
    const openSlots = Math.max(0, MAX_PLAYER_OPERATIVES - playerCount);
    const avgLevel = getSquadAverageLevel(party);

    if (activeMode === 'modify' && !playerIndices.includes(selectedIdx) && playerIndices.length > 0) {
      selectedIdx = playerIndices[0];
      loadEditDraftFromSelected();
    }

    const selectedChar = party[selectedIdx];
    const selectedRace = selectedChar
      ? bundle.rules.races.find((r) => r.id === selectedChar.raceId)
      : undefined;
    const selectedCareer = selectedChar
      ? bundle.rules.careers.find((c) => c.id === selectedChar.careerId)
      : undefined;
    const canZeroXpTune = Boolean(selectedChar && isZeroXpTunable(selectedChar, bundle.rules));
    const zeroXpHpBounds =
      selectedChar && canZeroXpTune
        ? getZeroXpHpBounds(bundle.rules, selectedCareer, editAbilities[2], selectedChar.level)
        : null;
    if (zeroXpHpBounds) {
      editHpMax = clamp(editHpMax, zeroXpHpBounds.min, zeroXpHpBounds.max);
    }
    const zeroXpPreviewSaves =
      selectedChar && selectedRace && canZeroXpTune
        ? computeSaves(bundle.rules, selectedRace, selectedChar.level)
        : selectedChar?.saves ?? [];

    const modifyPreview: Character | null = selectedChar
      ? {
          ...selectedChar,
          name: sanitizeCharacterName(editName) || selectedChar.name,
          gender: editGender,
          iconId: editIconId,
          portraitId: editIconId,
          portraitTheme: getPresetForIcon(editIconId),
          abilities: canZeroXpTune ? [...editAbilities] : selectedChar.abilities,
          hpMax: canZeroXpTune ? editHpMax : selectedChar.hpMax,
          hpCurrent: canZeroXpTune ? editHpMax : selectedChar.hpCurrent,
          saves: canZeroXpTune ? zeroXpPreviewSaves : selectedChar.saves,
        }
      : null;

    const recruitRace = playableRaces.find((r) => r.id === recruitRaceId) ?? defaultRace;
    const allowedCareers = bundle.rules.careers.filter(
      (c) => c.playable && recruitRace.allowedCareers.includes(c.id)
    );
    if (!allowedCareers.some((c) => c.id === recruitCareerId)) {
      recruitCareerId = allowedCareers[0]?.id ?? defaultCareer.id;
    }
    const recruitCareer =
      allowedCareers.find((c) => c.id === recruitCareerId) ?? defaultCareer;

    const recruitPreview = createNewCharacter(bundle.rules, bundle.items, {
      name: sanitizeCharacterName(recruitName) || 'Operative',
      gender: recruitGender,
      raceId: recruitRace.id,
      careerId: recruitCareer.id,
      abilities: [...recruitAbilities],
      iconId: recruitIconId,
      portraitIndex: recruitIconId,
      weaponSpec: recruitWeaponSpec,
    });

    const activeIconLabel =
      activeMode === 'modify'
        ? iconCatalog[editIconId]?.label ?? `Portrait #${String(editIconId).padStart(2, '0')}`
        : iconCatalog[recruitIconId]?.label ?? `Portrait #${String(recruitIconId).padStart(2, '0')}`;

    dlg.innerHTML = `
      <div class="bg-slate-950 border-2 border-amber-400/90 rounded-2xl p-5 w-[min(96vw,1060px)] max-h-[90vh] flex flex-col gap-4 text-slate-100 font-mono shadow-2xl shadow-amber-500/20 overflow-y-auto">
        <!-- Header -->
        <div class="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
          <div>
            <div class="text-[10px] tracking-[0.28em] text-sky-300 uppercase">SALVATION STATION // NEO PERSONNEL OFFICE</div>
            <h1 id="roster-mgmt-title" class="text-xl sm:text-2xl font-black italic text-amber-300 tracking-wide">
              SQUAD ROSTER MANAGEMENT
            </h1>
            <div class="text-[11px] text-slate-400 mt-0.5">
              Active Player Operatives: <span class="text-amber-300 font-bold">${playerCount}/${MAX_PLAYER_OPERATIVES}</span> • Squad Avg Level: <span class="text-emerald-300 font-bold">LV ${avgLevel}</span>
            </div>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <button data-roster-mode="modify" type="button" class="px-3.5 py-2 rounded-lg border text-xs font-bold cursor-pointer transition ${
              activeMode === 'modify'
                ? 'bg-sky-500/25 border-sky-400 text-sky-200'
                : 'bg-slate-900 border-slate-700 text-slate-300 hover:border-slate-500'
            }">MODIFY / PURGE</button>
            <button data-roster-mode="recruit" type="button" class="px-3.5 py-2 rounded-lg border text-xs font-bold cursor-pointer transition ${
              activeMode === 'recruit'
                ? 'bg-emerald-500/25 border-emerald-400 text-emerald-200'
                : 'bg-slate-900 border-slate-700 text-slate-300 hover:border-slate-500'
            }">RECRUIT (${openSlots > 0 ? `${openSlots} OPEN` : 'FULL'})</button>
            <button id="roster-close" type="button" autofocus class="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-xs font-bold text-slate-200 cursor-pointer">
              CLOSE [ESC]
            </button>
          </div>
        </div>

        ${
          feedbackBanner
            ? `<div class="rounded-lg px-3.5 py-2 text-xs ${
                feedbackTone === 'error'
                  ? 'bg-rose-950/70 border border-rose-400/60 text-rose-200'
                  : 'bg-emerald-950/60 border border-emerald-400/50 text-emerald-200'
              }">${escapeHtml(feedbackBanner)}</div>`
            : ''
        }

        <div class="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <!-- Left Rail: Active Squad Roster -->
          <aside class="lg:col-span-4 rounded-xl bg-slate-900/90 border border-amber-400/30 p-3.5 space-y-2.5">
            <div class="flex items-center justify-between">
              <span class="text-xs font-bold text-amber-300 uppercase tracking-wider">ACTIVE SQUAD (${playerCount}/6)</span>
              <span class="text-[10px] text-slate-400">SELECT TO EDIT</span>
            </div>
            <div class="space-y-2">
              ${party
                .map((ch, idx) => {
                  const isPlayer = isPlayerOperative(ch);
                  const isSelected = activeMode === 'modify' && idx === selectedIdx;
                  const rName = bundle.rules.races.find((r) => r.id === ch.raceId)?.name ?? '';
                  const cName = bundle.rules.careers.find((c) => c.id === ch.careerId)?.name ?? '';
                  return `
                    <button
                      data-select-char="${idx}"
                      type="button"
                      ${isPlayer ? '' : 'disabled'}
                      class="w-full text-left flex items-center gap-2.5 rounded-lg p-2 border transition ${
                        !isPlayer
                          ? 'bg-slate-950/50 border-slate-800 opacity-70 cursor-not-allowed'
                          : isSelected
                          ? 'bg-amber-400/15 border-amber-400 ring-1 ring-amber-400/70 cursor-pointer'
                          : 'bg-slate-950/85 border-slate-800 hover:border-sky-400/60 cursor-pointer'
                      }"
                    >
                      <div class="w-11 h-11 rounded overflow-hidden shrink-0 border border-amber-400/50">
                        ${renderCharacterPortraitSvg(ch)}
                      </div>
                      <img
                        src="${getIconUrl(ch.iconId ?? ch.portraitId, 'ready')}"
                        alt=""
                        class="w-8 h-8 shrink-0 rounded bg-slate-900 border border-slate-700 p-0.5"
                        style="image-rendering:pixelated"
                      />
                      <div class="min-w-0 flex-1">
                        <div class="flex items-center gap-1.5">
                          <span class="font-bold text-xs text-amber-200 truncate">${escapeHtml(ch.name)}</span>
                          ${!isPlayer ? '<span class="px-1.5 py-0.5 rounded bg-sky-900/70 text-[9px] text-sky-200">NPC</span>' : ''}
                        </div>
                        <div class="text-[10px] text-sky-300 truncate">${escapeHtml(rName)} ${escapeHtml(cName)} • Lv ${ch.level}</div>
                        <div class="text-[10px] text-emerald-400">HP ${ch.hpCurrent}/${ch.hpMax} • ${ch.credits} CR</div>
                      </div>
                    </button>`;
                })
                .join('')}
              ${Array.from(
                { length: openSlots },
                (_, i) => `
                <button
                  data-open-recruit-slot="1"
                  type="button"
                  class="w-full rounded-lg border border-dashed border-emerald-500/40 hover:border-emerald-400 bg-slate-950/40 hover:bg-emerald-950/25 px-3 py-2.5 text-left text-xs text-emerald-300/80 hover:text-emerald-200 transition cursor-pointer"
                >
                  + OPEN SLOT ${playerCount + i + 1} — ENLIST NEW OPERATIVE
                </button>`
              ).join('')}
            </div>
          </aside>

          <!-- Right Panel: Modify / Purge OR Recruit -->
          <section class="lg:col-span-8 rounded-xl bg-slate-900/90 border border-sky-400/30 p-4 space-y-4">
            ${
              activeMode === 'modify' && selectedChar && modifyPreview
                ? `
              <div class="flex flex-wrap items-start gap-4">
                <!-- Live Portrait & Sprite Preview -->
                <div class="flex flex-col items-center gap-2 shrink-0">
                  <div class="w-32 h-32 rounded-xl overflow-hidden border-2 border-amber-400 shadow-lg shadow-amber-500/15">
                    ${renderCharacterPortraitSvg(modifyPreview)}
                  </div>
                  <div class="flex items-center gap-2">
                    <div class="w-12 h-12 rounded bg-slate-950 border border-amber-400/50 flex items-center justify-center p-1">
                      <img src="${getIconUrl(editIconId, 'ready')}" alt="Ready sprite" class="w-10 h-10 object-contain" style="image-rendering:pixelated" />
                    </div>
                    <div class="w-12 h-12 rounded bg-slate-950 border border-rose-400/50 flex items-center justify-center p-1">
                      <img src="${getIconUrl(editIconId, 'action')}" alt="Action sprite" class="w-10 h-10 object-contain" style="image-rendering:pixelated" />
                    </div>
                  </div>
                  <div class="text-[10px] text-amber-300 text-center max-w-[136px] truncate">
                    #${String(editIconId).padStart(2, '0')} ${escapeHtml(activeIconLabel)}
                  </div>
                </div>

                <!-- Modify Form Fields -->
                <div class="flex-1 min-w-[240px] space-y-3">
                  <div class="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2">
                    <div>
                      <div class="text-xs font-bold text-amber-300 uppercase">MODIFY OPERATIVE RECORD</div>
                      <div class="text-[11px] text-sky-300">
                        ${escapeHtml(selectedRace?.name ?? 'Human')} ${escapeHtml(selectedCareer?.name ?? 'Operative')} • LV ${selectedChar.level} • HP ${
                          canZeroXpTune ? `${editHpMax}/${editHpMax}` : `${selectedChar.hpCurrent}/${selectedChar.hpMax}`
                        } • XP ${selectedChar.xp}
                      </div>
                    </div>
                  </div>

                  <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label class="block">
                      <span class="text-[11px] text-sky-300 uppercase">Callsign / Name (max 15)</span>
                      <input
                        id="mod-name"
                        type="text"
                        maxlength="15"
                        value="${escapeHtml(editName)}"
                        class="mt-1 w-full rounded-lg bg-slate-950 border border-slate-700 focus:border-amber-400 px-3 py-1.5 text-sm text-white outline-none"
                      />
                    </label>
                    <label class="block">
                      <span class="text-[11px] text-sky-300 uppercase">Gender</span>
                      <select
                        id="mod-gender"
                        class="mt-1 w-full rounded-lg bg-slate-950 border border-slate-700 focus:border-amber-400 px-3 py-1.5 text-sm text-white"
                      >
                        <option value="female" ${editGender === 'female' ? 'selected' : ''}>Female</option>
                        <option value="male" ${editGender === 'male' ? 'selected' : ''}>Male</option>
                      </select>
                    </label>
                  </div>

                  ${
                    canZeroXpTune && zeroXpHpBounds
                      ? `
                  <!-- 0-XP Attribute & Max-HP Tuning (OG MODIFY) -->
                  <div class="rounded-lg bg-slate-950/90 border border-amber-400/50 p-3 space-y-2.5">
                    <div class="flex flex-wrap items-center justify-between gap-2">
                      <span class="text-[11px] font-black tracking-wider text-amber-300 uppercase">0-XP ATTRIBUTE TUNING (OG MODIFY)</span>
                      <button id="mod-tune-reset" type="button" class="px-2 py-0.5 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[10px] font-bold text-slate-300 cursor-pointer">
                        REVERT STATS
                      </button>
                    </div>
                    <div class="grid grid-cols-2 sm:grid-cols-7 gap-1.5 text-center">
                      ${ABILITY_LABELS.map((lbl, i) => {
                        const bounds = getAbilityModifyBounds(selectedRace, selectedCareer, i);
                        const val = clamp(editAbilities[i], bounds.min, bounds.max);
                        return `
                        <div class="rounded bg-slate-900 border border-slate-700/80 p-1.5 flex flex-col items-center gap-1">
                          <div class="text-[9px] font-bold text-sky-300">${lbl}</div>
                          <div class="text-sm font-black text-white tabular-nums">${val}</div>
                          <div class="text-[8px] text-slate-400 tabular-nums">${bounds.min}–${bounds.max}</div>
                          <div class="flex items-center gap-1 w-full">
                            <button
                              data-tune-stat="${i}"
                              data-tune-delta="-1"
                              type="button"
                              ${val <= bounds.min ? 'disabled' : ''}
                              aria-label="Decrease ${lbl}"
                              class="flex-1 rounded py-0.5 text-[11px] font-black border transition ${
                                val <= bounds.min
                                  ? 'bg-slate-950 border-slate-800 text-slate-600 cursor-not-allowed'
                                  : 'bg-slate-950 hover:bg-slate-800 border-slate-600 text-amber-200 cursor-pointer'
                              }"
                            >−</button>
                            <button
                              data-tune-stat="${i}"
                              data-tune-delta="1"
                              type="button"
                              ${val >= bounds.max ? 'disabled' : ''}
                              aria-label="Increase ${lbl}"
                              class="flex-1 rounded py-0.5 text-[11px] font-black border transition ${
                                val >= bounds.max
                                  ? 'bg-slate-950 border-slate-800 text-slate-600 cursor-not-allowed'
                                  : 'bg-slate-950 hover:bg-slate-800 border-slate-600 text-emerald-200 cursor-pointer'
                              }"
                            >+</button>
                          </div>
                        </div>`;
                      }).join('')}
                    </div>

                    <div class="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800">
                      <div>
                        <div class="text-[11px] font-bold text-emerald-300 uppercase">
                          MAX HP: <span class="text-white text-sm font-black tabular-nums">${editHpMax}</span>
                          <span class="text-[10px] text-slate-400 font-normal ml-1">(${zeroXpHpBounds.min}–${zeroXpHpBounds.max} • d${zeroXpHpBounds.hitDie} ${
                            zeroXpHpBounds.conBonus >= 0 ? '+' : ''
                          }${zeroXpHpBounds.conBonus} CON)</span>
                        </div>
                        <div class="text-[10px] text-slate-400 tabular-nums mt-0.5">
                          SAVING THROWS: ${zeroXpPreviewSaves.join(' / ')}
                        </div>
                      </div>
                      <div class="flex items-center gap-1.5">
                        <button
                          id="mod-hp-dec"
                          type="button"
                          ${editHpMax <= zeroXpHpBounds.min ? 'disabled' : ''}
                          aria-label="Decrease Max HP"
                          class="px-2.5 py-1 rounded border text-xs font-black transition ${
                            editHpMax <= zeroXpHpBounds.min
                              ? 'bg-slate-950 border-slate-800 text-slate-600 cursor-not-allowed'
                              : 'bg-slate-900 hover:bg-slate-800 border-slate-600 text-amber-200 cursor-pointer'
                          }"
                        >−1 HP</button>
                        <button
                          id="mod-hp-inc"
                          type="button"
                          ${editHpMax >= zeroXpHpBounds.max ? 'disabled' : ''}
                          aria-label="Increase Max HP"
                          class="px-2.5 py-1 rounded border text-xs font-black transition ${
                            editHpMax >= zeroXpHpBounds.max
                              ? 'bg-slate-950 border-slate-800 text-slate-600 cursor-not-allowed'
                              : 'bg-slate-900 hover:bg-slate-800 border-slate-600 text-emerald-200 cursor-pointer'
                          }"
                        >+1 HP</button>
                        <button
                          id="mod-hp-max"
                          type="button"
                          ${editHpMax >= zeroXpHpBounds.max ? 'disabled' : ''}
                          class="px-2.5 py-1 rounded border text-[10px] font-black uppercase transition ${
                            editHpMax >= zeroXpHpBounds.max
                              ? 'bg-slate-950 border-slate-800 text-slate-600 cursor-not-allowed'
                              : 'bg-emerald-950/70 hover:bg-emerald-800 border-emerald-400/60 text-emerald-200 cursor-pointer'
                          }"
                        >MAX</button>
                      </div>
                    </div>
                  </div>`
                      : `
                  <!-- Read-only attribute strip -->
                  <div class="grid grid-cols-7 gap-1.5 text-center">
                    ${ABILITY_LABELS.map(
                      (lbl, i) => `
                      <div class="rounded bg-slate-950 border border-slate-800 py-1">
                        <div class="text-[9px] text-slate-400">${lbl}</div>
                        <div class="text-xs font-black text-slate-100">${selectedChar.abilities[i]}</div>
                      </div>`
                    ).join('')}
                  </div>`
                  }

                  <div class="flex flex-wrap items-center gap-2 pt-1">
                    <button id="mod-save" type="button" class="px-4 py-2 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-black tracking-wider uppercase shadow-md shadow-amber-500/20 cursor-pointer">
                      SAVE CHANGES
                    </button>
                    <button id="mod-auto-icon" type="button" class="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-[11px] font-bold text-sky-200 cursor-pointer">
                      AUTO-MATCH ICON
                    </button>
                    <button id="mod-export-who" type="button" title="Export single operative dossier (.who.json)" class="px-3 py-2 rounded-lg bg-sky-950/80 hover:bg-sky-900 border border-sky-400/60 text-[11px] font-bold text-sky-200 uppercase cursor-pointer">
                      EXPORT .WHO
                    </button>
                  </div>
                </div>
              </div>

              <!-- 0..35 Portrait / Icon Picker -->
              <div class="rounded-lg bg-slate-950/85 border border-amber-400/30 p-3 space-y-2">
                <div class="flex items-center justify-between gap-2">
                  <span class="text-xs font-bold text-amber-300 uppercase">PORTRAIT &amp; COMBAT ICON (00–35)</span>
                  <span class="text-[10px] text-slate-400">Live OVA portrait + pixel sprite preview</span>
                </div>
                ${renderIconGrid(editIconId)}
              </div>

              <!-- 2-Step Purge / Dismiss Operative Section -->
              <div class="rounded-xl bg-rose-950/25 border border-rose-500/40 p-3.5 space-y-2.5">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div class="text-xs font-bold text-rose-300 uppercase">PURGE / DISMISS OPERATIVE</div>
                    <div class="text-[11px] text-slate-400">
                      ${
                        playerCount <= 1
                          ? 'Protected: At least 1 active player operative must remain in the squad.'
                          : 'Permanently remove this operative from the active NEO squad to free a slot.'
                      }
                    </div>
                  </div>
                  ${
                    purgeStep === 0
                      ? `<button id="purge-start" type="button" ${
                          playerCount <= 1 ? 'disabled' : ''
                        } class="px-3.5 py-1.5 rounded-lg border text-xs font-bold uppercase transition ${
                          playerCount <= 1
                            ? 'bg-slate-900 border-slate-800 text-slate-500 cursor-not-allowed'
                            : 'bg-rose-950/80 hover:bg-rose-800 border-rose-400/70 text-rose-200 cursor-pointer'
                        }">DISMISS / PURGE</button>`
                      : ''
                  }
                </div>

                ${
                  purgeStep === 1
                    ? `
                  <div class="rounded-lg bg-slate-950/90 border border-amber-400/60 p-3 flex flex-wrap items-center justify-between gap-3">
                    <div id="purge-warn-1" class="text-xs text-amber-200">
                      <span class="font-black text-amber-300">CONFIRM (1/2):</span> Drop <span class="font-bold text-white">${escapeHtml(selectedChar.name)}</span> from the active roster permanently? Unstashed gear on this operative will be lost.
                    </div>
                    <div class="flex items-center gap-2 shrink-0">
                      <button id="purge-step1-next" type="button" aria-describedby="purge-warn-1" class="px-3 py-1.5 rounded-lg bg-rose-600/80 hover:bg-rose-500 text-white text-xs font-bold cursor-pointer">
                        YES, CONTINUE (1/2)
                      </button>
                      <button id="purge-cancel" type="button" class="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-200 text-xs font-bold cursor-pointer">
                        CANCEL
                      </button>
                    </div>
                  </div>`
                    : purgeStep === 2
                    ? `
                  <div class="rounded-lg bg-rose-950/80 border-2 border-rose-400 p-3 flex flex-wrap items-center justify-between gap-3">
                    <div id="purge-warn-2" class="text-xs text-rose-100">
                      <span class="font-black text-rose-300">FINAL CONFIRMATION (2/2):</span> Are you absolutely sure you want to permanently purge <span class="font-bold text-white">${escapeHtml(selectedChar.name)}</span> from active service?
                    </div>
                    <div class="flex items-center gap-2 shrink-0">
                      <button id="purge-confirm-final" type="button" aria-describedby="purge-warn-2" class="px-3.5 py-1.5 rounded-lg bg-rose-500 hover:bg-rose-400 text-slate-950 text-xs font-black uppercase cursor-pointer">
                        PURGE PERMANENTLY
                      </button>
                      <button id="purge-cancel" type="button" class="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-200 text-xs font-bold cursor-pointer">
                        CANCEL
                      </button>
                    </div>
                  </div>`
                    : ''
                }
              </div>`
                : activeMode === 'recruit' && openSlots <= 0
                ? `
              <div class="rounded-xl bg-slate-950/90 border border-amber-400/40 p-6 text-center space-y-3">
                <div class="text-sm font-black text-amber-300 uppercase">ACTIVE SQUAD AT FULL CAPACITY (6/6)</div>
                <p class="text-xs text-slate-300 max-w-md mx-auto leading-relaxed">
                  All 6 player operative slots are currently assigned. Switch to <span class="text-sky-300 font-bold">MODIFY / PURGE</span> to dismiss an operative before enlisting a replacement.
                </p>
                <button data-roster-mode="modify" type="button" class="px-4 py-2 rounded-lg bg-sky-500/25 hover:bg-sky-500/40 border border-sky-400 text-sky-200 text-xs font-bold cursor-pointer">
                  RETURN TO MODIFY / PURGE
                </button>
              </div>`
                : `
              <!-- RECRUIT NEW OPERATIVE -->
              <div class="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-emerald-950/40 border border-emerald-400/40 px-3.5 py-2">
                <div>
                  <div class="text-xs font-bold text-emerald-200">NEW NEO RECRUITMENT BRIEF</div>
                  <div class="text-[11px] font-black text-amber-300">JOINS AT SQUAD AVG LEVEL: LV ${avgLevel}</div>
                </div>
                <button id="rec-import-who" type="button" title="Import an exported operative (.who.json)" class="px-3 py-1.5 rounded-lg bg-sky-950/85 hover:bg-sky-900 border border-sky-400/70 text-[11px] font-black text-sky-200 tracking-wider uppercase cursor-pointer">
                  IMPORT .WHO
                </button>
              </div>

              <div class="flex flex-wrap items-start gap-4">
                <!-- Live Preview -->
                <div class="flex flex-col items-center gap-2 shrink-0">
                  <div class="w-32 h-32 rounded-xl overflow-hidden border-2 border-emerald-400 shadow-lg shadow-emerald-500/15">
                    ${renderCharacterPortraitSvg(recruitPreview)}
                  </div>
                  <div class="flex items-center gap-2">
                    <div class="w-12 h-12 rounded bg-slate-950 border border-amber-400/50 flex items-center justify-center p-1">
                      <img src="${getIconUrl(recruitIconId, 'ready')}" alt="Ready sprite" class="w-10 h-10 object-contain" style="image-rendering:pixelated" />
                    </div>
                    <div class="w-12 h-12 rounded bg-slate-950 border border-rose-400/50 flex items-center justify-center p-1">
                      <img src="${getIconUrl(recruitIconId, 'action')}" alt="Action sprite" class="w-10 h-10 object-contain" style="image-rendering:pixelated" />
                    </div>
                  </div>
                  <div class="text-[10px] text-emerald-300 text-center max-w-[136px] truncate">
                    #${String(recruitIconId).padStart(2, '0')} ${escapeHtml(activeIconLabel)}
                  </div>
                </div>

                <!-- Recruit Fields -->
                <div class="flex-1 min-w-[240px] grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label class="block">
                    <span class="text-[11px] text-sky-300 uppercase">Callsign / Name (max 15)</span>
                    <input
                      id="rec-name"
                      type="text"
                      maxlength="15"
                      value="${escapeHtml(recruitName)}"
                      class="mt-1 w-full rounded-lg bg-slate-950 border border-slate-700 focus:border-emerald-400 px-3 py-1.5 text-sm text-white outline-none"
                    />
                  </label>
                  <label class="block">
                    <span class="text-[11px] text-sky-300 uppercase">Gender</span>
                    <select
                      id="rec-gender"
                      class="mt-1 w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-1.5 text-sm text-white"
                    >
                      <option value="female" ${recruitGender === 'female' ? 'selected' : ''}>Female</option>
                      <option value="male" ${recruitGender === 'male' ? 'selected' : ''}>Male</option>
                    </select>
                  </label>
                  <label class="block">
                    <span class="text-[11px] text-sky-300 uppercase">Race</span>
                    <select
                      id="rec-race"
                      class="mt-1 w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-1.5 text-sm text-white"
                    >
                      ${playableRaces
                        .map(
                          (r) =>
                            `<option value="${r.id}" ${r.id === recruitRace.id ? 'selected' : ''}>${escapeHtml(r.name)} (Move ${r.baseMove})</option>`
                        )
                        .join('')}
                    </select>
                  </label>
                  <label class="block">
                    <span class="text-[11px] text-sky-300 uppercase">Career</span>
                    <select
                      id="rec-career"
                      class="mt-1 w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-1.5 text-sm text-white"
                    >
                      ${allowedCareers
                        .map(
                          (c) =>
                            `<option value="${c.id}" ${c.id === recruitCareer.id ? 'selected' : ''}>${escapeHtml(c.name)} (d${c.hitDie} HP)</option>`
                        )
                        .join('')}
                    </select>
                  </label>
                  ${
                    recruitCareer.id === 3
                      ? `
                    <label class="block sm:col-span-2">
                      <span class="text-[11px] text-amber-300 uppercase">Warrior Weapon Specialization (+1 Hit / +1 Dmg)</span>
                      <select
                        id="rec-wpn-spec"
                        class="mt-1 w-full rounded-lg bg-slate-950 border border-amber-400/50 px-3 py-1.5 text-xs text-amber-200"
                      >
                        ${weaponChoices
                          .map(
                            (w) =>
                              `<option value="${w.itemType}" ${w.itemType === recruitWeaponSpec ? 'selected' : ''}>${escapeHtml(w.name)}</option>`
                          )
                          .join('')}
                      </select>
                    </label>`
                      : ''
                  }
                </div>
              </div>

              <!-- Ability Scores + Reroll -->
              <div class="rounded-lg bg-slate-950/80 border border-slate-800 p-3 space-y-2">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <span class="text-xs font-bold text-amber-300 uppercase">ATTRIBUTES (BEST OF SIX 3D6 + RACE ADJ)</span>
                  <div class="flex items-center gap-2">
                    <button id="rec-auto-icon" type="button" class="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-600 text-[10px] font-bold text-sky-200 cursor-pointer">
                      AUTO-MATCH ICON
                    </button>
                    <button id="rec-reroll" type="button" class="px-3 py-1 rounded bg-sky-900/75 hover:bg-sky-800 border border-sky-400/60 text-[11px] font-bold text-sky-200 cursor-pointer">
                      🎲 REROLL STATS
                    </button>
                  </div>
                </div>
                <div class="grid grid-cols-7 gap-1.5 text-center">
                  ${ABILITY_LABELS.map(
                    (lbl, i) => `
                    <div class="rounded bg-slate-900 border border-slate-700/80 py-1.5">
                      <div class="text-[10px] text-slate-400">${lbl}</div>
                      <div class="text-base font-black text-white">${recruitAbilities[i]}</div>
                    </div>`
                  ).join('')}
                </div>
              </div>

              <!-- 0..35 Portrait / Icon Picker -->
              <div class="rounded-lg bg-slate-950/85 border border-emerald-400/30 p-3 space-y-2">
                <div class="flex items-center justify-between gap-2">
                  <span class="text-xs font-bold text-emerald-300 uppercase">SELECT PORTRAIT &amp; ICON (00–35)</span>
                  <span class="text-[10px] text-slate-400">Starting gear &amp; Field Med-Kit included</span>
                </div>
                ${renderIconGrid(recruitIconId)}
              </div>

              <div class="flex flex-wrap items-center justify-end gap-2 pt-1">
                <button id="rec-enlist" type="button" class="px-5 py-2.5 rounded-lg bg-emerald-400 hover:bg-emerald-300 text-slate-950 text-xs font-black tracking-wider uppercase shadow-lg shadow-emerald-500/25 cursor-pointer">
                  + ENLIST OPERATIVE AT LV ${avgLevel}
                </button>
              </div>`
            }
          </section>
        </div>
      </div>
    `;

    // Wire Header & Mode Controls
    dlg.querySelector('#roster-close')?.addEventListener('click', () => dlg.close());

    dlg.querySelectorAll<HTMLButtonElement>('[data-roster-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextMode = btn.dataset.rosterMode === 'recruit' ? 'recruit' : 'modify';
        activeMode = nextMode;
        purgeStep = 0;
        feedbackBanner = '';
        if (activeMode === 'modify') loadEditDraftFromSelected();
        render();
      });
    });

    dlg.querySelectorAll<HTMLButtonElement>('[data-select-char]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.selectChar);
        if (!Number.isInteger(idx) || idx < 0 || idx >= party.length) return;
        if (!isPlayerOperative(party[idx])) return;
        selectedIdx = idx;
        activeMode = 'modify';
        feedbackBanner = '';
        loadEditDraftFromSelected();
        render();
      });
    });

    dlg.querySelectorAll<HTMLButtonElement>('[data-open-recruit-slot]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeMode = 'recruit';
        purgeStep = 0;
        feedbackBanner = '';
        render();
      });
    });

    // Wire Icon Grid (shared between Modify and Recruit)
    dlg.querySelectorAll<HTMLButtonElement>('[data-pick-icon]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const iconId = Number(btn.dataset.pickIcon);
        if (!Number.isInteger(iconId) || iconId < 0 || iconId > 35) return;
        if (activeMode === 'modify') {
          editIconId = iconId;
        } else {
          recruitIconId = iconId;
        }
        render();
      });
    });

    if (activeMode === 'modify' && selectedChar) {
      const modNameInput = dlg.querySelector<HTMLInputElement>('#mod-name');
      modNameInput?.addEventListener('input', () => {
        editName = modNameInput.value;
      });

      const modGenderSelect = dlg.querySelector<HTMLSelectElement>('#mod-gender');
      modGenderSelect?.addEventListener('change', () => {
        editGender = modGenderSelect.value === 'male' ? 'male' : 'female';
        render();
      });

      dlg.querySelector('#mod-auto-icon')?.addEventListener('click', () => {
        editIconId = getDefaultIconId(selectedChar.raceId, editGender, selectedChar.careerId);
        render();
      });

      dlg.querySelector('#mod-export-who')?.addEventListener('click', () => {
        exportCharacterToWhoFile(selectedChar);
        const filename = `${sanitizeWhoFileStem(selectedChar.name)}.who.json`;
        const msg = `Exported ${selectedChar.name} dossier to ${filename}.`;
        feedbackTone = 'ok';
        feedbackBanner = msg;
        cb.onLog(msg, 'info');
        cb.onToast(`EXPORTED: ${filename}`);
        render();
      });

      if (canZeroXpTune && zeroXpHpBounds) {
        dlg.querySelectorAll<HTMLButtonElement>('[data-tune-stat]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const statIdx = Number(btn.dataset.tuneStat);
            const delta = Number(btn.dataset.tuneDelta);
            if (!Number.isInteger(statIdx) || statIdx < 0 || statIdx > 6 || !Number.isInteger(delta)) return;
            const bounds = getAbilityModifyBounds(selectedRace, selectedCareer, statIdx);
            editAbilities[statIdx] = clamp(editAbilities[statIdx] + delta, bounds.min, bounds.max);
            if (statIdx === 2) {
              const nextHpBounds = getZeroXpHpBounds(
                bundle.rules,
                selectedCareer,
                editAbilities[2],
                selectedChar.level
              );
              editHpMax = clamp(editHpMax, nextHpBounds.min, nextHpBounds.max);
            }
            render();
          });
        });

        dlg.querySelector('#mod-hp-dec')?.addEventListener('click', () => {
          editHpMax = clamp(editHpMax - 1, zeroXpHpBounds.min, zeroXpHpBounds.max);
          render();
        });

        dlg.querySelector('#mod-hp-inc')?.addEventListener('click', () => {
          editHpMax = clamp(editHpMax + 1, zeroXpHpBounds.min, zeroXpHpBounds.max);
          render();
        });

        dlg.querySelector('#mod-hp-max')?.addEventListener('click', () => {
          editHpMax = zeroXpHpBounds.max;
          render();
        });

        dlg.querySelector('#mod-tune-reset')?.addEventListener('click', () => {
          editAbilities = [
            selectedChar.abilities[0],
            selectedChar.abilities[1],
            selectedChar.abilities[2],
            selectedChar.abilities[3],
            selectedChar.abilities[4],
            selectedChar.abilities[5],
            selectedChar.abilities[6],
          ];
          editHpMax = Math.max(1, Math.trunc(selectedChar.hpMax));
          render();
        });
      }

      dlg.querySelector('#mod-save')?.addEventListener('click', () => {
        const cleanName = sanitizeCharacterName(editName);
        if (!cleanName) {
          cb.onToast('Callsign cannot be empty.');
          return;
        }
        const prevName = selectedChar.name;
        selectedChar.name = cleanName;
        selectedChar.gender = editGender;
        selectedChar.iconId = editIconId;
        selectedChar.portraitId =
          selectedChar.raceId === 5 && editGender === 'female' && editIconId === 17 ? 36 : editIconId;
        selectedChar.portraitTheme = getPresetForIcon(editIconId);
        editName = cleanName;

        let tunedNote = '';
        if (isZeroXpTunable(selectedChar, bundle.rules)) {
          const clampedAbilities = editAbilities.map((val, idx) => {
            const bounds = getAbilityModifyBounds(selectedRace, selectedCareer, idx);
            return clamp(Math.trunc(val), bounds.min, bounds.max);
          }) as [number, number, number, number, number, number, number];
          const hpBounds = getZeroXpHpBounds(
            bundle.rules,
            selectedCareer,
            clampedAbilities[2],
            selectedChar.level
          );
          const nextHp = clamp(Math.trunc(editHpMax), hpBounds.min, hpBounds.max);
          selectedChar.abilities = clampedAbilities;
          selectedChar.hpMax = nextHp;
          selectedChar.hpCurrent = nextHp;
          if (selectedRace) {
            selectedChar.saves = computeSaves(bundle.rules, selectedRace, selectedChar.level);
          }
          editAbilities = [...clampedAbilities];
          editHpMax = nextHp;
          tunedNote = ` • Attributes & Max HP (${nextHp}) tuned`;
        }

        const msg =
          prevName !== cleanName
            ? `Personnel updated: ${prevName} redesignated as ${cleanName} (Portrait #${String(editIconId).padStart(2, '0')})${tunedNote}.`
            : `Personnel updated: ${cleanName} dossier & portrait #${String(editIconId).padStart(2, '0')} saved${tunedNote}.`;
        feedbackTone = 'ok';
        feedbackBanner = msg;
        cb.onLog(msg, 'info');
        cb.onToast(`ROSTER: ${cleanName} updated!`);
        cb.onUpdated();
        render();
      });

      dlg.querySelector('#purge-start')?.addEventListener('click', () => {
        if (playerCount <= 1) return;
        purgeStep = 1;
        render();
      });

      dlg.querySelector('#purge-step1-next')?.addEventListener('click', () => {
        if (playerCount <= 1) return;
        purgeStep = 2;
        render();
      });

      dlg.querySelector('#purge-cancel')?.addEventListener('click', () => {
        purgeStep = 0;
        render();
      });

      dlg.querySelector('#purge-confirm-final')?.addEventListener('click', () => {
        const currentPlayers = party.filter(isPlayerOperative).length;
        if (currentPlayers <= 1) {
          cb.onToast('Cannot purge the final active operative.');
          purgeStep = 0;
          render();
          return;
        }
        const removed = party[selectedIdx];
        if (!removed || !isPlayerOperative(removed)) return;
        party.splice(selectedIdx, 1);
        purgeStep = 0;
        const nextPlayerIdx = party.findIndex(isPlayerOperative);
        selectedIdx = nextPlayerIdx >= 0 ? nextPlayerIdx : 0;
        loadEditDraftFromSelected();

        const msg = `Personnel purged: ${removed.name} dismissed from active NEO squad service.`;
        feedbackTone = 'ok';
        feedbackBanner = msg;
        cb.onLog(msg, 'hazard');
        cb.onToast(`ROSTER: ${removed.name} purged.`);
        cb.onUpdated();
        render();
      });
    } else if (activeMode === 'recruit' && openSlots > 0) {
      const recNameInput = dlg.querySelector<HTMLInputElement>('#rec-name');
      recNameInput?.addEventListener('input', () => {
        recruitName = recNameInput.value;
      });

      const recGenderSelect = dlg.querySelector<HTMLSelectElement>('#rec-gender');
      recGenderSelect?.addEventListener('change', () => {
        recruitGender = recGenderSelect.value === 'male' ? 'male' : 'female';
        recruitIconId = getDefaultIconId(recruitRaceId, recruitGender, recruitCareerId);
        render();
      });

      const recRaceSelect = dlg.querySelector<HTMLSelectElement>('#rec-race');
      recRaceSelect?.addEventListener('change', () => {
        recruitRaceId = Number(recRaceSelect.value) || defaultRace.id;
        const race = playableRaces.find((r) => r.id === recruitRaceId) ?? defaultRace;
        if (!race.allowedCareers.includes(recruitCareerId)) {
          recruitCareerId = race.allowedCareers[0] ?? defaultCareer.id;
        }
        const career =
          bundle.rules.careers.find((c) => c.id === recruitCareerId) ?? defaultCareer;
        recruitAbilities = rollAbilityScores(race, career);
        recruitIconId = getDefaultIconId(race.id, recruitGender, career.id);
        render();
      });

      const recCareerSelect = dlg.querySelector<HTMLSelectElement>('#rec-career');
      recCareerSelect?.addEventListener('change', () => {
        recruitCareerId = Number(recCareerSelect.value) || defaultCareer.id;
        const race = playableRaces.find((r) => r.id === recruitRaceId) ?? defaultRace;
        const career =
          bundle.rules.careers.find((c) => c.id === recruitCareerId) ?? defaultCareer;
        recruitAbilities = rollAbilityScores(race, career);
        recruitIconId = getDefaultIconId(race.id, recruitGender, career.id);
        render();
      });

      const recWpnSelect = dlg.querySelector<HTMLSelectElement>('#rec-wpn-spec');
      recWpnSelect?.addEventListener('change', () => {
        recruitWeaponSpec = Number(recWpnSelect.value) || 7;
      });

      dlg.querySelector('#rec-auto-icon')?.addEventListener('click', () => {
        recruitIconId = getDefaultIconId(recruitRaceId, recruitGender, recruitCareerId);
        render();
      });

      dlg.querySelector('#rec-reroll')?.addEventListener('click', () => {
        const race = playableRaces.find((r) => r.id === recruitRaceId) ?? defaultRace;
        const career =
          bundle.rules.careers.find((c) => c.id === recruitCareerId) ?? defaultCareer;
        recruitAbilities = rollAbilityScores(race, career);
        render();
      });

      dlg.querySelector('#rec-import-who')?.addEventListener('click', () => {
        const currentPlayers = party.filter(isPlayerOperative).length;
        if (currentPlayers >= MAX_PLAYER_OPERATIVES) {
          cb.onToast('Active squad is already full (6/6).');
          render();
          return;
        }
        promptImportWhoCharacterFile(
          (imported) => {
            if (party.filter(isPlayerOperative).length >= MAX_PLAYER_OPERATIVES) {
              cb.onToast('Active squad is already full (6/6).');
              render();
              return;
            }
            const impRace = bundle.rules.races.find((r) => r.id === imported.raceId);
            const impCareer = bundle.rules.careers.find((c) => c.id === imported.careerId);
            if (!impRace || !impCareer) {
              const errMsg = 'Imported .WHO file references an unknown race or career ID.';
              feedbackTone = 'error';
              feedbackBanner = errMsg;
              cb.onLog(errMsg, 'hazard');
              cb.onToast(errMsg);
              render();
              return;
            }
            if (imported.saves.length !== 8) {
              imported.saves = computeSaves(bundle.rules, impRace, imported.level);
            }
            const firstNpcIdx = party.findIndex((c) => !isPlayerOperative(c));
            const insertIdx = firstNpcIdx >= 0 ? firstNpcIdx : party.length;
            party.splice(insertIdx, 0, imported);

            const msg = `Imported .WHO operative ${imported.name} (${impRace.name} ${impCareer.name}, LV ${imported.level}, HP ${imported.hpCurrent}/${imported.hpMax}) into NEO squad!`;
            feedbackTone = 'ok';
            feedbackBanner = msg;
            cb.onLog(msg, 'victory');
            cb.onToast(`IMPORTED: ${imported.name} joined the squad!`);
            cb.onUpdated();

            if (party.filter(isPlayerOperative).length >= MAX_PLAYER_OPERATIVES) {
              selectedIdx = insertIdx;
              activeMode = 'modify';
              loadEditDraftFromSelected();
            } else {
              resetRecruitDraft();
            }
            render();
          },
          (errMsg) => {
            feedbackTone = 'error';
            feedbackBanner = errMsg;
            cb.onLog(errMsg, 'hazard');
            cb.onToast(errMsg);
            render();
          }
        );
      });

      dlg.querySelector('#rec-enlist')?.addEventListener('click', () => {
        const currentPlayers = party.filter(isPlayerOperative).length;
        if (currentPlayers >= MAX_PLAYER_OPERATIVES) {
          cb.onToast('Active squad is already full (6/6).');
          render();
          return;
        }
        const cleanName = sanitizeCharacterName(recruitName);
        if (!cleanName) {
          cb.onToast('Enter a valid callsign for the new recruit.');
          return;
        }

        const race = playableRaces.find((r) => r.id === recruitRaceId) ?? defaultRace;
        const career =
          bundle.rules.careers.find((c) => c.id === recruitCareerId) ?? defaultCareer;
        const targetLevel = getSquadAverageLevel(party);

        const recruit = createNewCharacter(bundle.rules, bundle.items, {
          name: cleanName,
          gender: recruitGender,
          raceId: race.id,
          careerId: career.id,
          abilities: [...recruitAbilities],
          iconId: recruitIconId,
          portraitIndex: recruitIconId,
          weaponSpec: recruitWeaponSpec,
        });

        while (recruit.level < targetLevel) {
          levelUpCharacter(bundle, recruit);
        }
        recruit.saves = computeSaves(bundle.rules, race, recruit.level);
        if (recruit.level > 2) {
          const prevThreshold = xpNeededForNextLevel(recruit.level - 1, bundle.rules, recruit.careerId);
          const nextThreshold = xpNeededForNextLevel(recruit.level, bundle.rules, recruit.careerId);
          recruit.xp = Math.min(nextThreshold - 1, Math.max(recruit.xp, prevThreshold));
        }

        // Insert before any trailing NPC companions so player operatives remain grouped first
        const firstNpcIdx = party.findIndex((c) => !isPlayerOperative(c));
        const insertIdx = firstNpcIdx >= 0 ? firstNpcIdx : party.length;
        party.splice(insertIdx, 0, recruit);

        const msg = `Recruited ${recruit.name} (${race.name} ${career.name}, LV ${recruit.level}, HP ${recruit.hpMax}) into NEO squad!`;
        feedbackTone = 'ok';
        feedbackBanner = msg;
        cb.onLog(msg, 'victory');
        cb.onToast(`RECRUITED: ${recruit.name} (LV ${recruit.level}) joined the squad!`);
        cb.onUpdated();

        if (party.filter(isPlayerOperative).length >= MAX_PLAYER_OPERATIVES) {
          selectedIdx = insertIdx;
          activeMode = 'modify';
          loadEditDraftFromSelected();
        } else {
          resetRecruitDraft();
        }
        render();
      });
    }
  };

  render();
  document.body.appendChild(dlg);
  dlg.showModal();
}
