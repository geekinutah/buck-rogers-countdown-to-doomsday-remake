/**
 * Authentic 1990 SSI Gold Box ECL Bytecode Virtual Machine (TypeScript).
 *
 * Byte-exact port of Buck Rogers: Countdown to Doomsday's ECL interpreter
 * (reference/brctd-port/src/game/interp.cpp, game.cpp, adventure.cpp, ecl/script.cpp).
 *
 * Pure engine module with ZERO DOM dependencies — runs identically in:
 *   1. Headless Node.js machine-play harness (`scripts/ecl_machine_play.mjs`)
 *   2. Live browser remake (`src/main.ts`), bridging every PRINT address to
 *      TTS voices, Flow cutscenes, 3D corridors, isometric combat, and space combat.
 */

import type { Character, Direction, GeoMap, MapsData, RulesData } from './types';
import { evaluateSkillCheck, getSkillTotal, rollSavingThrow } from './rulesEngine';

export const ECL_BASE = 0x8000;
export const ECL_AREA_SIZE = 0x2401;
const MAX_STEPS_WITHOUT_YIELD = 16000;

export interface EclBytecodeBlock {
  eclKey: string;
  dataSet: number;
  blockId: number;
  byteLength: number;
  rawBase64: string;
}

export interface EclBytecodeBundle {
  schemaVersion: string;
  blockCount: number;
  totalBytes: number;
  byBlockId: Record<string, string>;
  blocks: Record<string, EclBytecodeBlock>;
}

export interface EclOperand {
  type: number;
  lo: number;
  hi?: number;
  b2?: number;
  b3?: number;
  text?: string;
}

export interface EclPrintChunk {
  eclKey: string;
  addrHex: string;
  lineId: string;
  text: string;
  clear: boolean;
  isLiteral: boolean;
  newlineAfter?: boolean;
}

export interface EclQueuedMonster {
  monsterId: number;
  count: number;
  picId: number;
}

export interface EclSpriteState {
  active: boolean;
  spriteId: number;
  spritePic: number;
  maxDist: number;
  currentDist: number;
  approachMask: number;
}

export interface EclSideEffect {
  kind:
    | 'load_ecl'
    | 'load_geo'
    | 'picture'
    | 'sprite_start'
    | 'sprite_advance'
    | 'sound'
    | 'give_xp'
    | 'treasure'
    | 'skill_check'
    | 'damage'
    | 'add_npc'
    | 'remove_char'
    | 'stash_items'
    | 'take_item'
    | 'pass_time'
    | 'set_mode'
    | 'logbook';
  data: Record<string, unknown>;
}

export type EclVmYield =
  | {
      kind: 'idle';
      textBuffer: EclPrintChunk[];
      sideEffects: EclSideEffect[];
    }
  | {
      kind: 'wait';
      addrHex: string;
      textBuffer: EclPrintChunk[];
      sideEffects: EclSideEffect[];
    }
  | {
      kind: 'menu';
      addrHex: string;
      prompt: string;
      items: string[];
      isActionMenu: boolean;
      isListMenu: boolean;
      textBuffer: EclPrintChunk[];
      sideEffects: EclSideEffect[];
    }
  | {
      kind: 'yes_no';
      addrHex: string;
      textBuffer: EclPrintChunk[];
      sideEffects: EclSideEffect[];
    }
  | {
      kind: 'input_number';
      addrHex: string;
      textBuffer: EclPrintChunk[];
      sideEffects: EclSideEffect[];
    }
  | {
      kind: 'input_string';
      addrHex: string;
      textBuffer: EclPrintChunk[];
      sideEffects: EclSideEffect[];
    }
  | {
      kind: 'pick_character';
      addrHex: string;
      prompt: string;
      textBuffer: EclPrintChunk[];
      sideEffects: EclSideEffect[];
    }
  | {
      kind: 'combat';
      addrHex: string;
      solo: boolean;
      monsters: EclQueuedMonster[];
      lootCredits: number;
      lootItemTypes: number[];
      sprite: EclSpriteState;
      surpriseMask: number;
      enemyHitMod: number;
      partyHitMod: number;
      partyMoveMod: number;
      textBuffer: EclPrintChunk[];
      sideEffects: EclSideEffect[];
    }
  | {
      kind: 'space_combat';
      addrHex: string;
      enemyType: number;
      a3: number;
      a4: number;
      textBuffer: EclPrintChunk[];
      sideEffects: EclSideEffect[];
    }
  | {
      kind: 'shop';
      addrHex: string;
      shopId: number;
      textBuffer: EclPrintChunk[];
      sideEffects: EclSideEffect[];
    }
  | {
      kind: 'team_menu';
      addrHex: string;
      menuMode: number;
      textBuffer: EclPrintChunk[];
      sideEffects: EclSideEffect[];
    }
  | {
      kind: 'logbook';
      addrHex: string;
      entryId: number;
      label: string;
      textBuffer: EclPrintChunk[];
      sideEffects: EclSideEffect[];
    }
  | {
      kind: 'party_lost';
      textBuffer: EclPrintChunk[];
      sideEffects: EclSideEffect[];
    };

export interface EclVmSnapshot {
  version: 1;
  eclFile: number;
  blockId: number;
  geoId: number;
  wallDefId?: number;
  x: number;
  y: number;
  facing: number; // OG 0, 2, 4, 6 (N, E, S, W)
  mode: number;
  rngSeed: number;
  vars0Base64: string;
  vars1Base64: string;
  vars2Base64: string;
  // Mid-execution continuation state (mid-dialog, mid-prompt, mid-combat, mid-shop)
  pc?: number;
  gosub?: number[];
  flags?: boolean[];
  loopPc?: number;
  phase?: RunPhase;
  pendingResume?: PendingResume | null;
  curCharIdx?: number;
  savedCurCharIdx?: number;
  setCharActive?: boolean;
  noChar?: boolean;
  stop?: boolean;
  newBlock?: boolean;
  pendingMonsters?: EclQueuedMonster[];
  lootCredits?: number;
  lootItemTypes?: number[];
  sprite?: EclSpriteState;
}

type PendingResume =
  | { kind: 'wait' }
  | { kind: 'menu'; destType: number; destAddr: number }
  | { kind: 'yes_no' }
  | { kind: 'input_number'; destType: number; destAddr: number }
  | { kind: 'input_string'; destAddr: number }
  | { kind: 'pick_character' }
  | { kind: 'combat' }
  | { kind: 'space_combat' }
  | { kind: 'shop' }
  | { kind: 'team_menu' }
  | { kind: 'logbook' };

type RunPhase =
  | { kind: 'idle' }
  | { kind: 'enter_block'; stage: 'init' | 'pre' | 'look'; skipArrivalLook?: boolean }
  | { kind: 'player_step'; stage: 'pre' | 'look'; forward: boolean; prevX: number; prevY: number }
  | { kind: 'look_only'; savedSearch: number }
  | { kind: 'single_entry' };

const DX_8 = [0, 1, 1, 1, 0, -1, -1, -1];
const DY_8 = [-1, -1, 0, 1, 1, 1, 0, -1];

// Exact skip_args table from reference/brctd-port/src/ecl/script.cpp
function skipArgsCount(op: number): number {
  switch (op) {
    case 0x01: case 0x02: case 0x0a: case 0x0e: case 0x11: case 0x12: case 0x20:
    case 0x2d: case 0x32: case 0x34: case 0x36: case 0x38: case 0x39: case 0x3c:
    case 0x43: case 0x48: case 0x4b:
      return 1;
    case 0x03: case 0x08: case 0x09: case 0x0f: case 0x10: case 0x1f: case 0x41:
    case 0x40: case 0x1d: case 0x3f: case 0x45: case 0x46: case 0x4c:
      return 2;
    case 0x04: case 0x05: case 0x06: case 0x07: case 0x0b: case 0x0c: case 0x21:
    case 0x28: case 0x2a: case 0x2f: case 0x30: case 0x35: case 0x37: case 0x3b:
    case 0x22: case 0x23:
      return 3;
    case 0x14:
      return 4;
    case 0x2e:
      return 5;
    case 0x1e: case 0x49:
      return 6;
    default:
      return -1;
  }
}

function sizeOfType(t: number): number {
  return t <= 1 ? 1 : t <= 3 ? 2 : 4;
}

function isStringOperand(a: EclOperand): boolean {
  return a.type === 0x80 || a.type === 0x81;
}

function operandWord(a: EclOperand): number {
  return ((a.hi ?? 0) << 8) | (a.lo & 0xff);
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function bytesToBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
}

/**
 * Exact Gold Box 6-bit packed text decoder (ovl15 +0x1198 / script.cpp:85).
 */
export function unpackEclText(bytes: Uint8Array, start: number, len: number): string {
  let out = '';
  for (let i = 0; i < len; i += 3) {
    const g = Math.min(3, len - i);
    const b0 = bytes[start + i] ?? 0;
    const b1 = g > 1 ? bytes[start + i + 1] ?? 0 : 0;
    const b2 = g > 2 ? bytes[start + i + 2] ?? 0 : 0;
    const codes = [
      (b0 >> 2) & 0x3f,
      (((b0 & 3) << 4) | (b1 >> 4)) & 0x3f,
      (((b1 & 0xf) << 2) | (b2 >> 6)) & 0x3f,
      b2 & 0x3f,
    ];
    for (let k = 0; k < g + 1; k++) {
      const c = codes[k];
      if (c) out += String.fromCharCode(c < 0x20 ? c + 0x40 : c);
    }
  }
  return out;
}

export class EclVm {
  // Original variable regions matching brctd-port Game
  private vars0 = new Uint8Array(0x400); // 0x4B00..0x4EFF
  private vars1 = new Uint8Array(0x400); // 0x7C00..0x7FFF
  private vars2 = new Uint8Array(0x200); // 0x7A00..0x7BFF
  private scriptMem = new Uint8Array(ECL_AREA_SIZE);

  public eclFile = 1;
  public blockId = 16;
  public eclKey = 'ECL1_B16';
  public geoId = 16;
  public wallDefId = 0;
  public activeGeo: GeoMap | null = null;
  public entries: [number, number, number, number, number] = [0, 0, 0, 0, 0];

