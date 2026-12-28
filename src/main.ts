import './style.css';
import { Application } from 'pixi.js';
import { loadGameData } from './engine/dataLoader';
import { hdAssetUrl } from './engine/assetUrl';
import type {
  Character,
  Direction,
  DungeonEncounterRecord,
  GameDataBundle,
  GameplayMode,
  MonsterRecord,
  VoiceClipRef,
} from './engine/types';
import {
  createDefaultNeoSquad,
  createNewCharacter,
  divvyCredits,
  evaluateSkillCheck,
  getSkillTotal,
  giveItemSafe,
} from './engine/rulesEngine';
import {
  countStepsAhead,
  type ExplorationState,
  getSectorEncounters,
  getSectorPictureSequences,
  loadSector,
  markVisibleExplored,
  resolveZoneMonsters,
  SECTOR_LIST,
  stepParty,
} from './engine/eclRunner';
import {
  buildDerelictLadderMenu,
  createInitialDerelictShipState,
  DERELICT_AIRSHAFT_DECKS,
  type DerelictShipState,
  getDerelictDeckForCell,
  getDerelictDeckLabel,
  inferDerelictDeckFromCoords,
  isDerelictManagedEvent,
  isDerelictSector,
} from './engine/derelictShipRuntime';
import {
  advanceCombatTurn,
  canPerformCombatMedic,
  canUnitFleeCombat,
  combatDoneCleanup,
  type CombatEncounterContext,
  type CombatState,
  computeDerivedAC,
  createCombatEncounter,
  fleeCombatant,
  getActiveDebuffBadges,
  getAdjacentHealTargets,
  getAdjacentIntimidateTargets,
  getCombatantAt,
  getCombatantCallsignMap,
  getConsumableValidTargets,
  getGrenadeInventoryCount,
  getReachableCells,
  getReadiedWeapon,
  getUsableConsumables,
  getWeaponRange,
  type GrenadeKind,
  type GuardReactionResult,
  isCombatStalemate,
  isUnitActive,
  moveCombatant,
  performAttack,
  performCombatDelay,
  performCombatIntimidate,
  performCombatMedicAction,
  performCombatSprint,
  previewAttack,
  runPostCombatMedicalPhase,
  runUnitAiTurn,
  switchCombatWeapon,
  type TargetPreview,
  throwGrenadeArea,
  toggleCombatJetpack,
  tryStepOrBumpAttack,
  useCombatConsumable,
} from './engine/combatEngine';
import {
  assignSpaceCrewStation,
  type BoardingDeckProfile,
  canSafelyDisengageSpaceCombat,
  computeShipSpeed,
  createSpaceCombat,
  crewSpecialAction,
  fireShipMount,
  getAvailableStationActions,
  getBoardingDeckForShip,
  getRangeBandName,
  getSpaceCombatXpReward,
  isPlayerSpaceRoundComplete,
  maneuverShip,
  reloadShipWeapons,
  runEnemySpaceTurn,
  runPostSpaceShipRepair,
  type ShipSubsystem,
  type SpaceCombatState,
  type SpaceStationRole,
} from './engine/spaceCombatEngine';
import {
  type DoorMutationRecord,
  type EclDoorEventRule,
  sealDoorOneWay,
} from './engine/eclDoorEvents';
import { BuckRogersAudioEngine } from './audio/synthEngine';
import { Corridor3DRenderer, type CorridorCountdownBanner } from './render/corridor3dRenderer';
import { renderTacticalMinimap } from './render/minimapRenderer';
import {
  getActiveRegionId,
  getSectorFloorPartition,
} from './engine/sectorFloorMaps';
import { IsometricCombatRenderer } from './render/isometricCombatRenderer';
import { SpaceCombatRenderer } from './render/spaceCombatRenderer';
import { CutscenePlayer } from './cutscenes/cutscenePlayer';
import {
  type ActiveDialogueBeat,
  buildBeatFromPictureLoad,
  buildBeatFromPictureSequence,
  buildEncounterCloseupBeat,
  DialogueOverlay,
} from './ui/dialogueOverlay';
import { PartyCreatorUI } from './ui/partyCreator';
import { renderCharacterPortraitSvg } from './ui/portraitCanvas';
import {
  type CampaignFlags,
  canCharacterLevelUp,
  createInitialCampaignFlags,
  getActiveMissionSummary,
  type HubLocation,
  listSaveSlots,
  loadCampaignSlot,
  PICTURE_KEY_VIDEO_MAP,
  resolveObjectiveMonsters,
  saveCampaignSlot,
  SECTOR_OBJECTIVES,
  type SectorObjective,
  type SerializedDialogSnapshot,
} from './engine/campaignState';
import {
  buildZoneChoicePrompt,
  performSectorSearch,
  resolveExplorationChoice,
  SKILL_BYPASS_SECURITY,
  SKILL_HIDE_IN_SHADOWS,
  SKILL_JURY_RIG,
  SKILL_MOVE_SILENTLY,
  SKILL_OPEN_LOCK,
  SKILL_PROGRAMMING,
} from './engine/explorationEvents';
import {
  BOARDING_TUBE_START,
  createShipBoardingState,
  getBoardingProgressSummary,
  getShipLiftDestination,
  getShipSectionLabel,
  handleShipBoardingZone,
  resolveBoardingRoster,
  type ShipBoardingState,
  type ShipDeckSection,
} from './engine/shipBoardingRuntime';
import {
  buildMultiFloorPrompt,
  isMultiFloorLiftZone,
  resolveDynamicPrintText,
} from './engine/sectorMultiFloorRuntime';
import { EclVm, type EclVmYield } from './engine/eclVm';
import { openSpaceportBankDialog } from './ui/spaceportBankModal';
import {
  applyShipStateToSpaceCombat,
  createInitialShipState,
  type PersistentShipState,
  rollTransitIntercept,
  syncShipStateFromSpaceCombat,
} from './engine/shipSystems';
import {
  openPostCombatLootDialog,
  openSaveLoadDialog,
} from './ui/campaignHubs';
import { createOverlandTrekState, type OverlandTrekState } from './engine/overlandTrek';
import { renderOverlandTrekHub } from './ui/overlandTrekView';
import {
  createInitialSolarNavState,
  placeShipAtBody,
  type SolarNavState,
} from './engine/solarNavigation';
import { renderLiveSolarSystemView } from './ui/solarSystemView';
import { renderInteractiveSalvationStation } from './ui/salvationStationView';
import {
  AUXILIARY_MISSIONS,
  type AuxiliaryMissionDef,
  departSectorCompanions,
  givePartyKeyItem,
  isPartyGearConfiscated,
  partyHasKeyItem,
  recruitSectorCompanion,
  resolveSkillDamageHazard,
  restorePartyGear,
  stashPartyGear,
  takePartyKeyItem,
} from './engine/specialEclSystems';
import {
  openCaptureStashDialog,
  openSoloChampionDialog,
  openSpaceportDistrictsDialog,
} from './ui/specialEclModals';
import {
  exportSaveSlotToFile,
  type GameSettings,
  getCombatStepDelayMs,
  loadGameSettings,
  openRosterManagementDialog,
  openSettingsDialog,
  promptImportSaveFile,
  saveGameSettings,
} from './ui/settingsAndRoster';
import {
  advanceGameClock,
  applyTransitRestHealing,
  attemptLockedDoorAction,
  createInitialGameClock,
  findLockedDoorAhead,
  formatGameClock,
  type GameClockState,
  getLogbookEntryById,
  resolveOgLogbookId,
  SECTOR_LOGBOOK_MAP,
  SECTOR_PASSCODE_TERMINALS,
  unlockLogbookEntries,
} from './engine/logbookAndWorld';
import {
  openLockedDoorDialog,
  openLogbookDialog,
  openPasscodeDialog,
} from './ui/logbookAndPasscodeModals';
import { openCharacterSheetDialog } from './ui/campScreen';
import {
  dismissActiveChoiceDialog,
  openExplorationChoiceDialog,
  setChoiceDialogSaveLoadHandler,
} from './ui/choiceModal';
import { openShipDrydockDialog, openTransitInterceptDialog } from './ui/shipDockModal';

class BuckRogersRemakeApp {
  private bundle!: GameDataBundle;
  private audio = new BuckRogersAudioEngine();
  private cutscenePlayer = new CutscenePlayer(this.audio);
  private dialogueOverlay = new DialogueOverlay(this.audio);
  private mode: GameplayMode = 'title';
  private party: Character[] = [];

  // PixiJS v8 engine state
  private pixiApp: Application | null = null;
  private corridorRenderer: Corridor3DRenderer | null = null;
  private isoRenderer: IsometricCombatRenderer | null = null;
  private spaceRenderer: SpaceCombatRenderer | null = null;

  // Gameplay states
  private exploration!: ExplorationState;
  private combat: CombatState | null = null;
  private lastCombatMonsters: MonsterRecord[] = [];
  private spaceCombat: SpaceCombatState | null = null;
  private selectedEnemyUid: string | null = null;
  private hoveredCombatUnitUid: string | null = null;
  private hoverIsoCell: { gx: number; gy: number } | null = null;
  private isoPointerDown = false;
  private isoDragging = false;
  private isoDragButton = 0;
  private isoDownX = 0;
  private isoDownY = 0;
  private isoLastX = 0;
  private isoLastY = 0;
  private grenadeMode: GrenadeKind | null = null;
  private combatTargetMode: {
    kind: 'medic' | 'use' | 'intimidate';
    invIndex?: number;
    itemLabel?: string;
  } | null = null;
  private selectedCombatConsumableInvIdx: number | null = null;
  private autoQuickCombat = false;
  private preCombatPartySnapshot = new Map<
    string,
    { status: Character['status']; hpCurrent: number; negativeHp: number }
  >();
  private combatAiTimer: number | null = null;
  private fullMapDialog: HTMLDialogElement | null = null;
  private fullMapCanvas: HTMLCanvasElement | null = null;
  private fullMapViewDeck: number | null = null;
  private encounterTimers: number[] = [];
  private encounterRevealLocked = false;
  private ecl1BriefingPlayed = false;
  private salvationBriefingPlayed = false;
  private derelictState: DerelictShipState = createInitialDerelictShipState();
  private campaignFlags: CampaignFlags = createInitialCampaignFlags();
  private shipState: PersistentShipState = createInitialShipState();
  private settings: GameSettings = loadGameSettings();
  private overlandStates: { mars: OverlandTrekState; venus: OverlandTrekState } = {
    mars: createOverlandTrekState('mars'),
    venus: createOverlandTrekState('venus'),
  };
  private solarNav: SolarNavState = createInitialSolarNavState();
  private gameClock: GameClockState = createInitialGameClock();
  private unlockedLogbookIds: number[] = [1];
  private unreadLogbookIds: Set<number> = new Set();
  private logbookFlashCleanupTimer: number | null = null;
  private logbookImpactTimer: number | null = null;
  private solvedPasscodes: string[] = [];
  private doorMutations: DoorMutationRecord[] = [];
  private unlockedDoorZones: Set<string> = new Set();
  private pendingDoorSealAfterCombat: {
    eclKey: string;
    x: number;
    y: number;
    facing: Direction;
    logMessage: string;
  } | null = null;
  private hubLocation: HubLocation = 'explore_3d';
  private searchMode = false;
  private pendingObjectiveAfterCombat: SectorObjective | null = null;
  private pendingAuxAfterCombat: AuxiliaryMissionDef | null = null;
  private pendingAuxAfterSpaceCombat: AuxiliaryMissionDef | null = null;
  private pendingTransitArrive: (() => void) | null = null;
  private activeBoardingContext: { shipName: string; profile: BoardingDeckProfile } | null = null;
  private shipBoardingState: ShipBoardingState | null = null;
  private eclVm: EclVm | null = null;
  private eclVmDriven = true;
  private eclVmBusy = false;
  private pendingEclVmCombat = false;
  private pendingEclVmSpaceCombat = false;
  private pendingEclVmLoot: { credits: number; itemTypes: number[] } | null = null;
  private eclVmActivePictureKey: string | null = null;
  private activeEclDialogState: { yield: EclVmYield; stage: 'dialogue' | 'prompt' } | null = null;
  private pendingOrbitalLaunchToSalvation = false;
  private coreReactorCountdown: number | null = null;
  private psycheCountdown: number | null = null;
  private vmActiveCountdown: CorridorCountdownBanner | null = null;
  private cancelActiveEscortMarch: (() => void) | null = null;

  private root = document.querySelector<HTMLElement>('#app')!;

  public async init(): Promise<void> {
    // Preload .DAX game data in the background while showing the theatrical cast collage title gate
    const dataPromise = loadGameData();

    // Stage 0: 1988 Anime OVA Cast Collage Title Page ("Click Anywhere to Start")
    // Guarantees a trusted user gesture on Safari/Chrome/Firefox to unlock Web Audio cleanly
    await this.showAttractTitleGate();

    // Stage 1: 1.5s NEO Tactical Dossier Loading Bar
    const splashStart = performance.now();
    this.root.innerHTML = `
      <div id="dossier-splash" class="flex-1 relative min-h-screen bg-slate-950 flex flex-col items-center justify-end overflow-hidden transition-opacity duration-500 opacity-100">
        <!-- Character Dossier Showcase -->
        <div class="absolute inset-0 flex items-center justify-center p-4 pb-24">
          <img
            src="/ref/art-style-dossier.jpg"
            alt="NEO Tactical Dossier"
            class="max-w-full max-h-full object-contain rounded-lg shadow-2xl border border-amber-400/40"
          />
        </div>
        <div class="pointer-events-none absolute inset-x-0 bottom-0 h-44 bg-gradient-to-t from-slate-950 via-slate-950/90 to-transparent"></div>

        <!-- Hidden video preloader so CS_INTRO_TITLE begins immediately after splash -->
        <video src="${hdAssetUrl('/hd_assets/cutscenes/CS_INTRO_TITLE.mp4')}" preload="auto" muted playsinline class="hidden"></video>

        <!-- 1.5s NEO Tactical Loading Bar -->
        <div class="relative z-10 w-full max-w-xl px-6 pb-8 space-y-2">
          <div class="flex items-center justify-between text-xs font-mono tracking-widest">
            <span class="text-amber-300 font-bold uppercase">NEO TACTICAL DOSSIER // LOADING .DAX ARCHIVES</span>
            <span id="splash-pct" class="text-sky-300 font-bold">0%</span>
          </div>
          <div class="h-2.5 w-full rounded-full bg-slate-900 border border-amber-400/50 overflow-hidden p-0.5">
            <div id="splash-bar" class="h-full rounded-full bg-gradient-to-r from-amber-400 via-yellow-200 to-sky-400 transition-[width] duration-75" style="width: 0%"></div>
          </div>
        </div>
      </div>
    `;

    // Animate progress smoothly over 1.5s while awaiting preloaded .DAX data
    const SPLASH_MS = 1500;
    const barEl = this.root.querySelector<HTMLElement>('#splash-bar');
    const pctEl = this.root.querySelector<HTMLElement>('#splash-pct');
    let rafId = 0;
    const tickBar = () => {
      const p = Math.min(1, (performance.now() - splashStart) / SPLASH_MS);
      const pct = Math.round(p * 100);
      if (barEl) barEl.style.width = `${pct}%`;
      if (pctEl) pctEl.textContent = `${pct}%`;
      if (p < 1) rafId = requestAnimationFrame(tickBar);
    };
    rafId = requestAnimationFrame(tickBar);

    const minWaitPromise = new Promise<void>((resolve) => window.setTimeout(resolve, SPLASH_MS));
    const [bundle] = await Promise.all([dataPromise, minWaitPromise]);
    cancelAnimationFrame(rafId);
    if (barEl) barEl.style.width = '100%';
    if (pctEl) pctEl.textContent = '100%';

    this.bundle = bundle;
    this.audio.loadMusicData(this.bundle.music);
    this.audio.setMuted(false);
    this.audio.setVolume(0.75);
    this.applyGameSettings(this.settings, false);
    this.audio.bindAutoplayUnlock();
    this.dialogueOverlay.setVoiceManifest(this.bundle.voiceManifest);
    this.dialogueOverlay.setSaveLoadHandler(() => this.openSaveLoadModal());
    this.dialogueOverlay.setLineRevealHandler((line) => this.handleDialogueLineShakeCue(line.id));
    setChoiceDialogSaveLoadHandler(() => this.openSaveLoadModal());
    this.party = createDefaultNeoSquad(this.bundle.rules, this.bundle.items);
    this.exploration = loadSector(this.bundle, 'ECL1_B16');

    this.setupGlobalKeys();
    this.audio.onModeChange((m) => {
      this.settings.audioMode = m;
      saveGameSettings(this.settings);
      this.updateAudioBadge();
    });

    // Brief smooth dissolve from dossier splash into intro title video
    const splashEl = this.root.querySelector<HTMLElement>('#dossier-splash');
    if (splashEl) {
      splashEl.classList.remove('opacity-100');
      splashEl.classList.add('opacity-0');
      await new Promise<void>((resolve) => window.setTimeout(resolve, 350));
    }
    this.renderTitleScreen();
  }

  private showAttractTitleGate(): Promise<void> {
    return new Promise<void>((resolve) => {
      this.root.innerHTML = `
        <div
          id="attract-title-gate"
          role="button"
          tabindex="0"
          aria-label="Click anywhere or press any key to start"
          class="flex-1 relative min-h-screen w-full bg-slate-950 overflow-hidden cursor-pointer select-none flex flex-col justify-between transition-opacity duration-400 opacity-100"
        >
          <!-- 1988 Japanese Sci-Fi Anime OVA Cast Collage Poster -->
          <img
            src="${hdAssetUrl('/hd_assets/title_cast_collage.jpg')}"
            alt="Buck Rogers: Countdown to Doomsday 1988 Anime OVA Cast Poster"
            class="absolute inset-0 w-full h-full object-cover object-center z-0 scale-[1.01]"
          />

          <!-- Top & Bottom Atmospheric Vignettes so Typography Pops -->
          <div class="pointer-events-none absolute inset-x-0 top-0 h-36 bg-gradient-to-b from-slate-950/85 via-slate-950/35 to-transparent z-10"></div>
          <div class="pointer-events-none absolute inset-x-0 bottom-0 h-64 bg-gradient-to-t from-slate-950 via-slate-950/80 to-transparent z-10"></div>

          <!-- Preload Dossier + Intro Video silently in the background -->
          <img src="/ref/art-style-dossier.jpg" alt="" class="hidden" />
          <video src="${hdAssetUrl('/hd_assets/cutscenes/CS_INTRO_TITLE.mp4')}" preload="auto" muted playsinline class="hidden"></video>

          <!-- Top Classification Strip -->
          <header class="relative z-20 flex items-center justify-between px-6 pt-5 font-mono text-[11px] tracking-[0.22em] text-amber-300/90 uppercase">
            <span class="px-3 py-1 rounded bg-slate-950/75 border border-amber-400/40 backdrop-blur-sm">
              SSI GOLD BOX // 1990 → 25TH-CENTURY OVA REMASTER
            </span>
            <span class="hidden sm:inline px-3 py-1 rounded bg-slate-950/75 border border-sky-400/40 text-sky-300 backdrop-blur-sm">
              ADLIB OPL2 + SYNTH REMASTER SOUNDTRACK
            </span>
          </header>

          <!-- Bottom Title Lockup + Click Anywhere Prompt -->
          <footer class="relative z-20 flex flex-col items-center text-center px-6 pb-10 gap-3">
            <div class="text-xs sm:text-sm font-mono tracking-[0.35em] text-sky-300 uppercase drop-shadow-[0_2px_6px_rgba(0,0,0,0.95)]">
              BUCK ROGERS IN THE 25TH CENTURY
            </div>
            <h1 class="text-3xl sm:text-5xl md:text-6xl font-black tracking-tight text-transparent bg-clip-text bg-gradient-to-b from-yellow-200 via-amber-400 to-orange-500 drop-shadow-[0_4px_20px_rgba(0,0,0,0.95)]">
              COUNTDOWN TO DOOMSDAY
            </h1>
            <div class="mt-2 inline-flex items-center gap-3 px-6 py-2.5 rounded-full bg-slate-950/85 border-2 border-amber-400/90 shadow-[0_0_28px_rgba(251,191,36,0.45)] animate-pulse">
              <span class="w-2.5 h-2.5 rounded-full bg-sky-400 shadow-[0_0_10px_#38bdf8]"></span>
              <span class="font-mono text-xs sm:text-sm font-bold tracking-[0.25em] text-amber-200 uppercase">
                CLICK ANYWHERE TO START
              </span>
              <span class="w-2.5 h-2.5 rounded-full bg-sky-400 shadow-[0_0_10px_#38bdf8]"></span>
            </div>
          </footer>
        </div>
      `;

      const gate = this.root.querySelector<HTMLElement>('#attract-title-gate');
      let started = false;

      const proceed = () => {
        if (started) return;
        started = true;
        window.removeEventListener('keydown', onKey);
        // Unlock Safari / WebKit AudioContext synchronously inside this trusted user gesture!
        this.audio.setMuted(false);
        this.audio.setVolume(0.75);
        this.audio.unlockFromGesture();
        this.audio.playSfx(10, 0);

        if (gate) {
          gate.classList.remove('opacity-100');
          gate.classList.add('opacity-0');
        }
        window.setTimeout(() => resolve(), 350);
      };

      const onKey = (e: KeyboardEvent) => {
        if (e.metaKey || e.ctrlKey || e.altKey) return;
        proceed();
      };

      gate?.addEventListener('click', proceed);
      window.addEventListener('keydown', onKey);
    });
  }

  private setupGlobalKeys(): void {
    window.addEventListener('keydown', (e) => {
      // Do not hijack keyboard navigation when user is interacting with a form control (e.g. weapon/consumable <select>)
      const targetEl = e.target;
      if (
        targetEl instanceof HTMLSelectElement ||
        targetEl instanceof HTMLInputElement ||
        targetEl instanceof HTMLTextAreaElement
      ) {
        if (e.key === 'Escape') {
          targetEl.blur();
        }
        return;
      }

      // Real-time F9 hotkey toggle: [1990 Authentic OPL2] <-> [25th-Century Synth Remaster]
      if (e.key === 'F9') {
        e.preventDefault();
        const next = this.audio.toggleMode();
        this.showToast(
          next === 'remaster'
            ? 'AUDIO [F9]: 25th-Century Synth Remaster (Sub-Bass + Chorus + Tape Echo + Space Reverb)'
            : 'AUDIO [F9]: 1990 Authentic AdLib OPL2 FM'
        );
        return;
      }

      // F10 hotkey toggle: Developer Debug Telemetry overlay (off by default)
      if (e.key === 'F10') {
        e.preventDefault();
        const nextDev = !this.dialogueOverlay.isDevDebug();
        this.dialogueOverlay.setDevDebug(nextDev);
        this.updateDevBadge();
        this.showToast(nextDev ? 'DEV DEBUG [F10]: ON (Showing DAX/OP/ID metadata)' : 'DEV DEBUG [F10]: OFF');
        return;
      }

      if (this.mode === 'explore_3d') {
        const anyModalOpen = Boolean(
          this.fullMapDialog?.open ||
            this.dialogueOverlay.isOpen() ||
            document.querySelector('dialog[open]')
        );
        if (anyModalOpen) {
          if (e.key === 'Tab' && this.fullMapDialog?.open) {
            e.preventDefault();
            this.toggleFullscreenMap();
          }
          return;
        }
        // Global RPG shortcuts available in 3D exploration & hubs
        if (e.key.toLowerCase() === 'i') {
          e.preventDefault();
          this.openGearModal();
          return;
        }
        if (this.hubLocation !== 'explore_3d') return;

        // Tab toggles full-screen 2D tactical map (SPEC.md §2 Mode 2)
        if (e.key === 'Tab') {
          e.preventDefault();
          this.toggleFullscreenMap();
          return;
        }
        if (e.key.toLowerCase() === 'x') {
          e.preventDefault();
          this.toggleSearchMode();
          return;
        }
        if (e.key === 'Enter') {
          const obj = this.getNearbySectorObjective();
          if (obj) {
            e.preventDefault();
            this.triggerSectorObjective(obj);
            return;
          }
        }
        if (e.key === 'ArrowUp' || e.key.toLowerCase() === 'w') {
          e.preventDefault();
          this.handleExploreMove(true);
        } else if (e.key === 'ArrowDown' || e.key.toLowerCase() === 's') {
          e.preventDefault();
          this.handleExploreMove(false);
        } else if (e.key === 'ArrowLeft' || e.key.toLowerCase() === 'a') {
          e.preventDefault();
          this.handleExploreTurn(-1);
        } else if (e.key === 'ArrowRight' || e.key.toLowerCase() === 'd') {
          e.preventDefault();
          this.handleExploreTurn(1);
        }
      } else if (this.mode === 'combat_iso' && this.combat) {
        if (this.dialogueOverlay.isOpen()) return;
        const keyLow = e.key.toLowerCase();
        if (this.combat.outcome !== 'ongoing') {
          if (document.querySelector('dialog[open]')) return;
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            if (this.combat.outcome === 'victory') {
              this.showCombatOutcomeOverlay();
            } else {
              this.finishCombatAndReturn();
            }
          }
          return;
        }
        if (keyLow === 'q') {
          e.preventDefault();
          this.toggleQuickAutoCombat();
          return;
        }
        if (keyLow === 'c') {
          e.preventDefault();
          this.centerIsoCameraOnActive(true);
          return;
        }
        if (e.key === '+' || e.key === '=') {
          e.preventDefault();
          this.isoRenderer?.adjustZoom(0.15);
          this.updateIsoZoomLabel();
          return;
        }
        if (e.key === '-' || e.key === '_') {
          e.preventDefault();
          this.isoRenderer?.adjustZoom(-0.15);
          this.updateIsoZoomLabel();
          return;
        }
        if (e.key === 'Escape' && (this.grenadeMode || this.combatTargetMode)) {
          e.preventDefault();
          this.grenadeMode = null;
          this.combatTargetMode = null;
          this.refreshHud();
          return;
        }
        const active = this.combat.combatants[this.combat.turnIndex];
        if (!active || active.character.side !== 0 || active.playerControlled === false || this.autoQuickCombat) return;
        if (keyLow === 't' || keyLow === 'f') {
          e.preventDefault();
          this.fireAtSelectedOrNearestEnemy();
        } else if (keyLow === 'd') {
          e.preventDefault();
          this.performPlayerStance('dodge');
        } else if (keyLow === 'g') {
          e.preventDefault();
          this.performPlayerStance('guard');
        } else if (keyLow === 'm') {
          e.preventDefault();
          this.triggerCombatMedic();
        } else if (keyLow === 'u') {
          e.preventDefault();
          this.triggerCombatConsumable();
        } else if (keyLow === 'p') {
          e.preventDefault();
          this.triggerCombatSprint();
        } else if (keyLow === 'l') {
          e.preventDefault();
          this.triggerCombatDelay();
        } else if (keyLow === 'j') {
          e.preventDefault();
          this.triggerCombatJetpack();
        } else if (keyLow === 'e' || e.key === ' ') {
          e.preventDefault();
          this.endIsoTurn();
        } else if (e.key === 'ArrowUp' || keyLow === 'w') {
          e.preventDefault();
          this.stepActiveCombatant(0, -1);
        } else if (e.key === 'ArrowDown' || keyLow === 's') {
          e.preventDefault();
          this.stepActiveCombatant(0, 1);
        } else if (e.key === 'ArrowLeft' || keyLow === 'a') {
          e.preventDefault();
          this.stepActiveCombatant(-1, 0);
        } else if (e.key === 'ArrowRight') {
          e.preventDefault();
          this.stepActiveCombatant(1, 0);
        }
      }
    });
  }

  private showToast(msg: string): void {
    let el = document.querySelector<HTMLElement>('#global-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'global-toast';
      el.className =
        'fixed bottom-4 left-1/2 -translate-x-1/2 z-[100] px-4 py-2 rounded-lg bg-slate-900/95 border border-amber-400 text-xs font-mono text-amber-200 shadow-xl transition-opacity pointer-events-none';
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.style.opacity = '1';
    window.setTimeout(() => {
      if (el) el.style.opacity = '0';
    }, 2400);
  }

  private updateDevBadge(): void {
    const on = this.dialogueOverlay.isDevDebug();
    const btn = document.querySelector<HTMLElement>('#btn-dev-debug');
    if (btn) {
      btn.textContent = on ? 'DEV: ON [F10]' : 'DEV: OFF';
      btn.className = on
        ? 'px-2 py-1 rounded text-[11px] font-mono font-bold border cursor-pointer bg-emerald-500/20 border-emerald-400 text-emerald-200'
        : 'px-2 py-1 rounded text-[11px] font-mono border cursor-pointer bg-slate-900 border-slate-700 text-slate-400 hover:border-slate-500';
    }
    this.root.querySelectorAll<HTMLElement>('.dev-only-control').forEach((el) => {
      el.classList.toggle('hidden', !on);
    });
    if (this.mode !== 'title' && this.mode !== 'party_create') {
      this.refreshHud();
    }
  }

  private updateAudioBadge(): void {
    const badge = document.querySelector<HTMLElement>('#audio-mode-badge');
    if (badge) {
      const isRemaster = this.audio.getMode() === 'remaster';
      badge.textContent = isRemaster ? 'F9: 1988 OVA OST' : 'F9: 1990 OPL2';
      badge.className = `px-2.5 py-1 rounded text-[11px] font-mono font-bold border cursor-pointer transition ${
        isRemaster
          ? 'bg-sky-500/20 border-sky-400 text-sky-200'
          : 'bg-amber-500/20 border-amber-400 text-amber-200'
      }`;
    }
    const navMute = document.querySelector<HTMLButtonElement>('#btn-nav-music');
    if (navMute) {
      const muted = this.audio.isMusicMuted();
      navMute.textContent = muted ? '🔇 MUSIC' : '🔊 MUSIC';
      navMute.title = muted ? 'Unmute background music (voices & SFX stay active)' : 'Mute background music (voices & SFX stay active)';
      navMute.className = `px-2.5 py-1 rounded text-[11px] font-mono font-bold border cursor-pointer transition ${
        muted
          ? 'bg-slate-900 border-slate-700 text-slate-400 hover:border-amber-400/60 hover:text-amber-200'
          : 'bg-amber-500/15 border-amber-400/70 text-amber-200 hover:bg-amber-400/30'
      }`;
    }
  }

  private renderTitleScreen(): void {
    this.mode = 'title';
    this.destroyPixi();
    this.root.innerHTML = `
      <div class="flex-1 relative flex flex-col justify-between min-h-screen overflow-hidden bg-slate-950">
        <!-- Stage 1: Intro Flyby (plays once, then smoothly crossfades into Stage 2) -->
        <video
          id="title-intro-video"
          src="${hdAssetUrl('/hd_assets/cutscenes/CS_INTRO_TITLE.mp4')}"
          autoplay
          muted
          playsinline
          class="absolute inset-0 w-full h-full object-cover z-0 transition-opacity duration-1000 ease-in-out opacity-100"
        ></video>
        <!-- Stage 2: Seamless Start=End Infinite Docked Orbital Loop -->
        <video
          id="title-loop-video"
          src="${hdAssetUrl('/hd_assets/cutscenes/CS_TITLE_DOCKED_LOOP.mp4')}"
          loop
          muted
          playsinline
          preload="auto"
          class="absolute inset-0 w-full h-full object-cover z-0 transition-opacity duration-1000 ease-in-out opacity-0"
        ></video>
        <!-- Subtle top & bottom theatrical vignette so the cruiser & station stay vivid in center frame -->
        <div class="pointer-events-none absolute inset-0 z-10 ova-scanlines" style="background: linear-gradient(180deg, rgba(2,6,23,0.78) 0%, rgba(2,6,23,0.05) 30%, rgba(2,6,23,0.08) 68%, rgba(2,6,23,0.9) 100%);"></div>

        <!-- Top Theatrical Header & Audio Controls -->
        <header class="relative z-20 flex flex-wrap items-start justify-between gap-4 px-6 pt-5">
          <div class="space-y-1">
            <div class="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-slate-950/75 border border-amber-400/60 text-[11px] font-mono tracking-[0.25em] text-amber-300 uppercase backdrop-blur-sm">
              1988 ANIME OVA REMAKE • PIXIJS V8 • ADLIB OPL2 / REMASTER
            </div>
            <h1 class="text-4xl sm:text-6xl font-black italic tracking-wider text-transparent bg-clip-text bg-gradient-to-r from-amber-300 via-yellow-100 to-sky-300 drop-shadow-[0_4px_18px_rgba(0,0,0,0.95)]">
              BUCK ROGERS <span class="text-amber-400">XXV</span>
            </h1>
            <div class="text-sm sm:text-lg font-mono font-bold tracking-[0.34em] text-sky-200 drop-shadow-[0_2px_10px_rgba(0,0,0,0.95)]">
              COUNTDOWN TO DOOMSDAY
            </div>
          </div>

          <div class="flex items-center gap-2">
            <button id="btn-music-mute" type="button" class="px-3 py-1.5 rounded bg-slate-950/80 hover:bg-amber-400 hover:text-slate-950 border border-amber-400/70 text-xs font-mono font-bold text-amber-200 backdrop-blur-sm transition cursor-pointer">
              🔊 MUSIC ON
            </button>
            <button id="audio-mode-badge" type="button" class="px-2.5 py-1.5 rounded text-xs font-mono font-bold border backdrop-blur-sm cursor-pointer"></button>
          </div>
        </header>

        <!-- Clean Bottom Primary Action Dock -->
        <footer class="relative z-20 px-6 pb-8 pt-8">
          <div class="flex flex-wrap items-center justify-center gap-4">
            ${
              listSaveSlots().some((s) => s.summary !== null)
                ? `<button id="btn-continue-save" type="button" class="px-7 py-3.5 rounded-lg bg-emerald-400 hover:bg-emerald-300 text-slate-950 font-mono font-black text-sm tracking-wider uppercase shadow-xl shadow-emerald-500/35 transition cursor-pointer">
                    CONTINUE SAVED GAME
                  </button>`
                : ''
            }
            <button id="btn-start-party" type="button" class="px-7 py-3.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-mono font-black text-sm tracking-wider uppercase shadow-xl shadow-amber-500/35 transition cursor-pointer">
              CREATE 6-PERSON PARTY
            </button>
            <button id="btn-quick-deploy" type="button" class="px-7 py-3.5 rounded-lg bg-sky-500/30 hover:bg-sky-400/45 border border-sky-300 text-sky-100 font-mono font-bold text-sm tracking-wider uppercase backdrop-blur-md transition cursor-pointer">
              QUICK DEPLOY NEO SQUAD
            </button>
          </div>
        </footer>
      </div>
    `;

    this.updateAudioBadge();
    const introVideo = this.root.querySelector<HTMLVideoElement>('#title-intro-video');
    const loopVideo = this.root.querySelector<HTMLVideoElement>('#title-loop-video');
    const musicMuteBtn = this.root.querySelector<HTMLButtonElement>('#btn-music-mute');

    // Keep both generated title movies permanently muted; play game's Web Audio soundtrack unmuted
    if (introVideo) introVideo.muted = true;
    if (loopVideo) loopVideo.muted = true;
    this.audio.setCutsceneDucking(false);
    this.audio.playTrack('OST_TITLE');

    let inDockedLoop = false;

    const transitionToDockedLoop = () => {
      if (inDockedLoop || !introVideo || !loopVideo) return;
      inDockedLoop = true;
      loopVideo.muted = true;
      loopVideo.currentTime = 0;
      void loopVideo.play();
      loopVideo.classList.remove('opacity-0');
      loopVideo.classList.add('opacity-100');
      introVideo.classList.remove('opacity-100');
      introVideo.classList.add('opacity-0');
      window.setTimeout(() => {
        if (inDockedLoop) introVideo.pause();
      }, 1050);
    };

    // Start 1s crossfade right before the intro flyby ends so there's zero pause or seam
    introVideo?.addEventListener('timeupdate', () => {
      if (!inDockedLoop && introVideo.duration && introVideo.currentTime >= introVideo.duration - 0.9) {
        transitionToDockedLoop();
      }
    });
    introVideo?.addEventListener('ended', transitionToDockedLoop);

    this.root.querySelector('#audio-mode-badge')?.addEventListener('click', () => {
      this.audio.toggleMode();
    });
    this.root.querySelector('#btn-dev-debug')?.addEventListener('click', () => {
      this.dialogueOverlay.setDevDebug(!this.dialogueOverlay.isDevDebug());
      this.updateDevBadge();
    });

    const syncMuteLabel = () => {
      if (!musicMuteBtn) return;
      if (this.audio.isMusicMuted()) {
        musicMuteBtn.textContent = '🔇 MUSIC OFF';
      } else if (this.audio.isBlockedByAutoplay()) {
        musicMuteBtn.textContent = '▶ CLICK FOR MUSIC';
      } else {
        musicMuteBtn.textContent = '🔊 MUSIC ON';
      }
    };
    this.audio.onStateChange(syncMuteLabel);
    syncMuteLabel();

    musicMuteBtn?.addEventListener('click', () => {
      // If Safari blocked autoplay (or mousedown just unlocked it on this click), start audio instead of muting it
      if (!this.audio.isMusicMuted() && (this.audio.isBlockedByAutoplay() || this.audio.wasJustUnlocked())) {
        this.audio.unlockFromGesture();
        this.audio.playTrack('OST_TITLE');
        syncMuteLabel();
        return;
      }
      // Mute ONLY background music so voices & SFX stay active throughout the game!
      this.audio.setMusicMuted(!this.audio.isMusicMuted());
      if (!this.audio.isMusicMuted()) {
        this.audio.unlockFromGesture();
        this.audio.playTrack('OST_TITLE');
      }
      syncMuteLabel();
    });

    this.root.querySelector('#btn-continue-save')?.addEventListener('click', () => {
      this.audio.setCutsceneDucking(false);
      this.openSaveLoadModal();
    });
    this.root.querySelector('#btn-start-party')?.addEventListener('click', () => {
      this.audio.setCutsceneDucking(false);
      this.audio.playTrack('OST_TITLE');
      this.openPartyCreator();
    });
    this.root.querySelector('#btn-quick-deploy')?.addEventListener('click', () => {
      this.audio.setCutsceneDucking(false);
      this.audio.playTrack('OST_EXPLORE');
      this.resetCampaignForNewGame(createDefaultNeoSquad(this.bundle.rules, this.bundle.items));
      this.enterGameWorkspace('explore_3d');
    });
  }

  private resetCampaignForNewGame(party: Character[]): void {
    this.party = party;
    this.campaignFlags = createInitialCampaignFlags();
    this.shipState = createInitialShipState();
    this.overlandStates = {
      mars: createOverlandTrekState('mars'),
      venus: createOverlandTrekState('venus'),
    };
    this.gameClock = createInitialGameClock();
    this.unlockedLogbookIds = [1];
    this.unreadLogbookIds.clear();
    this.solvedPasscodes = [];
    this.doorMutations = [];
    this.unlockedDoorZones = new Set();
    this.pendingDoorSealAfterCombat = null;
    this.dismissAllActiveDialogs();
    this.hubLocation = 'explore_3d';
    this.searchMode = false;
    this.pendingObjectiveAfterCombat = null;
    this.pendingAuxAfterCombat = null;
    this.pendingAuxAfterSpaceCombat = null;
    this.pendingTransitArrive = null;
    this.ecl1BriefingPlayed = false;
    this.salvationBriefingPlayed = false;
    this.derelictState = createInitialDerelictShipState();
    this.fullMapViewDeck = null;
    this.activeBoardingContext = null;
    this.shipBoardingState = null;
    this.cancelActiveEscortMarch?.();
    this.cancelActiveEscortMarch = null;
    this.eclVm = null;
    this.eclVmBusy = false;
    this.pendingEclVmCombat = false;
    this.pendingEclVmSpaceCombat = false;
    this.pendingEclVmLoot = null;
    this.eclVmActivePictureKey = null;
    this.coreReactorCountdown = null;
    this.psycheCountdown = null;
    this.vmActiveCountdown = null;
    this.initOrSyncEclVm(1, 16);
    this.combat = null;
    this.spaceCombat = null;
    this.exploration = loadSector(this.bundle, 'ECL1_B16', this.doorMutations);
  }

  private awardLivingPartyXp(totalXp: number): number {
    if (totalXp <= 0) return 0;
    const living = this.party.filter((c) => c.status !== 'Dead');
    if (living.length === 0) return 0;
    const share = Math.floor(totalXp / living.length);
    for (const ch of living) ch.xp += share;
    return share;
  }

  private applyPendingDoorSealIfAny(): void {
    const pending = this.pendingDoorSealAfterCombat;
    if (!pending) return;
    this.pendingDoorSealAfterCombat = null;
    if (this.exploration.sector.eclKey !== pending.eclKey) return;
    const mut = sealDoorOneWay(
      this.exploration.geo,
      pending.eclKey,
      pending.x,
      pending.y,
      pending.facing
    );
    if (mut) {
      this.doorMutations.push(mut);
      this.audio.playSfx(9, 0);
      this.appendLog(
        `ONE-WAY BLAST SEAL: ${pending.logMessage} (Exit doorway sealed behind squad!)`,
        'hazard'
      );
      this.showToast('DOOR SEALED BEHIND YOU (1-WAY BULKHEAD)!');
      this.refreshHud();
    }
  }

  private applyEclDoorRule(
    rule: EclDoorEventRule,
    prevX: number,
    prevY: number,
    enteredFacing: Direction,
    eventId: number
  ): void {
    const eclKey = this.exploration.sector.eclKey;
    const zoneKey = `zone:${eclKey}:${eventId}`;

    if (rule.kind === 'step_back_locked') {
      if (this.unlockedDoorZones.has(zoneKey)) return;
      const bounceBack = (msg: string) => {
        this.exploration.x = prevX;
        this.exploration.y = prevY;
        markVisibleExplored(this.exploration);
        this.corridorRenderer?.triggerLerp('backward');
        this.audio.playSfx(9, 0);
        this.appendLog(msg, 'hazard');
        this.showToast(msg);
        this.refreshHud();
      };
      openLockedDoorDialog(
        this.party,
        this.bundle.rules,
        `${this.exploration.sector.label} // LOCKED ACCESS (ZONE ${eventId})`,
        {
          onPick: () => {
            const best = this.party
              .filter((c) => c.status === 'Okay' && c.hpCurrent > 0)
              .map((c) => ({
                c,
                pct: Math.max(
                  getSkillTotal(this.bundle.rules, c, SKILL_OPEN_LOCK),
                  getSkillTotal(this.bundle.rules, c, SKILL_BYPASS_SECURITY)
                ),
              }))
              .sort((a, b) => b.pct - a.pct)[0];
            const pct = Math.max(25, best?.pct ?? 35);
            const roll = evaluateSkillCheck(pct, 2);
            if (roll.success) {
              this.unlockedDoorZones.add(zoneKey);
              this.playNarratorCallout('sys_ok_bypass');
              const msg = `${best?.c.name ?? 'Squad'} bypassed the security lock (Zone ${eventId})!`;
              this.appendLog(msg, 'victory');
              this.showToast(msg);
              this.refreshHud();
            } else {
              this.playNarratorCallout('sys_fail_alarm');
              bounceBack(`${best?.c.name ?? 'Squad'} failed to pick the lock — pushed back outside doorway!`);
            }
          },
          onBash: () => {
            const best = this.party
              .filter((c) => c.status === 'Okay' && c.hpCurrent > 0)
              .sort((a, b) => (b.abilities[0] ?? 10) - (a.abilities[0] ?? 10))[0];
            const pct = Math.min(90, Math.max(25, (best?.abilities[0] ?? 12) * 4));
            const roll = evaluateSkillCheck(pct, 2);
            if (roll.success) {
              this.unlockedDoorZones.add(zoneKey);
              this.audio.playSfx(12, 0);
              const msg = `${best?.name ?? 'Squad'} forced the locked bulkhead open (Zone ${eventId})!`;
              this.appendLog(msg, 'victory');
              this.showToast(msg);
              this.refreshHud();
            } else {
              this.playNarratorCallout('sys_fail_alarm');
              bounceBack(`${best?.name ?? 'Squad'} couldn't force the door — forced back outside!`);
            }
          },
        }
      );
      // If the user dismisses/cancels the modal without unlocking, bounce back cleanly!
      const dlg = document.querySelector<HTMLDialogElement>('#locked-door-dialog');
      dlg?.addEventListener('close', () => {
        if (!this.unlockedDoorZones.has(zoneKey) && this.exploration.x !== prevX || this.exploration.y !== prevY) {
          if (!this.unlockedDoorZones.has(zoneKey)) {
            bounceBack(rule.logMessage || 'Locked door blocks entry — forced back outside.');
          }
        }
      });
      return;
    }

    if (rule.kind === 'step_back_forced') {
      const tx = rule.targetX !== undefined ? Math.max(0, Math.min(15, rule.targetX)) : prevX;
      const ty = rule.targetY !== undefined ? Math.max(0, Math.min(15, rule.targetY)) : prevY;
      this.exploration.x = tx;
      this.exploration.y = ty;
      if (rule.targetFacing !== undefined) {
        this.exploration.facing = rule.targetFacing;
      }
      markVisibleExplored(this.exploration);
      this.corridorRenderer?.triggerLerp('backward');
      this.audio.playSfx(9, 0);
      this.appendLog(`FORCED BACK: ${rule.logMessage} -> (${tx}, ${ty})`, 'hazard');
      this.showToast(rule.logMessage || `Forced back out of doorway to (${tx}, ${ty})!`);
      this.refreshHud();
      return;
    }

    if (rule.kind === 'seal_door_one_way') {
      const mut = sealDoorOneWay(
        this.exploration.geo,
        eclKey,
        this.exploration.x,
        this.exploration.y,
        enteredFacing
      );
      if (mut) {
        this.doorMutations.push(mut);
        this.audio.playSfx(9, 0);
        this.appendLog(`ONE-WAY SEAL: ${rule.logMessage}`, 'hazard');
        this.showToast('DOOR SEALED BEHIND YOU (1-WAY BULKHEAD)!');
        this.refreshHud();
      }
      return;
    }

    if (rule.kind === 'teleport' && rule.targetX !== undefined && rule.targetY !== undefined) {
      this.exploration.x = Math.max(0, Math.min(15, rule.targetX));
      this.exploration.y = Math.max(0, Math.min(15, rule.targetY));
      if (rule.targetFacing !== undefined) {
        this.exploration.facing = rule.targetFacing;
      }
      markVisibleExplored(this.exploration);
      this.corridorRenderer?.triggerLerp('forward');
      this.audio.playSfx(10, 0);
      this.appendLog(`TRANSIT: ${rule.logMessage} -> (${this.exploration.x}, ${this.exploration.y})`, 'info');
      this.showToast(`Moved to (${this.exploration.x}, ${this.exploration.y}).`);
      this.refreshHud();
    }
  }

  private applyGameSettings(next: GameSettings, persist = true): void {
    const prevMusicVol = this.settings.musicVolume;
    this.settings = { ...next };
    if (persist) saveGameSettings(this.settings);
    this.audio.setMuted(false);
    this.audio.setMusicVolume(this.settings.musicVolume);
    if (persist && this.settings.musicVolume > 0.001 && this.settings.musicVolume !== prevMusicVol && this.audio.isMusicMuted()) {
      this.audio.setMusicMuted(false);
    }
    this.audio.setVoiceVolume(this.settings.voiceVolume);
    this.audio.setVoiceMuted(this.settings.voiceVolume <= 0.001);
    this.audio.setSfxVolume(this.settings.sfxEnabled ? 0.85 : 0);
    if (this.audio.getMode() !== this.settings.audioMode) {
      this.audio.setMode(this.settings.audioMode);
    }
    this.dialogueOverlay.setDevDebug(this.settings.devDebug);
    this.dialogueOverlay.setTextSpeed(this.settings.textSpeed);
    this.updateAudioBadge();
    this.updateDevBadge();
  }

  private unlockAndAnnounceLogbook(
    ids: number[],
    opts?: { context?: string; silent?: boolean }
  ): number[] {
    const added = unlockLogbookEntries(this.unlockedLogbookIds, ids);
    if (added.length === 0) return [];
    for (const id of added) {
      this.unreadLogbookIds.add(id);
    }
    const labels = added.map((id) => {
      const entry = getLogbookEntryById(id);
      return entry ? `${entry.code}: ${entry.title}` : `Entry #${id}`;
    });
    const ctxSuffix = opts?.context ? ` (${opts.context})` : '';
    this.appendLog(`LOGBOOK DECRYPTED: ${labels.join(' • ')}${ctxSuffix}`, 'victory');
    this.updateLogbookButtonAlert(false);
    if (!opts?.silent) {
      this.triggerLogbookFlashNotice(added);
    }
    return added;
  }

  private openLogbookAndClearAlert(initialEntryId?: number): void {
    const unreadList = Array.from(this.unreadLogbookIds);
    const targetId =
      initialEntryId ?? (unreadList.length > 0 ? unreadList[unreadList.length - 1] : undefined);
    this.unreadLogbookIds.clear();
    this.updateLogbookButtonAlert(false);
    openLogbookDialog(this.unlockedLogbookIds, targetId);
  }

  private updateLogbookButtonAlert(withImpactSurge = false): void {
    const btn = this.root.querySelector<HTMLButtonElement>('#btn-nav-logbook');
    if (!btn) return;
    const unreadCount = this.unreadLogbookIds.size;
    if (unreadCount > 0) {
      btn.classList.add('ova-logbook-electrified');
      btn.setAttribute(
        'aria-label',
        `Open Logbook — ${unreadCount} unread ${unreadCount === 1 ? 'entry' : 'entries'}`
      );
      btn.title = `NEW LOGBOOK DATA DECRYPTED (${unreadCount} unread) — Click to read!`;
      if (btn.dataset.unreadCount !== String(unreadCount)) {
        btn.dataset.unreadCount = String(unreadCount);
        btn.innerHTML = `
          <svg class="ova-logbook-arcs" viewBox="0 0 140 40" preserveAspectRatio="none" aria-hidden="true">
            <polyline class="ova-logbook-arc-primary" points="4,6 18,2 30,8 46,2 64,7 82,2 102,8 120,2 136,6 138,20 135,34 118,38 98,32 78,38 56,33 36,38 18,33 4,35 2,20 4,6" />
            <polyline class="ova-logbook-arc-secondary" points="6,35 24,39 42,32 62,38 86,33 108,39 134,34 137,16 133,4 110,9 88,2 66,8 40,2 20,9 5,5 3,22 6,35" />
          </svg>
          <span class="relative z-10 inline-flex items-center gap-1.5">
            <span>📖 LOGBOOK</span>
            <span class="px-1.5 py-0.2 rounded-full bg-amber-300 text-slate-950 font-black text-[10px] leading-tight shadow-[0_0_8px_rgba(250,204,21,0.95)]">⚡${unreadCount}</span>
          </span>
        `;
      }
      if (withImpactSurge) {
        btn.classList.remove('ova-logbook-impact');
        void btn.offsetWidth;
        btn.classList.add('ova-logbook-impact');
      }
    } else if (btn.dataset.unreadCount || btn.classList.contains('ova-logbook-electrified')) {
      delete btn.dataset.unreadCount;
      btn.classList.remove('ova-logbook-electrified', 'ova-logbook-impact');
      btn.removeAttribute('aria-label');
      btn.title = 'Open NEO Tactical Logbook';
      btn.textContent = '📖 LOGBOOK';
    }
  }

  private triggerLogbookFlashNotice(addedIds: number[]): void {
    if (this.logbookFlashCleanupTimer !== null) {
      window.clearTimeout(this.logbookFlashCleanupTimer);
      this.logbookFlashCleanupTimer = null;
    }
    if (this.logbookImpactTimer !== null) {
      window.clearTimeout(this.logbookImpactTimer);
      this.logbookImpactTimer = null;
    }
    const existing = document.getElementById('ova-logbook-flash');
    if (existing) {
      try {
        if ('hidePopover' in existing && typeof (existing as HTMLElement).hidePopover === 'function') {
          (existing as HTMLElement).hidePopover();
        }
      } catch {
        // Ignore if not currently open
      }
      existing.remove();
    }

    const firstEntry = getLogbookEntryById(addedIds[addedIds.length - 1] ?? addedIds[0]);
    const subtitle =
      addedIds.length === 1 && firstEntry
        ? `${firstEntry.code} // ${firstEntry.title}`
        : `+${addedIds.length} NEW MISSION ENTRIES DECRYPTED`;
    const announcement = `Logbook updated: ${subtitle}. Open Logbook to read.`;

    // Compute exact flight trajectory from viewport center straight into the LOGBOOK nav button
    let dx = `${Math.round(-window.innerWidth * 0.3)}px`;
    let dy = `${Math.round(-window.innerHeight * 0.44)}px`;
    const btn = this.root.querySelector<HTMLElement>('#btn-nav-logbook');
    if (btn) {
      const rect = btn.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        dx = `${Math.round(rect.left + rect.width / 2 - window.innerWidth / 2)}px`;
        dy = `${Math.round(rect.top + rect.height / 2 - window.innerHeight / 2)}px`;
      }
    }

    const layer = document.createElement('div');
    layer.id = 'ova-logbook-flash';
    layer.className = 'ova-logbook-flash-layer';
    layer.setAttribute('popover', 'manual');
    layer.setAttribute('role', 'status');
    layer.setAttribute('aria-live', 'polite');
    layer.style.setProperty('--lb-dx', dx);
    layer.style.setProperty('--lb-dy', dy);

    const safeSub = subtitle
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');

    layer.innerHTML = `
      <div class="ova-logbook-flash-card relative rounded-2xl border-2 border-cyan-300/95 bg-slate-950/95 px-7 py-5 text-center shadow-[0_0_45px_rgba(56,189,248,0.85),inset_0_0_24px_rgba(14,165,233,0.3)] ova-scanlines">
        <div class="ova-logbook-burst-ring" aria-hidden="true"></div>
        <div class="inline-flex items-center gap-2 px-2.5 py-0.5 rounded-full bg-cyan-500/20 border border-cyan-300/70 font-mono text-[10px] font-bold tracking-[0.22em] text-cyan-200 uppercase mb-1.5">
          <span>⚡ SCOT.DOS // TELEMETRY DECRYPTED</span>
        </div>
        <div class="text-2xl sm:text-3xl font-black italic tracking-wider text-amber-300 drop-shadow-[0_0_16px_rgba(250,204,21,0.9)]">
          📖 LOGBOOK UPDATED
        </div>
        <div class="mt-1.5 font-mono text-xs sm:text-sm font-bold tracking-wide text-cyan-100 uppercase">
          ${safeSub}
        </div>
        <div class="mt-2 font-mono text-[10px] tracking-[0.2em] text-amber-200/80 uppercase">
          CLICK [LOGBOOK] TO READ ENTRY
        </div>
      </div>
    `;
    document.body.appendChild(layer);

    if (typeof (layer as HTMLElement).showPopover === 'function') {
      try {
        (layer as HTMLElement).showPopover();
      } catch {
        // Fallback to fixed z-index layer
      }
    }

    if ('ariaNotify' in document && typeof (document as Document & { ariaNotify?: (msg: string) => void }).ariaNotify === 'function') {
      try {
        (document as Document & { ariaNotify?: (msg: string) => void }).ariaNotify?.(announcement);
      } catch {
        // Live region fallback handles announcement
      }
    }

    this.audio.playLogbookUpdatedSfx();

    const prefersReduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    const card = layer.querySelector<HTMLElement>('.ova-logbook-flash-card');
    const cleanup = () => {
      if (this.logbookFlashCleanupTimer !== null) {
        window.clearTimeout(this.logbookFlashCleanupTimer);
        this.logbookFlashCleanupTimer = null;
      }
      try {
        if ('hidePopover' in layer && typeof (layer as HTMLElement).hidePopover === 'function') {
          (layer as HTMLElement).hidePopover();
        }
      } catch {
        // Ignore
      }
      layer.remove();
    };

    // Impact-surge the LOGBOOK button right as the spinning notice docks into it
    this.logbookImpactTimer = window.setTimeout(() => {
      this.logbookImpactTimer = null;
      if (this.unreadLogbookIds.size > 0) {
        this.updateLogbookButtonAlert(!prefersReduced);
      }
    }, prefersReduced ? 120 : 1960);

    if (card) {
      card.addEventListener('animationend', cleanup, { once: true });
      // Modern Web Guidance: if reduced motion/styles prevent animations from running, don't hang forever
      if (typeof card.getAnimations === 'function' && card.getAnimations().length === 0) {
        this.logbookFlashCleanupTimer = window.setTimeout(cleanup, 1900);
        return;
      }
    }
    this.logbookFlashCleanupTimer = window.setTimeout(cleanup, 2450);
  }

  private unlockSectorLogbook(eclKey: string): void {
    const ids = SECTOR_LOGBOOK_MAP[eclKey];
    if (!ids || ids.length === 0) return;
    this.unlockAndAnnounceLogbook(ids, { context: eclKey });
  }

  private openSettingsModal(): void {
    openSettingsDialog(this.settings, {
      onApply: (next) => {
        this.applyGameSettings(next, true);
        this.showToast(`Settings saved (${next.audioMode.toUpperCase()} • Combat ${next.combatSpeed.toUpperCase()}).`);
      },
    });
  }

  private openRosterModal(): void {
    openRosterManagementDialog(this.bundle, this.party, {
      onUpdated: () => {
        this.refreshHud();
        if (this.hubLocation !== 'explore_3d') this.renderActiveHub();
      },
      onLog: (msg, tone) => this.appendLog(msg, tone),
      onToast: (msg) => this.showToast(msg),
    });
  }

  private openSpaceportDistrictsModal(portName?: string, flavor?: string, onClose?: () => void): void {
    openSpaceportDistrictsDialog(
      this.bundle,
      this.party,
      {
        onUpdated: () => {
          this.refreshHud();
          if (this.hubLocation !== 'explore_3d') this.renderActiveHub();
        },
        onOpenDrydock: () => this.openDrydockModal(),
        onOpenBankOfLuna: (pn) => this.openSpaceportBankModal(pn ?? portName),
        onClose,
        onLog: (msg, tone) => this.appendLog(msg, tone),
        onToast: (msg) => this.showToast(msg),
      },
      portName || flavor ? { portName, flavor } : undefined
    );
  }

  private openSpaceportBankModal(portName?: string): void {
    openSpaceportBankDialog(
      this.party,
      this.campaignFlags,
      {
        onUpdated: () => {
          this.refreshHud();
          if (this.hubLocation !== 'explore_3d') this.renderActiveHub();
        },
        onOpenDrydock: () => this.openDrydockModal(),
        onOpenDistricts: () => this.openSpaceportDistrictsModal(portName),
        onOpenRendezvous: () => {
          const obj = SECTOR_OBJECTIVES['ECL6_B99'];
          if (obj) this.triggerSectorObjective(obj);
        },
        onReturnSolar: () => this.openHub('solar_map'),
        onLog: (msg, tone) => this.appendLog(msg, tone),
        onToast: (msg) => this.showToast(msg),
      },
      portName ? { portName } : undefined
    );
  }

  private ensureGearRestoredIfConfiscated(contextLabel: string): void {
    if (!isPartyGearConfiscated(this.party)) return;
    const count = restorePartyGear(this.party);
    if (count > 0) {
      this.appendLog(`STASH RECOVERY (${contextLabel}): Restored ${count} confiscated items to squad inventory.`, 'victory');
      this.showToast(`Recovered ${count} confiscated items from security locker!`);
    }
  }

  private animateGuardReactions(reactions?: GuardReactionResult[]): void {
    if (!reactions || reactions.length === 0 || !this.combat) return;
    for (const r of reactions) {
      const tgt = this.combat.combatants.find((c) => c.character.uid === r.targetUid);
      this.audio.playSfx(r.soundCmd, 0);
      if (tgt) {
        this.isoRenderer?.triggerWeaponAttack(
          r.guardUid,
          r.targetUid,
          r.guardX,
          r.guardY,
          tgt.x,
          tgt.y,
          r.attackKind,
          r.hit,
          r.damage
        );
      }
    }
  }

  private openPartyCreator(): void {
    this.mode = 'party_create';
    this.destroyPixi();
    this.root.innerHTML = `<div id="party-creator-mount" class="flex-1"></div>`;
    const mount = this.root.querySelector<HTMLElement>('#party-creator-mount')!;
    const creator = new PartyCreatorUI(mount, this.bundle.rules, this.bundle.items, {
      onBackToTitle: () => {
        this.renderTitleScreen();
      },
      onLaunchCampaign: (p) => {
        this.resetCampaignForNewGame(p);
        this.enterGameWorkspace('explore_3d');
      },
    });
    creator.render();
  }

  private destroyPixi(): void {
    if (this.pixiApp) {
      this.pixiApp.destroy(true);
      this.pixiApp = null;
    }
    this.corridorRenderer = null;
    this.isoRenderer = null;
    this.spaceRenderer = null;
  }

  private async enterGameWorkspace(initialMode: 'explore_3d' | 'combat_iso' | 'space_combat'): Promise<void> {
    this.mode = initialMode;
    this.destroyPixi();

    const devOn = this.dialogueOverlay.isDevDebug();
    const devCls = devOn ? '' : 'hidden';

    this.root.innerHTML = `
      <div class="h-screen max-h-screen flex flex-col overflow-hidden bg-slate-950">
      <!-- Top NEO Tactical Bar -->
      <nav class="shrink-0 flex flex-wrap items-center justify-between gap-2 px-4 py-2 bg-slate-900 border-b border-amber-400/40">
        <div class="flex flex-wrap items-center gap-3">
          <span class="font-black italic text-amber-300 tracking-wider">BUCK ROGERS XXV</span>
          <div class="flex flex-wrap items-center gap-1.5 text-xs font-mono">
            <button id="btn-nav-gear" type="button" title="Open Character Sheet, Gear &amp; Marching Order [I]" class="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-amber-400/50 text-amber-200 cursor-pointer">SHEET / GEAR [I]</button>
            <button id="btn-nav-logbook" type="button" class="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-cyan-400/50 text-cyan-200 cursor-pointer">📖 LOGBOOK</button>
            <button id="btn-nav-saveload" type="button" class="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-sky-400/50 text-sky-200 cursor-pointer">SAVE / LOAD</button>
            <button id="btn-nav-settings" type="button" class="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-200 cursor-pointer">⚙ SETTINGS</button>
            <button data-nav-mode="explore_3d" type="button" class="dev-only-control ${devCls} nav-tab px-2.5 py-1 rounded border cursor-pointer">1: 3D</button>
            <button data-nav-mode="combat_iso" type="button" class="dev-only-control ${devCls} nav-tab px-2.5 py-1 rounded border cursor-pointer">3: ISO</button>
            <button data-nav-mode="space_combat" type="button" class="dev-only-control ${devCls} nav-tab px-2.5 py-1 rounded border cursor-pointer">4: SPACE</button>
            <button id="btn-nav-party" type="button" class="dev-only-control ${devCls} px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 cursor-pointer">PARTY</button>
          </div>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <span id="nav-mission-pill" class="hidden md:inline-block px-2.5 py-1 rounded bg-slate-950/90 border border-sky-500/40 text-[11px] font-mono text-sky-200 max-w-[280px] truncate"></span>
          <select id="sel-sector" aria-label="Select Sector" class="dev-only-control ${devCls} rounded bg-slate-950 border border-slate-700 px-2 py-1 text-[11px] font-mono text-amber-200">
            ${SECTOR_LIST.map(
              (s) => `<option value="${s.eclKey}" ${s.eclKey === this.exploration.sector.eclKey ? 'selected' : ''}>${s.label}</option>`
            ).join('')}
          </select>
          <select id="sel-cutscene" aria-label="Cutscene Theater" class="dev-only-control ${devCls} rounded bg-slate-950 border border-slate-700 px-2 py-1 text-[11px] font-mono text-sky-200 max-w-[190px]">
            <option value="">CUTSCENE THEATER...</option>
            ${this.bundle.cutscenes.cutscenes.map((c) => `<option value="${c.id}">${c.id}</option>`).join('')}
          </select>
          <button id="btn-nav-music" type="button" class="px-2.5 py-1 rounded text-[11px] font-mono font-bold border cursor-pointer"></button>
          <button id="audio-mode-badge" type="button" class="px-2.5 py-1 rounded text-[11px] font-mono font-bold border cursor-pointer"></button>
          <button id="btn-dev-debug" type="button" title="Toggle Developer Debug Metadata [F10]" class="px-2 py-1 rounded text-[11px] font-mono border cursor-pointer bg-slate-900 border-slate-700 text-slate-400">DEV: OFF</button>
          <button id="btn-victory-trigger" type="button" class="dev-only-control ${devCls} px-2.5 py-1 rounded bg-amber-400/20 hover:bg-amber-400/35 border border-amber-400 text-[11px] font-mono font-bold text-amber-200 cursor-pointer">VICTORY 2×3</button>
        </div>
      </nav>

      <!-- Main Viewport + Tactical Side Panel -->
      <div class="flex-1 grid grid-cols-1 lg:grid-cols-12 min-h-0 overflow-hidden">
        <!-- PixiJS v8 Canvas Viewport -->
        <div class="lg:col-span-8 relative bg-slate-950 min-h-0 flex flex-col overflow-hidden">
          <div id="pixi-host" class="relative flex-1 min-h-0 overflow-hidden ova-scanlines">
            <div id="hub-overlay-mount" class="hidden absolute inset-0 z-20"></div>
            <div id="iso-zoom-controls" class="hidden absolute bottom-2 right-2 z-10 flex items-center gap-1 rounded-md bg-slate-950/90 border border-sky-400/50 p-1 text-[11px] font-mono shadow-lg">
              <button id="iso-zoom-out" type="button" title="Zoom Out [-]" class="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-sky-200 font-bold cursor-pointer">−</button>
              <button id="iso-zoom-reset" type="button" title="Reset Zoom to 100%" class="px-1.5 py-0.5 rounded bg-slate-900 hover:bg-slate-800 text-amber-200 font-bold min-w-[42px] text-center cursor-pointer">100%</button>
              <button id="iso-zoom-in" type="button" title="Zoom In [+]" class="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-sky-200 font-bold cursor-pointer">+</button>
              <button id="iso-zoom-fit" type="button" title="Fit Active Battlefield to View" class="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-emerald-300 font-bold cursor-pointer">FIT</button>
              <button id="iso-zoom-center" type="button" title="Center on Active Operative [C]" class="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-amber-300 font-bold cursor-pointer">⌖</button>
            </div>
          </div>
          <!-- Mode Action Bar -->
          <div id="mode-controls" class="shrink-0 bg-slate-900/95 border-t border-slate-800 px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs font-mono"></div>
        </div>

        <!-- Right HUD: Minimap / Combat Tracker + Party Roster + Combat/Event Log -->
        <aside class="lg:col-span-4 bg-slate-900/90 border-l border-slate-800 p-3 flex flex-col gap-2.5 min-h-0 overflow-y-auto">
          <div class="flex items-start gap-3">
            <div id="hud-radar-block" class="shrink-0">
              <div class="flex items-center justify-between text-[10px] font-mono text-sky-300 mb-1">
                <span>2D RADAR</span>
                <button id="btn-full-map" type="button" class="text-amber-300 hover:underline cursor-pointer">[TAB]</button>
              </div>
              <canvas id="hud-minimap" width="416" height="416" class="w-[208px] h-[208px] rounded border border-sky-400/50 bg-slate-950 block"></canvas>
            </div>
            <div id="mode-telemetry" class="flex-1 text-xs font-mono space-y-1.5 min-w-0"></div>
          </div>

          <!-- ISO Combat Initiative & Hostiles Tracker (replaces 2D Radar during combat_iso) -->
          <div id="hud-combat-tracker" class="hidden space-y-2"></div>

          <!-- 6-Person Party Roster Strip -->
          <div class="space-y-1.5">
            <div class="flex items-center justify-between gap-2">
              <span class="text-[11px] font-mono font-bold text-amber-300 uppercase tracking-wider">SQUAD STATUS</span>
              <span class="text-[9px] font-mono text-sky-300/80 uppercase">CLICK OPERATIVE FOR STATS &amp; GEAR</span>
            </div>
            <div id="hud-party-grid" class="grid grid-cols-2 gap-1.5"></div>
          </div>

          <!-- Tactical Log -->
          <div class="flex-1 flex flex-col min-h-[120px]">
            <div class="text-[11px] font-mono font-bold text-sky-300 uppercase tracking-wider mb-1">TACTICAL LOG</div>
            <div id="hud-log" class="flex-1 rounded bg-slate-950 border border-slate-800 p-2 font-mono text-[11px] space-y-1 overflow-y-auto"></div>
          </div>
        </aside>
      </div>
      </div>
    `;

    // Fullscreen Tab Tactical Map Dialog (Mode 2)
    if (!this.fullMapDialog) {
      this.fullMapDialog = document.createElement('dialog');
      this.fullMapDialog.className = 'ova-dialog';
      this.fullMapDialog.setAttribute('aria-labelledby', 'full-map-title');
      this.fullMapDialog.innerHTML = `
        <div class="bg-slate-950 border-2 border-sky-400/80 rounded-xl p-4 w-[min(92vw,680px)] text-slate-100">
          <div class="flex items-center justify-between mb-2">
            <h1 id="full-map-title" class="text-sm font-mono font-bold text-amber-300 uppercase">FULL-SCREEN TACTICAL MAP (MODE 2)</h1>
            <form method="dialog">
              <button value="close" autofocus class="px-3 py-1 rounded bg-slate-800 border border-sky-400/50 text-xs font-mono cursor-pointer">CLOSE [TAB / ESC]</button>
            </form>
          </div>
          <div id="full-map-deck-bar" class="hidden mb-2.5 flex flex-wrap items-center gap-1 font-mono text-[11px]"></div>
          <canvas id="fullscreen-map-canvas" width="600" height="600" class="w-full h-auto rounded border border-sky-400/40 block"></canvas>
          <div class="mt-2 flex justify-between text-[11px] font-mono text-slate-400">
            <span>CYAN = Open Door • AMBER = 1-Way • RED = Locked/Sealed • YELLOW ARROW = Facing</span>
            <span id="full-map-sector"></span>
          </div>
        </div>
      `;
      this.fullMapDialog.addEventListener('keydown', (ev) => {
        const part = this.getActiveFloorPartition();
        if (!part || part.regions.length === 0) return;
        const activeReg = this.getCurrentFloorRegionId();
        const curReg = this.fullMapViewDeck ?? activeReg;
        const curIdx = Math.max(0, part.regions.findIndex((r) => r.id === curReg));
        if (ev.key === '[' || ev.key === 'ArrowLeft') {
          ev.preventDefault();
          const nextIdx = Math.max(0, curIdx - 1);
          this.fullMapViewDeck = part.regions[nextIdx].id;
          this.renderFullscreenMapModal();
        } else if (ev.key === ']' || ev.key === 'ArrowRight') {
          ev.preventDefault();
          const nextIdx = Math.min(part.regions.length - 1, curIdx + 1);
          this.fullMapViewDeck = part.regions[nextIdx].id;
          this.renderFullscreenMapModal();
        }
      });
      document.body.appendChild(this.fullMapDialog);
      this.fullMapCanvas = this.fullMapDialog.querySelector('#fullscreen-map-canvas');
    }

    // Initialize PixiJS v8 WebGL/WebGPU Application
    const host = this.root.querySelector<HTMLElement>('#pixi-host')!;
    const app = new Application();
    await app.init({
      resizeTo: host,
      backgroundColor: 0x050814,
      antialias: true,
    });
    host.appendChild(app.canvas);
    this.pixiApp = app;

    this.corridorRenderer = new Corridor3DRenderer(app);
    this.isoRenderer = new IsometricCombatRenderer(app);
    this.isoRenderer.setCpicManifest(this.bundle.cpicManifest ?? null);
    this.spaceRenderer = new SpaceCombatRenderer(app);

    app.stage.addChild(this.corridorRenderer.getView());
    app.stage.addChild(this.isoRenderer.getView());
    app.stage.addChild(this.spaceRenderer.getView());

    // Pointer interaction for Isometric Combat (click < 6px = tile select/move/attack, drag >= 6px or right/middle drag = pan, wheel = zoom)
    app.canvas.addEventListener('contextmenu', (ev) => {
      if (this.mode === 'combat_iso') ev.preventDefault();
    });
    app.canvas.addEventListener('pointerdown', (ev) => {
      if (this.mode !== 'combat_iso' || !this.isoRenderer) return;
      this.isoPointerDown = true;
      this.isoDragging = ev.button === 1 || ev.button === 2;
      this.isoDragButton = ev.button;
      this.isoDownX = ev.clientX;
      this.isoDownY = ev.clientY;
      this.isoLastX = ev.clientX;
      this.isoLastY = ev.clientY;
      if (this.isoDragging) ev.preventDefault();
      try {
        app.canvas.setPointerCapture(ev.pointerId);
      } catch {
        // Ignore if pointer capture is unsupported
      }
    });
    app.canvas.addEventListener('pointermove', (ev) => {
      if (this.mode !== 'combat_iso' || !this.isoRenderer) return;
      const r = app.canvas.getBoundingClientRect();
      if (this.isoPointerDown) {
        const totalDist = Math.hypot(ev.clientX - this.isoDownX, ev.clientY - this.isoDownY);
        if (!this.isoDragging && (this.isoDragButton !== 0 || totalDist >= 6)) {
          this.isoDragging = true;
        }
        if (this.isoDragging) {
          this.isoRenderer.panByScreenDelta(ev.clientX - this.isoLastX, ev.clientY - this.isoLastY);
        }
        this.isoLastX = ev.clientX;
        this.isoLastY = ev.clientY;
      }
      this.hoverIsoCell = this.isoRenderer.screenToIso(ev.clientX - r.left, ev.clientY - r.top);
    });
    const finishIsoPointer = (ev: PointerEvent, allowClick: boolean) => {
      if (!this.isoPointerDown) return;
      const wasDrag = this.isoDragging;
      const wasLeft = this.isoDragButton === 0;
      this.isoPointerDown = false;
      this.isoDragging = false;
      try {
        if (app.canvas.hasPointerCapture(ev.pointerId)) {
          app.canvas.releasePointerCapture(ev.pointerId);
        }
      } catch {
        // Ignore
      }
      if (allowClick && !wasDrag && wasLeft && this.mode === 'combat_iso' && this.isoRenderer) {
        const r = app.canvas.getBoundingClientRect();
        const cell = this.isoRenderer.screenToIso(ev.clientX - r.left, ev.clientY - r.top);
        this.handleIsoClick(cell.gx, cell.gy);
      }
    };
    app.canvas.addEventListener('pointerup', (ev) => finishIsoPointer(ev, true));
    app.canvas.addEventListener('pointercancel', (ev) => finishIsoPointer(ev, false));
    app.canvas.addEventListener(
      'wheel',
      (ev) => {
        if (this.mode !== 'combat_iso' || !this.isoRenderer) return;
        ev.preventDefault();
        this.isoRenderer.adjustZoom(ev.deltaY < 0 ? 0.1 : -0.1);
        this.updateIsoZoomLabel();
      },
      { passive: false }
    );

    this.root.querySelector('#iso-zoom-out')?.addEventListener('click', () => {
      this.isoRenderer?.adjustZoom(-0.15);
      this.updateIsoZoomLabel();
    });
    this.root.querySelector('#iso-zoom-in')?.addEventListener('click', () => {
      this.isoRenderer?.adjustZoom(0.15);
      this.updateIsoZoomLabel();
    });
    this.root.querySelector('#iso-zoom-reset')?.addEventListener('click', () => {
      this.isoRenderer?.setZoom(1.0);
      this.updateIsoZoomLabel();
    });
    this.root.querySelector('#iso-zoom-fit')?.addEventListener('click', () => {
      if (this.combat) {
        this.isoRenderer?.fitArenaToView(this.combat);
        this.updateIsoZoomLabel();
      }
    });
    this.root.querySelector('#iso-zoom-center')?.addEventListener('click', () => {
      this.centerIsoCameraOnActive(true);
    });

    app.ticker.add((ticker) => {
      const dt = ticker.deltaMS;
      if (this.corridorRenderer) {
        this.corridorRenderer.getView().visible = this.mode === 'explore_3d';
        if (this.mode === 'explore_3d') this.corridorRenderer.render(this.exploration, dt);
      }
      if (this.isoRenderer) {
        this.isoRenderer.getView().visible = this.mode === 'combat_iso';
        if (this.mode === 'combat_iso' && this.combat) {
          this.isoRenderer.render(this.combat, this.buildCombatRenderContext(), dt);
        }
      }
      if (this.spaceRenderer) {
        this.spaceRenderer.getView().visible = this.mode === 'space_combat';
        if (this.mode === 'space_combat' && this.spaceCombat) {
          this.spaceRenderer.render(this.spaceCombat, dt, this.party);
        }
      }
    });

    this.bindWorkspaceNav();
    this.updateAudioBadge();
    this.updateDevBadge();
    this.switchMode(initialMode);

    // Authentic DOS ECL1_B16 init: play the 5-part opening briefing sequence on first entry!
    if (
      initialMode === 'explore_3d' &&
      this.hubLocation === 'explore_3d' &&
      this.exploration.sector.eclKey === 'ECL1_B16' &&
      !this.ecl1BriefingPlayed
    ) {
      this.ecl1BriefingPlayed = true;
      window.setTimeout(() => this.playEcl1OpeningBriefing(), 250);
    } else if (this.hubLocation !== 'explore_3d') {
      this.renderActiveHub();
    }
  }

  private playEcl1OpeningBriefing(): void {
    const getLines = (ids: string[]) =>
      ids
        .map((id) => this.bundle.dialogueLineById.get(id))
        .filter((l): l is NonNullable<typeof l> => Boolean(l && l.text));

    // Exact OG ECL1_B16 start position (0x806D..0x8079): inside the Lecture Hall at (0, 10) facing North!
    this.exploration.x = 0;
    this.exploration.y = 10;
    this.exploration.facing = 0;
    this.exploration.explored.clear();
    markVisibleExplored(this.exploration);
    this.refreshHud();

    // Exact OG ECL1_B16 post-briefing 9-step escort march (0x84A6..0x84F7, table at 0x9E76: [0,1,1,1,1,1,0,0,0])
    // Marches squad out of the Lecture Hall (0,10) -> (0,9) -> East through building exit doors -> (5,9) -> North to courtyard (5,6)
    const OG_MARCH_DIRS: Direction[] = [0, 1, 1, 1, 1, 1, 0, 0, 0];
    const marchTimers: number[] = [];
    const clearMarchTimers = () => {
      for (const t of marchTimers) window.clearTimeout(t);
      marchTimers.length = 0;
      this.encounterRevealLocked = false;
      this.root.querySelector('#escort-march-banner')?.remove();
    };

    const markWholeMarchExplored = () => {
      let mx = 0;
      let my = 10;
      let mf: Direction = 0;
      this.exploration.x = mx;
      this.exploration.y = my;
      this.exploration.facing = mf;
      markVisibleExplored(this.exploration);
      for (const dir of OG_MARCH_DIRS) {
        mf = dir;
        if (dir === 1) mx += 1;
        else if (dir === 0) my -= 1;
        this.exploration.x = mx;
        this.exploration.y = my;
        this.exploration.facing = mf;
        markVisibleExplored(this.exploration);
      }
    };

    const beats: ActiveDialogueBeat[] = [
      // Part 1/5: PIC9.DAX#62 — Muted looping Buck Rogers video + NARRATOR voiceover (3 lines)
      {
        id: 'OPENING_1_BUCK',
        ecl: 'ECL1_B16',
        addr: '0x8084',
        pictureKey: 'PIC9.DAX#62',
        pictureKind: 'portrait',
        loopVideoUrl: '/hd_assets/cutscenes/CS_ECL1_B16_BUCK_STILL.mp4',
        sequenceLabel: 'OPENING BRIEFING • 1/5',
        titleOverride: 'NEO ACADEMY ORIENTATION // BUCK ROGERS',
        autoContinue: true,
        lines: getLines(['ECL1_B16_8084', 'ECL1_B16_8101', 'ECL1_B16_8171']),
        matchedCutscene: null,
      },
      // Part 2/5: PIC8.DAX#72 — Muted looping Earth Hologram video + NARRATOR & HOLOGRAM voiceover (2 lines)
      {
        id: 'OPENING_2_EARTH',
        ecl: 'ECL1_B16',
        addr: '0x81E4',
        pictureKey: 'PIC8.DAX#72',
        pictureKind: 'hologram',
        loopVideoUrl: '/hd_assets/cutscenes/CS_ECL1_B16_EARTH_LOOP.mp4',
        sequenceLabel: 'OPENING BRIEFING • 2/5',
        titleOverride: 'EARTH ORIENTATION HOLOGRAM',
        autoContinue: true,
        lines: getLines(['ECL1_B16_81E4', 'ECL1_B16_8278']),
        matchedCutscene: null,
      },
      // Part 3a/5: PIC1.DAX#66 — NARRATOR framing intro line right before Flow's spoken Turabian briefing
      {
        id: 'OPENING_3A_TURABIAN_INTRO',
        ecl: 'ECL1_B16',
        addr: '0x82FD',
        pictureKey: 'PIC1.DAX#66',
        pictureKind: 'portrait',
        sequenceLabel: 'OPENING BRIEFING • 3/5',
        titleOverride: 'COMMANDER CARLTON TURABIAN',
        autoContinue: true,
        lines: getLines(['ECL1_B16_82FD']).map((l) => ({
          ...l,
          // Display only the narrator framing prose on this lead-in before Flow speaks Turabian's lines
          text: (l.text ?? '').split("'")[0].trim() || l.text,
          speaker: 'NARRATOR',
          voice: 'narrator' as const,
        })),
        matchedCutscene: null,
      },
      // Part 3b/5: Unmuted Flow lip-synced spoken video for Carlton Turabian (NO TTS over it!)
      {
        id: 'OPENING_3B_TURABIAN_VIDEO',
        ecl: 'ECL1_B16',
        addr: '0x82FD',
        pictureKey: 'PIC1.DAX#66',
        pictureKind: 'portrait',
        spokenVideoUrl: '/hd_assets/cutscenes/CS_ECL1_B16_OFFICER_BRIEFING.mp4',
        sequenceLabel: 'OPENING BRIEFING • 3/5 (FLOW SPOKEN)',
        titleOverride: 'COMMANDER CARLTON TURABIAN // BRIEFING',
        autoContinue: true,
        lines: [],
        matchedCutscene: null,
      },
      // Part 4/5: 0x8493 — "YOU ARE MARCHED OUT." docked at bottom so Lecture Hall 3D view is visible
      {
        id: 'OPENING_4_CORRIDOR',
        ecl: 'ECL1_B16',
        addr: '0x8493',
        pictureKey: null,
        pictureKind: 'none',
        dockBottom: true,
        sequenceLabel: 'OPENING BRIEFING • 4/5',
        titleOverride: 'LECTURE HALL // ESCORT TO SHUTTLE',
        autoContinue: true,
        lines: getLines(['ECL1_B16_8493']),
        matchedCutscene: null,
      },
      // Part 5/5: BIGPIC1.DAX#120 — Muted looping Compound Strike Flow video + NARRATOR voiceover (2 lines)
      {
        id: 'OPENING_5_STRIKE',
        ecl: 'ECL1_B16',
        addr: '0x84FD',
        pictureKey: 'BIGPIC1.DAX#120',
        pictureKind: 'bigpic',
        loopVideoUrl: '/hd_assets/cutscenes/CS_ECL1_B16_COMPOUND_STRIKE.mp4',
        sequenceLabel: 'OPENING BRIEFING • 5/5',
        titleOverride: 'COMPOUND EXTERIOR // HOSTILE STRIKE',
        autoContinue: true,
        lines: getLines(['ECL1_B16_84FD', 'ECL1_B16_8594']),
        matchedCutscene:
          this.bundle.cutscenes.cutscenes.find((c) => c.id === 'CS_ECL1_B16_COMPOUND_STRIKE') ??
          null,
      },
    ];

    const finishBriefing = (skipped: boolean) => {
      clearMarchTimers();
      markWholeMarchExplored();
      // Exact OG post-strike coordinates (0x85FE: y=6, 0x8604: x=5, facing=0 North) right outside the building!
      this.exploration.x = 5;
      this.exploration.y = 6;
      this.exploration.facing = 0;
      markVisibleExplored(this.exploration);
      // Fast-forward live EclVm through ECL1_B16 init briefing yields so ALL 1990 script flags match byte-for-byte!
      const vm = this.initOrSyncEclVm();
      if (vm) {
        let y = vm.enterBlock(1, 16);
        let guard = 0;
        while (y.kind === 'wait' && guard++ < 25) {
          y = vm.resumeWait();
        }
        vm.setPosition(5, 6, 0);
        this.eclVmBusy = false;
        this.eclVmActivePictureKey = null;
      }
      this.appendLog(
        skipped
          ? 'Opening briefing skipped. Squad escorted out of Lecture Hall to Chicagorg Courtyard (5, 6) facing North.'
          : 'Escort interrupted by hostile strike! Squad deployed outside Lecture Hall at (5, 6) facing North.',
        'info'
      );
      this.refreshHud();
    };

    const runEscortMarch = (onMarchComplete: () => void) => {
      clearMarchTimers();
      this.cancelActiveEscortMarch = () => {
        clearMarchTimers();
        this.encounterRevealLocked = false;
        this.cancelActiveEscortMarch = null;
      };
      this.encounterRevealLocked = true;
      this.exploration.x = 0;
      this.exploration.y = 10;
      this.exploration.facing = 0;
      markVisibleExplored(this.exploration);
      this.refreshHud();

      // Subtle non-blocking escort caption over bottom of 3D viewport with a Skip button
      const pixiHost = this.root.querySelector<HTMLElement>('#pixi-host');
      if (pixiHost) {
        const banner = document.createElement('div');
        banner.id = 'escort-march-banner';
        banner.className =
          'absolute bottom-4 left-1/2 -translate-x-1/2 z-30 flex items-center gap-3 px-4 py-2 rounded-lg bg-slate-950/90 border border-amber-400/75 shadow-xl shadow-black/70 font-mono text-xs text-amber-200';
        banner.innerHTML = `
          <span class="tracking-wider uppercase font-bold">▶ NEO ESCORT — MARCHING TO SHUTTLE PAD...</span>
          <button id="btn-skip-escort" type="button" class="px-2 py-0.5 rounded bg-slate-800 hover:bg-amber-400 hover:text-slate-950 border border-amber-400/50 text-[10px] font-bold cursor-pointer">SKIP</button>
        `;
        pixiHost.appendChild(banner);
        banner.querySelector('#btn-skip-escort')?.addEventListener('click', () => {
          finishBriefing(true);
        });
      }

      // Build exact turn + forward animation steps matching OG 0x84A6..0x84F7
      type MarchAction = { kind: 'turn'; dir: Direction; lerp: 'turnRight' | 'turnLeft' } | { kind: 'step'; x: number; y: number; exitedBuilding?: boolean };
      const actions: MarchAction[] = [];
      let cx = 0;
      let cy = 10;
      let cf: Direction = 0;
      for (const dir of OG_MARCH_DIRS) {
        if (dir !== cf) {
          const lerp = ((dir - cf + 4) % 4) === 1 ? 'turnRight' : 'turnLeft';
          actions.push({ kind: 'turn', dir, lerp });
          cf = dir;
        }
        if (dir === 1) cx += 1;
        else if (dir === 0) cy -= 1;
        actions.push({ kind: 'step', x: cx, y: cy, exitedBuilding: cx === 4 && cy === 9 });
      }

      const STEP_MS = 460;
      actions.forEach((act, idx) => {
        const t = window.setTimeout(() => {
          if (act.kind === 'turn') {
            this.exploration.facing = act.dir;
            this.corridorRenderer?.triggerLerp(act.lerp);
            this.audio.playSfx(10, act.lerp === 'turnRight' ? 0.35 : -0.35);
          } else {
            this.exploration.x = act.x;
            this.exploration.y = act.y;
            markVisibleExplored(this.exploration);
            this.corridorRenderer?.triggerLerp('forward');
            this.audio.playSfx(10, 0);
            if (act.exitedBuilding) {
              const lbl = this.root.querySelector<HTMLElement>('#escort-march-banner span');
              if (lbl) lbl.textContent = '▶ STEPPING OUTSIDE INTO CHICAGORG SPACEPORT COURTYARD...';
            }
          }
          this.refreshHud();
        }, (idx + 1) * STEP_MS);
        marchTimers.push(t);
      });

      const doneTimer = window.setTimeout(() => {
        clearMarchTimers();
        // Play OG strike explosion SFX (cmd 131 -> blast SFX) as fighters scream overhead!
        this.audio.playSfx(13, 0);
        onMarchComplete();
      }, (actions.length + 1) * STEP_MS + 250);
      marchTimers.push(doneTimer);
    };

    const runStep = (idx: number) => {
      if (idx >= beats.length) {
        finishBriefing(false);
        return;
      }
      const beat = beats[idx];
      this.dialogueOverlay.showBeat(
        beat,
        (cs) => this.cutscenePlayer.playCutscene(cs, this.party, this.bundle.rules),
        () => {
          if (beat.id === 'OPENING_4_CORRIDOR') {
            runEscortMarch(() => runStep(idx + 1));
          } else {
            runStep(idx + 1);
          }
        },
        () => finishBriefing(true)
      );
    };

    runStep(0);
  }

  private bindWorkspaceNav(): void {
    this.root.querySelector('#btn-nav-gear')?.addEventListener('click', () => this.openGearModal());
    this.root.querySelector('#btn-nav-logbook')?.addEventListener('click', () => {
      this.openLogbookAndClearAlert();
    });
    this.updateLogbookButtonAlert(false);
    this.root.querySelector('#btn-nav-saveload')?.addEventListener('click', () => this.openSaveLoadModal());
    this.root.querySelector('#btn-nav-settings')?.addEventListener('click', () => this.openSettingsModal());
    this.root.querySelectorAll<HTMLButtonElement>('[data-nav-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const m = btn.dataset.navMode as 'explore_3d' | 'combat_iso' | 'space_combat';
        if (m === 'explore_3d') this.hubLocation = 'explore_3d';
        this.switchMode(m);
      });
    });
    this.root.querySelector('#btn-nav-party')?.addEventListener('click', () => this.openPartyCreator());
    this.root.querySelector('#btn-nav-music')?.addEventListener('click', () => {
      this.audio.setMusicMuted(!this.audio.isMusicMuted());
      if (!this.audio.isMusicMuted()) {
        this.audio.unlockFromGesture();
      }
      this.updateAudioBadge();
    });
    this.audio.onStateChange(() => this.updateAudioBadge());
    this.root.querySelector('#audio-mode-badge')?.addEventListener('click', () => {
      this.audio.toggleMode();
    });
    this.root.querySelector('#btn-dev-debug')?.addEventListener('click', () => {
      this.dialogueOverlay.setDevDebug(!this.dialogueOverlay.isDevDebug());
      this.updateDevBadge();
    });
    this.root.querySelector('#btn-full-map')?.addEventListener('click', () => this.toggleFullscreenMap());
    this.root.querySelector('#sel-sector')?.addEventListener('change', (e) => {
      const key = (e.target as HTMLSelectElement).value;
      this.enterDungeonSector(key);
    });
    this.root.querySelector('#sel-cutscene')?.addEventListener('change', (e) => {
      const sel = e.target as HTMLSelectElement;
      const entry = this.bundle.cutscenes.cutscenes.find((c) => c.id === sel.value);
      if (entry) this.cutscenePlayer.playCutscene(entry, this.party, this.bundle.rules);
      sel.value = '';
    });
    this.root.querySelector('#btn-victory-trigger')?.addEventListener('click', () => {
      const vEntry = this.bundle.cutscenes.cutscenes.find((c) => c.id === 'CS_CAMPAIGN_VICTORY_SQUAD');
      if (vEntry) this.cutscenePlayer.playCutscene(vEntry, this.party, this.bundle.rules);
    });
  }

  private getCurrentLocationLabel(): string {
    const combatSuffix =
      this.mode === 'combat_iso' && this.combat && this.combat.outcome === 'ongoing'
        ? ` • COMBAT R${this.combat.round}`
        : '';
    const dialogSuffix =
      !combatSuffix && (this.activeEclDialogState !== null || this.dialogueOverlay.isOpen())
        ? ' • DIALOG'
        : '';
    const stateSuffix = combatSuffix || dialogSuffix;
    if (this.hubLocation === 'salvation_hub') return `Salvation Station HQ${stateSuffix}`;
    if (this.hubLocation === 'solar_map') return `Solar System Helm${stateSuffix}`;
    if (this.hubLocation === 'mars_overland') return `Mars Surface Overland${stateSuffix}`;
    if (this.hubLocation === 'venus_overland') return `Venus Lowlands Overland${stateSuffix}`;
    if (
      this.shipBoardingState?.active &&
      this.exploration?.sector?.eclKey === 'ECL3_B52'
    ) {
      return `${this.shipBoardingState.profile.deckTitle} — ${getBoardingProgressSummary(this.shipBoardingState)}${stateSuffix}`;
    }
    if (
      this.activeBoardingContext &&
      this.exploration?.sector?.eclKey === this.activeBoardingContext.profile.eclKey
    ) {
      return `${this.activeBoardingContext.profile.deckTitle}${stateSuffix}`;
    }
    return `${this.exploration?.sector?.label ?? 'SECTOR 1-16'}${stateSuffix}`;
  }

  private getSectorReturnHub(eclKey: string): Exclude<HubLocation, 'explore_3d'> | null {
    if (this.activeBoardingContext?.profile.eclKey === eclKey) return 'solar_map';
    if (eclKey === 'ECL1_B16') return null;
    if (eclKey === 'ECL2_B32') return this.campaignFlags.act2DerelictCleared ? 'salvation_hub' : null;
    if (eclKey === 'ECL4_B65' || eclKey === 'ECL4_B66') return 'mars_overland';
    if (eclKey === 'ECL5_B81' || eclKey === 'ECL5_B82' || eclKey === 'ECL5_B83') return 'venus_overland';
    return 'solar_map';
  }

  private openHub(hub: Exclude<HubLocation, 'explore_3d'>): void {
    this.cancelEncounterBeat();
    this.activeBoardingContext = null;
    this.shipBoardingState = null;
    this.ensureGearRestoredIfConfiscated(hub);
    const departed = departSectorCompanions(this.party, hub);
    for (const name of departed) {
      this.appendLog(`Allied companion ${name} concluded their escort duty and returned to post.`, 'info');
    }
    if (hub === 'mars_overland') {
      const comp = recruitSectorCompanion(this.bundle, this.party, 'ECL4_B64');
      if (comp) {
        this.appendLog(`ADD_NPC: ${comp.name} joined your squad as a Martian overland escort!`, 'victory');
        this.showToast(`${comp.name} joined your squad for Mars Overland!`);
      }
    } else if (hub === 'venus_overland') {
      const comp = recruitSectorCompanion(this.bundle, this.party, 'ECL5_B80');
      if (comp) {
        this.appendLog(`ADD_NPC: ${comp.name} joined your squad as a Venusian lowlands guide!`, 'victory');
        this.showToast(`${comp.name} joined your squad for Venus Overland!`);
      }
    }
    this.pendingObjectiveAfterCombat = null;
    this.pendingAuxAfterCombat = null;
    this.hubLocation = hub;
    this.mode = 'explore_3d';
    this.removeCombatOutcomeOverlay();
    this.audio.setVacuumMode(false);
    const hubTrack =
      hub === 'salvation_hub'
        ? 'OST_SALVATION'
        : hub === 'solar_map'
        ? 'OST_SOLAR_CRUISE'
        : 'OST_PLANET_OVERLAND';
    this.audio.playTrack(hubTrack);
    this.renderActiveHub();
    this.saveToSlot(0, true);
    this.refreshHud();
    if (hub === 'salvation_hub' && !this.salvationBriefingPlayed && !this.campaignFlags.act2DerelictCleared) {
      this.salvationBriefingPlayed = true;
      this.playSalvationArrivalBriefing();
    }
  }

  private static readonly HEAVY_SHAKE_LINE_IDS = new Set<string>([
    'ECL1_B16_9531',
    'ECL1_B16_9580',
    'ECL1_B16_9A37',
    'ECL2_B32_8255',
    'ECL2_B32_A390',
    'ECL2_B33_819A',
    'ECL2_B33_A0D7',
    'ECL2_B33_A395',
    'ECL2_B35_812A',
    'ECL2_B35_8853',
    'ECL3_B49_997D',
    'ECL3_B50_8824',
    'ECL3_B50_884A',
    'ECL4_B65_9753',
    'ECL4_B66_9AC2',
    'ECL4_B67_9848',
    'ECL5_B83_919D',
    'ECL6_B96_9A82',
    'ECL6_B97_A105',
    'ECL6_B98_83BD',
    'ECL6_B98_847E',
    'ECL6_B98_8F85',
    'ECL6_B98_9642',
  ]);

  private static readonly MILD_SHAKE_LINE_IDS = new Set<string>([
    'ECL3_B48_93F2',
    'ECL5_B82_8B7F',
  ]);

  private static readonly CUSTOM_SCENE_STILL_MAP: Record<string, string> = {
    ECL2_B33_8F80: '/hd_assets/stills/SCENE_ECL2_SICKBAY.jpg',
    ECL2_B33_8FF1: '/hd_assets/stills/SCENE_ECL2_SICKBAY.jpg',
    ECL2_B33_907F: '/hd_assets/stills/SCENE_ECL2_SICKBAY.jpg',
    ECL2_B33_9095: '/hd_assets/stills/SCENE_ECL2_SICKBAY.jpg',
    ECL2_B33_9140: '/hd_assets/stills/SCENE_ECL2_SICKBAY.jpg',
    ECL2_B33_9176: '/hd_assets/stills/SCENE_ECL2_SICKBAY.jpg',
    ECL2_B33_9223: '/hd_assets/stills/SCENE_ECL2_SICKBAY.jpg',
    ECL2_B33_926F: '/hd_assets/stills/SCENE_ECL2_SICKBAY.jpg',
    ECL2_B33_9273: '/hd_assets/stills/SCENE_ECL2_SICKBAY.jpg',
    ECL2_B33_92EF: '/hd_assets/stills/SCENE_ECL2_SICKBAY.jpg',
    ECL2_B33_931C: '/hd_assets/stills/SCENE_ECL2_SICKBAY.jpg',
    ECL2_B33_9392: '/hd_assets/stills/SCENE_ECL2_SICKBAY.jpg',
    ECL2_B33_93CD: '/hd_assets/stills/SCENE_ECL2_SICKBAY.jpg',
    ECL2_B33_9401: '/hd_assets/stills/SCENE_ECL2_SICKBAY.jpg',
    ECL2_B33_9445: '/hd_assets/stills/SCENE_ECL2_SICKBAY.jpg',
    ECL2_B33_947E: '/hd_assets/stills/SCENE_ECL2_SICKBAY.jpg',
    ECL2_B33_9482: '/hd_assets/stills/SCENE_ECL2_SICKBAY.jpg',
    ECL2_B33_94B0: '/hd_assets/stills/SCENE_ECL2_SICKBAY.jpg',
  };

  private handleDialogueLineShakeCue(lineId: string): void {
    const baseId = lineId.replace(/__merged$/, '');
    if (baseId === 'ECL1_B17_9283' || baseId === 'ECL1_B17_9291') {
      this.audio.playRocketLaunchRumble();
      this.triggerScreenShake('mild', false);
      return;
    }
    if (BuckRogersRemakeApp.HEAVY_SHAKE_LINE_IDS.has(baseId)) {
      this.triggerScreenShake('heavy', true);
      return;
    }
    if (BuckRogersRemakeApp.MILD_SHAKE_LINE_IDS.has(baseId)) {
      this.triggerScreenShake('mild', true);
    }
  }

  private triggerScreenShake(intensity: 'mild' | 'heavy' = 'heavy', playRumble = true): void {
    if (playRumble) {
      this.audio.playHullShakeRumble(intensity);
    }
    const cls = intensity === 'heavy' ? 'ova-shake-heavy' : 'ova-shake-mild';
    const durMs = intensity === 'heavy' ? 920 : 740;
    const targets: HTMLElement[] = [this.root];
    document.querySelectorAll<HTMLElement>('dialog.ova-dialog[open] > div').forEach((card) => {
      targets.push(card);
    });
    for (const el of targets) {
      el.classList.remove('ova-shake-heavy', 'ova-shake-mild');
      void el.offsetWidth;
      el.classList.add(cls);
      window.setTimeout(() => el.classList.remove(cls), durMs);
    }
    if (intensity === 'heavy') {
      const flash = document.createElement('div');
      flash.className =
        'ova-impact-flash pointer-events-none fixed inset-0 z-[9999] bg-[radial-gradient(circle_at_center,transparent_48%,rgba(244,63,94,0.42)_100%)]';
      document.body.appendChild(flash);
      window.setTimeout(() => flash.remove(), 680);
    }
  }

  private playDerelictTugLaunchSequence(): void {
    // Authentic 1990 ECL1_B17 (0x915D..0x940E) Tug Launch -> Earth Orbit Debris Search -> Derelict Docking!
    const getLines = (ids: string[]) =>
      ids
        .map((id) => this.bundle.dialogueLineById.get(id))
        .filter((l): l is NonNullable<typeof l> => Boolean(l && l.text));

    const launchLines = getLines([
      'ECL1_B17_915D',
      'ECL1_B17_9180',
      'ECL1_B17_91C0',
      'ECL1_B17_91FB',
      'ECL1_B17_9223',
      'ECL1_B17_9283',
      'ECL1_B17_9291',
    ]);
    const transitLines = getLines([
      'ECL1_B17_92E6',
      'ECL1_B17_934C',
      'ECL1_B17_9377',
      'ECL1_B17_93AF',
      'ECL1_B17_940E',
    ]);

    const dockAndEnterDerelict = () => {
      advanceGameClock(this.gameClock, 2880); // "AFTER A COUPLE OF DAYS..."
      this.audio.playAirlockDockSfx();
      this.appendLog('ORBITAL TRANSIT COMPLETE: NEO tug docked to Derelict Vessel (Sector 2-32).', 'victory');
      this.enterDungeonSector('ECL2_B32');
    };

    if (launchLines.length === 0 && transitLines.length === 0) {
      dockAndEnterDerelict();
      return;
    }

    const playTransitBeat = () => {
      if (transitLines.length === 0) {
        dockAndEnterDerelict();
        return;
      }
      this.audio.playTrack('OST_SOLAR_CRUISE');
      this.dialogueOverlay.showBeat(
        {
          id: 'ECL1_B17_DERELICT_TRANSIT',
          ecl: 'ECL1_B17',
          addr: '0x92E6',
          pictureKey: 'PIC8.DAX#74',
          pictureKind: 'bigpic',
          loopVideoUrl: '/hd_assets/cutscenes/CS_ORBIT_ASTEROID_BELT.mp4',
          titleOverride: 'EARTH ORBIT DEBRIS FIELD // SALVAGE TRANSIT',
          autoContinue: true,
          lines: transitLines,
          matchedCutscene: null,
        },
        (cs) => this.cutscenePlayer.playCutscene(cs, this.party, this.bundle.rules),
        dockAndEnterDerelict,
        dockAndEnterDerelict
      );
    };

    this.audio.playSfx(10, 0);
    this.dialogueOverlay.showBeat(
      {
        id: 'ECL1_B17_TUG_LAUNCH',
        ecl: 'ECL1_B17',
        addr: '0x915D',
        pictureKey: 'PIC1.DAX#65',
        pictureKind: 'bigpic',
        loopVideoUrl: '/hd_assets/cutscenes/CS_ECL1_B17_ORBITAL_LAUNCH.mp4',
        titleOverride: 'SALVATION LAUNCH BAY // NEO TUG DEPARTURE',
        autoContinue: true,
        lines: launchLines,
        matchedCutscene: null,
      },
      (cs) => this.cutscenePlayer.playCutscene(cs, this.party, this.bundle.rules),
      playTransitBeat,
      dockAndEnterDerelict
    );
  }

  private playSalvationArrivalBriefing(): void {
    // Authentic OG ECL1_B17 (0x8069..0x80E2): Commander Turabian greets you at Salvation Station,
    // delivers LOGBOOK entry #41 ("HIS SPEECH" -> LOG_01), and assigns your tug to the Derelict Vessel (Sector 2-32).
    this.unlockAndAnnounceLogbook([1]);
    const getLine = (id: string) => this.bundle.dialogueLineById.get(id);
    const baseLine = getLine('ECL1_B17_80B3') ?? getLine('ECL1_B17_8069');
    const logLine = baseLine
      ? {
          ...baseLine,
          id: 'ECL1_B17_LOG01_SUMMARY',
          op: 'LOGBOOK' as const,
          speaker: 'NARRATOR',
          voice: 'narrator' as const,
          text: 'LOGBOOK ENTRY [LOG_01]: Commander Turabian assigns your squad to take a NEO tug and investigate distress telemetry from a drifting derelict vessel in Earth orbit (Sector 2-32).',
        }
      : undefined;
    const lines = [
      getLine('ECL1_B17_8069'),
      getLine('ECL1_B17_808C'),
      logLine,
      getLine('ECL1_B17_80C0'),
    ].filter((l): l is NonNullable<typeof l> => Boolean(l && l.text));

    if (lines.length === 0) return;
    window.setTimeout(() => {
      this.dialogueOverlay.showBeat(
        {
          id: 'SALVATION_ARRIVAL_BRIEFING',
          ecl: 'ECL1_B17',
          addr: '0x8069',
          pictureKey: 'PIC1.DAX#66',
          pictureKind: 'portrait',
          titleOverride: 'SALVATION STATION HQ // COMMANDER CARLTON TURABIAN',
          autoContinue: true,
          lines,
          matchedCutscene: null,
        },
        (cs) => this.cutscenePlayer.playCutscene(cs, this.party, this.bundle.rules),
        () => {
          this.appendLog(
            'HQ BRIEFING COMPLETE: LOG_01 decrypted — proceed to PORT to launch for the Derelict Vessel (Sector 2-32)!',
            'victory'
          );
          this.refreshHud();
        }
      );
    }, 280);
  }

  private renderActiveHub(): void {
    const mount = this.root.querySelector<HTMLElement>('#hub-overlay-mount');
    if (!mount) return;
    if (this.mode !== 'explore_3d' || this.hubLocation === 'explore_3d') {
      mount.classList.add('hidden');
      mount.innerHTML = '';
      return;
    }
    mount.classList.remove('hidden');
    const cb = {
      onEnterSector: (eclKey: string) => this.enterDungeonSector(eclKey),
      onOpenHub: (h: Exclude<HubLocation, 'explore_3d'>) => this.openHub(h),
      onStartSpacePatrol: (enemyShipIndex?: number) => {
        this.hubLocation = 'explore_3d';
        mount.classList.add('hidden');
        mount.innerHTML = '';
        this.pendingTransitArrive = null;
        const enemies = this.bundle.ships.enemyShips;
        let chosenIdx: number;
        if (typeof enemyShipIndex === 'number' && enemyShipIndex >= 0 && enemyShipIndex < enemies.length) {
          chosenIdx = enemyShipIndex;
        } else {
          const intel =
            (this.campaignFlags.act3AsteroidCleared ? 1 : 0) +
            (this.campaignFlags.act4MarsCleared ? 1 : 0) +
            (this.campaignFlags.act5VenusCleared ? 1 : 0);
          const pool = intel >= 2 ? [0, 1, 2, 3, 4] : intel >= 1 ? [0, 1, 3, 4] : [0, 1, 3];
          chosenIdx = pool[Math.floor(Math.random() * pool.length)] ?? 0;
        }
        const enemy = enemies[chosenIdx] ?? enemies[0];
        const partyShip = applyShipStateToSpaceCombat(this.shipState, this.bundle.ships.partyShip);
        this.spaceCombat = createSpaceCombat(partyShip, enemy, this.party, this.bundle.rules);
        if (this.spaceCombat.enemyWonInitiative) {
          const initSfx = runEnemySpaceTurn(this.bundle.rules, this.spaceCombat);
          if (initSfx) {
            this.audio.playSfx(initSfx, 0.2);
            this.spaceRenderer?.triggerLaserFlash(0xf43f5e);
          }
        }
        this.appendLog(
          `SPACE INTERCEPT: Engaging ${enemy.shipTypeName.toUpperCase()} "${enemy.name}" (Hull ${enemy.systems['Hull']?.max ?? 0})!`,
          'hazard'
        );
        this.switchMode('space_combat');
      },
      onOpenDrydock: () => this.openDrydockModal(),
      onOpenRoster: () => this.openRosterModal(),
      onOpenSpaceportDistricts: () => this.openSpaceportDistrictsModal(),
      onStartAuxiliary: (eclKey: string) => this.runAuxiliaryMission(eclKey),
      onTravelToPlanet: (targetPlanet: string, fuelCost: number, onArrive: () => void) =>
        this.handlePlanetTransit(targetPlanet, fuelCost, onArrive),
      onOpenGear: () => this.openGearModal(),
      onOpenSaveLoad: () => this.openSaveLoadModal(),
      onRefreshHud: () => this.refreshHud(),
      onToast: (msg: string) => this.showToast(msg),
      onLog: (msg: string, tone: 'info' | 'hit' | 'miss' | 'hazard' | 'victory') => this.appendLog(msg, tone),
    };

    if (this.hubLocation === 'salvation_hub') {
      renderInteractiveSalvationStation(mount, this.bundle, this.party, this.campaignFlags, this.shipState, {
        onLaunchDerelict: () => this.playDerelictTugLaunchSequence(),
        onLaunchSolarSystem: () => {
          placeShipAtBody(this.solarNav, 'earth');
          this.openHub('solar_map');
        },
        onStartAuxiliary: (eclKey) => this.runAuxiliaryMission(eclKey),
        onOpenDrydock: () => this.openDrydockModal(),
        onOpenRoster: () => this.openRosterModal(),
        onOpenGear: () => this.openGearModal(),
        onOpenSaveLoad: () => this.openSaveLoadModal(),
        onOpenLogbook: (entryId) => this.openLogbookAndClearAlert(entryId),
        onPlayVoiceLineId: (lineId) => {
          const vEntry = this.bundle.voiceManifest?.lines?.[lineId];
          if (vEntry && vEntry.clips?.length > 0) {
            this.audio.playVoiceClips(vEntry.clips);
          }
        },
        onAdvanceWaitTime: (mins) => {
          advanceGameClock(this.gameClock, mins);
        },
        onRefreshHud: () => this.refreshHud(),
        onToast: (msg) => this.showToast(msg),
        onLog: (msg, tone) => this.appendLog(msg, tone),
      });
    } else if (this.hubLocation === 'solar_map') {
      renderLiveSolarSystemView(
        mount,
        this.solarNav,
        this.campaignFlags,
        this.shipState,
        this.bundle.rules,
        this.party,
        {
          onOpenSalvation: () => this.openHub('salvation_hub'),
          onEnterSector: (eclKey) => this.enterDungeonSector(eclKey),
          onOpenOverland: (planet) => this.openHub(planet === 'mars' ? 'mars_overland' : 'venus_overland'),
          onStartAuxiliary: (eclKey) => this.runAuxiliaryMission(eclKey),
          onOpenSpaceport: (portName, flavor) => this.openSpaceportDistrictsModal(portName, flavor),
          onOpenDrydock: () => this.openDrydockModal(),
          onSalvageAsteroid: (bodyId, bodyName) => {
            if (this.solarNav.salvagedBodies.includes(bodyId)) {
              this.showToast(`${bodyName} orbital beacon already scanned and salvaged.`);
              return;
            }
            this.solarNav.salvagedBodies.push(bodyId);
            const bonusCr = bodyId === 'aurora' ? 450 : 320;
            const bonusXp = 250;
            divvyCredits(this.party, bonusCr);
            this.awardLivingPartyXp(bonusXp);
            this.audio.playSfx(10, 0);
            const msg = `${bodyName} Beacon Salvage: Recovered drift cache (+${bonusCr} CR, +${bonusXp} XP)!`;
            this.appendLog(msg, 'victory');
            this.showToast(msg);
            this.refreshHud();
          },
          onStepAdvanceTime: () => {
            advanceGameClock(this.gameClock, 3 * 24 * 60);
            applyTransitRestHealing(this.party, 3);
          },
          onEngageSpaceCombat: (enemyShipIndex, title) => {
            if (title) this.appendLog(title, 'hazard');
            cb.onStartSpacePatrol(enemyShipIndex);
          },
          onGrantFuelGift: (amt) => {
            this.shipState.fuel = Math.min(this.shipState.maxFuel, this.shipState.fuel + amt);
            this.refreshHud();
          },
          onRefreshHud: () => this.refreshHud(),
          onToast: (msg) => this.showToast(msg),
          onLog: (msg, tone) => this.appendLog(msg, tone),
        }
      );
    } else if (this.hubLocation === 'mars_overland' || this.hubLocation === 'venus_overland') {
      const planet: 'mars' | 'venus' = this.hubLocation === 'mars_overland' ? 'mars' : 'venus';
      renderOverlandTrekHub(mount, this.overlandStates[planet], this.campaignFlags, {
        onEnterSector: (eclKey) => this.enterDungeonSector(eclKey),
        onEnterAuxiliary: (eclKey) => this.runAuxiliaryMission(eclKey),
        onWildernessCombat: (p) => {
          const idPool = p === 'mars' ? [41, 32, 20] : [28, 30, 34];
          const roster: MonsterRecord[] = [];
          for (let i = 0; i < 3; i++) {
            const tmpl = this.bundle.monsters.find((m) => m.id === idPool[i % idPool.length]) ?? this.bundle.monsters[0];
            if (tmpl) roster.push(tmpl);
          }
          this.appendLog(
            `${p === 'mars' ? 'Martian Canyon' : 'Venusian Lowlands'} wilderness ambush! Deploying to 30×20 surface arena.`,
            'hazard'
          );
          this.startCombatWithMonsters(roster, { isWilderness: true, startDistance: 2 });
        },
        onOverlandCache: (p) => {
          const cr = p === 'mars' ? 180 : 240;
          divvyCredits(this.party, cr);
          this.playNarratorCallout('sys_search_cache');
          this.audio.playSfx(10, 0);
          const msg = `Overland supply cache recovered on ${p.toUpperCase()} (+${cr} CR divvied across squad)!`;
          this.appendLog(msg, 'victory');
          this.showToast(msg);
          this.refreshHud();
        },
        onOverlandHazard: (p) => {
          const hazard =
            p === 'mars'
              ? {
                  hazardLabel: 'Martian Canyon Rockslide',
                  skillId: 64,
                  skillName: 'Acrobatics',
                  difficulty: 2,
                  diceCount: 1,
                  diceSides: 6,
                  bonus: 1,
                }
              : {
                  hazardLabel: 'Venusian Sulfuric Vent Surge',
                  skillId: 64,
                  skillName: 'Acrobatics',
                  difficulty: 3,
                  diceCount: 2,
                  diceSides: 6,
                  bonus: 0,
                };
          const res = resolveSkillDamageHazard(this.bundle.rules, this.party, hazard);
          this.audio.playSfx(9, 0);
          this.appendLog(res.log, 'hazard');
          this.showToast(res.log);
          this.refreshHud();
        },
        onLiftOff: () => {
          placeShipAtBody(this.solarNav, planet);
          this.openHub('solar_map');
        },
        onLog: (msg, tone) => this.appendLog(msg, tone),
        onToast: (msg) => this.showToast(msg),
      });
    }
  }

  private enterDungeonSector(eclKey: string, preserveBoarding = false): void {
    this.cancelActiveEscortMarch?.();
    this.cancelEncounterBeat();
    if (!preserveBoarding) {
      this.activeBoardingContext = null;
      this.shipBoardingState = null;
    }
    this.ensureGearRestoredIfConfiscated(eclKey);
    const departed = departSectorCompanions(this.party, eclKey);
    for (const name of departed) {
      this.appendLog(`Allied companion ${name} departed upon entering ${eclKey}.`, 'info');
    }
    this.pendingObjectiveAfterCombat = null;
    this.pendingAuxAfterCombat = null;
    this.hubLocation = 'explore_3d';
    const mount = this.root.querySelector<HTMLElement>('#hub-overlay-mount');
    if (mount) {
      mount.classList.add('hidden');
      mount.innerHTML = '';
    }
    this.exploration = loadSector(this.bundle, eclKey, this.doorMutations);
    this.fullMapViewDeck = null;
    this.audio.preloadDynamicNumberClips();
    const sel = this.root.querySelector<HTMLSelectElement>('#sel-sector');
    if (sel) sel.value = eclKey;
    this.audio.setVacuumMode(this.exploration.sector.isZeroG);
    this.appendLog(this.exploration.lastLog, 'info');

    // Sector-linked ADD_NPC companions (ECL3_B50 Buck Rogers, ECL5_B81 Zane)
    if (eclKey === 'ECL3_B50' || eclKey === 'ECL5_B81') {
      const comp = recruitSectorCompanion(this.bundle, this.party, eclKey);
      if (comp) {
        this.appendLog(`ADD_NPC: ${comp.name} joined the squad in ${eclKey}!`, 'victory');
        this.showToast(`${comp.name} joined your squad!`);
      }
    }

    this.switchMode('explore_3d');
    this.eclVmBusy = false;
    this.pendingEclVmCombat = false;
    this.pendingEclVmSpaceCombat = false;
    this.pendingEclVmLoot = null;
    this.eclVmActivePictureKey = null;

    if (this.eclVmDriven) {
      const vm = this.initOrSyncEclVm();
      if (vm) {
        // Seed authentic OG ship-boarding variables before entering ECL3_B52
        if (eclKey === 'ECL3_B52' && this.shipBoardingState?.active) {
          const shipClassId = this.shipBoardingState.profile.shipClassIndex;
          vm.setVar0(0x4c61, shipClassId);
          vm.setVar0(0x4d7c, 1);
          vm.setVar0(0x4d70, this.shipBoardingState.enemyControlDown ? 0 : 50);
          vm.setVar0(0x4d76, this.shipBoardingState.enemyEnginesDown ? 0 : 50);
        }
        // ECL1_B16 initial boot is driven by the Flow intro briefing (which fast-forwards EclVm on finish)
        if (eclKey === 'ECL1_B16' && !this.ecl1BriefingPlayed) {
          vm.eclFile = 1;
          vm.loadBlock(16, true);
          vm.clearTransientBuffers();
          vm.setPosition(this.exploration.x, this.exploration.y, this.exploration.facing);
          this.saveToSlot(0, true);
          this.refreshHud();
          return;
        }
        // Enter the real 1990 ECL bytecode block natively!
        const y = vm.enterBlock(this.exploration.sector.dataSet, this.exploration.sector.blockId);
        this.syncVmCountdownState(vm);
        this.handleLiveEclVmYield(y);
        if (y.kind !== 'idle') {
          this.saveToSlot(0, true);
        }
        return;
      }
    }

    this.saveToSlot(0, true);

    if (eclKey === 'ECL2_B32') {
      this.derelictState.deck = inferDerelictDeckFromCoords(this.exploration.x, this.exploration.y, 2);
      if (!this.derelictState.introPlayed) {
        this.derelictState.introPlayed = true;
        window.setTimeout(() => this.playDerelictBoardingIntro(), 220);
      }
      this.refreshHud();
    } else if (eclKey === 'ECL3_B52' && this.shipBoardingState?.active) {
      this.exploration.x = BOARDING_TUBE_START.x;
      this.exploration.y = BOARDING_TUBE_START.y;
      this.exploration.facing = BOARDING_TUBE_START.facing;
      markVisibleExplored(this.exploration);
      this.refreshHud();
      if (!this.shipBoardingState.introPlayed) {
        this.shipBoardingState.introPlayed = true;
        window.setTimeout(() => this.playShipBoardingIntro(), 220);
      }
    } else if (eclKey === 'ECL6_B98') {
      if (this.coreReactorCountdown === null) {
        this.coreReactorCountdown = 42;
        this.appendLog('CORE REACTOR ALERT: 42-step stabilization countdown active (Sector 6-98)!', 'hazard');
        this.showToast('CORE REACTOR COUNTDOWN: 42 STEPS!');
      }
      this.refreshHud();
    } else if (eclKey === 'ECL2_B35') {
      if (this.campaignFlags.psycheAsteroidDestroyed) {
        this.appendLog('PSYCHE BIO-ASTEROID: Interior nest already purged. Airlock (0, 6) open for departure.', 'info');
      } else {
        this.appendLog(
          'PSYCHE BIO-ASTEROID (ZERO-G): Monitors show very low atmospheric pressure and flickering emergency lights. Locate the Explosives Cache at (9, 4) or retreat at Airlock (0, 6).',
          'hazard'
        );
      }
      this.refreshHud();
    }
    this.initOrSyncEclVm(this.exploration.sector.dataSet, this.exploration.sector.blockId);
  }

  private initOrSyncEclVm(dataSet?: number, blockId?: number): EclVm | null {
    const bc = this.bundle?.eclBytecode;
    if (!bc || bc.blockCount === 0) return null;
    if (!this.eclVm) {
      this.eclVm = new EclVm(bc, this.bundle.maps, this.bundle.rules, this.party);
      const win = window as unknown as {
        __BR_ECL_VM__?: EclVm;
        __BR_RUN_ECL_BLOCK__?: (ds: number, blk: number) => void;
      };
      win.__BR_ECL_VM__ = this.eclVm;
      win.__BR_RUN_ECL_BLOCK__ = (ds: number, blk: number) => {
        const vm = this.initOrSyncEclVm();
        if (!vm) return;
        const y = vm.enterBlock(ds, blk);
        this.handleLiveEclVmYield(y);
      };
    } else {
      this.eclVm.setParty(this.party);
    }
    if (dataSet !== undefined && blockId !== undefined) {
      if (this.eclVm.blockId !== blockId || this.eclVm.eclFile !== dataSet) {
        this.eclVm.eclFile = dataSet;
        this.eclVm.loadBlock(blockId, true);
        this.eclVm.clearTransientBuffers();
      }
      if (this.exploration) {
        this.eclVm.setPosition(this.exploration.x, this.exploration.y, this.exploration.facing);
      }
    }
    return this.eclVm;
  }

  private openEclVmInputModal(
    kind: 'number' | 'text',
    title: string,
    promptText: string,
    onSubmit: (val: string) => void
  ): void {
    document.querySelector('#ecl-vm-input-dialog')?.remove();
    const dlg = document.createElement('dialog');
    dlg.id = 'ecl-vm-input-dialog';
    dlg.className =
      'fixed inset-0 m-auto w-[min(92vw,460px)] rounded-xl bg-slate-950 text-slate-100 border-2 border-amber-400/80 shadow-2xl shadow-amber-500/20 p-5 font-mono backdrop:bg-slate-950/80';
    dlg.innerHTML = `
      <form method="dialog" class="space-y-4">
        <div class="space-y-1">
          <div class="text-[10px] tracking-[0.26em] text-sky-300 uppercase">${title}</div>
          <p class="text-sm text-amber-200 leading-relaxed">${promptText}</p>
        </div>
        <input
          id="ecl-vm-inp"
          type="${kind === 'number' ? 'number' : 'text'}"
          ${kind === 'number' ? 'min="0" max="999999" value="25"' : 'maxlength="32" placeholder="Enter response..."'}
          autofocus
          class="w-full rounded-lg bg-slate-900 border border-sky-400/60 focus:border-amber-400 px-3 py-2 text-base text-white outline-none"
        />
        <div class="flex items-center justify-between gap-2">
          <button id="ecl-vm-saveload" type="button" class="px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 border border-sky-400/50 text-xs font-bold text-sky-200 cursor-pointer">💾 SAVE / LOAD</button>
          <div class="flex items-center gap-2">
            <button id="ecl-vm-cancel" type="button" class="px-3.5 py-1.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-600 text-xs text-slate-200 cursor-pointer">CANCEL</button>
            <button id="ecl-vm-ok" type="submit" class="px-4 py-1.5 rounded bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs uppercase cursor-pointer">CONFIRM [ENTER]</button>
          </div>
        </div>
      </form>
    `;
    let submitted = false;
    const finish = (raw: string) => {
      if (submitted) return;
      submitted = true;
      dlg.close();
      dlg.remove();
      onSubmit(raw);
    };
    dlg.querySelector('#ecl-vm-saveload')?.addEventListener('click', () => {
      this.openSaveLoadModal();
    });
    dlg.querySelector('form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const inp = dlg.querySelector<HTMLInputElement>('#ecl-vm-inp');
      finish(inp?.value ?? (kind === 'number' ? '0' : ''));
    });
    dlg.querySelector('#ecl-vm-cancel')?.addEventListener('click', () => {
      finish(kind === 'number' ? '0' : '');
    });
    dlg.addEventListener('cancel', (e) => {
      e.preventDefault();
      finish(kind === 'number' ? '0' : '');
    });
    document.body.appendChild(dlg);
    dlg.showModal();
  }

  private applyEclVmSideEffects(y: EclVmYield): {
    spriteSteps: Array<{ spriteId: number; dist: number; isAdvance: boolean }>;
    explicitPictureSet: boolean;
  } {
    const vm = this.eclVm;
    const spriteSteps: Array<{ spriteId: number; dist: number; isAdvance: boolean }> = [];
    let explicitPictureSet = false;
    if (!vm) return { spriteSteps, explicitPictureSet };

    for (const eff of y.sideEffects) {
      switch (eff.kind) {
        case 'load_ecl': {
          const prevKey = this.exploration?.sector?.eclKey;
          const nextKey = String(eff.data.eclKey ?? vm.eclKey);
          this.eclVmActivePictureKey = null;
          if (this.exploration && prevKey !== nextKey) {
            const loaded = loadSector(this.bundle, nextKey, this.doorMutations);
            this.exploration = loaded;
            this.fullMapViewDeck = null;
            const sel = this.root.querySelector<HTMLSelectElement>('#sel-sector');
            if (sel) sel.value = nextKey;
            this.audio.setVacuumMode(loaded.sector.isZeroG);
            this.appendLog(`SECTOR TRANSITION → ${loaded.sector.label}`, 'info');
            if (nextKey === 'ECL1_B17') {
              this.campaignFlags.act1CompoundCleared = true;
              if (prevKey === 'ECL1_B16') {
                this.pendingOrbitalLaunchToSalvation = true;
              }
            }
          }
          break;
        }
        case 'load_geo': {
          if (vm.activeGeo && this.exploration) {
            const oldGeoId = this.exploration.activeGeoId ?? this.exploration.sector.geoId;
            const newGeoId = Number(eff.data.geoId ?? vm.geoId);
            this.exploration.geo = vm.activeGeo;
            this.exploration.activeGeoId = newGeoId;
            if (oldGeoId !== newGeoId) {
              this.fullMapViewDeck = null;
            }
          }
          break;
        }
        case 'picture': {
          const pid = Number(eff.data.pictureId ?? 255);
          if (pid === 255) {
            this.eclVmActivePictureKey = null;
            this.corridorRenderer?.clearCorridorSprite();
          } else {
            const bigKey = `BIGPIC${vm.eclFile}.DAX#${pid}`;
            if (pid >= 112 || PICTURE_KEY_VIDEO_MAP[bigKey]) {
              this.eclVmActivePictureKey = bigKey;
            } else if (pid === 64 || pid === 105) {
              this.eclVmActivePictureKey = `PIC7.DAX#${pid}`;
            } else if (pid === 72 || pid === 74 || pid === 92) {
              this.eclVmActivePictureKey = `PIC8.DAX#${pid}`;
            } else if (pid === 62) {
              this.eclVmActivePictureKey = `PIC9.DAX#${pid}`;
            } else {
              this.eclVmActivePictureKey = `PIC${vm.eclFile}.DAX#${pid}`;
            }
            explicitPictureSet = true;
          }
          break;
        }
        case 'sprite_start': {
          const spriteId = Number(eff.data.spriteId ?? 0);
          const dist = Math.max(0, Math.min(2, Number(eff.data.dist ?? 1)));
          spriteSteps.push({ spriteId, dist, isAdvance: false });
          if (!explicitPictureSet) {
            this.eclVmActivePictureKey = null;
          }
          break;
        }
        case 'sprite_advance': {
          const dist = Math.max(0, Math.min(2, Number(eff.data.dist ?? 0)));
          spriteSteps.push({ spriteId: vm.sprite.spriteId, dist, isAdvance: true });
          if (!explicitPictureSet) {
            this.eclVmActivePictureKey = null;
          }
          break;
        }
        case 'sound': {
          const soundId = Number(eff.data.soundId ?? 10);
          this.audio.playSfx(soundId, 0);
          break;
        }
        case 'pass_time': {
          const n = Math.max(1, Number(eff.data.n ?? 1));
          const unit = Number(eff.data.unit ?? 1);
          const mins = unit === 4 ? n * 1440 : unit === 3 ? n * 60 : unit === 2 ? n * 10 : n;
          advanceGameClock(this.gameClock, mins);
          break;
        }
        case 'give_xp': {
          const scope = Number(eff.data.scope ?? 1);
          const amount = Math.max(0, Number(eff.data.amount ?? 0));
          if (amount > 0) {
            // Exact OG interp.cpp:1107-1122 (OP 0x41 GIVE_XP):
            // scope != 0 awards the FULL `amount` XP to EACH living party member (not split by party size).
            if (scope) {
              for (const ch of this.party) {
                if (ch.status !== 'Dead') ch.xp += amount;
              }
              this.appendLog(`AWARDED +${amount} XP EACH!`, 'victory');
            } else {
              const target = this.party[vm.getCurrentCharIndex()];
              if (target && target.status !== 'Dead') {
                target.xp += amount;
                this.appendLog(`${target.name} AWARDED +${amount} XP!`, 'victory');
              }
            }
          }
          break;
        }
        case 'treasure': {
          // Exact OG interp.cpp:744-765 & combat_after.cpp:54-62:
          // TREASURE queues credits/ITEM0 IDs into the booty pool; never pay out prematurely on WAIT/MENU/YES_NO!
          // Booty is awarded ONLY on winning COMBAT (or immediately if COMBAT executes with 0 monsters).
          break;
        }
        case 'add_npc': {
          const npcId = Number(eff.data.npcId ?? 0);
          if (npcId > 0 && this.party.length < 8) {
            const mon = this.bundle.monsters.find((m) => m.id === npcId);
            if (mon) {
              const npcChar = createNewCharacter(this.bundle.rules, this.bundle.items, {
                name: mon.name.slice(0, 15),
                gender: 'male',
                raceId: 1,
                careerId: 3,
                hpMaxOverride: Math.max(8, mon.hpMax || 18),
              });
              npcChar.isNpc = true;
              npcChar.side = 0;
              npcChar.uid = `npc_${npcId}_${Date.now()}`;
              this.party.push(npcChar);
              vm.setParty(this.party);
              vm.setCurrentCharIndex(this.party.length - 1);
              this.appendLog(`ADD_NPC: ${npcChar.name} joined your squad!`, 'victory');
              this.showToast(`${npcChar.name} joined your squad!`);
            }
          }
          break;
        }
        case 'remove_char': {
          const idx = Number(eff.data.charIndex ?? vm.getCurrentCharIndex());
          if (idx >= 0 && idx < this.party.length && this.party.length > 1) {
            const [removed] = this.party.splice(idx, 1);
            vm.setParty(this.party);
            if (removed) {
              this.appendLog(`${removed.name} departed from the squad.`, 'info');
            }
          }
          break;
        }
        case 'skill_check': {
          if (!eff.data.quiet) {
            const skillId = Number(eff.data.skillId ?? 0);
            const tier = Number(eff.data.tier ?? 0);
            const bestIdx = Number(eff.data.bestIdx ?? 0);
            const sName = this.bundle.rules.skills.find((s) => s.id === skillId)?.name ?? `Skill #${skillId}`;
            const actor = this.party[bestIdx]?.name ?? 'Squad';
            this.appendLog(
              `SKILL CHECK (${sName}): ${actor} — ${tier >= 2 ? 'SUCCESS' : 'FAILED'}`,
              tier >= 2 ? 'victory' : 'miss'
            );
          }
          break;
        }
        case 'stash_items': {
          // Inventory already mutated synchronously inside EclVm opcode 0x48
          if (eff.data.stash) {
            this.appendLog('SECURITY DETENTION: Squad equipment confiscated into locker!', 'hazard');
          } else {
            this.appendLog('EQUIPMENT RECOVERED: Restored items from stash!', 'victory');
          }
          break;
        }
        case 'take_item': {
          // Inventory already mutated synchronously inside EclVm opcode 0x40
          break;
        }
        case 'damage': {
          const totalDmg = Number(eff.data.totalDmg ?? 0);
          if (totalDmg > 0) {
            this.audio.playSfx(9, 0);
            this.triggerScreenShake('heavy', false);
            this.appendLog(`HAZARD DAMAGE: Squad took ${totalDmg} HP damage!`, 'hazard');
          }
          break;
        }
        case 'set_mode': {
          const m = Number(eff.data.mode ?? 4);
          if (vm.eclKey === 'ECL1_B17') {
            this.enterSalvationStationFromEcl();
          } else if (m === 3 && vm.eclKey === 'ECL6_B99') {
            this.campaignFlags.act6SpaceportVisited = true;
            this.eclVmBusy = false;
            this.openSpaceportBankModal('ORBITAL SPACEPORT (SECTOR 6-99)');
          } else if (m === 9 && vm.eclKey === 'ECL2_B34') {
            // Space Navigation mode -> Solar System Map
            this.eclVmBusy = false;
            this.openHub('solar_map');
          } else if (m === 3 && (vm.eclKey === 'ECL4_B64' || vm.eclKey === 'ECL5_B80')) {
            this.eclVmBusy = false;
            this.openHub(vm.eclKey === 'ECL4_B64' ? 'mars_overland' : 'venus_overland');
          } else if (m === 10 && vm.eclKey === 'ECL2_B34') {
            this.eclVmBusy = false;
            this.openHub('salvation_hub');
          }
          break;
        }
        case 'logbook': {
          // Handled cleanly in y.kind === 'logbook' after preceding dialogue so the zoom-spin flash fires once!
          break;
        }
        default:
          break;
      }
    }
    return { spriteSteps, explicitPictureSet };
  }

  private enterSalvationStationFromEcl(): void {
    this.campaignFlags.act1CompoundCleared = true;
    this.eclVmBusy = false;
    if (this.pendingOrbitalLaunchToSalvation) {
      this.pendingOrbitalLaunchToSalvation = false;
      const launchCs = this.bundle.cutscenes.cutscenes.find((c) => c.id === 'CS_ECL1_B17_ORBITAL_LAUNCH');
      if (launchCs) {
        this.hubLocation = 'salvation_hub';
        this.cutscenePlayer.playCutscene(launchCs, this.party, this.bundle.rules, () => {
          this.openHub('salvation_hub');
        });
        return;
      }
    }
    if (this.hubLocation !== 'salvation_hub') {
      this.openHub('salvation_hub');
    }
  }

  private dismissAllActiveDialogs(): void {
    this.activeEclDialogState = null;
    this.dialogueOverlay.forceDismiss();
    dismissActiveChoiceDialog();
    const inp = document.querySelector<HTMLDialogElement>('#ecl-vm-input-dialog');
    if (inp) {
      if (inp.open) inp.close();
      inp.remove();
    }
  }

  private restoreCorridorSpriteFromVm(vm: EclVm): void {
    if (!vm.sprite.active || !this.corridorRenderer) return;
    const enc = getSectorEncounters(this.bundle, vm.eclKey).find(
      (e) =>
        (e.sprite_key && e.sprite_key.endsWith(`#${vm.sprite.spriteId}`)) ||
        e.sprite_id === vm.sprite.spriteId
    );
    if (enc && enc.canonical_sprite) {
      this.corridorRenderer.setCorridorSprite(
        enc.canonical_sprite,
        enc.sprite_key ?? `SPRIT${vm.eclFile}.DAX#${vm.sprite.spriteId}`,
        Math.max(0, Math.min(2, vm.sprite.currentDist || 1)),
        false,
        enc.sprite_key ?? `SPRIT #${vm.sprite.spriteId}`
      );
    }
  }

  private handleLiveEclVmYield(
    y: EclVmYield,
    opts?: { restoring?: boolean; startStage?: 'dialogue' | 'prompt'; startLineIdx?: number }
  ): void {
    const vm = this.eclVm;
    if (!vm) return;

    const fxSummary = !opts?.restoring
      ? this.applyEclVmSideEffects(y)
      : { spriteSteps: [], explicitPictureSet: false };
    if (opts?.restoring) {
      this.restoreCorridorSpriteFromVm(vm);
    }

    // When EclVm hands off into a visual OVA station/solar/overland hub (ECL1_B17, ECL2_B34, ECL4_B64, ECL5_B80),
    // let the rich hub UI drive interactions instead of popping raw Gold Box "WHERE DO YOU WISH TO GO?" text modals!
    if (this.hubLocation !== 'explore_3d' || vm.eclKey === 'ECL1_B17') {
      if (vm.eclKey === 'ECL1_B17' && this.hubLocation !== 'salvation_hub') {
        this.enterSalvationStationFromEcl();
      }
      this.activeEclDialogState = null;
      this.eclVmBusy = false;
      this.corridorRenderer?.clearCorridorSprite();
      this.refreshHud();
      return;
    }

    // Live-sync active GEO map, wallset ID, sector coords, facing & authentic OG countdown vars into 3D renderer & HUD
    if (vm.activeGeo && this.exploration && this.exploration.geo !== vm.activeGeo) {
      this.exploration.geo = vm.activeGeo;
      this.exploration.activeGeoId = vm.geoId;
    }
    if (this.exploration) {
      this.exploration.activeWallDefId = vm.wallDefId;
      this.exploration.x = Math.max(0, Math.min(15, vm.x));
      this.exploration.y = Math.max(0, Math.min(15, vm.y));
      this.exploration.facing = vm.getDirection();
      markVisibleExplored(this.exploration);

      // Sync all 6 authentic OG countdown timers & multi-deck state straight out of EclVm memory!
      this.syncVmCountdownState(vm);
      if (isDerelictSector(vm.eclKey)) {
        const vmDeck = vm.getVar0(0x4c4a);
        this.derelictState.deck =
          vmDeck >= 0 && vmDeck <= 10
            ? vmDeck
            : getDerelictDeckForCell(this.exploration.x, this.exploration.y);
      }
      this.refreshHud();
    }

    const buildNumberClips = (rawNum: number, segStart = 0): VoiceClipRef[] => {
      const n = Math.floor(Math.abs(rawNum));
      if (!Number.isFinite(n) || n > 999999) return [];
      const parts: number[] = [];
      const pushNum = (val: number) => {
        if (val <= 20) {
          parts.push(val);
        } else if (val < 100) {
          const tens = Math.floor(val / 10) * 10;
          const ones = val % 10;
          parts.push(tens);
          if (ones > 0) parts.push(ones);
        } else if (val < 1000) {
          parts.push(Math.floor(val / 100), 100);
          const rem = val % 100;
          if (rem > 0) pushNum(rem);
        } else {
          pushNum(Math.floor(val / 1000));
          parts.push(1000);
          const rem = val % 1000;
          if (rem > 0) pushNum(rem);
        }
      };
      pushNum(n);
      return parts.map((k, idx) => ({
        seg_index: segStart + idx,
        url: `/hd_assets/voice/NUM_${k}.mp3`,
        speaker: 'NARRATOR',
        engine_filter: null,
      }));
    };

    // Coalesce consecutive PRINT fragments (clear === false) into crisp spoken/displayed lines
    const coalesced: Array<{
      lineId: string;
      eclKey: string;
      addrHex: string;
      text: string;
      rawLastText: string;
      hasDynamicFragment: boolean;
      merged: boolean;
      newlineAfter: boolean;
      chunks: typeof y.textBuffer;
    }> = [];
    for (const chunk of y.textBuffer) {
      const prev = coalesced[coalesced.length - 1];
      const chunkHasOwnVoice = Boolean(
        this.bundle.voiceManifest?.lines?.[chunk.lineId]?.clips?.length
      );
      const prevEndedSentence = Boolean(prev && /[.!?]["']?$/.test(prev.text.trimEnd()));
      const shouldKeepSeparate = Boolean(
        prev &&
          chunkHasOwnVoice &&
          (prevEndedSentence || prev.newlineAfter)
      );
      if (!chunk.clear && prev && !shouldKeepSeparate) {
        const cleanChunk = prev.newlineAfter ? chunk.text.trim() : chunk.text.replace(/^\s{2,}/, ' ');
        if (prev.newlineAfter) {
          prev.text = `${prev.text.trimEnd()}\n${cleanChunk}`;
        } else {
          const prevHadTrailingSpace = /\s$/.test(prev.rawLastText);
          const curHasLeadingSpace = /^\s/.test(chunk.text);
          const joiningNumber =
            (!chunk.isLiteral && /^\d/.test(cleanChunk.trim())) ||
            (/\d$/.test(prev.text) && /^[A-Za-z]/.test(cleanChunk.trim()));
          const needsSpace =
            prev.text.length > 0 &&
            cleanChunk.length > 0 &&
            !/^[\s.,!?;:'")]/.test(cleanChunk) &&
            !/[\s'"]$/.test(prev.text) &&
            (prevHadTrailingSpace || curHasLeadingSpace || joiningNumber);
          prev.text = `${prev.text}${needsSpace ? ' ' : ''}${cleanChunk.replace(/^\s+/, '')}`;
        }
        prev.rawLastText = chunk.text;
        prev.newlineAfter = Boolean(chunk.newlineAfter);
        prev.merged = true;
        if (!chunk.isLiteral) prev.hasDynamicFragment = true;
        prev.chunks.push(chunk);
      } else {
        coalesced.push({
          lineId: chunk.lineId,
          eclKey: chunk.eclKey,
          addrHex: chunk.addrHex,
          text: chunk.text.trim(),
          rawLastText: chunk.text,
          hasDynamicFragment: !chunk.isLiteral,
          merged: false,
          newlineAfter: Boolean(chunk.newlineAfter),
          chunks: [chunk],
        });
      }
    }

    const lines = coalesced.map((entry) => {
      // Stitch literal TTS clips + dynamic spoken number clips (e.g. "DECK " + 3 + "." or "COUNT " + 41 + " TO FIRE.")
      let dynamicClips: VoiceClipRef[] | undefined;
      if (entry.hasDynamicFragment || entry.merged) {
        const stitched: VoiceClipRef[] = [];
        let usedNumberClip = false;
        for (const ch of entry.chunks) {
          const trimmed = ch.text.trim();
          const numMatch = !ch.isLiteral ? trimmed.match(/^-?\d+/) : null;
          if (numMatch) {
            const numClips = buildNumberClips(parseInt(numMatch[0], 10), stitched.length);
            if (numClips.length > 0) {
              stitched.push(...numClips);
              usedNumberClip = true;
            }
          } else {
            const vClips = this.bundle.voiceManifest?.lines?.[ch.lineId]?.clips;
            if (vClips && vClips.length > 0) {
              for (const vc of vClips) {
                stitched.push({ ...vc, seg_index: stitched.length });
              }
            }
          }
        }
        if (stitched.length > 0 && (usedNumberClip || entry.merged)) {
          dynamicClips = stitched;
        }
      }

      const existing = this.bundle.dialogueLineById.get(entry.lineId);
      if (existing && existing.text) {
        const textExtended =
          entry.merged && entry.text.trim().length > existing.text.trim().length + 3;
        if (entry.hasDynamicFragment || textExtended || dynamicClips) {
          return {
            ...existing,
            id: textExtended ? `${entry.lineId}__merged` : existing.id,
            text: entry.text,
            ...(dynamicClips ? { dynamicClips, dynamicPauseMs: 0 } : {}),
          };
        }
        return existing;
      }
      return {
        id: entry.lineId,
        ecl: entry.eclKey,
        addr: entry.addrHex,
        op: 'PRINT_CLEAR' as const,
        text_kind: 'literal' as const,
        text: entry.text,
        picture: null,
        picture_keys: [] as string[],
        picture_load_id: null,
        picture_load_ids: [] as string[],
        entry_vectors: [] as string[],
        sprite_id: null,
        word_count: entry.text.split(/\s+/).length,
        speaker: 'NARRATOR',
        voice: 'narrator' as const,
        confidence: 'high' as const,
        evidence: 'ecl_vm_live',
        ...(dynamicClips ? { dynamicClips, dynamicPauseMs: 0 } : {}),
      };
    });

    if (y.kind === 'idle') {
      this.activeEclDialogState = null;
      this.eclVmBusy = false;
      this.corridorRenderer?.clearCorridorSprite();
      const idlePicKey = fxSummary.explicitPictureSet ? this.eclVmActivePictureKey : null;
      // Clear active picture once the script settles to idle so room stills (e.g. Hydroponics Lab) never bleed into other rooms!
      this.eclVmActivePictureKey = null;
      if (!opts?.restoring) {
        this.saveToSlot(0, true);
      }
      this.refreshHud();
      if (lines.length > 0) {
        if (!opts?.restoring) {
          for (const l of lines) {
            if (l.text) this.appendLog(l.text.replace(/\n+/g, ' • '), 'info');
          }
        }
        // Show authentic OG non-WAIT signs / room plaques (PRINT_CLEAR ... EXIT) in the bottom dialogue box
        const loopVideoUrl = idlePicKey ? PICTURE_KEY_VIDEO_MAP[idlePicKey] : undefined;
        const beat: ActiveDialogueBeat = {
          id: `VM_${vm.eclKey}_${lines[0].addr}_idle`,
          ecl: vm.eclKey,
          addr: lines[0].addr,
          pictureKey: idlePicKey,
          pictureKind: idlePicKey ? (idlePicKey.startsWith('BIGPIC') ? 'bigpic' : 'pic') : 'none',
          loopVideoUrl,
          titleOverride: `${this.exploration.sector.label}`,
          lines,
          matchedCutscene: null,
        };
        this.dialogueOverlay.showBeat(
          beat,
          (cs) => this.cutscenePlayer.playCutscene(cs, this.party, this.bundle.rules),
          undefined,
          undefined,
          opts?.startLineIdx ?? 0
        );
      }
      return;
    }

    this.eclVmBusy = true;

    const dispatchAfterText = () => {
      if (y.kind === 'wait') {
        this.activeEclDialogState = null;
        this.handleLiveEclVmYield(vm.resumeWait());
      } else if (y.kind === 'menu') {
        // On ECL2_B34 / ECL6_B99 hub menus, if the UI already switched to a rich hub, don't trap with modal
        if (this.hubLocation !== 'explore_3d') {
          this.activeEclDialogState = null;
          this.eclVmBusy = false;
          return;
        }
        this.activeEclDialogState = { yield: y, stage: 'prompt' };
        openExplorationChoiceDialog(
          {
            id: `vm_menu_${y.addrHex}`,
            title: `${this.exploration.sector.label} // ${y.isActionMenu ? 'TACTICAL ACTION' : 'OPTIONS'}`,
            subtitle: `(${vm.x}, ${vm.y})`,
            badgeLabel: y.isActionMenu ? 'ACTION' : 'MENU',
            promptText: y.prompt || lines[lines.length - 1]?.text || 'Choose an option:',
            options: y.items.map((lbl, idx) => ({
              id: `m_${idx}`,
              label: lbl,
              description: '',
              tone: idx === 0 ? ('primary' as const) : ('neutral' as const),
            })),
          },
          (ans) => {
            this.activeEclDialogState = null;
            const idx = Number(ans.id.replace('m_', '')) || 0;
            this.handleLiveEclVmYield(vm.resumeMenu(idx));
          }
        );
      } else if (y.kind === 'yes_no') {
        this.activeEclDialogState = { yield: y, stage: 'prompt' };
        openExplorationChoiceDialog(
          {
            id: `vm_yn_${y.addrHex}`,
            title: `${this.exploration.sector.label} // DECISION`,
            subtitle: `(${vm.x}, ${vm.y})`,
            badgeLabel: 'YES / NO',
            promptText: lines[lines.length - 1]?.text ?? 'Proceed?',
            options: [
              { id: 'yes', label: 'YES', description: '', tone: 'primary' },
              { id: 'no', label: 'NO', description: '', tone: 'neutral' },
            ],
          },
          (ans) => {
            this.activeEclDialogState = null;
            this.handleLiveEclVmYield(vm.resumeYesNo(ans.id === 'yes'));
          }
        );
      } else if (y.kind === 'input_number') {
        this.activeEclDialogState = { yield: y, stage: 'prompt' };
        this.openEclVmInputModal(
          'number',
          `${this.exploration.sector.label} // NUMERIC INPUT`,
          lines[lines.length - 1]?.text ?? 'Enter a number:',
          (raw) => {
            this.activeEclDialogState = null;
            const parsed = Math.max(0, Math.min(999999, parseInt(raw, 10) || 0));
            this.handleLiveEclVmYield(vm.resumeInputNumber(parsed));
          }
        );
      } else if (y.kind === 'input_string') {
        this.activeEclDialogState = { yield: y, stage: 'prompt' };
        this.openEclVmInputModal(
          'text',
          `${this.exploration.sector.label} // TERMINAL INPUT`,
          lines[lines.length - 1]?.text ?? 'Enter text:',
          (raw) => {
            this.activeEclDialogState = null;
            this.handleLiveEclVmYield(vm.resumeInputString(raw.trim().toUpperCase()));
          }
        );
      } else if (y.kind === 'pick_character') {
        this.activeEclDialogState = { yield: y, stage: 'prompt' };
        openExplorationChoiceDialog(
          {
            id: `vm_pick_${y.addrHex}`,
            title: `${this.exploration.sector.label} // SELECT OPERATIVE`,
            subtitle: `(${vm.x}, ${vm.y})`,
            badgeLabel: 'SQUAD',
            promptText: y.prompt || 'Choose an operative:',
            options: this.party.map((ch, idx) => ({
              id: `c_${idx}`,
              label: `${ch.name} (HP ${ch.hpCurrent}/${ch.hpMax} • ${ch.status})`,
              description: '',
              tone: idx === 0 ? ('primary' as const) : ('neutral' as const),
            })),
          },
          (ans) => {
            this.activeEclDialogState = null;
            const idx = Number(ans.id.replace('c_', '')) || 0;
            this.handleLiveEclVmYield(vm.resumePickCharacter(idx));
          }
        );
      } else if (y.kind === 'combat') {
        this.activeEclDialogState = null;
        const awardBooty = (cr: number, itemIds: number[]) => {
          if (cr > 0) divvyCredits(this.party, cr);
          const names: string[] = [];
          for (const itemId of itemIds) {
            // Exact OG interp.cpp:749: TREASURE operand is 1-based ITEM0 record id (1..91), NOT itemType!
            const tmpl = this.bundle.items.templates.find((t) => t.id === itemId);
            if (tmpl) {
              const receiver = this.party.find((c) => c.status !== 'Dead' && c.inventory.length < 16);
              if (receiver) {
                giveItemSafe(receiver, structuredClone(tmpl));
                names.push(tmpl.name);
              }
            }
          }
          if (cr > 0 || names.length > 0) {
            const parts: string[] = [];
            if (cr > 0) parts.push(`+${cr} CR`);
            if (names.length > 0) parts.push(names.join(', '));
            this.appendLog(`BOOTY RECOVERED: ${parts.join(' • ')}`, 'victory');
            this.showToast(`Treasure: ${parts.join(' • ')}`);
          }
        };

        // Exact OG combat.cpp:40-45: COMBAT with 0 queued monsters skips combat and awards booty directly!
        const roster = y.monsters.flatMap((m) => {
          const tmpl = this.bundle.monsters.find((rec) => rec.id === m.monsterId);
          if (!tmpl) return [];
          const exactCpic = `${vm.eclFile}_${m.picId}`;
          const resolvedCpic = this.bundle.cpicManifest?.entries?.[exactCpic]
            ? exactCpic
            : tmpl.cpicKey;
          return Array.from({ length: Math.max(1, m.count) }, () => ({
            ...tmpl,
            cpicKey: resolvedCpic,
          }));
        });
        const hasHostilePartyMember = this.party.some(
          (c) => c.side === 1 && c.status !== 'Dead'
        );
        if (roster.length === 0 && !hasHostilePartyMember) {
          awardBooty(y.lootCredits, y.lootItemTypes);
          this.handleLiveEclVmYield(vm.resumeCombat('victory', 0));
          return;
        }
        this.pendingEclVmCombat = true;
        this.pendingEclVmLoot = { credits: y.lootCredits, itemTypes: [...y.lootItemTypes] };
        const soloChar = y.solo ? this.party[vm.getCurrentCharIndex()] ?? this.party[0] : null;
        this.startCombatWithMonsters(roster, {
          startDistance: Math.max(0, Math.min(2, y.sprite.currentDist || 1)),
          approachMask: y.sprite.approachMask || undefined,
          soloChampionUid: soloChar?.uid,
          allowEmptyMonsters: hasHostilePartyMember,
          surpriseMask: y.surpriseMask,
          enemyHitMod: y.enemyHitMod,
          partyHitMod: y.partyHitMod,
          partyMoveMod: y.partyMoveMod,
        });
      } else if (y.kind === 'space_combat') {
        this.activeEclDialogState = null;
        const enemies = this.bundle.ships.enemyShips;
        const chosenIdx = Math.max(0, Math.min(enemies.length - 1, (y.enemyType - 1) % Math.max(1, enemies.length)));
        const enemy = enemies[chosenIdx] ?? enemies[0];
        const partyShip = applyShipStateToSpaceCombat(this.shipState, this.bundle.ships.partyShip);
        this.pendingEclVmSpaceCombat = true;
        this.spaceCombat = createSpaceCombat(partyShip, enemy, this.party, this.bundle.rules);
        this.switchMode('space_combat');
      } else if (y.kind === 'logbook') {
        this.activeEclDialogState = null;
        const mappedId = resolveOgLogbookId(y.entryId);
        if (mappedId !== null) {
          this.unlockAndAnnounceLogbook([mappedId]);
        }
        this.handleLiveEclVmYield(vm.resumeModal());
      } else if (y.kind === 'shop') {
        this.activeEclDialogState = null;
        // Exact OG interp.cpp:1211: block VM execution until the player exits Shop #y.shopId!
        this.openSpaceportDistrictsModal(
          `SUPPLY DEPOT — SHOP #${y.shopId}`,
          'Authentic Gold Box local storefront',
          () => this.handleLiveEclVmYield(vm.resumeModal())
        );
      } else if (y.kind === 'team_menu') {
        this.activeEclDialogState = null;
        this.handleLiveEclVmYield(vm.resumeModal());
      } else if (y.kind === 'party_lost') {
        this.activeEclDialogState = null;
        this.eclVmBusy = false;
        this.appendLog('ALL OPERATIVES INCAPACITATED — Reload a saved game from SAVE / LOAD.', 'hazard');
        this.showToast('SQUAD LOST — Open SAVE / LOAD to restore a slot.');
      }
    };

    const showDialogueOrDispatch = () => {
      if (opts?.restoring && opts.startStage === 'prompt') {
        dispatchAfterText();
        return;
      }

      const corridorSpriteShowing = Boolean(vm.sprite.active || fxSummary.spriteSteps.length > 0);
      const customSceneStill = !corridorSpriteShowing
        ? lines
            .map((l) => BuckRogersRemakeApp.CUSTOM_SCENE_STILL_MAP[l.id.replace(/__merged$/, '')])
            .find((u): u is string => Boolean(u)) ?? null
        : null;
      const effectivePicKey =
        corridorSpriteShowing && !fxSummary.explicitPictureSet
          ? null
          : this.eclVmActivePictureKey ?? customSceneStill;

      // For YES/NO and MENU prompts where the only line is the question itself, pass straight into the choice modal
      const suppressRedundantOverlay =
        (y.kind === 'yes_no' || y.kind === 'input_number' || y.kind === 'input_string') &&
        lines.length === 1 &&
        !effectivePicKey;

      if (lines.length > 0 && !suppressRedundantOverlay) {
        const picKey = effectivePicKey;
        const firstCleanLineId = lines[0].id.replace(/__merged$/, '');
        const isScotDosIntroBeat =
          lines.length === 1 && firstCleanLineId === 'ECL2_B33_9A34';
        const spokenVideoUrl = isScotDosIntroBeat
          ? '/hd_assets/cutscenes/CS_NPC_SCOT_DOS_INTRO.mp4'
          : undefined;
        const loopVideoUrl = !spokenVideoUrl && picKey ? PICTURE_KEY_VIDEO_MAP[picKey] : undefined;
        const matchedCs = spokenVideoUrl
          ? this.bundle.cutscenes.cutscenes.find((c) => c.id === 'CS_NPC_SCOT_DOS_INTRO') ?? null
          : loopVideoUrl
          ? this.bundle.cutscenes.cutscenes.find((c) => c.output_file && loopVideoUrl.includes(c.output_file.split('/').pop() ?? '__')) ?? null
          : null;
        const yieldAddr = 'addrHex' in y ? y.addrHex : '0x0000';
        const beat: ActiveDialogueBeat = {
          id: `VM_${vm.eclKey}_${yieldAddr}_${y.kind}`,
          ecl: vm.eclKey,
          addr: lines[0].addr,
          pictureKey: picKey,
          pictureKind: picKey
            ? picKey.startsWith('BIGPIC') || picKey.startsWith('/')
              ? 'bigpic'
              : 'pic'
            : 'none',
          spokenVideoUrl,
          loopVideoUrl,
          autoContinue: spokenVideoUrl ? true : undefined,
          dockBottom: !spokenVideoUrl && corridorSpriteShowing ? true : undefined,
          titleOverride: isScotDosIntroBeat
            ? 'SCOT.DOS // DIGITAL PERSONALITY'
            : `${this.exploration.sector.label}`,
          lines,
          matchedCutscene: matchedCs,
        };
        this.activeEclDialogState = { yield: y, stage: 'dialogue' };
        this.dialogueOverlay.showBeat(
          beat,
          (cs) => this.cutscenePlayer.playCutscene(cs, this.party, this.bundle.rules),
          dispatchAfterText,
          undefined,
          opts?.startLineIdx ?? 0
        );
      } else {
        dispatchAfterText();
      }
    };

    // Animate corridor encounter sprites approaching (SPRITE_START / SPRITE_ADVANCE) with a dramatic reveal beat
    // before popping the bottom dialogue box or entering isometric combat!
    if (!opts?.restoring && fxSummary.spriteSteps.length > 0 && this.corridorRenderer) {
      const steps = fxSummary.spriteSteps;
      const showStep = (step: { spriteId: number; dist: number; isAdvance: boolean }) => {
        const enc = getSectorEncounters(this.bundle, vm.eclKey).find(
          (e) =>
            (e.sprite_key && e.sprite_key.endsWith(`#${step.spriteId}`)) ||
            e.sprite_id === step.spriteId
        );
        if (enc && enc.canonical_sprite && this.corridorRenderer) {
          this.corridorRenderer.setCorridorSprite(
            enc.canonical_sprite,
            enc.sprite_key ?? `SPRIT${vm.eclFile}.DAX#${step.spriteId}`,
            step.dist,
            step.isAdvance,
            enc.sprite_key ?? `SPRIT #${step.spriteId}`
          );
          if (step.isAdvance) {
            this.audio.playSfx(10, 0);
          }
        }
      };

      this.encounterRevealLocked = true;
      showStep(steps[0]);
      for (let i = 1; i < steps.length; i++) {
        window.setTimeout(() => showStep(steps[i]), i * 650);
      }
      const totalRevealMs = (steps.length - 1) * 650 + 950;
      window.setTimeout(() => {
        this.encounterRevealLocked = false;
        showDialogueOrDispatch();
      }, totalRevealMs);
      return;
    }

    showDialogueOrDispatch();
  }

  private playShipBoardingIntro(): void {
    const bs = this.shipBoardingState;
    if (!bs || !bs.active || bs.clearedCombats.tube) return;
    bs.clearedCombats.tube = true;
    const damageSummary: string[] = [];
    if (bs.enemyControlDown) damageSummary.push('Enemy Bridge Controls already crippled by ship fire!');
    if (bs.enemyEnginesDown) damageSummary.push('Enemy Engineering already crippled by ship fire!');
    if (damageSummary.length > 0) {
      this.appendLog(damageSummary.join(' '), 'victory');
    }
    const tubeRoster = resolveBoardingRoster(this.bundle, bs.profile.boardingTubeRoster);
    this.showBoardingLines(
      'ECL3_B52_INTRO',
      `${bs.profile.shipClassLabel} "${bs.shipName.toUpperCase()}" // BOARDING TUBE`,
      ['ECL3_B52_80CD'],
      'YOU CHARGE INTO THE BOARDING TUBE AND ATTACK!',
      () => {
        this.startCombatWithMonsters(tubeRoster, { startDistance: 1, forceZeroG: true });
      }
    );
  }

  private showBoardingLines(
    id: string,
    title: string,
    lineIds: string[],
    fallbackText: string,
    onDone?: () => void
  ): void {
    const resolved = lineIds
      .map((lid) => this.bundle.dialogueLineById.get(lid))
      .filter((l): l is NonNullable<typeof l> => Boolean(l && l.text));
    const lines =
      resolved.length > 0
        ? resolved
        : [
            {
              id,
              ecl: 'ECL3_B52',
              addr: '0x0000',
              op: 'PRINT_CLEAR' as const,
              text_kind: 'literal' as const,
              text: fallbackText,
              picture: null,
              picture_keys: [] as string[],
              picture_load_id: null,
              picture_load_ids: [] as string[],
              entry_vectors: [] as string[],
              sprite_id: null,
              word_count: fallbackText.split(/\s+/).length,
              speaker: 'NARRATOR',
              voice: 'narrator' as const,
              confidence: 'high' as const,
              evidence: 'ship_boarding_runtime',
            },
          ];
    const beat: ActiveDialogueBeat = {
      id,
      ecl: 'ECL3_B52',
      addr: lines[0].addr,
      pictureKey: null,
      pictureKind: 'none',
      titleOverride: title,
      lines,
      matchedCutscene: null,
    };
    this.dialogueOverlay.showBeat(
      beat,
      (cs) => this.cutscenePlayer.playCutscene(cs, this.party, this.bundle.rules),
      onDone
    );
  }

  private openShipLiftMenu(): void {
    const bs = this.shipBoardingState;
    if (!bs || !bs.active) return;
    const targets: ShipDeckSection[] = (['airlock', 'bridge', 'engineering'] as ShipDeckSection[]).filter(
      (s) => s !== bs.section
    );
    openExplorationChoiceDialog(
      {
        id: 'ecl3_b52_lift',
        title: `${bs.profile.shipClassLabel} "${bs.shipName.toUpperCase()}" // LIFT`,
        subtitle: getBoardingProgressSummary(bs),
        badgeLabel: 'SHIP LIFT',
        promptText: `WHAT LEVEL? (Currently on ${getShipSectionLabel(bs.section)})`,
        options: [
          ...targets.map((sec) => ({
            id: `sec_${sec}`,
            label: sec.toUpperCase(),
            description:
              sec === 'bridge'
                ? bs.enemyControlDown
                  ? 'Ride lift to Bridge Deck (badly damaged from space combat).'
                  : 'Ride lift to Bridge Deck to neutralize main & auxiliary controls.'
                : sec === 'engineering'
                ? bs.enemyEnginesDown
                  ? 'Ride lift to Engineering Deck (badly damaged from space combat).'
                  : 'Ride lift to Engineering Deck to neutralize reactor & drive controls.'
                : 'Return to Airlock Deck & boarding tube to Maelstrom Rider.',
            tone: 'primary' as const,
          })),
          {
            id: 'stay',
            label: 'STAY',
            description: `Remain on ${getShipSectionLabel(bs.section)}.`,
            tone: 'neutral',
          },
        ],
      },
      (chosen) => {
        if (chosen.id === 'stay') return;
        const target = chosen.id.replace('sec_', '') as ShipDeckSection;
        const dest = getShipLiftDestination(bs, target);
        bs.section = target;
        this.exploration.x = dest.x;
        this.exploration.y = dest.y;
        this.exploration.facing = dest.facing;
        markVisibleExplored(this.exploration);
        this.audio.playSfx(10, 0);
        this.appendLog(
          `Ship lift arrived at ${getShipSectionLabel(target)} (${dest.x}, ${dest.y}).${dest.damageNotice ? ` ${dest.damageNotice}` : ''}`,
          'info'
        );
        if (dest.damageNotice) {
          this.showToast(dest.damageNotice);
        }
        this.refreshHud();
      }
    );
  }

  private completeShipCapture(): void {
    const bs = this.shipBoardingState;
    if (!bs) return;
    const { shipName, profile } = bs;
    divvyCredits(this.party, profile.prizeCredits);
    this.awardLivingPartyXp(profile.prizeXp);
    this.campaignFlags.totalCombatsWon += 1;
    this.appendLog(
      `SHIP CAPTURED! ${profile.shipClassLabel} "${shipName}" neutralized (+${profile.prizeXp} XP, +${profile.prizeCredits} CR prize salvage)!`,
      'victory'
    );
    this.showToast(`CAPTURED "${shipName.toUpperCase()}"! +${profile.prizeXp} XP, +${profile.prizeCredits} CR!`);
    this.activeBoardingContext = null;
    this.shipBoardingState = null;
    this.saveToSlot(0, true);
    this.openHub('solar_map');
  }

  private handleShipBoardingEvent(eventId: number): void {
    const bs = this.shipBoardingState;
    if (!bs || !bs.active) return;
    const act = handleShipBoardingZone(this.bundle, bs, eventId);
    if (act.kind === 'none') return;

    if (act.logText) {
      this.appendLog(act.logText, act.kind === 'combat' ? 'hazard' : act.kind === 'captured' ? 'victory' : 'info');
    }

    if (act.kind === 'lift_menu') {
      this.openShipLiftMenu();
      return;
    }

    if (act.kind === 'airlock_escape') {
      openExplorationChoiceDialog(
        {
          id: 'ecl3_b52_escape',
          title: 'BOARDING TUBE AIRLOCK',
          subtitle: getBoardingProgressSummary(bs),
          badgeLabel: 'AIRLOCK',
          promptText: 'THE AIRLOCK TO YOUR SHIP LIES TO THE EAST. Undock and return to Maelstrom Rider?',
          options: [
            {
              id: 'undock',
              label: 'CYCLE AIRLOCK & RETURN TO SHIP',
              description: 'Disengage from the boarded vessel and return to Solar System Helm.',
              tone: 'primary',
            },
            {
              id: 'stay',
              label: 'CONTINUE BOARDING',
              description: 'Stay aboard and finish securing Bridge & Engineering.',
              tone: 'neutral',
            },
          ],
        },
        (ans) => {
          if (ans.id === 'undock') {
            this.showBoardingLines(
              'ECL3_B52_ESCAPED',
              'AIRLOCK CYCLING',
              ['ECL3_B52_815F', 'ECL3_B52_8187'],
              'THE AIRLOCK CYCLES... YOU ESCAPE TO YOUR SHIP.',
              () => {
                this.appendLog(`Undocked from ${bs.shipName} and returned to Maelstrom Rider.`, 'info');
                this.openHub('solar_map');
              }
            );
          }
        }
      );
      return;
    }

    if (act.kind === 'combat' && act.monsters && act.combatSlot) {
      bs.clearedCombats[act.combatSlot] = true;
      this.showBoardingLines(
        `ECL3_B52_CBT_${eventId}`,
        act.title ?? 'HOSTILE CREW',
        act.lineIds ?? [],
        act.fallbackText ?? 'ENEMY CREW ATTACKS!',
        () => {
          this.startCombatWithMonsters(act.monsters!, { startDistance: 1, forceZeroG: true });
        }
      );
      return;
    }

    if (act.kind === 'captured') {
      this.showBoardingLines(
        'ECL3_B52_CAPTURED',
        act.title ?? 'SHIP CAPTURED',
        act.lineIds ?? ['ECL3_B52_8815'],
        act.fallbackText ?? 'YOU HAVE CAPTURED THEIR SHIP.',
        () => this.completeShipCapture()
      );
      return;
    }

    if (act.kind === 'control_bank' || act.kind === 'flavor') {
      this.showBoardingLines(
        `ECL3_B52_EV_${eventId}`,
        act.title ?? bs.profile.deckTitle,
        act.lineIds ?? [],
        act.fallbackText ?? ''
      );
      this.refreshHud();
    }
  }

  private openMultiFloorLiftMenu(eclKey: string, eventId: number): boolean {
    const prompt = buildMultiFloorPrompt(eclKey, eventId, this.exploration.x, this.exploration.y);
    if (!prompt) return false;
    openExplorationChoiceDialog(
      {
        id: prompt.id,
        title: prompt.title,
        subtitle: prompt.subtitle,
        badgeLabel: 'LIFT',
        promptText: prompt.promptText,
        options: prompt.options.map((o) => ({
          id: o.id,
          label: o.label,
          description: o.description,
          tone: o.tone,
        })),
      },
      (chosen) => {
        const opt = prompt.options.find((o) => o.id === chosen.id);
        if (!opt || opt.id === 'stay') return;
        if (opt.transitionSector) {
          this.appendLog(`Lift transitioned to ${opt.transitionSector}.`, 'victory');
          this.enterDungeonSector(opt.transitionSector);
          return;
        }
        if (typeof opt.x === 'number' && typeof opt.y === 'number') {
          this.exploration.x = opt.x;
          this.exploration.y = opt.y;
          if (opt.facing !== undefined) this.exploration.facing = opt.facing;
          markVisibleExplored(this.exploration);
          this.audio.playSfx(10, 0);
          this.appendLog(`Lift arrived: ${opt.description}.`, 'info');
          this.refreshHud();
        }
      }
    );
    return true;
  }

  private playDerelictBoardingIntro(): void {
    // Authentic OG ECL2_B32 init sequence (0x8071..0x82C1): Klaxons -> BIGPIC1#115 spectral figure -> Ship lurch + 0G Maneuver damage
    const getLines = (ids: string[]) =>
      ids
        .map((id) => this.bundle.dialogueLineById.get(id))
        .filter((l): l is NonNullable<typeof l> => Boolean(l && l.text));
    const beats: ActiveDialogueBeat[] = [
      {
        id: 'DERELICT_INTRO_1',
        ecl: 'ECL2_B32',
        addr: '0x8071',
        pictureKey: null,
        pictureKind: 'none',
        dockBottom: true,
        titleOverride: 'DERELICT VESSEL // AIRLOCK BREACH (DECK 2)',
        autoContinue: true,
        lines: getLines(['ECL2_B32_8071', 'ECL2_B32_80E1']),
        matchedCutscene: null,
      },
      {
        id: 'DERELICT_INTRO_2',
        ecl: 'ECL2_B32',
        addr: '0x817B',
        pictureKey: 'BIGPIC1.DAX#115',
        pictureKind: 'bigpic',
        titleOverride: 'DERELICT VESSEL // CORRIDOR APPARITION',
        autoContinue: true,
        lines: getLines(['ECL2_B32_817B', 'ECL2_B32_8207']),
        matchedCutscene: null,
      },
      {
        id: 'DERELICT_INTRO_3',
        ecl: 'ECL2_B32',
        addr: '0x8255',
        pictureKey: null,
        pictureKind: 'none',
        dockBottom: true,
        titleOverride: 'DERELICT VESSEL // ZERO-G IMPACT',
        autoContinue: true,
        lines: getLines(['ECL2_B32_8255']),
        matchedCutscene: null,
      },
    ];
    const finishIntro = () => {
      // Authentic OG 0x82B4: SKILL_DAMAGE Maneuver in 0G (67), difficulty 1, 1d4 impact
      const dmgRes = resolveSkillDamageHazard(this.bundle.rules, this.party, {
        skillId: 67,
        skillName: 'Maneuver in 0G',
        difficulty: 1,
        diceCount: 1,
        diceSides: 4,
        bonus: 0,
        hazardLabel: 'Hull Lurch (Maneuver in 0G)',
      });
      this.audio.playSfx(13, 0);
      this.appendLog(dmgRes.log, 'hazard');
      this.showToast('AIRLOCK SEALED BEHIND YOU — EXPLORE THE DERELICT (DECK 2)!');
      this.refreshHud();
    };
    const runBeat = (idx: number) => {
      if (idx >= beats.length) {
        finishIntro();
        return;
      }
      this.dialogueOverlay.showBeat(
        beats[idx],
        (cs) => this.cutscenePlayer.playCutscene(cs, this.party, this.bundle.rules),
        () => runBeat(idx + 1),
        () => finishIntro()
      );
    };
    this.audio.playSfx(12, 0);
    runBeat(0);
  }

  private showDerelictLines(
    id: string,
    title: string,
    lineIds: string[],
    opts?: { pictureKey?: string | null; extraText?: string; onDone?: () => void }
  ): void {
    const lines = lineIds
      .map((lid) => this.bundle.dialogueLineById.get(lid))
      .filter((l): l is NonNullable<typeof l> => Boolean(l && l.text));
    if (opts?.extraText) {
      const base = lines[0] ?? this.bundle.dialogueLineById.get('ECL2_B32_8963');
      if (base) {
        lines.push({
          ...base,
          id: `${id}_EXTRA`,
          speaker: 'NARRATOR',
          voice: 'narrator',
          text: opts.extraText,
        });
      }
    }
    if (lines.length === 0) {
      opts?.onDone?.();
      return;
    }
    const picKey = opts?.pictureKey ?? null;
    this.dialogueOverlay.showBeat(
      {
        id,
        ecl: 'ECL2_B32',
        addr: '0x8000',
        pictureKey: picKey,
        pictureKind: picKey ? (picKey.startsWith('BIGPIC') ? 'bigpic' : 'portrait') : 'none',
        dockBottom: !picKey,
        titleOverride: title,
        lines,
        matchedCutscene: null,
      },
      (cs) => this.cutscenePlayer.playCutscene(cs, this.party, this.bundle.rules),
      () => opts?.onDone?.()
    );
  }

  private openDerelictAirshaftMenu(deckNum: number): void {
    const clamped = Math.max(1, Math.min(9, deckNum));
    const pos = DERELICT_AIRSHAFT_DECKS[clamped] ?? { x: 0, y: 10 };
    this.derelictState.deck = clamped;
    this.exploration.x = pos.x;
    this.exploration.y = pos.y;
    this.exploration.facing = 1;
    markVisibleExplored(this.exploration);
    this.refreshHud();

    const opts: Array<{ id: string; label: string; description: string; tone: 'primary' | 'neutral' }> = [];
    if (clamped < 9) {
      opts.push({
        id: 'air_up',
        label: `CLIMB UP → ${getDerelictDeckLabel(clamped + 1)}`,
        description: `Ascend the narrow zero-G airshaft to Deck ${clamped + 1}.`,
        tone: 'primary',
      });
    }
    if (clamped > 1) {
      opts.push({
        id: 'air_down',
        label: `CLIMB DOWN → ${getDerelictDeckLabel(clamped - 1)}`,
        description: `Descend the narrow zero-G airshaft to Deck ${clamped - 1}.`,
        tone: 'primary',
      });
    }
    opts.push({
      id: 'air_stay',
      label: `EXIT ONTO ${getDerelictDeckLabel(clamped)}`,
      description: `Crawl out of the airshaft onto Deck ${clamped} to explore.`,
      tone: 'neutral',
    });

    openExplorationChoiceDialog(
      {
        id: `ecl2_airshaft_d${clamped}`,
        title: `DERELICT AIRSHAFT // ${getDerelictDeckLabel(clamped)}`,
        subtitle: `(${pos.x}, ${pos.y})`,
        badgeLabel: `DECK ${clamped}`,
        promptText: `A STENCILLED NUMBER INDICATES YOU ARE ON DECK ${clamped}.`,
        options: opts,
      },
      (picked) => {
        if (picked.id === 'air_stay') {
          this.exploration.x = Math.min(15, pos.x + 1);
          this.exploration.y = pos.y;
          this.exploration.facing = 1;
          markVisibleExplored(this.exploration);
          this.corridorRenderer?.triggerLerp('forward');
          this.audio.playSfx(10, 0);
          this.appendLog(`Exited airshaft onto ${getDerelictDeckLabel(clamped)}.`, 'info');
          this.refreshHud();
          return;
        }
        const nextDeck = picked.id === 'air_up' ? Math.min(9, clamped + 1) : Math.max(1, clamped - 1);
        this.audio.playSfx(10, 0);
        // OG ECL2_B32 (0x9097): solo ECG ambush chance while climbing between decks (suppressed once Argon killed ECGs)
        if (!this.derelictState.argonOverrideDone && Math.random() < 0.2) {
          const ecgEnc = this.bundle.dungeonEncounters.encounters.find((e) => e.id === 'SPR_ECL2_B32_9097');
          const smEcg = this.bundle.monsters.find((m) => m.id === 10) ?? this.bundle.monsters.find((m) => m.id === 11);
          if (ecgEnc?.canonical_sprite) {
            this.corridorRenderer?.setCorridorSprite(ecgEnc.canonical_sprite, ecgEnc.sprite_key ?? 'ECG', 0, false);
          }
          const nextPos = DERELICT_AIRSHAFT_DECKS[nextDeck] ?? pos;
          this.derelictState.deck = nextDeck;
          this.exploration.x = nextPos.x;
          this.exploration.y = nextPos.y;
          markVisibleExplored(this.exploration);
          this.refreshHud();
          const leadOp = this.party.find((c) => c.status === 'Okay' && c.hpCurrent > 0);
          this.appendLog(
            `AIRSHAFT AMBUSH (Deck ${nextDeck}): Horrid Gennies slip into the shaft — ${leadOp?.name ?? 'point'} faces them alone!`,
            'hazard'
          );
          if (smEcg) {
            this.startCombatWithMonsters([smEcg, smEcg], {
              soloChampionUid: leadOp?.uid,
              startDistance: 1,
              forceZeroG: true,
            });
            return;
          }
        }
        this.openDerelictAirshaftMenu(nextDeck);
      }
    );
  }

  private handleDerelictShipEvent(eventId: number): boolean {
    const ds = this.derelictState;
    ds.deck = inferDerelictDeckFromCoords(this.exploration.x, this.exploration.y, ds.deck);
    const hasVisited = (k: string) => ds.visitedEvents.includes(k);
    const markVisited = (k: string) => {
      if (!ds.visitedEvents.includes(k)) ds.visitedEvents.push(k);
    };
    const spawnMonsters = (ids: Array<[number, number]>) => {
      const list: MonsterRecord[] = [];
      for (const [mid, cnt] of ids) {
        const tmpl = this.bundle.monsters.find((m) => m.id === mid);
        if (tmpl) for (let i = 0; i < cnt; i++) list.push(tmpl);
      }
      return list;
    };

    // 1. All 5 OG Ladder Networks (Events 4, 7, 8, 9, 10) across Decks 0..10
    if (eventId === 4 || eventId === 7 || eventId === 8 || eventId === 9 || eventId === 10) {
      const lad = buildDerelictLadderMenu(eventId, ds.deck, ds.argonOverrideDone);
      if (!lad) return true;
      openExplorationChoiceDialog(
        {
          id: `derelict_ladder_${eventId}_${ds.deck}`,
          title: lad.title,
          subtitle: `(${this.exploration.x}, ${this.exploration.y})`,
          badgeLabel: `DECK ${ds.deck}`,
          promptText: lad.prompt,
          options: lad.options.map((o) => ({
            id: o.id,
            label: o.label,
            description: o.description,
            tone: o.isStay ? 'neutral' : 'primary',
          })),
        },
        (picked) => {
          const opt = lad.options.find((o) => o.id === picked.id);
          if (!opt || opt.isStay) {
            this.refreshHud();
            return;
          }
          ds.deck = opt.targetDeck;
          this.exploration.x = opt.targetX;
          this.exploration.y = opt.targetY;
          this.exploration.facing = opt.targetFacing;
          markVisibleExplored(this.exploration);
          this.corridorRenderer?.triggerLerp('forward');
          this.audio.playSfx(10, 0);
          this.appendLog(`Climbed ladder to ${getDerelictDeckLabel(ds.deck)} (${opt.targetX}, ${opt.targetY}).`, 'info');
          this.showToast(`YOU ARE ON ${getDerelictDeckLabel(ds.deck)}.`);
          this.refreshHud();

          // OG ECL2_B33 (0x8A06): Climbing onto Deck 10 before Argon wipeout triggers ECG landing ambush!
          if (opt.triggersDeck10Ambush) {
            const horde = spawnMonsters([
              [11, 1],
              [10, 4],
            ]);
            this.showDerelictLines('ECL2_DECK10_AMBUSH', 'DECK 10 LANDING // HOSTILE HORDE', ['ECL2_B33_8A0F'], {
              onDone: () => this.startCombatWithMonsters(horde, { startDistance: 1, forceZeroG: true }),
            });
          }
        }
      );
      return true;
    }

    // 2. Airshaft Entrance (Event 5) & Airshaft Interior (Event 6)
    if (eventId === 5) {
      // OG 0x8E81: if Argon override done, arm 30-step self-destruct countdown!
      if (ds.argonOverrideDone && !ds.destructArmed) {
        ds.destructArmed = true;
        ds.destructStepsLeft = 30;
        this.showDerelictLines('ECL2_DESTRUCT_ARM', 'SHIP SELF-DESTRUCT ARMED!', ['ECL2_B32_A221', 'ECL2_B32_A259'], {
          onDone: () => this.openDerelictAirshaftMenu(ds.deck),
        });
        return true;
      }
      const firstAir = !hasVisited('airshaft_intro');
      if (firstAir) markVisited('airshaft_intro');
      this.showDerelictLines(
        'ECL2_AIRSHAFT_ENTRY',
        `DERELICT VESSEL // ${getDerelictDeckLabel(ds.deck)}`,
        firstAir ? ['ECL2_B32_8EBA', 'ECL2_B32_8EFD', 'ECL2_B32_8F4B'] : ['ECL2_B32_8EBA', 'ECL2_B32_8F4B'],
        {
          onDone: () => {
            openExplorationChoiceDialog(
              {
                id: `ecl2_air_yn_${ds.deck}`,
                title: `AIRSHAFT ENTRANCE // ${getDerelictDeckLabel(ds.deck)}`,
                subtitle: `(${this.exploration.x}, ${this.exploration.y})`,
                badgeLabel: 'DECISION',
                promptText: 'DO YOU ENTER THE AIRSHAFT?',
                options: [
                  { id: 'yes', label: 'YES — ENTER AIRSHAFT', description: 'Crawl single-file into the airshaft (Decks 1–9).', tone: 'primary' },
                  { id: 'no', label: 'NO — STAY IN CORRIDOR', description: 'Remain on the current deck.', tone: 'neutral' },
                ],
              },
              (ans) => {
                if (ans.id === 'yes') this.openDerelictAirshaftMenu(ds.deck);
                else this.refreshHud();
              }
            );
          },
        }
      );
      return true;
    }

    if (eventId === 6) {
      this.openDerelictAirshaftMenu(ds.deck);
      return true;
    }

    // 3. Deck 2..4 Events (OG ECL2_B32)
    if (eventId === 2) {
      if (hasVisited('ev2')) return true;
      markVisited('ev2');
      this.showDerelictLines('ECL2_EV2', 'DECK 2 // TURRET CONTROLS', ['ECL2_B32_8963']);
      return true;
    }
    if (eventId === 3) {
      if (hasVisited('ev3')) return true;
      markVisited('ev3');
      this.unlockAndAnnounceLogbook([2]);
      this.showDerelictLines('ECL2_EV3', 'DECK 2 // SPECIMEN BAY LOG', [
        'ECL2_B32_89B9',
        'ECL2_B32_8A59',
        'ECL2_B32_8AC9',
        'ECL2_B32_8B02',
        'ECL2_B32_8B99',
        'ECL2_B32_8C05',
        'ECL2_B32_8C5F',
        'ECL2_B32_8CA2',
      ]);
      return true;
    }
    if (eventId === 11) {
      // Deck 0 Utility Shaft: Argon Tanks once SCOT connected!
      if (ds.scotConnected && !ds.hasArgonTanks) {
        ds.hasArgonTanks = true;
        this.showDerelictLines('ECL2_EV11_ARGON', 'DECK 0 // ARGON TANKS RECOVERED', [
          'ECL2_B32_9212',
          'ECL2_B32_9287',
        ]);
        this.appendLog('KEY ITEM: Strapped Argon Tanks! SCOT directs you up to Deck 3 Air Sampling Room.', 'victory');
        this.showToast('ARGON TANKS ACQUIRED — HEAD TO DECK 3!');
      } else {
        this.showDerelictLines('ECL2_EV11_EMPTY', 'DECK 0 // UTILITY SHAFT', ['ECL2_B32_9212', 'ECL2_B32_9267']);
      }
      return true;
    }
    if (eventId === 12) {
      if (ds.argonOverrideDone && !ds.destructArmed) {
        ds.destructArmed = true;
        ds.destructStepsLeft = 30;
        this.showDerelictLines('ECL2_DESTRUCT_ARM2', 'SHIP SELF-DESTRUCT ARMED!', ['ECL2_B32_A221', 'ECL2_B32_A259']);
        return true;
      }
      if (hasVisited('ev12')) return true;
      markVisited('ev12');
      this.showDerelictLines('ECL2_EV12', 'DECK 1 // ENGINEERING DECK', ['ECL2_B32_9311']);
      return true;
    }
    if (eventId === 13) {
      if (hasVisited('ev13')) return true;
      markVisited('ev13');
      this.showDerelictLines('ECL2_EV13', 'DECK 3 // LIFE SUPPORT DECK', ['ECL2_B32_9352']);
      return true;
    }
    if (eventId === 14) {
      if (hasVisited('ev14')) return true;
      markVisited('ev14');
      this.showDerelictLines('ECL2_EV14', 'DECK 4 // CARGO DECK', ['ECL2_B32_93BE']);
      return true;
    }
    if (eventId === 15) {
      if (hasVisited('ev15')) return true;
      markVisited('ev15');
      this.showDerelictLines('ECL2_EV15', 'DECK 3 // HYDROPONICS GARDEN', ['ECL2_B32_93FD'], {
        pictureKey: 'PIC2.DAX#68',
      });
      return true;
    }
    if (eventId === 16) {
      if (hasVisited('ev16')) return true;
      markVisited('ev16');
      this.showDerelictLines('ECL2_EV16', 'DECK 3 // HYDROPONICS VINE TRAP', ['ECL2_B32_94AC', 'ECL2_B32_9556'], {
        onDone: () => {
          openExplorationChoiceDialog(
            {
              id: 'ecl2_ev16_vines',
              title: 'HYDROPONICS VINE TRAP',
              subtitle: 'Deck 3 (0, 2)',
              badgeLabel: 'ACTION',
              promptText: 'An operative is ensnared in pulsing alien vines! How do you respond?',
              options: [
                { id: 'attack', label: 'ATTACK VINES', description: 'Tear into the plant to free your comrade!', tone: 'combat' },
                { id: 'flee', label: 'FLEE', description: 'Try to pull back from the hypnotic garden.', tone: 'neutral' },
                { id: 'watch', label: 'WATCH', description: 'Succumb to the soothing sounds.', tone: 'neutral' },
              ],
            },
            (ans) => {
              if (ans.id === 'attack') {
                const victim = this.party.find((c) => c.status === 'Okay' && c.hpCurrent > 0);
                if (victim) {
                  victim.hpCurrent = Math.max(1, victim.hpCurrent - (Math.floor(Math.random() * 11) + 2));
                }
                this.unlockAndAnnounceLogbook([3]);
                this.awardLivingPartyXp(250);
                this.showDerelictLines('ECL2_EV16_WIN', 'VINE PLANT DESTROYED', ['ECL2_B32_96CD', 'ECL2_B32_975D']);
                this.refreshHud();
              } else {
                // Severe hypnotic thorn damage, then squad snaps out with a narrow escape
                for (const c of this.party) {
                  if (c.status === 'Okay' && c.hpCurrent > 1) {
                    c.hpCurrent = Math.max(1, Math.floor(c.hpCurrent * 0.4));
                  }
                }
                this.showDerelictLines('ECL2_EV16_TRAP', 'HYPNOTIC VINES', ['ECL2_B32_97BD', 'ECL2_B32_9678']);
                this.appendLog('HYDROPONICS HAZARD: Squad barely tore free from the sedative vines!', 'hazard');
                this.refreshHud();
              }
            }
          );
        },
      });
      return true;
    }
    if (eventId === 17) {
      if (!ds.hasArgonTanks || ds.argonReleased || hasVisited('ev17')) return true;
      markVisited('ev17');
      this.showDerelictLines('ECL2_EV17', 'DECK 3 // ECG AMBUSH', ['ECL2_B32_98E6'], {
        onDone: () => this.startCombatWithMonsters(spawnMonsters([[11, 1]]), { startDistance: 1, forceZeroG: true }),
      });
      return true;
    }
    if (eventId === 18) {
      if (!ds.argonReleased || hasVisited('ev18')) return true;
      markVisited('ev18');
      this.showDerelictLines('ECL2_EV18', 'DECK 3 // ECG AMBUSH', ['ECL2_B32_9931'], {
        onDone: () => this.startCombatWithMonsters(spawnMonsters([[11, 1]]), { startDistance: 1, forceZeroG: true }),
      });
      return true;
    }
    if (eventId === 19) {
      if (ds.argonReleased) return true;
      if (!ds.scotConnected) {
        this.showDerelictLines('ECL2_EV19_EARLY', 'DECK 3 // AIR SAMPLING ROOM', ['ECL2_B32_996B']);
        return true;
      }
      if (!ds.hasArgonTanks) {
        this.showDerelictLines('ECL2_EV19_NEED', 'DECK 3 // AIR SAMPLING ROOM', ['ECL2_B32_996B', 'ECL2_B32_99A7']);
        return true;
      }
      ds.argonReleased = true;
      this.awardLivingPartyXp(500);
      this.showDerelictLines(
        'ECL2_EV19_RELEASE',
        'DECK 3 // ARGON GAS RELEASED!',
        ['ECL2_B32_99ED', 'ECL2_B32_9A43', 'ECL2_B32_9AA3'],
        {
          pictureKey: 'PIC7.DAX#64',
          onDone: () => {
            this.appendLog('OBJECTIVE UPDATED: Head down to Deck 1 Engineering (5, 7) to override the airflow!', 'victory');
            this.showToast('HEAD TO DECK 1 ENGINEERING (5, 7) TO OVERRIDE AIRFLOW!');
            this.refreshHud();
          },
        }
      );
      return true;
    }
    if (eventId === 20) {
      if (hasVisited('ev20')) return true;
      markVisited('ev20');
      this.unlockAndAnnounceLogbook([4]);
      this.showDerelictLines('ECL2_EV20', 'DECK 4 // HIDDEN ALCOVE', [
        'ECL2_B32_9B52',
        'ECL2_B32_9B88',
        'ECL2_B32_9BCC',
        'ECL2_B32_9C4D',
      ]);
      return true;
    }
    if (eventId === 21) {
      if (hasVisited('ev21')) return true;
      markVisited('ev21');
      this.showDerelictLines('ECL2_EV21', 'DECK 4 // CARGO BAY CANISTERS', ['ECL2_B32_9CC1']);
      return true;
    }
    if (eventId === 34) {
      // Deck 1 (5, 7): Engineering Control Panel & Argon Airflow Override!
      if (!ds.argonReleased) {
        if (hasVisited('ev34_early')) return true;
        markVisited('ev34_early');
        this.showDerelictLines('ECL2_EV34_INIT', 'DECK 1 // ENGINEERING CONTROLS', ['ECL2_B32_9D36']);
        return true;
      }
      if (ds.argonOverrideDone) return true;
      ds.argonOverrideDone = true;
      this.showDerelictLines('ECL2_EV34_OVERRIDE', 'DECK 1 // AIRFLOW OVERRIDE', ['ECL2_B32_9DC2', 'ECL2_B32_9EAC'], {
        onDone: () => {
          openExplorationChoiceDialog(
            {
              id: 'ecl2_ev34_stand',
              title: 'ENGINEERING OVERRIDE // ECG HORDE CHARGING',
              subtitle: 'Deck 1 (5, 7)',
              badgeLabel: 'ACTION',
              promptText: 'YOU CAN MAKE A STAND HERE WHILE OVERRIDING THE CONTROLS, OR ABANDON THE DECK TO THE ECGS.',
              options: [
                { id: 'stand', label: 'STAND GROUND', description: 'Hold off the horde while finishing the argon override!', tone: 'primary' },
                { id: 'retreat', label: 'RETREAT', description: 'Break away — forces a full battle against the ECG horde!', tone: 'combat' },
              ],
            },
            (ans) => {
              const finishOverride = () => {
                ds.destructArmed = true;
                ds.destructStepsLeft = 30;
                this.awardLivingPartyXp(1000);
                this.showDerelictLines(
                  'ECL2_EV34_WIN',
                  'ARGON OVERRIDE COMPLETE // SELF-DESTRUCT ARMED!',
                  ['ECL2_B32_9FF6', 'ECL2_B32_A04C', 'ECL2_B32_A0E1', 'ECL2_B32_A221', 'ECL2_B32_A259'],
                  {
                    pictureKey: 'PIC7.DAX#64',
                    onDone: () => {
                      this.appendLog('SELF-DESTRUCT ARMED (30 STEPS)! Race up to Deck 10 Command Room (9, 6)!', 'hazard');
                      this.showToast('SELF-DESTRUCT ARMED (30 STEPS) — GET TO DECK 10 (9, 6)!');
                      this.refreshHud();
                    },
                  }
                );
              };
              if (ans.id === 'stand') {
                finishOverride();
              } else {
                const horde = spawnMonsters([
                  [11, 4],
                  [10, 4],
                ]);
                this.showDerelictLines('ECL2_EV34_FIGHT', 'DECK 1 // ECG HORDE', ['ECL2_B32_A151'], {
                  onDone: () => {
                    this.startCombatWithMonsters(horde, { startDistance: 1, forceZeroG: true });
                    ds.destructArmed = true;
                    ds.destructStepsLeft = 30;
                  },
                });
              }
            }
          );
        },
      });
      return true;
    }

    // 4. Deck 5..10 Events (OG ECL2_B33 running seamlessly on GEO2#32!)
    if (eventId === 23) {
      if (hasVisited('ev23')) return true;
      markVisited('ev23');
      this.showDerelictLines('ECL2_EV23', 'DECK 5 // SHATTERED MESS HALL', ['ECL2_B33_8BF0']);
      return true;
    }
    if (eventId === 24) {
      if (hasVisited('ev24')) return true;
      markVisited('ev24');
      this.showDerelictLines('ECL2_EV24', 'DECK 5 // BIO-MONITORING STATION', ['ECL2_B33_8C4A'], {
        onDone: () => {
          openExplorationChoiceDialog(
            {
              id: 'ecl2_ev24_biomon',
              title: 'BIO-MONITORING STATION',
              subtitle: 'Deck 5 (11, 2)',
              badgeLabel: 'ACTION',
              promptText: 'THIS IS THE BIO-MONITORING STATION. IT TRACKS LIFE SIGNS THROUGHOUT THE SHIP.',
              options: [
                { id: 'operate', label: 'OPERATE SCANNER', description: 'Scan shipboard life signs.', tone: 'primary' },
                { id: 'ignore', label: 'IGNORE', description: 'Leave the console untouched.', tone: 'neutral' },
              ],
            },
            (ans) => {
              if (ans.id === 'operate') {
                this.showDerelictLines('ECL2_EV24_SCAN', 'BIO-SCAN RESULTS', ['ECL2_B33_8CA9', 'ECL2_B33_8D76'], {
                  onDone: () =>
                    this.startCombatWithMonsters(spawnMonsters([[11, 1]]), { startDistance: 1, forceZeroG: true }),
                });
              }
            }
          );
        },
      });
      return true;
    }
    if (eventId === 25) {
      if (ds.foundMedLabData) return true;
      this.showDerelictLines('ECL2_EV25', 'DECK 6 // MEDICAL LAB', ['ECL2_B33_8DEC'], {
        onDone: () => {
          openExplorationChoiceDialog(
            {
              id: 'ecl2_ev25_medlab',
              title: 'MEDICAL LAB DATA COMPUTER',
              subtitle: 'Deck 6 (14, 3)',
              badgeLabel: 'ACTION',
              promptText: 'A SMALL DATA COMPUTER IS ATTACHED TO A TABLE.',
              options: [
                { id: 'take', label: 'TAKE COMPUTER & SUPPLIES', description: 'Scoop up the biorecords computer and Poison Antidotes.', tone: 'primary' },
                { id: 'use', label: 'USE', description: 'Attempt voice activation.', tone: 'neutral' },
                { id: 'ignore', label: 'IGNORE', description: 'Leave it here for now.', tone: 'neutral' },
              ],
            },
            (ans) => {
              if (ans.id === 'take') {
                ds.foundMedLabData = true;
                const receiver = this.party.find((c) => c.status !== 'Dead' && c.inventory.length < 16);
                const antidoteTmpl = this.bundle.items.templates.find((t) => t.itemType === 31);
                if (receiver && antidoteTmpl) {
                  giveItemSafe(receiver, { ...antidoteTmpl, name: 'Poison Antidote', displayName: 'Poison Antidote', quantity: 2, readied: false, nameIds: [...antidoteTmpl.nameIds], special: [...antidoteTmpl.special] });
                }
                this.showDerelictLines('ECL2_EV25_TAKE', 'BIORECORDS ACQUIRED', ['ECL2_B33_8EC9']);
                this.appendLog('Recovered Med Lab Data Computer & Poison Antidotes!', 'victory');
                this.refreshHud();
              } else if (ans.id === 'use') {
                this.showDerelictLines('ECL2_EV25_USE', 'VOICE PRINT REQUIRED', ['ECL2_B33_8E5B']);
              }
            }
          );
        },
      });
      return true;
    }
    if (eventId === 26) {
      // Deck 6 Sickbay — Dr. Conchitez Log (LOG_05) + Automated Surgeon!
      this.unlockAndAnnounceLogbook([5]);
      const openSurgeonMenu = () => {
        openExplorationChoiceDialog(
          {
            id: 'ecl2_ev26_surgeon',
            title: 'SICKBAY AUTOMATED SURGEON',
            subtitle: 'Deck 6 (15, 2)',
            badgeLabel: 'SICKBAY',
            promptText: ds.surgeonAuthorized
              ? 'AUTOMATED SURGEON ONLINE — FULL PARTY HEALING READY.'
              : "MECHANICAL VOICE: 'SIGMA NUMBER. SUBJECT NOT COVERED BY RAM INSURANCE.'",
            options: ds.surgeonAuthorized
              ? [
                  { id: 'heal', label: 'HEAL ENTIRE SQUAD', description: 'Restore all living squad members to 100% HP and cure status ailments.', tone: 'primary' },
                  { id: 'leave', label: 'LEAVE SICKBAY', description: 'Exit Sickbay.', tone: 'neutral' },
                ]
              : [
                  { id: 'sigma', label: 'SPEAK SIGMA CODE (A22151 / A95151)', description: 'Enter a valid RAM Sigma clearance code found in Officer Quarters (LOG_06).', tone: 'primary' },
                  { id: 'reprog', label: 'REPROGRAM SURGEON (PROGRAMMING)', description: 'Override RAM insurance lock with Programming skill.', skillId: SKILL_PROGRAMMING, skillName: 'Programming', difficulty: 2, tone: 'skill' },
                  { id: 'leave', label: 'TURN IT OFF', description: 'Shut down the automated surgeon.', tone: 'neutral' },
                ],
          },
          (ans) => {
            if (ans.id === 'heal') {
              for (const c of this.party) {
                if (c.status !== 'Dead') {
                  c.hpCurrent = c.hpMax;
                  c.status = 'Okay';
                  c.negativeHp = 0;
                }
              }
              this.appendLog('SICKBAY AUTO-SURGEON: Entire squad restored to 100% HP!', 'victory');
              this.showToast('AUTO-SURGEON HEALED THE ENTIRE SQUAD!');
              this.refreshHud();
            } else if (ans.id === 'sigma') {
              ds.surgeonAuthorized = true;
              this.appendLog('SIGMA CLEARANCE ACCEPTED (A22151) — Automated Surgeon unlocked!', 'victory');
              openSurgeonMenu();
            } else if (ans.id === 'reprog') {
              const bestProg = Math.max(...this.party.map((c) => getSkillTotal(this.bundle.rules, c, SKILL_PROGRAMMING)), 15);
              if (evaluateSkillCheck(bestProg, 2).success) {
                ds.surgeonAuthorized = true;
                this.appendLog('Automated Surgeon reprogrammed successfully!', 'victory');
                openSurgeonMenu();
              } else {
                this.appendLog('Surgeon override failed — defense robots respond!', 'hazard');
                this.startCombatWithMonsters(spawnMonsters([[25, 2]]), { startDistance: 1, forceZeroG: true });
              }
            }
          }
        );
      };
      if (!hasVisited('ev26')) {
        markVisited('ev26');
        this.showDerelictLines('ECL2_EV26', 'DECK 6 // DR. CONCHITEZ SICKBAY', ['ECL2_B33_8F80', 'ECL2_B33_8FF1', 'ECL2_B33_907F'], {
          onDone: openSurgeonMenu,
        });
      } else {
        openSurgeonMenu();
      }
      return true;
    }
    if (eventId === 27) {
      if (hasVisited('ev27')) return true;
      markVisited('ev27');
      this.unlockAndAnnounceLogbook([6]);
      this.showDerelictLines('ECL2_EV27', 'DECK 7 // EXECUTIVE QUARTERS', ['ECL2_B33_95E3']);
      return true;
    }
    if (eventId === 28) {
      if (hasVisited('ev28')) return true;
      markVisited('ev28');
      this.unlockAndAnnounceLogbook([7]);
      this.showDerelictLines('ECL2_EV28', 'DECK 7 // RANSACKED QUARTERS', ['ECL2_B33_9656']);
      return true;
    }
    if (eventId === 29) {
      if (hasVisited('ev29')) return true;
      markVisited('ev29');
      this.showDerelictLines('ECL2_EV29', 'DECK 7 // BARRICADED QUARTERS', ['ECL2_B33_96BF']);
      return true;
    }
    if (eventId === 30) {
      if (ds.securityDisabled) {
        this.showDerelictLines('ECL2_EV30_DEAD', 'DECK 8 // MAIN SECURITY CONSOLE', ['ECL2_B33_98EA']);
        return true;
      }
      this.showDerelictLines('ECL2_EV30', 'DECK 8 // MAIN SECURITY CONSOLE', ['ECL2_B33_9738'], {
        onDone: () => {
          openExplorationChoiceDialog(
            {
              id: 'ecl2_ev30_sec',
              title: 'MAIN SECURITY CONSOLE',
              subtitle: 'Deck 8 (6, 13)',
              badgeLabel: 'SKILL CHECK',
              promptText: 'Attempt to shut down the shipboard security robot network?',
              options: [
                { id: 'hack', label: 'DISABLE SECURITY (BYPASS / PROGRAMMING)', description: 'Neutralize shipboard defense robots (+250 XP).', skillId: SKILL_BYPASS_SECURITY, skillName: 'Bypass Security', difficulty: 2, tone: 'skill' },
                { id: 'leave', label: 'LEAVE CONSOLE', description: 'Step away carefully.', tone: 'neutral' },
              ],
            },
            (ans) => {
              if (ans.id === 'hack') {
                const best = Math.max(
                  ...this.party.map((c) => Math.max(getSkillTotal(this.bundle.rules, c, SKILL_BYPASS_SECURITY), getSkillTotal(this.bundle.rules, c, SKILL_PROGRAMMING))),
                  20
                );
                if (evaluateSkillCheck(best, 2).success) {
                  ds.securityDisabled = true;
                  this.awardLivingPartyXp(250);
                  this.showDerelictLines('ECL2_EV30_OK', 'SECURITY DISABLED', ['ECL2_B33_98EA']);
                  this.appendLog('Shipboard security robots powered down (+250 XP)!', 'victory');
                } else {
                  this.showDerelictLines('ECL2_EV30_FAIL', 'SECURITY ALERT!', ['ECL2_B33_97FF', 'ECL2_B33_988A'], {
                    onDone: () => this.startCombatWithMonsters(spawnMonsters([[25, 3]]), { startDistance: 1, forceZeroG: true }),
                  });
                }
              }
            }
          );
        },
      });
      return true;
    }
    if (eventId === 31) {
      if (hasVisited('ev31')) return true;
      markVisited('ev31');
      if (ds.securityDisabled) {
        this.showDerelictLines('ECL2_EV31_OFF', 'DECK 8 // SECURITY CLOSET', ['ECL2_B33_99CE']);
      } else {
        this.showDerelictLines('ECL2_EV31_ON', 'DECK 8 // SECURITY CLOSET', ['ECL2_B33_9991'], {
          onDone: () => this.startCombatWithMonsters(spawnMonsters([[26, 2]]), { startDistance: 1, forceZeroG: true }),
        });
      }
      return true;
    }
    if (eventId === 32) {
      // Deck 9 (1, 8): Meet SCOT.DOS!
      ds.metScot = true;
      const scotIntroBeat: ActiveDialogueBeat = {
        id: 'ECL2_EV32_SCOT_INTRO',
        ecl: 'ECL2_B33',
        addr: '0x9A34',
        pictureKey: 'PIC7.DAX#64',
        pictureKind: 'portrait',
        spokenVideoUrl: '/hd_assets/cutscenes/CS_NPC_SCOT_DOS_INTRO.mp4',
        titleOverride: 'DECK 9 // SCOT.DOS — DIGITAL PERSONALITY',
        autoContinue: true,
        lines: [],
        matchedCutscene: null,
      };
      this.dialogueOverlay.showBeat(
        scotIntroBeat,
        (cs) => this.cutscenePlayer.playCutscene(cs, this.party, this.bundle.rules),
        () => {
          this.showDerelictLines(
            'ECL2_EV32_SCOT',
            'DECK 9 // SCOT.DOS HOLOGRAM',
            ['ECL2_B33_9AE6', 'ECL2_B33_9B0C'],
            { pictureKey: 'PIC7.DAX#64' }
          );
        }
      );
      return true;
    }
    if (eventId === 33) {
      // Deck 9 (0, 8): Fused Computer Console — connect red wires so SCOT scans ship & reveals Argon plan!
      if (!ds.metScot) {
        this.showDerelictLines('ECL2_EV33_EARLY', 'DECK 9 // FUSED COMPUTER CONSOLE', ['ECL2_B33_9BBC']);
        return true;
      }
      if (!ds.scotConnected) {
        ds.scotConnected = true;
        this.awardLivingPartyXp(300);
        this.showDerelictLines(
          'ECL2_EV33_SCOT_LINK',
          'DECK 9 // SCOT.DOS RECONNECTED!',
          [
            'ECL2_B33_9C2C',
            'ECL2_B33_9C5A',
            'ECL2_B33_9CA8',
            'ECL2_B33_9D30',
            'ECL2_B33_9E0D',
          ],
          {
            pictureKey: 'PIC7.DAX#64',
            onDone: () => {
              this.appendLog(
                'SCOT.DOS LINKED (+300 XP): Locate Argon Tanks in Deck 0 Utility Shaft (6, 11) and hook them into Deck 3 Air Sampling (3, 0)!',
                'victory'
              );
              this.showToast('SCOT LINKED! FIND ARGON TANKS ON DECK 0 → PUMP ON DECK 3!');
              this.refreshHud();
            },
          }
        );
      }
      return true;
    }
    if (eventId === 35) {
      // Deck 10 (9, 6): Command Deck Override & Final Stage 3 Airlock Showdown!
      if (ds.destructArmed && !ds.destructAborted) {
        ds.destructAborted = true;
        this.appendLog("DESTRUCT ABORTED! Computer: 'DESTRUCT ABORTED. THANK YOU.'", 'victory');
      }
      this.showDerelictLines(
        'ECL2_EV35_FINALE',
        'DECK 10 // COMMAND ROOM & EMERGENCY AIRLOCK',
        ds.destructAborted
          ? ['ECL2_B33_9EA5', 'ECL2_B33_A03B', 'ECL2_B33_A07A']
          : ['ECL2_B33_A03B', 'ECL2_B33_A07A'],
        {
          onDone: () => {
            openExplorationChoiceDialog(
              {
                id: 'ecl2_ev35_final_choice',
                title: 'EMERGENCY AIRLOCK // LONE STAGE 3',
                subtitle: 'Deck 10 (9, 6)',
                badgeLabel: 'ACTION',
                promptText: 'A LONE STAGE 3 IS SETTING A DEMO CHARGE IN THE EMERGENCY AIRLOCK!',
                options: [
                  { id: 'shoot', label: 'SHOOT IT', description: 'Open fire immediately before it triggers the charge!', tone: 'combat' },
                  { id: 'flee', label: 'FLEE', description: 'Try to dive back out of the airlock!', tone: 'neutral' },
                ],
              },
              (ans) => {
                const completeDerelictMission = () => {
                  this.campaignFlags.act2DerelictCleared = true;
                  if (!this.campaignFlags.clearedObjectives.includes('ECL2_B32')) {
                    this.campaignFlags.clearedObjectives.push('ECL2_B32');
                  }
                  this.awardLivingPartyXp(1000);
                  divvyCredits(this.party, 500);
                  this.showDerelictLines(
                    'ECL2_VICTORY',
                    'DERELICT VESSEL SECURED!',
                    [ans.id === 'shoot' ? 'ECL2_B33_A0D7' : 'ECL2_B33_A25A', 'ECL2_B33_A170', 'ECL2_B33_A1E5'],
                    {
                      pictureKey: 'PIC7.DAX#64',
                      onDone: () => {
                        this.appendLog(
                          'DERELICT VESSEL SECURED (+1000 XP, +500 CR)! Returning to Salvation Station — Solar System unlocked!',
                          'victory'
                        );
                        this.openHub('salvation_hub');
                      },
                    }
                  );
                };
                if (ans.id === 'shoot') {
                  completeDerelictMission();
                } else {
                  for (const c of this.party) {
                    if (c.status === 'Okay' && c.hpCurrent > 1) c.hpCurrent = Math.max(1, c.hpCurrent - 5);
                  }
                  completeDerelictMission();
                }
              }
            );
          },
        }
      );
      return true;
    }

    return true;
  }

  private resolveAuxMonsters(aux: AuxiliaryMissionDef): MonsterRecord[] {
    const out: MonsterRecord[] = [];
    for (const g of aux.guardMonsterIds) {
      const tmpl = this.bundle.monsters.find((m) => m.id === g.id) ?? this.bundle.monsters[0];
      if (!tmpl) continue;
      for (let i = 0; i < g.count; i++) out.push(tmpl);
    }
    return out;
  }

  private runAuxiliaryMission(eclKey: string): void {
    const aux = AUXILIARY_MISSIONS.find((m) => m.eclKey === eclKey);
    if (!aux) return;
    this.cancelEncounterBeat();
    this.appendLog(`Deploying to Auxiliary Sector ${aux.eclKey}: ${aux.title}`, 'info');

    // Companion recruitment (ECL1_B18)
    if (aux.companionRecruitKey) {
      const comp = recruitSectorCompanion(this.bundle, this.party, aux.companionRecruitKey);
      if (comp) {
        this.appendLog(`ADD_NPC: ${comp.name} linked up with your squad for ${aux.eclKey}!`, 'victory');
        this.showToast(`${comp.name} joined your squad for ${aux.title}!`);
        this.refreshHud();
      }
    }

    // Skill-Damage Environmental Hazard (ECL2_B33, ECL5_B83)
    if (aux.hasSkillHazard) {
      const hRes = resolveSkillDamageHazard(this.bundle.rules, this.party, {
        hazardLabel:
          aux.eclKey === 'ECL2_B33'
            ? 'Zero-G Coolant Vent Discharge'
            : 'Venusian Trench Footing Collapse',
        skillId: aux.eclKey === 'ECL2_B33' ? 67 : 64,
        skillName: aux.eclKey === 'ECL2_B33' ? 'Maneuver in Zero-G' : 'Acrobatics',
        difficulty: 2,
        diceCount: 1,
        diceSides: 6,
        bonus: 1,
      });
      this.appendLog(hRes.log, 'hazard');
      this.refreshHud();
    }

    // Space Combat Picket Intercept (ECL6_B95)
    if (aux.hasSpaceCombat) {
      this.hubLocation = 'explore_3d';
      const mount = this.root.querySelector<HTMLElement>('#hub-overlay-mount');
      if (mount) {
        mount.classList.add('hidden');
        mount.innerHTML = '';
      }
      this.pendingAuxAfterSpaceCombat = aux;
      const enemies = this.bundle.ships.enemyShips;
      const enemy = enemies[enemies.length - 1] ?? enemies[0];
      const partyShip = applyShipStateToSpaceCombat(this.shipState, this.bundle.ships.partyShip);
      this.spaceCombat = createSpaceCombat(partyShip, enemy, this.party, this.bundle.rules);
      this.switchMode('space_combat');
      return;
    }

    const launchAuxGroundCombat = (soloChampionUid?: string) => {
      this.pendingAuxAfterCombat = aux;
      const roster = this.resolveAuxMonsters(aux);
      const isZeroG = aux.eclKey === 'ECL2_B33' || aux.eclKey === 'ECL6_B95';
      const isWild = aux.eclKey === 'ECL5_B83';
      const duelRoster = soloChampionUid ? roster.slice(0, 1) : roster;
      this.startCombatWithMonsters(duelRoster, {
        isWilderness: isWild,
        startDistance: soloChampionUid ? 1 : 2,
        soloChampionUid,
        forceZeroG: isZeroG,
      });
    };

    // Gear Confiscation / STASH_ITEMS sequence (ECL2_B33) with authentic INPUT_STRING passcode override option!
    if (aux.hasCaptureSequence && !isPartyGearConfiscated(this.party)) {
      const ecl2Term = SECTOR_PASSCODE_TERMINALS['ECL2_B33'];
      const proceedWithLockdown = () => {
        const stashed = stashPartyGear(this.party);
        this.refreshHud();
        openCaptureStashDialog('confiscate', stashed, `${aux.title} // SECURITY LOCKDOWN`, () => {
          launchAuxGroundCombat();
        });
      };
      if (aux.eclKey === 'ECL2_B33' && ecl2Term && !this.solvedPasscodes.includes(ecl2Term.id)) {
        openPasscodeDialog(ecl2Term, {
          onSuccess: () => {
            this.solvedPasscodes.push(ecl2Term.id);
            divvyCredits(this.party, ecl2Term.rewardCredits);
            if (ecl2Term.unlockLogbookId) {
              this.unlockAndAnnounceLogbook([ecl2Term.unlockLogbookId]);
            }
            this.playNarratorCallout('sys_ok_hack');
            this.appendLog(
              `PASSCODE OVERRIDE (${ecl2Term.title}): Security lockdown bypassed — squad keeps all gear! (+${ecl2Term.rewardCredits} CR)`,
              'victory'
            );
            this.showToast('Passcode accepted — security lockdown bypassed! Keeping full gear!');
            launchAuxGroundCombat();
          },
          onFail: () => {
            this.playNarratorCallout('sys_fail_alarm');
            this.appendLog('Passcode override failed — security lockdown triggered!', 'hazard');
            proceedWithLockdown();
          },
        });
        return;
      }
      proceedWithLockdown();
      return;
    }

    // Solo Champion Duel option (ECL5_B83)
    if (aux.hasSoloDuel) {
      openSoloChampionDialog(
        this.party,
        this.bundle.rules,
        `${aux.title} // CHAMPION DUEL (COMBAT_SOLO)`,
        (champ) => {
          this.appendLog(`COMBAT_SOLO: ${champ.name} steps forward for a 1-on-1 duel!`, 'victory');
          launchAuxGroundCombat(champ.uid);
        },
        () => {
          this.appendLog('Declined 1-on-1 duel — full squad engaging hostile patrol!', 'hazard');
          launchAuxGroundCombat();
        }
      );
      return;
    }

    launchAuxGroundCombat();
  }

  private completeAuxiliaryMission(aux: AuxiliaryMissionDef): void {
    const finishReward = () => {
      const firstTime = !this.campaignFlags.clearedObjectives.includes(aux.eclKey);
      if (firstTime) {
        this.campaignFlags.clearedObjectives.push(aux.eclKey);
        divvyCredits(this.party, aux.rewardCredits);
        this.awardLivingPartyXp(aux.rewardXp);
        if (aux.keyItemReward) {
          givePartyKeyItem(this.party, aux.keyItemReward);
          this.appendLog(`KEY ITEM ACQUIRED: ${aux.keyItemReward.name}`, 'victory');
        }
        this.appendLog(
          `Auxiliary Sector ${aux.eclKey} cleared! (+${aux.rewardXp} XP, +${aux.rewardCredits} CR)`,
          'victory'
        );
        this.showToast(`CLEARED ${aux.title}! +${aux.rewardXp} XP, +${aux.rewardCredits} CR`);
      } else {
        this.appendLog(`Re-cleared Auxiliary Sector ${aux.eclKey}.`, 'info');
      }
      this.openHub(aux.hubParent);
    };

    if (isPartyGearConfiscated(this.party)) {
      const restored = restorePartyGear(this.party);
      this.refreshHud();
      openCaptureStashDialog('recover', restored, `${aux.title} // SECURITY LOCKER OPENED`, finishReward);
      return;
    }

    finishReward();
  }

  private getNearbySectorObjective(): SectorObjective | null {
    if (this.mode !== 'explore_3d' || this.hubLocation !== 'explore_3d') return null;
    if (this.exploration.sector.eclKey === 'ECL3_B52' && this.shipBoardingState?.active) return null;
    const obj = SECTOR_OBJECTIVES[this.exploration.sector.eclKey];
    if (!obj) return null;
    const dist = Math.abs(this.exploration.x - obj.x) + Math.abs(this.exploration.y - obj.y);
    if (dist > 1) return null;
    if (this.activeBoardingContext && this.activeBoardingContext.profile.eclKey === obj.eclKey) {
      const { shipName, profile } = this.activeBoardingContext;
      return {
        ...obj,
        label: profile.bridgeObjectiveLabel,
        actionButtonLabel: `CAPTURE "${shipName.toUpperCase()}" BRIDGE (+${profile.prizeCredits} CR)`,
        completionLog: `${profile.shipClassLabel} "${shipName}" captured! Prize salvage secured and returned to Solar System helm.`,
        guardMonsterIds: profile.garrisonRoster,
        nextDestination: { kind: 'hub', hub: 'solar_map' },
        rewardXp: profile.prizeXp,
        rewardCredits: profile.prizeCredits,
      };
    }
    return obj;
  }

  private triggerSectorObjective(obj: SectorObjective): void {
    this.cancelEncounterBeat();
    const isBoardingCapture = this.activeBoardingContext?.profile.eclKey === obj.eclKey;
    const alreadyCleared = !isBoardingCapture && this.campaignFlags.clearedObjectives.includes(obj.eclKey);

    const afterNpcIntro = () => {
      if (!alreadyCleared && obj.guardMonsterIds && obj.guardMonsterIds.length > 0) {
        this.pendingObjectiveAfterCombat = obj;
        this.appendLog(`Objective guard force detected at ${obj.label}!`, 'hazard');
        this.startCombatWithMonsters(resolveObjectiveMonsters(this.bundle, obj));
        return;
      }
      this.completeSectorObjective(obj);
    };

    if (obj.npcVideoUrl) {
      const beat: ActiveDialogueBeat = {
        id: `OBJ_NPC_${obj.eclKey}`,
        ecl: obj.eclKey,
        addr: '0x0000',
        pictureKey: obj.npcStillKey ?? null,
        pictureKind: 'portrait',
        spokenVideoUrl: obj.npcVideoUrl,
        titleOverride: obj.npcVideoTitle ?? obj.label,
        autoContinue: true,
        lines: [],
        matchedCutscene: null,
      };
      this.dialogueOverlay.showBeat(
        beat,
        (cs) => this.cutscenePlayer.playCutscene(cs, this.party, this.bundle.rules),
        afterNpcIntro
      );
      return;
    }

    afterNpcIntro();
  }

  private completeSectorObjective(obj: SectorObjective): void {
    this.ensureGearRestoredIfConfiscated(obj.eclKey);
    const departed = departSectorCompanions(this.party, obj.eclKey);
    for (const name of departed) {
      this.appendLog(`Allied companion ${name} concluded duty in ${obj.eclKey}.`, 'info');
    }

    // PARTY_HAS_ITEM / TAKE_ITEM bonus check for key items acquired in auxiliary ops
    if (obj.eclKey === 'ECL6_B98') {
      this.coreReactorCountdown = null;
      if (partyHasKeyItem(this.party, 'Perimeter Clearance Cipher')) {
        takePartyKeyItem(this.party, 'Perimeter Clearance Cipher');
        divvyCredits(this.party, 500);
        this.appendLog('KEY ITEM USED: Perimeter Clearance Cipher bypassed reactor fail-safes (+500 CR bonus)!', 'victory');
      }
    } else if (obj.eclKey === 'ECL2_B35') {
      this.psycheCountdown = null;
      this.campaignFlags.psycheAsteroidDestroyed = true;
    } else if (obj.eclKey === 'ECL5_B82' && partyHasKeyItem(this.party, 'Trench Override Key')) {
      takePartyKeyItem(this.party, 'Trench Override Key');
      divvyCredits(this.party, 350);
      this.appendLog('KEY ITEM USED: Trench Override Key unlocked secondary manufacturing vaults (+350 CR)!', 'victory');
    }

    const isBoardingCapture = this.activeBoardingContext?.profile.eclKey === obj.eclKey;
    const firstTime = isBoardingCapture || !this.campaignFlags.clearedObjectives.includes(obj.eclKey);
    if (firstTime) {
      if (!this.campaignFlags.clearedObjectives.includes(obj.eclKey)) {
        this.campaignFlags.clearedObjectives.push(obj.eclKey);
      }
      if (obj.setsFlag) {
        this.campaignFlags[obj.setsFlag] = true;
      }
      if (obj.rewardCredits) {
        divvyCredits(this.party, obj.rewardCredits);
      }
      if (obj.rewardXp) {
        this.awardLivingPartyXp(obj.rewardXp);
      }
      this.appendLog(
        `${obj.completionLog} (+${obj.rewardXp ?? 0} XP, +${obj.rewardCredits ?? 0} CR)`,
        'victory'
      );
      if (isBoardingCapture) {
        this.showToast(`PRIZE CAPTURED! +${obj.rewardXp ?? 0} XP, +${obj.rewardCredits ?? 0} CR!`);
      }
    } else {
      this.appendLog(obj.completionLog, 'info');
    }
    if (isBoardingCapture) {
      this.activeBoardingContext = null;
    }

    this.saveToSlot(0, true);

    const proceedToDestination = () => {
      const dest = obj.nextDestination;
      if (dest.kind === 'sector') {
        this.enterDungeonSector(dest.eclKey);
      } else if (dest.kind === 'hub') {
        this.openHub(dest.hub);
      } else if (dest.kind === 'campaign_victory') {
        const vEntry = this.bundle.cutscenes.cutscenes.find((c) => c.id === 'CS_CAMPAIGN_VICTORY_SQUAD');
        if (vEntry) {
          this.cutscenePlayer.playCutscene(vEntry, this.party, this.bundle.rules, () => {
            this.openHub('salvation_hub');
          });
        } else {
          this.openHub('salvation_hub');
        }
      }
    };

    const runPostCutsceneOrProceed = () => {
      if (obj.postCutsceneId) {
        const csEntry = this.bundle.cutscenes.cutscenes.find((c) => c.id === obj.postCutsceneId);
        if (csEntry) {
          const mp4Url = hdAssetUrl(csEntry.output_file);
          fetch(mp4Url, { method: 'HEAD' })
            .then((res) => {
              const ct = res.headers.get('content-type') || '';
              if (res.ok && (ct.includes('video') || ct.includes('octet-stream'))) {
                this.cutscenePlayer.playCutscene(csEntry, this.party, this.bundle.rules, proceedToDestination);
              } else if (obj.npcStillKey) {
                const stillBeat: ActiveDialogueBeat = {
                  id: `OBJ_FINALE_${obj.eclKey}`,
                  ecl: obj.eclKey,
                  addr: '0x0000',
                  pictureKey: obj.npcStillKey,
                  pictureKind: obj.npcStillKey.startsWith('BIGPIC') ? 'bigpic' : 'scene_still',
                  titleOverride: obj.label,
                  lines: [
                    {
                      id: `SYN_${obj.eclKey}`,
                      ecl: obj.eclKey,
                      addr: '0x0000',
                      op: 'PRINT_CLEAR',
                      text_kind: 'literal',
                      text: obj.completionLog,
                      picture: null,
                      picture_keys: obj.npcStillKey ? [obj.npcStillKey] : [],
                      picture_load_id: null,
                      picture_load_ids: [],
                      entry_vectors: [],
                      sprite_id: null,
                      word_count: obj.completionLog.split(/\s+/).length,
                      speaker: 'NARRATOR',
                      voice: 'narrator',
                      confidence: 'high',
                      evidence: 'campaign_objective',
                    },
                  ],
                  matchedCutscene: null,
                };
                this.dialogueOverlay.showBeat(stillBeat, undefined, proceedToDestination);
              } else {
                proceedToDestination();
              }
            })
            .catch(() => proceedToDestination());
          return;
        }
      }
      proceedToDestination();
    };

    const completionLines = (obj.completionLineIds ?? [])
      .map((id) => this.bundle.dialogueLineById.get(id))
      .filter((l): l is NonNullable<typeof l> => Boolean(l && l.text));

    if (completionLines.length > 0) {
      const beat: ActiveDialogueBeat = {
        id: `OBJ_DONE_${obj.eclKey}`,
        ecl: obj.eclKey,
        addr: '0x0000',
        pictureKey: obj.npcStillKey ?? null,
        pictureKind: obj.npcStillKey?.startsWith('BIGPIC') ? 'bigpic' : 'scene_still',
        titleOverride: obj.label,
        lines: completionLines,
        matchedCutscene: null,
      };
      this.dialogueOverlay.showBeat(
        beat,
        (cs) => this.cutscenePlayer.playCutscene(cs, this.party, this.bundle.rules),
        runPostCutsceneOrProceed
      );
      return;
    }

    runPostCutsceneOrProceed();
  }

  private playNarratorCallout(sysKey: string): void {
    if (this.audio.isVoiceMuted()) return;
    void this.audio.playVoiceClips([
      {
        seg_index: 0,
        speaker: 'NARRATOR',
        role: 'narrator',
        url: `/hd_assets/voice/${sysKey}.mp3`,
        engine_filter: null,
      },
    ]);
  }

  private openDrydockModal(): void {
    openShipDrydockDialog(this.shipState, this.party, {
      onUpdated: () => {
        this.refreshHud();
        if (this.hubLocation !== 'explore_3d') this.renderActiveHub();
      },
      onLog: (msg, tone) => this.appendLog(msg, tone),
      onToast: (msg) => this.showToast(msg),
    });
  }

  private handlePlanetTransit(targetPlanet: string, fuelCost: number, onArrive: () => void): void {
    if (fuelCost > 0 && this.shipState.fuel < fuelCost) {
      if (targetPlanet === 'earth') {
        this.shipState.fuel = 0;
        this.appendLog('Emergency reserve thrusters brought the ship back to Salvation Station.', 'hazard');
        this.showToast('Low fuel — docked on emergency reserves. Refuel at Ship Drydock!');
        onArrive();
        return;
      }
      this.audio.playSfx(9, 0);
      this.showToast(`Need ${fuelCost} fuel (have ${this.shipState.fuel}) — open Ship Drydock to refuel!`);
      return;
    }

    const fromPlanet = this.campaignFlags.currentShipPlanet;
    this.shipState.fuel = Math.max(0, this.shipState.fuel - fuelCost);
    if (fuelCost > 0) {
      advanceGameClock(this.gameClock, 3 * 24 * 60);
      const transitHeal = applyTransitRestHealing(this.party, 3);
      this.appendLog(
        `Orbital transit ${fromPlanet.toUpperCase()} → ${targetPlanet.toUpperCase()} (-${fuelCost} fuel • +3 days${transitHeal.healedTotal > 0 ? ` • +${transitHeal.healedTotal} HP transit rest` : ''}).`,
        'info'
      );
    }

    const intercept = rollTransitIntercept(fromPlanet, targetPlanet);
    if (!intercept.intercepted) {
      onArrive();
      return;
    }

    // Best pilot (skill 51 Pilot Rocket or Rocket Jock career)
    const activeCrew = this.party.filter((c) => c.status === 'Okay' && c.hpCurrent > 0);
    let bestPilot = activeCrew[0] ?? this.party[0];
    let bestPilotSkill = 35;
    for (const c of activeCrew) {
      const s = getSkillTotal(this.bundle.rules, c, 51) + (c.careerId === 1 ? 15 : 0);
      if (s > bestPilotSkill) {
        bestPilotSkill = s;
        bestPilot = c;
      }
    }
    const evadePct = Math.min(95, Math.max(20, bestPilotSkill));

    const startInterceptCombat = () => {
      this.hubLocation = 'explore_3d';
      const mount = this.root.querySelector<HTMLElement>('#hub-overlay-mount');
      if (mount) {
        mount.classList.add('hidden');
        mount.innerHTML = '';
      }
      this.pendingTransitArrive = onArrive;
      const enemies = this.bundle.ships.enemyShips;
      const enemy = enemies[intercept.enemyShipIndex % Math.max(1, enemies.length)] ?? enemies[0];
      const partyShip = applyShipStateToSpaceCombat(this.shipState, this.bundle.ships.partyShip);
      this.spaceCombat = createSpaceCombat(partyShip, enemy, this.party, this.bundle.rules);
      this.switchMode('space_combat');
    };

    openTransitInterceptDialog(intercept.warningTitle, bestPilot.name, evadePct, {
      onEngage: startInterceptCombat,
      onAttemptEvade: () => {
        const roll = evaluateSkillCheck(evadePct, 2);
        if (roll.success) {
          this.playNarratorCallout('sys_ok_evade');
          this.appendLog(`${bestPilot.name} evaded the hostile patrol cleanly!`, 'victory');
          this.showToast(`EVADED! ${bestPilot.name} shook off the intercept!`);
          onArrive();
        } else {
          this.playNarratorCallout('sys_fail_alarm');
          this.appendLog(`${bestPilot.name}'s evasive burn failed — weapons hot!`, 'hazard');
          startInterceptCombat();
        }
      },
    });
  }

  private toggleSearchMode(): void {
    this.searchMode = !this.searchMode;
    this.audio.playSfx(10, 0);
    this.eclVm?.setSearchMode(this.searchMode);
    this.showToast(
      this.searchMode
        ? 'SEARCH MODE [X]: ON (10 min/step — scanning corridors for hidden panels & triggers)'
        : 'SEARCH MODE [X]: OFF'
    );
    if (this.searchMode && this.mode === 'explore_3d' && this.hubLocation === 'explore_3d') {
      if (this.eclVmDriven && this.eclVm && !this.eclVmBusy && !this.eclVm.hasPendingYield()) {
        this.handleLiveEclVmYield(this.eclVm.playerSearch());
      } else {
        this.runSearchCheck(true);
      }
    }
    this.refreshHud();
  }

  private runSearchCheck(manualTrigger = false): void {
    if (this.mode !== 'explore_3d' || this.hubLocation !== 'explore_3d') return;
    advanceGameClock(this.gameClock, 10);
    const res = performSectorSearch(this.bundle, this.exploration, this.party);
    if (res.found) {
      if (res.credits) divvyCredits(this.party, res.credits);
      if (res.xp) {
        this.awardLivingPartyXp(res.xp);
      }
      if (res.item) {
        const receiver = this.party.find((c) => c.status !== 'Dead' && c.inventory.length < 16);
        if (receiver) giveItemSafe(receiver, res.item);
      }
      this.audio.playSfx(10, 0);
      this.playNarratorCallout(res.kind === 'cache' ? 'sys_search_cache' : 'sys_search_door');
      this.appendLog(res.log, 'victory');
      this.showToast(res.log);
      this.refreshHud();
    } else if (manualTrigger) {
      this.appendLog(res.log, 'info');
    }
  }

  private openGearModal(initialCharIdx = 0): void {
    if (this.party.length === 0) return;
    openCharacterSheetDialog(
      this.bundle,
      this.party,
      initialCharIdx,
      {
        locationLabel: this.getCurrentLocationLabel(),
        isZeroG: this.hubLocation === 'explore_3d' && this.exploration?.sector.isZeroG,
        readOnlyInventory: this.mode !== 'explore_3d',
      },
      {
        onUpdated: () => {
          this.refreshHud();
          if (this.hubLocation !== 'explore_3d') this.renderActiveHub();
        },
        onLog: (msg, tone) => this.appendLog(msg, tone),
        onToast: (msg) => this.showToast(msg),
      }
    );
  }

  private openSaveLoadModal(): void {
    this.dialogueOverlay.pauseForModal();
    openSaveLoadDialog(
      (slot) => this.saveToSlot(slot, false),
      (slot) => this.loadFromSlot(slot),
      {
        onExport: (slot) => {
          const ok = exportSaveSlotToFile(slot);
          this.showToast(ok ? `Exported Slot ${slot} to buck-rogers-slot-${slot}.json!` : `Slot ${slot} is empty.`);
        },
        onImport: (slot, onDone) => {
          promptImportSaveFile(
            slot,
            (payload) => {
              this.showToast(`Imported save into Slot ${slot}: ${payload.locationLabel}`);
              this.appendLog(`Imported campaign save JSON into Slot ${slot}.`, 'victory');
              onDone();
            },
            (err) => {
              this.showToast(`Import failed: ${err}`);
            }
          );
        },
        onDelete: (slot) => {
          const slotName = slot === 0 ? 'Auto-Save (Slot 0)' : `Slot ${slot}`;
          this.showToast(`Deleted saved game in ${slotName}.`);
          this.appendLog(`Deleted saved game in ${slotName}.`, 'info');
          if (this.mode === 'title' && !listSaveSlots().some((s) => s.summary)) {
            this.root.querySelector('#btn-continue-save')?.remove();
          }
        },
        onClosed: (didLoad) => {
          if (!didLoad) {
            this.dialogueOverlay.resumeFromModal();
          }
        },
      }
    );
  }

  private saveToSlot(slot: number, silent = false): void {
    if (!this.exploration || this.party.length === 0) return;
    let combatSnapshot: import('./engine/campaignState').SerializedCombatSnapshot | null = null;
    if (this.mode === 'combat_iso' && this.combat && this.combat.outcome === 'ongoing') {
      const { doorCells, ...restCombat } = this.combat;
      combatSnapshot = {
        state: {
          ...structuredClone(restCombat),
          doorCells: doorCells ? Array.from(doorCells) : undefined,
        },
        pendingEclVmCombat: this.pendingEclVmCombat,
        pendingEclVmLoot: this.pendingEclVmLoot ? structuredClone(this.pendingEclVmLoot) : null,
        pendingObjectiveEclKey: this.pendingObjectiveAfterCombat?.eclKey ?? null,
        pendingAuxId: this.pendingAuxAfterCombat?.eclKey ?? null,
        lastCombatMonsters: structuredClone(this.lastCombatMonsters),
      };
    }
    let dialogSnapshot: SerializedDialogSnapshot | null = null;
    if (!combatSnapshot) {
      if (this.activeEclDialogState && this.mode === 'explore_3d' && this.hubLocation === 'explore_3d') {
        const dlgState = this.dialogueOverlay.getActiveState();
        dialogSnapshot = {
          kind: 'ecl_yield',
          pendingYield: structuredClone(this.activeEclDialogState.yield),
          stage: this.activeEclDialogState.stage,
          activePictureKey: this.eclVmActivePictureKey,
          lineIndex: dlgState?.currentLineIdx ?? 0,
        };
      } else if (this.dialogueOverlay.isOpen()) {
        const dlgState = this.dialogueOverlay.getActiveState();
        if (dlgState) {
          dialogSnapshot = {
            kind: 'standalone_beat',
            activePictureKey: this.eclVmActivePictureKey,
            beat: dlgState.beat,
            lineIndex: dlgState.currentLineIdx,
          };
        }
      }
    }
    saveCampaignSlot(slot, {
      version: 1,
      savedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      locationLabel: this.getCurrentLocationLabel(),
      hubLocation: this.hubLocation,
      sectorEclKey: this.exploration.sector.eclKey,
      activeGeoId: this.exploration.activeGeoId ?? this.exploration.sector.geoId,
      x: this.exploration.x,
      y: this.exploration.y,
      facing: this.exploration.facing,
      stepCount: this.exploration.stepCount,
      explored: Array.from(this.exploration.explored),
      triggeredEvents: Array.from(this.exploration.triggeredEvents),
      party: structuredClone(this.party),
      flags: structuredClone(this.campaignFlags),
      shipState: structuredClone(this.shipState),
      overlandStates: structuredClone(this.overlandStates),
      solarNav: structuredClone(this.solarNav),
      gameClock: structuredClone(this.gameClock),
      unlockedLogbookIds: [...this.unlockedLogbookIds],
      unreadLogbookIds: Array.from(this.unreadLogbookIds),
      solvedPasscodes: [...this.solvedPasscodes],
      doorMutations: structuredClone(this.doorMutations),
      unlockedDoorZones: Array.from(this.unlockedDoorZones),
      eclVmSnapshot: this.eclVm?.serialize(),
      coreReactorCountdown: this.coreReactorCountdown,
      psycheCountdown: this.psycheCountdown,
      combatSnapshot,
      dialogSnapshot,
    });
    if (!silent) {
      this.showToast(`Campaign saved to Slot ${slot}!`);
      this.appendLog(`Saved campaign progress to Slot ${slot} (${this.getCurrentLocationLabel()}).`, 'info');
    }
  }

  private async loadFromSlot(slot: number): Promise<void> {
    const saved = loadCampaignSlot(slot);
    if (!saved) {
      this.showToast(`Slot ${slot} is empty.`);
      return;
    }
    this.dismissAllActiveDialogs();
    this.clearCombatAiTimer();
    this.autoQuickCombat = false;
    this.grenadeMode = null;
    this.selectedEnemyUid = null;
    this.party = saved.party;
    this.campaignFlags = saved.flags;
    this.shipState = saved.shipState ?? createInitialShipState();
    this.overlandStates = saved.overlandStates ?? {
      mars: createOverlandTrekState('mars'),
      venus: createOverlandTrekState('venus'),
    };
    this.solarNav = saved.solarNav ? structuredClone(saved.solarNav) : createInitialSolarNavState();
    this.gameClock = saved.gameClock ?? createInitialGameClock();
    this.unlockedLogbookIds = Array.isArray(saved.unlockedLogbookIds) ? [...saved.unlockedLogbookIds] : [1];
    this.unreadLogbookIds = new Set(Array.isArray(saved.unreadLogbookIds) ? saved.unreadLogbookIds : []);
    this.solvedPasscodes = Array.isArray(saved.solvedPasscodes) ? [...saved.solvedPasscodes] : [];
    this.doorMutations = Array.isArray(saved.doorMutations) ? structuredClone(saved.doorMutations) : [];
    this.unlockedDoorZones = new Set(Array.isArray(saved.unlockedDoorZones) ? saved.unlockedDoorZones : []);
    this.coreReactorCountdown = typeof saved.coreReactorCountdown === 'number' ? saved.coreReactorCountdown : null;
    this.psycheCountdown = typeof saved.psycheCountdown === 'number' ? saved.psycheCountdown : null;
    this.pendingDoorSealAfterCombat = null;
    this.hubLocation = saved.hubLocation;
    // Recover any save made while in ECL1_B17 directly into the rich visual Salvation Station Hub
    if (saved.sectorEclKey === 'ECL1_B17' && !saved.combatSnapshot) {
      this.hubLocation = 'salvation_hub';
      this.campaignFlags.act1CompoundCleared = true;
    }
    // One-time backfill for pre-fix saves that finished Act 1 under the divided-by-6 GIVE_XP bug
    if (
      this.campaignFlags.act1CompoundCleared &&
      !this.campaignFlags.act1GiveXpBackfilled &&
      !this.campaignFlags.act2DerelictCleared
    ) {
      const living = this.party.filter((c) => c.status !== 'Dead' && !c.isCompanion && !c.isNpc);
      const needsBackfill =
        living.length > 1 && living.every((c) => c.level === 2 && c.xp < 3900);
      if (needsBackfill) {
        const missing = 2000 - Math.floor(2000 / living.length);
        for (const ch of living) ch.xp += missing;
        this.appendLog(
          `TRAINING AUDIT: Restored +${missing} missing Act 1 mission XP per operative — check NEO Training Hall in HQ!`,
          'victory'
        );
      }
      this.campaignFlags.act1GiveXpBackfilled = true;
    }
    this.ecl1BriefingPlayed = true;
    this.pendingObjectiveAfterCombat = null;
    this.pendingAuxAfterCombat = null;
    this.pendingAuxAfterSpaceCombat = null;
    this.eclVmBusy = false;
    this.pendingEclVmCombat = false;
    this.pendingEclVmSpaceCombat = false;
    this.pendingEclVmLoot = null;
    this.eclVmActivePictureKey = null;
    this.corridorRenderer?.clearCorridorSprite();
    this.combat = null;
    this.spaceCombat = null;

    this.exploration = loadSector(this.bundle, saved.sectorEclKey, this.doorMutations);
    this.exploration.x = saved.x;
    this.exploration.y = saved.y;
    this.exploration.facing = saved.facing;
    this.exploration.stepCount = saved.stepCount;
    this.exploration.triggeredEvents = new Set(
      Array.isArray(saved.triggeredEvents) ? saved.triggeredEvents : []
    );

    const vm = this.initOrSyncEclVm(this.exploration.sector.dataSet, this.exploration.sector.blockId);
    if (vm && saved.eclVmSnapshot) {
      vm.deserialize(saved.eclVmSnapshot);
    }
    if (vm) {
      vm.clearTransientBuffers();
    }

    // Sync active GEO map & wallset ID from deserialized VM (or saved activeGeoId) BEFORE restoring explored map
    const resolvedGeoId =
      vm && vm.activeGeo && vm.geoId >= 0 && vm.geoId !== 127 && vm.geoId !== 255
        ? vm.geoId
        : typeof saved.activeGeoId === 'number' &&
          saved.activeGeoId >= 0 &&
          saved.activeGeoId !== 127 &&
          saved.activeGeoId !== 255
        ? saved.activeGeoId
        : this.exploration.sector.geoId;
    if (vm && vm.activeGeo && vm.geoId === resolvedGeoId) {
      this.exploration.geo = vm.activeGeo;
      this.exploration.activeGeoId = vm.geoId;
      this.exploration.activeWallDefId = vm.wallDefId;
    } else if (resolvedGeoId !== this.exploration.sector.geoId) {
      const dsKey = `dataset_${this.exploration.sector.dataSet}`;
      const rawGeo = this.bundle.maps[dsKey]?.geoBlocks?.[String(resolvedGeoId)];
      if (rawGeo) {
        this.exploration.geo = rawGeo;
        this.exploration.activeGeoId = resolvedGeoId;
      }
    }

    this.exploration.explored = new Set(
      Array.isArray(saved.explored) ? saved.explored : []
    );

    // Sync multi-floor / derelict deck, search mode & active countdown state immediately on load
    this.fullMapViewDeck = null;
    this.derelictState = createInitialDerelictShipState();
    if (isDerelictSector(this.exploration.sector.eclKey)) {
      this.derelictState.deck = getDerelictDeckForCell(this.exploration.x, this.exploration.y);
    }
    this.searchMode = vm ? vm.isSearchMode() : false;
    if (vm) {
      this.syncVmCountdownState(vm);
    }

    // Restore full mid-combat isometric battlefield state when loading a save made during ISO combat
    const cSnap = saved.combatSnapshot;
    const restoringCombat = Boolean(cSnap && cSnap.state && cSnap.state.outcome === 'ongoing');
    if (restoringCombat && cSnap) {
      const { doorCells, ...restState } = cSnap.state;
      const hydratedCombat: CombatState = {
        ...structuredClone(restState),
        doorCells: Array.isArray(doorCells) ? new Set(doorCells) : undefined,
      };
      // Re-link party combatants to live this.party object references so HP/gear/debuffs stay in sync
      for (const unit of hydratedCombat.combatants) {
        if (unit.character.side === 0 && !unit.character.isCompanion && !unit.character.isNpc) {
          const pIdx = this.party.findIndex((p) => p.uid === unit.character.uid);
          if (pIdx >= 0) {
            this.party[pIdx] = unit.character;
          }
        } else if (!unit.character.cpicKey) {
          const baseName = unit.character.name.replace(/\s+#\d+$/, '');
          const mon = this.bundle.monsters.find((m) => m.name === baseName);
          if (mon?.cpicKey) unit.character.cpicKey = mon.cpicKey;
        }
      }
      if (vm) vm.setParty(this.party);
      this.combat = hydratedCombat;
      this.pendingEclVmCombat = Boolean(cSnap.pendingEclVmCombat);
      this.pendingEclVmLoot = cSnap.pendingEclVmLoot ? structuredClone(cSnap.pendingEclVmLoot) : null;
      this.eclVmBusy = this.pendingEclVmCombat;
      if (cSnap.pendingObjectiveEclKey && SECTOR_OBJECTIVES[cSnap.pendingObjectiveEclKey]) {
        this.pendingObjectiveAfterCombat = SECTOR_OBJECTIVES[cSnap.pendingObjectiveEclKey];
      }
      if (cSnap.pendingAuxId) {
        this.pendingAuxAfterCombat = AUXILIARY_MISSIONS.find((m) => m.eclKey === cSnap.pendingAuxId) ?? null;
      }
      if (Array.isArray(cSnap.lastCombatMonsters)) {
        this.lastCombatMonsters = structuredClone(cSnap.lastCombatMonsters);
      }
    }

    const targetMode = restoringCombat ? 'combat_iso' : 'explore_3d';
    if (this.mode === 'title' || this.mode === 'party_create' || !this.pixiApp) {
      await this.enterGameWorkspace(targetMode);
    } else {
      const sel = this.root.querySelector<HTMLSelectElement>('#sel-sector');
      if (sel) sel.value = saved.sectorEclKey;
      this.switchMode(targetMode);
      if (!restoringCombat) {
        this.renderActiveHub();
      }
    }
    if (restoringCombat && this.combat) {
      this.isoRenderer?.resetCameraForEncounter(this.combat);
      this.refreshHud();
      this.driveAiTurnsIfNeeded();
    } else if (saved.dialogSnapshot) {
      const dSnap = saved.dialogSnapshot;
      this.eclVmActivePictureKey = dSnap.activePictureKey ?? null;
      if (dSnap.kind === 'ecl_yield' && dSnap.pendingYield && vm) {
        this.restoreCorridorSpriteFromVm(vm);
        this.handleLiveEclVmYield(structuredClone(dSnap.pendingYield), {
          restoring: true,
          startStage: dSnap.stage ?? 'dialogue',
          startLineIdx: dSnap.lineIndex ?? 0,
        });
      } else if (dSnap.kind === 'standalone_beat' && dSnap.beat) {
        this.dialogueOverlay.showBeat(
          structuredClone(dSnap.beat),
          (cs) => this.cutscenePlayer.playCutscene(cs, this.party, this.bundle.rules),
          undefined,
          undefined,
          dSnap.lineIndex ?? 0
        );
      }
    }
    this.showToast(`Loaded ${slot === 0 ? 'Auto-Save' : `Slot ${slot}`}: ${saved.locationLabel}`);
    this.appendLog(`Loaded campaign from ${slot === 0 ? 'Auto-Save' : `Slot ${slot}`}.`, 'victory');
  }

  private getSectorDefaultMonsters(includeAlliedReinforcements = false): MonsterRecord[] {
    const eclKey = this.exploration.sector.eclKey;
    const secData = this.bundle.sectorEvents?.sectors?.[eclKey];
    let base: MonsterRecord[] = [];
    if (secData) {
      const firstCombatZone = Object.values(secData.events).find(
        (ev) => ev.hasCombat && ev.monsters.length > 0
      );
      if (firstCombatZone) {
        base = resolveZoneMonsters(this.bundle, firstCombatZone);
      }
    }
    if (base.length === 0 && eclKey === 'ECL3_B52' && this.shipBoardingState?.active) {
      base = resolveBoardingRoster(this.bundle, this.shipBoardingState.profile.boardingTubeRoster);
    }
    if (base.length === 0) {
      const obj = SECTOR_OBJECTIVES[eclKey];
      if (obj?.guardMonsterIds && obj.guardMonsterIds.length > 0) {
        base = resolveObjectiveMonsters(this.bundle, obj);
      }
    }
    if (base.length === 0) {
      // Fallback only for Act 1 or unmapped sectors
      const terrine = this.bundle.monsters.find((m) => m.id === 41);
      base = terrine ? [terrine, terrine, terrine] : this.bundle.monsters.filter((m) => m.side !== 0).slice(0, 3);
    }

    // Authentic OG side==0 allied battle reinforcements (e.g. ECL1_B16 0x8873 "NEO FORCES COME TO YOUR AID" -> #39 NEO WARRIOR,
    // ECL4_B65 -> #43 D.R. WARRIOR, ECL5_B80 -> #3 LL. WARRIOR / #40 ACID FROG, ECL5_B81 -> #40 ACID FROG)
    if (includeAlliedReinforcements && !base.some((m) => m.side === 0)) {
      const allySpec: Record<string, { id: number; count: number; banner: string }> = {
        ECL1_B16: {
          id: 39,
          count: 2,
          banner: 'NEO FORCES COME TO YOUR AID! Allied NEO Warriors rush onto your flank.',
        },
        ECL4_B65: {
          id: 43,
          count: 2,
          banner: 'DESERT RUNNER WARRIORS COME TO YOUR AID! Allied scouts join the firefight.',
        },
        ECL5_B80: {
          id: 3,
          count: 2,
          banner: 'LOWLANDER WARRIORS COME TO YOUR AID! Allied fighters flank the enemy.',
        },
        ECL5_B81: {
          id: 40,
          count: 2,
          banner: 'ACID FROGS COME TO YOUR AID! Allied creatures charge from the marsh.',
        },
      };
      const spec = allySpec[eclKey];
      const allyTmpl = spec ? this.bundle.monsters.find((m) => m.id === spec.id) : undefined;
      if (spec && allyTmpl) {
        this.appendLog(spec.banner, 'victory');
        const allies = Array.from({ length: spec.count }, () => allyTmpl);
        return [...base, ...allies];
      }
    }
    return base;
  }

  private buildCombatContext(opts?: {
    approachMask?: number;
    startDistance?: number;
    isWilderness?: boolean;
    soloChampionUid?: string;
    surpriseMask?: number;
    enemyHitMod?: number;
    partyHitMod?: number;
    partyMoveMod?: number;
  }): CombatEncounterContext {
    if (this.hubLocation === 'mars_overland' || this.hubLocation === 'venus_overland' || opts?.isWilderness) {
      return {
        partyFacing: this.exploration?.facing ?? 0,
        skyTheme: this.hubLocation === 'mars_overland' ? 'mars_canyon' : 'venus_jungle',
        isWilderness: true,
        approachMask: opts?.approachMask,
        startDistance: opts?.startDistance,
        soloChampionUid: opts?.soloChampionUid,
        difficulty: this.settings.difficulty,
        surpriseMask: opts?.surpriseMask,
        enemyHitMod: opts?.enemyHitMod,
        partyHitMod: opts?.partyHitMod,
        partyMoveMod: opts?.partyMoveMod,
      };
    }
    return {
      geo: this.exploration.geo,
      partyX: this.exploration.x,
      partyY: this.exploration.y,
      partyFacing: this.exploration.facing,
      skyTheme: this.exploration.sector.skyTheme,
      approachMask: opts?.approachMask,
      startDistance: opts?.startDistance,
      isWilderness: opts?.isWilderness,
      soloChampionUid: opts?.soloChampionUid,
      difficulty: this.settings.difficulty,
      surpriseMask: opts?.surpriseMask,
      enemyHitMod: opts?.enemyHitMod,
      partyHitMod: opts?.partyHitMod,
      partyMoveMod: opts?.partyMoveMod,
    };
  }

  private centerIsoCameraOnActive(snap = true): void {
    if (!this.combat || !this.isoRenderer) return;
    const active = this.combat.combatants[this.combat.turnIndex];
    if (active) {
      this.isoRenderer.centerOnUnit(active.x, active.y, snap);
    }
  }

  private startCombatWithMonsters(
    monsters?: MonsterRecord[],
    contextOpts?: {
      approachMask?: number;
      startDistance?: number;
      isWilderness?: boolean;
      soloChampionUid?: string;
      forceZeroG?: boolean;
      allowEmptyMonsters?: boolean;
      surpriseMask?: number;
      enemyHitMod?: number;
      partyHitMod?: number;
      partyMoveMod?: number;
    }
  ): void {
    this.clearCombatAiTimer();
    this.corridorRenderer?.clearCorridorSprite();
    this.autoQuickCombat = false;
    this.grenadeMode = null;
    this.selectedEnemyUid = null;
    const roster =
      monsters && monsters.length > 0
        ? monsters
        : contextOpts?.allowEmptyMonsters
        ? []
        : this.getSectorDefaultMonsters();
    this.lastCombatMonsters = roster;
    this.preCombatPartySnapshot = new Map(
      this.party.map((ch) => [
        ch.uid,
        { status: ch.status, hpCurrent: ch.hpCurrent, negativeHp: ch.negativeHp },
      ])
    );
    const isZeroG = contextOpts?.forceZeroG ?? this.exploration.sector.isZeroG;
    this.combat = createCombatEncounter(
      this.bundle.rules,
      this.bundle.items,
      this.party,
      roster,
      isZeroG,
      this.buildCombatContext(contextOpts)
    );
    this.isoRenderer?.resetCameraForEncounter(this.combat);
    this.switchMode('combat_iso');
    // Surface OG pre-combat Leadership skill summary prominently so player sees led allies immediately
    if (this.combat.leadershipResults.length > 0) {
      const summary = this.combat.leadershipResults
        .map((r) => `${r.leaderName} leads ${r.allyName}`)
        .join(' • ');
      this.appendLog(`USING LEADERSHIP SKILL: ${summary}.`, 'victory');
      this.showToast(`LEADERSHIP: ${summary}!`);
    } else if (this.combat.unledAllies.length > 0) {
      this.appendLog(
        `Allied forces fighting autonomously (${this.combat.unledAllies.join(', ')}). Train Leadership to issue direct tactical orders!`,
        'info'
      );
      this.showToast(`ALLIED FORCES: ${this.combat.unledAllies.join(', ')} fighting on your side (AI)!`);
    }
  }

  private clearCombatAiTimer(): void {
    if (this.combatAiTimer !== null) {
      window.clearTimeout(this.combatAiTimer);
      this.combatAiTimer = null;
    }
  }

  private switchMode(next: 'explore_3d' | 'combat_iso' | 'space_combat'): void {
    this.clearCombatAiTimer();
    this.mode = next;
    const mount = this.root.querySelector<HTMLElement>('#hub-overlay-mount');
    if (next === 'explore_3d') {
      this.removeCombatOutcomeOverlay();
      this.audio.setVacuumMode(this.hubLocation === 'explore_3d' && this.exploration.sector.isZeroG);
      const exploreTrack =
        this.hubLocation === 'salvation_hub'
          ? 'OST_SALVATION'
          : this.hubLocation === 'solar_map'
          ? 'OST_SOLAR_CRUISE'
          : this.hubLocation === 'mars_overland' || this.hubLocation === 'venus_overland'
          ? 'OST_PLANET_OVERLAND'
          : 'OST_EXPLORE';
      this.audio.playTrack(exploreTrack);
      if (this.hubLocation !== 'explore_3d') {
        this.renderActiveHub();
      } else if (mount) {
        mount.classList.add('hidden');
        mount.innerHTML = '';
      }
    } else if (next === 'combat_iso') {
      if (mount) {
        mount.classList.add('hidden');
        mount.innerHTML = '';
      }
      if (!this.combat || this.combat.outcome !== 'ongoing') {
        const sectorEnemies = this.getSectorDefaultMonsters();
        this.lastCombatMonsters = sectorEnemies;
        this.combat = createCombatEncounter(
          this.bundle.rules,
          this.bundle.items,
          this.party,
          sectorEnemies,
          this.exploration.sector.isZeroG,
          this.buildCombatContext()
        );
        this.isoRenderer?.resetCameraForEncounter(this.combat);
      }
      this.audio.setVacuumMode(this.combat.isZeroG);
      this.audio.playTrack('OST_COMBAT_GROUND');
    } else if (next === 'space_combat') {
      if (mount) {
        mount.classList.add('hidden');
        mount.innerHTML = '';
      }
      this.removeCombatOutcomeOverlay();
      if (!this.spaceCombat || this.spaceCombat.outcome !== 'ongoing') {
        const enemy = this.bundle.ships.enemyShips[0];
        const partyShip = applyShipStateToSpaceCombat(this.shipState, this.bundle.ships.partyShip);
        this.spaceCombat = createSpaceCombat(partyShip, enemy, this.party, this.bundle.rules);
        if (this.spaceCombat.enemyWonInitiative) {
          const initSfx = runEnemySpaceTurn(this.bundle.rules, this.spaceCombat);
          if (initSfx) {
            this.audio.playSfx(initSfx, 0.2);
            this.spaceRenderer?.triggerLaserFlash(0xf43f5e);
          }
        }
      }
      this.audio.setVacuumMode(false);
      this.audio.playTrack('OST_COMBAT_SPACE');
    }

    // Highlight active nav tab (preserving dev-only-control visibility!)
    const devCls = this.dialogueOverlay.isDevDebug() ? '' : 'hidden';
    this.root.querySelectorAll<HTMLButtonElement>('[data-nav-mode]').forEach((btn) => {
      const active = btn.dataset.navMode === next;
      btn.className = active
        ? `dev-only-control ${devCls} nav-tab px-2.5 py-1 rounded border bg-amber-400 text-slate-950 border-amber-300 font-bold cursor-pointer`
        : `dev-only-control ${devCls} nav-tab px-2.5 py-1 rounded border bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200 cursor-pointer`;
    });

    this.refreshHud();

    // CRITICAL FIX: If an enemy won Round 1 initiative (or Quick Auto is active), start AI turn immediately!
    if (next === 'combat_iso' && this.combat && this.combat.outcome === 'ongoing') {
      this.driveAiTurnsIfNeeded();
    }
  }

  private syncVmCountdownState(vm: EclVm): void {
    const k = vm.eclKey;
    if (k === 'ECL2_B32' || k === 'ECL2_B33') {
      const armed = (vm.getVar0(0x4c52) & 8) !== 0;
      const steps = vm.getVar0(0x4c54);
      this.derelictState.destructArmed = armed;
      if (armed && steps > 0) {
        this.derelictState.destructStepsLeft = steps;
        this.vmActiveCountdown = { label: '⏱ SELF-DESTRUCT', steps, urgent: steps <= 10 };
        return;
      }
    } else if (k === 'ECL2_B35') {
      const armed = (vm.getVar0(0x4c59) & 8) !== 0;
      const steps = vm.getVar0(0x4c5a);
      this.psycheCountdown = armed && steps > 0 ? steps : null;
      if (armed && steps > 0) {
        this.vmActiveCountdown = { label: '💥 ASTEROID BLAST', steps, urgent: steps <= 10 };
        return;
      }
    } else if (k === 'ECL3_B50') {
      const steps = vm.getVar0(0x4c14);
      if (steps > 0) {
        this.vmActiveCountdown = { label: '⏱ TIMER ALERT', steps, urgent: steps <= 2 };
        return;
      }
    } else if (k === 'ECL6_B97' || k === 'ECL6_B98') {
      const primaryArmed = vm.getVar0(0x4cce) !== 1 && vm.getVar0(0x4cd2) !== 0;
      const primarySteps = vm.getVar0(0x4ccc);
      if (k === 'ECL6_B98' && vm.getVar0(0x4ccd) !== 0 && vm.getVar0(0x4ccf) > 0) {
        const secSteps = vm.getVar0(0x4ccf);
        this.coreReactorCountdown = secSteps;
        this.vmActiveCountdown = { label: '☢ CORE BREACH', steps: secSteps, urgent: secSteps <= 10 };
        return;
      }
      if (primaryArmed && primarySteps > 0) {
        this.coreReactorCountdown = primarySteps;
        this.vmActiveCountdown = { label: '☢ CORE COUNTDOWN', steps: primarySteps, urgent: primarySteps <= 10 };
        return;
      }
      this.coreReactorCountdown = null;
    }
    this.vmActiveCountdown = null;
  }

  private getActiveFloorPartition() {
    if (!this.exploration) return null;
    const geoId = this.exploration.activeGeoId ?? this.exploration.sector.geoId;
    return getSectorFloorPartition(this.exploration.sector.eclKey, this.exploration.geo, geoId);
  }

  private getCurrentFloorRegionId(): number {
    if (!this.exploration) return 0;
    const eclKey = this.exploration.sector.eclKey;
    const geoId = this.exploration.activeGeoId ?? this.exploration.sector.geoId;
    return getActiveRegionId(
      eclKey,
      this.exploration.geo,
      this.exploration.x,
      this.exploration.y,
      geoId,
      isDerelictSector(eclKey) ? this.derelictState.deck : undefined
    );
  }

  private getActiveFloorBannerLabel(): string | undefined {
    const eclKey = this.exploration?.sector?.eclKey;
    if (!eclKey) return undefined;
    const part = this.getActiveFloorPartition();
    if (!part) return undefined;
    const activeReg = this.getCurrentFloorRegionId();
    const meta = part.getRegionMeta(activeReg);
    if (eclKey === 'ECL3_B50' && this.eclVm) {
      const lv = this.eclVm.getVar0(0x4c12);
      if (lv >= 1 && lv <= 15) {
        const gid = this.exploration.activeGeoId ?? this.eclVm.geoId ?? 50;
        return `LEVEL ${lv} // ${meta.shortLabel} (GEO ${gid})`;
      }
    }
    return meta.label;
  }

  private renderFullscreenMapModal(): void {
    if (!this.fullMapDialog || !this.fullMapCanvas) return;
    const objCleared = this.campaignFlags.clearedObjectives.includes(this.exploration.sector.eclKey);
    const devOn = this.dialogueOverlay.isDevDebug();
    const geoId = this.exploration.activeGeoId ?? this.exploration.sector.geoId;
    const part = this.getActiveFloorPartition();
    const activeReg = this.getCurrentFloorRegionId();
    const viewReg = part ? (this.fullMapViewDeck ?? activeReg) : 0;

    renderTacticalMinimap(
      this.fullMapCanvas,
      this.exploration,
      true,
      objCleared,
      devOn,
      part
        ? {
            activeRegion: activeReg,
            viewRegion: viewReg,
            geoId,
            activeBannerLabel: this.getActiveFloorBannerLabel(),
          }
        : undefined
    );

    const deckBar = this.fullMapDialog.querySelector<HTMLElement>('#full-map-deck-bar');
    if (deckBar) {
      if (!part) {
        deckBar.classList.add('hidden');
        deckBar.innerHTML = '';
      } else {
        deckBar.classList.remove('hidden');
        deckBar.innerHTML =
          `<span class="text-slate-400 mr-1">${part.groupTitle}</span>` +
          part.regions
            .map((reg) => {
              const isCurrent = reg.id === activeReg;
              const isSelected = reg.id === viewReg;
              const cls = isSelected
                ? 'bg-amber-400 text-slate-950 border-amber-300 font-bold'
                : isCurrent
                ? 'bg-amber-500/20 text-amber-200 border-amber-400/70 font-bold'
                : 'bg-slate-800 hover:bg-slate-700 text-sky-200 border-sky-500/40';
              return `<button type="button" data-deck-tab="${reg.id}" title="${reg.label}" class="px-2 py-0.5 rounded border cursor-pointer transition ${cls}">${reg.shortLabel}${
                isCurrent ? '★' : ''
              }</button>`;
            })
            .join('');
        deckBar.querySelectorAll<HTMLButtonElement>('[data-deck-tab]').forEach((btn) => {
          btn.addEventListener('click', () => {
            this.fullMapViewDeck = Number(btn.dataset.deckTab ?? activeReg);
            this.renderFullscreenMapModal();
          });
        });
      }
    }

    const lbl = this.fullMapDialog.querySelector('#full-map-sector');
    if (lbl) {
      lbl.textContent = part
        ? `${this.exploration.sector.label} • ${part.getRegionMeta(viewReg).label}`
        : this.exploration.sector.label;
    }
  }

  private toggleFullscreenMap(): void {
    if (!this.fullMapDialog || !this.fullMapCanvas) return;
    if (this.fullMapDialog.open) {
      this.fullMapDialog.close();
      return;
    }
    this.fullMapViewDeck = this.getCurrentFloorRegionId();
    this.renderFullscreenMapModal();
    this.fullMapDialog.showModal();
  }

  private cancelEncounterBeat(): void {
    for (const id of this.encounterTimers) window.clearTimeout(id);
    this.encounterTimers = [];
    this.encounterRevealLocked = false;
    this.corridorRenderer?.clearCorridorSprite();
  }

  private playDungeonEncounterBeat(
    enc: DungeonEncounterRecord,
    startDistance: number,
    advanceSteps: number,
    autoEnterCombat = false
  ): void {
    this.cancelEncounterBeat();
    if (!enc.canonical_sprite || !enc.sprite_key) return;

    const initialDist = Math.max(0, Math.min(2, startDistance));
    const stepsToAdvance = Math.min(initialDist, Math.max(0, advanceSteps));
    const isApproaching = stepsToAdvance > 0;
    const SPRITE_REVEAL_HOLD_MS = 950;

    this.corridorRenderer?.setCorridorSprite(
      enc.canonical_sprite,
      enc.sprite_key,
      initialDist,
      isApproaching
    );
    this.audio.playSfx(isApproaching ? 12 : 10, 0);

    const showCloseupOrFinish = (finalDist: number) => {
      this.encounterRevealLocked = false;
      if (finalDist === 0 && enc.closeup_pic_key) {
        const beat = buildEncounterCloseupBeat(
          this.bundle,
          enc.ecl,
          enc.addr,
          enc.sprite_key!,
          enc.closeup_pic_key
        );
        this.dialogueOverlay.showBeat(
          beat,
          (cs) => this.cutscenePlayer.playCutscene(cs, this.party, this.bundle.rules),
          () => {
            this.cancelEncounterBeat();
            if (autoEnterCombat) this.switchMode('combat_iso');
          }
        );
      } else if (finalDist === 0 && autoEnterCombat) {
        const t = window.setTimeout(() => {
          this.cancelEncounterBeat();
          this.switchMode('combat_iso');
        }, 650);
        this.encounterTimers.push(t);
      }
    };

    if (!isApproaching) {
      // OG rule: approach is NOT default; hold clearly in the 3D corridor so the player sees the art first
      if (initialDist === 0 && (enc.closeup_pic_key || autoEnterCombat)) {
        this.encounterRevealLocked = true;
        const t = window.setTimeout(() => showCloseupOrFinish(0), SPRITE_REVEAL_HOLD_MS);
        this.encounterTimers.push(t);
      }
      return;
    }

    // Script-driven SPRITE_ADVANCE steps with DELAY intervals (2 -> 1 -> 0)
    this.encounterRevealLocked = true;
    const stepDelayMs = 620;
    for (let s = 1; s <= stepsToAdvance; s++) {
      const nextDist = Math.max(0, initialDist - s);
      const t = window.setTimeout(() => {
        this.corridorRenderer?.setCorridorSprite(
          enc.canonical_sprite!,
          enc.sprite_key!,
          nextDist,
          nextDist > 0
        );
        this.audio.playSfx(10, 0);
        this.appendLog(`SPRITE_ADVANCE: ${enc.sprite_key} closes to distance ${nextDist}.`, 'hazard');
        if (s === stepsToAdvance) {
          const tEnd = window.setTimeout(() => showCloseupOrFinish(nextDist), SPRITE_REVEAL_HOLD_MS);
          this.encounterTimers.push(tEnd);
        }
      }, s * stepDelayMs);
      this.encounterTimers.push(t);
    }
  }

  private handleExploreMove(forward: boolean): void {
    if (this.encounterRevealLocked) return;
    this.cancelEncounterBeat();

    // Primary Live Gold Box ECL Bytecode VM Driver!
    if (this.eclVmDriven && this.eclVm) {
      if (this.eclVmBusy || this.eclVm.hasPendingYield()) return;
      const vm = this.eclVm;
      const prevX = vm.x;
      const prevY = vm.y;
      const prevEcl = vm.eclKey;
      // Moving into a new corridor tile always clears any previous room picture (e.g. Hydroponics Lab)
      this.eclVmActivePictureKey = null;
      const y = vm.playerStep(forward);
      const moved = vm.x !== prevX || vm.y !== prevY || vm.eclKey !== prevEcl;
      if (moved) {
        this.exploration.stepCount += 1;
        this.corridorRenderer?.triggerLerp(forward ? 'forward' : 'backward');
        this.audio.playSfx(10, forward ? -0.15 : 0.15);
      } else if (y.kind === 'idle' && y.textBuffer.length === 0) {
        this.corridorRenderer?.triggerLerp('bump');
        this.audio.playSfx(9, 0);
        this.appendLog('Blocked by solid bulkhead.', 'miss');
      }
      this.handleLiveEclVmYield(y);
      return;
    }

    const res = stepParty(this.bundle, this.exploration, forward, this.unlockedDoorZones);
    if (!res.moved) {
      this.corridorRenderer?.triggerLerp('bump');
      this.audio.playSfx(9, 0);
      this.appendLog(res.message, 'miss');
      if (res.blockedDoorStatus === 'sealed_door') {
        this.showToast('BLAST-SEALED ONE-WAY DOOR — cannot re-enter from this side!');
        return;
      }
      if (forward) {
        const locked = findLockedDoorAhead(
          this.exploration.geo,
          this.exploration.x,
          this.exploration.y,
          this.exploration.facing
        );
        if (locked && locked.barrierCode === 2) {
          const eclKey = this.exploration.sector.eclKey;
          const recordUnlock = () => {
            this.doorMutations.push({
              eclKey,
              x: locked.x,
              y: locked.y,
              dir: locked.dir,
              barrier: 1,
              bothSides: true,
            });
          };
          openLockedDoorDialog(
            this.party,
            this.bundle.rules,
            `${this.exploration.sector.label} // LOCKED BULKHEAD`,
            {
              onPick: () => {
                const outcome = attemptLockedDoorAction(
                  this.bundle.rules,
                  this.party,
                  this.exploration.geo,
                  this.exploration.x,
                  this.exploration.y,
                  this.exploration.facing,
                  'pick'
                );
                this.appendLog(outcome.log, outcome.success ? 'victory' : 'hazard');
                this.showToast(outcome.log);
                if (outcome.success) {
                  recordUnlock();
                  this.playNarratorCallout('sys_ok_bypass');
                } else if (outcome.alarmTriggered) {
                  this.playNarratorCallout('sys_fail_alarm');
                }
                this.refreshHud();
              },
              onBash: () => {
                const outcome = attemptLockedDoorAction(
                  this.bundle.rules,
                  this.party,
                  this.exploration.geo,
                  this.exploration.x,
                  this.exploration.y,
                  this.exploration.facing,
                  'bash'
                );
                this.appendLog(outcome.log, outcome.success ? 'victory' : 'hazard');
                this.showToast(outcome.log);
                if (outcome.success) {
                  recordUnlock();
                } else if (outcome.alarmTriggered) {
                  this.playNarratorCallout('sys_fail_alarm');
                }
                this.refreshHud();
              },
            }
          );
        }
      }
      return;
    }
    advanceGameClock(this.gameClock, 1);
    this.corridorRenderer?.triggerLerp(forward ? 'forward' : 'backward');
    this.audio.playSfx(10, forward ? -0.15 : 0.15);
    this.appendLog(res.message, res.triggeredZoneEvent?.record.hasCombat ? 'hazard' : 'info');

    const prevX = res.prevX ?? this.exploration.x;
    const prevY = res.prevY ?? this.exploration.y;
    const enteredFacing = res.enteredFacing ?? this.exploration.facing;
    const doorRule = res.doorRule ?? null;

    // Authentic OG ECL2_B32 30-step self-destruct countdown tick!
    if (
      this.exploration.sector.eclKey === 'ECL2_B32' &&
      this.derelictState.destructArmed &&
      !this.derelictState.destructAborted
    ) {
      this.derelictState.destructStepsLeft = Math.max(0, this.derelictState.destructStepsLeft - 1);
      const left = this.derelictState.destructStepsLeft;
      if (left > 0 && (left <= 10 || left % 5 === 0)) {
        this.appendLog(`SELF-DESTRUCT COUNTDOWN: '${left}...' — GET TO DECK 10 (9, 6)!`, 'hazard');
        this.showToast(`SELF-DESTRUCT: ${left} STEPS LEFT — RACE TO DECK 10!`);
      } else if (left === 0) {
        this.appendLog("THE SHIP ERUPTS IN A HUGE EXPLOSION! Emergency pod ejects — resetting countdown to 15 steps on Deck 9!", 'hazard');
        this.derelictState.destructStepsLeft = 15;
        this.showToast('TIME EXPIRED — EMERGENCY OVERRIDE GIVES 15 FINAL STEPS!');
      }
    }

    // Authentic OG ECL6_B98 42-step core reactor countdown tick (v0x4ccc @ 0x8223)!
    if (this.exploration.sector.eclKey === 'ECL6_B98' && this.coreReactorCountdown !== null) {
      this.coreReactorCountdown = Math.max(0, this.coreReactorCountdown - 1);
      const left = this.coreReactorCountdown;
      if (left > 0 && left <= 10) {
        this.audio.playSfx(10, 0);
        this.appendLog(`CORE REACTOR COUNTDOWN: '${left}...' — REACH CORE CONSOLE (0, 9)!`, 'hazard');
        this.showToast(`CORE COUNTDOWN: ${left} STEPS REMAINING!`);
      } else if (left > 0 && left % 10 === 0) {
        this.appendLog(`CORE REACTOR COUNTDOWN: '${left}...' — REACH CORE CONSOLE (0, 9)!`, 'hazard');
        this.showToast(`CORE COUNTDOWN: ${left} STEPS REMAINING!`);
      } else if (left === 0) {
        this.audio.playSfx(10, 0);
        this.coreReactorCountdown = 20;
        this.appendLog('CORE SURGE! Emergency containment bought 20 final steps — overload the Core Console now!', 'hazard');
        this.showToast('CORE SURGE — 20 FINAL STEPS!');
      }
    }

    // Authentic OG ECL2_B35 Psyche Bio-Asteroid explosive charge countdown & Zone 1 / Zone 10 handlers!
    if (this.exploration.sector.eclKey === 'ECL2_B35') {
      if (this.psycheCountdown !== null) {
        this.psycheCountdown = Math.max(0, this.psycheCountdown - 1);
        const left = this.psycheCountdown;
        if (left > 0 && (left <= 10 || left % 10 === 0)) {
          if (left <= 10) this.audio.playSfx(10, 0);
          this.appendLog(`PSYCHE EXPLOSIVES COUNTDOWN: '${left}.' — RETREAT TO AIRLOCK (0, 6)!`, 'hazard');
          this.showToast(`ASTEROID DETONATION IN ${left} STEPS!`);
        } else if (left === 0) {
          this.audio.playSfx(10, 0);
          this.psycheCountdown = null;
          for (const ch of this.party) {
            if (ch.status !== 'Dead') {
              const dmg = Math.max(2, Math.floor(Math.random() * 6) + 2);
              ch.hpCurrent = Math.max(1, ch.hpCurrent - dmg);
            }
          }
          this.appendLog(
            'THE ASTEROID ERUPTS IN A HUGE EXPLOSION! Emergency thrusters blast your squad clear to orbit (blast shockwave suffered)!',
            'hazard'
          );
          this.showToast('THE ASTEROID ERUPTS — EMERGENCY EJECTION TO ORBIT!');
          this.campaignFlags.psycheAsteroidDestroyed = true;
          this.refreshHud();
          this.openHub('solar_map');
          return;
        }
      }
      if (this.exploration.x === 9 && this.exploration.y === 4 && this.psycheCountdown === null && !this.campaignFlags.psycheAsteroidDestroyed) {
        this.refreshHud();
        this.promptPsycheExplosivesTimer();
        return;
      }
      if (this.exploration.x === 0 && this.exploration.y === 6) {
        this.refreshHud();
        this.promptPsycheAirlockRetreat();
        return;
      }
    }

    // Keep background ECL VM position synchronized with exploration state
    if (this.eclVm) {
      this.eclVm.setPosition(this.exploration.x, this.exploration.y, this.exploration.facing);
    }

    // Complete 11-deck OG Derelict Ship runtime (handles ALL 37 events of ECL2_B32 + ECL2_B33 on GEO2#32!)
    if (this.exploration.sector.eclKey === 'ECL2_B32') {
      this.derelictState.deck = inferDerelictDeckFromCoords(
        this.exploration.x,
        this.exploration.y,
        this.derelictState.deck
      );
      if (res.eventId > 0 && isDerelictManagedEvent(res.eventId)) {
        this.refreshHud();
        this.handleDerelictShipEvent(res.eventId);
        return;
      }
      if (doorRule) {
        this.applyEclDoorRule(doorRule, prevX, prevY, enteredFacing, res.eventId);
        this.refreshHud();
        return;
      }
    }

    // Complete OG ECL3_B52 Ship Boarding runtime for all 5 hostile ship classes!
    if (this.exploration.sector.eclKey === 'ECL3_B52' && this.shipBoardingState?.active) {
      if (res.eventId > 0) {
        this.refreshHud();
        this.handleShipBoardingEvent(res.eventId);
        return;
      }
    }

    // Authentic OG multi-floor elevators / vertical lifts (ECL3_B50, ECL5_B82, ECL6_B97, ECL6_B98)
    if (res.eventId > 0 && isMultiFloorLiftZone(this.exploration.sector.eclKey, res.eventId)) {
      this.refreshHud();
      if (this.openMultiFloorLiftMenu(this.exploration.sector.eclKey, res.eventId)) {
        return;
      }
    }

    // Prioritize the sector's primary objective beacon if the squad just stepped onto it
    const sectorObj = SECTOR_OBJECTIVES[this.exploration.sector.eclKey];
    if (
      sectorObj &&
      this.exploration.sector.eclKey !== 'ECL2_B32' &&
      !(this.exploration.sector.eclKey === 'ECL3_B52' && this.shipBoardingState?.active) &&
      this.exploration.x === sectorObj.x &&
      this.exploration.y === sectorObj.y
    ) {
      this.refreshHud();
      this.triggerSectorObjective(sectorObj);
      return;
    }

    if (res.triggeredZoneEvent) {
      const z = res.triggeredZoneEvent;
      const resolvedLines = z.record.lineIds
        .map((id) => this.bundle.dialogueLineById.get(id))
        .filter((l): l is NonNullable<typeof l> => Boolean(l && l.text))
        .map((l) => {
          const textStr = l.text ?? '';
          const completed = resolveDynamicPrintText(this.exploration.sector.eclKey, textStr, {
            x: this.exploration.x,
            y: this.exploration.y,
          });
          return completed === textStr ? l : { ...l, text: completed };
        });
      const lines =
        resolvedLines.length > 0
          ? resolvedLines
          : z.record.inlineText
          ? [
              {
                id: `${this.exploration.sector.eclKey}_SIGN_${z.eventId}`,
                ecl: this.exploration.sector.eclKey,
                addr: z.record.handlerAddr,
                op: 'PRINT_CLEAR' as const,
                text_kind: 'literal' as const,
                text: z.record.inlineText,
                picture: null,
                picture_keys: [] as string[],
                picture_load_id: null,
                picture_load_ids: [] as string[],
                entry_vectors: [] as string[],
                sprite_id: null,
                word_count: z.record.inlineText.split(/\s+/).length,
                speaker: 'NARRATOR',
                voice: 'narrator' as const,
                confidence: 'high' as const,
                evidence: 'shared_sign_subroutine',
              },
            ]
          : [];

      const executeDefaultZoneOutcome = () => {
        this.cancelEncounterBeat();
        if (z.record.hasTreasure) {
          divvyCredits(this.party, 250);
          this.appendLog(`Salvaged 250 credits from Zone ${z.eventId}!`, 'victory');
        }
        if (doorRule && doorRule.kind !== 'seal_door_one_way') {
          this.applyEclDoorRule(doorRule, prevX, prevY, enteredFacing, z.eventId);
          if (!z.record.hasCombat) return;
        }
        if (z.record.hasCombat) {
          if (doorRule && doorRule.kind === 'seal_door_one_way') {
            this.pendingDoorSealAfterCombat = {
              eclKey: this.exploration.sector.eclKey,
              x: this.exploration.x,
              y: this.exploration.y,
              facing: enteredFacing,
              logMessage: doorRule.logMessage,
            };
          }
          const dist = z.spriteEncounter ? Math.max(1, Math.min(2, z.spriteEncounter.startDistance || 1)) : 1;
          this.startCombatWithMonsters(z.monsters, { startDistance: dist });
        } else if (doorRule && doorRule.kind === 'seal_door_one_way') {
          this.applyEclDoorRule(doorRule, prevX, prevY, enteredFacing, z.eventId);
        } else if (z.record.eclTransition !== null) {
          const targetKey = `ECL${this.exploration.sector.dataSet}_B${z.record.eclTransition}`;
          const nextSec = SECTOR_LIST.find((s) => s.eclKey === targetKey);
          if (nextSec) {
            this.exploration = loadSector(this.bundle, nextSec.eclKey, this.doorMutations);
            this.fullMapViewDeck = null;
            const sel = this.root.querySelector<HTMLSelectElement>('#sel-sector');
            if (sel) sel.value = nextSec.eclKey;
            this.audio.setVacuumMode(this.exploration.sector.isZeroG);
            this.appendLog(`Transitioned to ${nextSec.label}.`, 'victory');
            this.refreshHud();
          }
        }
      };

      const afterZoneNarrative = () => {
        const choicePrompt = buildZoneChoicePrompt(
          this.bundle,
          this.exploration,
          this.party,
          z.eventId,
          z.record
        );
        if (!choicePrompt) {
          executeDefaultZoneOutcome();
          return;
        }
        // Speak matching Narrator skill-opportunity callout while keeping corridor sprite visible!
        const skillOpt = choicePrompt.options.find((o) => o.skillId !== undefined);
        if (skillOpt?.skillId === SKILL_BYPASS_SECURITY || skillOpt?.skillId === SKILL_OPEN_LOCK) {
          this.playNarratorCallout('sys_opp_bypass');
        } else if (skillOpt?.skillId === SKILL_JURY_RIG) {
          this.playNarratorCallout('sys_opp_juryrig');
        } else if (skillOpt?.skillId === SKILL_PROGRAMMING) {
          this.playNarratorCallout('sys_opp_hack');
        } else if (skillOpt?.skillId === SKILL_MOVE_SILENTLY || skillOpt?.skillId === SKILL_HIDE_IN_SHADOWS) {
          this.playNarratorCallout('sys_opp_stealth');
        } else if (skillOpt) {
          this.playNarratorCallout('sys_opp_parley');
        }

        openExplorationChoiceDialog(choicePrompt, (chosen) => {
          const resolved = resolveExplorationChoice(
            this.bundle,
            this.exploration,
            this.party,
            chosen,
            z.record
          );
          this.appendLog(resolved.log, resolved.tone);
          this.showToast(resolved.log);

          if (resolved.bonusCredits) {
            divvyCredits(this.party, resolved.bonusCredits);
          }
          if (resolved.bonusXp) {
            this.awardLivingPartyXp(resolved.bonusXp);
          }
          if (resolved.bonusItem) {
            const receiver = this.party.find((c) => c.status !== 'Dead' && c.inventory.length < 16);
            if (receiver) giveItemSafe(receiver, resolved.bonusItem);
          }

          if (resolved.outcome === 'combat') {
            if (chosen.skillId !== undefined) this.playNarratorCallout('sys_fail_alarm');
            this.cancelEncounterBeat();
            if (doorRule && doorRule.kind === 'seal_door_one_way') {
              this.pendingDoorSealAfterCombat = {
                eclKey: this.exploration.sector.eclKey,
                x: this.exploration.x,
                y: this.exploration.y,
                facing: enteredFacing,
                logMessage: doorRule.logMessage,
              };
            }
            const dist = z.spriteEncounter ? Math.max(1, Math.min(2, z.spriteEncounter.startDistance || 1)) : 1;
            this.startCombatWithMonsters(z.monsters, { startDistance: dist });
          } else if (resolved.outcome === 'avoided_combat') {
            this.playNarratorCallout('sys_ok_evade');
            this.cancelEncounterBeat();
            if (doorRule && doorRule.kind !== 'seal_door_one_way') {
              this.applyEclDoorRule(doorRule, prevX, prevY, enteredFacing, z.eventId);
            }
            this.refreshHud();
          } else if (resolved.outcome === 'reward') {
            this.playNarratorCallout(
              chosen.skillId === SKILL_PROGRAMMING ? 'sys_ok_hack' : 'sys_ok_bypass'
            );
            this.cancelEncounterBeat();
            this.refreshHud();
          } else {
            this.cancelEncounterBeat();
            if (doorRule) {
              this.applyEclDoorRule(doorRule, prevX, prevY, enteredFacing, z.eventId);
            }
            this.refreshHud();
          }
        });
      };

      const showZoneLinesOrFinish = () => {
        this.encounterRevealLocked = false;
        if (lines.length > 0 || z.record.pictureKey) {
          const picKind = z.record.pictureKey
            ? z.record.pictureKey.startsWith('BIGPIC')
              ? 'bigpic'
              : 'scene_still'
            : 'none';
          const beat: ActiveDialogueBeat = {
            id: `ZONE_${this.exploration.sector.eclKey}_${z.eventId}`,
            ecl: this.exploration.sector.eclKey,
            addr: z.record.handlerAddr,
            pictureKey: z.record.pictureKey,
            pictureKind: picKind,
            dockBottom: !z.record.pictureKey,
            titleOverride: z.record.hasCombat
              ? `${this.exploration.sector.label} // HOSTILE CONTACT`
              : this.exploration.sector.label,
            lines,
            matchedCutscene: null,
          };
          this.dialogueOverlay.showBeat(
            beat,
            (cs) => this.cutscenePlayer.playCutscene(cs, this.party, this.bundle.rules),
            afterZoneNarrative
          );
        } else {
          afterZoneNarrative();
        }
      };

      if (z.spriteEncounter) {
        // Show authentic corridor sprite at distance -> advance -> hold ~950ms so player appreciates the OVA art
        // (locking movement during reveal so rapid stepping cannot cancel it) -> open bottom-docked dialogue!
        const enc = z.spriteEncounter.record;
        const initDist = Math.max(0, Math.min(2, z.spriteEncounter.startDistance));
        const steps = Math.min(initDist, Math.max(0, z.spriteEncounter.advanceSteps));
        const SPRITE_REVEAL_HOLD_MS = 950;
        this.encounterRevealLocked = true;
        this.corridorRenderer?.setCorridorSprite(enc.canonical_sprite!, enc.sprite_key!, initDist, steps > 0);
        this.audio.playSfx(steps > 0 ? 12 : 10, 0);
        if (steps > 0) {
          for (let s = 1; s <= steps; s++) {
            const nextDist = Math.max(0, initDist - s);
            const t = window.setTimeout(() => {
              this.corridorRenderer?.setCorridorSprite(enc.canonical_sprite!, enc.sprite_key!, nextDist, nextDist > 0);
              this.audio.playSfx(10, 0);
              if (s === steps) {
                const tEnd = window.setTimeout(showZoneLinesOrFinish, SPRITE_REVEAL_HOLD_MS);
                this.encounterTimers.push(tEnd);
              }
            }, s * 560);
            this.encounterTimers.push(t);
          }
        } else {
          const tEnd = window.setTimeout(showZoneLinesOrFinish, SPRITE_REVEAL_HOLD_MS);
          this.encounterTimers.push(tEnd);
        }
      } else {
        showZoneLinesOrFinish();
      }
    } else if (doorRule) {
      this.applyEclDoorRule(doorRule, prevX, prevY, enteredFacing, res.eventId);
    } else if (res.triggeredEncounter) {
      this.playDungeonEncounterBeat(
        res.triggeredEncounter.record,
        res.triggeredEncounter.startDistance,
        res.triggeredEncounter.advanceSteps,
        false
      );
    } else if (res.triggeredPictureLoad) {
      const beat = buildBeatFromPictureLoad(this.bundle, res.triggeredPictureLoad.id);
      if (beat) {
        this.dialogueOverlay.showBeat(beat, (cs) => {
          this.cutscenePlayer.playCutscene(cs, this.party, this.bundle.rules);
        });
      }
    } else if (res.triggeredCutscene) {
      this.cutscenePlayer.playCutscene(res.triggeredCutscene, this.party, this.bundle.rules);
    } else if (res.triggerEncounter) {
      // Roaming sector skirmish — includes OG allied reinforcements (e.g., NEO Warriors in ECL1_B16!)
      this.startCombatWithMonsters(this.getSectorDefaultMonsters(true));
      return;
    } else if (this.searchMode) {
      this.runSearchCheck(false);
    }
    this.refreshHud();
  }

  private handleExploreTurn(delta: -1 | 1): void {
    if (this.encounterRevealLocked) return;
    if (this.eclVmDriven && (this.eclVmBusy || this.eclVm?.hasPendingYield())) return;
    this.cancelEncounterBeat();
    if (this.eclVmDriven && this.eclVm) {
      this.eclVm.playerTurn(delta);
      this.exploration.facing = this.eclVm.getDirection();
    } else {
      this.exploration.facing = ((this.exploration.facing + delta + 4) % 4) as Direction;
    }
    markVisibleExplored(this.exploration);
    this.corridorRenderer?.triggerLerp(delta < 0 ? 'turnLeft' : 'turnRight');
    this.audio.playSfx(10, delta * 0.45);
    this.refreshHud();
  }

  private updateIsoZoomLabel(): void {
    const btn = this.root.querySelector<HTMLButtonElement>('#iso-zoom-reset');
    if (btn && this.isoRenderer) {
      btn.textContent = `${Math.round(this.isoRenderer.getZoom() * 100)}%`;
    }
  }

  private buildCombatRenderContext() {
    const empty = {
      selectedTargetUid: this.selectedEnemyUid,
      hoveredUnitUid: this.hoveredCombatUnitUid,
      hoverCell: this.hoverIsoCell,
      reachableCells: new Set<string>(),
      targetPreviews: new Map<string, TargetPreview>(),
      unitAcByUid: new Map<string, number>(),
      grenadeMode: this.grenadeMode,
      actionTargetMode: null as {
        kind: 'medic' | 'use' | 'intimidate';
        label: string;
        validUids: Set<string>;
      } | null,
      weaponLabel: 'UNARMED',
      weaponRange: 1,
      isAutoQuick: this.autoQuickCombat,
    };
    if (!this.combat) return empty;
    const unitAcByUid = new Map<string, number>();
    for (const c of this.combat.combatants) {
      if (!c.hasFled && isUnitActive(c.character)) {
        unitAcByUid.set(c.character.uid, 60 - computeDerivedAC(this.bundle.rules, this.bundle.items, c.character, false));
      }
    }
    const active = this.combat.combatants[this.combat.turnIndex];
    if (
      !active ||
      active.character.side !== 0 ||
      active.playerControlled === false ||
      this.combat.outcome !== 'ongoing'
    ) {
      return { ...empty, unitAcByUid };
    }
    const wpn = getReadiedWeapon(active.character, this.bundle.items);
    const wr = getWeaponRange(active.character, this.bundle.items);
    const reachableCells = getReachableCells(this.combat, active);
    const targetPreviews = new Map<string, TargetPreview>();
    for (const c of this.combat.combatants) {
      if (c.character.side === 1 && isUnitActive(c.character)) {
        targetPreviews.set(
          c.character.uid,
          previewAttack(this.bundle.rules, this.bundle.items, this.combat, active, c)
        );
      }
    }
    let actionTargetMode: typeof empty.actionTargetMode = null;
    if (this.combatTargetMode) {
      const validList = this.getValidTargetsForCombatMode(active);
      actionTargetMode = {
        kind: this.combatTargetMode.kind,
        label: this.combatTargetMode.itemLabel ?? this.combatTargetMode.kind,
        validUids: new Set(validList.map((u) => u.character.uid)),
      };
    }
    return {
      selectedTargetUid: this.selectedEnemyUid,
      hoveredUnitUid: this.hoveredCombatUnitUid,
      hoverCell: this.hoverIsoCell,
      reachableCells,
      targetPreviews,
      unitAcByUid,
      grenadeMode: this.grenadeMode,
      actionTargetMode,
      weaponLabel: (wpn?.name ?? 'UNARMED').toUpperCase(),
      weaponRange: wr,
      isAutoQuick: this.autoQuickCombat,
    };
  }

  private stepActiveCombatant(dx: number, dy: number): void {
    if (!this.combat || this.combat.outcome !== 'ongoing') return;
    const active = this.combat.combatants[this.combat.turnIndex];
    if (!active || active.character.side !== 0 || active.playerControlled === false) return;
    const oldX = active.x;
    const oldY = active.y;
    const res = tryStepOrBumpAttack(this.bundle.rules, this.bundle.items, this.combat, active, dx, dy);
    if (res.action === 'attack' && res.attackResult && res.targetUid) {
      this.selectedEnemyUid = res.targetUid;
      const tx = res.targetX ?? active.x + dx;
      const ty = res.targetY ?? active.y + dy;
      this.audio.playSfx(res.attackResult.soundCmd, 0);
      this.isoRenderer?.triggerWeaponAttack(
        active.character.uid,
        res.targetUid,
        active.x,
        active.y,
        tx,
        ty,
        res.attackResult.attackKind,
        res.attackResult.hit,
        res.attackResult.damage
      );
      this.afterCombatPlayerAction();
      return;
    }
    if (res.action === 'move') {
      this.isoRenderer?.triggerWalkHop(active.character.uid, oldX, oldY, active.x, active.y);
      this.audio.playSfx(10, 0);
      this.animateGuardReactions(res.guardReactions);
      if (this.combat.outcome !== 'ongoing') {
        this.afterCombatPlayerAction();
        return;
      }
      this.refreshHud();
    } else {
      this.audio.playSfx(9, 0);
    }
  }

  private fireAtSelectedOrNearestEnemy(): void {
    if (!this.combat || this.combat.outcome !== 'ongoing') return;
    const active = this.combat.combatants[this.combat.turnIndex];
    if (!active || active.character.side !== 0 || active.playerControlled === false) return;
    if (active.attacksRemaining <= 0) {
      this.showToast(`${active.character.name} has no attacks left this turn — press [E] to End Turn.`);
      return;
    }

    const livingEnemies = this.combat.combatants.filter(
      (c) => c.character.side === 1 && isUnitActive(c.character)
    );
    if (livingEnemies.length === 0) return;

    // Prefer selected target if valid & attackable, else nearest attackable enemy
    const combat = this.combat;
    let target = livingEnemies.find((e) => e.character.uid === this.selectedEnemyUid) ?? null;
    if (
      !target ||
      !previewAttack(this.bundle.rules, this.bundle.items, combat, active, target).canAttack
    ) {
      const inRange = livingEnemies
        .filter((e) => previewAttack(this.bundle.rules, this.bundle.items, combat, active, e).canAttack)
        .sort(
          (a, b) =>
            Math.hypot(a.x - active.x, a.y - active.y) - Math.hypot(b.x - active.x, b.y - active.y)
        );
      target = inRange[0] ?? null;
    }

    if (!target) {
      const wr = getWeaponRange(active.character, this.bundle.items);
      this.audio.playSfx(9, 0);
      this.showToast(`No hostile within weapon range (${wr}) — click a green tile to move closer or switch weapons!`);
      return;
    }

    this.selectedEnemyUid = target.character.uid;
    const res = performAttack(this.bundle.rules, this.bundle.items, this.combat, active, target);
    this.audio.playSfx(res.soundCmd, (target.x - active.x) / 16);
    this.isoRenderer?.triggerWeaponAttack(
      active.character.uid,
      target.character.uid,
      active.x,
      active.y,
      target.x,
      target.y,
      res.attackKind,
      res.hit,
      res.damage
    );
    this.afterCombatPlayerAction();
  }

  private performPlayerStance(stance: 'dodge' | 'guard'): void {
    if (!this.combat || this.combat.outcome !== 'ongoing') return;
    const active = this.combat.combatants[this.combat.turnIndex];
    if (!active || active.character.side !== 0 || active.playerControlled === false) return;
    if (stance === 'dodge') {
      active.character.status = 'Dodging';
      this.combat.log.push({ text: `${active.character.name} takes evasive DODGE stance (+AC).`, tone: 'info' });
    } else {
      active.isGuarding = true;
      this.combat.log.push({ text: `${active.character.name} enters GUARD stance (watches for enemy movement).`, tone: 'info' });
    }
    this.audio.playSfx(10, 0);
    this.endIsoTurn();
  }

  private getValidTargetsForCombatMode(active: CombatState['combatants'][number]): CombatState['combatants'] {
    if (!this.combat || !this.combatTargetMode) return [];
    if (this.combatTargetMode.kind === 'medic') {
      return getAdjacentHealTargets(this.combat, active);
    }
    if (this.combatTargetMode.kind === 'intimidate') {
      return getAdjacentIntimidateTargets(this.combat, active);
    }
    const invIdx = this.combatTargetMode.invIndex;
    if (invIdx === undefined) return [];
    const cons = getUsableConsumables(this.bundle.items, active.character).find((c) => c.invIndex === invIdx);
    if (!cons) return [];
    return getConsumableValidTargets(this.combat, active, cons.kind);
  }

  private executeCombatTargetAction(targetUid: string): boolean {
    if (!this.combat || !this.combatTargetMode || this.combat.outcome !== 'ongoing') return false;
    const active = this.combat.combatants[this.combat.turnIndex];
    if (!active || active.character.side !== 0 || active.playerControlled === false) return false;
    const valid = this.getValidTargetsForCombatMode(active);
    const target = valid.find((u) => u.character.uid === targetUid);
    if (!target) {
      this.audio.playSfx(9, 0);
      this.showToast('Click a highlighted valid target or press [ESC] to cancel.');
      return false;
    }

    const mode = this.combatTargetMode;
    this.combatTargetMode = null;

    if (mode.kind === 'medic') {
      const res = performCombatMedicAction(this.bundle.rules, this.combat, active, target);
      this.audio.playSfx(res.soundCmd, 0);
      this.showToast(res.log);
      this.afterCombatPlayerAction();
      return true;
    }
    if (mode.kind === 'intimidate') {
      const res = performCombatIntimidate(this.bundle.rules, this.combat, active, target);
      this.audio.playSfx(res.success ? 12 : 9, 0);
      this.showToast(res.log);
      this.afterCombatPlayerAction();
      return true;
    }
    if (mode.kind === 'use' && mode.invIndex !== undefined) {
      const res = useCombatConsumable(this.combat, active, mode.invIndex, target);
      this.audio.playSfx(res.soundCmd, 0);
      this.showToast(res.log);
      if (res.used) {
        this.afterCombatPlayerAction();
      } else {
        this.refreshHud();
      }
      return true;
    }
    return false;
  }

  private triggerCombatMedic(): void {
    if (!this.combat || this.combat.outcome !== 'ongoing') return;
    const active = this.combat.combatants[this.combat.turnIndex];
    if (!active || active.character.side !== 0 || active.playerControlled === false) return;
    if (this.combatTargetMode?.kind === 'medic') {
      this.combatTargetMode = null;
      this.refreshHud();
      return;
    }
    if (!canPerformCombatMedic(this.bundle.rules, active)) {
      this.audio.playSfx(9, 0);
      this.showToast(`${active.character.name} has no First Aid, Treat Light Wounds, or Treat Stun ready.`);
      return;
    }
    const targets = getAdjacentHealTargets(this.combat, active);
    if (targets.length === 0) {
      this.audio.playSfx(9, 0);
      this.showToast('Move adjacent to a Dying or Stunned/Dizzy squadmate to administer Aid! (Comatose requires a Med-Clinic.)');
      return;
    }
    this.grenadeMode = null;
    this.combatTargetMode = { kind: 'medic', itemLabel: 'MEDIC AID' };
    this.showToast('MEDIC MODE: Click a highlighted adjacent ally on the map (or Squad card) to treat — [ESC] to cancel.');
    this.refreshHud();
  }

  private triggerCombatConsumable(): void {
    if (!this.combat || this.combat.outcome !== 'ongoing') return;
    const active = this.combat.combatants[this.combat.turnIndex];
    if (!active || active.character.side !== 0 || active.playerControlled === false) return;
    if (this.combatTargetMode?.kind === 'use') {
      this.combatTargetMode = null;
      this.refreshHud();
      return;
    }
    const items = getUsableConsumables(this.bundle.items, active.character);
    if (items.length === 0) {
      this.audio.playSfx(9, 0);
      this.showToast(`${active.character.name} has no Poison Antidotes.`);
      return;
    }
    const chosen =
      items.find((it) => it.invIndex === this.selectedCombatConsumableInvIdx) ?? items[0];
    const validTargets = getConsumableValidTargets(this.combat, active, chosen.kind);
    if (validTargets.length === 0) {
      this.audio.playSfx(9, 0);
      const itemLabel = chosen.item.displayName ?? chosen.item.name;
      this.showToast(`No poisoned squadmate adjacent — ${itemLabel} preserved!`);
      return;
    }
    this.grenadeMode = null;
    this.combatTargetMode = {
      kind: 'use',
      invIndex: chosen.invIndex,
      itemLabel: chosen.item.displayName ?? chosen.item.name,
    };
    this.showToast(`USE ${(chosen.item.displayName ?? chosen.item.name).toUpperCase()}: Click a highlighted poisoned ally — [ESC] to cancel.`);
    this.refreshHud();
  }

  private triggerCombatIntimidate(): void {
    if (!this.combat || this.combat.outcome !== 'ongoing') return;
    const active = this.combat.combatants[this.combat.turnIndex];
    if (!active || active.character.side !== 0 || active.playerControlled === false) return;
    if (this.combatTargetMode?.kind === 'intimidate') {
      this.combatTargetMode = null;
      this.refreshHud();
      return;
    }
    const targets = getAdjacentIntimidateTargets(this.combat, active);
    if (targets.length === 0) {
      this.audio.playSfx(9, 0);
      this.showToast('Move directly adjacent (1 tile) to a hostile to Intimidate!');
      return;
    }
    this.grenadeMode = null;
    this.combatTargetMode = { kind: 'intimidate', itemLabel: 'INTIMIDATE' };
    this.showToast('INTIMIDATE: Click a highlighted adjacent hostile on the map (or Hostiles panel) — [ESC] to cancel.');
    this.refreshHud();
  }

  private triggerCombatSprint(): void {
    if (!this.combat || this.combat.outcome !== 'ongoing') return;
    const active = this.combat.combatants[this.combat.turnIndex];
    if (!active || active.character.side !== 0 || active.playerControlled === false) return;
    if (active.attacksRemaining <= 0) {
      this.showToast('Sprint requires an available action.');
      return;
    }
    const res = performCombatSprint(this.bundle.rules, this.combat, active);
    this.audio.playSfx(10, 0);
    this.showToast(res.log);
    this.refreshHud();
  }

  private triggerCombatDelay(): void {
    if (!this.combat || this.combat.outcome !== 'ongoing') return;
    const active = this.combat.combatants[this.combat.turnIndex];
    if (!active || active.character.side !== 0 || active.playerControlled === false) return;
    const res = performCombatDelay(this.combat, active);
    this.audio.playSfx(10, 0);
    this.showToast(res.log);
    if (res.delayed) {
      this.endIsoTurn();
    } else {
      this.refreshHud();
    }
  }

  private triggerCombatJetpack(): void {
    if (!this.combat || this.combat.outcome !== 'ongoing') return;
    const active = this.combat.combatants[this.combat.turnIndex];
    if (!active || active.character.side !== 0 || active.playerControlled === false) return;
    const res = toggleCombatJetpack(this.bundle.rules, this.combat, active, this.bundle.items);
    this.audio.playSfx(10, 0);
    this.showToast(res.log);
    this.refreshHud();
  }

  private toggleQuickAutoCombat(): void {
    this.autoQuickCombat = !this.autoQuickCombat;
    this.showToast(
      this.autoQuickCombat
        ? 'QUICK AUTO-COMBAT: ON (Press [Q] to resume manual control)'
        : 'QUICK AUTO-COMBAT: OFF (Manual tactical control)'
    );
    this.refreshHud();
    if (this.combat && this.combat.outcome !== 'ongoing') {
      this.showCombatOutcomeOverlay();
      return;
    }
    this.driveAiTurnsIfNeeded();
  }

  private handleIsoClick(gx: number, gy: number): void {
    if (!this.combat || this.combat.outcome !== 'ongoing') return;
    if (this.autoQuickCombat) {
      this.showToast('Quick Auto-Combat is active — click [QUICK] or press [Q] for manual control.');
      return;
    }
    const active = this.combat.combatants[this.combat.turnIndex];
    if (!active || active.character.side !== 0 || active.playerControlled === false) return;

    if (this.combatTargetMode) {
      const valid = this.getValidTargetsForCombatMode(active);
      const clickedTarget = valid.find((u) => {
        const fp =
          u.footprint && u.footprint.length > 0
            ? u.footprint
            : u.iconDim === 2
              ? [
                  [0, 0],
                  [1, 0],
                ]
              : (u.iconDim ?? 1) >= 3
                ? [
                    [0, 0],
                    [1, 0],
                    [0, 1],
                    [1, 1],
                  ]
                : [[0, 0]];
        return fp.some(([fx, fy]) => u.x + fx === gx && u.y + fy === gy);
      });
      if (clickedTarget) {
        this.executeCombatTargetAction(clickedTarget.character.uid);
      } else {
        this.audio.playSfx(9, 0);
        this.showToast('Click one of the highlighted targets — or press [ESC] to cancel.');
      }
      return;
    }

    if (this.grenadeMode) {
      const kind = this.grenadeMode;
      const gRes = throwGrenadeArea(this.combat, active, gx, gy, kind, this.bundle.items);
      this.audio.playSfx(gRes.soundCmd, 0);
      if (!gRes.thrown) {
        this.showToast(`Cannot throw ${kind.toUpperCase()} there — out of range or no grenades left!`);
        this.refreshHud();
        return;
      }
      this.isoRenderer?.triggerGrenadeThrow(active.x, active.y, gRes, kind);
      this.grenadeMode = null;
      this.afterCombatPlayerAction();
      return;
    }

    const clickedUnit = getCombatantAt(this.combat, gx, gy);
    if (clickedUnit && clickedUnit.character.side === 1) {
      this.selectedEnemyUid = clickedUnit.character.uid;
      const preview = previewAttack(this.bundle.rules, this.bundle.items, this.combat, active, clickedUnit);
      if (!preview.canAttack) {
        this.audio.playSfx(9, 0);
        if (preview.reason === 'out_of_range') {
          this.showToast(
            `Out of range (${preview.distance} > ${preview.weaponRange}) — click a green tile to move closer or switch weapons!`
          );
        } else if (preview.reason === 'los_blocked') {
          this.showToast('Line of sight blocked — reposition to an open lane!');
        } else if (preview.reason === 'no_ammo') {
          this.showToast('Weapon out of ammo! Switch to a loaded/melee weapon or restock at Camp/Armory.');
        } else {
          this.showToast('No attacks remaining this turn — press [E] to End Turn.');
        }
        this.refreshHud();
        return;
      }

      const res = performAttack(this.bundle.rules, this.bundle.items, this.combat, active, clickedUnit);
      this.audio.playSfx(res.soundCmd, (clickedUnit.x - active.x) / 16);
      this.isoRenderer?.triggerWeaponAttack(
        active.character.uid,
        clickedUnit.character.uid,
        active.x,
        active.y,
        clickedUnit.x,
        clickedUnit.y,
        res.attackKind,
        res.hit,
        res.damage
      );
      this.afterCombatPlayerAction();
      return;
    }

    const oldX = active.x;
    const oldY = active.y;
    if (moveCombatant(this.combat, active, gx, gy, this.bundle.rules, this.bundle.items)) {
      this.isoRenderer?.triggerWalkHop(active.character.uid, oldX, oldY, active.x, active.y);
      this.audio.playSfx(10, 0);
      this.animateGuardReactions(this.combat.lastGuardReactions);
      if (this.combat.outcome !== 'ongoing') {
        this.afterCombatPlayerAction();
        return;
      }
      this.refreshHud();
    } else if (gx >= 0 && gx < this.combat.width && gy >= 0 && gy < this.combat.height) {
      this.audio.playSfx(9, 0);
      this.showToast(`Cannot move to (${gx}, ${gy}) — click any highlighted green tile.`);
    }
  }

  private removeCombatOutcomeOverlay(): void {
    document.querySelector('#combat-outcome-overlay')?.remove();
  }

  private showCombatOutcomeOverlay(): void {
    if (!this.combat || this.combat.outcome === 'ongoing') return;
    this.removeCombatOutcomeOverlay();

    // Classic Gold Box post-combat sequence on VICTORY:
    // 1) Animated 2x3 Electrified Party Portrait Victory Screen (+XP & booty summary)
    // 2) Authentic Booty / Loot Screen (Take / Equip / Divvy / Pool salvaged enemy gear & credits)
    if (this.combat.outcome === 'victory') {
      const wonCombat = this.combat;
      this.clearCombatAiTimer();
      this.autoQuickCombat = false;
      combatDoneCleanup(wonCombat, this.party);
      this.campaignFlags.totalCombatsWon += 1;

      // Authentic 1990 Post-Combat Medical Phase (First Aid / Treat Wounds / Cure Poison)
      const medicalReport = runPostCombatMedicalPhase(this.bundle.rules, this.party);
      for (const m of medicalReport.entries) {
        this.appendLog(
          `MEDIC: ${m.medicName} treated ${m.patientName} (${m.skillName}${m.hpHealed > 0 ? ` +${m.hpHealed} HP` : ''}${m.revived ? ', STABILIZED' : ''}).`,
          'victory'
        );
      }

      const activeMembers = this.party.filter((c) => c.status === 'Okay');
      const xpRecipients =
        activeMembers.length > 0
          ? activeMembers
          : this.party.filter((c) => c.status !== 'Dead');
      const xpTotal = wonCombat.xpEarned;
      const xpEach = Math.floor(xpTotal / Math.max(1, xpRecipients.length));
      for (const ch of xpRecipients) {
        ch.xp += xpEach;
      }

      const wasVmCombat = this.pendingEclVmCombat;
      const vmLoot = this.pendingEclVmLoot;
      const defeatedEnemies = wonCombat.combatants.filter(
        (c) => c.character.side === 1 && c.character.status !== 'Okay'
      ).length;

      let lootCredits = wonCombat.creditsEarned;
      const lootItems = [...wonCombat.lootItems];
      if (vmLoot) {
        lootCredits += Math.max(0, vmLoot.credits);
        for (const itemId of vmLoot.itemTypes) {
          // Exact OG interp.cpp:749: TREASURE operand is 1-based ITEM0 record id (1..91)
          const tmpl = this.bundle.items.templates.find((t) => t.id === itemId);
          if (tmpl) lootItems.push(structuredClone(tmpl));
        }
      }
      const completedObj = this.pendingObjectiveAfterCombat;
      const completedAux = this.pendingAuxAfterCombat;
      this.pendingObjectiveAfterCombat = null;
      this.pendingAuxAfterCombat = null;
      this.pendingEclVmCombat = false;
      this.pendingEclVmLoot = null;
      this.corridorRenderer?.clearCorridorSprite();
      this.combat = null;
      this.refreshHud();

      const finishAfterBooty = () => {
        this.corridorRenderer?.clearCorridorSprite();
        if (wasVmCombat && this.eclVm) {
          this.switchMode('explore_3d');
          this.handleLiveEclVmYield(this.eclVm.resumeCombat('victory', defeatedEnemies));
          return;
        }
        if (completedAux) {
          this.pendingDoorSealAfterCombat = null;
          this.completeAuxiliaryMission(completedAux);
          return;
        }
        this.switchMode('explore_3d');
        this.applyPendingDoorSealIfAny();
        if (completedObj) {
          this.completeSectorObjective(completedObj);
        } else {
          this.saveToSlot(0, true);
        }
      };

      this.cutscenePlayer.playCombatVictory(
        this.party,
        this.bundle.rules,
        {
          xpTotal,
          xpEach,
          credits: lootCredits,
          itemCount: lootItems.length,
          medicalReport,
          headerTag: `${this.exploration.sector.label} // ENCOUNTER CLEARED`,
        },
        () => {
          if (lootCredits > 0 || lootItems.length > 0) {
            openPostCombatLootDialog(this.bundle, this.party, lootCredits, lootItems, {
              onUpdated: () => this.refreshHud(),
              onDone: finishAfterBooty,
            });
          } else {
            finishAfterBooty();
          }
        }
      );
      return;
    }

    const host = this.root.querySelector<HTMLElement>('#pixi-host');
    if (!host) return;
    const box = document.createElement('div');
    box.id = 'combat-outcome-overlay';
    box.className =
      'absolute inset-0 z-30 flex items-center justify-center bg-slate-950/75 backdrop-blur-xs p-4';
    box.innerHTML = `
      <div class="max-w-md w-full rounded-xl bg-slate-900/95 border-2 border-rose-500 shadow-rose-500/30 shadow-2xl p-6 text-center space-y-4 font-mono">
        <div class="text-xs tracking-[0.25em] text-rose-300 uppercase">TACTICAL DEFEAT</div>
        <h2 class="text-2xl font-black text-rose-400">SQUAD INCAPACITATED</h2>
        <div class="text-xs text-slate-200 space-y-1">
          <div>Your team was overwhelmed in tactical combat.</div>
        </div>
        <div class="flex flex-wrap items-center justify-center gap-3 pt-2">
          <button id="btn-cbt-retry" type="button" class="px-4 py-2.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-xs uppercase cursor-pointer">RETRY ENCOUNTER</button>
          <button id="btn-cbt-retreat" type="button" class="px-4 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-200 text-xs uppercase cursor-pointer">RECOVER &amp; RETURN</button>
        </div>
      </div>
    `;
    host.appendChild(box);
    const restorePreCombatSquadForRetry = (): void => {
      for (const ch of this.party) {
        const snap = this.preCombatPartySnapshot.get(ch.uid);
        if (snap && (snap.status === 'Comatose' || snap.status === 'Dead')) {
          // Preserve pre-combat Comatose/Dead statuses on Retry/Retreat (cannot bypass Comatose via wipe!)
          ch.status = snap.status;
          ch.hpCurrent = snap.hpCurrent;
          ch.negativeHp = snap.negativeHp;
          continue;
        }
        ch.hpCurrent = snap ? Math.max(1, snap.hpCurrent) : ch.hpMax;
        ch.negativeHp = 0;
        ch.status = 'Okay';
      }
    };
    box.querySelector('#btn-cbt-retry')?.addEventListener('click', () => {
      restorePreCombatSquadForRetry();
      this.removeCombatOutcomeOverlay();
      this.startCombatWithMonsters(this.lastCombatMonsters);
    });
    box.querySelector('#btn-cbt-retreat')?.addEventListener('click', () => {
      restorePreCombatSquadForRetry();
      this.finishCombatAndReturn();
    });
  }

  private finishCombatAndReturn(): void {
    this.clearCombatAiTimer();
    this.corridorRenderer?.clearCorridorSprite();
    this.autoQuickCombat = false;
    this.removeCombatOutcomeOverlay();
    let won = false;
    if (this.combat) {
      combatDoneCleanup(this.combat, this.party);
      if (this.combat.outcome === 'victory') {
        won = true;
        this.campaignFlags.totalCombatsWon += 1;
        divvyCredits(this.party, this.combat.creditsEarned);
        // Exact OG combat_rules.cpp:181-189: divide XP by active ('Okay') party members and award ONLY to active members!
        const activeMembers = this.party.filter((c) => c.status === 'Okay');
        const xpShare = Math.floor(this.combat.xpEarned / Math.max(1, activeMembers.length));
        for (const ch of activeMembers) {
          ch.xp += xpShare;
        }
      }
    }
    const completedObj = won ? this.pendingObjectiveAfterCombat : null;
    const completedAux = won ? this.pendingAuxAfterCombat : null;
    const abandonedAux = !won ? this.pendingAuxAfterCombat : null;
    const wasVmCombat = this.pendingEclVmCombat;
    const vmLoot = this.pendingEclVmLoot;
    const combatOutcome: 'victory' | 'fled' | 'defeat' =
      this.combat?.outcome === 'victory'
        ? 'victory'
        : this.combat?.outcome === 'defeat'
        ? 'defeat'
        : 'fled';
    const defeatedEnemies = this.combat
      ? this.combat.combatants.filter((c) => c.character.side === 1 && c.character.status !== 'Okay').length
      : 0;
    this.pendingObjectiveAfterCombat = null;
    this.pendingAuxAfterCombat = null;
    this.pendingEclVmCombat = false;
    this.pendingEclVmLoot = null;
    this.combat = null;

    if (wasVmCombat && this.eclVm) {
      if (won && vmLoot) {
        if (vmLoot.credits > 0) divvyCredits(this.party, vmLoot.credits);
        for (const itemId of vmLoot.itemTypes) {
          // Exact OG interp.cpp:749: 1-based ITEM0 record id
          const tmpl = this.bundle.items.templates.find((t) => t.id === itemId);
          if (tmpl) {
            const receiver = this.party.find((c) => c.status !== 'Dead' && c.inventory.length < 16);
            if (receiver) giveItemSafe(receiver, structuredClone(tmpl));
          }
        }
      }
      this.switchMode('explore_3d');
      this.handleLiveEclVmYield(this.eclVm.resumeCombat(combatOutcome, defeatedEnemies));
      return;
    }
    if (!won) {
      this.ensureGearRestoredIfConfiscated('retreat');
    }
    if (completedAux) {
      this.completeAuxiliaryMission(completedAux);
      return;
    }
    if (abandonedAux) {
      this.openHub(abandonedAux.hubParent);
      return;
    }
    this.switchMode('explore_3d');
    if (won) {
      this.applyPendingDoorSealIfAny();
    } else {
      this.pendingDoorSealAfterCombat = null;
    }
    if (completedObj) {
      this.completeSectorObjective(completedObj);
    }
  }

  private afterCombatPlayerAction(): void {
    if (!this.combat) return;
    if (this.combat.outcome !== 'ongoing') {
      this.clearCombatAiTimer();
      this.autoQuickCombat = false;
      this.refreshHud();
      window.setTimeout(() => this.showCombatOutcomeOverlay(), 520);
      return;
    }
    const active = this.combat.combatants[this.combat.turnIndex];
    if (active && active.attacksRemaining <= 0) {
      this.endIsoTurn();
    } else {
      this.refreshHud();
    }
  }

  private driveAiTurnsIfNeeded(): void {
    this.clearCombatAiTimer();
    if (!this.combat || this.combat.outcome !== 'ongoing' || this.mode !== 'combat_iso') return;
    const current = this.combat.combatants[this.combat.turnIndex];
    if (!current) return;
    const isAutoCompanion = Boolean(
      current.character.side === 0 && current.playerControlled === false
    );
    const isAiControlled = current.character.side === 1 || this.autoQuickCombat || isAutoCompanion;
    if (!isAiControlled) return;

    this.combatAiTimer = window.setTimeout(() => {
      this.combatAiTimer = null;
      if (!this.combat || this.combat.outcome !== 'ongoing' || this.mode !== 'combat_iso') return;
      const actor = this.combat.combatants[this.combat.turnIndex];
      if (!actor) return;
      const ai = runUnitAiTurn(this.bundle.rules, this.bundle.items, this.combat, actor);
      if (ai.movedFrom && ai.movedTo) {
        this.isoRenderer?.triggerWalkHop(
          actor.character.uid,
          ai.movedFrom.x,
          ai.movedFrom.y,
          ai.movedTo.x,
          ai.movedTo.y
        );
      }
      this.animateGuardReactions(ai.guardReactions);
      if (ai.grenadeResult && ai.grenadeKind) {
        this.audio.playSfx(ai.soundCmd, actor.character.side === 1 ? 0.25 : -0.25);
        this.isoRenderer?.triggerGrenadeThrow(actor.x, actor.y, ai.grenadeResult, ai.grenadeKind);
      } else if (
        ai.soundCmd &&
        ai.targetUid &&
        ai.attackKind !== undefined &&
        ai.targetX !== undefined &&
        ai.targetY !== undefined
      ) {
        this.audio.playSfx(ai.soundCmd, actor.character.side === 1 ? 0.25 : -0.25);
        this.isoRenderer?.triggerWeaponAttack(
          actor.character.uid,
          ai.targetUid,
          actor.x,
          actor.y,
          ai.targetX,
          ai.targetY,
          ai.attackKind,
          Boolean(ai.hit),
          ai.damage ?? 0
        );
      } else if (ai.soundCmd) {
        this.audio.playSfx(ai.soundCmd, 0.2);
      }

      if (this.combat.outcome !== 'ongoing') {
        this.autoQuickCombat = false;
        this.refreshHud();
        window.setTimeout(() => this.showCombatOutcomeOverlay(), 520);
        return;
      }
      // Allow multi-ROF units to take their remaining shots cleanly in Quick Auto-Combat
      if (actor.attacksRemaining > 0 && ai.targetUid) {
        this.refreshHud();
        this.driveAiTurnsIfNeeded();
        return;
      }
      this.endIsoTurn();
    }, getCombatStepDelayMs(this.settings.combatSpeed, this.autoQuickCombat));
  }

  private endIsoTurn(): void {
    if (!this.combat) return;
    if (this.combat.outcome !== 'ongoing') {
      this.clearCombatAiTimer();
      this.autoQuickCombat = false;
      this.refreshHud();
      window.setTimeout(() => this.showCombatOutcomeOverlay(), 320);
      return;
    }
    this.grenadeMode = null;
    this.combatTargetMode = null;
    this.selectedCombatConsumableInvIdx = null;
    advanceCombatTurn(this.bundle.rules, this.bundle.items, this.combat);
    if (this.combat.outcome !== 'ongoing') {
      this.clearCombatAiTimer();
      this.autoQuickCombat = false;
      this.refreshHud();
      window.setTimeout(() => this.showCombatOutcomeOverlay(), 520);
      return;
    }
    this.refreshHud();
    this.driveAiTurnsIfNeeded();
  }

  private appendLog(text: string, tone: 'info' | 'hit' | 'miss' | 'hazard' | 'victory'): void {
    const logEl = this.root.querySelector('#hud-log');
    if (!logEl) return;
    const color =
      tone === 'hit'
        ? 'text-emerald-300'
        : tone === 'hazard'
        ? 'text-rose-300'
        : tone === 'victory'
        ? 'text-amber-300 font-bold'
        : tone === 'miss'
        ? 'text-slate-400'
        : 'text-sky-200';
    const row = document.createElement('div');
    row.className = color;
    row.textContent = `> ${text}`;
    logEl.prepend(row);
  }

  private promptPsycheExplosivesTimer(): void {
    openExplorationChoiceDialog(
      {
        id: 'psyche_explosives_timer',
        title: 'SECTOR 2-35 // EXPLOSIVES CACHE',
        subtitle: '(9, 4) ZERO-G STORAGE BAY',
        badgeLabel: 'ECL2_B35',
        promptText:
          'You find a cache of explosives and several empty specimen cylinders. The other explosive could be set to detonate and destroy the asteroid. Do you wish to set a delay timer?',
        options: [
          {
            id: 'delay_20',
            label: 'SET 20-STEP DELAY TIMER',
            description: 'Arm charge for 20 steps and race back to Airlock (0, 6).',
            tone: 'combat',
          },
          {
            id: 'delay_35',
            label: 'SET 35-STEP DELAY TIMER',
            description: 'Safer escape window (35 steps) to reach Airlock (0, 6).',
            tone: 'primary',
          },
          {
            id: 'delay_50',
            label: 'SET 50-STEP DELAY TIMER',
            description: 'Extended 50-step timer if expecting Zero-G hostiles on exit.',
            tone: 'primary',
          },
          {
            id: 'leave',
            label: 'LEAVE EXPLOSIVES UNARMED',
            description: 'Keep exploring Sector 2-35 without arming the charge.',
            tone: 'neutral',
          },
        ],
      },
      (ans) => {
        if (ans.id === 'leave') {
          this.appendLog('PSYCHE CACHE: Left explosives unarmed for now.', 'info');
          return;
        }
        const steps = ans.id === 'delay_20' ? 20 : ans.id === 'delay_50' ? 50 : 35;
        this.psycheCountdown = steps;
        this.audio.playSfx(10, 0);
        this.appendLog(
          `THE COUNTDOWN HAS BEEN ACTIVATED (${steps} steps)! Retreat immediately to Airlock (0, 6)!`,
          'hazard'
        );
        this.showToast(`EXPLOSIVES ARMED — ${steps} STEPS TO REACH AIRLOCK (0, 6)!`);
        this.refreshHud();
      }
    );
  }

  private promptPsycheAirlockRetreat(): void {
    const armed = this.psycheCountdown !== null;
    openExplorationChoiceDialog(
      {
        id: 'psyche_airlock_retreat',
        title: 'SECTOR 2-35 // AIRLOCK (0, 6)',
        subtitle: 'VESSEL BOARDING HATCH',
        badgeLabel: 'ECL2_B35',
        promptText: armed
          ? `Explosives countdown active (${this.psycheCountdown} steps remaining)! Do you wish to retreat into your ship and clear the blast zone?`
          : 'Do you wish to retreat into your ship and return to the Solar System Map?',
        options: [
          {
            id: 'board_ship',
            label: armed ? 'RETREAT TO SHIP & CLEAR BLAST ZONE' : 'RETREAT INTO SHIP',
            description: armed
              ? 'Undock before detonation and log Psyche Bio-Asteroid completion.'
              : 'Undock and return to the Solar System helm.',
            tone: 'primary',
          },
          {
            id: 'stay',
            label: 'STAY INSIDE ASTEROID',
            description: 'Remain in Sector 2-35.',
            tone: 'neutral',
          },
        ],
      },
      (ans) => {
        if (ans.id !== 'board_ship') return;
        if (this.psycheCountdown !== null) {
          this.psycheCountdown = null;
          this.campaignFlags.psycheAsteroidDestroyed = true;
          if (!this.campaignFlags.clearedObjectives.includes('ECL2_B35')) {
            this.campaignFlags.clearedObjectives.push('ECL2_B35');
            this.awardLivingPartyXp(550);
            divvyCredits(this.party, 600);
          }
          this.appendLog(
            'YOUR SHIP IS BUFFETED BY THE EXPLOSION FROM THE ASTEROID! Psyche bio-asteroid purged (+550 XP, +600 CR)!',
            'victory'
          );
          this.showToast('PSYCHE ASTEROID DESTROYED — +550 XP, +600 CR!');
        } else {
          this.appendLog('Retreated through Airlock (0, 6) back to vessel bridge.', 'info');
        }
        this.refreshHud();
        this.openHub('solar_map');
      }
    );
  }

  private refreshHud(): void {
    const devOn = this.dialogueOverlay.isDevDebug();
    const mission = getActiveMissionSummary(this.campaignFlags);
    const pill = this.root.querySelector<HTMLElement>('#nav-mission-pill');
    if (pill) {
      pill.textContent = `${mission.actLabel}: ${mission.title}`;
      pill.title = mission.guidance;
    }

    this.updateLogbookButtonAlert(false);

    // 0. Sync live 3D Corridor Viewport Countdown Banner (all 6 real ECL VM timers + legacy fallback)
    const curEcl = this.exploration.sector.eclKey;
    if (this.vmActiveCountdown) {
      this.corridorRenderer?.setCountdownBanner(this.vmActiveCountdown);
    } else if (curEcl === 'ECL6_B98' && this.coreReactorCountdown !== null) {
      this.corridorRenderer?.setCountdownBanner({
        label: '☢ CORE COUNTDOWN',
        steps: this.coreReactorCountdown,
        urgent: this.coreReactorCountdown <= 10,
      });
    } else if (curEcl === 'ECL2_B35' && this.psycheCountdown !== null) {
      this.corridorRenderer?.setCountdownBanner({
        label: '💥 ASTEROID BLAST',
        steps: this.psycheCountdown,
        urgent: this.psycheCountdown <= 10,
      });
    } else if (
      isDerelictSector(curEcl) &&
      this.derelictState.destructArmed &&
      !this.derelictState.destructAborted
    ) {
      this.corridorRenderer?.setCountdownBanner({
        label: '⏱ SELF-DESTRUCT',
        steps: this.derelictState.destructStepsLeft,
        urgent: this.derelictState.destructStepsLeft <= 10,
      });
    } else {
      this.corridorRenderer?.setCountdownBanner(null);
    }

    // 1. Toggle 2D Minimap vs ISO Combat Tactical Tracker & Zoom Controls
    const inIsoCombat = this.mode === 'combat_iso' && Boolean(this.combat);
    const radarBlock = this.root.querySelector<HTMLElement>('#hud-radar-block');
    const combatTracker = this.root.querySelector<HTMLElement>('#hud-combat-tracker');
    const isoZoomBar = this.root.querySelector<HTMLElement>('#iso-zoom-controls');
    if (radarBlock) radarBlock.classList.toggle('hidden', inIsoCombat);
    if (combatTracker) combatTracker.classList.toggle('hidden', !inIsoCombat);
    if (isoZoomBar) isoZoomBar.classList.toggle('hidden', !inIsoCombat);
    if (!inIsoCombat) {
      this.hoveredCombatUnitUid = null;
      this.combatTargetMode = null;
      this.selectedCombatConsumableInvIdx = null;
    } else {
      this.updateIsoZoomLabel();
    }

    const mini = this.root.querySelector<HTMLCanvasElement>('#hud-minimap');
    const objCleared = this.campaignFlags.clearedObjectives.includes(this.exploration.sector.eclKey);
    const activeFloorPart = this.getActiveFloorPartition();
    const activeFloorReg = this.getCurrentFloorRegionId();
    const activeGeoId = this.exploration.activeGeoId ?? this.exploration.sector.geoId;
    if (mini && !inIsoCombat) {
      renderTacticalMinimap(
        mini,
        this.exploration,
        false,
        objCleared,
        devOn,
        activeFloorPart
          ? {
              activeRegion: activeFloorReg,
              viewRegion: activeFloorReg,
              geoId: activeGeoId,
              activeBannerLabel: this.getActiveFloorBannerLabel(),
            }
          : undefined
      );
    }

    // 2. Update Party Grid (supports 6 player operatives + up to 2 ADD_NPC companions; click any card for full Character Sheet & Gear!)
    const pGrid = this.root.querySelector('#hud-party-grid');
    if (pGrid) {
      const combatCallsigns = inIsoCombat && this.combat ? getCombatantCallsignMap(this.combat) : null;
      pGrid.innerHTML = this.party
        .map((ch, idx) => {
          const isTurn =
            this.mode === 'combat_iso' &&
            this.combat?.combatants[this.combat.turnIndex]?.character.uid === ch.uid;
          const isStashed = Array.isArray(ch.stash) && ch.stash.length > 0;
          const canLevel = !ch.isCompanion && canCharacterLevelUp(ch, this.bundle.rules);
          const acVal = 60 - computeDerivedAC(this.bundle.rules, this.bundle.items, ch, false);
          const csTag = combatCallsigns?.get(ch.uid) ?? '';
          return `
            <button data-inspect-char="${idx}" data-party-uid="${ch.uid}" type="button" title="Click to open ${ch.name}'s full Stat Sheet, Skills & Equipment" class="text-left w-full flex items-center gap-2 rounded bg-slate-950/90 hover:bg-slate-900 border ${
              isTurn
                ? 'border-sky-400 ring-1 ring-sky-400'
                : canLevel
                ? 'border-fuchsia-400 ring-1 ring-fuchsia-400/60'
                : ch.isCompanion
                ? 'border-cyan-500/60 hover:border-cyan-300'
                : 'border-slate-800 hover:border-amber-400/80'
            } p-1.5 transition cursor-pointer">
              <div class="w-9 h-9 rounded overflow-hidden shrink-0 border ${
                canLevel ? 'border-fuchsia-400' : 'border-amber-400/40'
              }">
                ${renderCharacterPortraitSvg(ch)}
              </div>
              <div class="min-w-0 flex-1 text-[10px] font-mono">
                <div class="flex items-center gap-1">
                  ${csTag ? `<span class="px-1 rounded text-[8px] font-black shrink-0 ${isTurn ? 'bg-amber-400 text-slate-950' : 'bg-sky-900/90 text-sky-200 border border-sky-500/40'}">${csTag}</span>` : ''}
                  <span class="font-bold ${canLevel ? 'text-fuchsia-300' : 'text-amber-200'} truncate">${ch.name}</span>
                  ${canLevel ? '<span class="px-1 rounded bg-fuchsia-500/25 text-fuchsia-200 text-[8px] font-bold shrink-0">LVL</span>' : ''}
                  ${ch.isCompanion ? '<span class="px-1 rounded bg-cyan-500/20 text-cyan-300 text-[8px] font-bold shrink-0">ALLY</span>' : ''}
                  ${isStashed ? '<span class="px-1 rounded bg-rose-500/25 text-rose-300 text-[8px] font-bold shrink-0">LOCKED</span>' : ''}
                </div>
                <div class="flex items-center justify-between text-emerald-400">
                  <span>HP ${ch.hpCurrent}/${ch.hpMax}</span>
                  <span class="text-sky-300">AC ${acVal}</span>
                </div>
                <div class="text-slate-400">${ch.status}</div>
              </div>
            </button>
          `;
        })
        .join('');
      pGrid.querySelectorAll<HTMLButtonElement>('[data-inspect-char]').forEach((btn) => {
        const uid = btn.dataset.partyUid;
        if (inIsoCombat && uid) {
          btn.addEventListener('pointerenter', () => {
            this.hoveredCombatUnitUid = uid;
          });
          btn.addEventListener('pointerleave', () => {
            if (this.hoveredCombatUnitUid === uid) this.hoveredCombatUnitUid = null;
          });
        }
        btn.addEventListener('click', () => {
          if (
            inIsoCombat &&
            uid &&
            (this.combatTargetMode?.kind === 'medic' || this.combatTargetMode?.kind === 'use')
          ) {
            this.executeCombatTargetAction(uid);
            return;
          }
          this.openGearModal(Number(btn.dataset.inspectChar));
        });
      });
    }

    // 3. Mode-specific Controls & Telemetry
    const controls = this.root.querySelector('#mode-controls');
    const telem = this.root.querySelector('#mode-telemetry');
    if (!controls || !telem) return;

    if (this.mode === 'explore_3d' && this.hubLocation !== 'explore_3d') {
      telem.innerHTML = `
        <div class="text-amber-300 font-bold uppercase">${this.getCurrentLocationLabel()}</div>
        <div class="text-sky-300 text-[11px]">${mission.actLabel}</div>
        <div class="text-emerald-300 text-[11px]">${mission.title}</div>
        <div class="text-slate-400 text-[10px]">Combats Won: ${this.campaignFlags.totalCombatsWon} • Intel: ${mission.intelCount}/3</div>
      `;
      controls.innerHTML = `
        <div class="text-slate-300 text-[11px] truncate">${mission.guidance}</div>
      `;
    } else if (this.mode === 'explore_3d') {
      const dirs = ['NORTH', 'EAST', 'SOUTH', 'WEST'];
      const dirArrows = ['▲', '▶', '▼', '◀'];
      const sectorSeqs = getSectorPictureSequences(this.bundle, this.exploration.sector.eclKey);
      const sectorEncs = getSectorEncounters(this.bundle, this.exploration.sector.eclKey);
      const sectorObj = SECTOR_OBJECTIVES[this.exploration.sector.eclKey];
      const nearbyObj = this.getNearbySectorObjective();
      const returnHub = this.getSectorReturnHub(this.exploration.sector.eclKey);
      const objDist = sectorObj
        ? Math.abs(this.exploration.x - sectorObj.x) + Math.abs(this.exploration.y - sectorObj.y)
        : null;
      const sectorPasscode = SECTOR_PASSCODE_TERMINALS[this.exploration.sector.eclKey];
      const hasUnsolvedPasscode = Boolean(
        sectorPasscode && !this.solvedPasscodes.includes(sectorPasscode.id)
      );
      telem.innerHTML = `
        <div class="text-amber-300 font-bold leading-snug">${this.exploration.sector.label}</div>
        <div class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-amber-400/15 border border-amber-400/50 text-amber-200 font-bold text-[11px]">
          <span class="text-amber-300">${dirArrows[this.exploration.facing]}</span>
          <span>FACING ${dirs[this.exploration.facing]}</span>
        </div>
        <div class="text-slate-300 text-[11px]">Coords: (${this.exploration.x}, ${this.exploration.y})${
          activeFloorPart
            ? ` • <span class="text-amber-300 font-bold">${this.getActiveFloorBannerLabel() ?? activeFloorPart.getRegionMeta(activeFloorReg).label}</span>`
            : ''
        }${
          this.vmActiveCountdown
            ? ` • <span class="${this.vmActiveCountdown.urgent ? 'text-rose-400 animate-pulse' : 'text-amber-300'} font-black">${this.vmActiveCountdown.label} ${this.vmActiveCountdown.steps}</span>`
            : this.exploration.sector.eclKey === 'ECL6_B98' && this.coreReactorCountdown !== null
            ? ` • <span class="${this.coreReactorCountdown <= 10 ? 'text-rose-400 animate-pulse' : 'text-amber-300'} font-black">☢ CORE ${this.coreReactorCountdown}</span>`
            : this.exploration.sector.eclKey === 'ECL2_B35' && this.psycheCountdown !== null
            ? ` • <span class="${this.psycheCountdown <= 10 ? 'text-rose-400 animate-pulse' : 'text-amber-300'} font-black">💥 BLAST ${this.psycheCountdown}</span>`
            : ''
        } • ${this.exploration.sector.isZeroG ? '<span class="text-rose-300">ZERO-G</span>' : '<span class="text-emerald-300">1G</span>'}</div>
        <div class="text-sky-300/90 text-[10px]">${formatGameClock(this.gameClock)}${this.searchMode ? ' • <span class="text-emerald-300 font-bold">SEARCHING</span>' : ''}</div>
        ${
          devOn && sectorObj
            ? `<div class="text-emerald-300 text-[11px] font-bold">◆ DEV OBJ (${sectorObj.x},${sectorObj.y}) • ${objDist} tiles</div>
               <div class="text-slate-300 text-[10px] truncate">${sectorObj.label}</div>`
            : ''
        }
      `;
      controls.innerHTML = `
        <div class="flex items-center gap-1.5">
          <button id="ctl-tl" type="button" class="px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-600 cursor-pointer">↺ [A]</button>
          <button id="ctl-fwd" type="button" class="px-3 py-1.5 rounded bg-sky-600 hover:bg-sky-500 text-slate-950 font-bold cursor-pointer">↑ STEP [W]</button>
          <button id="ctl-bk" type="button" class="px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-600 cursor-pointer">↓ [S]</button>
          <button id="ctl-tr" type="button" class="px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-600 cursor-pointer">↻ [D]</button>
          <button id="ctl-search" type="button" class="px-2.5 py-1.5 rounded border cursor-pointer ${
            this.searchMode
              ? 'bg-emerald-400 text-slate-950 border-emerald-300 font-bold'
              : 'bg-slate-800 hover:bg-slate-700 border-emerald-500/50 text-emerald-200'
          }">${this.searchMode ? '🔍 SEARCH: ON [X]' : '🔍 SEARCH [X]'}</button>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          ${
            devOn && nearbyObj
              ? `<button id="ctl-trigger-obj" type="button" class="px-3.5 py-1.5 rounded bg-emerald-400 hover:bg-emerald-300 text-slate-950 font-black tracking-wide shadow-lg shadow-emerald-500/30 animate-pulse cursor-pointer">★ ${nearbyObj.actionButtonLabel} [DEV]</button>`
              : ''
          }
          ${
            devOn && returnHub
              ? `<button id="ctl-return-hub" type="button" class="px-2.5 py-1.5 rounded bg-slate-800 hover:bg-slate-700 border border-sky-400/50 text-sky-200 cursor-pointer">↑ RETURN TO ${returnHub === 'salvation_hub' ? 'SALVATION' : returnHub === 'mars_overland' ? 'MARS MAP' : returnHub === 'venus_overland' ? 'VENUS MAP' : 'ORBIT'} [DEV]</button>`
              : ''
          }
          ${
            devOn && hasUnsolvedPasscode && sectorPasscode
              ? `<button id="ctl-passcode" type="button" class="px-2.5 py-1.5 rounded bg-cyan-500/25 hover:bg-cyan-400 hover:text-slate-950 border border-cyan-400 text-cyan-200 font-bold cursor-pointer">⌨ PASSCODE [DEV]</button>`
              : ''
          }
          ${
            this.exploration.sector.eclKey === 'ECL6_B99'
              ? `<button id="ctl-spaceport-mall" type="button" class="px-2.5 py-1.5 rounded bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold cursor-pointer">🏬 SPACEPORT DISTRICTS</button>
                 <button id="ctl-bank-luna" type="button" class="px-2.5 py-1.5 rounded bg-cyan-500/25 hover:bg-cyan-400 hover:text-slate-950 border border-cyan-400 text-cyan-200 font-bold cursor-pointer">🏦 BANK OF LUNA</button>`
              : ''
          }
          ${
            devOn &&
            (this.exploration.sector.eclKey === 'ECL2_B32' ||
              this.exploration.sector.eclKey === 'ECL3_B50' ||
              this.exploration.sector.eclKey === 'ECL4_B66')
              ? `<button id="ctl-solo-duel" type="button" class="px-2.5 py-1.5 rounded bg-rose-900/80 hover:bg-rose-800 border border-rose-400/70 text-rose-100 font-bold cursor-pointer">⚔ SOLO DUEL [DEV]</button>`
              : ''
          }
          ${
            devOn && isPartyGearConfiscated(this.party)
              ? `<button id="ctl-recover-stash" type="button" class="px-2.5 py-1.5 rounded bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold cursor-pointer">🔓 RECOVER STASH [DEV]</button>`
              : ''
          }
          ${
            devOn && sectorEncs.length > 0
              ? `<select id="ctl-enc-sel" aria-label="Corridor Sprite Encounters" class="rounded bg-slate-950 border border-rose-400/60 px-2 py-1.5 text-rose-200 max-w-[200px]">
                  <option value="">SPRIT ENCOUNTERS (${sectorEncs.length})...</option>
                  ${sectorEncs
                    .map((enc) => {
                      const mode =
                        enc.advance_steps > 0
                          ? `ADV×${enc.advance_steps}`
                          : enc.max_dist === 0
                          ? 'CLOSE'
                          : `HOLD D${enc.max_dist ?? 0}`;
                      const picTag = enc.closeup_pic_key ? `→${enc.closeup_pic_key.split('#')[1]}` : '';
                      return `<option value="${enc.id}">${enc.sprite_key} [${mode}${picTag}]</option>`;
                    })
                    .join('')}
                </select>`
              : ''
          }
          ${
            devOn && sectorSeqs.length > 0
              ? `<select id="ctl-beat-sel" aria-label="Sector Dialogue Beats" class="rounded bg-slate-950 border border-amber-400/60 px-2 py-1.5 text-amber-200 max-w-[200px]">
                  <option value="">SECTOR BEATS (${sectorSeqs.length})...</option>
                  ${sectorSeqs
                    .map(
                      (s) =>
                        `<option value="${s.id}">${s.picture_key} [${s.picture_kind.toUpperCase()} • ${s.line_count}L]</option>`
                    )
                    .join('')}
                </select>`
              : ''
          }
          ${
            devOn
              ? `<button id="ctl-ambush" type="button" class="px-3 py-1.5 rounded bg-rose-900/80 hover:bg-rose-800 border border-rose-500/60 text-rose-100 cursor-pointer">ENGAGE ISO COMBAT</button>
                 <button id="ctl-space" type="button" class="px-3 py-1.5 rounded bg-indigo-900/80 hover:bg-indigo-800 border border-sky-400/60 text-sky-100 cursor-pointer">LAUNCH TO ORBIT</button>`
              : ''
          }
        </div>
      `;
      controls.querySelector('#ctl-tl')?.addEventListener('click', () => this.handleExploreTurn(-1));
      controls.querySelector('#ctl-tr')?.addEventListener('click', () => this.handleExploreTurn(1));
      controls.querySelector('#ctl-fwd')?.addEventListener('click', () => this.handleExploreMove(true));
      controls.querySelector('#ctl-bk')?.addEventListener('click', () => this.handleExploreMove(false));
      controls.querySelector('#ctl-search')?.addEventListener('click', () => this.toggleSearchMode());
      controls.querySelector('#ctl-trigger-obj')?.addEventListener('click', () => {
        if (nearbyObj) this.triggerSectorObjective(nearbyObj);
      });
      controls.querySelector('#ctl-return-hub')?.addEventListener('click', () => {
        if (returnHub) this.openHub(returnHub);
      });
      controls.querySelector('#ctl-psyche-bomb')?.addEventListener('click', () => {
        this.promptPsycheExplosivesTimer();
      });
      controls.querySelector('#ctl-psyche-airlock')?.addEventListener('click', () => {
        this.promptPsycheAirlockRetreat();
      });
      controls.querySelector('#ctl-bank-luna')?.addEventListener('click', () => {
        this.openSpaceportBankModal('ORBITAL SPACEPORT (SECTOR 6-99)');
      });
      controls.querySelector('#ctl-enc-sel')?.addEventListener('change', (e) => {
        const sel = e.target as HTMLSelectElement;
        const enc = sectorEncs.find((item) => item.id === sel.value);
        sel.value = '';
        if (enc) {
          const stepsAhead = countStepsAhead(
            this.exploration.geo,
            this.exploration.x,
            this.exploration.y,
            this.exploration.facing
          );
          const desiredDist =
            enc.advance_steps > 0
              ? Math.max(1, Math.min(2, enc.max_dist ?? 2))
              : Math.min(2, Math.min(enc.max_dist ?? 0, Math.max(stepsAhead, enc.max_dist ?? 0)));
          this.appendLog(
            `SPRITE_START ${enc.id}: ${enc.sprite_key} (dist=${desiredDist}, adv=${enc.advance_steps}, pic=${enc.closeup_pic_key ?? '255'})`,
            'hazard'
          );
          this.playDungeonEncounterBeat(enc, desiredDist, enc.advance_steps, false);
        }
      });
      controls.querySelector('#ctl-beat-sel')?.addEventListener('change', (e) => {
        const sel = e.target as HTMLSelectElement;
        const beat = buildBeatFromPictureSequence(this.bundle, sel.value);
        sel.value = '';
        if (beat) {
          this.dialogueOverlay.showBeat(beat, (cs) => {
            this.cutscenePlayer.playCutscene(cs, this.party, this.bundle.rules);
          });
        }
      });
      controls.querySelector('#ctl-passcode')?.addEventListener('click', () => {
        if (!sectorPasscode) return;
        openPasscodeDialog(sectorPasscode, {
          onSuccess: () => {
            if (!this.solvedPasscodes.includes(sectorPasscode.id)) {
              this.solvedPasscodes.push(sectorPasscode.id);
              divvyCredits(this.party, sectorPasscode.rewardCredits);
              const xpShare = Math.floor(sectorPasscode.rewardXp / Math.max(1, this.party.length));
              for (const ch of this.party) if (ch.status !== 'Dead') ch.xp += xpShare;
              if (sectorPasscode.unlockLogbookId) {
                this.unlockAndAnnounceLogbook([sectorPasscode.unlockLogbookId]);
              }
              this.playNarratorCallout('sys_ok_hack');
              this.appendLog(
                `PASSCODE ACCEPTED (${sectorPasscode.title}): +${sectorPasscode.rewardXp} XP, +${sectorPasscode.rewardCredits} CR!`,
                'victory'
              );
              this.showToast(`Passcode accepted! +${sectorPasscode.rewardXp} XP, +${sectorPasscode.rewardCredits} CR`);
              this.refreshHud();
            }
          },
          onFail: () => {
            this.playNarratorCallout('sys_fail_alarm');
            this.appendLog(`PASSCODE REJECTED at ${sectorPasscode.title} — security alert logged!`, 'hazard');
            this.showToast('Passcode rejected — check hint or try again!');
          },
        });
      });
      controls.querySelector('#ctl-spaceport-mall')?.addEventListener('click', () => {
        this.openSpaceportDistrictsModal();
      });
      controls.querySelector('#ctl-solo-duel')?.addEventListener('click', () => {
        const duelOpponent = this.getSectorDefaultMonsters().slice(0, 1);
        openSoloChampionDialog(
          this.party,
          this.bundle.rules,
          `${this.exploration.sector.label} // 1-ON-1 CHAMPION DUEL`,
          (champ) => {
            this.appendLog(`COMBAT_SOLO: ${champ.name} enters the 1-on-1 duel arena!`, 'victory');
            this.startCombatWithMonsters(duelOpponent, { soloChampionUid: champ.uid, startDistance: 1 });
          }
        );
      });
      controls.querySelector('#ctl-recover-stash')?.addEventListener('click', () => {
        const restored = restorePartyGear(this.party);
        this.refreshHud();
        openCaptureStashDialog('recover', restored, `${this.exploration.sector.label} // GEAR LOCKER`, () => {
          this.appendLog(`Recovered ${restored} confiscated items from security locker!`, 'victory');
          this.refreshHud();
        });
      });
      controls.querySelector('#ctl-ambush')?.addEventListener('click', () => this.switchMode('combat_iso'));
      controls.querySelector('#ctl-space')?.addEventListener('click', () => this.switchMode('space_combat'));
    } else if (this.mode === 'combat_iso' && this.combat) {
      const act = this.combat.combatants[this.combat.turnIndex];
      const isPlayerTurn = Boolean(
        act && act.character.side === 0 && act.playerControlled !== false && this.combat.outcome === 'ongoing'
      );
      const actWeapons: Array<{ invIndex: number; item: (typeof act.character.inventory)[number] }> = [];
      if (act) {
        act.character.inventory.forEach((it, invIndex) => {
          const def = this.bundle.items.itemTypes[it.itemType];
          if (def && def.slot === 0 && def.weaponClassOrArmor !== 8) {
            actWeapons.push({ invIndex, item: it });
          }
        });
      }
      const readiedWpnEntry = actWeapons.find((w) => w.item.readied) ?? null;
      const readiedWpn = readiedWpnEntry?.item ?? null;
      const wpnRange = act ? getWeaponRange(act.character, this.bundle.items) : 1;
      const livingEnemiesList = this.combat.combatants.filter(
        (c) => c.character.side === 1 && !c.hasFled && isUnitActive(c.character)
      );
      const livingEnemies = livingEnemiesList.length;
      const callsigns = getCombatantCallsignMap(this.combat);
      const activeCallsign = act ? (callsigns.get(act.character.uid) ?? '') : '';
      telem.innerHTML = `
        <div class="flex items-center justify-between gap-2">
          <span class="text-emerald-300 font-bold">MODE 3: TACTICAL COMBAT R${this.combat.round}</span>
          <span class="text-[10px] text-rose-300 font-bold">${livingEnemies} HOSTILE${livingEnemies === 1 ? '' : 'S'}</span>
        </div>
        <div class="text-amber-200 font-bold">Turn: ${activeCallsign ? `[${activeCallsign}] ` : ''}${act?.character.name ?? '-'} ${
          act?.character.side === 1
            ? '<span class="text-rose-400">(HOSTILE)</span>'
            : act?.ledByName
              ? `<span class="text-emerald-300">(ALLY • LED BY ${act.ledByName})</span>`
              : act?.playerControlled === false
                ? '<span class="text-cyan-300">(ALLIED AI)</span>'
                : '<span class="text-sky-300">(SQUAD)</span>'
        }</div>
        <div class="text-slate-300">Wpn: <span class="text-sky-300">${readiedWpn?.name ?? 'Unarmed'}</span> (RNG ${wpnRange}${readiedWpn?.ammoClip ? `, ${readiedWpn.quantity} rds` : ''}) • MP: ${act?.mpRemaining ?? 0} • ROF: ${act?.attacksRemaining ?? 0}</div>
      `;

      // Populate Initiative Order Strip + Interactive Hostiles Tracker in right HUD
      if (combatTracker) {
        const orderedActive: typeof this.combat.combatants = [];
        const totalC = this.combat.combatants.length;
        for (let offset = 0; offset < totalC && orderedActive.length < 7; offset++) {
          const idx = (this.combat.turnIndex + offset) % totalC;
          const u = this.combat.combatants[idx];
          if (u && !u.hasFled && isUnitActive(u.character)) {
            orderedActive.push(u);
          }
        }
        const initHtml = orderedActive
          .map((u, idx) => {
            const cs = callsigns.get(u.character.uid) ?? '?';
            const isCurr = idx === 0;
            const isHostile = u.character.side === 1;
            const isAlly = u.character.side === 0 && Boolean(u.character.isCompanion || u.character.isNpc);
            const cls = isCurr
              ? 'bg-amber-400 text-slate-950 border-amber-300 font-black'
              : isHostile
                ? 'bg-rose-950/90 text-rose-200 border-rose-500/60'
                : isAlly
                  ? 'bg-cyan-950/90 text-cyan-200 border-cyan-500/60'
                  : 'bg-sky-950/90 text-sky-200 border-sky-500/60';
            return `<span title="${u.character.name}" class="px-1.5 py-0.5 rounded border text-[10px] font-mono ${cls}">${cs}</span>`;
          })
          .join('<span class="text-slate-600 text-[9px]">›</span>');

        const sortedHostiles = [...livingEnemiesList].sort((a, b) => {
          const ca = callsigns.get(a.character.uid) ?? '';
          const cb = callsigns.get(b.character.uid) ?? '';
          const na = Number.parseInt(ca.replace(/\D+/g, ''), 10) || 0;
          const nb = Number.parseInt(cb.replace(/\D+/g, ''), 10) || 0;
          return na - nb;
        });

        const hostilesHtml =
          sortedHostiles.length === 0
            ? `<div class="text-[10px] font-mono text-emerald-300/90 px-2 py-1.5">No active hostiles remaining.</div>`
            : sortedHostiles
                .map((enemy) => {
                  const cs = callsigns.get(enemy.character.uid) ?? 'E?';
                  const hpPct = Math.max(
                    0,
                    Math.min(100, Math.round((enemy.character.hpCurrent / Math.max(1, enemy.character.hpMax)) * 100))
                  );
                  const barCol = hpPct > 50 ? 'bg-emerald-400' : hpPct > 25 ? 'bg-amber-400' : 'bg-rose-500';
                  const ac = 60 - computeDerivedAC(this.bundle.rules, this.bundle.items, enemy.character, false);
                  const debuffs = getActiveDebuffBadges(enemy.character);
                  const isSel = this.selectedEnemyUid === enemy.character.uid;
                  const pv =
                    isPlayerTurn && act
                      ? previewAttack(this.bundle.rules, this.bundle.items, this.combat!, act, enemy)
                      : null;
                  const statusRight = pv
                    ? pv.canAttack
                      ? `<button data-hostile-fire="${enemy.character.uid}" type="button" title="Fire at ${enemy.character.name}" class="shrink-0 px-1.5 py-0.5 rounded bg-rose-600 hover:bg-rose-500 text-white font-bold text-[10px] cursor-pointer">🎯 ${pv.hitChancePct}%</button>`
                      : pv.reason === 'los_blocked'
                        ? `<span class="shrink-0 px-1 py-0.5 rounded bg-amber-950/90 border border-amber-500/40 text-amber-300 text-[9px]">LOS</span>`
                        : pv.reason === 'out_of_range'
                          ? `<span class="shrink-0 px-1 py-0.5 rounded bg-slate-800 text-slate-400 text-[9px]">R${pv.distance}</span>`
                          : pv.reason === 'no_ammo'
                            ? `<span class="shrink-0 px-1 py-0.5 rounded bg-rose-950 text-rose-300 text-[9px]">AMMO</span>`
                            : ''
                    : '';
                  const debuffHtml =
                    debuffs.length > 0
                      ? `<span class="text-[9px] text-amber-300 font-bold truncate">${debuffs.map((d) => d.label).join(' ')}</span>`
                      : '';
                  return `
                    <div data-hostile-row="${enemy.character.uid}" class="flex items-center gap-1.5 rounded px-1.5 py-1 border transition cursor-pointer ${
                      isSel
                        ? 'bg-rose-950/60 border-amber-300 ring-1 ring-amber-300/60'
                        : 'bg-slate-950/90 hover:bg-slate-900 border-slate-800 hover:border-rose-400/70'
                    }">
                      <span class="shrink-0 px-1.5 py-0.5 rounded text-[10px] font-mono font-black ${
                        isSel ? 'bg-amber-400 text-slate-950' : 'bg-rose-900/80 text-rose-200 border border-rose-500/50'
                      }">${cs}</span>
                      <div class="min-w-0 flex-1 font-mono">
                        <div class="flex items-center justify-between gap-1 text-[10px]">
                          <span class="font-bold text-rose-100 truncate">${enemy.character.name}</span>
                          <span class="shrink-0 text-[9px] text-slate-400">HP ${enemy.character.hpCurrent}/${enemy.character.hpMax} • AC ${ac}</span>
                        </div>
                        <div class="flex items-center gap-1.5 mt-0.5">
                          <div class="flex-1 h-1.5 rounded-full bg-slate-800 overflow-hidden">
                            <div class="h-full ${barCol}" style="width:${hpPct}%"></div>
                          </div>
                          ${debuffHtml}
                        </div>
                      </div>
                      ${statusRight}
                    </div>
                  `;
                })
                .join('');

        combatTracker.innerHTML = `
          <div class="rounded bg-slate-950/85 border border-slate-800 px-2 py-1.5">
            <div class="flex items-center justify-between text-[9px] font-mono text-amber-300/90 uppercase tracking-wider mb-1">
              <span>TURN ORDER</span>
              <span class="text-slate-400">HOVER/CLICK TO FOCUS</span>
            </div>
            <div class="flex flex-wrap items-center gap-1">${initHtml}</div>
          </div>
          <div class="rounded bg-slate-950/85 border border-rose-500/35 p-1.5 space-y-1">
            <div class="flex items-center justify-between text-[10px] font-mono font-bold text-rose-300 uppercase tracking-wider px-0.5">
              <span>HOSTILES (${sortedHostiles.length})</span>
              <span class="text-[9px] font-normal text-slate-400">CLICK = FOCUS • 🎯 = FIRE</span>
            </div>
            <div class="space-y-1 max-h-[168px] overflow-y-auto pr-0.5">${hostilesHtml}</div>
          </div>
        `;

        combatTracker.querySelectorAll<HTMLElement>('[data-hostile-row]').forEach((row) => {
          const uid = row.dataset.hostileRow;
          if (!uid) return;
          row.addEventListener('pointerenter', () => {
            this.hoveredCombatUnitUid = uid;
          });
          row.addEventListener('pointerleave', () => {
            if (this.hoveredCombatUnitUid === uid) this.hoveredCombatUnitUid = null;
          });
          row.addEventListener('click', () => {
            if (!this.combat) return;
            const target = this.combat.combatants.find((c) => c.character.uid === uid);
            if (!target) return;
            if (this.combatTargetMode?.kind === 'intimidate') {
              this.executeCombatTargetAction(uid);
              return;
            }
            const wasSelected = this.selectedEnemyUid === uid;
            this.selectedEnemyUid = uid;
            this.isoRenderer?.centerOnUnit(target.x, target.y, false);
            if (wasSelected && isPlayerTurn && !this.autoQuickCombat && act) {
              const pv = previewAttack(this.bundle.rules, this.bundle.items, this.combat, act, target);
              if (pv.canAttack) {
                this.fireAtSelectedOrNearestEnemy();
                return;
              }
            }
            this.refreshHud();
          });
        });

        combatTracker.onpointerleave = () => {
          this.hoveredCombatUnitUid = null;
        };

        combatTracker.querySelectorAll<HTMLButtonElement>('[data-hostile-fire]').forEach((btn) => {
          const uid = btn.dataset.hostileFire;
          if (!uid) return;
          btn.addEventListener('click', (ev) => {
            ev.stopPropagation();
            if (!this.combat || !isPlayerTurn || this.autoQuickCombat) return;
            const target = this.combat.combatants.find((c) => c.character.uid === uid);
            if (!target) return;
            this.hoveredCombatUnitUid = null;
            this.selectedEnemyUid = uid;
            this.isoRenderer?.centerOnUnit(target.x, target.y, false);
            this.fireAtSelectedOrNearestEnemy();
          });
        });
      }
      const canMedicNow = Boolean(
        act && isPlayerTurn && canPerformCombatMedic(this.bundle.rules, act) && getAdjacentHealTargets(this.combat, act).length > 0
      );
      const consumables = act && isPlayerTurn ? getUsableConsumables(this.bundle.items, act.character) : [];
      const selectedConsumable =
        consumables.find((c) => c.invIndex === this.selectedCombatConsumableInvIdx) ?? consumables[0] ?? null;
      if (selectedConsumable) {
        this.selectedCombatConsumableInvIdx = selectedConsumable.invIndex;
      }
      const canUseConsumableNow = Boolean(
        act &&
          isPlayerTurn &&
          selectedConsumable &&
          getConsumableValidTargets(this.combat, act, selectedConsumable.kind).length > 0
      );
      const isJetpackOn = Boolean(act && act.character.status === 'UsingJetpack');
      const hasJetpackGear = Boolean(
        act &&
          act.character.inventory.some(
            (it) => it.itemType === 30 || it.name.toLowerCase().includes('jetpack')
          )
      );
      const adjIntimidateTargets =
        act && isPlayerTurn ? getAdjacentIntimidateTargets(this.combat, act) : [];
      const canIntimidateNow = adjIntimidateTargets.length > 0;
      const canSwitchWeaponNow = Boolean(isPlayerTurn && act && act.attacksRemaining > 0 && !this.autoQuickCombat);
      const gCounts: Record<GrenadeKind, number> = {
        frag: act ? getGrenadeInventoryCount(this.bundle.items, act.character, 'frag') : 0,
        chaff: act ? getGrenadeInventoryCount(this.bundle.items, act.character, 'chaff') : 0,
        mist: act ? getGrenadeInventoryCount(this.bundle.items, act.character, 'mist') : 0,
        gas: act ? getGrenadeInventoryCount(this.bundle.items, act.character, 'gas') : 0,
        dazzle: act ? getGrenadeInventoryCount(this.bundle.items, act.character, 'dazzle') : 0,
        stun: act ? getGrenadeInventoryCount(this.bundle.items, act.character, 'stun') : 0,
      };
      controls.innerHTML = `
        <div class="flex flex-wrap items-center gap-1.5">
          <button id="cbt-fire" type="button" ${!isPlayerTurn || this.autoQuickCombat ? 'disabled' : ''} class="px-3 py-1.5 rounded bg-rose-600 hover:bg-rose-500 disabled:opacity-40 text-white font-bold cursor-pointer">🎯 FIRE [T]</button>
          ${
            actWeapons.length > 0 && isPlayerTurn
              ? `<select id="cbt-wpn-sel" aria-label="Ready Weapon" ${!canSwitchWeaponNow ? 'disabled' : ''} title="${canSwitchWeaponNow ? "Switch readied weapon (OG rule: uses this turn's attack action)" : 'No combat action left this turn to switch weapons'}" class="rounded bg-slate-950 border border-sky-400/60 px-2 py-1 text-sky-200 disabled:opacity-45 cursor-pointer">
                  <option value="-1" ${!readiedWpnEntry ? 'selected' : ''}>Unarmed (R1)</option>
                  ${actWeapons
                    .map((w) => {
                      const r = this.bundle.items.itemTypes[w.item.itemType]?.range || 1;
                      const ammoLbl = w.item.ammoClip ? ` • ${w.item.quantity}r` : '';
                      return `<option value="${w.invIndex}" ${w === readiedWpnEntry ? 'selected' : ''}>${w.item.name} (R${r}${ammoLbl})</option>`;
                    })
                    .join('')}
                </select>`
              : ''
          }
          <button id="cbt-medic" type="button" ${(!canMedicNow && this.combatTargetMode?.kind !== 'medic') || this.autoQuickCombat ? 'disabled' : ''} title="Select an adjacent Dying or Stunned/Dizzy ally to Aid [M]" class="px-2.5 py-1.5 rounded border disabled:opacity-40 cursor-pointer ${this.combatTargetMode?.kind === 'medic' ? 'bg-amber-300 text-slate-950 border-amber-200 font-black ring-2 ring-cyan-300' : canMedicNow ? 'bg-cyan-400 text-slate-950 border-cyan-300 font-bold' : 'bg-slate-800 border-cyan-500/40 text-cyan-200'}">✚ MEDIC [M]</button>
          ${
            consumables.length > 1 && isPlayerTurn
              ? `<select id="cbt-item-sel" aria-label="Select Consumable" ${this.autoQuickCombat ? 'disabled' : ''} class="rounded bg-slate-950 border border-emerald-400/60 px-1.5 py-1 text-emerald-200 cursor-pointer">
                  ${consumables
                    .map((c) => `<option value="${c.invIndex}" ${c.invIndex === selectedConsumable?.invIndex ? 'selected' : ''}>${c.item.name} (${c.item.quantity})</option>`)
                    .join('')}
                </select>`
              : ''
          }
          <button id="cbt-use" type="button" ${(!canUseConsumableNow && this.combatTargetMode?.kind !== 'use') || !isPlayerTurn || this.autoQuickCombat ? 'disabled' : ''} title="${selectedConsumable ? (canUseConsumableNow ? `Target an adjacent Poisoned ally to administer ${selectedConsumable.item.name} [U]` : `Carrying ${selectedConsumable.item.name} — move adjacent to a Poisoned ally to use`) : 'No Poison Antidotes carried'}" class="px-2.5 py-1.5 rounded border disabled:opacity-40 cursor-pointer ${this.combatTargetMode?.kind === 'use' ? 'bg-emerald-300 text-slate-950 border-emerald-200 font-black ring-2 ring-amber-300' : canUseConsumableNow ? 'bg-emerald-500/25 hover:bg-emerald-500/40 border-emerald-300 text-emerald-200 font-bold' : 'bg-slate-800 hover:bg-slate-700 border-emerald-400/40 text-emerald-200/80'}">🧪 ${selectedConsumable ? `ANTIDOTE (${selectedConsumable.item.quantity}) [U]` : 'USE [U]'}</button>
          <button id="cbt-intimidate" type="button" ${(!canIntimidateNow && this.combatTargetMode?.kind !== 'intimidate') || this.autoQuickCombat ? 'disabled' : ''} title="Select an adjacent (1-tile) hostile to Intimidate" class="px-2 py-1.5 rounded border disabled:opacity-40 cursor-pointer ${this.combatTargetMode?.kind === 'intimidate' ? 'bg-rose-400 text-slate-950 border-amber-200 font-black ring-2 ring-amber-300' : canIntimidateNow ? 'bg-rose-600/35 hover:bg-rose-600/55 border-rose-400 text-rose-100 font-bold' : 'bg-slate-800 border-rose-400/40 text-rose-200'}">💢 INTIM</button>
          <button id="cbt-sprint" type="button" ${!isPlayerTurn || this.autoQuickCombat ? 'disabled' : ''} class="px-2 py-1.5 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-40 border border-slate-600 text-slate-200 cursor-pointer">SPRINT [P]</button>
          <button id="cbt-delay" type="button" ${!isPlayerTurn || this.autoQuickCombat ? 'disabled' : ''} class="px-2 py-1.5 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-40 border border-slate-600 text-slate-200 cursor-pointer">WAIT [L]</button>
          ${
            this.combat.isZeroG || hasJetpackGear
              ? `<button id="cbt-jetpack" type="button" ${!isPlayerTurn || this.autoQuickCombat ? 'disabled' : ''} class="px-2 py-1.5 rounded border disabled:opacity-40 cursor-pointer ${isJetpackOn ? 'bg-sky-400 text-slate-950 border-sky-300 font-bold' : 'bg-slate-800 border-sky-400/50 text-sky-200'}">🚀 JET [J]</button>`
              : ''
          }
          <button id="cbt-dodge" type="button" ${!isPlayerTurn || this.autoQuickCombat ? 'disabled' : ''} class="px-2 py-1.5 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-40 border border-sky-400/50 text-sky-200 cursor-pointer">DODGE [D]</button>
          <button id="cbt-guard" type="button" ${!isPlayerTurn || this.autoQuickCombat ? 'disabled' : ''} class="px-2 py-1.5 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-40 border border-amber-400/50 text-amber-200 cursor-pointer">GUARD [G]</button>
          <button id="cbt-frag" type="button" ${!isPlayerTurn || this.autoQuickCombat || gCounts.frag <= 0 ? 'disabled' : ''} class="px-2 py-1.5 rounded border disabled:opacity-35 cursor-pointer ${this.grenadeMode === 'frag' ? 'bg-amber-400 text-slate-950 font-bold' : 'bg-slate-800 border-amber-400/50 text-amber-200'}">FRAG (${gCounts.frag})</button>
          <button id="cbt-chaff" type="button" ${!isPlayerTurn || this.autoQuickCombat || gCounts.chaff <= 0 ? 'disabled' : ''} class="px-2 py-1.5 rounded border disabled:opacity-35 cursor-pointer ${this.grenadeMode === 'chaff' ? 'bg-amber-400 text-slate-950 font-bold' : 'bg-slate-800 border-sky-400/50 text-sky-200'}">CHAFF (${gCounts.chaff})</button>
          <button id="cbt-mist" type="button" ${!isPlayerTurn || this.autoQuickCombat || gCounts.mist <= 0 ? 'disabled' : ''} class="px-2 py-1.5 rounded border disabled:opacity-35 cursor-pointer ${this.grenadeMode === 'mist' ? 'bg-amber-400 text-slate-950 font-bold' : 'bg-slate-800 border-sky-400/50 text-sky-200'}">MIST (${gCounts.mist})</button>
          <button id="cbt-gas" type="button" ${!isPlayerTurn || this.autoQuickCombat || gCounts.gas <= 0 ? 'disabled' : ''} class="px-2 py-1.5 rounded border disabled:opacity-35 cursor-pointer ${this.grenadeMode === 'gas' ? 'bg-emerald-400 text-slate-950 font-bold' : 'bg-slate-800 border-emerald-400/50 text-emerald-200'}">GAS (${gCounts.gas})</button>
          <button id="cbt-dazzle" type="button" ${!isPlayerTurn || this.autoQuickCombat || gCounts.dazzle <= 0 ? 'disabled' : ''} class="px-2 py-1.5 rounded border disabled:opacity-35 cursor-pointer ${this.grenadeMode === 'dazzle' ? 'bg-yellow-300 text-slate-950 font-bold' : 'bg-slate-800 border-yellow-400/50 text-yellow-200'}">DAZZLE (${gCounts.dazzle})</button>
          <button id="cbt-stun" type="button" ${!isPlayerTurn || this.autoQuickCombat || gCounts.stun <= 0 ? 'disabled' : ''} class="px-2 py-1.5 rounded border disabled:opacity-35 cursor-pointer ${this.grenadeMode === 'stun' ? 'bg-purple-400 text-slate-950 font-bold' : 'bg-slate-800 border-purple-400/50 text-purple-200'}">STUN (${gCounts.stun})</button>
        </div>
        <div class="flex items-center gap-1.5">
          ${
            this.combat.outcome !== 'ongoing'
              ? `<button id="cbt-claim-outcome" type="button" class="px-4 py-1.5 rounded bg-emerald-400 hover:bg-emerald-300 text-slate-950 font-black cursor-pointer">${this.combat.outcome === 'victory' ? '★ CLAIM VICTORY [ENTER]' : 'CONTINUE [ENTER]'}</button>`
              : `<button id="cbt-center" type="button" title="Center Camera on Active Operative [C]" class="px-2.5 py-1.5 rounded bg-slate-800 hover:bg-slate-700 border border-sky-400/50 text-sky-200 cursor-pointer">⌖ CENTER [C]</button>
          <button id="cbt-quick" type="button" class="px-3 py-1.5 rounded border font-bold cursor-pointer ${this.autoQuickCombat ? 'bg-sky-400 text-slate-950 border-sky-300' : 'bg-slate-800 hover:bg-slate-700 border-sky-400/60 text-sky-200'}">${this.autoQuickCombat ? '⏸ STOP QUICK [Q]' : '⚡ QUICK [Q]'}</button>
          <button id="cbt-end" type="button" ${!isPlayerTurn || this.autoQuickCombat ? 'disabled' : ''} class="px-3 py-1.5 rounded bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-slate-950 font-bold cursor-pointer">END [E]</button>
          <button id="cbt-flee" type="button" class="px-2.5 py-1.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-600 cursor-pointer">FLEE</button>`
          }
        </div>
      `;
      controls.querySelector('#cbt-fire')?.addEventListener('click', () => this.fireAtSelectedOrNearestEnemy());
      controls.querySelector('#cbt-medic')?.addEventListener('click', () => this.triggerCombatMedic());
      controls.querySelector('#cbt-use')?.addEventListener('click', () => this.triggerCombatConsumable());
      controls.querySelector('#cbt-item-sel')?.addEventListener('change', (e) => {
        const sel = e.target as HTMLSelectElement;
        this.selectedCombatConsumableInvIdx = Number(sel.value);
        if (this.combatTargetMode?.kind === 'use') {
          this.combatTargetMode = null;
        }
        sel.blur();
        this.refreshHud();
      });
      controls.querySelector('#cbt-intimidate')?.addEventListener('click', () => this.triggerCombatIntimidate());
      controls.querySelector('#cbt-sprint')?.addEventListener('click', () => this.triggerCombatSprint());
      controls.querySelector('#cbt-delay')?.addEventListener('click', () => this.triggerCombatDelay());
      controls.querySelector('#cbt-jetpack')?.addEventListener('click', () => this.triggerCombatJetpack());
      controls.querySelector('#cbt-wpn-sel')?.addEventListener('change', (e) => {
        if (!act || !this.combat) return;
        const sel = e.target as HTMLSelectElement;
        const val = Number(sel.value);
        sel.blur();
        const res = switchCombatWeapon(this.bundle.items, this.combat, act, val < 0 ? null : val);
        this.audio.playSfx(res.soundCmd, 0);
        this.showToast(res.log);
        if (res.switched) {
          this.combatTargetMode = null;
          this.grenadeMode = null;
          this.afterCombatPlayerAction();
        } else {
          this.refreshHud();
        }
      });
      controls.querySelector('#cbt-dodge')?.addEventListener('click', () => this.performPlayerStance('dodge'));
      controls.querySelector('#cbt-guard')?.addEventListener('click', () => this.performPlayerStance('guard'));
      controls.querySelector('#cbt-frag')?.addEventListener('click', () => {
        this.combatTargetMode = null;
        this.grenadeMode = this.grenadeMode === 'frag' ? null : 'frag';
        this.refreshHud();
      });
      controls.querySelector('#cbt-chaff')?.addEventListener('click', () => {
        this.combatTargetMode = null;
        this.grenadeMode = this.grenadeMode === 'chaff' ? null : 'chaff';
        this.refreshHud();
      });
      controls.querySelector('#cbt-mist')?.addEventListener('click', () => {
        this.combatTargetMode = null;
        this.grenadeMode = this.grenadeMode === 'mist' ? null : 'mist';
        this.refreshHud();
      });
      controls.querySelector('#cbt-gas')?.addEventListener('click', () => {
        this.combatTargetMode = null;
        this.grenadeMode = this.grenadeMode === 'gas' ? null : 'gas';
        this.refreshHud();
      });
      controls.querySelector('#cbt-dazzle')?.addEventListener('click', () => {
        this.combatTargetMode = null;
        this.grenadeMode = this.grenadeMode === 'dazzle' ? null : 'dazzle';
        this.refreshHud();
      });
      controls.querySelector('#cbt-stun')?.addEventListener('click', () => {
        this.combatTargetMode = null;
        this.grenadeMode = this.grenadeMode === 'stun' ? null : 'stun';
        this.refreshHud();
      });
      controls.querySelector('#cbt-claim-outcome')?.addEventListener('click', () => this.showCombatOutcomeOverlay());
      controls.querySelector('#cbt-center')?.addEventListener('click', () => this.centerIsoCameraOnActive(true));
      controls.querySelector('#cbt-quick')?.addEventListener('click', () => this.toggleQuickAutoCombat());
      controls.querySelector('#cbt-end')?.addEventListener('click', () => this.endIsoTurn());
      controls.querySelector('#cbt-flee')?.addEventListener('click', () => {
        if (this.combat && act && isPlayerTurn && canUnitFleeCombat(this.combat, act) && !isCombatStalemate(this.combat)) {
          if (fleeCombatant(this.combat, act)) {
            this.showToast(`${act.character.name} disengaged at the map edge!`);
            this.afterCombatPlayerAction();
            return;
          }
        }
        this.finishCombatAndReturn();
      });

      // Mirror latest combat log into HUD log
      const logEl = this.root.querySelector('#hud-log');
      if (logEl) {
        logEl.innerHTML = [...this.combat.log]
          .reverse()
          .slice(0, 20)
          .map((e) => {
            const c = e.tone === 'hit' ? 'text-emerald-300' : e.tone === 'hazard' ? 'text-rose-300' : e.tone === 'victory' ? 'text-amber-300 font-bold' : 'text-sky-200';
            return `<div class="${c}">> ${e.text}</div>`;
          })
          .join('');
      }
    } else if (this.mode === 'space_combat' && this.spaceCombat) {
      const sc = this.spaceCombat;
      const mySpd = computeShipSpeed(sc.partyShip, sc.partyBoosts);
      const sysBars = Object.entries(sc.partyShip.systems)
        .map(([k, v]) => `<div>${k.slice(0, 4).toUpperCase()}: <span class="text-amber-200">${v.current}/${v.max}</span></div>`)
        .join('');
      const availRoles = getAvailableStationActions(sc, this.party);
      const availLabel =
        availRoles.length > 0
          ? availRoles.map((r) => r.slice(0, 4).toUpperCase()).join(', ')
          : 'ALL ACTED';
      telem.innerHTML = `
        <div class="text-sky-300 font-bold">MODE 4: SPACE R${sc.round}${sc.sensorsBlinded ? ' <span class="text-rose-400">[SENSORS BLIND]</span>' : ''}</div>
        <div class="text-amber-300">${getRangeBandName(sc.range)} • SPD ${mySpd}</div>
        <div class="text-[10px] text-emerald-300">CREW READY: ${availLabel}</div>
        <div class="grid grid-cols-2 gap-x-2 text-[10px] text-slate-300">${sysBars}</div>
      `;
      const subs: ShipSubsystem[] = ['Hull', 'Control', 'Engines', 'Fuel', 'Sensors', 'Life Support', 'Weapons'];
      const crewRoles: Array<{ role: SpaceStationRole; label: string }> = [
        { role: 'helm', label: 'HELM' },
        { role: 'gunner', label: 'GUN' },
        { role: 'sensors', label: 'SENS' },
        { role: 'engineering', label: 'ENG' },
      ];
      const activeCrew = this.party.filter((c) => c.status !== 'Dead');
      const canDisengage = canSafelyDisengageSpaceCombat(sc);
      controls.innerHTML = `
        <div class="flex flex-wrap items-center gap-1.5 w-full">
          <select id="sc-target" aria-label="Target Subsystem" class="rounded bg-slate-950 border border-amber-400/60 px-2 py-1 text-amber-200">
            ${subs.map((s) => `<option value="${s}" ${s === sc.targetSubsystem ? 'selected' : ''}>TARGET: ${s.toUpperCase()}</option>`).join('')}
          </select>
          <button id="sc-fire-p" type="button" class="px-2.5 py-1.5 rounded bg-rose-600 hover:bg-rose-500 text-white font-bold cursor-pointer">FIRE PILOT</button>
          <button id="sc-fire-c" type="button" class="px-2.5 py-1.5 rounded bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold cursor-pointer">FIRE CREW</button>
          <button id="sc-close" type="button" class="px-2 py-1.5 rounded bg-slate-800 border border-sky-400/50 cursor-pointer">CLOSE</button>
          <button id="sc-with" type="button" class="px-2 py-1.5 rounded bg-slate-800 border border-slate-600 cursor-pointer">WITHDRAW</button>
          <button id="sc-board" type="button" class="px-2.5 py-1.5 rounded bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold cursor-pointer">BOARD</button>
          <button id="sc-ram" type="button" class="px-2 py-1.5 rounded bg-rose-900/80 hover:bg-rose-800 border border-rose-500/70 text-rose-100 font-bold cursor-pointer">RAM</button>
          <button id="sc-boost" type="button" class="px-2 py-1.5 rounded bg-slate-800 hover:bg-slate-700 border border-amber-400/60 text-amber-200 cursor-pointer">BOOST</button>
          <button id="sc-scan" type="button" ${sc.sensorsBlinded ? 'disabled' : ''} class="px-2 py-1.5 rounded bg-slate-800 disabled:opacity-40 border border-cyan-400/60 text-cyan-200 cursor-pointer">SCAN${sc.sensorLockBonus > 0 ? ` (+${sc.sensorLockBonus})` : ''}</button>
          <button id="sc-rig" type="button" class="px-2 py-1.5 rounded bg-slate-800 border border-emerald-400/50 text-emerald-200 cursor-pointer">JURY-RIG</button>
          <button id="sc-aid" type="button" class="px-2 py-1.5 rounded bg-slate-800 hover:bg-slate-700 border border-cyan-400/50 text-cyan-200 cursor-pointer">✚ AID</button>
          <button id="sc-reload" type="button" class="px-2 py-1.5 rounded bg-slate-800 border border-slate-600 cursor-pointer">RELOAD</button>
          <button id="sc-end-round" type="button" class="px-2.5 py-1.5 rounded bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold cursor-pointer">END ROUND</button>
          <button id="sc-return-solar" type="button" title="${canDisengage ? 'Safe disengage range reached' : 'Emergency disengage back to Solar Helm (persists damage & ammo)'}" class="px-2.5 py-1.5 rounded bg-slate-900 hover:bg-slate-800 border border-sky-400/60 text-sky-200 cursor-pointer">${canDisengage ? 'DISENGAGE' : 'RETURN TO HELM'}</button>
          <div class="flex flex-wrap items-center gap-1 ml-auto text-[10px]">
            ${crewRoles
              .map(
                ({ role, label }) => `
              <label class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-950 border ${
                availRoles.includes(role) ? 'border-emerald-500/60' : 'border-slate-700 opacity-65'
              } text-sky-300">
                <span>${label}</span>
                <select data-sc-station="${role}" class="bg-slate-900 text-amber-200 rounded px-1 py-0.5 border border-slate-700">
                  ${activeCrew
                    .map(
                      (ch) =>
                        `<option value="${ch.uid}" ${sc.crewStations[role] === ch.uid ? 'selected' : ''}>${ch.name}</option>`
                    )
                    .join('')}
                </select>
              </label>`
              )
              .join('')}
          </div>
        </div>
      `;

      const applyPostSpaceRepairs = () => {
        if (!this.spaceCombat) return;
        const repairs = runPostSpaceShipRepair(this.bundle.rules, this.party, this.spaceCombat.partyShip);
        if (repairs.length > 0) {
          const summary = repairs
            .map((r) => `${r.engineerName} +${r.pointsRepaired} ${r.subsystem}`)
            .join(' • ');
          this.appendLog(`POST-COMBAT SHIP REPAIR: ${summary}`, 'victory');
          this.showToast(`Post-combat ship repair: ${repairs.length} subsystem(s) patched!`);
        }
        syncShipStateFromSpaceCombat(this.shipState, this.spaceCombat.partyShip);
      };

      const finishSpaceTurn = (forceEnemyTurn = false) => {
        if (!this.spaceCombat) return;
        if (
          this.spaceCombat.outcome === 'ongoing' &&
          (forceEnemyTurn || isPlayerSpaceRoundComplete(this.spaceCombat, this.party))
        ) {
          const esfx = runEnemySpaceTurn(this.bundle.rules, this.spaceCombat);
          if (esfx) {
            this.audio.playSfx(esfx, 0.2);
            this.spaceRenderer?.triggerLaserFlash(0xf43f5e);
          }
        }
        if (this.spaceCombat.outcome === 'boarded') {
          const boardedShip = this.spaceCombat.enemyShip;
          const boardingProfile = getBoardingDeckForShip(boardedShip);
          const enemyControlDown = (boardedShip?.systems['Control']?.current ?? 1) <= 0;
          const enemyEnginesDown = (boardedShip?.systems['Engines']?.current ?? 1) <= 0;
          applyPostSpaceRepairs();
          this.spaceCombat = null;
          this.pendingTransitArrive = null;
          const aux = this.pendingAuxAfterSpaceCombat;
          this.pendingAuxAfterSpaceCombat = null;
          if (this.pendingEclVmSpaceCombat && this.eclVm) {
            this.pendingEclVmSpaceCombat = false;
            this.switchMode('explore_3d');
            this.handleLiveEclVmYield(
              this.eclVm.resumeSpaceCombat({
                outcome: 'boarded',
                enemyControlDown,
                enemyEnginesDown,
              })
            );
            return;
          }
          const boardCs = this.bundle.cutscenes.cutscenes.find((c) => c.id === 'CS_SPACE_BOARDING_POD');
          const afterBoardCs = () => {
            if (aux) {
              this.pendingAuxAfterCombat = aux;
              this.startCombatWithMonsters(this.resolveAuxMonsters(aux), { forceZeroG: true });
            } else {
              const sName = boardedShip?.name ?? 'Hostile Warship';
              this.activeBoardingContext = {
                shipName: sName,
                profile: boardingProfile,
              };
              this.shipBoardingState = createShipBoardingState(
                sName,
                boardingProfile,
                enemyControlDown,
                enemyEnginesDown
              );
              this.enterDungeonSector('ECL3_B52', true);
              this.appendLog(
                `BOARDED ${boardingProfile.deckTitle} (${boardingProfile.factionLabel}) — Neutralize Bridge & Engineering controls to claim +${boardingProfile.prizeCredits} CR prize!`,
                'victory'
              );
              this.showToast(`BOARDED ${boardingProfile.shipClassLabel} "${sName}"!`);
            }
          };
          if (boardCs) {
            this.cutscenePlayer.playCutscene(boardCs, this.party, this.bundle.rules, afterBoardCs);
          } else {
            afterBoardCs();
          }
          return;
        } else if (this.spaceCombat.outcome === 'victory') {
          applyPostSpaceRepairs();
          // Exact OG shipcbt.pas:1280-1283 / space_combat.cpp:1160-1163: run post-combat medical phase after space victory
          const spaceMedReport = runPostCombatMedicalPhase(this.bundle.rules, this.party);
          for (const m of spaceMedReport.entries) {
            this.appendLog(
              `MEDIC: ${m.medicName} treated ${m.patientName} (${m.skillName}${m.hpHealed > 0 ? ` +${m.hpHealed} HP` : ''}${m.revived ? ', STABILIZED' : ''}).`,
              'victory'
            );
          }
          const shipXp = getSpaceCombatXpReward(this.bundle.rules, this.spaceCombat);
          const shipCr = Math.max(300, Math.round(shipXp * 0.75));
          divvyCredits(this.party, shipCr);
          this.awardLivingPartyXp(shipXp);
          this.campaignFlags.totalCombatsWon += 1;
          this.showToast(`HOSTILE VESSEL NEUTRALIZED! +${shipXp} XP, +${shipCr} CR salvaged!`);
          this.appendLog(`Space Patrol Victory! Salvaged ${shipCr} CR and ${shipXp} XP.`, 'victory');
          this.spaceCombat = null;
          if (this.pendingEclVmSpaceCombat && this.eclVm) {
            this.pendingEclVmSpaceCombat = false;
            this.switchMode('explore_3d');
            this.handleLiveEclVmYield(this.eclVm.resumeSpaceCombat({ outcome: 'victory' }));
            return;
          }
          const aux = this.pendingAuxAfterSpaceCombat;
          this.pendingAuxAfterSpaceCombat = null;
          if (aux) {
            this.completeAuxiliaryMission(aux);
            return;
          }
          const arrive = this.pendingTransitArrive;
          this.pendingTransitArrive = null;
          if (arrive) arrive();
          else this.openHub('solar_map');
          return;
        } else if (this.spaceCombat.outcome === 'escaped' || this.spaceCombat.outcome === 'defeat') {
          applyPostSpaceRepairs();
          this.showToast(
            this.spaceCombat.outcome === 'escaped'
              ? 'Disengaged from hostile patrol — resuming course.'
              : 'Ship damaged — emergency jump back to Solar System helm!'
          );
          const escaped = this.spaceCombat.outcome === 'escaped';
          this.spaceCombat = null;
          if (this.pendingEclVmSpaceCombat && this.eclVm) {
            this.pendingEclVmSpaceCombat = false;
            this.switchMode('explore_3d');
            this.handleLiveEclVmYield(
              this.eclVm.resumeSpaceCombat({ outcome: escaped ? 'escaped' : 'defeat' })
            );
            return;
          }
          this.pendingAuxAfterSpaceCombat = null;
          const arrive = escaped ? this.pendingTransitArrive : null;
          this.pendingTransitArrive = null;
          if (arrive) arrive();
          else this.openHub('solar_map');
          return;
        }
        this.refreshHud();
      };

      controls.querySelector('#sc-target')?.addEventListener('change', (e) => {
        sc.targetSubsystem = (e.target as HTMLSelectElement).value as ShipSubsystem;
      });
      controls.querySelectorAll<HTMLSelectElement>('[data-sc-station]').forEach((sel) => {
        sel.addEventListener('change', () => {
          const role = sel.dataset.scStation as SpaceStationRole;
          assignSpaceCrewStation(sc, role, sel.value);
          this.refreshHud();
        });
      });
      controls.querySelector('#sc-scan')?.addEventListener('click', () => {
        crewSpecialAction(this.bundle.rules, sc, this.party, 'scan');
        finishSpaceTurn();
      });
      controls.querySelector('#sc-ram')?.addEventListener('click', () => {
        this.audio.playSfx(maneuverShip(sc, 'ram', this.party, this.bundle.rules), 0);
        finishSpaceTurn();
      });
      controls.querySelector('#sc-boost')?.addEventListener('click', () => {
        crewSpecialAction(this.bundle.rules, sc, this.party, 'boost');
        finishSpaceTurn();
      });
      controls.querySelector('#sc-aid')?.addEventListener('click', () => {
        crewSpecialAction(this.bundle.rules, sc, this.party, 'aid');
        finishSpaceTurn();
      });
      controls.querySelector('#sc-fire-p')?.addEventListener('click', () => {
        const res = fireShipMount(this.bundle.rules, sc, this.party, 'pilot');
        if (res.soundCmd) this.audio.playSfx(res.soundCmd, -0.2);
        if (res.fired) this.spaceRenderer?.triggerLaserFlash(0x38bdf8);
        finishSpaceTurn();
      });
      controls.querySelector('#sc-fire-c')?.addEventListener('click', () => {
        const res = fireShipMount(this.bundle.rules, sc, this.party, 'crew');
        if (res.soundCmd) this.audio.playSfx(res.soundCmd, 0.2);
        if (res.fired) this.spaceRenderer?.triggerLaserFlash(0xfacc15);
        finishSpaceTurn();
      });
      controls.querySelector('#sc-close')?.addEventListener('click', () => {
        this.audio.playSfx(maneuverShip(sc, 'close'), 0);
        finishSpaceTurn();
      });
      controls.querySelector('#sc-with')?.addEventListener('click', () => {
        this.audio.playSfx(maneuverShip(sc, 'withdraw'), 0);
        finishSpaceTurn();
      });
      controls.querySelector('#sc-board')?.addEventListener('click', () => {
        this.audio.playSfx(maneuverShip(sc, 'board'), 0);
        finishSpaceTurn();
      });
      controls.querySelector('#sc-rig')?.addEventListener('click', () => {
        crewSpecialAction(this.bundle.rules, sc, this.party, 'jury_rig');
        finishSpaceTurn();
      });
      controls.querySelector('#sc-reload')?.addEventListener('click', () => {
        reloadShipWeapons(this.bundle.rules, sc);
        finishSpaceTurn();
      });
      controls.querySelector('#sc-end-round')?.addEventListener('click', () => {
        finishSpaceTurn(true);
      });
      controls.querySelector('#sc-return-solar')?.addEventListener('click', () => {
        applyPostSpaceRepairs();
        this.spaceCombat = null;
        this.pendingAuxAfterSpaceCombat = null;
        this.openHub('solar_map');
      });

      const logEl = this.root.querySelector('#hud-log');
      if (logEl) {
        logEl.innerHTML = [...sc.log]
          .reverse()
          .slice(0, 20)
          .map((e) => {
            const c = e.tone === 'hit' ? 'text-emerald-300' : e.tone === 'hazard' ? 'text-rose-300' : e.tone === 'victory' ? 'text-amber-300 font-bold' : 'text-sky-200';
            return `<div class="${c}">> ${e.text}</div>`;
          })
          .join('');
      }
    }
  }
}

const app = new BuckRogersRemakeApp();
app.init().catch((err) => {
  console.error(err);
  const root = document.querySelector('#app');
  if (root) {
    root.innerHTML = `<div class="p-8 font-mono text-rose-400">Fatal initialization error: ${String(err)}</div>`;
  }
});
