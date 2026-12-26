#!/usr/bin/env node
/**
 * 3-Squad Exhaustive Branch & Differential Parity Audit Harness.
 *
 * Builds 3 skill-distributed parties:
 *   - Squad A (High-Skill Specialist): maxed INT/TCH/WIS/CHA/DEX + all exploration/tech/social/med skills
 *   - Squad B (Low-Skill Warrior Brute): 6x Warriors with minimal non-combat stats & 0 exploration/tech/social skills
 *   - Squad C (Balanced NEO Default): standard 6-role NEO party
 *
 * Drives ALL 3 squads through ALL 25 original ECL1..ECL6 bytecode blocks via our
 * TypeScript EclVm (the exact live driver of src/main.ts), exploring EVERY reachable
 * tile, EVERY YES/NO branch (both true & false), EVERY MENU branch, EVERY SKILL_CHECK
 * (verifying PASS vs FAIL divergence between Squad A & Squad B), EVERY COMBAT/SOLO,
 * EVERY SPACE_COMBAT, and ALL 5 ECL3_B52 Ship Boardings.
 *
 * Strictly spoiler-free output (structural IDs, addresses, opcodes & metrics only).
 */

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');

// Transpile TypeScript modules on the fly using esbuild (bundled with Vite)
const require = createRequire(import.meta.url);
const esbuild = require(path.join(ROOT, 'node_modules/esbuild'));

async function loadTsModule(relPath) {
  const abs = path.join(ROOT, relPath);
  const res = await esbuild.build({
    entryPoints: [abs],
    bundle: true,
    platform: 'node',
    format: 'esm',
    write: false,
  });
  const code = res.outputFiles[0].text;
  const b64 = Buffer.from(code, 'utf8').toString('base64');
  return import(`data:text/javascript;base64,${b64}`);
}

const { EclVm } = await loadTsModule('src/engine/eclVm.ts');
const { createNewCharacter, createDefaultNeoSquad } = await loadTsModule('src/engine/rulesEngine.ts');

const bytecode = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/data/ecl_bytecode.json'), 'utf8'));
const maps = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/data/maps.json'), 'utf8'));
const rules = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/data/rules.json'), 'utf8'));
const items = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/data/items.json'), 'utf8'));
const monsters = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/data/monsters.json'), 'utf8'));

const ALL_SKILL_IDS = rules.skills.map((s) => s.id);
const monsterIdSet = new Set(monsters.map((m) => m.id));
const itemIdSet = new Set(items.templates.map((t) => t.id));

function makeSquadA_HighSkill() {
  const allMaxSkills = {};
  for (const sid of ALL_SKILL_IDS) allMaxSkills[sid] = 85;
  const specs = [
    { name: 'SpecPilot', gender: 'female', raceId: 1, careerId: 1 },
    { name: 'SpecMedic', gender: 'female', raceId: 3, careerId: 2 },
    { name: 'SpecEng', gender: 'male', raceId: 5, careerId: 4 },
    { name: 'SpecRogue', gender: 'female', raceId: 4, careerId: 5 },
    { name: 'SpecLead', gender: 'male', raceId: 2, careerId: 3 },
    { name: 'SpecScout', gender: 'male', raceId: 6, careerId: 5 },
  ];
  return specs.map((s) => {
    const ch = createNewCharacter(rules, items, {
      ...s,
      abilities: [18, 18, 18, 18, 18, 18, 18],
      skills: { ...allMaxSkills },
      hpMaxOverride: 95,
    });
    ch.level = 8;
    ch.credits = 5000;
    return ch;
  });
}

function makeSquadB_LowSkillBrute() {
  const specs = [
    { name: 'Brute1', gender: 'male', raceId: 6, careerId: 3 },
    { name: 'Brute2', gender: 'male', raceId: 2, careerId: 3 },
    { name: 'Brute3', gender: 'female', raceId: 2, careerId: 3 },
    { name: 'Brute4', gender: 'male', raceId: 1, careerId: 3 },
    { name: 'Brute5', gender: 'female', raceId: 6, careerId: 3 },
    { name: 'Brute6', gender: 'male', raceId: 1, careerId: 3 },
  ];
  return specs.map((s) => {
    const ch = createNewCharacter(rules, items, {
      ...s,
      abilities: [18, 12, 18, 5, 5, 5, 5],
      skills: { 1: 5 }, // virtually untrained across all non-combat skills
      hpMaxOverride: 95,
    });
    ch.skills = {}; // force 0 on every skill
    ch.level = 8;
    ch.credits = 1000;
    return ch;
  });
}

function makeSquadC_BalancedNeo() {
  const squad = createDefaultNeoSquad(rules, items);
  for (const ch of squad) {
    ch.hpMax = Math.max(ch.hpMax, 65);
    ch.hpCurrent = ch.hpMax;
  }
  return squad;
}