  public x = 5;
  public y = 5;
  public facing = 0; // OG 0, 2, 4, 6 (N, E, S, W) — facing/2 is Direction 0..3
  public mode = 4; // 4=3D, 3=Overland map, 9=Space travel, 10=Station
  public prevMode = 4;
  public pictureId: number | null = null;
  public wallAhead = 0;
  public mapByte = 0;
  public partyLost = false;

  private pc = ECL_BASE;
  private stop = false;
  private newBlock = false;
  private gosubStack: number[] = [];
  private flags: [boolean, boolean, boolean, boolean, boolean, boolean] = [
    false,
    false,
    false,
    false,
    false,
    false,
  ];
  private loopPc = ECL_BASE;
  private curCharIdx = 0;
  private savedCurCharIdx = 0;
  private setCharActive = false;
  private noChar = false;
  private rngSeed = 0x1337c0de;

  private pendingMonsters: EclQueuedMonster[] = [];
  private lootCredits = 0;
  private lootItemTypes: number[] = [];
  public sprite: EclSpriteState = {
    active: false,
    spriteId: 0,
    spritePic: 255,
    maxDist: 0,
    currentDist: 0,
    approachMask: 0,
  };

  private printBuffer: EclPrintChunk[] = [];
  private sideEffects: EclSideEffect[] = [];
  private pendingResume: PendingResume | null = null;
  private phase: RunPhase = { kind: 'idle' };

  constructor(
    private bytecode: EclBytecodeBundle,
    private maps: MapsData,
    private rules: RulesData,
    private party: Character[],
    seed = 0x1337c0de
  ) {
    this.rngSeed = seed >>> 0;
    this.v0Set(0x4bb6, 2); // Normal difficulty (2)
    this.v0Set(0x4be6, 1); // Area type
    this.syncPartyCountVar();
  }

  public setParty(party: Character[]): void {
    this.party = party;
    if (this.curCharIdx >= this.party.length) {
      this.curCharIdx = Math.max(0, this.party.length - 1);
    }
    this.syncPartyCountVar();
  }

  public getCurrentCharIndex(): number {
    return this.curCharIdx;
  }

  public setCurrentCharIndex(idx: number): void {
    this.curCharIdx = Math.max(0, Math.min(Math.max(0, this.party.length - 1), idx));
    this.noChar = this.party.length === 0;
  }

  public hasPendingYield(): boolean {
    return this.pendingResume !== null;
  }

  public getPendingYieldKind(): string | null {
    return this.pendingResume?.kind ?? null;
  }

  public isSearchMode(): boolean {
    return (this.v1Get(0x7eca) & 1) !== 0;
  }

  public setSearchMode(on: boolean): void {
    this.v1Set(0x7eca, on ? 1 : 0);
  }

  public getPendingLoot(): { credits: number; itemTypes: number[] } {
    return { credits: this.lootCredits, itemTypes: [...this.lootItemTypes] };
  }

  public clearPendingLoot(): void {
    this.lootCredits = 0;
    this.lootItemTypes = [];
  }

  public getDirection(): Direction {
    return (Math.floor(((this.facing % 8) + 8) % 8 / 2) % 4) as Direction;
  }

  public setDirection(dir: Direction): void {
    this.facing = ((dir % 4) + 4) % 4 * 2;
    this.refreshWallAhead();
  }

  public setPosition(x: number, y: number, dir?: Direction): void {
    this.x = this.wrapCoord(x);
    this.y = this.wrapCoord(y);
    if (dir !== undefined) this.facing = ((dir % 4) + 4) % 4 * 2;
    this.refreshMapByte();
  }

  public getVar0(addr: number): number {
    return this.vars0[addr - 0x4b00] ?? 0;
  }
  public setVar0(addr: number, val: number): void {
    this.v0Set(addr, val);
  }
  public getVar1(addr: number): number {
    return this.vars1[addr - 0x7c00] ?? 0;
  }
  public setVar1(addr: number, val: number): void {
    this.v1Set(addr, val);
  }

  private v0Get(addr: number): number {
    return this.vars0[addr - 0x4b00] ?? 0;
  }
  private v0Set(addr: number, val: number): void {
    const off = addr - 0x4b00;
    if (off >= 0 && off < this.vars0.length) this.vars0[off] = val & 0xff;
  }
  private v1Get(addr: number): number {
    return this.vars1[addr - 0x7c00] ?? 0;
  }
  private v1Set(addr: number, val: number): void {
    const off = addr - 0x7c00;
    if (off >= 0 && off < this.vars1.length) this.vars1[off] = val & 0xff;
  }

  private syncPartyCountVar(): void {
    this.v1Set(0x7f3e, Math.min(8, this.party.length));
  }

  private nextRand(bound: number): number {
    if (bound <= 1) return 0;
    // Turbo Pascal LCG: seed = seed * 134775813 + 1
    this.rngSeed = (Math.imul(this.rngSeed, 134775813) + 1) >>> 0;
    return ((this.rngSeed >>> 16) * bound) >>> 16;
  }

  private rollDice(count: number, sides: number): number {
    if (count <= 0 || sides <= 0) return 0;
    let sum = 0;
    for (let i = 0; i < count; i++) sum += this.nextRand(sides) + 1;
    return sum & 0xff;
  }

  public serialize(): EclVmSnapshot {
    const snap: EclVmSnapshot = {
      version: 1,
      eclFile: this.eclFile,
      blockId: this.blockId,
      geoId: this.geoId,
      wallDefId: this.wallDefId,
      x: this.x,
      y: this.y,
      facing: this.facing,
      mode: this.mode,
      rngSeed: this.rngSeed,
      vars0Base64: bytesToBase64(this.vars0),
      vars1Base64: bytesToBase64(this.vars1),
      vars2Base64: bytesToBase64(this.vars2),
    };
    if (this.pendingResume !== null) {
      snap.pc = this.pc;
      snap.gosub = [...this.gosubStack];
      snap.flags = [...this.flags];
      snap.loopPc = this.loopPc;
      snap.phase = { ...this.phase };
      snap.pendingResume = { ...this.pendingResume };
      snap.curCharIdx = this.curCharIdx;
      snap.savedCurCharIdx = this.savedCurCharIdx;
      snap.setCharActive = this.setCharActive;
      snap.noChar = this.noChar;
      snap.stop = this.stop;
      snap.newBlock = this.newBlock;
      snap.pendingMonsters = this.pendingMonsters.map((m) => ({ ...m }));
      snap.lootCredits = this.lootCredits;
      snap.lootItemTypes = [...this.lootItemTypes];
      snap.sprite = { ...this.sprite };
    }
    return snap;
  }

  public deserialize(snap: EclVmSnapshot): void {
    this.vars0.set(base64ToBytes(snap.vars0Base64).subarray(0, this.vars0.length));
    this.vars1.set(base64ToBytes(snap.vars1Base64).subarray(0, this.vars1.length));
    this.vars2.set(base64ToBytes(snap.vars2Base64).subarray(0, this.vars2.length));
    this.eclFile = snap.eclFile;
    this.blockId = snap.blockId;
    this.wallDefId = typeof snap.wallDefId === 'number' ? snap.wallDefId : 0;
    this.x = snap.x;
    this.y = snap.y;
    this.facing = snap.facing;
    this.mode = snap.mode;
    this.rngSeed = snap.rngSeed >>> 0;
    this.loadBlock(this.blockId, true);
    if (snap.geoId >= 0 && snap.geoId !== 127 && snap.geoId !== 255) {
      this.loadGeoById(snap.geoId);
    }
    this.refreshMapByte();
    if (snap.pendingResume && typeof snap.pc === 'number') {
      this.pc = snap.pc & 0xffff;
      this.gosubStack = Array.isArray(snap.gosub) ? [...snap.gosub] : [];
      this.flags = Array.isArray(snap.flags) && snap.flags.length === 6
        ? (snap.flags as [boolean, boolean, boolean, boolean, boolean, boolean])
        : [false, false, false, false, false, false];
      this.loopPc = typeof snap.loopPc === 'number' ? snap.loopPc & 0xffff : ECL_BASE;
      this.phase = snap.phase ? { ...snap.phase } : { kind: 'idle' };
      this.pendingResume = { ...snap.pendingResume };
      if (typeof snap.curCharIdx === 'number') this.curCharIdx = snap.curCharIdx;
      if (typeof snap.savedCurCharIdx === 'number') this.savedCurCharIdx = snap.savedCurCharIdx;
      this.setCharActive = Boolean(snap.setCharActive);
      this.noChar = Boolean(snap.noChar);
      this.stop = Boolean(snap.stop);
      this.newBlock = Boolean(snap.newBlock);
      this.pendingMonsters = Array.isArray(snap.pendingMonsters)
        ? snap.pendingMonsters.map((m) => ({ ...m }))
        : [];
      this.lootCredits = typeof snap.lootCredits === 'number' ? snap.lootCredits : 0;
      this.lootItemTypes = Array.isArray(snap.lootItemTypes) ? [...snap.lootItemTypes] : [];
      this.sprite = snap.sprite
        ? { ...snap.sprite }
        : { active: false, spriteId: 0, spritePic: 255, maxDist: 0, currentDist: 0, approachMask: 0 };
    } else {
      this.phase = { kind: 'idle' };
      this.pendingResume = null;
      this.pendingMonsters = [];
      this.lootCredits = 0;
      this.lootItemTypes = [];
      this.sprite = { active: false, spriteId: 0, spritePic: 255, maxDist: 0, currentDist: 0, approachMask: 0 };
    }
    this.clearTransientBuffers();
  }

  public clearTransientBuffers(): void {
    this.printBuffer = [];
    this.sideEffects = [];
  }

  private resolveBlock(blockId: number): EclBytecodeBlock | null {
    const exactKey = `ECL${this.eclFile}_B${blockId}`;
    if (this.bytecode.blocks[exactKey]) return this.bytecode.blocks[exactKey];
    const mappedKey = this.bytecode.byBlockId[String(blockId)];
    if (mappedKey && this.bytecode.blocks[mappedKey]) {
      return this.bytecode.blocks[mappedKey];
    }
    return null;
  }

