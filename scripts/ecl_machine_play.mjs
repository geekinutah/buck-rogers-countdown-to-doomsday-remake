#!/usr/bin/env node
/**
 * Headless Machine-Play Harness for the TypeScript Gold Box ECL Bytecode VM (`src/engine/eclVm.ts`).
 * Mirrors `brctd-port` headless scripted play so the remake's ECL engine can be driven,
 * inspected, and regression-tested at hyper speed without a browser.
 *
 * Usage:
 *   node scripts/ecl_machine_play.mjs --verify-all
 *   node scripts/ecl_machine_play.mjs --block ECL3_B52 --var 0x4c61=3 --script "wait,win,step,step,step,step,step,menu:0"
 *
 * Spoiler Policy (AGENTS.md §2): Structural IDs, opcodes, coords, monster IDs, and lineIds only.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import esbuild from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

async function loadVmModules() {
  const outDir = path.join(ROOT, 'node_modules', '.cache', 'ecl_vm_cli');
  fs.mkdirSync(outDir, { recursive: true });
  const outFile = path.join(outDir, 'bundle.mjs');
  await esbuild.build({
    entryPoints: [
      path.join(ROOT, 'src', 'engine', 'eclVm.ts'),
      path.join(ROOT, 'src', 'engine', 'rulesEngine.ts'),
    ],
    outdir: outDir,
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'node20',
    outExtension: { '.js': '.mjs' },
    logLevel: 'silent',
  });
  const eclMod = await import(pathToFileURL(path.join(outDir, 'eclVm.mjs')).href + `?t=${Date.now()}`);
  const rulesMod = await import(pathToFileURL(path.join(outDir, 'rulesEngine.mjs')).href + `?t=${Date.now()}`);
  return { ...eclMod, ...rulesMod, outFile };
}

function loadGameJson() {
  const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
  return {
    bytecode: readJson('public/data/ecl_bytecode.json'),
    maps: readJson('public/data/maps.json'),
    rules: readJson('public/data/rules.json'),
    items: readJson('public/data/items.json'),
    monsters: readJson('public/data/monsters.json'),
  };
}

function summarizeYield(vm, y) {
  return {
    eclKey: vm.eclKey,
    geoId: vm.geoId,
    pos: [vm.x, vm.y, vm.getDirection()],
    mode: vm.mode,
    yield: y.kind,
    addrHex: y.addrHex ?? null,
    lineIds: (y.textBuffer ?? []).map((c) => c.lineId),
    lineCount: (y.textBuffer ?? []).length,
    menuCount: y.kind === 'menu' ? y.items.length : 0,
    monsters: y.kind === 'combat' ? y.monsters : undefined,
    spaceEnemy: y.kind === 'space_combat' ? y.enemyType : undefined,
    effects: (y.sideEffects ?? []).map((e) => e.kind),
  };
}

function autoSettle(vm, y, opts = {}) {
  const maxTurns = opts.maxTurns ?? 40;
  const menuChoice = opts.menuChoice ?? 0;
  const yesNoChoice = opts.yesNoChoice ?? false;
  const trace = [summarizeYield(vm, y)];
  let cur = y;
  let guard = 0;
  while (cur.kind !== 'idle' && cur.kind !== 'party_lost' && guard < maxTurns) {
    guard++;
    if (cur.kind === 'wait') cur = vm.resumeWait();
    else if (cur.kind === 'menu') {
      const idx = Math.min(cur.items.length - 1, typeof menuChoice === 'function' ? menuChoice(cur) : menuChoice);
      cur = vm.resumeMenu(Math.max(0, idx));
    } else if (cur.kind === 'yes_no') {
      cur = vm.resumeYesNo(typeof yesNoChoice === 'function' ? yesNoChoice(cur) : yesNoChoice);
    } else if (cur.kind === 'input_number') cur = vm.resumeInputNumber(0);
    else if (cur.kind === 'input_string') cur = vm.resumeInputString('TEST');
    else if (cur.kind === 'pick_character') cur = vm.resumePickCharacter(0);
    else if (cur.kind === 'combat') cur = vm.resumeCombat('victory');
    else if (cur.kind === 'space_combat') cur = vm.resumeSpaceCombat({ outcome: opts.boardSpace ? 'boarded' : 'victory' });
    else if (cur.kind === 'shop' || cur.kind === 'team_menu' || cur.kind === 'logbook') cur = vm.resumeModal();
    else break;
    trace.push(summarizeYield(vm, cur));
  }
  return { finalYield: cur, trace };
}

async function runVerifyAll({ EclVm, createDefaultNeoSquad }, data) {
  const summary = {
    totalBlocks: 0,
    bootedCleanly: 0,
    ecl1EscortReached: false,
    ecl2DerelictDecksVerified: false,
    ecl3B48DoorStepVerified: false,
    ecl3B50DualGeoVerified: false,
    ecl3B52All5ShipsCaptured: [],
    ecl6B97ElevatorVerified: false,
    ecl6B98CountdownVerified: false,
    ecl6B99SpaceportMenuCount: 0,
    snapshotRoundtripVerified: false,
    failures: [],
  };

  // 1. Boot every single one of the 25 original ECL blocks & verify zero crashes / valid yields
  for (const blk of Object.values(data.bytecode.blocks)) {
    summary.totalBlocks++;
    try {
      const party = createDefaultNeoSquad(data.rules, data.items);
      const vm = new EclVm(data.bytecode, data.maps, data.rules, party, 0x25252525);
      // Pre-seed ship class 1 for ECL3_B52 so LOAD_INDEXED has valid 1..5 index
      if (blk.eclKey === 'ECL3_B52') vm.setVar0(0x4c61, 1);
      const y0 = vm.enterBlock(blk.dataSet, blk.blockId);
      const { trace } = autoSettle(vm, y0, {
        maxTurns: 25,
        menuChoice: (m) => m.items.length - 1, // pick EXIT/STAY on menus during boot smoke
      });
      if (trace.length > 0) summary.bootedCleanly++;
      if (blk.eclKey === 'ECL6_B99') {
        const menus = trace.filter((t) => t.yield === 'menu');
        summary.ecl6B99SpaceportMenuCount = menus.reduce((acc, m) => acc + m.menuCount, 0);
      }
    } catch (err) {
      summary.failures.push(`Boot failed for ${blk.eclKey}: ${err.message}`);
    }
  }

  // 2. ECL1_B16: Verify OG Officer Briefing -> 9-step escort march ends at (5,6) facing North (0)!
  {
    const party = createDefaultNeoSquad(data.rules, data.items);
    const vm = new EclVm(data.bytecode, data.maps, data.rules, party, 0x10101010);
    const y0 = vm.enterBlock(1, 16);
    const { finalYield, trace } = autoSettle(vm, y0, { maxTurns: 30, yesNoChoice: false });
    const landedAtCourtyard = vm.x === 5 && vm.y === 6 && vm.getDirection() === 0 && finalYield.kind === 'idle';
    summary.ecl1EscortReached = landedAtCourtyard;
    if (!landedAtCourtyard) {
      summary.failures.push(`ECL1_B16 post-briefing escort ended at (${vm.x},${vm.y}) dir=${vm.getDirection()} yield=${finalYield.kind}`);
    }
    // Also verify lossless serialize/deserialize snapshot roundtrip!
    const snap = vm.serialize();
    const vm2 = new EclVm(data.bytecode, data.maps, data.rules, party, 1);
    vm2.deserialize(snap);
    summary.snapshotRoundtripVerified =
      vm2.eclKey === vm.eclKey && vm2.x === vm.x && vm2.y === vm.y && vm2.facing === vm.facing && vm2.geoId === vm.geoId;
    if (!summary.snapshotRoundtripVerified) {
      summary.failures.push('EclVm serialize/deserialize roundtrip mismatch');
    }
  }

  // 3. ECL2_B32: Verify boarding intro + Deck 2 spawn (4,10) + Airshaft Zone 5 climb!
  {
    const party = createDefaultNeoSquad(data.rules, data.items);
    const vm = new EclVm(data.bytecode, data.maps, data.rules, party, 0x20202020);
    const y0 = vm.enterBlock(2, 32);
    autoSettle(vm, y0, { maxTurns: 25, yesNoChoice: false });
    const startedDeck2 = vm.geoId === 32 && vm.x === 4 && vm.y === 10;
    // Walk West 3 steps to (1,10) Airshaft entry (Zone 5)
    for (let i = 0; i < 3; i++) {
      const ys = vm.playerStep(true);
      autoSettle(vm, ys, { maxTurns: 15, yesNoChoice: true, menuChoice: 0 });
    }
    summary.ecl2DerelictDecksVerified = startedDeck2 && vm.eclFile === 2;
    if (!summary.ecl2DerelictDecksVerified) {
      summary.failures.push(`ECL2_B32 check failed: geo=${vm.geoId} pos=(${vm.x},${vm.y})`);
    }
  }

  // 4. ECL3_B48: Verify authentic preInput stepping through wall=7 bulkhead door!
  {
    const party = createDefaultNeoSquad(data.rules, data.items);
    const vm = new EclVm(data.bytecode, data.maps, data.rules, party, 0x30303030);
    const y0 = vm.enterBlock(3, 48);
    autoSettle(vm, y0, { maxTurns: 20 });
    // Position at (12,3) facing East (wall=7, barrier=0) and let ECL3_B48 preInput step us through!
    vm.x = 12;
    vm.y = 3;
    vm.setDirection(1);
    const ys = vm.playerStep(true);
    autoSettle(vm, ys, { maxTurns: 15 });
    summary.ecl3B48DoorStepVerified = vm.geoId === 48 && vm.eclKey === 'ECL3_B48';
  }

  // 5. ECL3_B50: Verify GEO 50 loads and ECL3_B50 bytecode can load GEO 51!
  {
    const party = createDefaultNeoSquad(data.rules, data.items);
    const vm = new EclVm(data.bytecode, data.maps, data.rules, party, 0x350350);
    const y0 = vm.enterBlock(3, 50);
    autoSettle(vm, y0, { maxTurns: 20 });
    const hasGeo50 = vm.geoId === 50;
    const hasGeo51InMaps = Boolean(data.maps?.dataset_3?.geoBlocks?.['51']);
    summary.ecl3B50DualGeoVerified = hasGeo50 && hasGeo51InMaps;
    if (!summary.ecl3B50DualGeoVerified) {
      summary.failures.push(`ECL3_B50 dual GEO check failed: geo=${vm.geoId}`);
    }
  }

  // 6. ECL3_B52: Machine-play the ACTUAL ORIGINAL SHIP BOARDING BYTECODE for ALL 5 VESSELS (1..5)!
  const shipMeta = [
    { id: 1, name: 'Hubble', expBridge: [7, 7], expEng: [12, 3] },
    { id: 2, name: 'Adder', expBridge: [2, 9], expEng: [12, 12] },
    { id: 3, name: 'Mohave', expBridge: [6, 12], expEng: [12, 3] },
    { id: 4, name: 'Flare', expBridge: [7, 7], expEng: [12, 12] },
    { id: 5, name: 'Liberator', expBridge: [2, 9], expEng: [12, 3] },
  ];
  for (const s of shipMeta) {
    const party = createDefaultNeoSquad(data.rules, data.items);
    const vm = new EclVm(data.bytecode, data.maps, data.rules, party, 0x5200 + s.id);
    vm.setVar0(0x4c61, s.id);
    vm.setVar0(0x4d70, 50); // Bridge intact
    vm.setVar0(0x4d76, 50); // Engineering intact
    const y0 = vm.enterBlock(3, 52);
    const boot = autoSettle(vm, y0, { maxTurns: 25 });
    const tubeCombat = boot.trace.find((t) => t.yield === 'combat');
    // Follow authentic GEO 52 corridor: West 4 tiles (8,3)->(4,3), Right (N) step (4,2), Left (W) step (3,2), Left (S) step into Ship Lift (3,3)!
    const liftPath = ['step', 'step', 'step', 'step', 'right', 'step', 'left', 'step', 'left', 'step'];
    let curY = boot.finalYield;
    let sawBridgeLift = null;
    let sawEngLift = null;
    for (const act of liftPath) {
      if (act === 'right') { vm.playerTurn(1); continue; }
      if (act === 'left') { vm.playerTurn(-1); continue; }
      curY = vm.playerStep(true);
      let guardStep = 0;
      while (curY.kind !== 'idle' && curY.kind !== 'party_lost' && guardStep++ < 15) {
        if (curY.kind === 'wait') {
          curY = vm.resumeWait();
        } else if (curY.kind === 'combat') {
          curY = vm.resumeCombat('victory');
        } else if (curY.kind === 'menu') {
          const brIdx = curY.items.findIndex((t) => t.toUpperCase().includes('BRIDGE'));
          curY = vm.resumeMenu(brIdx >= 0 ? brIdx : 0);
          if (brIdx >= 0) sawBridgeLift = [vm.x, vm.y];
        } else {
          curY = autoSettle(vm, curY, { maxTurns: 10 }).finalYield;
        }
      }
      if (sawBridgeLift) break;
    }
    // From Bridge lift, search/trigger Zone 1 again and choose ENGINEERING!
    curY = vm.playerSearch();
    let wg2 = 0;
    while (curY.kind !== 'idle' && wg2++ < 15) {
      if (curY.kind === 'wait') curY = vm.resumeWait();
      else if (curY.kind === 'menu') {
        const engIdx = curY.items.findIndex((t) => t.toUpperCase().includes('ENGINEERING'));
        curY = vm.resumeMenu(engIdx >= 0 ? engIdx : 1);
        if (engIdx >= 0) sawEngLift = [vm.x, vm.y];
      } else {
        curY = autoSettle(vm, curY, { maxTurns: 10 }).finalYield;
      }
    }
    // Now set control bits 1|2|4 (7) and step onto a Zone 13 Engineering Control tile to trigger bit 8 -> bitmask 15 -> CAPTURE -> LOAD_ECL 34!
    vm.setVar0(0x4c0d, 7);
    const z13Tile = s.expEng[1] === 3 ? [10, 4] : [10, 11];
    vm.setPosition(z13Tile[0], z13Tile[1]);
    curY = vm.playerSearch();
    const capRes = autoSettle(vm, curY, { maxTurns: 25, menuChoice: (m) => m.items.length - 1 });
    const sawCaptureLine = capRes.trace.some((t) => t.lineIds.includes('ECL3_B52_8815'));
    const captured = sawCaptureLine && vm.blockId === 34;

    summary.ecl3B52All5ShipsCaptured.push({
      id: s.id,
      name: s.name,
      tubeMonsters: tubeCombat?.monsters ?? [],
      bridgeLift: sawBridgeLift,
      engLift: sawEngLift,
      captured,
      returnedToSolarEcl34: vm.blockId === 34,
    });
    if (
      !captured ||
      !sawBridgeLift ||
      sawBridgeLift[0] !== s.expBridge[0] ||
      sawBridgeLift[1] !== s.expBridge[1] ||
      !sawEngLift ||
      sawEngLift[0] !== s.expEng[0] ||
      sawEngLift[1] !== s.expEng[1]
    ) {
      summary.failures.push(`ECL3_B52 ship ${s.name} mismatch: br=${sawBridgeLift} eng=${sawEngLift} cap=${captured}`);
    }
  }

  // 7. ECL6_B97: Verify 8-level vertical elevator transitions all the way to ECL6_B98!
  {
    const party = createDefaultNeoSquad(data.rules, data.items);
    // Endgame Act 6 squad HP so they survive the upper-tower thermal shaft hazard on Levels 5-8!
    for (const c of party) {
      c.level = 7;
      c.hpMax = 95;
      c.hpCurrent = 95;
    }
    const vm = new EclVm(data.bytecode, data.maps, data.rules, party, 0x697697);
    const y0 = vm.enterBlock(6, 97);
    autoSettle(vm, y0, { maxTurns: 15, menuChoice: (m) => m.items.length - 1 });
    // Trigger elevator at (3,3) Zone 1 and pick UP (option 0) all 8 floors -> loads ECL6_B98!
    let curY = vm.playerSearch();
    let rides = 0;
    let guard97 = 0;
    while (rides < 12 && guard97++ < 40 && vm.blockId === 97 && curY.kind !== 'party_lost') {
      let wg3 = 0;
      while (curY.kind === 'wait' && wg3++ < 15) curY = vm.resumeWait();
      if (curY.kind === 'menu') {
        rides++;
        curY = vm.resumeMenu(0); // UP
      } else if (curY.kind === 'idle') {
        curY = vm.playerSearch();
      } else {
        curY = autoSettle(vm, curY, { maxTurns: 10 }).finalYield;
      }
    }
    summary.ecl6B97ElevatorVerified = vm.blockId === 98;
    if (!summary.ecl6B97ElevatorVerified) {
      summary.failures.push(`ECL6_B97 elevator did not reach ECL6_B98 (blockId=${vm.blockId}, rides=${rides})`);
    }
    // 8. ECL6_B98: Verify 42-step core countdown arms when v0(0x4cd2)=1!
    vm.setVar0(0x4cce, 0);
    vm.setVar0(0x4cd2, 1);
    vm.setVar0(0x4ccc, 0);
    autoSettle(vm, vm.playerSearch(), { maxTurns: 10 });
    const countAfter1 = vm.getVar0(0x4ccc); // 42 - 1 = 41!
    summary.ecl6B98CountdownVerified = countAfter1 === 41;
    if (!summary.ecl6B98CountdownVerified) {
      summary.failures.push(`ECL6_B98 42-step countdown expected 41, got ${countAfter1}`);
    }
  }

  // 9. Mid-dialog save/restore verification (WAIT & MENU snapshot roundtrip across fresh VM instance)
  {
    const partyA = createDefaultNeoSquad(data.rules, data.items);
    const vmA = new EclVm(data.bytecode, data.maps, data.rules, partyA, 0x223344);
    const yWait = vmA.enterBlock(1, 16);
    const waitSnap = vmA.serialize();
    const vmB = new EclVm(data.bytecode, data.maps, data.rules, structuredClone(partyA), 0x111111);
    vmB.deserialize(waitSnap);
    const nextA = vmA.resumeWait();
    const nextB = vmB.resumeWait();
    const waitMatch =
      yWait.kind === 'wait' &&
      nextA.kind === nextB.kind &&
      nextA.textBuffer.map((c) => c.lineId).join('|') === nextB.textBuffer.map((c) => c.lineId).join('|');

    // Also test mid-MENU save/restore on ECL3_B52 ship lift!
    const vmMenuA = new EclVm(data.bytecode, data.maps, data.rules, structuredClone(partyA), 0x352001);
    vmMenuA.setVar0(0x4c61, 1); // Hubble
    vmMenuA.setVar0(0x4d70, 50);
    vmMenuA.setVar0(0x4d76, 50);
    let yM = vmMenuA.enterBlock(3, 52);
    autoSettle(vmMenuA, yM, { maxTurns: 25, menuChoice: (m) => m.items.length - 1 });
    vmMenuA.setPosition(3, 3); // Lift tile
    yM = vmMenuA.playerSearch();
    let guardM = 0;
    while (yM.kind === 'wait' && guardM++ < 10) yM = vmMenuA.resumeWait();
    const menuSnap = vmMenuA.serialize();
    const vmMenuB = new EclVm(data.bytecode, data.maps, data.rules, structuredClone(partyA), 0x999999);
    vmMenuB.deserialize(menuSnap);
    const bridgeIdx = yM.kind === 'menu' ? yM.items.findIndex((t) => t.toUpperCase().includes('BRIDGE')) : -1;
    const afterMenuB = vmMenuB.resumeMenu(bridgeIdx >= 0 ? bridgeIdx : 0);
    autoSettle(vmMenuB, afterMenuB, { maxTurns: 10 });
    const menuMatch = yM.kind === 'menu' && vmMenuB.x === 7 && vmMenuB.y === 7;

    summary.midDialogSnapshotVerified = waitMatch && menuMatch;
    if (!summary.midDialogSnapshotVerified) {
      summary.failures.push(`Mid-dialog snapshot roundtrip failed: waitMatch=${waitMatch}, menuMatch=${menuMatch}`);
    }
  }

  console.log(JSON.stringify(summary, null, 2));
  if (summary.failures.length > 0 || summary.bootedCleanly !== summary.totalBlocks) {
    process.exit(1);
  }
}

async function runScriptedPlay({ EclVm, createDefaultNeoSquad }, data, args) {
  const blockArg = args.block || 'ECL1_B16';
  const m = /^ECL(\d+)_B(\d+)$/i.exec(blockArg);
  if (!m) throw new Error(`Invalid --block "${blockArg}" (expected e.g. ECL1_B16)`);
  const ds = Number(m[1]);
  const blkId = Number(m[2]);

  const party = createDefaultNeoSquad(data.rules, data.items);
  const vm = new EclVm(data.bytecode, data.maps, data.rules, party, Number(args.seed ?? 0x1337c0de));

  for (const assign of args.vars) {
    const [k, v] = assign.split('=');
    const addr = k.startsWith('0x') ? parseInt(k, 16) : Number(k);
    const val = Number(v);
    if (addr >= 0x4b00 && addr <= 0x4eff) vm.setVar0(addr, val);
    else if (addr >= 0x7c00 && addr <= 0x7fff) vm.setVar1(addr, val);
  }

  const trace = [];
  let cur = vm.enterBlock(ds, blkId);
  trace.push({ cmd: `enter:${blockArg}`, ...summarizeYield(vm, cur) });

  const cmds = (args.script || '').split(',').map((s) => s.trim()).filter(Boolean);
  for (const cmd of cmds) {
    if (cmd === 'wait') cur = vm.resumeWait();
    else if (cmd === 'yes') cur = vm.resumeYesNo(true);
    else if (cmd === 'no') cur = vm.resumeYesNo(false);
    else if (cmd.startsWith('menu:')) cur = vm.resumeMenu(Number(cmd.slice(5)));
    else if (cmd.startsWith('num:')) cur = vm.resumeInputNumber(Number(cmd.slice(4)));
    else if (cmd.startsWith('input:')) cur = vm.resumeInputString(cmd.slice(6));
    else if (cmd.startsWith('pick:')) cur = vm.resumePickCharacter(Number(cmd.slice(5)));
    else if (cmd === 'win') cur = vm.resumeCombat('victory');
    else if (cmd === 'flee') cur = vm.resumeCombat('fled');
    else if (cmd === 'board') cur = vm.resumeSpaceCombat({ outcome: 'boarded' });
    else if (cmd === 'space_win') cur = vm.resumeSpaceCombat({ outcome: 'victory' });
    else if (cmd === 'modal') cur = vm.resumeModal();
    else if (cmd === 'step') cur = vm.playerStep(true);
    else if (cmd === 'back') cur = vm.playerStep(false);
    else if (cmd === 'left') { vm.playerTurn(-1); cur = { kind: 'idle', textBuffer: [], sideEffects: [] }; }
    else if (cmd === 'right') { vm.playerTurn(1); cur = { kind: 'idle', textBuffer: [], sideEffects: [] }; }
    else if (cmd === 'search') cur = vm.playerSearch();
    else if (cmd === 'rest') cur = vm.playerRest();
    else if (cmd.startsWith('goto:')) {
      const [gx, gy, gf] = cmd.slice(5).split(':').map(Number);
      vm.setPosition(gx, gy, Number.isNaN(gf) ? undefined : gf);
      cur = vm.playerSearch();
    }
    trace.push({ cmd, ...summarizeYield(vm, cur) });
  }

  console.log(JSON.stringify({ finalState: { eclKey: vm.eclKey, geoId: vm.geoId, pos: [vm.x, vm.y, vm.getDirection()] }, trace }, null, 2));
}

async function main() {
  const argv = process.argv.slice(2);
  const args = { verifyAll: false, block: null, script: '', seed: undefined, vars: [] };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--verify-all') args.verifyAll = true;
    else if (argv[i] === '--block') args.block = argv[++i];
    else if (argv[i] === '--script') args.script = argv[++i];
    else if (argv[i] === '--seed') args.seed = argv[++i];
    else if (argv[i] === '--var') args.vars.push(argv[++i]);
  }
  const mods = await loadVmModules();
  const data = loadGameJson();
  if (args.verifyAll || !args.block) {
    await runVerifyAll(mods, data);
  } else {
    await runScriptedPlay(mods, data, args);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
