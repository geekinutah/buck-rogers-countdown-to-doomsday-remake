import type { BuckRogersAudioEngine } from '../audio/synthEngine';
import type { Character, CutsceneEntry, RulesData } from '../engine/types';
import { hdAssetUrl } from '../engine/assetUrl';
import type { MedicalPhaseReport } from '../engine/combatEngine';
import { canCharacterLevelUp } from '../engine/campaignState';
import { renderCharacterPortraitSvg } from '../ui/portraitCanvas';

export interface CombatVictorySummary {
  xpTotal: number;
  xpEach: number;
  credits: number;
  itemCount: number;
  medicalReport?: MedicalPhaseReport;
  headerTag?: string;
  subtitle?: string;
  buttonLabel?: string;
}

export class CutscenePlayer {
  private dialog: HTMLDialogElement;
  private electricRaf: number | null = null;
  private onCloseCb: (() => void) | null = null;

  constructor(private audio: BuckRogersAudioEngine) {
    this.dialog = document.createElement('dialog');
    this.dialog.id = 'cutscene-dialog';
    this.dialog.className = 'ova-dialog';
    this.dialog.setAttribute('aria-labelledby', 'cutscene-dialog-title');
    this.dialog.addEventListener('close', () => {
      this.cleanup();
      this.dialog.returnValue = '';
      this.onCloseCb?.();
      this.onCloseCb = null;
    });
    document.body.appendChild(this.dialog);
  }

  private cleanup(): void {
    if (this.electricRaf !== null) {
      cancelAnimationFrame(this.electricRaf);
      this.electricRaf = null;
    }
    this.audio.setCutsceneDucking(false);
  }

  public playCutscene(
    entry: CutsceneEntry,
    party: Character[],
    rules: RulesData,
    onClose?: () => void
  ): void {
    this.cleanup();
    this.onCloseCb = onClose ?? null;

    if (entry.id === 'CS_CAMPAIGN_VICTORY_SQUAD' || entry.party_staging_choice === 'in_engine_2x3_victory_grid') {
      this.playElectrifiedVictory(entry, party, rules);
      return;
    }

    this.audio.setCutsceneDucking(true);
    const mp4Url = hdAssetUrl(entry.output_file);
    const maybeStill = (entry as unknown as { start_frame_still?: string }).start_frame_still;
    const stillUrl =
      maybeStill && maybeStill.startsWith('public/')
        ? hdAssetUrl(maybeStill)
        : entry.ingredients.includes('contrib/Wilma-Deering.jpeg')
        ? '/ref/Wilma-Deering.jpeg'
        : '/ref/art-style-dossier.jpg';
    const isLipSync = Boolean((entry as unknown as { lip_sync?: boolean }).lip_sync);
    const cleanTitle = entry.title.replace(/^Dataset\s+\d+\s+/i, '');

    this.dialog.innerHTML = `
      <div class="relative bg-slate-950 border-2 border-amber-400/80 rounded-lg overflow-hidden shadow-2xl w-[min(92vw,860px)] text-slate-100">
        <div class="flex items-center justify-between px-4 py-2.5 bg-slate-900/95 border-b border-amber-400/40">
          <div>
            <div class="text-[11px] font-mono tracking-widest text-sky-400 uppercase">NEO TACTICAL FEED</div>
            <h1 id="cutscene-dialog-title" class="text-base font-bold text-amber-300 tracking-wide">${cleanTitle}</h1>
          </div>
          <form method="dialog">
            <button value="close" autofocus class="px-3.5 py-1.5 rounded bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-mono font-bold transition cursor-pointer">
              CONTINUE [ENTER]
            </button>
          </form>
        </div>

        <div class="relative aspect-video bg-black flex items-center justify-center overflow-hidden">
          <video id="cs-video" class="w-full h-full object-cover hidden pointer-events-none" autoplay playsinline></video>
          <div id="cs-fallback" class="relative w-full h-full flex flex-col justify-end p-6 bg-cover bg-center" style="background-image: linear-gradient(180deg, rgba(4,9,24,0.18) 0%, rgba(4,9,24,0.88) 82%), url('${stillUrl}');">
            <div class="text-xs font-mono tracking-[0.22em] text-sky-300 uppercase mb-1">
              25TH-CENTURY ARCHIVE STILL
            </div>
            <div class="text-lg font-black italic text-amber-200 drop-shadow">${cleanTitle}</div>
          </div>
        </div>
      </div>
    `;

    const isTitleMovie = entry.id === 'CS_INTRO_TITLE' || entry.id === 'CS_TITLE_DOCKED_LOOP';
    const video = this.dialog.querySelector<HTMLVideoElement>('#cs-video');
    const fallback = this.dialog.querySelector<HTMLElement>('#cs-fallback');
    if (video && fallback) {
      video.controls = false;
      if (isTitleMovie || !isLipSync) {
        video.muted = true;
        this.audio.setCutsceneDucking(false);
      } else {
        video.muted = false;
      }
      fetch(mp4Url, { method: 'HEAD' })
        .then((res) => {
          const ct = res.headers.get('content-type') || '';
          if (res.ok && (ct.includes('video') || ct.includes('octet-stream'))) {
            video.src = mp4Url;
            video.classList.remove('hidden');
            fallback.classList.add('hidden');
            video.play().catch(() => {});
          }
        })
        .catch(() => {});
    }

    if (!this.dialog.open) this.dialog.showModal();
  }