  public loadBlock(blockId: number, preserveLocals = false): boolean {
    const blk = this.resolveBlock(blockId);
    if (!blk) return false;
    const raw = base64ToBytes(blk.rawBase64);
    this.scriptMem.fill(0);
    // Drop 2-byte DAX header (exact LoadEcl ovl15 +0x042A)
    const body = raw.subarray(2);
    this.scriptMem.set(body.subarray(0, this.scriptMem.length), 0);
    this.eclFile = blk.dataSet;
    this.blockId = blk.blockId;
    this.eclKey = blk.eclKey;
    this.v1Set(0x7f12, this.eclFile);

    // Parse 5 entry vectors at 0x8000 (preInput, lookOrStep, move, rest, init)
    let epc = ECL_BASE;
    const ent: number[] = [];
    for (let i = 0; i < 5; i++) {
      const dec = this.decodeArgsAt(epc, 1);
      ent.push(operandWord(dec.args[0]));
      epc = dec.nextPc + 1;
    }
    this.entries = [ent[0], ent[1], ent[2], ent[3], ent[4]];

    // EclInit (ovl15 +0x02DB)
    this.pc = ECL_BASE;
    this.gosubStack = [];
    this.flags = [false, false, false, false, false, false];
    this.v1Set(0x7ed2, 0);
    this.v1Set(0x7ed3, 0);
    this.v0Set(0x4be5, 0);
    if (!preserveLocals) {
      for (let a = 0x4c00; a <= 0x4c1f; a++) this.v0Set(a, 0);
      for (let a = 0x7f79; a <= 0x7f82; a++) this.v1Set(a, 0);
    }
    this.pendingMonsters = [];
    this.lootCredits = 0;
    this.lootItemTypes = [];
    this.sprite.active = false;
    this.sideEffects.push({
      kind: 'load_ecl',
      data: { eclKey: this.eclKey, dataSet: this.eclFile, blockId: this.blockId },
    });
    return true;
  }

  private loadGeoById(geoId: number): void {
    const dsKey = `dataset_${this.eclFile}`;
    let found = this.maps[dsKey]?.geoBlocks?.[String(geoId)] ?? null;
    if (!found) {
      for (let ds = 1; ds <= 6; ds++) {
        const cand = this.maps[`dataset_${ds}`]?.geoBlocks?.[String(geoId)];
        if (cand) {
          found = cand;
          break;
        }
      }
    }
    if (found) {
      this.geoId = geoId;
      this.activeGeo = found;
      this.v0Set(0x4bc5, geoId);
      this.v1Set(0x7ec9, 0);
      this.refreshMapByte();
      this.sideEffects.push({ kind: 'load_geo', data: { geoId, eclKey: this.eclKey } });
    }
  }

  private wrapCoord(v: number): number {
    const s = (v << 24) >> 24; // signed int8
    if (s < 0) return 15;
    if (s > 15) return 0;
    return s;
  }

  public getMapByteAt(x: number, y: number): number {
    if (!this.activeGeo) return 0;
    const sx = (x << 24) >> 24;
    const sy = (y << 24) >> 24;
    if ((sx < 0 || sx > 15 || sy < 0 || sy > 15) && (this.blockId === 0 || this.blockId === 0x50)) {
      return 0;
    }
    const wx = this.wrapCoord(x);
    const wy = this.wrapCoord(y);
    const cell = this.activeGeo.grid[wy]?.[wx];
    if (!cell) return 0;
    // Exact OG GEO plane 2 byte (ovl28 +0x05E3): bits 0..5 = event, bit 6 = 0x40 flag, bit 7 = altBackdrop
    return (cell.event & 0x7f) | (cell.altBackdrop ? 0x80 : 0);
  }

  public getWallAt(facing8: number, y: number, x: number): number {
    if (!this.activeGeo) return 0;
    const wx = this.wrapCoord(x);
    const wy = this.wrapCoord(y);
    const dir4 = Math.floor(((facing8 % 8) + 8) % 8 / 2) % 4;
    return this.activeGeo.grid[wy]?.[wx]?.walls[dir4] ?? 0;
  }

  public isPassable(x: number, y: number, facing8: number): boolean {
    if (!this.activeGeo) return true;
    if ((facing8 & 1) !== 0) return true;
    const wx = this.wrapCoord(x);
    const wy = this.wrapCoord(y);
    const dir4 = Math.floor(((facing8 % 8) + 8) % 8 / 2) % 4;
    const cell = this.activeGeo.grid[wy]?.[wx];
    if (!cell) return false;
    if (cell.walls[dir4] === 0) return true;
    return cell.barriers[dir4] === 1;
  }

  public stepsAhead(x: number, y: number, facing8: number): number {
    let cx = x;
    let cy = y;
    let steps = 0;
    const dir = ((facing8 % 8) + 8) % 8;
    for (let i = 0; i < 5; i++) {
      if (!this.isPassable(cx, cy, dir)) break;
      if (this.getWallAt(dir, cy, cx) !== 0) break; // door stops sightline
      cx = this.wrapCoord(cx + DX_8[dir]);
      cy = this.wrapCoord(cy + DY_8[dir]);
      steps++;
    }
    return steps;
  }

  private refreshWallAhead(): void {
    this.wallAhead = this.getWallAt(this.facing, this.y, this.x);
  }

  private refreshMapByte(): void {
    this.mapByte = this.getMapByteAt(this.x, this.y);
    this.wallAhead = this.getWallAt(this.facing, this.y, this.x);
  }

  private stepForwardRaw(): void {
    const dir = ((this.facing % 8) + 8) % 8;
    this.x = this.wrapCoord(this.x + DX_8[dir]);
    this.y = this.wrapCoord(this.y + DY_8[dir]);
    this.refreshMapByte();
    // Exact OG adventure.cpp:63-64: 10 minutes when searching, 1 minute otherwise
    this.sideEffects.push({
      kind: 'pass_time',
      data: { n: 1, unit: (this.v1Get(0x7eca) & 1) ? 2 : 1 },
    });
  }

  // --- Public High-Level Entry Points (Machine Play & Live Browser) ---

  /**
   * Enter a specific ECL block (sets eclFile, loads block, runs init -> preInput -> lookOrStep).
   */
  public enterBlock(eclFile: number, blockId: number): EclVmYield {
    this.eclFile = eclFile;
    this.loadBlock(blockId, false);
    this.newBlock = false;
    this.pictureId = null;
    this.refreshMapByte();
    this.v1Set(0x7ed5, 0);
    this.savedCurCharIdx = this.curCharIdx;
    this.phase = { kind: 'enter_block', stage: 'init' };
    this.pc = this.entries[4];
    this.stop = false;
    return this.driveUntilYield();
  }

  /**
   * Player turns left (-1) or right (+1) in 90-degree increments.
   */
  public playerTurn(delta: -1 | 1): void {
    this.facing = ((this.facing + delta * 2) % 8 + 8) % 8;
    this.refreshWallAhead();
  }

  /**
   * Player attempts a step forward (true) or backward (false), executing exact OG run_loop:
   *   edge_test -> entries[0] preInput -> passable step -> entries[1] lookOrStep.
   */
  public playerStep(forward = true): EclVmYield {
    // Exact OG AdventureInput (adventure.cpp:200): clear no-move flag before every new player step
    this.v1Set(0x7ec9, 0);
    if (!forward) {
      this.facing = (this.facing + 4) % 8;
    }
    this.savedCurCharIdx = this.curCharIdx;
    this.v0Set(0x4bf2, this.blockId);
    this.v0Set(0x4bf0, this.x & 0xff);
    this.v0Set(0x4bf1, this.y & 0xff);
    this.refreshMapByte();

    // EdgeTest (ovl12 +0x0000): v1(0x7ED5) = 1 if stepping would leave 0..15 map bounds
    this.v1Set(0x7ed5, 0);
    if (this.isPassable(this.x, this.y, this.facing)) {
      const dir = ((this.facing % 8) + 8) % 8;
      const nx = this.x + DX_8[dir];
      const ny = this.y + DY_8[dir];
      if (nx < 0 || nx > 15 || ny < 0 || ny > 15) {
        this.v1Set(0x7ed5, 1);
      }
    }

    const prevX = this.x;
    const prevY = this.y;
    this.phase = { kind: 'player_step', stage: 'pre', forward, prevX, prevY };
    this.pc = this.entries[0];
    this.stop = false;
    return this.driveUntilYield();
  }

  /**
   * Player triggers LOOK / SEARCH (`E` / `L` in OG) — runs lookOrStep with search bit set.
   */
  public playerSearch(): EclVmYield {
    const savedSearch = this.v1Get(0x7eca) & 1;
    this.v1Set(0x7eca, 1);
    this.phase = { kind: 'look_only', savedSearch };
    this.pc = this.entries[1];
    this.stop = false;
    return this.driveUntilYield();
  }

  /**
   * Player triggers REST (`entries[3]`).
   */
  public playerRest(): EclVmYield {
    this.phase = { kind: 'single_entry' };
    this.pc = this.entries[3];
    this.stop = false;
    return this.driveUntilYield();
  }

  // --- Resume Methods After Interactive Yields ---

  public resumeWait(): EclVmYield {
    if (this.pendingResume?.kind !== 'wait') return this.driveUntilYield();
    this.pendingResume = null;
    return this.driveUntilYield();
  }

  public resumeMenu(choiceIndex: number): EclVmYield {
    if (this.pendingResume?.kind !== 'menu') return this.driveUntilYield();
    const { destType, destAddr } = this.pendingResume;
    this.pendingResume = null;
    this.setVar(destType, Math.max(0, choiceIndex) >>> 0, destAddr);
    return this.driveUntilYield();
  }

  public resumeYesNo(yes: boolean): EclVmYield {
    if (this.pendingResume?.kind !== 'yes_no') return this.driveUntilYield();
    this.pendingResume = null;
    this.flags = [yes, !yes, false, false, false, false];
    return this.driveUntilYield();
  }

