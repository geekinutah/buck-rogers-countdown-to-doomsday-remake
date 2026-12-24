// 1988 Anime OVA <dialog class="ova-dialog"> Modals for World & Exploration Systems:
// - NEO Tactical Logbook Archive (30 LOGBOOK entries, unlocked vs encrypted)
// - Passcode Security Terminal (INPUT_STRING uppercase prompt + hint toggle)
// - Locked GEO Door Breach Dialog (PICK LOCK vs BASH DOOR vs LEAVE)

import type { Character, RulesData } from '../engine/types';
import {
  LOGBOOK_ENTRIES,
  getBestBashOperative,
  getBestLockpickOperative,
  validatePasscodeInput,
  type LogbookEntry,
  type PasscodeTerminalDef,
} from '../engine/logbookAndWorld';

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Progressive enhancement fallback for `<dialog closedby="any">` in browsers
 * without native `closedBy` support (e.g. Safari). Requires pointerdown AND
 * pointerup outside the dialog box so text-selection drags never dismiss.
 */
function attachLightDismissFallback(dlg: HTMLDialogElement): void {
  if ('closedBy' in HTMLDialogElement.prototype) return;
  const isOutside = (e: PointerEvent) => {
    const r = dlg.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };
  let pressedOutside = false;
  dlg.addEventListener('pointerdown', (e) => {
    pressedOutside = isOutside(e);
  });
  dlg.addEventListener('pointerup', (e) => {
    if (pressedOutside && isOutside(e)) {
      dlg.close();
    }
  });
}

function getChancePillClasses(pct: number): string {
  if (pct >= 65) {
    return 'bg-emerald-500/20 border-emerald-400/80 text-emerald-300';
  }
  if (pct >= 35) {
    return 'bg-amber-500/20 border-amber-400/80 text-amber-300';
  }
  return 'bg-rose-500/20 border-rose-400/75 text-rose-300';
}

// ============================================================================
// 1. In-Game NEO Tactical Logbook Dialog (30 slots)
// ============================================================================