  public playCombatVictory(
    party: Character[],
    rules: RulesData,
    summary: CombatVictorySummary,
    onClose?: () => void
  ): void {
    this.cleanup();
    this.onCloseCb = onClose ?? null;
    const syntheticEntry = {
      id: summary.headerTag ?? 'TACTICAL COMBAT VICTORY',
      title: 'SQUAD VICTORY',
      type: 'involves_party' as const,
      output_file: '',
      ingredients: [],
      duration_sec: 0,
      flow_prompt: '',
      trigger: {},
    } as unknown as CutsceneEntry;
    this.playElectrifiedVictory(syntheticEntry, party, rules, summary);
  }

  // User-requested Victory Sequence:
  // Actual party members in a 2x3 portrait grid animating in with staggered transitions,
  // electrified plasma border canvas, and pulsing glowing "VICTORY" title!
  public playElectrifiedVictory(
    entry: CutsceneEntry,
    party: Character[],
    rules: RulesData,
    summary?: CombatVictorySummary
  ): void {
    if (this.audio.getMode() === 'remaster') {
      this.audio.setCutsceneDucking(false);
      this.audio.playTrack('OST_VICTORY');
    } else {
      this.audio.setCutsceneDucking(true);
      this.audio.playVictoryFanfare();
    }

    const slots: Array<Character | null> = Array.from({ length: 6 }, (_, i) => party[i] ?? null);

    const cardsHtml = slots
      .map((ch, idx) => {
        const delayMs = 110 + idx * 105;
        if (!ch) {
          return `
            <div class="victory-card rounded-lg border border-sky-400/25 bg-slate-900/50 p-3 flex flex-col items-center justify-center min-h-[152px]" style="--card-delay:${delayMs}ms">
              <div class="text-xs font-mono text-slate-500 uppercase">RESERVE SLOT ${idx + 1}</div>
            </div>
          `;
        }
        const race = rules.races.find((r) => r.id === ch.raceId)?.name ?? 'Terran';
        const career = rules.careers.find((c) => c.id === ch.careerId)?.name ?? 'Operative';
        const survived = ch.status !== 'Dead';
        const lvlUp = canCharacterLevelUp(ch);
        const healedHp = summary?.medicalReport?.healedByUid[ch.uid] ?? 0;
        return `
          <div class="victory-card rounded-lg border-2 ${
            lvlUp ? 'border-emerald-400/90' : 'border-amber-400/75'
          } bg-slate-900/90 p-2.5 flex flex-col items-center shadow-lg shadow-sky-500/20" style="--card-delay:${delayMs}ms">
            <div class="w-24 h-24 rounded overflow-hidden border border-sky-300/70 shadow-inner mb-2">
              ${renderCharacterPortraitSvg(ch)}
            </div>
            <div class="text-sm font-bold text-amber-200 tracking-wide truncate max-w-full">${ch.name}</div>
            <div class="text-[10px] font-mono text-sky-300 uppercase tracking-wider">${race} • ${career}</div>
            <div class="text-[10px] font-mono text-emerald-400 mt-0.5">LVL ${ch.level} • HP ${ch.hpCurrent}/${ch.hpMax}${
          healedHp > 0 ? ` <span class="text-cyan-300 font-bold">(+${healedHp})</span>` : ''
        }</div>
            ${
              summary
                ? `<div class="mt-1 text-[10px] font-mono font-bold ${
                    lvlUp ? 'text-emerald-300' : survived ? 'text-amber-300' : 'text-rose-400'
                  }">${
                    survived
                      ? `+${summary.xpEach} XP${lvlUp ? ' • ★ TRAIN!' : ''}`
                      : 'INCAPACITATED'
                  }</div>`
                : ''
            }
          </div>
        `;
      })
      .join('');

    const hasBooty = Boolean(summary && (summary.credits > 0 || summary.itemCount > 0));
    const headerTag = summary?.headerTag ?? `NEO SPECIAL OPERATIONS // ${entry.id}`;
    const subtitle =
      summary?.subtitle ??
      (summary
        ? `THE PARTY HAS WON! Each surviving member earns +${summary.xpEach} XP.`
        : 'MISSION ACCOMPLISHED — SQUAD ROSTER COMMENDATION');
    const btnLabel =
      summary?.buttonLabel ??
      (summary
        ? hasBooty
          ? 'CLAIM BOOTY & LOOT [ENTER]'
          : 'CONTINUE EXPLORING [ENTER]'
        : 'CONTINUE CAMPAIGN [ESC]');

    this.dialog.innerHTML = `
      <div id="victory-stage" class="relative bg-slate-950 rounded-xl overflow-hidden w-[min(94vw,840px)] p-6 text-slate-100">
        <!-- Animated Electrified Border Canvas -->
        <canvas id="victory-electric-canvas" class="pointer-events-none absolute inset-0 w-full h-full z-20"></canvas>

        <!-- Glowing VICTORY Header -->
        <div class="relative z-10 text-center mb-4">
          <div class="text-[11px] font-mono tracking-[0.35em] text-sky-300 uppercase mb-1">
            ${headerTag}
          </div>
          <h1 id="cutscene-dialog-title" class="victory-glow-title text-5xl sm:text-6xl font-black italic tracking-[0.18em] text-amber-300 uppercase select-none">
            VICTORY
          </h1>
          <div class="text-xs font-mono text-amber-100/90 tracking-wider mt-1">
            ${subtitle}
          </div>
          ${
            summary
              ? `<div class="mt-2 inline-flex flex-wrap items-center justify-center gap-3 px-4 py-1 rounded-full bg-slate-900/90 border border-sky-400/50 text-[11px] font-mono">
                  <span class="text-emerald-300 font-bold">TOTAL XP: +${summary.xpTotal}</span>
                  <span class="text-slate-600">•</span>
                  <span class="text-amber-300 font-bold">BOOTY: ${summary.credits} CR</span>
                  <span class="text-slate-600">•</span>
                  <span class="text-sky-300 font-bold">${summary.itemCount} SALVAGED ${summary.itemCount === 1 ? 'ITEM' : 'ITEMS'}</span>
                </div>`
              : ''
          }
        </div>

        <!-- 2x3 Actual Party Portrait Grid -->
        <div class="relative z-10 grid grid-cols-3 gap-3.5 max-w-[680px] mx-auto">
          ${cardsHtml}
        </div>

        ${
          summary?.medicalReport && summary.medicalReport.hadInjuries
            ? `<div class="relative z-10 mt-4 max-w-[680px] mx-auto rounded-lg bg-slate-900/90 border border-cyan-400/45 px-3.5 py-2 text-[11px] font-mono">
                <div class="text-cyan-300 font-bold uppercase tracking-wider mb-1">✚ POST-COMBAT MEDICAL PHASE</div>
                ${
                  summary.medicalReport.entries.length > 0
                    ? summary.medicalReport.entries
                        .map(
                          (e) =>
                            `<div class="text-emerald-200">• ${e.medicName} treated ${e.patientName} (${e.skillName}${
                              e.hpHealed > 0 ? `: +${e.hpHealed} HP` : ''
                            }${e.revived ? ' • STABILIZED!' : ''}${e.curedPoison ? ' • POISON CURED' : ''})</div>`
                        )
                        .join('')
                    : `<div class="text-amber-200/85">• ${
                        summary.medicalReport.hadMedics
                          ? 'Field treatment rolls missed — use CAMP [R] or Salvation Med-Bay to finish patching wounds.'
                          : 'No active Medic available — use CAMP [R] or Salvation Med-Bay to stabilize wounds.'
                      }</div>`
                }
              </div>`
            : ''
        }

        <div class="relative z-10 mt-5 flex justify-center">
          <form method="dialog">
            <button value="close" autofocus class="px-6 py-2.5 rounded-md bg-amber-400 hover:bg-amber-300 text-slate-950 font-mono font-black text-xs tracking-widest uppercase shadow-lg shadow-amber-500/30 transition cursor-pointer">
              ${btnLabel}
            </button>
          </form>
        </div>
      </div>
    `;

    if (!this.dialog.open) this.dialog.showModal();
    this.startElectricBorderAnimation();
  }

  private startElectricBorderAnimation(): void {
    const stage = this.dialog.querySelector<HTMLElement>('#victory-stage');
    const canvas = this.dialog.querySelector<HTMLCanvasElement>('#victory-electric-canvas');
    if (!stage || !canvas) return;

    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const drawBolt = (
      ctx: CanvasRenderingContext2D,
      x1: number,
      y1: number,
      x2: number,
      y2: number,
      jitter: number,
      segments: number
    ) => {
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      for (let i = 1; i < segments; i++) {
        const t = i / segments;
        const bx = x1 + (x2 - x1) * t + (Math.random() - 0.5) * jitter;
        const by = y1 + (y2 - y1) * t + (Math.random() - 0.5) * jitter;
        ctx.lineTo(bx, by);
      }
      ctx.lineTo(x2, y2);
      ctx.stroke();
    };

    const tick = () => {
      const rect = stage.getBoundingClientRect();
      const w = Math.max(300, Math.round(rect.width));
      const h = Math.max(200, Math.round(rect.height));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.clearRect(0, 0, w, h);

      const m = 8;
      // Glowing outer energy rail
      ctx.save();
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
      ctx.lineWidth = 3;
      ctx.shadowColor = '#38bdf8';
      ctx.shadowBlur = 16;
      ctx.strokeRect(m, m, w - m * 2, h - m * 2);

      // Crackling electric plasma arcs along all 4 perimeter edges
      const jitter = prefersReduced ? 3 : 11;
      const edges: Array<[number, number, number, number]> = [
        [m, m, w - m, m],
        [w - m, m, w - m, h - m],
        [w - m, h - m, m, h - m],
        [m, h - m, m, m],
      ];

      for (const [x1, y1, x2, y2] of edges) {
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.9)';
        ctx.lineWidth = 2.6;
        ctx.shadowColor = '#0ea5e9';
        ctx.shadowBlur = 14;
        drawBolt(ctx, x1, y1, x2, y2, jitter, 18);

        ctx.strokeStyle = 'rgba(254, 240, 138, 0.95)';
        ctx.lineWidth = 1.2;
        ctx.shadowColor = '#facc15';
        ctx.shadowBlur = 10;
        drawBolt(ctx, x1, y1, x2, y2, jitter * 0.75, 16);
      }
      ctx.restore();

      if (!prefersReduced && this.dialog.open) {
        this.electricRaf = requestAnimationFrame(tick);
      }
    };

    this.electricRaf = requestAnimationFrame(tick);
  }
}