  public resumeInputNumber(num: number): EclVmYield {
    if (this.pendingResume?.kind !== 'input_number') return this.driveUntilYield();
    const { destType, destAddr } = this.pendingResume;
    this.pendingResume = null;
    this.setVar(destType, (num | 0) >>> 0, destAddr);
    return this.driveUntilYield();
  }

  public resumeInputString(text: string): EclVmYield {
    if (this.pendingResume?.kind !== 'input_string') return this.driveUntilYield();
    const { destAddr } = this.pendingResume;
    this.pendingResume = null;
    const clean = text.length > 0 ? text : ' ';
    this.setStringVar(destAddr, clean);
    return this.driveUntilYield();
  }

  public resumePickCharacter(charIndex: number): EclVmYield {
    if (this.pendingResume?.kind !== 'pick_character') return this.driveUntilYield();
    this.pendingResume = null;
    this.curCharIdx = Math.max(0, Math.min(Math.max(0, this.party.length - 1), charIndex));
    this.noChar = this.party.length === 0;
    return this.driveUntilYield();
  }

  public resumeCombat(outcome: 'victory' | 'fled' | 'defeat', defeatedCount = 0): EclVmYield {
    if (this.pendingResume?.kind !== 'combat') return this.driveUntilYield();
    this.pendingResume = null;
    // Exact OG combat_after.cpp:36, 54-62, 226:
    // v1(0x7EC7): 0 = won, 129 (0x81) = fled, 128 (0x80) = party defeated
    this.v1Set(0x7ec7, outcome === 'victory' ? 0 : outcome === 'fled' ? 129 : 128);
    this.v1Set(0x7ec8, Math.max(0, defeatedCount) & 0xff);
    // Clear combat modifier bytes (0x7ECB, 0x7F70..0x7F72, 0x7EE3, 0x7EE6)
    this.v1Set(0x7ecb, 0);
    this.v1Set(0x7f70, 0);
    this.v1Set(0x7f71, 0);
    this.v1Set(0x7f72, 0);
    this.v1Set(0x7ee3, 0);
    this.v1Set(0x7ee6, 0);
    // Exact OG combat_after.cpp:245-251: if preservesHostiles (0x4BAA) == 0,
    // remove any party member still marked hostile (side === 1) after combat cleanup.
    if (outcome === 'victory' && this.v0Get(0x4baa) === 0) {
      for (let i = this.party.length - 1; i >= 0; i--) {
        if (this.party[i].side === 1) {
          this.party.splice(i, 1);
        }
      }
      if (this.curCharIdx >= this.party.length) {
        this.curCharIdx = Math.max(0, this.party.length - 1);
      }
      this.noChar = this.party.length === 0;
    }
    this.pendingMonsters = [];
    this.lootCredits = 0;
    this.lootItemTypes = [];
    if (outcome === 'defeat') this.partyLost = true;
    return this.driveUntilYield();
  }

  public resumeSpaceCombat(result: {
    outcome: 'victory' | 'boarded' | 'escaped' | 'defeat';
    enemyControlDown?: boolean;
    enemyEnginesDown?: boolean;
  }): EclVmYield {
    if (this.pendingResume?.kind !== 'space_combat') return this.driveUntilYield();
    this.pendingResume = null;
    // Exact space_combat.cpp:984-986 & ECL3_B52 0x8075..0x8085 variables:
    // v0(0x4D7C) = 1 if boarded, 0 otherwise; v0(0x4BBA) = 0 on win/board, 1 on flee/defeat
    // v0(0x4D70) = enemy Control HP (0 if knocked out); v0(0x4D76) = enemy Engines HP (0 if knocked out)
    this.v0Set(0x4d7c, result.outcome === 'boarded' ? 1 : 0);
    this.v0Set(0x4bba, result.outcome === 'victory' || result.outcome === 'boarded' ? 0 : 1);
    this.v0Set(0x4d70, result.enemyControlDown ? 0 : 50);
    this.v0Set(0x4d76, result.enemyEnginesDown ? 0 : 50);
    return this.driveUntilYield();
  }

  public resumeModal(): EclVmYield {
    this.pendingResume = null;
    return this.driveUntilYield();
  }

  // --- Core Bytecode Execution Loop ---

  private flushBuffers(): { textBuffer: EclPrintChunk[]; sideEffects: EclSideEffect[] } {
    const textBuffer = this.printBuffer;
    const sideEffects = this.sideEffects;
    this.printBuffer = [];
    this.sideEffects = [];
    return { textBuffer, sideEffects };
  }

  private driveUntilYield(): EclVmYield {
    let steps = 0;

    while (steps < MAX_STEPS_WITHOUT_YIELD) {
      if (this.partyLost) {
        const bufs = this.flushBuffers();
        this.phase = { kind: 'idle' };
        return { kind: 'party_lost', ...bufs };
      }

      if (!this.stop) {
        steps++;
        const yielded = this.stepInstruction();
        if (yielded) return yielded;
        continue;
      }

      // Current entry vector finished (EXIT / CLEAR_EXIT / LOAD_ECL)! Advance phase machine.
      this.stop = false;

      if (this.newBlock) {
        this.newBlock = false;
        this.pictureId = null;
        this.refreshMapByte();
        this.v1Set(0x7ed5, 0);
        this.savedCurCharIdx = this.curCharIdx;
        // Skip arrival `look` on LOAD_ECL handoffs where the landing tile itself is a return-prompt
        // or elevator/airshaft exit event that should NOT immediately re-fire before the player steps!
        const ev = this.mapByte & 63;
        const skipArrivalLook =
          (this.eclKey === 'ECL2_B33' && this.v0Get(0x4c4f) === 1 && ev === 5) ||
          (this.eclKey === 'ECL2_B32' && this.v0Get(0x4c4f) === 1 && ev === 7) ||
          (this.eclKey === 'ECL5_B83' && this.x === 0 && this.y === 0 && ev === 7) ||
          (this.eclKey === 'ECL6_B98' && this.v0Get(0x4c10) === 1 && ev === 7) ||
          (this.eclKey === 'ECL6_B97' && this.v0Get(0x4c10) === 1);
        this.phase = { kind: 'enter_block', stage: 'init', skipArrivalLook };
        this.pc = this.entries[4];
        continue;
      }

      if (this.phase.kind === 'enter_block') {
        if (this.phase.stage === 'init') {
          this.v0Set(0x4bf2, this.blockId);
          this.phase = { kind: 'enter_block', stage: 'pre', skipArrivalLook: this.phase.skipArrivalLook };
          this.pc = this.entries[0];
          continue;
        }
        if (this.phase.stage === 'pre' && !this.phase.skipArrivalLook) {
          this.phase = { kind: 'enter_block', stage: 'look' };
          this.pc = this.entries[1];
          continue;
        }
        // Finished init -> pre -> look
        this.curCharIdx = this.savedCurCharIdx;
        this.prevMode = this.mode;
        this.phase = { kind: 'idle' };
        const bufs = this.flushBuffers();
        return { kind: 'idle', ...bufs };
      }

      if (this.phase.kind === 'player_step') {
        if (this.phase.stage === 'pre') {
          // MoveAttempt (adventure.cpp:443-460)
          if (this.mode === 3) {
            if (this.v1Get(0x7ec9) < 0xff) {
              const dir = ((this.facing % 8) + 8) % 8;
              const mx = Math.max(0, Math.min(0x25, this.v0Get(0x4bc3) + DX_8[dir]));
              const my = Math.max(0, Math.min(0x0e, this.v0Get(0x4bc4) + DY_8[dir]));
              this.v0Set(0x4bc3, mx);
              this.v0Set(0x4bc4, my);
            } else {
              this.v1Set(0x7ec9, 0);
            }
          } else if (this.mode === 4) {
            if (this.v1Get(0x7ec9) < 0xff) {
              if (this.isPassable(this.x, this.y, this.facing)) {
                this.stepForwardRaw();
              }
            } else {
              this.v1Set(0x7ec9, 0);
            }
            this.pictureId = null;
          }
          // If stepping backwards, restore forward facing after moving
          if (!this.phase.forward) {
            this.facing = (this.facing + 4) % 8;
            this.refreshWallAhead();
          }
          this.phase = { ...this.phase, stage: 'look' };
          this.pc = this.entries[1];
          continue;
        }
        this.phase = { kind: 'idle' };
        const bufs = this.flushBuffers();
        return { kind: 'idle', ...bufs };
      }

      if (this.phase.kind === 'look_only') {
        this.v1Set(0x7eca, this.phase.savedSearch);
        this.phase = { kind: 'idle' };
        const bufs = this.flushBuffers();
        return { kind: 'idle', ...bufs };
      }

      this.phase = { kind: 'idle' };
      const bufs = this.flushBuffers();
      return { kind: 'idle', ...bufs };
    }

    // Safety guard (D-0079): break infinite loop cleanly
    this.phase = { kind: 'idle' };
    const bufs = this.flushBuffers();
    return { kind: 'idle', ...bufs };
  }

  private byteAt(addr: number): number {
    const off = addr - ECL_BASE;
    if (off < 0 || off >= this.scriptMem.length) return 0;
    return this.scriptMem[off];
  }

  private decodeArgsAt(pcStart: number, n: number): { args: EclOperand[]; nextPc: number } {
    let pc = pcStart;
    const args: EclOperand[] = [];
    for (let k = 0; k < n; k++) {
      const type = this.byteAt(pc + 1);
      const lo = this.byteAt(pc + 2);
      pc += 2;
      const op: EclOperand = { type, lo };
      if (type === 1 || type === 2 || type === 3 || type === 5 || type === 0x81) {
        pc += 1;
        op.hi = this.byteAt(pc);
      } else if (type === 4) {
        op.hi = this.byteAt(pc + 1);
        op.b2 = this.byteAt(pc + 2);
        op.b3 = this.byteAt(pc + 3);
        pc += 3;
      } else if (type === 0x80) {
        const startOff = pc + 1 - ECL_BASE;
        op.text = unpackEclText(this.scriptMem, Math.max(0, startOff), lo);
        pc += lo;
      }
      args.push(op);
    }
    return { args, nextPc: pc };
  }

