/**
 * Unified Multi-Floor / Multi-Wing / Multi-Deck GEO Partition Registry across ALL 6 Acts.
 *
 * Original SSI Gold Box maps pack multiple stacked decks, tower floors, vessel pods, or
 * disjoint asteroid bases into a single 16×16 GEO grid separated by solid walls.
 * This module cleanly partitions every packed GEO map so both the 2D HUD minimap and the
 * [TAB] Full-Screen Tactical Map isolate and zoom onto ONLY the active (or inspected) floor.
 *
 * Covered packed GEOs:
 *   - GEO2#32 (ECL2_B32 / ECL2_B33): 11 stacked decks (Decks 0..10)
 *   - GEO3#50 & GEO3#51 (ECL3_B50):  5 vessel hull pods per GEO (15 levels total via var[0x4C12])
 *   - GEO3#52 (ECL3_B52):            6 disjoint cruiser compartments (Airlock, Bridges A-C, Eng A-B)
 *   - GEO4#66 (ECL4_B66):            5 regions (Levels 0..3 + Vault)
 *   - GEO4#67 (ECL4_B67):            4 disjoint asteroid bases (BFS connected components)
 *   - GEO5#82 (ECL5_B82):            4 exact 8×8 quadrants (Levels 1..4)
 *   - GEO6#97 (ECL6_B97):            8 citadel tower levels (exact BFS for wraparound Level 4 + shaft 5..8)
 *   - GEO6#98 (ECL6_B98):            3 core reactor tiers (exact BFS for L-wraparound Tier 3)
 */

import type { GeoMap } from './types';
import {
  getDerelictDeckBounds,
  getDerelictDeckForCell,
  getDerelictDeckLabel,
  isDerelictSector,
} from './derelictShipRuntime';

