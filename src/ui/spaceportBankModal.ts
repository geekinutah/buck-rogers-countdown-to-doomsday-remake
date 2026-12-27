/**
 * Authentic OG ECL6_B99 Orbital Spaceport & Bank of Luna Hub Modal.
 * Provides credit vault deposits/withdrawals (with custom amount + 5% orbital transit interest),
 * Local Spaceport Bar (authentic OG venue names & leads), Specialty Mall, Ship Drydock, and Rendezvous.
 */

import type { Character } from '../engine/types';
import type { CampaignFlags } from '../engine/campaignState';
import { divvyCredits } from '../engine/rulesEngine';
import { hdAssetUrl } from '../engine/assetUrl';

export interface SpaceportBankCallbacks {
  onUpdated: () => void;
  onOpenDrydock: () => void;
  onOpenDistricts?: () => void;
  onOpenRendezvous: () => void;
  onReturnSolar: () => void;
  onLog: (msg: string, tone: 'info' | 'victory' | 'hazard') => void;
  onToast: (msg: string) => void;
}

export interface SpaceportBranchMeta {
  portName?: string;
  isMainBranch?: boolean;
  barName?: string;
}

const PORT_BAR_CATALOG: Array<{ match: string; barName: string; isMain: boolean; rumor: string }> = [
  {
    match: 'TYCHO',
    barName: 'CHEZ LUNA',
    isMain: true,
    rumor: 'Bank of Luna Main Vault keeps your credits safe across every regional terminal in the solar system.',
  },
  {
    match: 'LUNA',
    barName: 'CHEZ LUNA',
    isMain: true,
    rumor: 'Bank of Luna Main Vault keeps your credits safe across every regional terminal in the solar system.',
  },
  {
    match: 'PAVONIS',
    barName: 'PAVONIS PUB',
    isMain: false,
    rumor: 'Dockhands whisper that a fast courier slipped out of Pavonis bound for Fortuna.',
  },
  {
    match: 'CERES',
    barName: 'CLUB CERES',
    isMain: false,
    rumor: 'Belt prospectors report heavy patrol traffic near the inner asteroid fortifications.',
  },
  {
    match: 'ELYSIUM',
    barName: "MARK'S JUICE BAR",
    isMain: false,
    rumor: 'Cloud-deck pilots warn to pack anti-toxin and thermal gear before descending to the Venusian lowlands.',
  },
  {
    match: 'HIELO',
    barName: "JIMBO'S ROCKET BAR",
    isMain: false,
    rumor: 'Thermal dome engineers note radiation shielding is critical on deep inner-system installations.',
  },
  {
    match: 'FORTUNA',
    barName: 'FORTUNA LOUNGE',
    isMain: false,
    rumor: 'Free-traders mention high-clearance informants occasionally lay low in Fortuna docking bays.',
  },
  {
    match: 'PSYCHE',
    barName: 'PSYCHE ORE CANTEEN',
    isMain: false,
    rumor: 'Miners talk of a silent bio-asteroid drift sector nearby with low atmospheric pressure and active hostiles.',
  },
];

export function resolvePortBranchMeta(portName?: string): {
  portLabel: string;
  barName: string;
  isMainBranch: boolean;
  rumor: string;
} {
  const upper = (portName || 'TYCHO SPACEPORT (LUNA)').toUpperCase();
  const hit = PORT_BAR_CATALOG.find((p) => upper.includes(p.match));
  if (hit) {
    return {
      portLabel: portName || 'TYCHO SPACEPORT (LUNA)',
      barName: hit.barName,
      isMainBranch: hit.isMain,
      rumor: hit.rumor,
    };
  }
  return {
    portLabel: portName || 'ORBITAL SPACEPORT (SECTOR 6-99)',
    barName: 'CHEZ LUNA',
    isMainBranch: true,
    rumor: 'Bank of Luna credits can be deposited or withdrawn from any spaceport branch.',
  };
}