  private decode(n: number): EclOperand[] {
    const { args, nextPc } = this.decodeArgsAt(this.pc, n);
    this.pc = (nextPc + 1) & 0xffff;
    return args;
  }

  private decodeVar(k: number): { first: EclOperand[]; rest: EclOperand[] } {
    const first = this.decode(k);
    const n = this.valueOf(first[first.length - 1]) & 0xff;
    this.pc = (this.pc - 1) & 0xffff;
    const rest = this.decode(Math.min(63, n));
    return { first, rest };
  }

  private skipSizeAt(addr: number): number {
    const n = skipArgsCount(this.byteAt(addr));
    if (n < 0) return 1;
    const { nextPc } = this.decodeArgsAt(addr, n);
    return nextPc + 1 - addr;
  }

  private valueOf(a: EclOperand): number {
    switch (a.type) {
      case 0:
        return a.lo & 0xff;
      case 1:
        return this.readVar(operandWord(a), 1);
      case 2:
        return operandWord(a);
      case 3:
        return this.readVar(operandWord(a), 2);
      case 4: {
        const low = ((a.lo | ((a.hi ?? 0) << 8)) << 16) >> 16;
        return ((((a.b3 ?? 0) << 24) + ((a.b2 ?? 0) << 16) + low) >>> 0);
      }
      case 5:
        return this.readVar(operandWord(a), 4);
      case 0x81:
        return operandWord(a);
      default:
        return 0;
    }
  }

  private stringsOf(ops: EclOperand[]): string[] {
    const out: string[] = [];
    for (const a of ops) {
      if (a.type === 0x80) out.push(a.text ?? '');
      else if (a.type === 0x81) out.push(this.getStringVar(operandWord(a)));
    }
    return out;
  }

  private compareInts(x: number, y: number): void {
    const sx = x | 0;
    const sy = y | 0;
    this.flags = [sx === sy, sx !== sy, sx < sy, sx > sy, sx <= sy, sx >= sy];
  }

  private statusToOgCode(st: Character['status']): number {
    // Exact 1990 OG character status byte (+0xD4 / 0x7D00):
    // 1=Okay, 2=Gone, 3=Dead, 4=Dying, 5=Unconscious (wakes on rest), 6=Fled, 7=Poisoned, 8=Comatose (clinic only)
    switch (st) {
      case 'Okay': return 1;
      case 'Dead': return 3;
      case 'Dying': return 4;
      case 'Unconscious': return 5;
      case 'Fled': return 6;
      case 'Poisoned': return 7;
      case 'Comatose': return 8;
      default: return 1;
    }
  }

  private ogCodeToStatus(code: number): Character['status'] {
    switch (code & 0x7f) {
      case 1: return 'Okay';
      case 2:
      case 3: return 'Dead';
      case 4: return 'Dying';
      case 5: return 'Unconscious';
      case 6: return 'Fled';
      case 7: return 'Poisoned';
      case 8: return 'Comatose';
      default: return 'Comatose';
    }
  }

  private advanceEclClockVars(n: number, unit: number): void {
    // Exact OG game.cpp:629-650: vars0[0xC6..0xCC] with radices [10, 10, 6, 24, 30, 12, 100]
    const radices = [10, 10, 6, 24, 30, 12, 100];
    // unit: 1=minute (index 1, wait: 0=round, 1=minute(10m?), 2=10min, 3=hour, 4=day)
    const idx = Math.max(0, Math.min(radices.length - 1, unit));
    let carry = Math.max(0, n);
    for (let i = idx; i < radices.length && carry > 0; i++) {
      const addr = 0x4bc6 + i;
      const sum = this.v0Get(addr) + carry;
      this.v0Set(addr, sum % radices[i]);
      carry = Math.floor(sum / radices[i]);
    }
  }

  private evalSeededSkillCheck(total: number, diff: number): { roll: number; tier: number; margin: number } {
    // Exact OG combat_rules.cpp:101-127 deterministic skill_check using VM rngSeed
    const roll = this.nextRand(100) + 1;
    const modTotal = Math.max(0, total - Math.max(0, diff - 2) * 15);
    const tier =
      roll <= Math.floor(modTotal / 5)
        ? 3
        : roll <= modTotal
        ? 2
        : roll >= 96
        ? 0
        : 1;
    return { roll, tier, margin: modTotal - roll };
  }

  private readVar(addr: number, size: number): number {
    const readBuf = (buf: Uint8Array, off: number): number => {
      let v = 0;
      for (let i = 0; i < size; i++) {
        v |= (off + i >= 0 && off + i < buf.length ? buf[off + i] : 0) << (8 * i);
      }
      return v >>> 0;
    };
    if (addr >= 0x4b00 && addr <= 0x4eff) {
      if (addr === 0x4bea) return this.facing;
      return readBuf(this.vars0, addr - 0x4b00);
    }
    if (addr >= 0x7c00 && addr <= 0x7fff) {
      const k = addr - 0x7c00;
      const ch = this.party[this.curCharIdx] ?? null;
      if (ch) {
        if (k >= 0x10 && k <= 0x16) return (ch.abilities[k - 0x10] ?? 10) & 0xff;
        if (k === 0x26) return ch.gender === 'female' ? 1 : 0;
        if (k === 0x27) return ch.raceId & 0xff;
        if (k === 0x28) return ch.careerId & 0xff;
        if (k === 0x29) return ch.level & 0xff;
        if (k === 0x2b) return ch.credits >>> 0;
        if (k === 0x2f) return ch.xp >>> 0;
        if (k === 0x45) return ch.hpMax & 0xffff;
        if (k === 0x4c) return ch.isNpc ? 0x80 : 0;
        if (k === 0x100) return this.noChar ? 0 : this.statusToOgCode(ch.status);
        if (k === 0x10c) return (ch.side & 1) | (ch.isNpc ? 0x40 : 0);
        if (k === 0x119) return ch.hpCurrent & 0xff;
        if (k === 0x11b) return ch.baseMove & 0xff;
        if (k === 0x2b1) return this.curCharIdx;
      }
      if (k === 0x312) return this.eclFile;
      if (k === 0x33e) return this.party.length;
      return readBuf(this.vars1, k);
    }
    if (addr >= 0x7a00 && addr <= 0x7bff) {
      return readBuf(this.vars2, addr - 0x7a00);
    }
    if (addr >= ECL_BASE && addr <= 0xa400) {
      let v = 0;
      for (let i = 0; i < size; i++) v |= this.byteAt(addr + i) << (8 * i);
      return v >>> 0;
    }
    switch (addr) {
      case 0x033d:
        return this.facing;
      case 0xc04b:
        return this.x & 0xff;
      case 0xc04c:
        return this.y & 0xff;
      case 0xc04d:
        return this.v0Get(0x4be6) ? Math.floor(this.facing / 2) : this.facing;
      case 0xc04e:
        return this.wallAhead;
      case 0xc04f:
        return this.mapByte;
      default:
        return 0;
    }
  }

  private setVar(type: number, value: number, addr: number): void {
    const size = sizeOfType(type);
    const writeBuf = (buf: Uint8Array, off: number): void => {
      for (let i = 0; i < size; i++) {
        if (off + i >= 0 && off + i < buf.length) buf[off + i] = (value >>> (8 * i)) & 0xff;
      }
    };
    if (addr >= 0x4b00 && addr <= 0x4eff) {
      if (addr === 0x4be6 && (value & 0xff) !== this.v0Get(0x4be6)) {
        this.prevMode = this.mode;
        const lo = value & 0xff;
        this.mode = lo === 0xa2 || lo === 0xa8 ? 3 : value === 0x70 ? 9 : 4;
      }
      writeBuf(this.vars0, addr - 0x4b00);
      return;
    }
    if (addr >= 0x7c00 && addr <= 0x7fff) {
      const k = addr - 0x7c00;
      writeBuf(this.vars1, k);
      if (k === 0x312) {
        this.eclFile = value & 0xff;
      }
      const ch = this.party[this.curCharIdx] ?? null;
      if (ch) {
        if (k >= 0x10 && k <= 0x16) ch.abilities[k - 0x10] = Math.max(3, Math.min(25, value & 0xff));
        else if (k === 0x2b) ch.credits = Math.max(0, value | 0);
        else if (k === 0x2f) ch.xp = Math.max(0, value | 0);
        else if (k === 0x100) {
          ch.status = this.ogCodeToStatus(value);
          if (ch.status === 'Okay') ch.negativeHp = 0;
        }
        else if (k === 0x10c) ch.side = (value & 1) as 0 | 1;
        else if (k === 0x119) ch.hpCurrent = Math.min(ch.hpMax, value & 0xffff);
      }
      return;
    }
    if (addr >= 0x7a00 && addr <= 0x7bff) {
      writeBuf(this.vars2, addr - 0x7a00);
      return;
    }
    if (addr >= ECL_BASE && addr <= 0xa400) {
      for (let i = 0; i < size; i++) {
        const off = addr + i - ECL_BASE;
        if (off >= 0 && off < this.scriptMem.length) this.scriptMem[off] = (value >>> (8 * i)) & 0xff;
      }
      return;
    }
    if (addr <= 0xbf68) return;
    switch (addr) {
      case 0xc04b:
        this.x = (value << 24) >> 24;
        this.refreshMapByte();
        break;
      case 0xc04c:
        this.y = (value << 24) >> 24;
        this.refreshMapByte();
        break;
      case 0xc04d: {
        let v = value & 0xff;
        while (v > 3) v -= 4;
        this.facing = 2 * v;
        this.refreshWallAhead();
        break;
      }
      default:
        break;
    }
  }