export interface FloorRegionMeta {
  id: number;
  shortLabel: string; // Compact tab label e.g. "D2", "F1", "B1", "T3", "NW"
  label: string; // Banner header e.g. "LEVEL 4 — COMMAND COURT"
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface SectorFloorPartition {
  kind: 'deck' | 'level' | 'tier' | 'pod' | 'base' | 'compartment';
  groupTitle: string; // e.g. "DECKS:", "FLOORS:", "TIERS:", "PODS:", "BASES:"
  regions: FloorRegionMeta[];
  /** Lookup region ID for any 0..15 cell (-1 = exterior void / unreachable rock) */
  getRegionForCell: (x: number, y: number) => number;
  getRegionMeta: (regionId: number) => FloorRegionMeta;
}

export interface MultiFloorContext {
  eclKey: string;
  geoId: number;
  /** Optional live VM floor/level variable (e.g. ECL3_B50 var[0x4C12] 1..15, ECL2 var[0x4C4A] 0..10) */
  vmFloorVar?: number;
}

export type MinimapTileIcon = 'none' | 'ladder' | 'airshaft' | 'lift' | 'airlock';

const DX = [0, 1, 0, -1];
const DY = [-1, 0, 1, 0];

const bfsPartitionCache = new WeakMap<GeoMap, Map<string, SectorFloorPartition>>();

function getCachedPartition(
  geo: GeoMap,
  cacheKey: string,
  builder: () => SectorFloorPartition
): SectorFloorPartition {
  let byKey = bfsPartitionCache.get(geo);
  if (!byKey) {
    byKey = new Map();
    bfsPartitionCache.set(geo, byKey);
  }
  let part = byKey.get(cacheKey);
  if (!part) {
    part = builder();
    byKey.set(cacheKey, part);
  }
  return part;
}

/**
 * Flood-fills a 16×16 GEO map from ordered region seed lists so interlocking or
 * non-rectangular wraparound floors (GEO4#67, GEO6#97, GEO6#98) are 100% exact.
 */
function buildBfsPartition(
  geo: GeoMap,
  kind: SectorFloorPartition['kind'],
  groupTitle: string,
  specs: Array<{
    id: number;
    shortLabel: string;
    label: string;
    seeds: Array<[number, number]>;
    extraCells?: Array<[number, number]>;
    allowBar0Walls?: number[];
  }>
): SectorFloorPartition {
  const cellRegion = new Int8Array(256).fill(-1);
  const regions: FloorRegionMeta[] = [];

  for (const spec of specs) {
    const queue: Array<[number, number]> = [];
    const allowSet = new Set(spec.allowBar0Walls ?? []);
    const claim = (x: number, y: number) => {
      if (x < 0 || x >= 16 || y < 0 || y >= 16) return;
      const idx = y * 16 + x;
      if (cellRegion[idx] !== -1) return;
      cellRegion[idx] = spec.id;
      queue.push([x, y]);
    };

    for (const [sx, sy] of spec.seeds) claim(sx, sy);

    while (queue.length > 0) {
      const [cx, cy] = queue.shift()!;
      const cell = geo.grid[cy]?.[cx];
      if (!cell) continue;
      for (let d = 0; d < 4; d++) {
        const w = cell.walls[d];
        const b = cell.barriers[d];
        if (w !== 0 && b < 1 && !allowSet.has(w)) continue;
        const nx = cx + DX[d];
        const ny = cy + DY[d];
        if (nx < 0 || nx >= 16 || ny < 0 || ny >= 16) continue;
        const nIdx = ny * 16 + nx;
        if (cellRegion[nIdx] !== -1) continue;
        const nCell = geo.grid[ny]?.[nx];
        if (!nCell) continue;
        const rw = nCell.walls[(d + 2) % 4];
        const rb = nCell.barriers[(d + 2) % 4];
        if (rw === 0 || rb >= 1 || allowSet.has(rw) || b >= 1) {
          cellRegion[nIdx] = spec.id;
          queue.push([nx, ny]);
        }
      }
    }

    if (spec.extraCells) {
      for (const [ex, ey] of spec.extraCells) {
        if (ex >= 0 && ex < 16 && ey >= 0 && ey < 16) {
          cellRegion[ey * 16 + ex] = spec.id;
        }
      }
    }

    let minX = 15;
    let maxX = 0;
    let minY = 15;
    let maxY = 0;
    let foundAny = false;
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        if (cellRegion[y * 16 + x] === spec.id) {
          foundAny = true;
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (!foundAny) {
      const [fx, fy] = spec.seeds[0] ?? [0, 0];
      minX = maxX = fx;
      minY = maxY = fy;
    }
    regions.push({
      id: spec.id,
      shortLabel: spec.shortLabel,
      label: spec.label,
      minX,
      maxX,
      minY,
      maxY,
    });
  }

  const byId = new Map<number, FloorRegionMeta>(regions.map((r) => [r.id, r]));
  const fallback = regions[0];

  return {
    kind,
    groupTitle,
    regions,
    getRegionForCell: (x: number, y: number): number => {
      if (x < 0 || x >= 16 || y < 0 || y >= 16) return -1;
      return cellRegion[y * 16 + x];
    },
    getRegionMeta: (regionId: number): FloorRegionMeta => byId.get(regionId) ?? fallback,
  };
}

export function isMultiRegionSector(eclKey: string): boolean {
  return (
    isDerelictSector(eclKey) ||
    eclKey === 'ECL3_B50' ||
    eclKey === 'ECL3_B52' ||
    eclKey === 'ECL4_B66' ||
    eclKey === 'ECL4_B67' ||
    eclKey === 'ECL5_B82' ||
    eclKey === 'ECL6_B97' ||
    eclKey === 'ECL6_B98'
  );
}

/**
 * Returns the floor/region partition for any multi-floor sector, or null for single-floor maps.
 */
export function getSectorFloorPartition(
  eclKey: string,
  geo: GeoMap,
  geoId?: number
): SectorFloorPartition | null {
  // 1. Act 2: GEO2#32 (ECL2_B32 / ECL2_B33) — 11 stacked decks (0..10)
  if (isDerelictSector(eclKey)) {
    return getCachedPartition(geo, 'GEO2_32', () => {
      const regions: FloorRegionMeta[] = Array.from({ length: 11 }, (_, d) => {
        const b = getDerelictDeckBounds(d);
        return {
          id: d,
          shortLabel: `D${d}`,
          label: getDerelictDeckLabel(d),
          minX: b.minX,
          maxX: b.maxX,
          minY: b.minY,
          maxY: b.maxY,
        };
      });
      const byId = new Map(regions.map((r) => [r.id, r]));
      return {
        kind: 'deck',
        groupTitle: 'DECKS:',
        regions,
        getRegionForCell: (x, y) => {
          if (x < 0 || x >= 16 || y < 0 || y >= 16) return -1;
          return getDerelictDeckForCell(x, y);
        },
        getRegionMeta: (id) => byId.get(id) ?? regions[2],
      };
    });
  }

  // 2. Act 3: GEO3#50 & GEO3#51 (ECL3_B50) — 5 circular vessel pods per GEO
  if (eclKey === 'ECL3_B50') {
    const resolvedGeo = geoId ?? 50;
    const is51 = resolvedGeo === 51;
    return getCachedPartition(geo, `GEO3_${resolvedGeo}`, () => {
      const regions: FloorRegionMeta[] = is51
        ? [
            { id: 1, shortLabel: 'NE·L1', label: 'NE POD — LEVEL 1 (GEO 51)', minX: 9, maxX: 15, minY: 0, maxY: 6 },
            { id: 2, shortLabel: 'SE·L5', label: 'SE POD — LEVEL 5 (GEO 51)', minX: 9, maxX: 15, minY: 9, maxY: 15 },
            { id: 3, shortLabel: 'SW·L10', label: 'SW POD — LEVEL 10 (GEO 51)', minX: 0, maxX: 6, minY: 9, maxY: 15 },
            { id: 4, shortLabel: 'NW·L12', label: 'NW POD — LEVEL 12 (GEO 51)', minX: 0, maxX: 6, minY: 0, maxY: 6 },
            { id: 5, shortLabel: 'CTR·L15', label: 'CENTER POD — LEVEL 15 (GEO 51)', minX: 5, maxX: 9, minY: 5, maxY: 9 },
          ]
        : [
            { id: 1, shortLabel: 'NW·L11', label: 'NW POD — LEVEL 11 & AIRLOCK', minX: 0, maxX: 8, minY: 0, maxY: 6 },
            { id: 2, shortLabel: 'NE·L3-4', label: 'NE POD — LEVELS 3 / 4', minX: 9, maxX: 15, minY: 0, maxY: 6 },
            { id: 3, shortLabel: 'SW·L2/7', label: 'SW POD — LEVELS 2 / 7', minX: 0, maxX: 6, minY: 9, maxY: 15 },
            { id: 4, shortLabel: 'SE·L6-9', label: 'SE POD — LEVELS 6 / 8 / 9', minX: 9, maxX: 15, minY: 9, maxY: 15 },
            { id: 5, shortLabel: 'CTR·13-14', label: 'CENTER POD — LEVELS 13 / 14', minX: 5, maxX: 9, minY: 5, maxY: 9 },
          ];
      const byId = new Map(regions.map((r) => [r.id, r]));
      const getRegionForCell = (x: number, y: number): number => {
        if (x < 0 || x >= 16 || y < 0 || y >= 16) return -1;
        if (x >= 5 && x <= 9 && y >= 5 && y <= 9) return 5;
        if (!is51) {
          if (x <= 8 && y <= 6) return 1;
          if (x >= 9 && y <= 6) return 2;
          if (x <= 6 && y >= 9) return 3;
          if (x >= 9 && y >= 9) return 4;
          return -1;
        }
        if (x >= 9 && y <= 6) return 1;
        if (x >= 9 && y >= 9) return 2;
        if (x <= 6 && y >= 9) return 3;
        if (x <= 6 && y <= 6) return 4;
        return -1;
      };
      return {
        kind: 'pod',
        groupTitle: 'PODS:',
        regions,
        getRegionForCell,
        getRegionMeta: (id) => byId.get(id) ?? regions[0],
      };
    });
  }

  // 3. Act 3: GEO3#52 (ECL3_B52) — 6 disjoint cruiser boarding compartments
  if (eclKey === 'ECL3_B52') {
    return getCachedPartition(geo, 'GEO3_52', () =>
      buildBfsPartition(geo, 'compartment', 'DECKS:', [
        { id: 0, shortLabel: 'AIR', label: 'AIRLOCK DECK', seeds: [[3, 3], [8, 3]], allowBar0Walls: [6] },
        { id: 1, shortLabel: 'BR-A', label: 'BRIDGE DECK A (CENTER)', seeds: [[7, 7]], allowBar0Walls: [6] },
        { id: 2, shortLabel: 'BR-B', label: 'BRIDGE DECK B (WEST)', seeds: [[2, 9]], allowBar0Walls: [6] },
        { id: 3, shortLabel: 'BR-C', label: 'BRIDGE DECK C (SOUTH)', seeds: [[6, 12]], allowBar0Walls: [6] },
        { id: 4, shortLabel: 'ENG-A', label: 'ENGINEERING DECK A (NE)', seeds: [[12, 3]], allowBar0Walls: [6] },
        { id: 5, shortLabel: 'ENG-B', label: 'ENGINEERING DECK B (SE)', seeds: [[12, 12]], allowBar0Walls: [6] },
      ])
    );
  }

  // 4. Act 4: GEO4#66 (ECL4_B66) — Levels 0..3 + Vault
  if (eclKey === 'ECL4_B66') {
    return getCachedPartition(geo, 'GEO4_66', () => {
      const regions: FloorRegionMeta[] = [
        { id: 0, shortLabel: 'L0', label: 'LEVEL 0 — CANYON & EAST WING', minX: 9, maxX: 15, minY: 0, maxY: 15 },
        { id: 1, shortLabel: 'L1', label: 'LEVEL 1 — MAIN BASE WING', minX: 0, maxX: 9, minY: 5, maxY: 15 },
        { id: 2, shortLabel: 'L2', label: 'LEVEL 2 — UPPER NW TIER', minX: 0, maxX: 6, minY: 0, maxY: 6 },
        { id: 3, shortLabel: 'L3', label: 'LEVEL 3 — COMMAND TIER', minX: 7, maxX: 11, minY: 0, maxY: 4 },
        { id: 4, shortLabel: 'VLT', label: 'VAULT CHAMBER', minX: 13, maxX: 14, minY: 1, maxY: 2 },
      ];
      const byId = new Map(regions.map((r) => [r.id, r]));
      const getRegionForCell = (x: number, y: number): number => {
        if (x < 0 || x >= 16 || y < 0 || y >= 16) return -1;
        if (x >= 13 && x <= 14 && y >= 1 && y <= 2) return 4;
        if (x <= 6 && y <= 6) return 2;
        if (x >= 7 && x <= 11 && y <= 4) return 3;
        if (x === 9 && y === 5) return 0; // Outdoor canyon mouth leading to East Wing
        if (x <= 9 && y >= 5) return 1;
        return 0;
      };
      return {
        kind: 'level',
        groupTitle: 'LEVELS:',
        regions,
        getRegionForCell,
        getRegionMeta: (id) => byId.get(id) ?? regions[0],
      };
    });
  }

  // 5. Act 4: GEO4#67 (ECL4_B67) — 4 disjoint asteroid bases (exact BFS for interlocking NW/SW corners!)
  if (eclKey === 'ECL4_B67') {
    return getCachedPartition(geo, 'GEO4_67', () =>
      buildBfsPartition(geo, 'base', 'BASES:', [
        { id: 0, shortLabel: 'B1', label: 'ASTEROID BASE 1 (SW)', seeds: [[4, 15], [3, 14]] },
        { id: 1, shortLabel: 'B2', label: 'ASTEROID BASE 2 (NW)', seeds: [[0, 7], [2, 5]] },
        { id: 2, shortLabel: 'B3', label: 'ASTEROID BASE 3 (SE)', seeds: [[12, 15], [11, 12]] },
        { id: 3, shortLabel: 'B4', label: 'ASTEROID BASE 4 (NE)', seeds: [[12, 0], [11, 3]] },
      ])
    );
  }

  // 6. Act 5: GEO5#82 (ECL5_B82) — 4 exact 8×8 facility quadrants
  if (eclKey === 'ECL5_B82') {
    return getCachedPartition(geo, 'GEO5_82', () => {
      const regions: FloorRegionMeta[] = [
        { id: 1, shortLabel: 'F1', label: 'LEVEL 1 — NORTHWEST WING', minX: 0, maxX: 7, minY: 0, maxY: 7 },
        { id: 2, shortLabel: 'F2', label: 'LEVEL 2 — NORTHEAST WING', minX: 8, maxX: 15, minY: 0, maxY: 7 },
        { id: 3, shortLabel: 'F3', label: 'LEVEL 3 — SOUTHWEST WING', minX: 0, maxX: 7, minY: 8, maxY: 15 },
        { id: 4, shortLabel: 'F4', label: 'LEVEL 4 — SOUTHEAST WING', minX: 8, maxX: 15, minY: 8, maxY: 15 },
      ];
      const byId = new Map(regions.map((r) => [r.id, r]));
      return {
        kind: 'level',
        groupTitle: 'FLOORS:',
        regions,
        getRegionForCell: (x, y) => {
          if (x < 0 || x >= 16 || y < 0 || y >= 16) return -1;
          if (x < 8 && y < 8) return 1;
          if (x >= 8 && y < 8) return 2;
          if (x < 8 && y >= 8) return 3;
          return 4;
        },
        getRegionMeta: (id) => byId.get(id) ?? regions[0],
      };
    });
  }

  // 7. Act 6: GEO6#97 (ECL6_B97) — 8 citadel levels (exact BFS for Level 4 wraparound + shaft 5..8!)
  if (eclKey === 'ECL6_B97') {
    return getCachedPartition(geo, 'GEO6_97', () =>
      buildBfsPartition(geo, 'level', 'LEVELS:', [
        { id: 1, shortLabel: 'L1', label: 'LEVEL 1 — CITADEL LOWER ENTRY', seeds: [[3, 3]] },
        { id: 2, shortLabel: 'L2', label: 'LEVEL 2 — SECURITY TIER', seeds: [[3, 10]] },
        { id: 3, shortLabel: 'L3', label: 'LEVEL 3 — OPERATIONS TIER', seeds: [[10, 3]] },
        { id: 4, shortLabel: 'L4', label: 'LEVEL 4 — COMMAND COURT', seeds: [[10, 10]], extraCells: [[8, 13]] },
        { id: 5, shortLabel: 'L5', label: 'LEVEL 5 — UPPER SHAFT', seeds: [[14, 14]] },
        { id: 6, shortLabel: 'L6', label: 'LEVEL 6 — UPPER SHAFT', seeds: [[15, 14]] },
        { id: 7, shortLabel: 'L7', label: 'LEVEL 7 — UPPER SHAFT', seeds: [[14, 15]] },
        { id: 8, shortLabel: 'L8', label: 'LEVEL 8 — CORE ACCESS SHAFT', seeds: [[15, 15]] },
      ])
    );
  }

  // 8. Act 6: GEO6#98 (ECL6_B98) — 3 core reactor tiers (exact BFS for Tier 3 L-wraparound!)
  if (eclKey === 'ECL6_B98') {
    return getCachedPartition(geo, 'GEO6_98', () =>
      buildBfsPartition(geo, 'tier', 'TIERS:', [
        { id: 1, shortLabel: 'T1', label: 'TIER 1 — LOWER CORE RING', seeds: [[0, 9], [3, 12]], allowBar0Walls: [8] },
        { id: 2, shortLabel: 'T2', label: 'TIER 2 — MID CORE CONTROL', seeds: [[9, 0], [15, 6]], allowBar0Walls: [8] },
        { id: 3, shortLabel: 'T3', label: 'TIER 3 — UPPER REACTOR CORE', seeds: [[0, 2], [6, 8]], extraCells: [[8, 0]], allowBar0Walls: [8] },
      ])
    );
  }

  return null;
}

/**
 * Resolves the active region ID for the squad's current position (using live VM var when authoritative).
 */
export function getActiveRegionId(
  eclKey: string,
  geo: GeoMap,
  x: number,
  y: number,
  geoId?: number,
  vmDeckOverride?: number
): number {
  if (isDerelictSector(eclKey) && vmDeckOverride !== undefined && vmDeckOverride >= 0 && vmDeckOverride <= 10) {
    return vmDeckOverride;
  }
  const part = getSectorFloorPartition(eclKey, geo, geoId);
  if (!part) return 0;
  const reg = part.getRegionForCell(x, y);
  return reg >= 0 ? reg : part.regions[0]?.id ?? 0;
}

/**
 * Classifies authentic vertical transit / airlock icons on explored minimap tiles across all 6 acts.
 */
export function getMinimapTileIcon(
  eclKey: string,
  x: number,
  y: number,
  eventByte: number
): MinimapTileIcon {
  const ev = eventByte & 63;
  if (isDerelictSector(eclKey)) {
    if (ev === 4 || ev === 7 || ev === 8 || ev === 9 || ev === 10) return 'ladder';
    if (ev === 6) return 'airshaft';
    return 'none';
  }
  if (eclKey === 'ECL2_B35' && x === 0 && y === 6) return 'airlock';
  if (eclKey === 'ECL3_B50') {
    if (ev === 1) return 'lift';
    if (ev === 3 || (x === 8 && y === 3)) return 'airlock';
  }
  if (eclKey === 'ECL3_B52') {
    if (ev === 1) return 'lift';
    if (x === 8 && y === 3) return 'airlock';
  }
  if (eclKey === 'ECL4_B66' && ev === 15) return 'lift';
  if (eclKey === 'ECL5_B82' && ev === 1) return 'lift';
  if (eclKey === 'ECL6_B97' && ev === 1) return 'lift';
  if (eclKey === 'ECL6_B98' && (ev === 1 || ev === 2 || ev === 7)) return 'lift';
  return 'none';
}

/**
 * Unified script-interactive door barrier alignment (used by BOTH 3D renderer and 2D minimap!).
 * Some Gold Box doors have barrier=0 in GEO because their ECL preInput script opens/teleports on bump.
 */
export function resolveEffectiveDoorBarrier(
  eclKey: string,
  wallId: number,
  rawBarrier: number
): number {
  if (rawBarrier > 0) return rawBarrier;
  if (wallId === 0) return 0;
  if ((eclKey === 'ECL3_B48' || eclKey === 'ECL3_B49') && (wallId === 7 || wallId === 13)) {
    return 1;
  }
  if ((eclKey === 'ECL3_B50' || eclKey === 'ECL3_B52') && wallId === 6) {
    return 1;
  }
  if (eclKey === 'ECL4_B66' && wallId === 6) {
    return 1;
  }
  if (eclKey === 'ECL5_B82' && (wallId === 6 || wallId === 7)) {
    return 1;
  }
  if (eclKey === 'ECL6_B98' && wallId === 8) {
    return 1;
  }
  return 0;
}
