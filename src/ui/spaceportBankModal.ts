/**
 * Authentic OG ECL6_B99 Orbital Spaceport & Bank of Luna Hub Modal.
 * Provides credit vault deposits/withdrawals (with orbital transit interest),
 * Ship Drydock, Concourse Armory, and Rendezvous access.
 */

import type { Character } from '../engine/types';
import type { CampaignFlags } from '../engine/campaignState';
import { divvyCredits } from '../engine/rulesEngine';

export interface SpaceportBankCallbacks {
  onUpdated: () => void;
  onOpenDrydock: () => void;
  onOpenRendezvous: () => void;
  onReturnSolar: () => void;
  onLog: (msg: string, tone: 'info' | 'victory' | 'hazard') => void;
  onToast: (msg: string) => void;
}

export function openSpaceportBankDialog(
  party: Character[],
  flags: CampaignFlags,
  cbs: SpaceportBankCallbacks
): void {
  const existing = document.querySelector<HTMLDialogElement>('#spaceport-bank-dialog');
  existing?.remove();

  const dlg = document.createElement('dialog');
  dlg.id = 'spaceport-bank-dialog';
  dlg.className =
    'fixed inset-0 m-auto w-[min(94vw,760px)] max-h-[88vh] rounded-xl bg-slate-950 text-slate-100 border-2 border-cyan-400/75 shadow-2xl shadow-cyan-500/25 p-0 overflow-hidden backdrop:bg-slate-950/80';

  const getSquadCredits = () => party.reduce((s, c) => s + Math.max(0, c.credits || 0), 0);

  const deductSquadCredits = (amount: number): boolean => {
    if (getSquadCredits() < amount) return false;
    let rem = amount;
    for (const c of party) {
      const take = Math.min(rem, Math.max(0, c.credits || 0));
      c.credits -= take;
      rem -= take;
      if (rem <= 0) break;
    }
    return true;
  };

  const render = () => {
    const squadCr = getSquadCredits();
    const bankCr = Math.max(0, Math.floor(flags.bankOfLunaCredits ?? 0));

    dlg.innerHTML = `
      <div class="flex flex-col max-h-[88vh]">
        <header class="flex items-center justify-between gap-3 px-5 py-3.5 bg-slate-900 border-b border-cyan-400/35">
          <div>
            <div class="text-[10px] font-mono tracking-[0.28em] text-cyan-300 uppercase">SECTOR 6-99 // ORBITAL SPACEPORT HUB</div>
            <h2 class="text-lg font-black tracking-wide text-amber-300">BANK OF LUNA &amp; SPACEPORT CONCOURSE</h2>
          </div>
          <button id="btn-sp-close" type="button" class="px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-600 text-xs font-mono text-slate-200 cursor-pointer">
            CLOSE [ESC]
          </button>
        </header>

        <div class="p-5 space-y-4 overflow-y-auto">
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 font-mono">
            <div class="rounded-lg bg-slate-900/90 border border-amber-400/40 p-3.5">
              <div class="text-[10px] text-amber-300 uppercase">SQUAD CREDITS ON HAND</div>
              <div class="text-2xl font-black text-amber-200 mt-0.5">${squadCr.toLocaleString()} CR</div>
            </div>
            <div class="rounded-lg bg-slate-900/90 border border-cyan-400/45 p-3.5">
              <div class="text-[10px] text-cyan-300 uppercase">BANK OF LUNA VAULT (5% TRANSIT INTEREST)</div>
              <div class="text-2xl font-black text-cyan-200 mt-0.5">${bankCr.toLocaleString()} CR</div>
            </div>
          </div>

          <section class="rounded-lg bg-slate-900/70 border border-slate-700/80 p-4 space-y-3">
            <div class="text-xs font-mono font-bold text-cyan-300 uppercase">BANK OF LUNA TELLER TERMINAL</div>
            <div class="flex flex-wrap gap-2">
              <button data-bank-dep="500" type="button" ${squadCr < 500 ? 'disabled' : ''} class="px-3 py-1.5 rounded bg-emerald-900/70 hover:bg-emerald-800 disabled:opacity-35 border border-emerald-400/50 text-xs font-mono font-bold text-emerald-200 cursor-pointer">
                DEPOSIT 500 CR
              </button>
              <button data-bank-dep="2000" type="button" ${squadCr < 2000 ? 'disabled' : ''} class="px-3 py-1.5 rounded bg-emerald-900/70 hover:bg-emerald-800 disabled:opacity-35 border border-emerald-400/50 text-xs font-mono font-bold text-emerald-200 cursor-pointer">
                DEPOSIT 2,000 CR
              </button>
              <button data-bank-dep="all" type="button" ${squadCr <= 0 ? 'disabled' : ''} class="px-3 py-1.5 rounded bg-emerald-800/80 hover:bg-emerald-700 disabled:opacity-35 border border-emerald-400/60 text-xs font-mono font-bold text-emerald-100 cursor-pointer">
                DEPOSIT ALL
              </button>
            </div>
            <div class="flex flex-wrap gap-2">
              <button data-bank-wd="500" type="button" ${bankCr < 500 ? 'disabled' : ''} class="px-3 py-1.5 rounded bg-amber-900/70 hover:bg-amber-800 disabled:opacity-35 border border-amber-400/50 text-xs font-mono font-bold text-amber-200 cursor-pointer">
                WITHDRAW 500 CR
              </button>
              <button data-bank-wd="2000" type="button" ${bankCr < 2000 ? 'disabled' : ''} class="px-3 py-1.5 rounded bg-amber-900/70 hover:bg-amber-800 disabled:opacity-35 border border-amber-400/50 text-xs font-mono font-bold text-amber-200 cursor-pointer">
                WITHDRAW 2,000 CR
              </button>
              <button data-bank-wd="all" type="button" ${bankCr <= 0 ? 'disabled' : ''} class="px-3 py-1.5 rounded bg-amber-700/80 hover:bg-amber-600 disabled:opacity-35 border border-amber-300/60 text-xs font-mono font-bold text-amber-100 cursor-pointer">
                WITHDRAW ALL
              </button>
            </div>
          </section>

          <section class="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <button id="btn-sp-rendezvous" type="button" class="px-3.5 py-2.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-mono font-black text-xs uppercase cursor-pointer">
              ★ CONCOURSE RENDEZVOUS
            </button>
            <button id="btn-sp-drydock" type="button" class="px-3.5 py-2.5 rounded-lg bg-sky-900/80 hover:bg-sky-800 border border-sky-400/55 text-sky-100 font-mono font-bold text-xs uppercase cursor-pointer">
              🔧 SHIP DRYDOCK
            </button>
            <button id="btn-sp-solar" type="button" class="px-3.5 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-100 font-mono font-bold text-xs uppercase cursor-pointer">
              🚀 LAUNCH TO SOLAR MAP
            </button>
          </section>
        </div>
      </div>
    `;

    dlg.querySelector('#btn-sp-close')?.addEventListener('click', () => {
      dlg.close();
      dlg.remove();
    });

    dlg.querySelectorAll<HTMLButtonElement>('[data-bank-dep]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const raw = btn.dataset.bankDep;
        const amt = raw === 'all' ? getSquadCredits() : Number(raw);
        if (amt <= 0 || !deductSquadCredits(amt)) return;
        flags.bankOfLunaCredits = (flags.bankOfLunaCredits ?? 0) + amt;
        cbs.onLog(`BANK OF LUNA: Deposited ${amt.toLocaleString()} CR (Vault: ${flags.bankOfLunaCredits.toLocaleString()} CR).`, 'victory');
        cbs.onToast(`Deposited ${amt.toLocaleString()} CR into Bank of Luna.`);
        cbs.onUpdated();
        render();
      });
    });

    dlg.querySelectorAll<HTMLButtonElement>('[data-bank-wd]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const raw = btn.dataset.bankWd;
        const avail = Math.max(0, Math.floor(flags.bankOfLunaCredits ?? 0));
        const amt = raw === 'all' ? avail : Math.min(avail, Number(raw));
        if (amt <= 0) return;
        flags.bankOfLunaCredits = avail - amt;
        divvyCredits(party, amt);
        cbs.onLog(`BANK OF LUNA: Withdrew ${amt.toLocaleString()} CR (Vault: ${flags.bankOfLunaCredits.toLocaleString()} CR).`, 'info');
        cbs.onToast(`Withdrew ${amt.toLocaleString()} CR from Bank of Luna.`);
        cbs.onUpdated();
        render();
      });
    });

    dlg.querySelector('#btn-sp-rendezvous')?.addEventListener('click', () => {
      dlg.close();
      dlg.remove();
      cbs.onOpenRendezvous();
    });
    dlg.querySelector('#btn-sp-drydock')?.addEventListener('click', () => {
      dlg.close();
      dlg.remove();
      cbs.onOpenDrydock();
    });
    dlg.querySelector('#btn-sp-solar')?.addEventListener('click', () => {
      dlg.close();
      dlg.remove();
      cbs.onReturnSolar();
    });
  };

  render();
  document.body.appendChild(dlg);
  dlg.showModal();
}