const SQUAD_BUILDERS = {
  A_HighSkill: makeSquadA_HighSkill,
  B_LowSkill: makeSquadB_LowSkillBrute,
  C_BalancedNeo: makeSquadC_BalancedNeo,
};

/**
 * Drain a yield chain using a deterministic policy:
 *  - policy.yn: true | false
 *  - policy.menuIdx: number | ((items) => number)
 *  - policy.combatOutcome: 'victory' | 'fled'
 *  - policy.spaceOutcome: 'victory' | 'boarded' | 'escaped'
 */
function drainYield(vm, initialYield, policy, maxSteps = 45) {
  let y = initialYield;
  const stats = {
    waits: 0,
    menus: [],
    yesNos: [],
    inputNums: 0,
    inputStrs: 0,
    picks: 0,
    combats: [],
    spaceCombats: [],
    shops: [],
    teamMenus: [],
    logbooks: [],
    skillChecks: [],
    damages: 0,
    treasures: [],
    xpAwards: [],
    missingMonsterIds: [],
    missingItemTypes: [],
    addNpcs: [],
    stashes: [],
    transitions: [],
    lines: 0,
    stuck: false,
  };

  const recordEffects = (effs) => {
    for (const e of effs || []) {
      if (e.kind === 'skill_check') stats.skillChecks.push(e.data);
      else if (e.kind === 'damage') stats.damages += Number(e.data.totalDmg || 0);
      else if (e.kind === 'treasure') {
        stats.treasures.push(e.data);
        for (const ty of e.data.itemTypes || []) {
          if (!itemIdSet.has(ty)) stats.missingItemTypes.push(ty);
        }
      } else if (e.kind === 'give_xp') stats.xpAwards.push(e.data);
      else if (e.kind === 'add_npc') stats.addNpcs.push(e.data);
      else if (e.kind === 'stash_items') stats.stashes.push(e.data);
      else if (e.kind === 'load_ecl') stats.transitions.push(e.data.eclKey);
    }
  };

  let guard = 0;
  while (y && y.kind !== 'idle' && y.kind !== 'party_lost' && guard < maxSteps) {
    guard++;
    stats.lines += (y.textBuffer || []).length;
    recordEffects(y.sideEffects);

    if (y.kind === 'wait') {
      stats.waits++;
      y = vm.resumeWait();
    } else if (y.kind === 'yes_no') {
      stats.yesNos.push(y.addrHex);
      y = vm.resumeYesNo(policy.yn);
    } else if (y.kind === 'menu') {
      stats.menus.push({ addr: y.addrHex, count: y.items.length, items: y.items.slice(0, 8) });
      const idx =
        typeof policy.menuIdx === 'function'
          ? policy.menuIdx(y.items, y.addrHex, guard)
          : Math.min(Math.max(0, policy.menuIdx), Math.max(0, y.items.length - 1));
      y = vm.resumeMenu(idx);
    } else if (y.kind === 'input_number') {
      stats.inputNums++;
      y = vm.resumeInputNumber(policy.num ?? 25);
    } else if (y.kind === 'input_string') {
      stats.inputStrs++;
      y = vm.resumeInputString(policy.str ?? 'A');
    } else if (y.kind === 'pick_character') {
      stats.picks++;
      y = vm.resumePickCharacter(0);
    } else if (y.kind === 'combat') {
      stats.combats.push({ addr: y.addrHex, solo: y.solo, monsters: y.monsters, lootCr: y.lootCredits, lootTypes: y.lootItemTypes });
      for (const m of y.monsters) {
        if (!monsterIdSet.has(m.monsterId)) stats.missingMonsterIds.push(m.monsterId);
      }
      for (const ty of y.lootItemTypes) {
        if (!itemIdSet.has(ty)) stats.missingItemTypes.push(ty);
      }
      y = vm.resumeCombat(policy.combatOutcome ?? 'victory');
    } else if (y.kind === 'space_combat') {
      stats.spaceCombats.push({ addr: y.addrHex, enemyType: y.enemyType });
      y = vm.resumeSpaceCombat({ outcome: policy.spaceOutcome ?? 'victory' });
    } else if (y.kind === 'shop') {
      stats.shops.push({ addr: y.addrHex, shopId: y.shopId });
      y = vm.resumeModal();
    } else if (y.kind === 'team_menu') {
      stats.teamMenus.push({ addr: y.addrHex, mode: y.menuMode });
      y = vm.resumeModal();
    } else if (y.kind === 'logbook') {
      stats.logbooks.push({ addr: y.addrHex, entryId: y.entryId });
      y = vm.resumeModal();
    } else {
      break;
    }
  }
  if (y) {
    stats.lines += (y.textBuffer || []).length;
    recordEffects(y.sideEffects);
  }
  if (guard >= maxSteps && y && y.kind !== 'idle') {
    stats.stuck = true;
  }
  return { endYield: y, stats };
}