export function openLogbookDialog(unlockedIds: number[], initialEntryId?: number): void {
  const existing = document.getElementById('logbook-dialog');
  if (existing) {
    if (existing instanceof HTMLDialogElement && existing.open) {
      existing.close();
    }
    existing.remove();
  }

  const unlockedSet = new Set<number>(
    unlockedIds.filter((id) => id >= 1 && id <= LOGBOOK_ENTRIES.length)
  );

  let selectedId =
    initialEntryId && initialEntryId >= 1 && initialEntryId <= LOGBOOK_ENTRIES.length
      ? initialEntryId
      : LOGBOOK_ENTRIES.find((e) => unlockedSet.has(e.id))?.id ?? 1;

  let filterMode: 'all' | 'unlocked' = 'all';

  const dlg = document.createElement('dialog');
  dlg.id = 'logbook-dialog';
  dlg.className = 'ova-dialog';
  dlg.setAttribute('closedby', 'any');
  dlg.setAttribute('aria-labelledby', 'logbook-dialog-title');
  attachLightDismissFallback(dlg);

  dlg.addEventListener('close', () => {
    dlg.returnValue = '';
    dlg.remove();
  });

  const renderReaderPane = (entry: LogbookEntry): string => {
    const isUnlocked = unlockedSet.has(entry.id);
    if (!isUnlocked) {
      return `
        <div class="h-full flex flex-col justify-between gap-4">
          <div class="space-y-3">
            <div class="flex flex-wrap items-center gap-2">
              <span class="px-2 py-0.5 rounded bg-slate-800 border border-slate-600 text-[10px] font-black tracking-widest text-slate-300">
                ${escapeHtml(entry.code)}
              </span>
              <span class="px-2 py-0.5 rounded bg-rose-500/15 border border-rose-400/50 text-[10px] font-bold tracking-wider text-rose-300 uppercase">
                LOCKED // ${escapeHtml(entry.sectorTag)}
              </span>
            </div>
            <h2 class="text-lg font-black tracking-wider text-slate-400 uppercase">
              [ENCRYPTED // SECTOR DATA REQUIRED]
            </h2>
            <div class="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-2 text-xs text-slate-400 leading-relaxed">
              <p class="font-bold text-slate-300">SCOT.DOS ARCHIVE RECORD SEALED</p>
              <p>
                Tactical log entry <span class="text-amber-300 font-bold">${escapeHtml(entry.code)}</span> is currently encrypted. Explore and recover field intelligence in sector
                <span class="text-sky-300 font-bold">${escapeHtml(entry.sectorTag)}</span> to decrypt this dossier.
              </p>
            </div>
          </div>
          <div class="text-[10px] text-slate-500 tracking-wider uppercase border-t border-slate-800 pt-2">
            CIPHER STATUS: LOCKED • SLOT ${String(entry.id).padStart(2, '0')} OF 30
          </div>
        </div>
      `;
    }

    return `
      <div class="h-full flex flex-col justify-between gap-4">
        <div class="space-y-3">
          <div class="flex flex-wrap items-center gap-2">
            <span class="px-2 py-0.5 rounded bg-sky-500/20 border border-sky-400/70 text-[10px] font-black tracking-widest text-sky-200">
              ${escapeHtml(entry.code)}
            </span>
            <span class="px-2 py-0.5 rounded bg-amber-500/20 border border-amber-400/60 text-[10px] font-bold tracking-wider text-amber-200 uppercase">
              ${escapeHtml(entry.sectorTag)}
            </span>
            <span class="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-400/50 text-[10px] font-bold tracking-wider text-emerald-300 uppercase">
              DECRYPTED
            </span>
          </div>
          <h2 class="text-lg sm:text-xl font-black italic tracking-wide text-amber-300">
            ${escapeHtml(entry.title)}
          </h2>
          <div class="rounded-xl border border-sky-500/35 bg-slate-900/85 p-4 text-sm text-slate-100 leading-relaxed shadow-inner shadow-slate-950/80">
            ${escapeHtml(entry.body)}
          </div>
        </div>
        <div class="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-400 tracking-wider uppercase border-t border-slate-800 pt-2">
          <span>NEO ARCHIVE RECORD • SLOT ${String(entry.id).padStart(2, '0')} OF 30</span>
          <span>ORIGIN: ${escapeHtml(entry.sectorTag)}</span>
        </div>
      </div>
    `;
  };

  const render = () => {
    const visibleEntries =
      filterMode === 'unlocked'
        ? LOGBOOK_ENTRIES.filter((e) => unlockedSet.has(e.id))
        : LOGBOOK_ENTRIES;

    if (visibleEntries.length > 0 && !visibleEntries.some((e) => e.id === selectedId)) {
      selectedId = visibleEntries[0].id;
    }

    const activeEntry =
      LOGBOOK_ENTRIES.find((e) => e.id === selectedId) ?? LOGBOOK_ENTRIES[0];

    const listHtml =
      visibleEntries.length === 0
        ? `<div class="p-4 text-xs text-slate-400 text-center">No logbook entries decrypted yet. Explore sectors to recover NEO field logs.</div>`
        : visibleEntries
            .map((entry) => {
              const unlocked = unlockedSet.has(entry.id);
              const selected = entry.id === activeEntry.id;
              const rowCls = selected
                ? 'bg-sky-500/20 border-amber-400/90 text-amber-200 shadow-[inset_0_0_12px_rgba(56,189,248,0.18)]'
                : unlocked
                ? 'bg-slate-900/90 hover:bg-slate-800/95 border-slate-700/80 hover:border-sky-400/70 text-slate-100'
                : 'bg-slate-950/80 hover:bg-slate-900/80 border-slate-800/80 text-slate-500';

              return `
                <button
                  type="button"
                  data-log-id="${entry.id}"
                  aria-current="${selected ? 'true' : 'false'}"
                  class="w-full text-left px-3 py-2 rounded-lg border transition cursor-pointer focus:outline-none focus:ring-2 focus:ring-amber-300/80 ${rowCls}"
                >
                  <div class="flex items-center justify-between gap-2 text-[10px] font-bold tracking-wider">
                    <span class="${unlocked ? 'text-sky-300' : 'text-slate-600'}">${escapeHtml(entry.code)}</span>
                    <span class="uppercase ${unlocked ? 'text-amber-300/85' : 'text-slate-600'}">${escapeHtml(entry.sectorTag)}</span>
                  </div>
                  <div class="text-xs font-bold truncate mt-0.5">
                    ${unlocked ? escapeHtml(entry.title) : '[ENCRYPTED // SECTOR DATA REQUIRED]'}
                  </div>
                </button>
              `;
            })
            .join('');

    dlg.innerHTML = `
      <div class="bg-slate-950 border-2 border-sky-400/85 rounded-2xl p-4 sm:p-5 w-[min(96vw,960px)] h-[min(86vh,680px)] flex flex-col gap-3.5 text-slate-100 font-mono shadow-2xl shadow-sky-500/20 ova-scanlines">
        <!-- Header -->
        <div class="flex flex-wrap items-center justify-between gap-3 border-b border-sky-500/35 pb-3 shrink-0">
          <div class="space-y-1 min-w-0">
            <div class="inline-flex items-center gap-2 px-2 py-0.5 rounded bg-sky-500/20 border border-sky-400/60 text-[10px] font-black tracking-[0.2em] text-sky-200 uppercase">
              SCOT.DOS // NEO TACTICAL LOGBOOK
            </div>
            <h1 id="logbook-dialog-title" class="text-lg sm:text-xl font-black italic text-amber-300 tracking-wide">
              MISSION ARCHIVE (${unlockedSet.size} / ${LOGBOOK_ENTRIES.length} DECRYPTED)
            </h1>
          </div>
          <div class="flex items-center gap-2 shrink-0">
            <button
              id="logbook-filter-all"
              type="button"
              class="px-2.5 py-1.5 rounded-lg border text-[11px] font-bold cursor-pointer transition ${
                filterMode === 'all'
                  ? 'bg-sky-500/25 border-sky-300 text-sky-100'
                  : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200'
              }"
            >
              ALL (${LOGBOOK_ENTRIES.length})
            </button>
            <button
              id="logbook-filter-unlocked"
              type="button"
              class="px-2.5 py-1.5 rounded-lg border text-[11px] font-bold cursor-pointer transition ${
                filterMode === 'unlocked'
                  ? 'bg-emerald-500/25 border-emerald-300 text-emerald-100'
                  : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200'
              }"
            >
              UNLOCKED (${unlockedSet.size})
            </button>
            <button
              id="logbook-close-btn"
              type="button"
              autofocus
              aria-label="Close Logbook"
              class="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-600 text-xs font-bold text-slate-100 cursor-pointer"
            >
              CLOSE [ESC]
            </button>
          </div>
        </div>

        <!-- Split Archive Body -->
        <div class="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-[320px_1fr] gap-3.5">
          <!-- Slot List -->
          <div
            id="logbook-slot-list"
            class="overflow-y-auto pr-1 space-y-1.5 border-b md:border-b-0 md:border-r border-slate-800 pb-3 md:pb-0 md:pr-3"
          >
            ${listHtml}
          </div>

          <!-- Entry Reader -->
          <div class="overflow-y-auto rounded-xl border border-slate-800 bg-slate-950/90 p-4 flex flex-col justify-between">
            ${renderReaderPane(activeEntry)}
          </div>
        </div>
      </div>
    `;

    dlg.querySelector('#logbook-close-btn')?.addEventListener('click', () => dlg.close());

    dlg.querySelector('#logbook-filter-all')?.addEventListener('click', () => {
      if (filterMode !== 'all') {
        filterMode = 'all';
        render();
      }
    });

    dlg.querySelector('#logbook-filter-unlocked')?.addEventListener('click', () => {
      if (filterMode !== 'unlocked') {
        filterMode = 'unlocked';
        render();
      }
    });

    dlg.querySelectorAll<HTMLButtonElement>('[data-log-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextId = Number(btn.dataset.logId);
        if (Number.isFinite(nextId) && nextId !== selectedId) {
          selectedId = nextId;
          render();
          dlg.querySelector<HTMLButtonElement>(`[data-log-id="${selectedId}"]`)?.focus();
        }
      });
    });
  };

  dlg.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const visible =
        filterMode === 'unlocked'
          ? LOGBOOK_ENTRIES.filter((entry) => unlockedSet.has(entry.id))
          : LOGBOOK_ENTRIES;
      if (visible.length === 0) return;
      const idx = visible.findIndex((entry) => entry.id === selectedId);
      const nextIdx =
        e.key === 'ArrowDown'
          ? (idx + 1) % visible.length
          : (idx - 1 + visible.length) % visible.length;
      e.preventDefault();
      selectedId = visible[nextIdx].id;
      render();
      dlg.querySelector<HTMLButtonElement>(`[data-log-id="${selectedId}"]`)?.focus();
    }
  });

  render();
  document.body.appendChild(dlg);
  dlg.showModal();
}