  private getStringVar(addr: number): string {
    if (addr === 0x7c00) {
      return this.party[this.curCharIdx]?.name ?? 'Operative';
    }
    let out = '';
    for (let i = 0; i < 255; i++) {
      const a = addr + i;
      let c = 0;
      if (addr >= 0x4b00 && addr <= 0x4eff) c = this.vars0[a - 0x4b00] ?? 0;
      else if (addr >= 0x7c00 && addr <= 0x7fff) c = this.vars1[a - 0x7c00] ?? 0;
      else if (addr >= 0x7a00 && addr <= 0x7bff) c = this.vars2[a - 0x7a00] ?? 0;
      else if (addr >= ECL_BASE && addr <= 0xa400) c = this.byteAt(a);
      if (!c) break;
      out += String.fromCharCode(c);
    }
    return out;
  }

  private setStringVar(addr: number, s: string): void {
    if (addr === 0x7c00) {
      const ch = this.party[this.curCharIdx];
      if (ch) ch.name = s.slice(0, 15);
      return;
    }
    for (let i = 0; i <= s.length; i++) {
      const a = addr + i;
      const c = i < s.length ? s.charCodeAt(i) & 0xff : 0;
      if (a >= 0x4b00 && a <= 0x4eff) this.vars0[a - 0x4b00] = c;
      else if (a >= 0x7c00 && a <= 0x7fff) this.vars1[a - 0x7c00] = c;
      else if (a >= 0x7a00 && a <= 0x7bff) this.vars2[a - 0x7a00] = c;
      else if (a >= ECL_BASE && a - ECL_BASE < this.scriptMem.length) {
        this.scriptMem[a - ECL_BASE] = c;
      }
    }
  }

  private eclExit(): void {
    if (this.setCharActive) {
      this.curCharIdx = this.savedCurCharIdx;
      this.setCharActive = false;
    }
    this.stop = true;
    this.pc = (this.pc + 1) & 0xffff;
    this.gosubStack = [];
  }

  private applyDamageToChar(ch: Character, dmg: number): void {
    // Exact OG eclmenu.pas:1035 / game.cpp:517: ECL damage only affects active ('Okay') characters
    if (dmg <= 0 || ch.status !== 'Okay') return;
    if (ch.hpCurrent > dmg) {
      ch.hpCurrent -= dmg;
      return;
    }
    const over = dmg - Math.max(0, ch.hpCurrent);
    ch.hpCurrent = 0;
    ch.negativeHp = Math.max(0, ch.negativeHp || 0) + over;
    if (ch.negativeHp >= 30) ch.status = 'Dead';
    else if (ch.negativeHp >= 10) ch.status = 'Comatose';
    else if (ch.negativeHp > 0) ch.status = 'Dying';
    else ch.status = 'Unconscious';
  }