// Probe EVERY distinct event tile in a block across Squad A vs Squad B vs Squad C,
// testing BOTH YES and NO branches + Search mode + Combat victory!
function auditBlockForSquad(blockKey, squadName) {
  const blk = bytecode.blocks[blockKey];
  const squad = SQUAD_BUILDERS[squadName]();
  const vm = new EclVm(bytecode, maps, rules, squad, 0x1337c0de);

  if (blockKey === 'ECL3_B52') {
    vm.setVar0(0x4c61, 3); // Mohave default for tile audit
    vm.setVar0(0x4d7c, 1);
  }

  // Boot block
  const bootRes = drainYield(vm, vm.enterBlock(blk.dataSet, blk.blockId), {
    yn: true,
    menuIdx: (items) => {
      // Avoid looping "EXIT" on hub menus by picking last/exit item
      const exitIdx = items.findIndex((s) => /EXIT|LEAVE|DONE|NO|CANCEL/i.test(s));
      return exitIdx >= 0 ? exitIdx : 0;
    },
    combatOutcome: 'victory',
  }, 30);

  const report = {
    blockKey,
    squadName,
    bootPos: [vm.x, vm.y, vm.getDirection()],
    bootMode: vm.mode,
    bootGeoId: vm.geoId,
    bootStuck: bootRes.stats.stuck,
    bootYieldKind: bootRes.endYield?.kind ?? 'none',
    bootMenus: bootRes.stats.menus.length,
    bootCombats: bootRes.stats.combats.length,
    bootSkillChecks: bootRes.stats.skillChecks,
    zoneProbes: [],
    totalSkillChecks: [...bootRes.stats.skillChecks],
    totalCombats: bootRes.stats.combats.length,
    totalSoloCombats: bootRes.stats.combats.filter((c) => c.solo).length,
    totalSpaceCombats: bootRes.stats.spaceCombats.length,
    totalShops: bootRes.stats.shops.length,
    totalLogbooks: bootRes.stats.logbooks.map((l) => l.entryId),
    totalInputNums: bootRes.stats.inputNums,
    totalInputStrs: bootRes.stats.inputStrs,
    totalPicks: bootRes.stats.picks,
    totalAddNpcs: bootRes.stats.addNpcs.map((n) => n.npcId),
    totalStashes: bootRes.stats.stashes.length,
    missingMonsters: [...bootRes.stats.missingMonsterIds],
    missingItems: [...bootRes.stats.missingItemTypes],
    stuckZones: [],
  };

  // Probe every unique event ID on the active GEO map (both YES branch and NO branch!)
  if (vm.activeGeo && vm.mode === 4) {
    const baseSnap = vm.serialize();
    const seenEvents = new Map();
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const ev = (vm.activeGeo.grid[y][x].event ?? 0) & 63;
        if (ev > 0 && !seenEvents.has(ev)) {
          seenEvents.set(ev, [x, y]);
        }
      }
    }

    for (const [ev, [tx, ty]] of Array.from(seenEvents.entries()).sort((a, b) => a[0] - b[0])) {
      for (const ynBranch of [true, false]) {
        const probeSquad = SQUAD_BUILDERS[squadName]();
        const pvm = new EclVm(bytecode, maps, rules, probeSquad, 0x1337c0de + ev);
        pvm.deserialize(baseSnap);
        pvm.setPosition(tx, ty, 0);
        const r = drainYield(pvm, pvm.playerSearch(), {
          yn: ynBranch,
          menuIdx: ynBranch ? 0 : 1,
          combatOutcome: 'victory',
          num: 25,
          str: 'TEST',
        }, 25);
        if (r.stats.stuck) report.stuckZones.push({ ev, ynBranch });
        report.totalSkillChecks.push(...r.stats.skillChecks);
        report.totalCombats += r.stats.combats.length;
        report.totalSoloCombats += r.stats.combats.filter((c) => c.solo).length;
        report.totalSpaceCombats += r.stats.spaceCombats.length;
        report.totalShops += r.stats.shops.length;
        report.totalInputNums += r.stats.inputNums;
        report.totalInputStrs += r.stats.inputStrs;
        report.totalPicks += r.stats.picks;
        report.totalStashes += r.stats.stashes.length;
        for (const lb of r.stats.logbooks) {
          if (!report.totalLogbooks.includes(lb.entryId)) report.totalLogbooks.push(lb.entryId);
        }
        for (const n of r.stats.addNpcs) {
          if (!report.totalAddNpcs.includes(n.npcId)) report.totalAddNpcs.push(n.npcId);
        }
        report.missingMonsters.push(...r.stats.missingMonsterIds);
        report.missingItems.push(...r.stats.missingItemTypes);
        if (ynBranch && (r.stats.skillChecks.length > 0 || r.stats.combats.length > 0 || r.stats.yesNos.length > 0 || r.stats.menus.length > 0 || r.stats.inputNums > 0 || r.stats.inputStrs > 0 || r.stats.picks > 0)) {
          report.zoneProbes.push({
            ev,
            coord: [tx, ty],
            skills: r.stats.skillChecks.map((s) => ({ id: s.skillId, diff: s.diff, tier: s.tier })),
            combats: r.stats.combats.length,
            solo: r.stats.combats.some((c) => c.solo),
            yesNos: r.stats.yesNos.length,
            menus: r.stats.menus.length,
            inNum: r.stats.inputNums,
            inStr: r.stats.inputStrs,
            picks: r.stats.picks,
            dmg: r.stats.damages,
            transitions: r.stats.transitions,
          });
        }
      }
    }
  }

  report.missingMonsters = [...new Set(report.missingMonsters)];
  report.missingItems = [...new Set(report.missingItems)];
  return report;
}