// ============================================================================
// 2. Passcode Terminal Modal (`INPUT_STRING`)
// ============================================================================

export function openPasscodeDialog(
  term: PasscodeTerminalDef,
  cb: { onSuccess: () => void; onFail: () => void }
): void {
  const existing = document.getElementById('passcode-dialog');
  if (existing) {
    if (existing instanceof HTMLDialogElement && existing.open) {
      existing.close();
    }
    existing.remove();
  }

  const MAX_ATTEMPTS = 3;
  let attemptsUsed = 0;
  let settled = false;

  const dlg = document.createElement('dialog');
  dlg.id = 'passcode-dialog';
  dlg.className = 'ova-dialog';
  dlg.setAttribute('closedby', 'any');
  dlg.setAttribute('aria-labelledby', 'passcode-dialog-title');
  dlg.setAttribute('aria-describedby', 'passcode-dialog-prompt');
  attachLightDismissFallback(dlg);

  const finish = (outcome: 'success' | 'fail' | 'cancel') => {
    if (settled) return;
    settled = true;
    if (dlg.open) dlg.close();
    dlg.remove();
    if (outcome === 'success') cb.onSuccess();
    else if (outcome === 'fail') cb.onFail();
  };

  dlg.addEventListener('close', () => {
    dlg.returnValue = '';
    if (!settled) {
      settled = true;
    }
    dlg.remove();
  });

  dlg.innerHTML = `
    <div class="bg-slate-950 border-2 border-amber-400/85 rounded-2xl p-5 w-[min(95vw,560px)] flex flex-col gap-4 text-slate-100 font-mono shadow-2xl shadow-amber-500/20 ova-scanlines">
      <!-- Header -->
      <div class="flex items-start justify-between gap-3 border-b border-amber-500/35 pb-3">
        <div class="space-y-1 min-w-0">
          <div class="inline-flex items-center gap-2 px-2 py-0.5 rounded bg-amber-500/20 border border-amber-400/60 text-[10px] font-black tracking-[0.2em] text-amber-200 uppercase">
            INPUT_STRING // ${escapeHtml(term.eclKey)} TERMINAL
          </div>
          <h1 id="passcode-dialog-title" class="text-lg sm:text-xl font-black italic text-amber-300 tracking-wide">
            ${escapeHtml(term.title)}
          </h1>
        </div>
        <button
          id="passcode-close-btn"
          type="button"
          aria-label="Close Passcode Terminal"
          class="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-600 text-xs font-bold text-slate-200 cursor-pointer shrink-0"
        >
          CANCEL [ESC]
        </button>
      </div>

      <!-- Prompt -->
      <p id="passcode-dialog-prompt" class="rounded-xl border border-slate-800 bg-slate-900/90 p-3.5 text-xs sm:text-sm text-sky-200 leading-relaxed">
        ${escapeHtml(term.promptText)}
      </p>

      <!-- Terminal Form -->
      <form id="passcode-form" class="space-y-3" novalidate>
        <div class="space-y-1.5">
          <div class="flex items-center justify-between text-[11px] text-slate-400">
            <label for="passcode-input" class="font-bold tracking-wider uppercase text-amber-200">
              AUTHORIZATION CODE
            </label>
            <span id="passcode-attempts" class="text-sky-300 font-bold">
              ATTEMPTS REMAINING: ${MAX_ATTEMPTS}/${MAX_ATTEMPTS}
            </span>
          </div>
          <div class="flex items-center gap-2 rounded-xl border-2 border-sky-400/70 focus-within:border-amber-300 bg-slate-900 px-3 py-2.5 shadow-inner shadow-slate-950">
            <span aria-hidden="true" class="text-emerald-400 font-black select-none">&gt;_</span>
            <input
              id="passcode-input"
              name="passcode"
              type="text"
              maxlength="40"
              autocomplete="off"
              autocapitalize="characters"
              spellcheck="false"
              autofocus
              placeholder="ENTER PASSCODE..."
              class="w-full bg-transparent text-sm sm:text-base font-black tracking-[0.16em] uppercase text-emerald-300 placeholder:text-slate-600 focus:outline-none"
            />
          </div>
        </div>

        <!-- Inline Status -->
        <div
          id="passcode-status"
          role="status"
          aria-live="polite"
          class="min-h-[1.25rem] text-xs font-bold text-rose-300"
        ></div>

        <!-- Collapsible Hint Drawer -->
        <div class="rounded-xl border border-slate-800 bg-slate-900/70 p-3 space-y-2">
          <div class="flex items-center justify-between gap-2">
            <span class="text-[11px] font-bold tracking-wider text-slate-400 uppercase">
              SCOT.DOS TACTICAL HINT
            </span>
            <button
              id="passcode-hint-toggle"
              type="button"
              aria-expanded="false"
              aria-controls="passcode-hint-panel"
              class="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 border border-sky-400/50 text-[11px] font-bold text-sky-200 cursor-pointer"
            >
              SHOW HINT
            </button>
          </div>
          <p id="passcode-hint-panel" hidden class="text-xs text-amber-200/95 leading-relaxed pt-1 border-t border-slate-800">
            ${escapeHtml(term.hintText)}
          </p>
        </div>

        <!-- Actions -->
        <div class="flex flex-wrap items-center justify-end gap-2.5 pt-1">
          <button
            id="passcode-cancel-btn"
            type="button"
            class="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-600 text-xs font-bold text-slate-200 cursor-pointer"
          >
            BACK AWAY
          </button>
          <button
            id="passcode-submit-btn"
            type="submit"
            class="px-5 py-2 rounded-xl bg-amber-500/25 hover:bg-amber-500/35 border-2 border-amber-400 text-xs font-black tracking-wider text-amber-200 uppercase cursor-pointer shadow-lg shadow-amber-500/15"
          >
            TRANSMIT CODE [ENTER]
          </button>
        </div>
      </form>
    </div>
  `;

  const inputEl = dlg.querySelector<HTMLInputElement>('#passcode-input');
  const statusEl = dlg.querySelector<HTMLElement>('#passcode-status');
  const attemptsEl = dlg.querySelector<HTMLElement>('#passcode-attempts');
  const hintToggleBtn = dlg.querySelector<HTMLButtonElement>('#passcode-hint-toggle');
  const hintPanel = dlg.querySelector<HTMLElement>('#passcode-hint-panel');
  const formEl = dlg.querySelector<HTMLFormElement>('#passcode-form');

  inputEl?.addEventListener('input', () => {
    const start = inputEl.selectionStart;
    const end = inputEl.selectionEnd;
    const upper = inputEl.value.toUpperCase();
    if (inputEl.value !== upper) {
      inputEl.value = upper;
      if (start !== null && end !== null) {
        inputEl.setSelectionRange(start, end);
      }
    }
    if (statusEl) statusEl.textContent = '';
  });

  hintToggleBtn?.addEventListener('click', () => {
    if (!hintPanel || !hintToggleBtn) return;
    const nextHidden = !hintPanel.hidden;
    hintPanel.hidden = nextHidden;
    hintToggleBtn.setAttribute('aria-expanded', nextHidden ? 'false' : 'true');
    hintToggleBtn.textContent = nextHidden ? 'SHOW HINT' : 'HIDE HINT';
  });

  dlg.querySelector('#passcode-close-btn')?.addEventListener('click', () => finish('cancel'));
  dlg.querySelector('#passcode-cancel-btn')?.addEventListener('click', () => finish('cancel'));

  formEl?.addEventListener('submit', (e) => {
    e.preventDefault();
    const raw = inputEl?.value ?? '';
    if (!raw.trim()) {
      if (statusEl) statusEl.textContent = 'INPUT REQUIRED — ENTER AN AUTHORIZATION CODE.';
      inputEl?.focus();
      return;
    }

    if (validatePasscodeInput(term, raw)) {
      finish('success');
      return;
    }

    attemptsUsed += 1;
    const remaining = Math.max(0, MAX_ATTEMPTS - attemptsUsed);
    if (attemptsEl) {
      attemptsEl.textContent = `ATTEMPTS REMAINING: ${remaining}/${MAX_ATTEMPTS}`;
    }

    if (remaining <= 0) {
      finish('fail');
      return;
    }

    if (statusEl) {
      statusEl.textContent = `INVALID PASSCODE — SECURITY LOCKOUT IN ${remaining} ATTEMPT${remaining === 1 ? '' : 'S'}.`;
    }
    if (inputEl) {
      inputEl.select();
      inputEl.focus();
    }
  });

  document.body.appendChild(dlg);
  dlg.showModal();
  inputEl?.focus();
}