export function openSpaceportBankDialog(
  party: Character[],
  flags: CampaignFlags,
  cbs: SpaceportBankCallbacks,
  meta?: SpaceportBranchMeta
): void {
  const existing = document.querySelector<HTMLDialogElement>('#spaceport-bank-dialog');
  existing?.remove();

  const resolved = resolvePortBranchMeta(meta?.portName);
  const isMain = meta?.isMainBranch ?? resolved.isMainBranch;
  const barName = meta?.barName ?? resolved.barName;
  let drinksBought = 0;
  let barNotice = `Welcome to ${barName}. Grab a round (5 CR) to pick up Belt & orbital spacer chatter.`;

  const dlg = document.createElement('dialog');
  dlg.id = 'spaceport-bank-dialog';
  dlg.className =
    'fixed inset-0 m-auto w-[min(94vw,800px)] max-h-[88vh] rounded-xl bg-slate-950 text-slate-100 border-2 border-cyan-400/75 shadow-2xl shadow-cyan-500/25 p-0 overflow-hidden backdrop:bg-slate-950/80';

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
    const branchLabel = isMain ? 'MAIN BRANCH OF THE BANK OF LUNA' : 'REGIONAL BRANCH OF THE BANK OF LUNA';

    dlg.innerHTML = `
      <div class="flex flex-col max-h-[88vh]">
        <header class="relative overflow-hidden border-b border-cyan-400/35 bg-slate-900">
          <img
            src="${hdAssetUrl('/hd_assets/hubs/salvation_exterior.jpg')}"
            alt="${resolved.portLabel}"
            class="w-full h-32 sm:h-36 object-cover object-center opacity-50"
          />
          <div class="absolute inset-0 bg-gradient-to-r from-slate-950/90 via-slate-950/60 to-slate-950/85"></div>
          <div class="absolute inset-0 flex items-center justify-between gap-3 px-5 py-3.5">
            <div>
              <div class="text-[10px] font-mono tracking-[0.28em] text-cyan-300 uppercase">SECTOR 6-99 // ${resolved.portLabel}</div>
              <h2 class="text-lg sm:text-xl font-black tracking-wide text-amber-300 drop-shadow">${branchLabel}</h2>
              <div class="text-[11px] font-mono text-slate-300 mt-0.5">Interplanetary Vault • Spacer Lounge • Trade Mall • Drydock</div>
            </div>
            <button id="btn-sp-close" type="button" class="px-3 py-1.5 rounded bg-slate-900/90 hover:bg-slate-800 border border-slate-500 text-xs font-mono text-slate-100 cursor-pointer">
              CLOSE [ESC]
            </button>
          </div>
        </header>

        <div class="p-5 space-y-4 overflow-y-auto">
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 font-mono">
            <div class="rounded-lg bg-slate-900/90 border border-amber-400/40 p-3.5">
              <div class="text-[10px] text-amber-300 uppercase">SQUAD CREDITS ON HAND</div>
              <div class="text-2xl font-black text-amber-200 mt-0.5">${squadCr.toLocaleString()} CR</div>
            </div>
            <div class="rounded-lg bg-slate-900/90 border border-cyan-400/45 p-3.5">
              <div class="text-[10px] text-cyan-300 uppercase">BANK OF LUNA VAULT (SECURE STORAGE)</div>
              <div class="text-2xl font-black text-cyan-200 mt-0.5">${bankCr.toLocaleString()} CR</div>
            </div>
          </div>

          <section class="rounded-lg bg-slate-900/70 border border-slate-700/80 p-4 space-y-3">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="text-xs font-mono font-bold text-cyan-300 uppercase">BANK OF LUNA TELLER TERMINAL</div>
              <div class="flex items-center gap-1.5 font-mono text-xs">
                <input id="bank-custom-amt" type="number" min="1" step="50" value="250" aria-label="Custom credit amount" class="w-24 px-2 py-1 rounded bg-slate-950 border border-slate-600 text-amber-200 text-right" />
                <button id="btn-bank-custom-dep" type="button" ${squadCr <= 0 ? 'disabled' : ''} class="px-2.5 py-1 rounded bg-emerald-900/80 hover:bg-emerald-800 disabled:opacity-35 border border-emerald-400/50 text-emerald-100 font-bold cursor-pointer">DEP</button>
                <button id="btn-bank-custom-wd" type="button" ${bankCr <= 0 ? 'disabled' : ''} class="px-2.5 py-1 rounded bg-amber-900/80 hover:bg-amber-800 disabled:opacity-35 border border-amber-400/50 text-amber-100 font-bold cursor-pointer">W/D</button>
              </div>
            </div>
            <div class="flex flex-wrap gap-2">
              <button data-bank-dep="100" type="button" ${squadCr < 100 ? 'disabled' : ''} class="px-3 py-1.5 rounded bg-emerald-900/70 hover:bg-emerald-800 disabled:opacity-35 border border-emerald-400/50 text-xs font-mono font-bold text-emerald-200 cursor-pointer">
                DEPOSIT 100 CR
              </button>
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
              <button data-bank-wd="100" type="button" ${bankCr < 100 ? 'disabled' : ''} class="px-3 py-1.5 rounded bg-amber-900/70 hover:bg-amber-800 disabled:opacity-35 border border-amber-400/50 text-xs font-mono font-bold text-amber-200 cursor-pointer">
                WITHDRAW 100 CR
              </button>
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

          <section class="relative overflow-hidden rounded-lg bg-slate-900/70 border border-fuchsia-400/35 font-mono">
            <img
              src="${hdAssetUrl('/hd_assets/hubs/salvation_bar.jpg')}"
              alt="${barName}"
              class="w-full h-24 object-cover object-center opacity-45"
            />
            <div class="absolute inset-x-0 top-0 h-24 bg-gradient-to-t from-slate-950 via-slate-950/55 to-transparent"></div>
            <div class="relative p-4 -mt-12 space-y-2.5">
              <div class="flex items-center justify-between gap-2">
                <div class="text-xs font-bold text-fuchsia-300 uppercase drop-shadow">🍸 ${barName} // SPACER LOUNGE</div>
                <button id="btn-sp-drink" type="button" ${squadCr < 5 || drinksBought >= 4 ? 'disabled' : ''} class="px-3 py-1 rounded bg-fuchsia-900/85 hover:bg-fuchsia-800 disabled:opacity-40 border border-fuchsia-400/55 text-xs font-bold text-fuchsia-100 cursor-pointer">
                  BUY ROUND (5 CR)
                </button>
              </div>
              <div class="text-xs text-slate-200 leading-relaxed">${barNotice}</div>
            </div>
          </section>

          <section class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            <button id="btn-sp-rendezvous" type="button" class="px-3 py-2.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-mono font-black text-xs uppercase cursor-pointer">
              ★ RENDEZVOUS
            </button>
            ${
              cbs.onOpenDistricts
                ? `<button id="btn-sp-districts" type="button" class="px-3 py-2.5 rounded-lg bg-indigo-900/80 hover:bg-indigo-800 border border-indigo-400/55 text-indigo-100 font-mono font-bold text-xs uppercase cursor-pointer">
                    🏬 TRADE MALL
                  </button>`
                : ''
            }
            <button id="btn-sp-drydock" type="button" class="px-3 py-2.5 rounded-lg bg-sky-900/80 hover:bg-sky-800 border border-sky-400/55 text-sky-100 font-mono font-bold text-xs uppercase cursor-pointer">
              🔧 DRYDOCK
            </button>
            <button id="btn-sp-solar" type="button" class="px-3 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-100 font-mono font-bold text-xs uppercase cursor-pointer">
              🚀 SOLAR MAP
            </button>
          </section>
        </div>
      </div>
    `;

    dlg.querySelector('#btn-sp-close')?.addEventListener('click', () => {
      dlg.close();
      dlg.remove();
    });

    const doDeposit = (amt: number) => {
      const clean = Math.floor(amt);
      if (clean <= 0 || !deductSquadCredits(clean)) return;
      flags.bankOfLunaCredits = (flags.bankOfLunaCredits ?? 0) + clean;
      cbs.onLog(
        `BANK OF LUNA: Deposited ${clean.toLocaleString()} CR (Vault: ${flags.bankOfLunaCredits.toLocaleString()} CR).`,
        'victory'
      );
      cbs.onToast(`Deposited ${clean.toLocaleString()} CR into Bank of Luna.`);
      cbs.onUpdated();
      render();
    };

    const doWithdraw = (amt: number) => {
      const avail = Math.max(0, Math.floor(flags.bankOfLunaCredits ?? 0));
      const clean = Math.min(avail, Math.floor(amt));
      if (clean <= 0) return;
      flags.bankOfLunaCredits = avail - clean;
      divvyCredits(party, clean);
      cbs.onLog(
        `BANK OF LUNA: Withdrew ${clean.toLocaleString()} CR (Vault: ${flags.bankOfLunaCredits.toLocaleString()} CR).`,
        'info'
      );
      cbs.onToast(`Withdrew ${clean.toLocaleString()} CR from Bank of Luna.`);
      cbs.onUpdated();
      render();
    };

    dlg.querySelector('#btn-bank-custom-dep')?.addEventListener('click', () => {
      const inp = dlg.querySelector<HTMLInputElement>('#bank-custom-amt');
      doDeposit(Number(inp?.value ?? 0));
    });
    dlg.querySelector('#btn-bank-custom-wd')?.addEventListener('click', () => {
      const inp = dlg.querySelector<HTMLInputElement>('#bank-custom-amt');
      doWithdraw(Number(inp?.value ?? 0));
    });

    dlg.querySelectorAll<HTMLButtonElement>('[data-bank-dep]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const raw = btn.dataset.bankDep;
        doDeposit(raw === 'all' ? getSquadCredits() : Number(raw));
      });
    });

    dlg.querySelectorAll<HTMLButtonElement>('[data-bank-wd]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const raw = btn.dataset.bankWd;
        const avail = Math.max(0, Math.floor(flags.bankOfLunaCredits ?? 0));
        doWithdraw(raw === 'all' ? avail : Number(raw));
      });
    });

    dlg.querySelector('#btn-sp-drink')?.addEventListener('click', () => {
      if (!deductSquadCredits(5)) return;
      drinksBought += 1;
      if (drinksBought >= 4) {
        barNotice = "YOU'RE DRUNK. THE BARTENDER THROWS YOU OUT OF THE LOUNGE!";
        cbs.onLog(`${barName}: Over-served — bartender escorted the squad back to the concourse.`, 'hazard');
        cbs.onToast("You're drunk! The bartender throws you out.");
      } else if (drinksBought === 1) {
        barNotice = `SPACER INTEL: ${resolved.rumor}`;
        cbs.onLog(`${barName}: Picked up spacer intel — ${resolved.rumor}`, 'info');
      } else {
        barNotice = `Another round slides down the polished bar. Off-duty pilots trade navigation vectors across the inner system.`;
      }
      cbs.onUpdated();
      render();
    });

    dlg.querySelector('#btn-sp-rendezvous')?.addEventListener('click', () => {
      dlg.close();
      dlg.remove();
      cbs.onOpenRendezvous();
    });
    dlg.querySelector('#btn-sp-districts')?.addEventListener('click', () => {
      dlg.close();
      dlg.remove();
      cbs.onOpenDistricts?.();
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