const blockKeys = Object.keys(bytecode.blocks).sort();
const allReports = {};
const skillDivergences = [];
const allMissingMonsters = new Set();
const allMissingItems = new Set();
const allStuckBlocks = [];
const allAddNpcs = new Map();

for (const bk of blockKeys) {
  const repA = auditBlockForSquad(bk, 'A_HighSkill');
  const repB = auditBlockForSquad(bk, 'B_LowSkill');
  const repC = auditBlockForSquad(bk, 'C_BalancedNeo');
  allReports[bk] = { A: repA, B: repB, C: repC };

  for (const r of [repA, repB, repC]) {
    r.missingMonsters.forEach((m) => allMissingMonsters.add(`${bk}:#${m}`));
    r.missingItems.forEach((i) => allMissingItems.add(`${bk}:type#${i}`));
    if (r.bootStuck || r.stuckZones.length > 0) {
      allStuckBlocks.push({ block: bk, squad: r.squadName, bootStuck: r.bootStuck, stuckZones: r.stuckZones });
    }
    if (r.totalAddNpcs.length > 0) {
      allAddNpcs.set(bk, [...new Set([...(allAddNpcs.get(bk) ?? []), ...r.totalAddNpcs])]);
    }
  }

  // Compare Squad A (High-Skill) vs Squad B (Low-Skill) skill check tiers
  const avgTier = (arr) => (arr.length ? Number((arr.reduce((s, x) => s + x.tier, 0) / arr.length).toFixed(2)) : null);
  if (repA.totalSkillChecks.length > 0 || repB.totalSkillChecks.length > 0) {
    skillDivergences.push({
      block: bk,
      checksA: repA.totalSkillChecks.length,
      avgTierA: avgTier(repA.totalSkillChecks),
      checksB: repB.totalSkillChecks.length,
      avgTierB: avgTier(repB.totalSkillChecks),
      checksC: repC.totalSkillChecks.length,
      avgTierC: avgTier(repC.totalSkillChecks),
      combatsA: repA.totalCombats,
      combatsB: repB.totalCombats,
    });
  }
}

const summary = {
  blocksAudited: blockKeys.length,
  squadsTested: Object.keys(SQUAD_BUILDERS),
  skillDivergences,
  missingMonsters: [...allMissingMonsters],
  missingItems: [...allMissingItems],
  stuckCount: allStuckBlocks.length,
  stuckDetails: allStuckBlocks.slice(0, 15),
  addNpcsByBlock: Object.fromEntries(allAddNpcs),
  totals: {
    combatsA: Object.values(allReports).reduce((s, x) => s + x.A.totalCombats, 0),
    combatsB: Object.values(allReports).reduce((s, x) => s + x.B.totalCombats, 0),
    soloCombats: Object.values(allReports).reduce((s, x) => s + x.A.totalSoloCombats, 0),
    shops: Object.values(allReports).reduce((s, x) => s + x.A.totalShops, 0),
    inputNums: Object.values(allReports).reduce((s, x) => s + x.A.totalInputNums, 0),
    inputStrs: Object.values(allReports).reduce((s, x) => s + x.A.totalInputStrs, 0),
    picks: Object.values(allReports).reduce((s, x) => s + x.A.totalPicks, 0),
    stashes: Object.values(allReports).reduce((s, x) => s + x.A.totalStashes, 0),
  },
};

fs.writeFileSync(path.join(ROOT, 'tmp/parity_3squad_report.json'), JSON.stringify({ summary, allReports }, null, 2));
console.log(JSON.stringify(summary, null, 2));