// ============================================================================
// 3. Locked GEO Door Breach Modal (`PICK LOCK` / `BASH DOOR` / `LEAVE`)
// ============================================================================

export function openLockedDoorDialog(
  party: Character[],
  rules: RulesData,
  doorLabel: string,
  cb: { onPick: () => void; onBash: () => void }
): void {
  const existing = document.getElementById('locked-door-dialog');
  if (existing) {
    if (existing instanceof HTMLDialogElement && existing.open) {
      existing.close();
    }
    existing.remove();
  }

  const pickBest = getBestLockpickOperative(rules, party);
  const bashBest = getBestBashOperative(party);

  let settled = false;

  const dlg = document.createElement('dialog');
  dlg.id = 'locked-door-dialog';
  dlg.className = 'ova-dialog';
  dlg.setAttribute('closedby', 'any');
  dlg.setAttribute('aria-labelledby', 'locked-door-title');
  dlg.setAttribute('aria-describedby', 'locked-door-desc');
  attachLightDismissFallback(dlg);

  const finish = (choice: 'pick' | 'bash' | 'leave') => {
    if (settled) return;
    settled = true;
    if (dlg.open) dlg.close();
    dlg.remove();
    if (choice === 'pick') cb.onPick();
    else if (choice === 'bash') cb.onBash();
  };

  dlg.addEventListener('close', () => {
    dlg.returnValue = '';
    if (!settled) {
      settled = true;
    }
    dlg.remove();
  });

  dlg.innerHTML = `
    <div class="bg-slate-950 border-2 border-amber-400/85 rounded-2xl p-5 w-[min(95vw,660px)] flex flex-col gap-4 text-slate-100 font-mono shadow-2xl shadow-amber-500/20 ova-scanlines">
      <!-- Header -->
      <div class="flex items-start justify-between gap-3 border-b border-amber-500/35 pb-3">
        <div class="space-y-1 min-w-0">
          <div class="inline-flex items-center gap-2 px-2 py-0.5 rounded bg-rose-500/20 border border-rose-400/60 text-[10px] font-black tracking-[0.2em] text-rose-200 uppercase">
            GEO BARRIER // LOCKED DOOR
          </div>
          <h1 id="locked-door-title" class="text-lg sm:text-xl font-black italic text-amber-300 tracking-wide">
            ${escapeHtml(doorLabel)}
          </h1>
          <p id="locked-door-desc" class="text-xs text-slate-300">
            A sealed bulkhead blocks passage. Choose an operative approach to bypass or force the lock, or step back.
          </p>
        </div>
        <button
          id="locked-door-close-btn"
          type="button"
          aria-label="Leave Locked Door"
          class="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-600 text-xs font-bold text-slate-200 cursor-pointer shrink-0"
        >
          LEAVE [ESC]
        </button>
      </div>

      <!-- Tactical Options -->
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <!-- Pick Lock -->
        <button
          id="locked-door-pick-btn"
          type="button"
          autofocus
          ${pickBest.actor ? '' : 'disabled'}
          class="group text-left rounded-xl p-4 border-2 transition flex flex-col justify-between gap-3 ${
            pickBest.actor
              ? 'bg-slate-900/95 hover:bg-slate-800/95 border-sky-400/75 hover:border-amber-300 cursor-pointer focus:outline-none focus:ring-2 focus:ring-amber-300'
              : 'bg-slate-950/70 border-slate-800 opacity-50 cursor-not-allowed'
          }"
        >
          <div class="space-y-2">
            <div class="flex items-center justify-between gap-2">
              <span class="inline-flex items-center gap-1.5 font-black text-sm text-sky-200 uppercase">
                <span class="px-1.5 py-0.5 rounded bg-slate-950 border border-amber-400/65 text-amber-300 text-[11px]">[1]</span>
                PICK LOCK
              </span>
              <span class="px-2 py-0.5 rounded-md border text-[11px] font-black ${getChancePillClasses(pickBest.chancePct)}">
                ${pickBest.chancePct}%
              </span>
            </div>
            <div class="text-xs font-bold text-amber-200">
              ${escapeHtml(pickBest.actorName)} • ${escapeHtml(pickBest.skillLabel)}
            </div>
          </div>
          <p class="text-[11px] text-slate-300 leading-snug">
            Quiet technical bypass using Open Lock or Bypass Security. Minimal noise profile if it fails.
          </p>
        </button>

        <!-- Bash Door -->
        <button
          id="locked-door-bash-btn"
          type="button"
          ${bashBest.actor ? '' : 'disabled'}
          class="group text-left rounded-xl p-4 border-2 transition flex flex-col justify-between gap-3 ${
            bashBest.actor
              ? 'bg-rose-950/45 hover:bg-rose-900/55 border-rose-400/75 hover:border-amber-300 cursor-pointer focus:outline-none focus:ring-2 focus:ring-amber-300'
              : 'bg-slate-950/70 border-slate-800 opacity-50 cursor-not-allowed'
          }"
        >
          <div class="space-y-2">
            <div class="flex items-center justify-between gap-2">
              <span class="inline-flex items-center gap-1.5 font-black text-sm text-rose-200 uppercase">
                <span class="px-1.5 py-0.5 rounded bg-slate-950 border border-amber-400/65 text-amber-300 text-[11px]">[2]</span>
                BASH DOOR
              </span>
              <span class="px-2 py-0.5 rounded-md border text-[11px] font-black ${getChancePillClasses(bashBest.chancePct)}">
                ${bashBest.chancePct}%
              </span>
            </div>
            <div class="text-xs font-bold text-amber-200">
              ${escapeHtml(bashBest.actorName)} • ${escapeHtml(bashBest.skillLabel)}
            </div>
          </div>
          <p class="text-[11px] text-slate-300 leading-snug">
            Brute-force physical breach using highest squad STR. Failed attempts risk alerting nearby patrols.
          </p>
        </button>
      </div>

      <!-- Footer -->
      <div class="flex items-center justify-between gap-2 pt-1 border-t border-slate-800 text-[11px] text-slate-400">
        <span>HOTKEYS: [1] PICK • [2] BASH • [3 / ESC] LEAVE</span>
        <button
          id="locked-door-leave-btn"
          type="button"
          class="px-3.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-600 text-xs font-bold text-slate-200 cursor-pointer"
        >
          [3] LEAVE
        </button>
      </div>
    </div>
  `;

  dlg.querySelector('#locked-door-pick-btn')?.addEventListener('click', () => {
    if (pickBest.actor) finish('pick');
  });
  dlg.querySelector('#locked-door-bash-btn')?.addEventListener('click', () => {
    if (bashBest.actor) finish('bash');
  });
  dlg.querySelector('#locked-door-leave-btn')?.addEventListener('click', () => finish('leave'));
  dlg.querySelector('#locked-door-close-btn')?.addEventListener('click', () => finish('leave'));

  dlg.addEventListener('keydown', (e) => {
    if (e.key === '1' && pickBest.actor) {
      e.preventDefault();
      finish('pick');
    } else if (e.key === '2' && bashBest.actor) {
      e.preventDefault();
      finish('bash');
    } else if (e.key === '3') {
      e.preventDefault();
      finish('leave');
    }
  });

  document.body.appendChild(dlg);
  dlg.showModal();
}
