import type {
  ExplorationChoiceOption,
  ExplorationChoicePrompt,
} from '../engine/explorationEvents';

const DIALOG_ID = 'ova-exploration-choice-dialog';

let choiceSaveLoadHandler: (() => void) | null = null;

export function setChoiceDialogSaveLoadHandler(fn: () => void): void {
  choiceSaveLoadHandler = fn;
}

export function dismissActiveChoiceDialog(): void {
  const existing = document.getElementById(DIALOG_ID);
  if (existing) {
    if (existing instanceof HTMLDialogElement && existing.open) {
      existing.close();
    }
    existing.remove();
  }
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getOptionCardClasses(tone: ExplorationChoiceOption['tone']): string {
  switch (tone) {
    case 'combat':
      return 'bg-rose-950/60 hover:bg-rose-900/70 border-rose-400/75 hover:border-rose-300 text-rose-100 shadow-[inset_0_0_18px_rgba(244,63,94,0.16)]';
    case 'skill':
      return 'bg-slate-900/92 hover:bg-slate-800/95 border-sky-400/65 hover:border-amber-300/90 text-slate-100 shadow-[inset_0_0_18px_rgba(56,189,248,0.12)]';
    case 'primary':
      return 'bg-amber-950/45 hover:bg-amber-900/60 border-amber-400/75 hover:border-amber-300 text-amber-100 shadow-[inset_0_0_18px_rgba(251,191,36,0.14)]';
    case 'neutral':
    default:
      return 'bg-slate-900/88 hover:bg-slate-800/92 border-slate-600/80 hover:border-slate-400 text-slate-200';
  }
}

function getSkillPillClasses(chancePct: number): string {
  if (chancePct >= 65) {
    return 'bg-emerald-500/20 border-emerald-400/80 text-emerald-300';
  }
  if (chancePct >= 35) {
    return 'bg-amber-500/20 border-amber-400/80 text-amber-300';
  }
  return 'bg-rose-500/20 border-rose-400/75 text-rose-300';
}

function renderSkillOddsPill(opt: ExplorationChoiceOption): string {
  if (!opt.skillName) return '';
  const pct = Math.max(0, Math.min(100, Math.round(opt.bestChancePct ?? 0)));
  const opPrefix = opt.bestOperativeName ? `${opt.bestOperativeName.toUpperCase()} • ` : '';
  const label = `${opPrefix}${opt.skillName.toUpperCase()} ${pct}%`;
  return `
    <span class="inline-flex items-center px-2 py-0.5 rounded-md border font-mono text-[10px] font-bold tracking-wider uppercase whitespace-nowrap ${getSkillPillClasses(pct)}">
      ${escapeHtml(label)}
    </span>
  `;
}

/**
 * Opens a sleek bottom-docked 1988 Anime OVA tactical choice bar (`ova-dialog ova-dialog--bottom`)
 * so the 3D corridor and enemy sprites remain fully visible above it.
 * Supports keyboard hotkeys `[1]`, `[2]`, `[3]`, arrow-key navigation, and mouse click selection.
 */
export function openExplorationChoiceDialog(
  prompt: ExplorationChoicePrompt,
  onSelect: (opt: ExplorationChoiceOption) => void
): void {
  // Clean up any stale choice modal before mounting the new one
  const existing = document.getElementById(DIALOG_ID);
  if (existing) {
    if (existing instanceof HTMLDialogElement && existing.open) {
      existing.close();
    }
    existing.remove();
  }

  if (prompt.options.length === 0) return;

  const dialog = document.createElement('dialog');
  dialog.id = DIALOG_ID;
  dialog.className = 'ova-dialog ova-dialog--bottom';
  dialog.setAttribute('aria-labelledby', 'ova-choice-title');
  dialog.setAttribute('aria-describedby', 'ova-choice-subtitle');

  const gridColsClass =
    prompt.options.length === 1
      ? 'grid-cols-1'
      : prompt.options.length === 2
      ? 'grid-cols-1 sm:grid-cols-2'
      : 'grid-cols-1 sm:grid-cols-3';

  const hasCombatOpt = prompt.options.some((o) => o.tone === 'combat');
  const frameBorderClass = hasCombatOpt
    ? 'border-rose-400/85 shadow-[0_0_40px_rgba(244,63,94,0.28)]'
    : 'border-amber-400/85 shadow-[0_0_40px_rgba(14,165,233,0.28)]';

  const optionsHtml = prompt.options
    .map((opt, idx) => {
      const hotkey = idx + 1;
      const skillPill = renderSkillOddsPill(opt);
      return `
        <button
          type="button"
          data-choice-idx="${idx}"
          ${idx === 0 ? 'autofocus' : ''}
          class="group flex flex-col justify-between gap-2 text-left rounded-xl px-3.5 py-2.5 border transition cursor-pointer focus:outline-none focus:ring-2 focus:ring-amber-300/85 ${getOptionCardClasses(opt.tone)}"
        >
          <div class="space-y-1.5">
            <div class="flex items-start justify-between gap-2">
              <div class="flex items-center gap-2 min-w-0">
                <span class="shrink-0 inline-flex items-center justify-center px-1.5 py-0.5 rounded bg-slate-950/90 border border-amber-400/65 text-amber-300 font-mono text-[11px] font-black leading-none">
                  [${hotkey}]
                </span>
                <span class="font-mono text-xs font-black tracking-wide uppercase leading-tight">
                  ${escapeHtml(opt.label)}
                </span>
              </div>
            </div>
            ${skillPill ? `<div class="pt-0.5">${skillPill}</div>` : ''}
          </div>
          <p class="font-mono text-[11px] leading-snug text-slate-300/95">
            ${escapeHtml(opt.description)}
          </p>
        </button>
      `;
    })
    .join('');

  dialog.innerHTML = `
    <div class="w-[min(95vw,920px)] rounded-2xl bg-slate-950/94 border-2 ${frameBorderClass} overflow-hidden text-slate-100 ova-scanlines">
      <!-- Compact OVA Tactical Header -->
      <div class="flex flex-wrap items-center justify-between gap-2 px-4 py-2 bg-slate-900/95 border-b border-slate-800 font-mono">
        <div class="flex flex-wrap items-center gap-2.5 min-w-0">
          <span class="px-2 py-0.5 rounded border text-[10px] font-black tracking-widest uppercase ${
            hasCombatOpt
              ? 'bg-rose-500/20 border-rose-400/75 text-rose-300'
              : 'bg-sky-500/20 border-sky-400/70 text-sky-300'
          }">
            ${escapeHtml(prompt.badgeLabel ?? 'DECISION')}
          </span>
          <h2 id="ova-choice-title" class="text-xs sm:text-sm font-black tracking-wider text-amber-300 uppercase truncate">
            ${escapeHtml(prompt.title)}
          </h2>
          <span id="ova-choice-subtitle" class="text-[11px] text-slate-400 truncate">
            ${escapeHtml(prompt.subtitle)}
          </span>
        </div>
        <div class="flex items-center gap-2 shrink-0">
          ${
            choiceSaveLoadHandler
              ? `<button id="ova-choice-saveload" type="button" class="px-2.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 border border-sky-400/55 text-sky-200 text-[10px] font-bold tracking-wider uppercase cursor-pointer">
                  💾 SAVE / LOAD
                </button>`
              : ''
          }
          <span class="text-[10px] text-slate-400 tracking-wider uppercase shrink-0">
            HOTKEYS [1${prompt.options.length > 1 ? `–${prompt.options.length}` : ''}]
          </span>
        </div>
      </div>

      ${
        prompt.promptText
          ? `<div class="px-4 pt-2.5 pb-0.5 font-mono text-xs leading-relaxed text-amber-100/95 border-b border-slate-800/70">
              ${escapeHtml(prompt.promptText)}
            </div>`
          : ''
      }

      <!-- Choice Action Cards -->
      <div class="p-3 grid ${gridColsClass} gap-2.5">
        ${optionsHtml}
      </div>
    </div>
  `;

  let resolved = false;

  const cleanupAndSelect = (opt: ExplorationChoiceOption) => {
    if (resolved) return;
    resolved = true;
    dialog.removeEventListener('keydown', onKeyDown);
    if (dialog.open) {
      dialog.close();
    }
    dialog.remove();
    onSelect(opt);
  };

  const buttons = Array.from(dialog.querySelectorAll<HTMLButtonElement>('[data-choice-idx]'));

  const onKeyDown = (e: KeyboardEvent) => {
    // Digit hotkeys [1], [2], [3]...
    if (e.key >= '1' && e.key <= '9') {
      const idx = Number(e.key) - 1;
      if (idx >= 0 && idx < prompt.options.length) {
        e.preventDefault();
        e.stopPropagation();
        cleanupAndSelect(prompt.options[idx]);
        return;
      }
    }

    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      e.preventDefault();
      e.stopPropagation();
      const curIdx = buttons.findIndex((b) => b === document.activeElement);
      const nextIdx = curIdx >= 0 ? (curIdx + 1) % buttons.length : 0;
      buttons[nextIdx]?.focus();
      return;
    }

    if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      e.preventDefault();
      e.stopPropagation();
      const curIdx = buttons.findIndex((b) => b === document.activeElement);
      const prevIdx = curIdx >= 0 ? (curIdx - 1 + buttons.length) % buttons.length : buttons.length - 1;
      buttons[prevIdx]?.focus();
      return;
    }

    // Prevent movement keys from leaking through while modal is active
    if (['w', 'a', 's', 'd', 'W', 'A', 'S', 'D', 'x', 'X'].includes(e.key)) {
      e.stopPropagation();
    }
  };

  dialog.addEventListener('keydown', onKeyDown);

  // Guard Escape key: prefer explicit Exit/Leave/No/Cancel option, otherwise last neutral option
  dialog.addEventListener('cancel', (e) => {
    e.preventDefault();
    const exitOpt = prompt.options.find((o) => /\b(EXIT|LEAVE|DONE|CANCEL|BACK|NO|STAY|ABORT)\b/i.test(o.label));
    const neutralOpts = prompt.options.filter((o) => o.tone === 'neutral');
    const safeFallback = exitOpt ?? neutralOpts[neutralOpts.length - 1];
    if (safeFallback) {
      cleanupAndSelect(safeFallback);
    }
  });

  dialog.querySelector('#ova-choice-saveload')?.addEventListener('click', () => {
    choiceSaveLoadHandler?.();
  });

  buttons.forEach((btn, idx) => {
    btn.addEventListener('click', () => {
      const opt = prompt.options[idx];
      if (opt) cleanupAndSelect(opt);
    });
  });

  document.body.appendChild(dialog);
  dialog.showModal();
  buttons[0]?.focus();
}