  private stepInstruction(): EclVmYield | null {
    const at = this.pc;
    const addrHex = `0x${at.toString(16).toUpperCase().padStart(4, '0')}`;
    const op = this.byteAt(at);

    switch (op) {
      case 0x00: // EXIT
        this.eclExit();
        return null;

      case 0x01: { // GOTO
        const a = this.decode(1);
        this.pc = operandWord(a[0]);
        return null;
      }

      case 0x02: { // GOSUB
        const a = this.decode(1);
        this.gosubStack.push(this.pc);
        this.pc = operandWord(a[0]);
        return null;
      }

      case 0x03: { // COMPARE
        const a = this.decode(2);
        if (isStringOperand(a[0]) || isStringOperand(a[1])) {
          const s = this.stringsOf(a);
          const s0 = s[0] ?? '';
          const s1 = s[1] ?? '';
          this.compareInts(s0 < s1 ? -1 : s0 > s1 ? 1 : 0, 0);
        } else {
          this.compareInts(this.valueOf(a[0]) | 0, this.valueOf(a[1]) | 0);
        }
        return null;
      }

      case 0x04: case 0x05: case 0x06: case 0x07: { // ADD SUB DIV MUL
        const a = this.decode(3);
        const x = this.valueOf(a[0]) | 0;
        const y = this.valueOf(a[1]) | 0;
        let r = 0;
        if (op === 0x04) r = (x + y) | 0;
        else if (op === 0x05) r = (y - x) | 0; // OG SUB: y - x (interp.cpp:365)
        else if (op === 0x07) r = Math.imul(x, y);
        else if (op === 0x06) {
          if (y !== 0) {
            r = Math.trunc(x / y);
            const rem = x % y;
            for (let i = 0; i < 4; i++) this.v1Set(0x7f3f + i, (rem >>> (8 * i)) & 0xff);
          }
        }
        this.setVar(a[2].type, r >>> 0, operandWord(a[2]));
        return null;
      }

      case 0x08: { // RANDOM
        const a = this.decode(2);
        let v = this.valueOf(a[0]) & 0xff;
        if (v < 0xff) v += 1;
        const r = this.nextRand(v) & 0xff;
        this.setVar(a[1].type, r, operandWord(a[1]));
        return null;
      }

      case 0x09: { // SAVE
        const a = this.decode(2);
        if (isStringOperand(a[0])) {
          this.setStringVar(operandWord(a[1]), this.stringsOf([a[0]])[0] ?? '');
        } else {
          this.setVar(a[1].type, this.valueOf(a[0]), operandWord(a[1]));
        }
        return null;
      }

      case 0x0a: { // SET_CHAR
        this.setCharActive = true;
        const a = this.decode(1);
        const v = this.valueOf(a[0]) & 0xff;
        const idx = v & 0x7f;
        if (idx < this.party.length) {
          this.curCharIdx = idx;
          this.noChar = false;
        } else {
          this.noChar = true;
        }
        return null;
      }

      case 0x0b: { // ADD_MONSTERS id, count, pic
        const a = this.decode(3);
        const monsterId = this.valueOf(a[0]) & 0xff;
        const count = this.valueOf(a[1]) & 0xff;
        const picId = this.valueOf(a[2]) & 0xff;
        if (count > 0) {
          this.pendingMonsters.push({ monsterId, count, picId });
        }
        return null;
      }

      case 0x0c: { // SPRITE_START sprite, maxDist, pic, mask
        const a = this.decode(4);
        const spriteId = this.valueOf(a[0]) & 0xff;
        const maxDist = this.valueOf(a[1]) & 0xff;
        const spritePic = this.valueOf(a[2]) & 0xff;
        const approachMask = this.valueOf(a[3]) & 0xff;
        const dist = Math.min(maxDist, this.stepsAhead(this.x, this.y, this.facing));
        this.v1Set(0x7ec0, maxDist);
        this.v1Set(0x7ec1, dist);
        this.sprite = {
          active: true,
          spriteId,
          spritePic,
          maxDist,
          currentDist: dist,
          approachMask,
        };
        this.sideEffects.push({
          kind: 'sprite_start',
          data: { spriteId, spritePic, maxDist, dist, approachMask, addrHex },
        });
        return null;
      }

      case 0x0d: { // SPRITE_ADVANCE
        if (this.v1Get(0x7ec1) > 0) {
          const next = this.v1Get(0x7ec1) - 1;
          this.v1Set(0x7ec1, next);
          this.sprite.currentDist = next;
          this.sideEffects.push({ kind: 'sprite_advance', data: { dist: next } });
        }
        this.pc = (this.pc + 1) & 0xffff;
        return null;
      }

      case 0x0e: { // PICTURE
        const a = this.decode(1);
        const pid = this.valueOf(a[0]) & 0xff;
        this.pictureId = pid === 255 ? null : pid;
        this.sideEffects.push({ kind: 'picture', data: { pictureId: pid, eclKey: this.eclKey } });
        return null;
      }

      case 0x0f: { // INPUT_NUMBER
        const a = this.decode(2);
        this.pendingResume = {
          kind: 'input_number',
          destType: a[1].type,
          destAddr: operandWord(a[1]),
        };
        const bufs = this.flushBuffers();
        return { kind: 'input_number', addrHex, ...bufs };
      }

      case 0x10: { // INPUT_STRING
        const a = this.decode(2);
        this.pendingResume = { kind: 'input_string', destAddr: operandWord(a[1]) };
        const bufs = this.flushBuffers();
        return { kind: 'input_string', addrHex, ...bufs };
      }

      case 0x11: case 0x12: { // PRINT / PRINT_CLEAR
        const a = this.decode(1);
        const isLit = a[0].type === 0x80;
        let text = '';
        if (isStringOperand(a[0])) {
          text = this.stringsOf(a)[0] ?? '';
        } else {
          const v = this.valueOf(a[0]);
          if (a[0].type <= 1) text = String(v & 0xff);
          else if (a[0].type <= 3) text = String(v & 0xffff);
          else text = String(v | 0);
        }
        const clear = op === 0x12;
        if (clear && text.length === 0 && this.printBuffer.length > 0) {
          // Empty PRINT_CLEAR clears the text window
          this.printBuffer = [];
        } else if (text.length > 0) {
          this.printBuffer.push({
            eclKey: this.eclKey,
            addrHex,
            lineId: `${this.eclKey}_${at.toString(16).toUpperCase().padStart(4, '0')}`,
            text,
            clear,
            isLiteral: isLit,
          });
        }
        return null;
      }

      case 0x13: { // RETURN
        if (this.gosubStack.length === 0) {
          this.pc = (this.pc + 1) & 0xffff;
          this.eclExit();
        } else {
          this.pc = this.gosubStack.pop()!;
        }
        return null;
      }

      case 0x14: { // AND_COMPARE
        const a = this.decode(4);
        const eq = this.valueOf(a[0]) === this.valueOf(a[1]) && this.valueOf(a[2]) === this.valueOf(a[3]);
        this.flags = [eq, !eq, false, false, false, false];
        return null;
      }

      case 0x15: { // LIST_MENU dest, prompt, n, items...
        const { first, rest } = this.decodeVar(3);
        const prompt = this.stringsOf(first)[0] ?? '';
        const items = this.stringsOf(rest);
        this.pendingResume = {
          kind: 'menu',
          destType: first[0].type,
          destAddr: operandWord(first[0]),
        };
        const bufs = this.flushBuffers();
        return {
          kind: 'menu',
          addrHex,
          prompt,
          items,
          isActionMenu: false,
          isListMenu: true,
          ...bufs,
        };
      }

      case 0x16: case 0x17: case 0x18: case 0x19: case 0x1a: case 0x1b: { // IF_EQ..IF_GE
        this.pc = (this.pc + 1) & 0xffff;
        if (!this.flags[op - 0x16]) {
          this.pc = (this.pc + this.skipSizeAt(this.pc)) & 0xffff;
        }
        return null;
      }

      case 0x1c: // CLEAR_MONSTERS
        this.pc = (this.pc + 1) & 0xffff;
        this.pendingMonsters = [];
        this.lootCredits = 0;
        this.lootItemTypes = [];
        return null;

      case 0x1d: { // UNUSED_1D
        const a = this.decode(2);
        this.v0Set(0x4bb4, 0);
        this.v0Set(0x4bb5, 0);
        this.valueOf(a[1]);
        this.valueOf(a[0]);
        return null;
      }

      case 0x1e: { // PARTY_STAT
        const a = this.decode(6);
        this.setVar(a[2].type, 1, operandWord(a[2]));
        this.setVar(a[3].type, 8, operandWord(a[3]));
        this.setVar(a[4].type, 2, operandWord(a[4]));
        this.setVar(a[5].type, 0, operandWord(a[5]));
        return null;
      }

      case 0x1f: { // SPACE_COMBAT type, unused, a3, a4
        const a = this.decode(4);
        const enemyType = this.valueOf(a[0]) & 0xff;
        const a3 = this.valueOf(a[2]) & 0xff;
        const a4 = this.valueOf(a[3]) & 0xff;
        this.pendingResume = { kind: 'space_combat' };
        const bufs = this.flushBuffers();
        return { kind: 'space_combat', addrHex, enemyType, a3, a4, ...bufs };
      }

      case 0x20: { // LOAD_ECL
        const a = this.decode(1);
        const nextBlock = this.valueOf(a[0]) & 0xff;
        this.v0Set(0x4bf2, this.blockId);
        this.loadBlock(nextBlock, false);
        this.stop = true;
        this.newBlock = true;
        return null;
      }

      case 0x21: { // LOAD_GEO
        const a = this.decode(3);
        const a1 = this.valueOf(a[0]) & 0xff;
        const area = this.v0Get(0x4be6);
        if (a1 !== 0xff && a1 !== 0x7f && area !== 0xa2 && area !== 0xa8) {
          this.loadGeoById(a1);
        } else if (a1 === 0x7f) {
          this.v0Set(0x4bc5, 0x7f);
        }
        return null;
      }

      case 0x22: case 0x23: { // SKILL_CHECK_QUIET / SKILL_CHECK skill, who, difficulty (exact OG per-member roll!)
        const a = this.decode(3);
        const skillId = this.valueOf(a[0]) & 0xff;
        const who = this.valueOf(a[1]) & 0xff;
        const diff = this.valueOf(a[2]) & 0xff;
        let bestIdx = who === 0 ? this.curCharIdx : this.party.length;
        let bestTier = 0;
        let bestMargin = -9999;
        const indices =
          who === 0
            ? [this.curCharIdx].filter((i) => i >= 0 && i < this.party.length)
            : this.party.map((_, i) => i);
        for (const i of indices) {
          const m = this.party[i];
          if (!m || m.status !== 'Okay') continue;
          const total = getSkillTotal(this.rules, m, skillId);
          const check = this.evalSeededSkillCheck(total, diff);
          if (check.tier > bestTier || (check.tier === bestTier && check.margin > bestMargin)) {
            bestTier = check.tier;
            bestMargin = check.margin;
            bestIdx = i;
          }
        }
        if (bestIdx >= this.party.length) bestIdx = 0;
        this.setVar(a[1].type, bestIdx, operandWord(a[1]));
        this.setVar(a[2].type, bestTier, operandWord(a[2]));
        this.sideEffects.push({
          kind: 'skill_check',
          data: { skillId, diff, quiet: op === 0x22, tier: bestTier, bestIdx },
        });
        return null;
      }

      case 0x24: case 0x4a: { // COMBAT / COMBAT_SOLO
        this.pc = (this.pc + 1) & 0xffff;
        this.pendingResume = { kind: 'combat' };
        const s8 = (v: number): number => ((v & 0xff) << 24) >> 24;
        const surpriseMask = this.v1Get(0x7ecb) & 0xff;
        const enemyHitMod = s8(this.v1Get(0x7f70));
        const partyHitMod = s8(this.v1Get(0x7f71));
        const partyMoveMod = s8(this.v1Get(0x7f72));
        // OG combat_turn.cpp:37 clears v1(0x7ECB) immediately after Round 1 initiative
        this.v1Set(0x7ecb, 0);
        const bufs = this.flushBuffers();
        return {
          kind: 'combat',
          addrHex,
          solo: op === 0x4a,
          monsters: [...this.pendingMonsters],
          lootCredits: this.lootCredits,
          lootItemTypes: [...this.lootItemTypes],
          sprite: { ...this.sprite },
          surpriseMask,
          enemyHitMod,
          partyHitMod,
          partyMoveMod,
          ...bufs,
        };
      }

      case 0x25: case 0x26: { // ON_GOTO / ON_GOSUB
        const { first, rest } = this.decodeVar(2);
        const idx = this.valueOf(first[0]) & 0xff;
        if (idx < rest.length) {
          const target = operandWord(rest[idx]);
          if (op === 0x26) this.gosubStack.push(this.pc);
          this.pc = target;
        }
        return null;
      }

      case 0x27: { // TREASURE credits, n, itemTypes...
        const { first, rest } = this.decodeVar(2);
        const cr = this.valueOf(first[0]) >>> 0;
        this.lootCredits += cr;
        const types = rest.map((r) => this.valueOf(r) & 0xff).filter((t) => t > 0 && t < 255);
        this.lootItemTypes.push(...types);
        this.sideEffects.push({ kind: 'treasure', data: { credits: cr, itemTypes: types } });
        return null;
      }

      case 0x28: { // ROB
        this.decode(3);
        return null;
      }

      case 0x29: { // WAIT
        this.pc = (this.pc + 1) & 0xffff;
        this.pendingResume = { kind: 'wait' };
        const bufs = this.flushBuffers();
        return { kind: 'wait', addrHex, ...bufs };
      }

      case 0x2a: { // LOAD_INDEXED base, index, dest
        const a = this.decode(3);
        const addr = (operandWord(a[0]) + this.valueOf(a[1])) & 0xffff;
        const v = this.readVar(addr, sizeOfType(a[2].type)) & 0xffff;
        this.setVar(a[2].type, v, operandWord(a[2]));
        return null;
      }

      case 0x2b: case 0x31: { // MENU / ACTION_MENU
        const { first, rest } = this.decodeVar(2);
        const items = this.stringsOf(rest);
        this.pendingResume = {
          kind: 'menu',
          destType: first[0].type,
          destAddr: operandWord(first[0]),
        };
        const bufs = this.flushBuffers();
        return {
          kind: 'menu',
          addrHex,
          prompt: op === 0x31 ? 'WHAT DO YOU DO?' : '',
          items,
          isActionMenu: op === 0x31,
          isListMenu: false,
          ...bufs,
        };
      }

      case 0x2c: { // YES_NO
        this.pc = (this.pc + 1) & 0xffff;
        this.pendingResume = { kind: 'yes_no' };
        const bufs = this.flushBuffers();
        return { kind: 'yes_no', addrHex, ...bufs };
      }

      case 0x2d: { // CALL (exact brctd-port selectors)
        const a = this.decode(1);
        const sel = (operandWord(a[0]) - 0x7fff) & 0xffff;
        if (sel === 0xadcc) {
          this.refreshMapByte(); // CALL 0x2DCB
        } else if (sel === 0x401f) {
          this.stepForwardRaw(); // CALL 0xC01E
        } else if (sel === 0x4019) {
          if (this.v0Get(0x4be6) === 0) this.refreshWallAhead(); // CALL 0xC018
        }
        return null;
      }

      case 0x2e: { // DAMAGE flags, dice, sides, bonus, a5 (exact OG interp.cpp:856-933!)
        const a = this.decode(5);
        const dFlags = this.valueOf(a[0]) & 0xff;
        const dice = this.valueOf(a[1]) & 0xff;
        const sides = this.valueOf(a[2]) & 0xff;
        const bonus = this.valueOf(a[3]) & 0xff;
        const a5 = this.valueOf(a[4]) & 0xff;
        let totalDmg = 0;
        const activeParty = this.party.filter((c) => c.status !== 'Dead');

        if ((dFlags & 0x80) === 0) {
          // Attack-roll mode: `dFlags` separate attacks (1d20 + a5 > AC) against random active party members
          const attackCount = Math.max(1, dFlags & 0x7f);
          for (let k = 0; k < attackCount && activeParty.length > 0; k++) {
            const target = activeParty[this.nextRand(activeParty.length)];
            const roll = this.nextRand(20) + 1 + a5;
            const targetAc = 10; // baseline AC threshold
            if (roll >= targetAc) {
              const dmg = this.rollDice(dice, sides) + bonus;
              this.applyDamageToChar(target, dmg);
              totalDmg += dmg;
            }
          }
          this.sideEffects.push({ kind: 'damage', data: { dmg: totalDmg, totalDmg, whole: false, attackMode: true } });
        } else {
          const dmg = this.rollDice(dice, sides) + bonus;
          const whole = (dFlags & 0x40) !== 0;
          const pickRandom = !whole && (a5 & 0x80) === 0;
          const targets = whole
            ? this.party
            : pickRandom && activeParty.length > 0
            ? [activeParty[this.nextRand(activeParty.length)]]
            : [this.party[this.curCharIdx] ?? this.party[0]].filter(Boolean);
          for (const m of targets) {
            const saveType = Math.max(0, ((a5 & 7) - 1)) % 5;
            const noSave = (dFlags & 0x20) !== 0;
            const saved = !noSave && rollSavingThrow(m.saves[saveType] ?? 14, dFlags & 0x1f).success;
            if (!saved) {
              this.applyDamageToChar(m, dmg);
              totalDmg += dmg;
            } else if ((dFlags & 0x10) !== 0) {
              const half = Math.max(1, Math.floor(dmg / 2));
              this.applyDamageToChar(m, half);
              totalDmg += half;
            }
          }
          this.sideEffects.push({ kind: 'damage', data: { dmg, totalDmg, whole } });
        }
        if (this.party.length > 0 && this.party.every((c) => c.hpCurrent <= 0)) {
          this.partyLost = true;
        }
        return null;
      }

      case 0x2f: case 0x30: { // AND / OR
        const a = this.decode(3);
        const x = this.valueOf(a[0]);
        const y = this.valueOf(a[1]);
        const r = (op === 0x2f ? x & y : x | y) & 0xff;
        this.compareInts(0, r);
        this.setVar(a[2].type, r, operandWord(a[2]));
        return null;
      }

      case 0x32: { // PARTY_HAS_ITEM
        const a = this.decode(1);
        const t = this.valueOf(a[0]) & 0xff;
        const has = this.party.some((m) => m.inventory.some((it) => it.itemType === t));
        this.flags = [has, !has, false, false, false, false];
        return null;
      }

      case 0x33: // NEWLINE
        if (this.printBuffer.length > 0) {
          this.printBuffer[this.printBuffer.length - 1].newlineAfter = true;
        }
        this.pc = (this.pc + 1) & 0xffff;
        return null;

      case 0x34: { // PASS_TIME n, unit (exact OG game.cpp:629-650 clock var carry!)
        const a = this.decode(2);
        const n = this.valueOf(a[0]) & 0xff;
        const unit = this.valueOf(a[1]) & 0xff;
        this.advanceEclClockVars(n, unit);
        this.sideEffects.push({ kind: 'pass_time', data: { n, unit } });
        return null;
      }

      case 0x35: { // STORE_INDEXED val, base, index
        const a = this.decode(3);
        const addr = (operandWord(a[1]) + this.valueOf(a[2])) & 0xffff;
        this.setVar(a[0].type, this.valueOf(a[0]) & 0xffff, addr);
        return null;
      }

      case 0x36: { // ADD_NPC id, val
        const a = this.decode(2);
        const npcId = this.valueOf(a[0]) & 0xff;
        const val = this.valueOf(a[1]) & 0xff;
        this.sideEffects.push({ kind: 'add_npc', data: { npcId, val } });
        return null;
      }

      case 0x37: { // LOAD_WALLS slot0, slot1, slot2
        const a = this.decode(3);
        const w0 = this.valueOf(a[0]) & 0xff;
        const w1 = this.valueOf(a[1]) & 0xff;
        const w2 = this.valueOf(a[2]) & 0xff;
        if (w0 > 0 && w0 < 255) this.wallDefId = w0;
        else if (w1 > 0 && w1 < 255) this.wallDefId = w1;
        else if (w2 > 0 && w2 < 255) this.wallDefId = w2;
        return null;
      }

      case 0x38: { // TEAM_MENU
        const a = this.decode(1);
        const menuMode = this.valueOf(a[0]) & 0xff;
        this.pendingResume = { kind: 'team_menu' };
        const bufs = this.flushBuffers();
        return { kind: 'team_menu', addrHex, menuMode, ...bufs };
      }

      case 0x39: { // PICK_CHARACTER
        const a = this.decode(1);
        const prompt = this.stringsOf(a)[0] ?? 'Select Operative';
        this.pendingResume = { kind: 'pick_character' };
        const bufs = this.flushBuffers();
        return { kind: 'pick_character', addrHex, prompt, ...bufs };
      }

      case 0x3a: // DELAY
        this.pc = (this.pc + 1) & 0xffff;
        return null;

      case 0x3d: // REDRAW
        this.pc = (this.pc + 1) & 0xffff;
        return null;

      case 0x3e: // REMOVE_CHAR
        this.pc = (this.pc + 1) & 0xffff;
        this.sideEffects.push({ kind: 'remove_char', data: { charIndex: this.curCharIdx } });
        return null;

      case 0x3f: { // LOGBOOK label, entryId
        const a = this.decode(2);
        const label = this.stringsOf(a)[0] ?? '';
        const entryId = this.valueOf(a[1]) & 0xffff;
        this.sideEffects.push({ kind: 'logbook', data: { entryId, label } });
        this.pendingResume = { kind: 'logbook' };
        const bufs = this.flushBuffers();
        return { kind: 'logbook', addrHex, entryId, label, ...bufs };
      }

      case 0x40: { // TAKE_ITEM scope, type (immediate mutation matching OG interp.cpp:1078-1106!)
        const a = this.decode(2);
        const scope = this.valueOf(a[0]) & 0xff;
        const v = this.valueOf(a[1]) & 0xff;
        const itemType = v & 0x7f;
        const oneOnly = (v & 0x80) !== 0;
        const targets =
          scope === 0
            ? [this.party[this.curCharIdx]].filter(Boolean)
            : this.party;
        let done = false;
        for (const ch of targets) {
          if (done) break;
          for (let i = 0; i < ch.inventory.length && !done; ) {
            const it = ch.inventory[i];
            if (it.itemType !== itemType) {
              i++;
              continue;
            }
            if (!it.ammoClip && (it.quantity ?? 0) > 1 && oneOnly) {
              it.quantity -= 1;
              i++;
            } else {
              ch.inventory.splice(i, 1);
            }
            if (oneOnly) done = true;
          }
        }
        this.sideEffects.push({ kind: 'take_item', data: { scope, itemType, oneOnly } });
        return null;
      }

      case 0x41: { // GIVE_XP scope, amount
        const a = this.decode(2);
        const scope = this.valueOf(a[0]) & 0xff;
        const amount = this.valueOf(a[1]) & 0xffff;
        this.sideEffects.push({ kind: 'give_xp', data: { scope, amount } });
        return null;
      }

      case 0x42: // CLEAR_EXIT
        this.refreshMapByte();
        this.eclExit();
        return null;

      case 0x43: { // SOUND
        const a = this.decode(1);
        const soundId = this.valueOf(a[0]) & 0xff;
        this.sideEffects.push({ kind: 'sound', data: { soundId } });
        return null;
      }

      case 0x44: // NOP
        this.pc = (this.pc + 1) & 0xffff;
        return null;

      case 0x45: { // WALL_DISTANCE dest, dir
        const a = this.decode(2);
        const dir = ((this.valueOf(a[1]) * 2) & 0xff) % 8;
        const dist = this.stepsAhead(this.x, this.y, dir);
        this.setVar(a[0].type, dist, operandWord(a[0]));
        return null;
      }

      case 0x46: { // LOOP_SET start, end
        const a = this.decode(2);
        this.loopPc = this.pc;
        this.v0Set(0x4cf6, this.valueOf(a[0]) & 0xff);
        this.v0Set(0x4cf7, this.valueOf(a[1]) & 0xff);
        return null;
      }

      case 0x47: { // LOOP_NEXT
        this.pc = (this.pc + 1) & 0xffff;
        const next = (this.v0Get(0x4cf6) + 1) & 0xff;
        this.v0Set(0x4cf6, next);
        if (next <= this.v0Get(0x4cf7)) {
          this.pc = this.loopPc;
        }
        return null;
      }

      case 0x48: { // STASH_ITEMS mode (0=stash, 1=restore) — immediate mutation matching OG interp.cpp:1163!
        const a = this.decode(1);
        const stash = (this.valueOf(a[0]) & 0xff) === 0;
        this.v0Set(0x4bb8, stash ? 1 : 0);
        for (const ch of this.party) {
          if (!Array.isArray(ch.stash)) ch.stash = [];
          if (stash) {
            ch.stash.unshift(...ch.inventory);
            ch.inventory = [];
          } else {
            ch.inventory.unshift(...ch.stash);
            ch.stash = [];
          }
        }
        this.sideEffects.push({ kind: 'stash_items', data: { stash } });
        return null;
      }

      case 0x49: { // SKILL_DAMAGE skill, scope, diff, dice, sides, bonus
        const a = this.decode(6);
        const skillId = this.valueOf(a[0]) & 0xff;
        const scope = this.valueOf(a[1]) & 0xff;
        const diff = this.valueOf(a[2]) & 0xff;
        const dice = this.valueOf(a[3]) & 0xff;
        const sides = this.valueOf(a[4]) & 0xff;
        const bonus = this.valueOf(a[5]) & 0xff;
        const targets = scope ? this.party : [this.party[this.curCharIdx]].filter(Boolean);
        let totalDmg = 0;
        for (const m of targets) {
          const tot = getSkillTotal(this.rules, m, skillId);
          if (evaluateSkillCheck(tot, diff).tier < 2) {
            const d = (this.rollDice(dice, sides) + bonus) & 0xff;
            this.applyDamageToChar(m, d);
            totalDmg += d;
          }
          if (scope === 0) this.stop = true;
        }
        this.sideEffects.push({ kind: 'damage', data: { skillId, diff, totalDmg, scope } });
        return null;
      }

      case 0x4b: { // SHOP n
        const a = this.decode(1);
        const shopId = this.valueOf(a[0]) & 0xff;
        this.pendingResume = { kind: 'shop' };
        const bufs = this.flushBuffers();
        return { kind: 'shop', addrHex, shopId, ...bufs };
      }

      case 0x4c: { // SET_MODE mode, picture
        const a = this.decode(2);
        const m = this.valueOf(a[0]) & 0xff;
        const pic = this.valueOf(a[1]) & 0xff;
        this.v0Set(0x4ba6, m);
        if (m === 0) this.mode = 4;
        else if (m === 2) this.mode = 9;
        else if (m === 3) this.mode = 10;
        else if (m === 4) this.mode = 3;
        this.pictureId = pic === 255 ? null : pic;
        this.sideEffects.push({ kind: 'set_mode', data: { mode: this.mode, rawMode: m, pictureId: pic } });
        return null;
      }

      default:
        // Unknown / unsupported opcode: exit cleanly rather than hanging
        this.eclExit();
        return null;
    }
  }
}
